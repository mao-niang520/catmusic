package com.catmusic.app.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Reads the signed-in user's playlists and their songs without adding a
 * dependency. Every request has a timeout and callers get a readable error.
 */
object AccountPlaylists {
    const val NETEASE = "netease"
    const val QQ = "qq"

    data class Playlist(
        val id: String,
        val name: String,
        val cover: String?,
        val count: Int
    )

    private const val UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    fun hasSession(platform: String, cookie: String): Boolean {
        if (cookie.isBlank()) return false
        return if (platform == NETEASE) {
            cookie.contains("MUSIC_U=")
        } else {
            Regex("(^|;)\\s*(qqmusic_key|qm_keyst)=").containsMatchIn(cookie)
        }
    }

    suspend fun loadProfile(
        context: Context,
        platform: String,
        cookie: String
    ): Result<AccountProfile> = withContext(Dispatchers.IO) {
        runCatching {
            if (!hasSession(platform, cookie)) error("登录状态已失效，请重新扫码")
            if (platform == NETEASE) {
                val root = requestJson(
                    "https://music.163.com/api/nuser/account/get",
                    cookie,
                    "https://music.163.com/"
                )
                val profile = root.optJSONObject("profile")
                    ?: error("无法读取网易云账号信息")
                val uid = profile.optString("userId").ifBlank { profile.optString("id") }
                if (uid.isBlank()) error("无法读取网易云账号 ID")
                AccountProfile(
                    platform = platform,
                    cookie = cookie,
                    nickname = profile.optString("nickname")
                        .ifBlank { AccountSession.defaultName(platform) },
                    uid = uid,
                    avatar = profile.optString("avatarUrl").takeIf { it.isNotBlank() }
                )
            } else {
                val uid = qqUin(cookie) ?: error("无法读取 QQ 音乐账号信息")
                AccountProfile(
                    platform = platform,
                    cookie = cookie,
                    nickname = "QQ 音乐用户",
                    uid = uid,
                    avatar = "https://q1.qlogo.cn/g?b=qq&nk=$uid&s=100"
                )
            }
        }
    }

    suspend fun playlists(
        context: Context,
        platform: String
    ): Result<List<Playlist>> = withContext(Dispatchers.IO) {
        runCatching {
            val profile = AccountSession.load(context, platform)
                ?: error("还没有登录${platformName(platform)}")
            if (platform == NETEASE) neteasePlaylists(profile)
            else qqPlaylists(profile)
        }
    }

    suspend fun tracks(
        context: Context,
        platform: String,
        playlistId: String
    ): Result<List<OnlineFavorite>> = withContext(Dispatchers.IO) {
        runCatching {
            val profile = AccountSession.load(context, platform)
                ?: error("还没有登录${platformName(platform)}")
            if (platform == NETEASE) neteaseTracks(profile, playlistId)
            else qqTracks(profile, playlistId)
        }
    }

