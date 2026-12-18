package io.churchscreens.player.core

import android.content.Context
import android.os.Build
import io.churchscreens.player.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.min

/** What the screen shows when there is no schedule to play. */
sealed interface UiState {
    /** Nothing configured yet: ask for the server address. */
    data object Setup : UiState
    data object Starting : UiState
    /** Waiting for an admin to enter [code] in Screens > Pair a screen. [error] is set while the server can't be reached. */
    data class Pairing(val code: String?, val server: String, val error: String?) : UiState
    data object Connecting : UiState
    data object Running : UiState
    data class Error(val message: String) : UiState
}

/**
 * Owns everything that isn't drawing: pairing, sync, the asset cache, heartbeats, the push socket and commands.
 * One instance lives in the Application, so it keeps running when the Activity is recreated.
 */
class PlayerEngine(private val app: Context, private val capabilities: List<String>) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val settings = Settings(app)
    val cache = AssetCache(File(app.filesDir, "assets"))
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).writeTimeout(30, TimeUnit.SECONDS).build()

    @Volatile private var api: DeviceApi? = null
    private val jobs = mutableListOf<Job>()
    private var downloadJob: Job? = null
    private var etag: String? = null
    private var started = false

    private val _state = MutableStateFlow<UiState>(UiState.Starting)
    val state: StateFlow<UiState> = _state.asStateFlow()
    private val _manifest = MutableStateFlow<Manifest?>(null)
    val manifest: StateFlow<Manifest?> = _manifest.asStateFlow()
    private val _online = MutableStateFlow(false)
    val online: StateFlow<Boolean> = _online.asStateFlow()
    private val _downloading = MutableStateFlow(0)
    val downloading: StateFlow<Int> = _downloading.asStateFlow()
    private val _identifyUntil = MutableStateFlow(0L)
    /** Wall-clock millis until which the "this is screen X" overlay shows. */
    val identifyUntil: StateFlow<Long> = _identifyUntil.asStateFlow()
    private val _generation = MutableStateFlow(0)
    /** Bumped by the reboot command so playback tears down and starts again from scratch. */
    val generation: StateFlow<Int> = _generation.asStateFlow()
    private val _lastSync = MutableStateFlow(0L)
    val lastSync: StateFlow<Long> = _lastSync.asStateFlow()

    private val _nowPlaying = MutableStateFlow<NowPlaying?>(null)
    val nowPlayingFlow: StateFlow<NowPlaying?> = _nowPlaying.asStateFlow()
    /** Set by the player; reported in heartbeats so the dashboard shows what is on screen. */
    var nowPlaying: NowPlaying?
        get() = _nowPlaying.value
        set(v) { _nowPlaying.value = v }

    @Volatile private var clockOffsetMs = 0L
    /** Server-corrected time. A TV box with a wrong clock would otherwise play the wrong slide. */
    fun now(): Long = System.currentTimeMillis() + clockOffsetMs

    val serverUrl: String? get() = settings.serverUrl

    // MARK: lifecycle

    /** Safe to call from every Activity start. */
    @Synchronized fun ensureStarted() { if (!started) { started = true; start() } }

    @Synchronized private fun start() {
        jobs.forEach { it.cancel() }; jobs.clear()
        downloadJob?.cancel(); downloadJob = null
        etag = null
        val server = settings.serverUrl
        if (server == null) { api = null; _manifest.value = null; _state.value = UiState.Setup; return }
        api = DeviceApi(server, settings.token, http)
        if (settings.token == null) { _manifest.value = null; _state.value = UiState.Pairing(null, server, null); jobs += scope.launch { pairingLoop() } }
        else beginRunning()
    }

    /** Checks that [input] is a ChurchScreens server, then saves it and starts pairing. Returns an error message, or null on success. */
    suspend fun setServer(input: String): String? {
        val url = ServerUrl.normalize(input) ?: return "That doesn't look like an address. Try something like screens.example.org"
        val ok = try { DeviceApi(url, null, http).health() } catch (e: Exception) { false }
        if (!ok) return "Couldn't reach a ChurchScreens server at $url. Check the address and that this TV is on the same network."
        settings.serverUrl = url; settings.token = null; settings.rotateNonce()
        withContext(Dispatchers.Main) { start() }
        return null
    }

    /** Back to the "enter server address" screen. */
    fun changeServer() { settings.serverUrl = null; settings.resetPairing(); cache.clear(); start() }

    /** Forget this pairing and show a new code, keeping the server address. */
    fun unpair() { PlayerLog.info("Unpaired"); settings.resetPairing(); cache.clear(); start() }

    /** Pull the schedule again right now. */
    fun syncNow() { etag = null; scope.launch { try { syncOnce() } catch (e: Exception) { PlayerLog.warn("Sync failed: ${e.message}") } } }

    // MARK: pairing

    private fun deviceModel() = listOf(Build.MANUFACTURER, Build.MODEL).filter { !it.isNullOrBlank() }.joinToString(" ").take(120)

    private suspend fun pairingLoop() {
        val api = api ?: return
        val server = settings.serverUrl ?: return
        var attempt = 0
        while (currentCoroutineContext().isActive) {
            try {
                val start = api.pairStart(settings.nonce(), deviceModel(), BuildConfig.VERSION_NAME, capabilities)
                _state.value = UiState.Pairing(start.code, server, null)
                attempt = 0
                polling@ while (currentCoroutineContext().isActive) {
                    when (val r = api.pairPoll(settings.nonce())) {
                        PairPoll.Waiting -> {}
                        PairPoll.Expired -> { settings.rotateNonce(); break@polling }
                        is PairPoll.Paired -> {
                            PlayerLog.info("Paired")
                            settings.token = r.token; api.token = r.token
                            beginRunning()
                            return
                        }
                    }
                    delay(3000)
                }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                attempt++
                _state.value = UiState.Pairing(null, server, "Can't reach the server. Retrying…")
                delay(min(30, 3L * attempt) * 1000)
            }
        }
    }

    // MARK: running

    @Synchronized private fun beginRunning() {
        _state.value = UiState.Connecting
        // Start from the last known manifest so a reboot while offline still plays.
        try {
            if (settings.manifestFile.isFile) { apply(PlayerJson.decodeFromString<Manifest>(settings.manifestFile.readText()), persist = false); PlayerLog.info("Loaded cached manifest") }
        } catch (e: Exception) { PlayerLog.warn("Cached manifest unreadable: ${e.message}") }
        jobs += scope.launch { syncLoop() }
        jobs += scope.launch { heartbeatLoop() }
        jobs += scope.launch { socketLoop() }
    }

    private suspend fun syncLoop() {
        var failures = 0
        while (currentCoroutineContext().isActive) {
            try {
                syncOnce(); failures = 0; _online.value = true
            } catch (e: ApiException.Unauthorized) {
                PlayerLog.error("Removed from server: ${e.message}"); unpair(); return
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                failures++; _online.value = false
                PlayerLog.warn("Sync failed: ${e.message}")
                if (_manifest.value == null) _state.value = UiState.Error(e.message ?: "Can't reach the server")
            }
            ensureDownloads()
            // Pushes arrive over the socket; this is the safety net.
            delay(if (failures == 0) 60_000L else min(60, 5 * failures) * 1000L)
        }
    }

    private suspend fun syncOnce() {
        val api = api ?: return
        when (val r = api.manifest(etag, capabilities)) {
            ManifestResult.NotModified -> {}
            is ManifestResult.Changed -> apply(r.manifest, persist = true)
        }
        _lastSync.value = System.currentTimeMillis()
        _online.value = true
        if (_state.value is UiState.Error || _state.value is UiState.Connecting) _state.value = UiState.Running
    }

    @Synchronized private fun apply(m: Manifest, persist: Boolean) {
        m.serverTime?.let { s -> try { clockOffsetMs = EpochMillisSerializer.parseIso(s) - System.currentTimeMillis() } catch (_: Exception) {} }
        etag = m.etag
        if (persist) try { val tmp = File(settings.manifestFile.path + ".tmp"); tmp.writeText(PlayerJson.encodeToString(Manifest.serializer(), m)); tmp.renameTo(settings.manifestFile) } catch (_: Exception) {}
        _manifest.value = m
        _state.value = UiState.Running
        // One download job at a time. A new manifest stops the old one first, so pruning can't sweep up a half-written file.
        val old = downloadJob
        downloadJob = scope.launch {
            old?.cancelAndJoin()
            cache.prune(m.assets.map { it.sha256 }.toSet())
            downloadNeeded(m)
        }
    }

    /** Called every sync cycle, so a download that failed (network blip, full disk) is tried again. */
    @Synchronized private fun ensureDownloads() {
        val m = _manifest.value ?: return
        if (downloadJob?.isActive == true) return
        downloadJob = scope.launch { downloadNeeded(m) }
    }

    private suspend fun downloadNeeded(m: Manifest) {
        val api = api ?: return
        val needed = TimelineEngine.neededHashes(now(), 14L * 86_400_000, m.timeline)
        val bySha = m.assets.associateBy { it.sha256 }
        val todo = needed.mapNotNull { bySha[it] }.filter { !cache.has(it.sha256) }
        _downloading.value = todo.size
        for (a in todo) {
            if (!currentCoroutineContext().isActive) return
            try { cache.ensure(a, api); PlayerLog.info("Downloaded ${a.sha256.take(8)} (${a.bytes / 1024} KB)") }
            catch (e: CancellationException) { throw e }
            catch (e: ApiException.Unauthorized) { throw e }
            catch (e: Exception) { PlayerLog.warn("Download: ${e.message}") }
            _downloading.value = maxOf(0, _downloading.value - 1)
        }
        _downloading.value = 0
    }

    // MARK: heartbeat

    private suspend fun heartbeatLoop() {
        while (currentCoroutineContext().isActive) {
            try { sendHeartbeat() }
            catch (e: ApiException.Unauthorized) { PlayerLog.error("Removed from server"); unpair(); return }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { /* offline: try again next time */ }
            delay(30_000)
        }
    }

    private suspend fun sendHeartbeat() {
        val api = api ?: return
        val np = nowPlaying
        val (w, h) = Capabilities.displaySize(app)
        val unsent = PlayerLog.unsent()
        val body = buildJsonObject {
            put("agentVersion", BuildConfig.VERSION_NAME)
            put("capabilities", kotlinx.serialization.json.JsonArray(capabilities.map { JsonPrimitive(it) }))
            put("etag", etag?.let { JsonPrimitive(it) } ?: kotlinx.serialization.json.JsonNull)
            put("nowPlaying", if (np == null) kotlinx.serialization.json.JsonNull else buildJsonObject {
                np.slideId?.let { put("slideId", it) }; np.title?.let { put("title", it) }; put("playlist", np.playlist?.let { JsonPrimitive(it) } ?: kotlinx.serialization.json.JsonNull)
            })
            put("cache", buildJsonObject { put("usedBytes", cache.usedBytes); put("freeBytes", cache.freeBytes) })
            put("health", buildJsonObject {
                // "outputs" and "fps" are what the admin's screen card shows (the Mac player fills them in too).
                put("platform", "Android ${Build.VERSION.RELEASE}"); put("device", deviceModel()); put("resolution", "${w}x$h")
                put("outputs", "Display ${w}×$h"); put("fps", Capabilities.refreshRate(app))
                put("downloading", _downloading.value); put("online", true)
            })
        }
        api.heartbeat(body)
        _online.value = true
        if (unsent.isNotEmpty()) { api.uploadLogs(unsent); PlayerLog.markSent(unsent.last().at) }
    }

    // MARK: push socket

    private suspend fun socketLoop() {
        var delaySec = 2L
        while (currentCoroutineContext().isActive) {
            val api = api ?: return
            val messages = Channel<String?>(Channel.UNLIMITED)
            val ws: WebSocket = api.openSocket(object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) { messages.trySend(text) }
                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { messages.trySend(null) }
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { messages.trySend(null) }
            })
            try {
                while (true) {
                    val text = messages.receive() ?: break
                    delaySec = 2
                    handle(text)
                }
            } finally { ws.cancel() }
            delay(delaySec * 1000)
            delaySec = min(60, delaySec * 2)
        }
    }

    private suspend fun handle(text: String) {
        val o: JsonObject = try { PlayerJson.parseToJsonElement(text).jsonObject } catch (_: Exception) { return }
        when (o["type"]?.jsonPrimitive?.contentOrNull) {
            "hello" -> o["serverTime"]?.jsonPrimitive?.contentOrNull?.let { try { clockOffsetMs = EpochMillisSerializer.parseIso(it) - System.currentTimeMillis() } catch (_: Exception) {} }
            "manifest.changed" -> { PlayerLog.info("Schedule changed on the server"); try { syncOnce() } catch (e: ApiException.Unauthorized) { unpair() } catch (e: Exception) { PlayerLog.warn("Sync failed: ${e.message}") } }
            "revoked" -> { PlayerLog.warn("This screen was removed from ChurchScreens."); unpair() }
            "command" -> {
                val cmd = o["command"]?.jsonPrimitive?.contentOrNull ?: return
                PlayerLog.info("Command: $cmd")
                // Acknowledge first: a "reboot" restarts everything below the socket.
                o["id"]?.jsonPrimitive?.contentOrNull?.let { id -> try { api?.ack(id) } catch (_: Exception) {} }
                when (cmd) {
                    "reload" -> { etag = null; _generation.value += 1; try { syncOnce() } catch (e: Exception) { PlayerLog.warn("Sync failed: ${e.message}") } }
                    "identify" -> identify()
                    "reboot" -> reboot()
                }
            }
        }
    }

    fun identify(seconds: Long = 8) { _identifyUntil.value = System.currentTimeMillis() + seconds * 1000 }

    /** A soft restart: drop the in-memory state and everything downloaded, then pull it all fresh. */
    private fun reboot() {
        cache.clear(); settings.manifestFile.delete()
        _manifest.value = null; _generation.value += 1
        start()
    }
}
