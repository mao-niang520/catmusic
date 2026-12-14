package com.catmusic.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Native QQ Music sign-in: QQ's own QR gateway -> QQ OAuth code -> QQ Music
 * cookie. The WebView form route breaks whenever QQ changes its login page;
 * this follows the same protocol the desktop client uses and gives us the
 * session cookie directly.
 */
object QqQrLogin {
    private const val BROWSER_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    private const val LOGIN_HOST = "ssl.ptlogin2.qq.com"
    private const val OAUTH_HOST = "graph.qq.com"
    private const val MUSIC_HOST = "u.y.qq.com"
    private const val CLIENT_ID = "100497308"

    data class QrSession(
        val qrsig: String,
        val ptqrtoken: Int,
        val guid: String,
        val image: ByteArray
    )

    enum class State { WAITING, SCANNED, EXPIRED, REFUSED, SUCCESS, FAILED }

    data class PollResult(
        val state: State,
        val cookie: String? = null,
        val uin: String? = null,
        val message: String? = null
    )

    suspend fun create(): Result<QrSession> = withContext(Dispatchers.IO) {
        runCatching {
            val url = "https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4" +
                "&t=${Math.random()}&daid=383&pt_3rd_aid=$CLIENT_ID" +
                "&u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump"
            val jar = CookieJar()
            val res = request(
                url = url,
                headers = mapOf(
                    "Referer" to "https://xui.ptlogin2.qq.com/",
                    "User-Agent" to BROWSER_UA
                )
            )
            jar.apply(res.setCookies, LOGIN_HOST)
            if (res.status != 200) error("二维码生成失败（HTTP ${res.status}）")
            if (res.body.size < 8 || res.body[0] != 0x89.toByte() || res.body[1] != 'P'.code.toByte()) {
                error("QQ 登录网关没有返回二维码，请稍后再试")
            }
            val qrsig = jar.get("qrsig", LOGIN_HOST).orEmpty()
            if (qrsig.isBlank()) error("二维码响应缺少 qrsig")
            QrSession(
                qrsig = qrsig,
                ptqrtoken = hash33(qrsig),
                guid = sha256Hex(qrsig).take(32),
                image = res.body
            )
        }
    }

    suspend fun poll(session: QrSession): Result<PollResult> = withContext(Dispatchers.IO) {
        runCatching { pollOnce(session) }
    }

