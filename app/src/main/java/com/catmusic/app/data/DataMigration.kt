package com.catmusic.app.data

import android.content.Context
import android.net.Uri
import com.catmusic.app.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.coroutines.coroutineContext
import kotlin.math.roundToInt

/**
 * Explicit, user-initiated phone-to-phone migration.
 *
 * A migration file is a normal ZIP:
 *   manifest.json
 *   library.json          tracks + statistics + playlists + quick links
 *   settings.json         visual / playback preferences
 *   music/...             app-private audio copies
 *   artwork/...           cover files
 *   lyrics/...            imported lyric files
 *   backgrounds/...       custom home backgrounds
 *
 * The archive intentionally contains only CatMusic's private copies. It never
 * reads or alters the original audio files on the device. Import validates the
 * whole archive before replacing anything, and moves the old private folders
 * aside so a failed write can be rolled back.
 */
object DataMigration {

    const val MIME_TYPE = "application/zip"

    private const val FORMAT = "catmusic-migration"
    private const val FORMAT_VERSION = 1
    private const val MANIFEST = "manifest.json"
    private const val LIBRARY = "library.json"
    private const val SETTINGS = "settings.json"
    private const val MUSIC = "music"
    private const val ARTWORK = "artwork"
    private const val LYRICS = "lyrics"
    private const val BACKGROUNDS = "backgrounds"

    private const val BUFFER_SIZE = 128 * 1024
    private const val MAX_ENTRIES = 20_000
    private const val MAX_FILE_BYTES = 8L * 1024L * 1024L * 1024L
    private const val MAX_TOTAL_BYTES = 32L * 1024L * 1024L * 1024L
    private const val MAX_JSON_BYTES = 32L * 1024L * 1024L
    private const val MAX_FADE_MS = 2_000

