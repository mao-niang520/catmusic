package com.catmusic.app.online

import android.content.Context
import com.catmusic.app.data.AccountSession
import com.catmusic.app.data.OnlineFavorite
import com.catmusic.app.data.Track
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import kotlin.coroutines.coroutineContext

/**
 * Turns a collected online song into an ordinary [Track] backed by a public
 * stream URL.
 *
 * The native Media3 player then plays it exactly like a local file: the same
 * now-playing screen, queue, notification, lyrics and artwork. The cover and
 * the LRC text returned by the resolver are cached into the private artwork /
 * lyrics folders, so the normal UI code finds them without knowing the track is
 * online. The original resolve payload is kept so the same song can later be
 * downloaded into the library without resolving a second time.
 */
object OnlinePlayback {

    const val EXTRA_LYRICS_FILE = "catmusic.online.lyricsFile"
    const val EXTRA_SOURCE_NAME = "catmusic.online.sourceName"

    data class Resolved(
        val track: Track,
        val favorite: OnlineFavorite,
        val resolvedJson: String
    )

    private const val UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    private const val MAX_COVER_BYTES = 12L * 1024L * 1024L
    private const val MAX_AUDIO_BYTES = 512L * 1024L * 1024L

    private val cache = HashMap<String, Resolved>()

    fun cached(id: String): Track? = synchronized(cache) { cache[id]?.track }

    fun resolved(id: String): Resolved? = synchronized(cache) { cache[id] }

    /**
     * The library id [OnlineLibraryImporter] will use for this favourite.
     * Kept in sync with that class so the UI can tell whether a song has
     * already been saved and the download button can stop offering it.
     */
    fun libraryTrackId(favorite: OnlineFavorite): String {
        val json = runCatching { JSONObject(favorite.trackJson) }.getOrNull()
            ?: return ""
        val source = json.optString("source").ifBlank {
            favorite.source.ifBlank { "online" }
        }
        val sourceId = json.optString("id").ifBlank { json.optString("uiId") }
        if (sourceId.isBlank()) return ""
        return UUID.nameUUIDFromBytes(
            "online|$source|$sourceId".toByteArray(Charsets.UTF_8)
        ).toString()
    }

    suspend fun resolve(context: Context, favorite: OnlineFavorite): Resolved? =
        withContext(Dispatchers.IO) {
            synchronized(cache) { cache[favorite.key] }?.let { return@withContext it }

            val payload = runCatching {
                val cookie = AccountSession.cookie(context, favorite.source)
                if (cookie.isNotBlank()) {
                    MusicApi.setActiveCookie(cookie)
                } else {
                    MusicApi.clearActiveCookie()
                }
                try {
                    JSONObject(MusicApi.resolve(favorite.trackJson))
                } finally {
                    MusicApi.clearActiveCookie()
                }
            }.getOrNull() ?: return@withContext null
            if (!payload.optBoolean("ok")) return@withContext null
            val resolved = payload.optJSONObject("track") ?: return@withContext null

            val url = resolved.optString("url").trim()
            if (!url.startsWith("http://") && !url.startsWith("https://")) {
                return@withContext null
            }

            val app = context.applicationContext
            val safeId = safeId(favorite.key)
            val artwork = downloadCover(
                context = app,
                url = resolved.optString("cover").ifBlank { favorite.coverUrl.orEmpty() },
                safeId = safeId,
                source = favorite.source
            )
            val lyrics = writeLyrics(app, resolved.optString("lrc"), safeId)

            val track = Track(
                id = favorite.key,
                uri = url,
                title = resolved.optString("title").ifBlank { favorite.title },
                artist = resolved.optString("artist").ifBlank { favorite.artist },
                album = resolved.optString("album").ifBlank { favorite.album },
                durationMs = favorite.durationMs,
                artworkFile = artwork?.name,
                mimeType = resolved.optString("mime")
                    .takeIf { it.startsWith("audio/") },
                addedAt = 0L,
                lyricsFile = lyrics,
                sourceUri = url,
                sourceName = favorite.sourceLabel
            )
            val entry = Resolved(
                track = track,
                favorite = favorite,
                resolvedJson = JSONObject(resolved.toString()).apply {
                    // Keep the offline import path identical to the WebView one.
                    if (!has("sourceName")) put("sourceName", favorite.sourceLabel)
                }.toString()
            )
            synchronized(cache) { cache[favorite.key] = entry }
            entry
        }

