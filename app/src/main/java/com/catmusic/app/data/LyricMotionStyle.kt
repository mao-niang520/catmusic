package com.catmusic.app.data

/**
 * Lyric motion treatments shared by the native lyric pages and the WebView
 * sound-field stage. These are original CatMusic implementations inspired by
 * the layered / floating text direction of modern full-screen lyric players;
 * no third-party renderer code is used.
 */
enum class LyricMotionStyle(
    val key: String,
    val title: String,
    val description: String
) {
    FLOW(
        key = "flow",
        title = "流光",
        description = "连续滑动，当前行以柔光强调"
    ),
    FLOAT(
        key = "float",
        title = "飘浮",
        description = "歌词随气息轻轻上下漂浮"
    ),
    ECHO(
        key = "echo",
        title = "叠影",
        description = "当前行带双层残影，像文字 PV"
    ),
    TILT(
        key = "tilt",
        title = "斜切",
        description = "当前行轻轻倾斜，形成斜向字带"
    );

    companion object {
        fun fromKey(key: String?): LyricMotionStyle =
            entries.firstOrNull { it.key == key } ?: FLOW
    }
}
