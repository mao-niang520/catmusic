package com.catmusic.app.data

import org.json.JSONObject

/**
 * A song collected from the online (MusicDL) page.
 *
 * Only metadata plus the original resolve payload are kept: no audio is
 * cached, no account or cookie is involved. Playback re-resolves the public
 * stream every time, so a saved entry behaves like a QQ Music “favourite”
 * rather than a download.
 */
data class OnlineFavorite(
    val key: String,
    val source: String,
    val sourceLabel: String,
    val title: String,
    val artist: String,
    val album: String,
    val coverUrl: String?,
    val durationMs: Long,
    val qualityLabel: String?,
    val trackJson: String,
    val addedAt: Long
) {
    fun toJson(): JSONObject = JSONObject()
        .put("key", key)
        .put("source", source)
        .put("sourceLabel", sourceLabel)
        .put("title", title)
        .put("artist", artist)
        .put("album", album)
        .put("cover", coverUrl ?: JSONObject.NULL)
        .put("durationMs", durationMs)
        .put("qualityLabel", qualityLabel ?: JSONObject.NULL)
        .put("track", trackJson)
        .put("addedAt", addedAt)

    companion object {
        const val MAX_ITEMS = 500

        fun keyOf(source: String, id: String): String = "$source:$id"

        fun fromJson(json: JSONObject): OnlineFavorite? {
            val key = json.optString("key").trim()
            val source = json.optString("source").trim()
            val title = json.optString("title").trim()
            val trackJson = json.optString("track").trim()
            if (key.isBlank() || source.isBlank() || title.isBlank() || trackJson.isBlank()) {
                return null
            }
            return OnlineFavorite(
                key = key,
                source = source,
                sourceLabel = json.optString("sourceLabel").trim().ifBlank { source },
                title = title,
                artist = json.optString("artist").trim().ifBlank { "未知歌手" },
                album = json.optString("album").trim(),
                coverUrl = json.optString("cover").trim()
                    .takeIf { it.isNotEmpty() && it != "null" },
                durationMs = json.optLong("durationMs", 0L).coerceAtLeast(0L),
                qualityLabel = json.optString("qualityLabel").trim()
                    .takeIf { it.isNotEmpty() && it != "null" },
                trackJson = trackJson,
                addedAt = json.optLong("addedAt", 0L).coerceAtLeast(0L)
            )
        }
    }
}
