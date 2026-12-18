package io.churchscreens.player.core

import android.os.StatFs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlin.coroutines.coroutineContext
import java.io.File
import java.security.MessageDigest

/**
 * Content-addressed files, one per rendition: <dir>/<sha256>. A file is only visible once it has fully downloaded
 * and its hash matches, so a half-written file can never be played.
 */
class AssetCache(private val dir: File) {
    private val lock = Mutex()
    init { dir.mkdirs() }

    /** The finished file for a hash, or null if it isn't downloaded yet. */
    fun file(sha256: String): File? = File(dir, sha256).takeIf { it.isFile }
    fun has(sha256: String) = file(sha256) != null

    val usedBytes: Long get() = dir.listFiles()?.sumOf { it.length() } ?: 0
    val freeBytes: Long get() = try { StatFs(dir.path).availableBytes } catch (_: Exception) { 0 }

    suspend fun ensure(asset: ManifestAsset, api: DeviceApi) = lock.withLock { withContext(Dispatchers.IO) {
        if (has(asset.sha256)) return@withContext
        // Leave some room for the system. A full disk would break the player and the TV.
        if (asset.bytes > 0 && freeBytes < asset.bytes + 64L * 1024 * 1024) throw java.io.IOException("Not enough storage for ${asset.sha256.take(8)} (${asset.bytes / 1024 / 1024} MB)")
        val part = File(dir, "${asset.sha256}.part")
        val digest = MessageDigest.getInstance("SHA-256")
        api.newCall(api.assetRequest(asset)).execute().use { r ->
            if (!r.isSuccessful) throw java.io.IOException("Download failed (${r.code})")
            val body = r.body ?: throw java.io.IOException("Empty download")
            part.outputStream().use { out ->
                body.byteStream().use { input ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        coroutineContext.ensureActive() // lets a new manifest stop an old download promptly
                        val n = input.read(buf)
                        if (n < 0) break
                        digest.update(buf, 0, n); out.write(buf, 0, n)
                    }
                }
            }
        }
        val got = digest.digest().joinToString("") { "%02x".format(it) }
        if (got != asset.sha256) { part.delete(); throw java.io.IOException("Checksum mismatch for ${asset.sha256.take(8)}") }
        if (!part.renameTo(File(dir, asset.sha256))) { part.delete(); throw java.io.IOException("Couldn't store ${asset.sha256.take(8)}") }
    } }

    /** Remove files the manifest no longer needs, and any leftovers from interrupted downloads. */
    fun prune(keep: Set<String>) {
        dir.listFiles()?.forEach { f -> if (f.name.endsWith(".part") || f.name !in keep) f.delete() }
    }

    fun clear() { dir.listFiles()?.forEach { it.delete() } }
}
