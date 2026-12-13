package com.catmusic.app.data

import android.content.Context

/**
 * The signed-in music account. Cookies stay in the app's private preferences;
 * they are never written to logs, exports or the migration backup.
 */
data class AccountProfile(
    val platform: String,
    val cookie: String,
    val nickname: String,
    val uid: String,
    val avatar: String?
)

object AccountSession {
    private const val PREFS = "catmusic_accounts"
    private const val PREFIX = "account."

    fun load(context: Context, platform: String): AccountProfile? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val cookie = prefs.getString(PREFIX + platform + ".cookie", null).orEmpty()
        if (cookie.isBlank()) return null
        return AccountProfile(
            platform = platform,
            cookie = cookie,
            nickname = prefs.getString(PREFIX + platform + ".nickname", null)
                .orEmpty()
                .ifBlank { defaultName(platform) },
            uid = prefs.getString(PREFIX + platform + ".uid", null).orEmpty(),
            avatar = prefs.getString(PREFIX + platform + ".avatar", null)
                ?.takeIf { it.isNotBlank() }
        )
    }

    fun save(context: Context, profile: AccountProfile) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(PREFIX + profile.platform + ".cookie", profile.cookie)
            .putString(PREFIX + profile.platform + ".nickname", profile.nickname)
            .putString(PREFIX + profile.platform + ".uid", profile.uid)
            .putString(PREFIX + profile.platform + ".avatar", profile.avatar)
            .apply()
    }

    fun clear(context: Context, platform: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove(PREFIX + platform + ".cookie")
            .remove(PREFIX + platform + ".nickname")
            .remove(PREFIX + platform + ".uid")
            .remove(PREFIX + platform + ".avatar")
            .apply()
    }

    fun cookie(context: Context, platform: String): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(PREFIX + platform + ".cookie", null)
            .orEmpty()

    fun defaultName(platform: String): String =
        if (platform == "qq") "QQ 音乐用户" else "网易云音乐用户"
}
