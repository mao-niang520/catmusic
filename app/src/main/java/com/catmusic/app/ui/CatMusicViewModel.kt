package com.catmusic.app.ui

import android.app.Application
import android.content.ClipData
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import com.catmusic.app.data.AudioFileStore
import com.catmusic.app.data.DataMigration
import com.catmusic.app.data.MigrationProgress
import com.catmusic.app.data.MigrationSummary
import com.catmusic.app.data.AudioVisualLevel
import com.catmusic.app.data.ArtworkTransformer
import com.catmusic.app.data.DesktopLyricsConfig
import com.catmusic.app.data.HomeBackgroundStore
import com.catmusic.app.data.HomeBackgroundStyle
import com.catmusic.app.data.ImportState
import com.catmusic.app.data.LyricMotionStyle
import com.catmusic.app.data.LibraryLayoutStyle
import com.catmusic.app.data.LyricFrameRate
import com.catmusic.app.data.LyricTranslationMode
import com.catmusic.app.data.LyricsImporter
import com.catmusic.app.data.MixedImporter
import com.catmusic.app.data.MusicImporter
import com.catmusic.app.data.MAX_QUICK_LINKS
import com.catmusic.app.data.MusicRepository
import com.catmusic.app.data.OnlineFavorite
import com.catmusic.app.data.Playlist
import com.catmusic.app.online.OnlineLibraryImporter
import com.catmusic.app.online.OnlinePlayback
import com.catmusic.app.data.QuickLink
import com.catmusic.app.data.Track
import com.catmusic.app.playback.PlaybackService
import com.catmusic.app.playback.SleepTimerState
import com.catmusic.app.util.formatCompactDuration
import com.google.common.util.concurrent.ListenableFuture
import java.io.File
import org.json.JSONObject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

class CatMusicViewModel(application: Application) : AndroidViewModel(application) {

    private val repository = MusicRepository.get(application)

    val tracks: StateFlow<List<Track>> = repository.tracks
    val stats = repository.stats
    val playlists: StateFlow<List<Playlist>> = repository.playlists
    val quickLinks: StateFlow<List<QuickLink>> = repository.quickLinks
    val onlineFavorites: StateFlow<List<OnlineFavorite>> = repository.onlineFavorites
    val onlinePlaylists: StateFlow<List<Playlist>> = repository.onlinePlaylists
    val homeBackgroundStyle: StateFlow<HomeBackgroundStyle> =
        repository.homeBackgroundStyle
    val customHomeBackground: StateFlow<String?> = repository.customHomeBackground
    val audioReactiveEnabled: StateFlow<Boolean> = repository.audioReactiveEnabled
    val audioVisualLevel: StateFlow<AudioVisualLevel> = repository.audioVisualLevel
    val lyricFrameRate: StateFlow<LyricFrameRate> = repository.lyricFrameRate
    val lyricTranslationMode: StateFlow<LyricTranslationMode> =
        repository.lyricTranslationMode
    val lyricMotion: StateFlow<LyricMotionStyle> =
        repository.lyricMotion
    val fadeInMs: StateFlow<Int> = repository.fadeInMs
    val fadeOutMs: StateFlow<Int> = repository.fadeOutMs
    val desktopLyricsEnabled: StateFlow<Boolean> = repository.desktopLyricsEnabled
    val desktopLyricsConfig: StateFlow<DesktopLyricsConfig> = repository.desktopLyricsConfig
    val libraryLayoutStyle: StateFlow<LibraryLayoutStyle> = repository.libraryLayoutStyle
    val sleepTimerRemainingMs: StateFlow<Long> = SleepTimerState.remainingMs
    val sleepTimerTotalMs: StateFlow<Long> = SleepTimerState.totalMs

    private val _controller = MutableStateFlow<MediaController?>(null)
    val controller: StateFlow<MediaController?> = _controller.asStateFlow()

    private val _importState = MutableStateFlow<ImportState>(ImportState.Idle)
    val importState: StateFlow<ImportState> = _importState.asStateFlow()