    private fun pollOnce(session: QrSession): PollResult {
        val jar = CookieJar()
        jar.set("qrsig", session.qrsig, "")
        val checkUrl = "https://ssl.ptlogin2.qq.com/ptqrlogin" +
            "?u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump" +
            "&ptqrtoken=${session.ptqrtoken}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052" +
            "&action=0-0-${System.currentTimeMillis()}&js_ver=20102616&js_type=1&pt_uistyle=40" +
            "&aid=716027609&daid=383&pt_3rd_aid=$CLIENT_ID&has_onekey=1"
        val check = request(
            url = checkUrl,
            headers = mapOf(
                "Referer" to "https://xui.ptlogin2.qq.com/",
                "User-Agent" to BROWSER_UA,
                "Cookie" to jar.header(LOGIN_HOST)
            )
        )
        jar.apply(check.setCookies, LOGIN_HOST)
        if (check.status >= 400) return PollResult(State.FAILED, message = "QQ 登录网关 HTTP ${check.status}")

        val match = Regex("ptuiCB\\('(\\d+)'\\s*,\\s*'[^']*'\\s*,\\s*'([^']*)'").find(check.text)
        val numeric = match?.groupValues?.getOrNull(1)
        val redirect = match?.groupValues?.getOrNull(2).orEmpty()
        when (numeric) {
            "65" -> return PollResult(State.EXPIRED, message = "二维码已过期")
            "66" -> return PollResult(State.WAITING)
            "67" -> return PollResult(State.SCANNED)
            "68" -> return PollResult(State.REFUSED)
            "0" -> Unit
            else -> {
                if (check.text.contains("已失效")) return PollResult(State.EXPIRED, message = "二维码已过期")
                if (check.text.contains("未扫描") || check.text.contains("未失效")) {
                    return PollResult(State.WAITING)
                }
                if (check.text.contains("认证中") || check.text.contains("本次登录需要")) {
                    return PollResult(State.SCANNED)
                }
                if (check.text.contains("拒绝")) return PollResult(State.REFUSED)
                return PollResult(State.FAILED, message = "QQ 扫码状态无法识别，请刷新重试")
            }
        }
        if (redirect.isBlank()) return PollResult(State.FAILED, message = "无法解析 QQ 登录回调地址")

        // check_sig may redirect several times; collect p_skey for graph.qq.com.
        var hopUrl = redirect
        var hops = 0
        while (hopUrl.isNotBlank() && hops < 4) {
            val hopHost = hostOf(hopUrl)
            val hop = request(
                url = hopUrl,
                headers = mapOf(
                    "Cookie" to jar.header(hopHost),
                    "User-Agent" to BROWSER_UA
                ),
                followRedirects = false
            )
            jar.apply(hop.setCookies, hopHost)
            val next = hop.location.orEmpty()
            hopUrl = if (next.isNotBlank() && hop.status in 300..399) {
                URL(URL(hopUrl), next).toString()
            } else {
                ""
            }
            hops += 1
        }
        val pSkey = jar.get("p_skey", OAUTH_HOST).orEmpty()
        if (pSkey.isBlank()) return PollResult(State.FAILED, message = "QQ 登录票据未建立，请刷新二维码重试")

        val gtk = getGtk(pSkey)
        val form = linkedMapOf(
            "response_type" to "code",
            "client_id" to CLIENT_ID,
            "redirect_uri" to "https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/",
            "scope" to "get_user_info,get_app_friends",
            "state" to "state",
            "switch" to "",
            "from_ptlogin" to "1",
            "src" to "1",
            "update_auth" to "1",
            "openapi" to "1010_1030",
            "g_tk" to gtk.toString(),
            "auth_time" to System.currentTimeMillis().toString(),
            "ui" to session.guid
        )
        val encodedForm = form.entries.joinToString("&") {
            enc(it.key) + "=" + enc(it.value)
        }
        val auth = request(
            url = "https://graph.qq.com/oauth2.0/authorize",
            method = "POST",
            body = encodedForm.toByteArray(Charsets.UTF_8),
            contentType = "application/x-www-form-urlencoded",
            headers = mapOf(
                "Cookie" to jar.header(OAUTH_HOST),
                "User-Agent" to BROWSER_UA,
                "Referer" to "https://graph.qq.com/oauth2.0/show",
                "Origin" to "https://graph.qq.com"
            ),
            followRedirects = false
        )
        val authCode = Regex("[?&]code=([^&#\\s]+)").find(auth.location.orEmpty())?.groupValues?.getOrNull(1)
            ?: Regex("[?&]code=([A-Za-z0-9]+)").find(auth.text)?.groupValues?.getOrNull(1)
        if (authCode.isNullOrBlank()) return PollResult(State.FAILED, message = "QQ 授权换码失败，请刷新重试")

        val musicCookie = jar.header(MUSIC_HOST)
        val payload = JSONObject().apply {
            put("comm", JSONObject().apply {
                put("ct", 24)
                put("cv", 4747474)
                put("platform", "yqq.json")
                put("chid", "0")
                put("uin", 0)
                put("g_tk", 5381)
                put("g_tk_new_20200303", 5381)
                put("format", "json")
                put("inCharset", "utf-8")
                put("outCharset", "utf-8")
                put("notice", 0)
                put("need_new_code", 1)
            })
            put("req_0", JSONObject().apply {
                put("module", "QQConnectLogin.LoginServer")
                put("method", "QQLogin")
                put("param", JSONObject().put("code", authCode))
            })
        }
        val cgi = request(
            url = "https://u.y.qq.com/cgi-bin/musicu.fcg",
            method = "POST",
            body = payload.toString().toByteArray(Charsets.UTF_8),
            contentType = "application/json;charset=utf-8",
            headers = mapOf(
                "Cookie" to musicCookie,
                "User-Agent" to BROWSER_UA,
                "Referer" to "https://y.qq.com/"
            )
        )
        jar.apply(cgi.setCookies, MUSIC_HOST)
        val root = runCatching { JSONObject(cgi.text.trim()) }.getOrElse {
            return PollResult(State.FAILED, message = "QQ 登录返回了无法解析的响应")
        }
        val req0 = root.optJSONObject("req_0")
        val data = req0?.optJSONObject("data") ?: root.optJSONObject("data") ?: req0
        if (data == null) return PollResult(State.FAILED, message = "QQ 音乐登录接口没有返回数据")
        if (req0?.optInt("code", 0)?.takeIf { it != 0 } != null && data.optString("musickey").isBlank()) {
            return PollResult(
                State.FAILED,
                message = data.optString("msg").ifBlank { root.optString("message").ifBlank { "QQ 音乐登录失败" } }
            )
        }
        val musicKey = data.optString("musickey")
        if (musicKey.isBlank()) {
            return PollResult(
                State.FAILED,
                message = data.optString("msg").ifBlank { root.optString("message").ifBlank { "QQ 音乐登录失败，请稍后重试" } }
            )
        }
        val uin = data.optString("str_musicid").ifBlank { data.optString("musicid") }
            .ifBlank { data.optString("uin") }
        if (uin.isBlank()) return PollResult(State.FAILED, message = "QQ 音乐登录未返回账号 ID")
        val domain = MUSIC_HOST
        // Put the payload credentials at the most specific host so stale
        // qq.com cookies cannot shadow them.
        jar.set("qm_keyst", musicKey, domain)
        jar.set("qqmusic_key", musicKey, domain)
        jar.set("musickey", musicKey, domain)
        jar.set("uin", uin, domain)
        jar.set("qqmusic_uin", uin, domain)
        jar.set("musicid", uin, domain)
        jar.set("guid", session.guid, domain)
        for (key in listOf("refresh_token", "refresh_key", "openid", "access_token", "euin", "encryptUin")) {
            val value = data.optString(key)
            if (value.isNotBlank()) jar.set(key, value, domain)
        }
        val finalCookie = jar.header(MUSIC_HOST)
        if (!AccountPlaylists.hasSession(AccountPlaylists.QQ, finalCookie)) {
            return PollResult(State.FAILED, message = "QQ 音乐没有返回可用的登录凭证")
        }
        return PollResult(State.SUCCESS, cookie = finalCookie, uin = uin, message = "登录成功")
    }