    private fun neteasePlaylists(profile: AccountProfile): List<Playlist> {
        val url = "https://music.163.com/api/user/playlist?uid=${enc(profile.uid)}" +
            "&limit=1000&offset=0&includeVideo=true"
        val root = requestJson(url, profile.cookie, "https://music.163.com/")
        val array = root.optJSONArray("playlist") ?: JSONArray()
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id")
                if (id.isBlank()) continue
                add(
                    Playlist(
                        id = id,
                        name = item.optString("name").ifBlank { "未命名歌单" },
                        cover = item.optString("coverImgUrl").takeIf { it.startsWith("http") },
                        count = item.optInt("trackCount", 0)
                    )
                )
            }
        }
    }

    private fun neteaseTracks(profile: AccountProfile, playlistId: String): List<OnlineFavorite> {
        val root = requestJson(
            "https://music.163.com/api/v6/playlist/detail?id=${enc(playlistId)}&n=1000&s=0",
            profile.cookie,
            "https://music.163.com/"
        )
        val playlist = root.optJSONObject("playlist")
            ?: root.optJSONObject("result")
            ?: root.optJSONObject("data")
            ?: error("歌单不存在或没有权限")
        val songs = playlist.optJSONArray("tracks") ?: JSONArray()
        val result = ArrayList<OnlineFavorite>(songs.length())
        for (i in 0 until songs.length()) {
            val song = songs.optJSONObject(i) ?: continue
            favoriteFromNetease(song)?.let(result::add)
        }
        // A large playlist may expose only its first page as full tracks.
        val ids = playlist.optJSONArray("trackIds")
        if (result.size < (ids?.length() ?: 0)) {
            val chunks = ArrayList<String>()
            for (i in 0 until (ids?.length() ?: 0)) {
                val id = ids?.optJSONObject(i)?.optString("id").orEmpty()
                if (id.isNotBlank()) chunks.add(id)
            }
            chunks.chunked(200).forEach { part ->
                runCatching {
                    val joined = part.joinToString(",") { "\"$it\"" }
                    val detail = requestJson(
                        "https://music.163.com/api/song/detail?ids=%5B${enc(joined)}%5D",
                        profile.cookie,
                        "https://music.163.com/"
                    )
                    val list = detail.optJSONArray("songs") ?: JSONArray()
                    for (i in 0 until list.length()) {
                        favoriteFromNetease(list.optJSONObject(i) ?: continue)?.let { fav ->
                            if (result.none { it.key == fav.key }) result.add(fav)
                        }
                    }
                }
            }
        }
        return result.take(OnlineFavorite.MAX_ITEMS)
    }

    private fun qqPlaylists(profile: AccountProfile): List<Playlist> {
        val musicKey = cookieValue(profile.cookie, "qm_keyst")
            .ifBlank { cookieValue(profile.cookie, "qqmusic_key") }
            .ifBlank { cookieValue(profile.cookie, "musickey") }
        val gtk = if (musicKey.isBlank()) 5381 else gtk(musicKey)
        val payload = JSONObject().apply {
            put("comm", JSONObject().apply {
                put("ct", 24)
                put("cv", 4747474)
                put("platform", "yqq.json")
                put("chid", "0")
                put("uin", profile.uid.toLongOrNull() ?: 0L)
                put("g_tk", gtk)
                put("g_tk_new_20200303", gtk)
                put("format", "json")
                put("inCharset", "utf-8")
                put("outCharset", "utf-8")
                put("notice", 0)
                put("need_new_code", 1)
            })
            put("req_0", JSONObject().apply {
                put("module", "music.musicasset.PlaylistBaseRead")
                put("method", "GetPlaylistByUin")
                put("param", JSONObject().put("uin", profile.uid))
            })
        }
        val root = requestJson(
            "https://u.y.qq.com/cgi-bin/musicu.fcg",
            profile.cookie,
            "https://y.qq.com/",
            payload.toString()
        )
        val req = root.optJSONObject("req_0")
        if (req != null && req.optInt("code", 0) != 0) {
            error(req.optString("message").ifBlank { "歌单加载失败" })
        }
        val data = req?.optJSONObject("data") ?: root.optJSONObject("data") ?: root
        val array = data.optJSONArray("v_playlist")
            ?: data.optJSONArray("v_list")
            ?: data.optJSONArray("disslist")
            ?: JSONArray()
        return buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                val id = item.optString("tid")
                    .ifBlank { item.optString("dissid") }
                    .ifBlank { item.optString("dirId") }
                if (id.isBlank()) continue
                add(
                    Playlist(
                        id = id,
                        name = item.optString("dirName")
                            .ifBlank { item.optString("dissname") }
                            .ifBlank { item.optString("name") }
                            .ifBlank { "未命名歌单" },
                        cover = item.optString("picUrl")
                            .ifBlank { item.optString("bigpicUrl") }
                            .ifBlank { item.optString("logo") }
                            .takeIf { it.startsWith("http") },
                        count = item.optInt("songNum", item.optInt("songnum", 0))
                    )
                )
            }
        }
    }

    private fun qqTracks(profile: AccountProfile, playlistId: String): List<OnlineFavorite> {
        val url = "https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg" +
            "?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${enc(playlistId)}&format=json"
        val root = requestJson(url, profile.cookie, "https://y.qq.com/")
        val cd = root.optJSONArray("cdlist")?.optJSONObject(0)
            ?: root.optJSONObject("data")?.optJSONArray("cdlist")?.optJSONObject(0)
            ?: error("歌单不存在或没有权限")
        val songs = cd.optJSONArray("songlist") ?: JSONArray()
        val result = ArrayList<OnlineFavorite>(songs.length())
        for (i in 0 until songs.length()) {
            val song = songs.optJSONObject(i) ?: continue
            favoriteFromQq(song)?.let(result::add)
        }
        return result.take(OnlineFavorite.MAX_ITEMS)
    }

    private fun favoriteFromNetease(song: JSONObject): OnlineFavorite? {
        val id = song.optString("id")
        val title = song.optString("name").trim()
        if (id.isBlank() || title.isBlank()) return null
        val artists = ArrayList<String>()
        (song.optJSONArray("ar") ?: song.optJSONArray("artists"))?.let { array ->
            for (i in 0 until array.length()) {
                array.optJSONObject(i)?.optString("name")?.takeIf { it.isNotBlank() }?.let {
                    artists.add(it)
                }
            }
        }
        val albumObj = song.optJSONObject("al") ?: song.optJSONObject("album")
        val album = albumObj?.optString("name").orEmpty()
        val cover = albumObj?.optString("picUrl")?.takeIf { it.startsWith("http") }
        val durationMs = (if (song.has("dt")) song.optLong("dt", 0L) else song.optLong("duration", 0L))
            .coerceAtLeast(0L)
        val artist = artists.joinToString(" / ").ifBlank { "未知歌手" }
        return favorite(
            source = NETEASE,
            sourceLabel = "网易云音乐",
            id = id,
            title = title,
            artist = artist,
            album = album,
            cover = cover,
            durationMs = durationMs,
            paid = song.optInt("fee", 0) == 1
        )
    }

    private fun favoriteFromQq(song: JSONObject): OnlineFavorite? {
        val mid = song.optString("songmid").ifBlank { song.optString("mid") }.trim()
        val title = song.optString("songname").ifBlank { song.optString("name") }.trim()
        if (mid.isBlank() || title.isBlank()) return null
        val artists = ArrayList<String>()
        song.optJSONArray("singer")?.let { array ->
            for (i in 0 until array.length()) {
                array.optJSONObject(i)?.optString("name")?.takeIf { it.isNotBlank() }?.let {
                    artists.add(it)
                }
            }
        }
        val albumObj = song.optJSONObject("album")
        val album = albumObj?.optString("name").orEmpty().ifBlank {
            song.optString("albumname")
        }
        val albumMid = albumObj?.optString("mid").orEmpty().ifBlank {
            song.optString("albummid")
        }
        val cover = albumMid.takeIf { it.isNotBlank() }?.let {
            "https://y.gtimg.cn/music/photo_new/T002R300x300M000$it.jpg"
        }
        val durationMs = song.optLong("interval", 0L)
            .coerceAtLeast(0L) * 1000L
        return favorite(
            source = QQ,
            sourceLabel = "QQ 音乐",
            id = mid,
            title = title,
            artist = artists.joinToString(" / ").ifBlank { "未知歌手" },
            album = album,
            cover = cover,
            durationMs = durationMs,
            paid = song.optInt("pay", 0) != 0 || song.optInt("pay_type", 0) != 0
        )
    }

    private fun favorite(
        source: String,
        sourceLabel: String,
        id: String,
        title: String,
        artist: String,
        album: String,
        cover: String?,
        durationMs: Long,
        paid: Boolean
    ): OnlineFavorite {
        val track = JSONObject()
            .put("uiId", "$source:$id:0")
            .put("source", source)
            .put("sourceName", sourceLabel)
            .put("id", id)
            .put("index", 0)
            .put("keyword", "$title $artist")
            .put("title", title)
            .put("artist", artist)
            .put("album", album)
            .put("cover", cover ?: "")
            .put("duration", durationMs / 1000L)
            .put("paid", paid)
            .put("payLabel", if (paid) "会员" else "")
            .put("qualityLabel", "标准")
        return OnlineFavorite(
            key = OnlineFavorite.keyOf(source, id),
            source = source,
            sourceLabel = sourceLabel,
            title = title,
            artist = artist,
            album = album,
            coverUrl = cover,
            durationMs = durationMs,
            qualityLabel = "标准",
            trackJson = track.toString(),
            addedAt = System.currentTimeMillis()
        )
    }

    private fun requestJson(
        url: String,
        cookie: String,
        referer: String,
        postBody: String? = null
    ): JSONObject {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 12_000
                readTimeout = 20_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", UA)
                setRequestProperty("Accept", "application/json,text/plain,*/*")
                setRequestProperty("Accept-Encoding", "identity")
                setRequestProperty("Referer", referer)
                setRequestProperty("Cookie", cookie)
            }
            if (postBody != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json;charset=utf-8")
                connection.outputStream.use { it.write(postBody.toByteArray(Charsets.UTF_8)) }
            }
            if (connection.responseCode !in 200..299) {
                error("网络请求失败（HTTP ${connection.responseCode}）")
            }
            val text = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val body = text.trim()
                .removePrefix("callback(")
                .removeSuffix(")")
                .trim()
            JSONObject(body)
        } finally {
            connection?.disconnect()
        }
    }

    private fun qqUin(cookie: String): String? {
        val match = Regex("(?:^|;)\\s*(?:uin|qqmusic_uin)=o?(\\d{5,12})")
            .find(cookie) ?: return null
        return match.groupValues.getOrNull(1)
    }

    private fun platformName(platform: String): String =
        if (platform == QQ) " QQ 音乐" else "网易云音乐"

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private fun cookieValue(cookie: String, name: String): String =
        cookie.split(";").firstNotNullOfOrNull { part ->
            val index = part.indexOf('=')
            if (index <= 0) null
            else {
                val key = part.substring(0, index).trim()
                if (key == name) part.substring(index + 1).trim() else null
            }
        }.orEmpty()

    private fun gtk(key: String): Int {
        var hash = 5381
        for (char in key) hash += (hash shl 5) + char.code
        return hash and 0x7fffffff
    }

    fun qqUinForTest(cookie: String): String? = qqUin(cookie)
}