    private val _migrationProgress = MutableStateFlow<MigrationProgress?>(null)
    val migrationProgress: StateFlow<MigrationProgress?> =
        _migrationProgress.asStateFlow()

    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 6)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var importJob: Job? = null
    private var migrationJob: Job? = null
    private var onlinePlayJob: Job? = null
    private val onlineSaving = HashSet<String>()
    private val _onlineSavingKeys = MutableStateFlow<Set<String>>(emptySet())
    val onlineSavingKeys: StateFlow<Set<String>> = _onlineSavingKeys.asStateFlow()

    private val controllerListener = object : Player.Listener {
        override fun onPlayerError(error: PlaybackException) {
            _messages.tryEmit("这个文件暂时无法播放，已尝试跳到下一首")
        }
    }

    init {
        connectPlayer()
        migrateLegacyAudioCopies()
    }

    /**
     * Versions before 1.2 used external document URIs directly. Copy any such
     * legacy entries into app-private storage so deleting the original file
     * cannot break the library. New imports are copied during import already.
     */
    private fun migrateLegacyAudioCopies() {
        viewModelScope.launch {
            val app = getApplication<Application>()
            val legacy = repository.tracks.value.filter { track ->
                track.uri.isNotBlank() && !AudioFileStore.isManagedUri(app, track.uri)
            }
            if (legacy.isEmpty()) return@launch
            val migrated = withContext(Dispatchers.IO) {
                var count = 0
                legacy.forEach { track ->
                    val source = runCatching { Uri.parse(track.uri) }.getOrNull() ?: return@forEach
                    val displayName = AudioFileStore.queryDisplayName(app, source) ?: track.title
                    val mimeType = runCatching { app.contentResolver.getType(source) }.getOrNull()
                        ?: track.mimeType
                    val copy = AudioFileStore.copyToManaged(
                        context = app,
                        trackId = track.id,
                        sourceUri = source,
                        displayName = displayName,
                        mimeType = mimeType
                    ) ?: return@forEach
                    if (repository.tracks.value.any { it.id == track.id }) {
                        repository.updateTrackUri(
                            trackId = track.id,
                            uri = Uri.fromFile(copy).toString(),
                            sourceUri = track.uri,
                            sourceName = displayName
                        )
                        count++
                    } else {
                        copy.delete()
                    }
                }
                count
            }
            if (migrated > 0) {
                _messages.tryEmit("已将 $migrated 首旧歌曲保存到软件内，删除原文件不再影响播放")
            }
        }
    }

    private fun connectPlayer() {
        val app = getApplication<Application>()
        val token = SessionToken(
            app,
            ComponentName(app, PlaybackService::class.java)
        )
        val future = MediaController.Builder(app, token).buildAsync()
        controllerFuture = future
        future.addListener({
            runCatching { future.get() }
                .onSuccess { controller ->
                    controller.addListener(controllerListener)
                    _controller.value = controller
                }
                .onFailure { error ->
                    Log.e(TAG, "Could not connect to playback service", error)
                    _messages.tryEmit("播放器连接失败，请重新打开 CatMusic")
                }
        }, ContextCompat.getMainExecutor(app))
    }

    fun playTrack(track: Track, queue: List<Track>) {
        if (migrationJob?.isActive == true) {
            _messages.tryEmit("正在迁移数据，请稍候再播放")
            return
        }
        val player = _controller.value
        if (player == null) {
            _messages.tryEmit("播放器正在启动，请稍后再试")
            return
        }
        if (player.currentMediaItem?.mediaId == track.id &&
            player.playbackState != Player.STATE_IDLE
        ) {
            if (player.playbackState == Player.STATE_ENDED) {
                player.seekToDefaultPosition()
            }
            player.play()
            return
        }
        val queueToUse = if (queue.any { it.id == track.id }) queue else listOf(track)
        val index = queueToUse.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
        player.setMediaItems(queueToUse.map(::toMediaItem))
        player.seekTo(index, 0L)
        player.prepare()
        player.play()
    }

    fun playQueueFromStart(track: Track, queue: List<Track>) {
        if (migrationJob?.isActive == true) {
            _messages.tryEmit("正在迁移数据，请稍候再播放")
            return
        }
        val player = _controller.value
        if (player == null) {
            _messages.tryEmit("播放器正在启动，请稍后再试")
            return
        }
        val queueToUse = if (queue.any { it.id == track.id }) queue else listOf(track)
        val index = queueToUse.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
        player.setMediaItems(queueToUse.map(::toMediaItem))
        player.seekTo(index, 0L)
        player.prepare()
        player.play()
    }

    /**
     * Resolves collected online songs and plays them through the normal Media3
     * queue, so the player page, mini player, notification, lyrics and artwork
     * are identical to local playback. No tab switch, no WebView.
     */
    fun playOnlineFavorites(favorites: List<OnlineFavorite>, startKey: String?) {
        if (favorites.isEmpty()) return
        if (migrationJob?.isActive == true) {
            _messages.tryEmit("正在迁移数据，请稍候再播放")
            return
        }
        val player = _controller.value
        if (player == null) {
            _messages.tryEmit("播放器正在启动，请稍后再试")
            return
        }
        onlinePlayJob?.cancel()
        onlinePlayJob = viewModelScope.launch {
            val semaphore = Semaphore(4)
            val resolved = coroutineScope {
                favorites.map { favorite ->
                    async(Dispatchers.IO) {
                        semaphore.withPermit {
                            withTimeoutOrNull(RESOLVE_TIMEOUT_MS) {
                                OnlinePlayback.resolve(getApplication(), favorite)
                            }
                        }
                    }
                }.awaitAll()
            }
            val tracks = resolved.filterNotNull().map { it.track }
            if (tracks.isEmpty()) {
                _messages.tryEmit("暂时无法解析这些在线歌曲，请检查网络后重试")
                return@launch
            }
            val targetId = startKey ?: favorites.first().key
            val index = tracks.indexOfFirst { it.id == targetId }.coerceAtLeast(0)
            player.setMediaItems(tracks.map(::toMediaItem), index, 0L)
            player.prepare()
            player.play()
        }
    }

    /**
     * Starts an account playlist immediately and appends the rest of its
     * songs while they resolve. This keeps a 200-song playlist from blocking
     * the first play and avoids resolving the whole list in one burst.
     */
    fun playAccountPlaylist(favorites: List<OnlineFavorite>) {
        if (favorites.isEmpty()) return
        if (migrationJob?.isActive == true) {
            _messages.tryEmit("正在迁移数据，请稍候再播放")
            return
        }
        val player = _controller.value
        if (player == null) {
            _messages.tryEmit("播放器正在启动，请稍后再试")
            return
        }
        onlinePlayJob?.cancel()
        onlinePlayJob = viewModelScope.launch {
            val first = withTimeoutOrNull(RESOLVE_TIMEOUT_MS) {
                withContext(Dispatchers.IO) {
                    OnlinePlayback.resolve(getApplication(), favorites.first())
                }
            }
            if (first == null) {
                _messages.tryEmit("暂时无法解析这张歌单的第一首歌，请检查网络后重试")
                return@launch
            }
            player.setMediaItems(listOf(toMediaItem(first.track)))
            player.prepare()
            player.play()

            val semaphore = Semaphore(3)
            coroutineScope {
                val pending = favorites.drop(1).map { favorite ->
                    async(Dispatchers.IO) {
                        semaphore.withPermit {
                            withTimeoutOrNull(RESOLVE_TIMEOUT_MS) {
                                OnlinePlayback.resolve(getApplication(), favorite)
                            }
                        }
                    }
                }
                for (entry in pending) {
                    if (!isActive) break
                    val resolved = entry.await() ?: continue
                    runCatching { player.addMediaItem(toMediaItem(resolved.track)) }
                }
            }
        }
    }

    /**
     * Saves the online song that is currently playing into the local library.
     * The audio is downloaded, imported with its cover/lyrics, and the time
     * already listened to online is merged onto the new local track id.
     */
    fun saveOnlineTrack(trackId: String) {
        val entry = OnlinePlayback.resolved(trackId)
        if (entry == null) {
            _messages.tryEmit("这首歌还没准备好，请播放几秒后再保存")
            return
        }
        if (onlineAlreadyDownloaded(entry.favorite)) {
            _messages.tryEmit("《${entry.track.title}》已经保存到音乐馆了")
            return
        }
        saveOnlineEntry(entry)
    }

    /** Saves one collected song even when it has not been played yet. */
    fun saveOnlineFavorite(favorite: OnlineFavorite) {
        if (!repository.isOnlineFavorite(favorite.key)) {
            repository.toggleOnlineFavorite(favorite)
        }
        if (onlineAlreadyDownloaded(favorite)) {
            _messages.tryEmit("《${favorite.title}》已经保存到音乐馆了")
            return
        }
        viewModelScope.launch {
            val entry = OnlinePlayback.resolved(favorite.key)
                ?: withTimeoutOrNull(RESOLVE_TIMEOUT_MS) {
                    OnlinePlayback.resolve(getApplication(), favorite)
                }
            if (entry == null) {
                _messages.tryEmit("暂时无法解析这首歌，请检查网络后再试")
                return@launch
            }
            if (onlineAlreadyDownloaded(favorite)) {
                _messages.tryEmit("《${favorite.title}》已经保存到音乐馆了")
                return@launch
            }
            saveOnlineEntry(entry)
        }
    }

    private fun onlineAlreadyDownloaded(favorite: OnlineFavorite): Boolean {
        val libraryId = OnlinePlayback.libraryTrackId(favorite)
        return libraryId.isNotBlank() &&
            repository.tracks.value.any { it.id == libraryId }
    }

    private fun saveOnlineEntry(entry: OnlinePlayback.Resolved) {
        val key = entry.favorite.key
        val added = synchronized(onlineSaving) { onlineSaving.add(key) }
        if (!added) return
        _onlineSavingKeys.value = synchronized(onlineSaving) { onlineSaving.toSet() }
        viewModelScope.launch {
            val app = getApplication<Application>()
            var audio: File? = null
            try {
                _messages.tryEmit("正在下载《${entry.track.title}》…")
                var lastStep = 0
                audio = OnlinePlayback.downloadAudio(app, entry) { fraction ->
                    if (fraction < 0f) return@downloadAudio
                    val step = (fraction * 4f).toInt().coerceIn(0, 4)
                    if (step > lastStep && step < 4) {
                        lastStep = step
                        _messages.tryEmit("正在下载《${entry.track.title}》$step/4")
                    }
                }
                val downloaded = audio
                if (downloaded == null || !downloaded.exists()) {
                    _messages.tryEmit("下载失败，请检查网络后重试")
                    return@launch
                }
                val cover = OnlinePlayback.coverFile(app, entry.favorite)
                val result = withContext(Dispatchers.IO) {
                    OnlineLibraryImporter.importDownloaded(
                        app,
                        entry.resolvedJson,
                        downloaded,
                        cover,
                        true
                    )
                }
                val json = runCatching { JSONObject(result) }.getOrNull()
                if (json == null || !json.optBoolean("ok")) {
                    val error = json?.optString("error")?.takeIf { it.isNotBlank() }
                    _messages.tryEmit(error ?: "保存失败，请稍后再试")
                    return@launch
                }
                val newId = json.optString("trackId")
                if (newId.isNotBlank()) {
                    repository.mergeTrackStats(key, newId)
                    switchPlaybackToLocalTrack(key, newId)
                }
                _messages.tryEmit(
                    if (json.optBoolean("alreadyExists")) {
                        "《${entry.track.title}》已经在音乐馆里"
                    } else {
                        "已保存到音乐馆：《${entry.track.title}》"
                    }
                )
            } catch (error: Throwable) {
                _messages.tryEmit("保存失败，请稍后再试")
            } finally {
                audio?.delete()
                val remaining = synchronized(onlineSaving) {
                    onlineSaving.remove(key)
                    onlineSaving.toSet()
                }
                _onlineSavingKeys.value = remaining
            }
        }
    }

    /**
     * After a successful save the still-playing online item is swapped for the
     * imported local file at the same position, so the rest of the session is
     * counted on the library track that just appeared in 音乐馆.
     */
    private fun switchPlaybackToLocalTrack(onlineKey: String, localId: String) {
        val player = _controller.value ?: return
        if (player.currentMediaItem?.mediaId != onlineKey) return
        val index = player.currentMediaItemIndex
        if (index < 0) return
        val local = repository.tracks.value.firstOrNull { it.id == localId } ?: return
        val position = player.currentPosition
        val wasPlaying = player.isPlaying
        runCatching {
            player.replaceMediaItem(index, toMediaItem(local))
            player.seekTo(index, position.coerceAtLeast(0L))
            if (wasPlaying) player.play()
        }
    }

    fun togglePlayback() {
        val player = _controller.value ?: return
        if (player.currentMediaItem == null) return
        // The service fades the player's own volume before the actual pause
        // and fades back in on resume, so the UI toggle and the sleep timer
        // use the same audio path.
        sendSessionCommand(SleepTimerState.ACTION_FADE_TOGGLE)
    }

    /**
     * Pause local playback only when the online preview actually starts.
     * Merely opening the Online tab must not interrupt the local queue.
     */
    fun pausePlayback() {
        val player = _controller.value ?: return
        if (player.currentMediaItem == null || !player.isPlaying) return
        sendSessionCommand(SleepTimerState.ACTION_FADE_TOGGLE)
    }

    fun setSleepTimer(minutes: Int) {
        if (minutes <= 0) {
            clearSleepTimer()
            return
        }
        val args = Bundle().apply {
            putInt(SleepTimerState.ARG_SLEEP_MINUTES, minutes)
        }
        sendSessionCommand(SleepTimerState.ACTION_SET_SLEEP_TIMER, args)
        _messages.tryEmit("$minutes 分钟后淡出并暂停")
    }

    fun clearSleepTimer() {
        sendSessionCommand(SleepTimerState.ACTION_CLEAR_SLEEP_TIMER)
        _messages.tryEmit("定时暂停已关闭")
    }

    private fun sendSessionCommand(action: String, args: Bundle = Bundle.EMPTY) {
        val player = _controller.value ?: return
        runCatching {
            player.sendCustomCommand(SessionCommand(action, Bundle.EMPTY), args)
        }.onFailure {
            Log.w(TAG, "Could not send session command $action", it)
        }
    }

    fun next() {
        _controller.value?.seekToNextMediaItem()
    }

    fun previous() {
        // A deliberate previous tap always changes track. Media3's helper
        // restarts the current item when it has been playing for a few
        // seconds; users expect "previous" to mean the previous song.
        _controller.value?.seekToPreviousMediaItem()
    }

    fun seekTo(positionMs: Long) {
        _controller.value?.seekTo(positionMs.coerceAtLeast(0L))
    }

    fun setLyricOffset(trackId: String, offsetMs: Long) {
        repository.setTrackLyricOffset(trackId, offsetMs)
    }

    fun toggleShuffle() {
        val player = _controller.value ?: return
        player.shuffleModeEnabled = !player.shuffleModeEnabled
    }

    fun cycleRepeatMode() {
        val player = _controller.value ?: return
        player.repeatMode = when (player.repeatMode) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
        _messages.tryEmit(
            when (player.repeatMode) {
                Player.REPEAT_MODE_ALL -> "循环模式：列表循环"
                Player.REPEAT_MODE_ONE -> "循环模式：单曲循环"
                else -> "循环模式：已关闭"
            }
        )
    }

    fun importDocumentUris(uris: List<Uri>) {
        startImport(uris)
    }

    /**
     * One picker selection may contain audio, .lrc/.txt lyrics and cover
     * images. They are split by [MixedImporter] and paired by file name.
     */
    fun importMixedDocumentUris(uris: List<Uri>) {
        startImport(uris)
    }

    private fun startImport(uris: List<Uri>) {
        if (uris.isEmpty() || importJob?.isActive == true) return
        importJob = viewModelScope.launch {
            _importState.value = ImportState.Importing(0, uris.size, 0)
            try {
                val outcome = MixedImporter.importMixed(
                    context = getApplication(),
                    rawUris = uris,
                    skipTrackIds = repository.tracks.value.mapTo(HashSet()) { it.id }
                ) { processed, total, parsed ->
                    _importState.value = ImportState.Importing(processed, total, parsed)
                }
                if (outcome.audioCount == 0) {
                    _importState.value = ImportState.Failed(
                        "没有找到音频文件，歌词和封面需要和歌曲一起选择"
                    )
                    return@launch
                }
                finishImport(
                    importedTracks = outcome.tracks,
                    skipped = outcome.skipped,
                    failed = outcome.failed,
                    lyricsMatched = outcome.lyricsMatched,
                    coversMatched = outcome.coversMatched
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                Log.e(TAG, "Import failed", error)
                _importState.value = ImportState.Failed("导入失败：${error.message ?: "未知错误"}")
            }
        }
    }

    fun importFolder(treeUri: Uri) {
        if (importJob?.isActive == true) return
        importJob = viewModelScope.launch {
            _importState.value = ImportState.Scanning
            try {
                val uris = MusicImporter.collectTreeUris(
                    context = getApplication(),
                    treeUri = treeUri,
                    includeCompanions = true
                )
                if (uris.isEmpty()) {
                    _importState.value = ImportState.Finished(imported = 0, skipped = 0, failed = 0)
                    return@launch
                }
                _importState.value = ImportState.Importing(0, uris.size, 0)
                val outcome = MixedImporter.importMixed(
                    context = getApplication(),
                    rawUris = uris,
                    skipTrackIds = repository.tracks.value.mapTo(HashSet()) { it.id }
                ) { processed, total, parsed ->
                    _importState.value = ImportState.Importing(processed, total, parsed)
                }
                finishImport(
                    importedTracks = outcome.tracks,
                    skipped = outcome.skipped,
                    failed = outcome.failed,
                    lyricsMatched = outcome.lyricsMatched,
                    coversMatched = outcome.coversMatched
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                Log.e(TAG, "Folder import failed", error)
                _importState.value = ImportState.Failed("导入失败：${error.message ?: "未知错误"}")
            }
        }
    }

    private fun finishImport(
        importedTracks: List<Track>,
        skipped: Int = 0,
        failed: Int = 0,
        lyricsMatched: Int = 0,
        coversMatched: Int = 0
    ) {
        val added = repository.addTracks(importedTracks)
        val duplicates = (importedTracks.size - added).coerceAtLeast(0)
        _importState.value = ImportState.Finished(
            imported = added,
            skipped = skipped,
            failed = failed,
            duplicates = duplicates,
            lyricsMatched = lyricsMatched,
            coversMatched = coversMatched
        )
    }

    fun acknowledgeImportState() {
        _importState.value = ImportState.Idle
    }

    fun cancelImport() {
        importJob?.cancel()
        importJob = null
        if (_importState.value !is ImportState.Idle) {
            _importState.value = ImportState.Idle
            _messages.tryEmit("已取消导入")
        }
    }

    fun removeTrack(track: Track) {
        _controller.value?.let { player ->
            if (player.currentMediaItem?.mediaId == track.id) {
                player.stop()
                player.clearMediaItems()
            } else {
                val indices = (0 until player.mediaItemCount).filter { index ->
                    player.getMediaItemAt(index).mediaId == track.id
                }
                indices.asReversed().forEach { index ->
                    player.removeMediaItem(index)
                }
            }
        }
        repository.removeTrack(track.id)
        _messages.tryEmit("已从软件中删除《${track.title}》，原文件不受影响")
    }

    fun clearLibrary() {
        _controller.value?.let { player ->
            player.stop()
            player.clearMediaItems()
        }
        repository.clearLibrary()
        _messages.tryEmit("音乐库、歌单和软件内音频副本已清空")
    }

    fun resetStatistics() {
        repository.resetStatistics()
        _messages.tryEmit("听歌统计已归零")
    }

    /** Saves a migration ZIP through the system document picker. */
    fun saveMigrationFile(uri: Uri) {
        startMigration(
            initialLabel = "正在导出迁移文件",
            successMessage = { summary ->
                "迁移文件已保存：${summary.tracks} 首歌曲 · ${summary.playlists} 个歌单"
            }
        ) { app, report ->
            DataMigration.exportToUri(app, repository, uri, report)
        }
    }

    /**
     * Builds the ZIP in cache and hands it to the Android share sheet, which is
     * the quickest route to Nearby Share, Bluetooth, WeChat or a file manager.
     */
    fun shareMigrationFile() {
        startMigration(
            initialLabel = "正在准备迁移文件",
            successMessage = {
                "迁移文件已生成，请选择发送方式"
            }
        ) { app, report ->
            val file = DataMigration.createShareArchive(app, repository, report)
            launchMigrationShare(app, file)
            MigrationSummary(
                tracks = repository.tracks.value.size,
                playlists = repository.playlists.value.size,
                totalListeningMs = repository.stats.value.totalMs,
                bytes = file.length()
            )
        }
    }

    /**
     * Replaces the local library with a validated migration archive. Playback
     * is stopped first because the old private audio files are being replaced.
     */
    fun importMigrationFile(uri: Uri) {
        startMigration(
            initialLabel = "正在导入迁移文件",
            stopPlayback = true,
            successMessage = { summary ->
                val desktopNote = if (repository.desktopLyricsEnabled.value) {
                    "；桌面歌词需在新手机重新授权"
                } else {
                    ""
                }
                "已恢复 ${summary.tracks} 首歌曲 · ${summary.playlists} 个歌单 · " +
                    "累计听歌 ${formatCompactDuration(summary.totalListeningMs)}$desktopNote"
            }
        ) { app, report ->
            DataMigration.importFrom(app, repository, uri, report)
        }
    }

    private fun startMigration(
        initialLabel: String,
        stopPlayback: Boolean = false,
        successMessage: (MigrationSummary) -> String,
        block: suspend (Application, (MigrationProgress) -> Unit) -> MigrationSummary
    ) {
        if (migrationJob?.isActive == true) {
            _messages.tryEmit("正在处理迁移文件，请稍候")
            return
        }
        if (importJob?.isActive == true) {
            _messages.tryEmit("请先等待当前导入完成")
            return
        }
        migrationJob = viewModelScope.launch {
            _migrationProgress.value = MigrationProgress(initialLabel, 0f, "准备中")
            if (stopPlayback) {
                _controller.value?.let { player ->
                    player.pause()
                    player.stop()
                    player.clearMediaItems()
                }
            }
            val report: (MigrationProgress) -> Unit = { progress ->
                _migrationProgress.value = progress
            }
            try {
                val summary = block(getApplication(), report)
                _messages.tryEmit(successMessage(summary))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                _messages.tryEmit(
                    error.message?.takeIf { it.isNotBlank() }
                        ?: "迁移失败，请确认备份文件完整"
                )
            } finally {
                _migrationProgress.value = null
            }
        }
    }

    private fun launchMigrationShare(app: Application, file: File) {
        val uri = FileProvider.getUriForFile(
            app,
            "${app.packageName}.fileprovider",
            file
        )
        val send = Intent(Intent.ACTION_SEND).apply {
            type = DataMigration.MIME_TYPE
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = ClipData.newRawUri("CatMusic migration", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, "发送 CatMusic 迁移文件").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        app.startActivity(chooser)
    }

    fun updateTrackMetadata(track: Track, title: String, artist: String, album: String) {
        repository.updateTrackMetadata(track.id, title, artist, album)
        _messages.tryEmit("歌曲信息已保存")
    }

    fun createPlaylist(name: String) {
        val playlist = repository.createPlaylist(name) ?: return
        _messages.tryEmit("歌单「${playlist.name}」已创建")
    }

    fun renamePlaylist(playlistId: String, name: String) {
        if (repository.renamePlaylist(playlistId, name)) {
            _messages.tryEmit("歌单已重命名")
        }
    }

    fun deletePlaylist(playlistId: String) {
        repository.deletePlaylist(playlistId)
        _messages.tryEmit("歌单已删除，歌曲仍保留在音乐馆")
    }

    fun addTracksToPlaylist(playlistId: String, trackIds: List<String>) {
        val added = repository.addTracksToPlaylist(playlistId, trackIds)
        if (added > 0) {
            _messages.tryEmit("已添加 $added 首歌曲到歌单")
        }
    }

    fun removeTrackFromPlaylist(playlistId: String, trackId: String) {
        repository.removeTrackFromPlaylist(playlistId, trackId)
    }

    fun moveTrackInPlaylist(playlistId: String, trackId: String, offset: Int) {
        repository.moveTrackInPlaylist(playlistId, trackId, offset)
    }

    fun removeOnlineFavorite(key: String) {
        repository.removeOnlineFavorite(key)
        _messages.tryEmit("已取消收藏")
    }

    fun createOnlinePlaylist(name: String): Playlist? {
        val playlist = repository.createOnlinePlaylist(name)
        if (playlist == null) {
            _messages.tryEmit("无法创建在线歌单，请检查名称或数量")
        } else {
            _messages.tryEmit("在线歌单「${playlist.name}」已创建")
        }
        return playlist
    }

    fun renameOnlinePlaylist(playlistId: String, name: String) {
        if (repository.renameOnlinePlaylist(playlistId, name)) {
            _messages.tryEmit("在线歌单已重命名")
        }
    }

    fun deleteOnlinePlaylist(playlistId: String) {
        repository.deleteOnlinePlaylist(playlistId)
        _messages.tryEmit("在线歌单已删除，收藏的歌曲仍在「全部收藏」里")
    }

    fun addFavoritesToOnlinePlaylist(playlistId: String, keys: List<String>) {
        val added = repository.addFavoritesToOnlinePlaylist(playlistId, keys)
        _messages.tryEmit(
            if (added > 0) "已加入在线歌单" else "这些歌曲已经在该歌单里了"
        )
    }

    fun removeFavoriteFromOnlinePlaylist(playlistId: String, key: String) {
        repository.removeFavoriteFromOnlinePlaylist(playlistId, key)
    }

    fun setAudioReactiveEnabled(enabled: Boolean) {
        repository.setAudioReactiveEnabled(enabled)
    }

    fun setAudioVisualLevel(level: AudioVisualLevel) {
        repository.setAudioVisualLevel(level)
    }

    fun setLyricFrameRate(rate: LyricFrameRate) {
        repository.setLyricFrameRate(rate)
    }

    fun setLyricTranslationMode(mode: LyricTranslationMode) {
        repository.setLyricTranslationMode(mode)
    }

    fun setLyricMotionStyle(motion: LyricMotionStyle) {
        repository.setLyricMotionStyle(motion)
    }

    fun setFadeInMs(value: Int) {
        repository.setFadeInMs(value)
    }

    fun setFadeOutMs(value: Int) {
        repository.setFadeOutMs(value)
    }

    fun setDesktopLyricsEnabled(enabled: Boolean) {
        repository.setDesktopLyricsEnabled(enabled)
    }

    fun setDesktopLyricsConfig(config: DesktopLyricsConfig) {
        repository.setDesktopLyricsConfig(config)
    }

    /** Locked lyrics ignore every touch; unlock happens from the notification. */
    fun setDesktopLyricsLocked(locked: Boolean) {
        repository.setDesktopLyricsConfig(
            repository.desktopLyricsConfig.value.copy(locked = locked)
        )
    }

    fun setLibraryLayoutStyle(style: LibraryLayoutStyle) {
        repository.setLibraryLayoutStyle(style)
    }

    fun saveQuickLink(link: QuickLink) {
        if (!repository.saveQuickLink(link)) {
            _messages.tryEmit("最多只能保存 $MAX_QUICK_LINKS 个网页快捷方式")
        }
    }

    fun deleteQuickLink(id: String) {
        repository.deleteQuickLink(id)
    }

    fun setHomeBackgroundStyle(style: HomeBackgroundStyle) {
        repository.setHomeBackgroundStyle(style)
    }

    fun importCustomHomeBackground(uri: Uri) {
        viewModelScope.launch {
            val app = getApplication<Application>()
            val old = repository.customHomeBackground.value
            val fileName = runCatching {
                HomeBackgroundStore.import(app, uri)
            }.getOrNull()
            if (fileName != null) {
                repository.setCustomHomeBackground(fileName)
                repository.setHomeBackgroundStyle(HomeBackgroundStyle.CUSTOM)
                if (!old.isNullOrBlank() && old != fileName) {
                    HomeBackgroundStore.delete(app, old)
                }
                _messages.tryEmit("主界面背景已更新")
            } else {
                _messages.tryEmit("背景图片导入失败，请换一张图片试试")
            }
        }
    }

    fun clearCustomHomeBackground() {
        val app = getApplication<Application>()
        val old = repository.customHomeBackground.value
        repository.setCustomHomeBackground(null)
        repository.setHomeBackgroundStyle(HomeBackgroundStyle.METABALL)
        HomeBackgroundStore.delete(app, old)
        _messages.tryEmit("已恢复默认极光背景")
    }

    fun setCustomArtwork(trackId: String, uri: Uri) {
        viewModelScope.launch {
            val oldArtwork = repository.tracks.value.firstOrNull { it.id == trackId }?.artworkFile
            val fileName = runCatching {
                ArtworkTransformer.import(getApplication(), trackId, uri)
            }.getOrNull()
            if (fileName != null) {
                repository.updateTrackArtwork(trackId, fileName)
                if (!oldArtwork.isNullOrBlank() &&
                    oldArtwork != fileName &&
                    oldArtwork != "$trackId.jpg"
                ) {
                    repository.artworkFile(oldArtwork)?.delete()
                }
                _messages.tryEmit("专辑封面已更新")
            } else {
                _messages.tryEmit("封面导入失败，请换一张图片试试")
            }
        }
    }

    fun resetArtwork(track: Track) {
        val defaultArtwork = repository.defaultArtworkFileName(track.id)
        repository.updateTrackArtwork(track.id, defaultArtwork)
        if (!track.artworkFile.isNullOrBlank() &&
            track.artworkFile != defaultArtwork &&
            track.artworkFile != "${track.id}.jpg"
        ) {
            repository.artworkFile(track.artworkFile)?.delete()
        }
        _messages.tryEmit(
            if (defaultArtwork != null) "已恢复内嵌封面" else "已恢复默认渐变封面"
        )
    }

    fun importLyrics(trackId: String, uri: Uri) {
        viewModelScope.launch {
            val oldLyrics = repository.tracks.value.firstOrNull { it.id == trackId }?.lyricsFile
            val fileName = runCatching {
                LyricsImporter.import(getApplication(), trackId, uri)
            }.getOrNull()
            if (fileName != null) {
                repository.updateTrackLyrics(trackId, fileName)
                if (!oldLyrics.isNullOrBlank() && oldLyrics != fileName) {
                    repository.lyricsFile(oldLyrics)?.delete()
                }
                _messages.tryEmit("歌词已导入，轻点“歌词”胶囊即可查看")
            } else {
                _messages.tryEmit("歌词读取失败，请选择 LRC 或 UTF-8/GBK 文本")
            }
        }
    }

    private fun toMediaItem(track: Track): MediaItem {
        val extras = Bundle().apply {
            track.lyricsFile?.let { putString(OnlinePlayback.EXTRA_LYRICS_FILE, it) }
            track.sourceName?.let { putString(OnlinePlayback.EXTRA_SOURCE_NAME, it) }
        }
        val metadata = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artist)
            .setAlbumTitle(track.album)
            .setExtras(extras)
            .apply {
                repository.artworkFile(track.artworkFile)?.let {
                    setArtworkUri(Uri.fromFile(it))
                }
            }
            .build()

        return MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(track.uri)
            .apply { track.mimeType?.let { setMimeType(it) } }
            .setMediaMetadata(metadata)
            .build()
    }

    override fun onCleared() {
        _controller.value?.let { player ->
            player.removeListener(controllerListener)
            _controller.value = null
        }
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        super.onCleared()
    }

    companion object {
        private const val TAG = "CatMusicViewModel"
        private const val RESOLVE_TIMEOUT_MS = 15_000L
    }
}