    private fun hash33(str: String, seed: Int = 0): Int {
        var hash = seed
        for (char in str) hash += (hash shl 5) + char.code
        return hash and 0x7fffffff
    }

    private fun getGtk(pSkey: String): Int {
        var hash = 5381
        for (char in pSkey) hash += (hash shl 5) + char.code
        return hash and 0x7fffffff
    }

    private fun sha256Hex(text: String): String =
        MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(Locale.US, it) }

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private fun hostOf(url: String): String = URL(url).host.lowercase(Locale.US)

    private data class HttpResult(
        val status: Int,
        val body: ByteArray,
        val setCookies: List<String>,
        val location: String?
    ) {
        val text: String get() = body.toString(Charsets.UTF_8)
    }

    private fun request(
        url: String,
        method: String = "GET",
        headers: Map<String, String> = emptyMap(),
        body: ByteArray? = null,
        contentType: String? = null,
        followRedirects: Boolean = true
    ): HttpResult {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            instanceFollowRedirects = followRedirects
            connectTimeout = 12_000
            readTimeout = 20_000
            setRequestProperty("Accept-Encoding", "identity")
            if (contentType != null) setRequestProperty("Content-Type", contentType)
            headers.forEach { (key, value) -> setRequestProperty(key, value) }
        }
        try {
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body) }
            }
            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
            val setCookies = connection.headerFields.entries
                .filter { it.key.equals("Set-Cookie", ignoreCase = true) }
                .flatMap { it.value ?: emptyList() }
            return HttpResult(
                status = status,
                body = bytes,
                setCookies = setCookies,
                location = connection.getHeaderField("Location")
            )
        } finally {
            connection.disconnect()
        }
    }

    /** Cookie jar that keeps graph.qq.com's p_skey separate from qq.com cookies. */
    private class CookieJar {
        private data class Entry(val name: String, val value: String, val domain: String)

        private val entries = mutableMapOf<String, Entry>()

        fun apply(lines: List<String>, requestHost: String) {
            for (line in lines) {
                val parts = line.split(";").map { it.trim() }
                val pair = parts.firstOrNull() ?: continue
                val eq = pair.indexOf('=')
                if (eq <= 0) continue
                val name = pair.substring(0, eq).trim()
                val value = pair.substring(eq + 1).trim()
                val attrs = parts.drop(1)
                val maxAge = attrs.firstOrNull { it.startsWith("max-age=", ignoreCase = true) }
                val expired = maxAge != null && (maxAge.substringAfter('=').toLongOrNull() ?: 0L) <= 0L
                val declared = attrs.firstOrNull { it.startsWith("domain=", ignoreCase = true) }
                val domain = declared?.substringAfter('=')?.trim()?.trimStart('.')?.lowercase(Locale.US)
                    ?.ifBlank { null } ?: requestHost.lowercase(Locale.US)
                val key = "$name\u0000$domain"
                if (value.isBlank() || expired) entries.remove(key)
                else entries[key] = Entry(name, value, domain)
            }
        }

        fun set(name: String, value: String, domain: String) {
            entries["$name\u0000${domain.lowercase(Locale.US)}"] =
                Entry(name, value, domain.lowercase(Locale.US))
        }

        private fun visible(host: String): Map<String, Entry> {
            val normalized = host.lowercase(Locale.US)
            val result = linkedMapOf<String, Entry>()
            for (entry in entries.values) {
                if (entry.domain.isNotBlank() && normalized != entry.domain &&
                    !normalized.endsWith(".${entry.domain}")
                ) continue
                val current = result[entry.name]
                if (current == null || entry.domain.length >= current.domain.length) {
                    result[entry.name] = entry
                }
            }
            return result
        }

        fun get(name: String, host: String): String? = visible(host)[name]?.value

        fun header(host: String): String =
            visible(host).values.joinToString("; ") { "${it.name}=${it.value}" }
    }
}