    /** The cover already cached for this favourite, if any. */
    fun coverFile(context: Context, favorite: OnlineFavorite): File? {
        val file = File(
            File(context.applicationContext.filesDir, "artwork"),
            "online-${safeId(favorite.key)}.jpg"
        )
        return file.takeIf { it.isFile && it.length() > 0L }
    }

    /**
     * Downloads the resolved stream into the cache directory so it can be
     * imported into the library. Progress is reported as 0..1.
     */
    suspend fun downloadAudio(
        context: Context,
        entry: Resolved,
        onProgress: (Float) -> Unit
    ): File? = withContext(Dispatchers.IO) {
        val url = entry.track.uri
        if (!url.startsWith("http://") && !url.startsWith("https://")) return@withContext null
        val target = File.createTempFile("online-save-", ".part", context.cacheDir)
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 20_000
                readTimeout = 60_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", UA)
                setRequestProperty("Accept", "*/*")
                setRequestProperty("Accept-Encoding", "identity")
                refererFor(entry.favorite.source)?.let { setRequestProperty("Referer", it) }
            }
            if (connection.responseCode !in 200..299) {
                target.delete()
                return@withContext null
            }
            val total = connection.contentLengthLong
            if (total > MAX_AUDIO_BYTES) {
                target.delete()
                return@withContext null
            }
            connection.inputStream.use { input ->
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(128 * 1024)
                    var written = 0L
                    var lastReport = 0L
                    while (true) {
                        coroutineContext.ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        written += read
                        if (written > MAX_AUDIO_BYTES) {
                            target.delete()
                            return@withContext null
                        }
                        output.write(buffer, 0, read)
                        val now = System.currentTimeMillis()
                        if (now - lastReport >= 200L) {
                            lastReport = now
                            onProgress(
                                if (total > 0L) {
                                    (written.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                                } else {
                                    -1f
                                }
                            )
                        }
                    }
                    onProgress(1f)
                }
            }
            if (target.isFile && target.length() > 0L) target else {
                target.delete()
                null
            }
        } catch (error: Throwable) {
            target.delete()
            null
        } finally {
            connection?.disconnect()
        }
    }

    /** Drops the in-memory copies; cached files stay on disk. */
    fun clearMemoryCache() {
        synchronized(cache) { cache.clear() }
    }

    private fun downloadCover(
        context: Context,
        url: String,
        safeId: String,
        source: String
    ): File? {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return null
        val directory = File(context.filesDir, "artwork").apply { if (!exists()) mkdirs() }
        val target = File(directory, "online-$safeId.jpg")
        if (target.isFile && target.length() > 0L) return target

        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 12_000
                readTimeout = 20_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", UA)
                setRequestProperty("Accept", "image/*")
                refererFor(source)?.let { setRequestProperty("Referer", it) }
            }
            if (connection.responseCode !in 200..299) return null
            val length = connection.contentLengthLong
            if (length > MAX_COVER_BYTES) return null
            connection.inputStream.use { input ->
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var written = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        written += read
                        if (written > MAX_COVER_BYTES) {
                            target.delete()
                            return null
                        }
                        output.write(buffer, 0, read)
                    }
                }
            }
            if (target.isFile && target.length() > 0L) target else null
        } catch (error: Throwable) {
            target.delete()
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun writeLyrics(context: Context, raw: String, safeId: String): String? {
        val text = raw.trim()
        if (text.isEmpty() || text.length < 8) return null
        return try {
            val directory = File(context.filesDir, "lyrics").apply { if (!exists()) mkdirs() }
            val target = File(directory, "online-$safeId.lrc")
            target.writeText(text, Charsets.UTF_8)
            target.name
        } catch (error: Throwable) {
            null
        }
    }

    private fun safeId(value: String): String = sha1(value).take(20)

    private fun sha1(value: String): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(value.toByteArray())
        return digest.joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
    }

    private fun refererFor(source: String): String? = when (source) {
        "netease" -> "https://music.163.com/"
        "qq" -> "https://y.qq.com/"
        "kugou" -> "https://www.kugou.com/"
        "kuwo" -> "https://www.kuwo.cn/"
        "joox" -> "https://www.joox.com/"
        "fivesing" -> "https://5sing.kugou.com/"
        "jamendo" -> "https://www.jamendo.com/"
        else -> null
    }
}
