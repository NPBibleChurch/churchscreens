package io.churchscreens.player.core

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

sealed class ApiException(message: String) : Exception(message) {
    /** The device was removed or its screen deleted. Pair again. */
    class Unauthorized(message: String) : ApiException(message)
    class Http(val status: Int, message: String) : ApiException("Server said $status: $message")
}

sealed interface PairPoll {
    data object Waiting : PairPoll
    data object Expired : PairPoll
    data class Paired(val token: String, val screenId: String) : PairPoll
}

sealed interface ManifestResult {
    data object NotModified : ManifestResult
    data class Changed(val manifest: Manifest) : ManifestResult
}

/** The device API (spec section 6): pairing, manifest, heartbeat, command acks, logs and the push socket. */
class DeviceApi(val base: String, var token: String?, private val http: OkHttpClient) {
    private val json = "application/json".toMediaType()
    private fun url(path: String) = "$base/device/v1$path"

    private suspend fun Call.await(): Response = suspendCancellableCoroutine { c ->
        enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) { if (c.isActive) c.resumeWithException(e) }
            override fun onResponse(call: Call, response: Response) { c.resume(response) }
        })
        c.invokeOnCancellation { cancel() }
    }

    private fun message(body: String): String = try {
        PlayerJson.parseToJsonElement(body).jsonObject["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull ?: body.take(200)
    } catch (_: Exception) { body.take(200) }

    private fun authed(path: String): Request.Builder = Request.Builder().url(url(path)).apply { token?.let { header("Authorization", "Bearer $it") } }

    private fun check(r: Response, body: String) {
        if (r.code == 401) throw ApiException.Unauthorized(message(body))
        if (!r.isSuccessful && r.code != 304) throw ApiException.Http(r.code, message(body))
    }

    private suspend fun exec(req: Request): Pair<Response, String> {
        val r = http.newCall(req).await()
        r.use { return r to (it.body?.string() ?: "") }
    }

    // --- pairing

    suspend fun pairStart(nonce: String, model: String, version: String, capabilities: List<String>): PairStartResponse {
        val body = buildJsonObject {
            put("platform", "androidtv"); put("model", model); put("nonce", nonce); put("agentVersion", version)
            putJsonArray("capabilities") { capabilities.forEach { add(JsonPrimitive(it)) } }
        }.toString().toRequestBody(json)
        val (r, text) = exec(Request.Builder().url(url("/pair/start")).post(body).build())
        check(r, text)
        return PlayerJson.decodeFromString(text)
    }

    suspend fun pairPoll(nonce: String): PairPoll {
        val u = url("/pair/poll").toHttpUrl().newBuilder().addQueryParameter("nonce", nonce).build()
        val (r, text) = exec(Request.Builder().url(u).build())
        if (r.code == 410) return PairPoll.Expired
        check(r, text)
        if (r.code == 202) return PairPoll.Waiting
        val p = PlayerJson.decodeFromString<PairPollResponse>(text)
        val t = p.token; val s = p.screenId
        return if (t != null && s != null) PairPoll.Paired(t, s) else PairPoll.Waiting
    }

    // --- sync

    suspend fun manifest(etag: String?, capabilities: List<String>): ManifestResult {
        val b = authed("/manifest").header("X-Client-Capabilities", capabilities.joinToString(","))
        if (etag != null) b.header("If-None-Match", "\"$etag\"")
        val (r, text) = exec(b.build())
        if (r.code == 304) return ManifestResult.NotModified
        check(r, text)
        return ManifestResult.Changed(PlayerJson.decodeFromString(text))
    }

    suspend fun heartbeat(body: JsonObject) {
        val (r, text) = exec(authed("/heartbeat").post(body.toString().toRequestBody(json)).build())
        check(r, text)
    }

    suspend fun ack(commandId: String) {
        val (r, text) = exec(authed("/commands/$commandId/ack").post("{}".toRequestBody(json)).build())
        check(r, text)
    }

    suspend fun uploadLogs(lines: List<PlayerLog.Line>) {
        if (lines.isEmpty()) return
        val body = buildJsonObject {
            put("entries", buildJsonArray {
                lines.forEach { l ->
                    add(buildJsonObject {
                        put("at", java.time.Instant.ofEpochMilli(l.at).toString()); put("level", l.level); put("message", l.message.take(1900))
                    })
                }
            })
        }
        val (r, text) = exec(authed("/logs").post(body.toString().toRequestBody(json)).build())
        check(r, text)
    }

    /** Server liveness check used while setting up. Doesn't need a token. */
    suspend fun health(): Boolean {
        val (r, text) = exec(Request.Builder().url("$base/healthz").build())
        return r.isSuccessful && text.contains("ok")
    }

    // --- assets

    /**
     * Request for a media file. The manifest's URL is built from the server's PUBLIC_URL, which a TV on the LAN can't always
     * reach, so the path and signature are kept and the host is the address this player was set up with.
     * The bearer token is also sent: it works even when the signature has expired.
     */
    fun assetRequest(asset: ManifestAsset): Request {
        val query = asset.url.substringAfter('?', "")
        val u = "$base/device/v1/assets/${asset.sha256}" + if (query.isNotEmpty()) "?$query" else ""
        return Request.Builder().url(u).apply { token?.let { header("Authorization", "Bearer $it") } }.build()
    }
    fun newCall(req: Request): Call = http.newCall(req)

    // --- push socket

    /** wss/ws URL for push updates (manifest.changed, commands, revoked). */
    fun openSocket(listener: WebSocketListener): WebSocket {
        val ws = base.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://") + "/device/v1/socket"
        // Pings detect a dead connection; the long read timeout lets a quiet socket stay open.
        val client = http.newBuilder().pingInterval(java.time.Duration.ofSeconds(25)).readTimeout(java.time.Duration.ZERO).build()
        return client.newWebSocket(Request.Builder().url(ws).apply { token?.let { header("Authorization", "Bearer $it") } }.build(), listener)
    }
}

@Suppress("unused")
private fun JsonElement.str(): String? = (this as? JsonPrimitive)?.contentOrNull