    fun suggestedBackupFileName(): String {
        val stamp = SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date())
        return "CatMusic-backup-$stamp.zip"
    }

    suspend fun exportTo(
        context: Context,
        repository: MusicRepository,
        output: OutputStream,
        onProgress: (MigrationProgress) -> Unit
    ): MigrationSummary = withContext(Dispatchers.IO) {
        onProgress(MigrationProgress("正在整理数据", 0f, "扫描歌曲、歌单与设置"))
        val snapshot = repository.snapshot()

        val exportTracks = snapshot.tracks.map { track ->
            val audio = managedAudioFile(context, track.uri)
                ?: throw MigrationException(
                    "《${track.title}》没有软件内音频副本，无法完整迁移。请先重新导入这首歌。"
                )
            ExportTrack(
                track = track,
                audioFile = audio,
                artworkFile = repository.artworkFile(track.artworkFile)
                    ?.takeIf { it.isFile && it.length() > 0L },
                lyricsFile = repository.lyricsFile(track.lyricsFile)
                    ?.takeIf { it.isFile && it.length() > 0L }
            )
        }
        val includedIds = exportTracks.mapTo(HashSet()) { it.track.id }
        val stats = snapshot.stats.copy(
            tracks = snapshot.stats.tracks.filterKeys { it in includedIds }
        )
        val playlists = snapshot.playlists.map { playlist ->
            playlist.copy(trackIds = playlist.trackIds.filter { it in includedIds })
        }

        val settings = ImportedSettings.fromRepository(repository)
        val background = settings.customBackgroundName
            ?.let { name -> HomeBackgroundStore.file(context, name) }
            ?.takeIf { it.isFile && it.length() > 0L }
        val effectiveSettings = settings.copy(
            customBackgroundName = background?.name
        )

        val libraryJson = buildLibraryJson(
            tracks = exportTracks,
            stats = stats,
            playlists = playlists,
            quickLinks = snapshot.quickLinks
        )
        val settingsJson = settingsToJson(effectiveSettings)
        val libraryBytes = libraryJson.toString().toByteArray(Charsets.UTF_8)
        val settingsBytes = settingsJson.toString().toByteArray(Charsets.UTF_8)

        val audioFiles = exportTracks.map { it.audioFile }.distinctBy { it.name }
        val artworkFiles = exportTracks.mapNotNull { it.artworkFile }
            .distinctBy { it.name }
        val lyricsFiles = exportTracks.mapNotNull { it.lyricsFile }
            .distinctBy { it.name }
        val fileBytes = audioFiles.sumOf { it.length() } +
            artworkFiles.sumOf { it.length() } +
            lyricsFiles.sumOf { it.length() } +
            (background?.length() ?: 0L)
        val totalBytes = fileBytes + libraryBytes.size + settingsBytes.size

        val manifestJson = JSONObject()
            .put("format", FORMAT)
            .put("version", FORMAT_VERSION)
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("createdAt", System.currentTimeMillis())
            .put("trackCount", exportTracks.size)
            .put("playlistCount", playlists.size)
            .put("totalListeningMs", stats.totalMs)
            .put("totalBytes", totalBytes)
        val manifestBytes = manifestJson.toString().toByteArray(Charsets.UTF_8)

        var processed = 0L
        var lastPercent = -1
        fun report(label: String, detail: String, force: Boolean = false) {
            val fraction = if (totalBytes > 0L) {
                (processed.toDouble() / totalBytes.toDouble())
                    .toFloat().coerceIn(0f, 1f)
            } else {
                1f
            }
            val percent = (fraction * 100).roundToInt()
            if (force || percent != lastPercent) {
                lastPercent = percent
                onProgress(MigrationProgress(label, fraction, detail))
            }
        }

        val zip = ZipOutputStream(BufferedOutputStream(output, BUFFER_SIZE))
        zip.setLevel(Deflater.BEST_SPEED)
        putBytes(zip, MANIFEST, manifestBytes)
        processed += manifestBytes.size
        putBytes(zip, LIBRARY, libraryBytes)
        processed += libraryBytes.size
        putBytes(zip, SETTINGS, settingsBytes)
        processed += settingsBytes.size
        report("正在打包歌曲", "准备写入 ${exportTracks.size} 首歌曲", force = true)

        audioFiles.forEachIndexed { index, file ->
            val label = exportTracks.firstOrNull { it.audioFile.name == file.name }
                ?.track?.title.orEmpty()
            putFile(zip, "$MUSIC/${file.name}", file) { copied ->
                processed += copied
                report(
                    "正在打包歌曲",
                    "第 ${index + 1}/${audioFiles.size} 首 · $label"
                )
            }
        }
        artworkFiles.forEach { file ->
            putFile(zip, "$ARTWORK/${file.name}", file) { copied ->
                processed += copied
                report("正在打包封面", file.name)
            }
        }
        lyricsFiles.forEach { file ->
            putFile(zip, "$LYRICS/${file.name}", file) { copied ->
                processed += copied
                report("正在打包歌词", file.name)
            }
        }
        background?.let { file ->
            putFile(zip, "$BACKGROUNDS/${file.name}", file) { copied ->
                processed += copied
                report("正在打包主界面背景", file.name)
            }
        }

        zip.finish()
        zip.flush()
        onProgress(MigrationProgress("导出完成", 1f, "迁移文件已准备好"))
        MigrationSummary(
            tracks = exportTracks.size,
            playlists = playlists.size,
            totalListeningMs = stats.totalMs,
            bytes = totalBytes
        )
    }

    suspend fun exportToUri(
        context: Context,
        repository: MusicRepository,
        uri: Uri,
        onProgress: (MigrationProgress) -> Unit
    ): MigrationSummary = withContext(Dispatchers.IO) {
        val output = context.contentResolver.openOutputStream(uri, "w")
            ?: throw MigrationException("无法写入所选文件，请换一个保存位置")
        output.use { stream ->
            exportTo(context, repository, stream, onProgress)
        }
    }

    suspend fun createShareArchive(
        context: Context,
        repository: MusicRepository,
        onProgress: (MigrationProgress) -> Unit
    ): File = withContext(Dispatchers.IO) {
        val directory = File(context.cacheDir, "migration").apply { mkdirs() }
        directory.listFiles()?.forEach { it.delete() }
        val target = File(directory, suggestedBackupFileName())
        try {
            FileOutputStream(target).use { stream ->
                exportTo(context, repository, stream, onProgress)
            }
            if (!target.isFile || target.length() <= 0L) {
                target.delete()
                throw MigrationException("迁移文件生成失败，请检查手机剩余空间")
            }
            target
        } catch (error: Throwable) {
            target.delete()
            throw error
        }
    }

    suspend fun importFrom(
        context: Context,
        repository: MusicRepository,
        uri: Uri,
        onProgress: (MigrationProgress) -> Unit
    ): MigrationSummary = withContext(Dispatchers.IO) {
        // Keep staging on the same filesystem as filesDir so the final install
        // can rename files instead of copying a second time. This also makes
        // the peak-space requirement just one extracted archive, not two.
        val staging = File(
            context.filesDir,
            "migration-staging-${UUID.randomUUID()}"
        )
        try {
            if (!staging.mkdirs()) {
                throw MigrationException("无法创建临时目录")
            }
            onProgress(MigrationProgress("正在检查迁移文件", -1f, "读取 ZIP 目录"))
            val extracted = extractArchive(context, uri, staging, onProgress)
            val imported = parseBackup(staging, onProgress)

            onProgress(MigrationProgress("正在写入本机", 0.92f, "替换歌曲、歌单与设置"))
            applyImport(context, repository, staging, imported, onProgress)
            onProgress(MigrationProgress("迁移完成", 1f, "歌曲、歌单、统计与设置已恢复"))
            MigrationSummary(
                tracks = imported.tracks.size,
                playlists = imported.playlists.size,
                totalListeningMs = imported.stats.totalMs,
                bytes = extracted.totalBytes
            )
        } catch (error: CancellationException) {
            throw error
        } catch (error: MigrationException) {
            throw error
        } catch (error: Throwable) {
            throw MigrationException(
                error.message?.takeIf { it.isNotBlank() }
                    ?: "读取迁移文件失败，请确认文件完整"
            )
        } finally {
            staging.deleteRecursively()
        }
    }

    // ── Export helpers ────────────────────────────────────────────────────

    private data class ExportTrack(
        val track: Track,
        val audioFile: File,
        val artworkFile: File?,
        val lyricsFile: File?
    )

    private fun managedAudioFile(context: Context, uriString: String): File? {
        val path = AudioFileStore.managedPath(context, uriString) ?: return null
        return File(path).takeIf { it.isFile && it.length() > 0L }
    }

    private fun buildLibraryJson(
        tracks: List<ExportTrack>,
        stats: ListeningStats,
        playlists: List<Playlist>,
        quickLinks: List<QuickLink>
    ): JSONObject {
        val tracksArray = JSONArray()
        tracks.forEach { entry ->
            val track = entry.track
            tracksArray.put(
                JSONObject()
                    .put("id", track.id)
                    .put("audioFile", entry.audioFile.name)
                    .put("title", track.title)
                    .put("artist", track.artist)
                    .put("album", track.album)
                    .put("durationMs", track.durationMs)
                    .put("mimeType", track.mimeType ?: JSONObject.NULL)
                    .put("addedAt", track.addedAt)
                    .put("artworkFile", entry.artworkFile?.name ?: JSONObject.NULL)
                    .put("lyricsFile", entry.lyricsFile?.name ?: JSONObject.NULL)
                    .put("lyricOffsetMs", track.lyricOffsetMs)
                    .put("sourceName", track.sourceName ?: JSONObject.NULL)
            )
        }

        val statsTracks = JSONObject()
        stats.tracks.forEach { (id, value) ->
            statsTracks.put(
                id,
                JSONObject()
                    .put("listenedMs", value.listenedMs)
                    .put("playCount", value.playCount)
                    .put("lastPlayedAt", value.lastPlayedAt)
            )
        }
        val daily = JSONObject()
        stats.dailyMs.forEach { (day, value) -> daily.put(day, value) }
        val statsJson = JSONObject()
            .put("totalMs", stats.totalMs)
            .put("tracks", statsTracks)
            .put("dailyMs", daily)

        val playlistArray = JSONArray()
        playlists.forEach { playlist ->
            val ids = JSONArray()
            playlist.trackIds.forEach { ids.put(it) }
            playlistArray.put(
                JSONObject()
                    .put("id", playlist.id)
                    .put("name", playlist.name)
                    .put("trackIds", ids)
                    .put("createdAt", playlist.createdAt)
                    .put("updatedAt", playlist.updatedAt)
            )
        }

        val quickLinkArray = JSONArray()
        quickLinks.forEach { link ->
            quickLinkArray.put(
                JSONObject()
                    .put("id", link.id)
                    .put("title", link.title)
                    .put("url", link.url)
                    .put("browserPackage", link.browserPackage ?: JSONObject.NULL)
                    .put("browserLabel", link.browserLabel ?: JSONObject.NULL)
            )
        }

        return JSONObject()
            .put("tracks", tracksArray)
            .put("stats", statsJson)
            .put("playlists", playlistArray)
            .put("quickLinks", quickLinkArray)
    }

    private fun settingsToJson(settings: ImportedSettings): JSONObject = JSONObject()
        .put("homeBackgroundStyle", settings.homeStyle.key)
        .put("customHomeBackground", settings.customBackgroundName ?: JSONObject.NULL)
        .put("audioReactiveEnabled", settings.audioReactiveEnabled)
        .put("audioVisualLevel", settings.audioVisualLevel.key)
        .put("lyricFrameRate", settings.lyricFrameRate.key)
        .put("lyricTranslationMode", settings.lyricTranslationMode.key)
        .put("lyricMotion", settings.lyricMotion.key)
        .put("fadeInMs", settings.fadeInMs)
        .put("fadeOutMs", settings.fadeOutMs)
        .put("desktopLyricsEnabled", settings.desktopLyricsEnabled)
        .put("desktopLyricsStyle", settings.desktopStyle.key)
        .put("desktopLyricsColor", settings.desktopColorArgb)
        .put("desktopLyricsFontSize", settings.desktopFontSizeSp)
        .put("desktopLyricsLocked", settings.desktopLocked)
        .put("libraryLayoutStyle", settings.libraryLayout.key)

    private fun putBytes(zip: ZipOutputStream, name: String, bytes: ByteArray) {
        zip.putNextEntry(ZipEntry(name))
        zip.write(bytes)
        zip.closeEntry()
    }

    private suspend fun putFile(
        zip: ZipOutputStream,
        entryName: String,
        file: File,
        onCopied: (Long) -> Unit
    ) {
        zip.putNextEntry(ZipEntry(entryName).apply { time = file.lastModified() })
        file.inputStream().use { input ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                coroutineContext.ensureActive()
                val read = input.read(buffer)
                if (read < 0) break
                zip.write(buffer, 0, read)
                onCopied(read.toLong())
            }
        }
        zip.closeEntry()
    }

    // ── Import helpers ────────────────────────────────────────────────────

    private data class ExtractedArchive(
        val totalBytes: Long
    )

    private data class ImportedTrack(
        val track: Track,
        val audioName: String
    )

    private data class ImportedBackup(
        val tracks: List<ImportedTrack>,
        val stats: ListeningStats,
        val playlists: List<Playlist>,
        val quickLinks: List<QuickLink>,
        val settings: ImportedSettings,
        val bytes: Long
    )

    private data class ImportedSettings(
        val homeStyle: HomeBackgroundStyle,
        val customBackgroundName: String?,
        val audioReactiveEnabled: Boolean,
        val audioVisualLevel: AudioVisualLevel,
        val lyricFrameRate: LyricFrameRate,
        val lyricTranslationMode: LyricTranslationMode,
        val lyricMotion: LyricMotionStyle,
        val fadeInMs: Int,
        val fadeOutMs: Int,
        val desktopLyricsEnabled: Boolean,
        val desktopStyle: DesktopLyricsStyle,
        val desktopColorArgb: Int,
        val desktopFontSizeSp: Float,
        val desktopLocked: Boolean,
        val libraryLayout: LibraryLayoutStyle
    ) {
        companion object {
            fun fromRepository(repository: MusicRepository): ImportedSettings {
                val desktop = repository.desktopLyricsConfig.value
                return ImportedSettings(
                    homeStyle = repository.homeBackgroundStyle.value,
                    customBackgroundName = repository.customHomeBackground.value,
                    audioReactiveEnabled = repository.audioReactiveEnabled.value,
                    audioVisualLevel = repository.audioVisualLevel.value,
                    lyricFrameRate = repository.lyricFrameRate.value,
                    lyricTranslationMode = repository.lyricTranslationMode.value,
                    lyricMotion = repository.lyricMotion.value,
                    fadeInMs = repository.fadeInMs.value,
                    fadeOutMs = repository.fadeOutMs.value,
                    desktopLyricsEnabled = repository.desktopLyricsEnabled.value,
                    desktopStyle = desktop.style,
                    desktopColorArgb = desktop.colorArgb,
                    desktopFontSizeSp = desktop.fontSizeSp,
                    desktopLocked = desktop.locked,
                    libraryLayout = repository.libraryLayoutStyle.value
                )
            }

            fun fromJson(json: JSONObject, customBackgroundName: String?): ImportedSettings {
                val requested = HomeBackgroundStyle.fromKey(
                    json.optString("homeBackgroundStyle")
                )
                val effectiveStyle = if (
                    requested == HomeBackgroundStyle.CUSTOM &&
                    customBackgroundName == null
                ) {
                    HomeBackgroundStyle.METABALL
                } else {
                    requested
                }
                return ImportedSettings(
                    homeStyle = effectiveStyle,
                    customBackgroundName = customBackgroundName,
                    audioReactiveEnabled = json.optBoolean("audioReactiveEnabled", true),
                    audioVisualLevel = AudioVisualLevel.fromKey(
                        json.optString("audioVisualLevel")
                    ),
                    lyricFrameRate = LyricFrameRate.fromKey(
                        json.optString("lyricFrameRate")
                    ),
                    lyricTranslationMode = LyricTranslationMode.fromKey(
                        json.optString("lyricTranslationMode")
                    ),
                    lyricMotion = LyricMotionStyle.fromKey(
                        json.optString("lyricMotion")
                    ),
                    fadeInMs = json.optInt("fadeInMs", 500)
                        .coerceIn(0, MAX_FADE_MS),
                    fadeOutMs = json.optInt("fadeOutMs", 300)
                        .coerceIn(0, MAX_FADE_MS),
                    desktopLyricsEnabled = json.optBoolean("desktopLyricsEnabled", false),
                    desktopStyle = DesktopLyricsStyle.fromKey(
                        json.optString("desktopLyricsStyle")
                    ),
                    desktopColorArgb = json.optInt(
                        "desktopLyricsColor",
                        DesktopLyricsConfig.DEFAULT_COLOR
                    ),
                    desktopFontSizeSp = json.optDouble(
                        "desktopLyricsFontSize",
                        DesktopLyricsConfig.DEFAULT_FONT_SIZE_SP.toDouble()
                    ).toFloat().coerceIn(
                        DesktopLyricsConfig.MIN_FONT_SIZE_SP,
                        DesktopLyricsConfig.MAX_FONT_SIZE_SP
                    ),
                    desktopLocked = json.optBoolean("desktopLyricsLocked", false),
                    libraryLayout = LibraryLayoutStyle.fromKey(
                        json.optString("libraryLayoutStyle")
                    )
                )
            }
        }
    }

    private suspend fun extractArchive(
        context: Context,
        uri: Uri,
        staging: File,
        onProgress: (MigrationProgress) -> Unit
    ): ExtractedArchive {
        val rawInput = context.contentResolver.openInputStream(uri)
            ?: throw MigrationException("无法读取所选文件")
        var totalProcessed = 0L
        var expectedTotal = 0L
        var entryCount = 0
        var manifest: JSONObject? = null
        val stagingRoot = staging.canonicalFile
        val requiredPrefix = stagingRoot.path + File.separator

        BufferedInputStream(rawInput, BUFFER_SIZE).use { buffered ->
            ZipInputStream(buffered).use { zip ->
                while (true) {
                    coroutineContext.ensureActive()
                    val entry = zip.nextEntry ?: break
                    entryCount++
                    if (entryCount > MAX_ENTRIES) {
                        throw MigrationException("迁移文件包含过多条目")
                    }
                    if (entry.isDirectory) continue
                    if (entry.size > MAX_FILE_BYTES) {
                        throw MigrationException("迁移文件中有单个文件过大")
                    }
                    val relative = allowedArchivePath(entry.name) ?: continue
                    val target = File(staging, relative)
                    if (!target.canonicalPath.startsWith(requiredPrefix)) {
                        throw MigrationException("迁移文件包含不安全的路径")
                    }
                    target.parentFile?.mkdirs()
                    var entryBytes = 0L
                    FileOutputStream(target).use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            coroutineContext.ensureActive()
                            val read = zip.read(buffer)
                            if (read < 0) break
                            entryBytes += read
                            totalProcessed += read
                            if (entryBytes > MAX_FILE_BYTES) {
                                throw MigrationException("迁移文件中有单个文件过大")
                            }
                            if (totalProcessed > MAX_TOTAL_BYTES) {
                                throw MigrationException("迁移文件解压后过大")
                            }
                            output.write(buffer, 0, read)
                        }
                    }
                    if (relative == MANIFEST) {
                        val parsed = readJson(target)
                        validateManifest(parsed)
                        manifest = parsed
                        expectedTotal = parsed.optLong("totalBytes", 0L)
                    }
                    val fraction = if (expectedTotal > 0L) {
                        (totalProcessed.toDouble() / expectedTotal.toDouble())
                            .toFloat().coerceIn(0f, 1f)
                    } else {
                        -1f
                    }
                    onProgress(
                        MigrationProgress(
                            "正在解压迁移文件",
                            fraction,
                            "已读取 ${formatBytes(totalProcessed)}"
                        )
                    )
                }
            }
        }
        if (manifest == null) {
            throw MigrationException("不是有效的 CatMusic 迁移文件：缺少 manifest.json")
        }
        if (!File(staging, LIBRARY).isFile || !File(staging, SETTINGS).isFile) {
            throw MigrationException("迁移文件缺少歌曲数据或设置数据")
        }
        return ExtractedArchive(totalBytes = totalProcessed)
    }

    private fun allowedArchivePath(rawName: String): String? {
        val name = rawName.replace('\\', '/').trimStart('/')
        if (name.isBlank() || name.endsWith('/')) return null
        val parts = name.split('/')
        if (parts.any { it.isBlank() || it == "." || it == ".." }) {
            throw MigrationException("迁移文件包含不安全的路径")
        }
        if (parts.size == 1) {
            return parts[0].takeIf {
                it == MANIFEST || it == LIBRARY || it == SETTINGS
            }
        }
        if (parts.size == 2 && parts[0] in setOf(MUSIC, ARTWORK, LYRICS, BACKGROUNDS)) {
            if (!isPlainFileName(parts[1])) {
                throw MigrationException("迁移文件包含不安全的文件名")
            }
            return name
        }
        return null
    }

    private suspend fun parseBackup(
        staging: File,
        onProgress: (MigrationProgress) -> Unit
    ): ImportedBackup {
        onProgress(MigrationProgress("正在校验迁移数据", 0.80f, "读取歌曲与歌单"))
        val library = readJson(File(staging, LIBRARY))
        val tracksArray = library.optJSONArray("tracks") ?: JSONArray()
        if (tracksArray.length() > MAX_ENTRIES) {
            throw MigrationException("歌曲数量超出迁移限制")
        }

        val importedTracks = ArrayList<ImportedTrack>(tracksArray.length())
        val ids = HashSet<String>()
        for (index in 0 until tracksArray.length()) {
            coroutineContext.ensureActive()
            val item = tracksArray.optJSONObject(index) ?: continue
            val id = item.optString("id").trim()
            if (id.isBlank()) throw MigrationException("迁移数据中有歌曲缺少 ID")
            if (!ids.add(id)) throw MigrationException("迁移数据中有重复的歌曲 ID")
            val audioName = item.optString("audioFile").trim()
            if (!isPlainFileName(audioName)) {
                throw MigrationException("迁移数据中有无效的音频文件名")
            }
            val audio = File(staging, "$MUSIC/$audioName")
            if (!audio.isFile || audio.length() <= 0L) {
                throw MigrationException("迁移数据缺少音频文件：$audioName")
            }
            val artworkName = item.stringOrNull("artworkFile")
                ?.takeIf { isPlainFileName(it) && File(staging, "$ARTWORK/$it").isFile }
            val lyricsName = item.stringOrNull("lyricsFile")
                ?.takeIf { isPlainFileName(it) && File(staging, "$LYRICS/$it").isFile }
            val track = Track(
                id = id,
                uri = "",
                title = item.optString("title", "未知音频").ifBlank { "未知音频" },
                artist = item.optString("artist", "未知艺术家")
                    .ifBlank { "未知艺术家" },
                album = item.optString("album", "未知专辑").ifBlank { "未知专辑" },
                durationMs = item.optLong("durationMs", 0L).coerceAtLeast(0L),
                artworkFile = artworkName,
                mimeType = item.stringOrNull("mimeType"),
                addedAt = item.optLong("addedAt", 0L).coerceAtLeast(0L),
                lyricsFile = lyricsName,
                lyricOffsetMs = item.optLong("lyricOffsetMs", 0L)
                    .coerceIn(-5_000L, 5_000L),
                sourceUri = null,
                sourceName = item.stringOrNull("sourceName")
            )
            importedTracks += ImportedTrack(track = track, audioName = audioName)
        }

        val stats = parseStats(library.optJSONObject("stats"), ids)
        val playlists = parsePlaylists(library.optJSONArray("playlists"), ids)
        val quickLinks = parseQuickLinks(library.optJSONArray("quickLinks"))

        val settingsJson = readJson(File(staging, SETTINGS))
        val customBackground = settingsJson
            .stringOrNull("customHomeBackground")
            ?.takeIf {
                isPlainFileName(it) &&
                    File(staging, "$BACKGROUNDS/$it").isFile
            }
        val settings = ImportedSettings.fromJson(settingsJson, customBackground)
        val bytes = dataBytes(staging)
        onProgress(MigrationProgress("正在校验迁移数据", 0.86f, "校验完成"))
        return ImportedBackup(
            tracks = importedTracks,
            stats = stats,
            playlists = playlists,
            quickLinks = quickLinks,
            settings = settings,
            bytes = bytes
        )
    }

    private fun parseStats(json: JSONObject?, validTrackIds: Set<String>): ListeningStats {
        if (json == null) return ListeningStats()
        val tracksJson = json.optJSONObject("tracks")
        val tracks = buildMap {
            tracksJson?.keys()?.forEach { id ->
                if (id !in validTrackIds) return@forEach
                val item = tracksJson.optJSONObject(id) ?: return@forEach
                put(
                    id,
                    TrackStats(
                        listenedMs = item.optLong("listenedMs", 0L).coerceAtLeast(0L),
                        playCount = item.optInt("playCount", 0).coerceAtLeast(0),
                        lastPlayedAt = item.optLong("lastPlayedAt", 0L)
                            .coerceAtLeast(0L)
                    )
                )
            }
        }
        val dailyJson = json.optJSONObject("dailyMs")
        val daily = buildMap {
            dailyJson?.keys()?.forEach { day ->
                val value = dailyJson.optLong(day, 0L).coerceAtLeast(0L)
                if (value > 0L) put(day, value)
            }
        }
        return ListeningStats(
            totalMs = json.optLong("totalMs", 0L).coerceAtLeast(0L),
            tracks = tracks,
            dailyMs = daily
        )
    }

    private fun parsePlaylists(
        array: JSONArray?,
        validTrackIds: Set<String>
    ): List<Playlist> {
        if (array == null) return emptyList()
        val seen = HashSet<String>()
        val result = ArrayList<Playlist>(array.length())
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val id = item.optString("id").trim()
            val name = item.optString("name").trim().take(40)
            if (id.isBlank() || name.isBlank() || !seen.add(id)) continue
            val idsArray = item.optJSONArray("trackIds")
            val trackIds = buildList {
                if (idsArray != null) {
                    for (idIndex in 0 until idsArray.length()) {
                        val trackId = idsArray.optString(idIndex)
                        if (trackId in validTrackIds && trackId !in this) add(trackId)
                    }
                }
            }
            result += Playlist(
                id = id,
                name = name,
                trackIds = trackIds,
                createdAt = item.optLong("createdAt", 0L).coerceAtLeast(0L),
                updatedAt = item.optLong("updatedAt", 0L).coerceAtLeast(0L)
            )
        }
        return result
    }

    private fun parseQuickLinks(array: JSONArray?): List<QuickLink> {
        if (array == null) return emptyList()
        val result = ArrayList<QuickLink>()
        for (index in 0 until array.length()) {
            if (result.size >= MAX_QUICK_LINKS) break
            val item = array.optJSONObject(index) ?: continue
            val id = item.optString("id").trim()
            val url = item.optString("url").trim()
            if (id.isBlank() || url.isBlank()) continue
            val scheme = url.substringBefore(':', "").lowercase(Locale.ROOT)
            if (scheme != "http" && scheme != "https") continue
            result += QuickLink(
                id = id,
                title = item.optString("title").trim().ifBlank { url }.take(64),
                url = url.take(2048),
                browserPackage = item.optString("browserPackage")
                    .takeIf { it.isNotBlank() && it != "null" }
                    ?.take(200),
                browserLabel = item.optString("browserLabel")
                    .takeIf { it.isNotBlank() && it != "null" }
                    ?.take(64)
            )
        }
        return result
    }

    private suspend fun applyImport(
        context: Context,
        repository: MusicRepository,
        staging: File,
        imported: ImportedBackup,
        onProgress: (MigrationProgress) -> Unit
    ) {
        val previousSnapshot = repository.snapshot()
        val previousSettings = ImportedSettings.fromRepository(repository)
        val trash = File(context.filesDir, "migration-old-${UUID.randomUUID()}")
        trash.mkdirs()

        val directories = migrationDirectories(context, repository)
        val movedToTrash = ArrayList<Pair<File, File>>()
        var replacementStarted = false
        try {
            // Step 1: park the old private folders. Nothing is deleted yet.
            for ((name, directory) in directories) {
                if (!directory.exists()) continue
                val destination = File(trash, name)
                if (!moveDirectory(directory, destination)) {
                    throw MigrationException("无法暂存旧数据，请检查存储空间")
                }
                movedToTrash += directory to destination
            }

            // Step 2: install all validated files.
            replacementStarted = true
            for ((name, directory) in directories) {
                directory.mkdirs()
                installDirectory(File(staging, name), directory)
            }
            onProgress(MigrationProgress("正在更新歌曲库", 0.94f, "写入歌曲与文件"))

            val finalTracks = imported.tracks.map { entry ->
                val audio = File(AudioFileStore.musicDir(context), entry.audioName)
                if (!audio.isFile || audio.length() <= 0L) {
                    throw MigrationException("音频文件安装失败：${entry.audioName}")
                }
                val artwork = entry.track.artworkFile?.takeIf {
                    File(repository.artworkDir(), it).isFile
                }
                val lyrics = entry.track.lyricsFile?.takeIf {
                    File(repository.lyricsDir(), it).isFile
                }
                entry.track.copy(
                    uri = Uri.fromFile(audio).toString(),
                    artworkFile = artwork,
                    lyricsFile = lyrics
                )
            }
            repository.replaceAll(
                LibrarySnapshot(
                    tracks = finalTracks,
                    stats = imported.stats,
                    playlists = imported.playlists,
                    quickLinks = imported.quickLinks
                )
            )
            applySettings(repository, imported.settings)
            LyricDisplayLoader.clearCache(context)
            trash.deleteRecursively()
            onProgress(MigrationProgress("正在更新歌曲库", 1f, "恢复完成"))
        } catch (error: Throwable) {
            // Best-effort rollback: remove partially installed files, restore
            // the old private folders and the previous in-memory data.
            runCatching {
                if (replacementStarted) {
                    directories.forEach { (_, directory) -> directory.deleteRecursively() }
                }
                movedToTrash.forEach { (original, parked) ->
                    original.deleteRecursively()
                    if (!parked.renameTo(original)) {
                        parked.copyRecursively(original, overwrite = true)
                    }
                }
                repository.replaceAll(previousSnapshot)
                applySettings(repository, previousSettings)
                LyricDisplayLoader.clearCache(context)
            }
            trash.deleteRecursively()
            throw error
        }
    }

    private fun migrationDirectories(
        context: Context,
        repository: MusicRepository
    ): List<Pair<String, File>> = listOf(
        MUSIC to AudioFileStore.musicDir(context),
        ARTWORK to repository.artworkDir(),
        LYRICS to repository.lyricsDir(),
        BACKGROUNDS to File(context.filesDir, BACKGROUNDS)
    )

    private fun moveDirectory(source: File, destination: File): Boolean {
        if (!source.exists()) return true
        destination.parentFile?.mkdirs()
        if (source.renameTo(destination)) return true
        return runCatching {
            source.copyRecursively(destination, overwrite = true)
            source.deleteRecursively()
            true
        }.getOrDefault(false)
    }

    private fun installDirectory(source: File, destination: File) {
        if (!source.exists()) return
        source.listFiles()?.forEach { file ->
            if (!file.isFile) return@forEach
            val target = File(destination, file.name)
            if (target.exists()) target.delete()
            if (!file.renameTo(target)) {
                file.copyTo(target, overwrite = true)
                file.delete()
            }
            if (!target.isFile || target.length() <= 0L) {
                throw MigrationException("无法写入文件：${file.name}")
            }
        }
    }

    private fun applySettings(repository: MusicRepository, settings: ImportedSettings) {
        repository.setAudioReactiveEnabled(settings.audioReactiveEnabled)
        repository.setAudioVisualLevel(settings.audioVisualLevel)
        repository.setLyricFrameRate(settings.lyricFrameRate)
        repository.setLyricTranslationMode(settings.lyricTranslationMode)
        repository.setLyricMotionStyle(settings.lyricMotion)
        repository.setFadeInMs(settings.fadeInMs)
        repository.setFadeOutMs(settings.fadeOutMs)
        repository.setDesktopLyricsConfig(
            DesktopLyricsConfig(
                style = settings.desktopStyle,
                colorArgb = settings.desktopColorArgb,
                fontSizeSp = settings.desktopFontSizeSp,
                locked = settings.desktopLocked
            )
        )
        repository.setDesktopLyricsEnabled(settings.desktopLyricsEnabled)
        repository.setLibraryLayoutStyle(settings.libraryLayout)
        repository.setCustomHomeBackground(settings.customBackgroundName)
        repository.setHomeBackgroundStyle(settings.homeStyle)
    }

    private fun dataBytes(root: File): Long {
        var total = 0L
        for (name in listOf(MUSIC, ARTWORK, LYRICS, BACKGROUNDS)) {
            val directory = File(root, name)
            directory.listFiles()?.forEach { file ->
                if (file.isFile) total += file.length()
            }
        }
        return total
    }

    private fun readJson(file: File): JSONObject {
        if (!file.isFile) throw MigrationException("迁移文件缺少 ${file.name}")
        if (file.length() > MAX_JSON_BYTES) {
            throw MigrationException("迁移数据过大：${file.name}")
        }
        return try {
            JSONObject(file.readText(Charsets.UTF_8))
        } catch (error: Exception) {
            throw MigrationException("迁移数据格式错误：${file.name}")
        }
    }

    private fun validateManifest(manifest: JSONObject) {
        if (manifest.optString("format") != FORMAT) {
            throw MigrationException("这不是 CatMusic 的迁移文件")
        }
        val version = manifest.optInt("version", 0)
        if (version <= 0) throw MigrationException("迁移文件缺少版本信息")
        if (version > FORMAT_VERSION) {
            throw MigrationException("迁移文件来自更新版本的 CatMusic，请先更新本机应用")
        }
    }

    private fun isPlainFileName(name: String): Boolean =
        name.isNotBlank() &&
            name != "." &&
            name != ".." &&
            !name.contains('/') &&
            !name.contains('\\')

    private fun JSONObject.stringOrNull(key: String): String? =
        optString(key).trim().takeIf { it.isNotEmpty() && it != "null" }

    private fun formatBytes(bytes: Long): String {
        if (bytes < 1024L) return "$bytes B"
        val units = arrayOf("KB", "MB", "GB", "TB")
        var value = bytes.toDouble()
        var unit = -1
        while (value >= 1024.0 && unit < units.lastIndex) {
            value /= 1024.0
            unit++
        }
        return if (value >= 100.0) {
            "${value.roundToInt()} ${units[unit]}"
        } else {
            String.format(Locale.US, "%.1f %s", value, units[unit])
        }
    }
}

data class MigrationProgress(
    val label: String,
    /** 0..1, or a negative number when the total is not known yet. */
    val fraction: Float,
    val detail: String = ""
)

data class MigrationSummary(
    val tracks: Int,
    val playlists: Int,
    val totalListeningMs: Long,
    val bytes: Long
)

class MigrationException(message: String) : Exception(message)
