package com.catmusic.app.ui.screens

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import coil.compose.AsyncImage
import com.catmusic.app.R
import com.catmusic.app.data.AccountPlaylists
import com.catmusic.app.data.AccountProfile
import com.catmusic.app.data.AccountSession
import com.catmusic.app.data.OnlineFavorite
import com.catmusic.app.data.QqQrLogin
import com.catmusic.app.ui.theme.CatBg
import com.catmusic.app.ui.theme.CatCream
import com.catmusic.app.ui.theme.CatLime
import com.catmusic.app.ui.theme.CatMint
import com.catmusic.app.ui.theme.CatSurface
import com.catmusic.app.ui.theme.CatSurfaceRaised
import com.catmusic.app.ui.theme.CatTextPrimary
import com.catmusic.app.ui.theme.CatTextSecondary
import com.catmusic.app.ui.theme.CatTextTertiary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Account sheet for the online tab. Login is performed in a WebView so the
 * original providers own the QR/password flow; CatMusic only reads the
 * resulting session cookie and never sees the password.
 */
@Composable
fun AccountSheet(
    onDismiss: () -> Unit,
    onPlayTracks: (List<OnlineFavorite>) -> Unit,
    onSaveTrack: (OnlineFavorite) -> Unit = {},
    savingKeys: Set<String> = emptySet(),
    downloadedKeys: Set<String> = emptySet()
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var platform by remember { mutableStateOf(AccountPlaylists.NETEASE) }
    var profile by remember { mutableStateOf(AccountSession.load(context, platform)) }
    var playlists by remember { mutableStateOf<List<AccountPlaylists.Playlist>>(emptyList()) }
    var loadingPlaylists by remember { mutableStateOf(false) }
    var loadingTracks by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var detectedCookie by remember { mutableStateOf<String?>(null) }
    var openedPlaylist by remember { mutableStateOf<AccountPlaylists.Playlist?>(null) }
    var openedTracks by remember { mutableStateOf<List<OnlineFavorite>>(emptyList()) }

    LaunchedEffect(platform) {
        profile = AccountSession.load(context, platform)
        playlists = emptyList()
        error = null
        notice = null
        detectedCookie = null
        openedPlaylist = null
        openedTracks = emptyList()
    }

    LaunchedEffect(profile) {
        val current = profile ?: return@LaunchedEffect
        loadingPlaylists = true
        error = null
        val result = withContext(Dispatchers.IO) {
            AccountPlaylists.playlists(context, current.platform)
        }
        loadingPlaylists = false
        result.onSuccess { playlists = it }
            .onFailure { error = it.message ?: "歌单加载失败" }
    }

    // While the provider's page is open, watch the private WebView cookie jar.
    LaunchedEffect(platform, profile) {
        if (profile != null) return@LaunchedEffect
        var attempts = 0
        while (isActive) {
            val cookie = detectedCookie?.takeIf { AccountPlaylists.hasSession(platform, it) }
                ?: sessionCookie(platform)
            if (AccountPlaylists.hasSession(platform, cookie)) {
                val result = withContext(Dispatchers.IO) {
                    AccountPlaylists.loadProfile(context, platform, cookie)
                }
                val loaded = result.getOrNull()
                if (loaded != null) {
                    AccountSession.save(context, loaded)
                    profile = loaded
                    notice = "已登录 ${loaded.nickname}"
                    break
                } else {
                    error = result.exceptionOrNull()?.message ?: "读取账号失败"
                    attempts += 1
                    if (attempts >= 3) break
                    delay(2_000)
                    continue
                }
            }
            delay(900)
        }
    }

    fun logout() {
        AccountSession.clear(context, platform)
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        profile = null
        playlists = emptyList()
        error = null
        notice = "已退出账号"
    }

    fun openPlaylist(playlist: AccountPlaylists.Playlist) {
        if (loadingTracks) return
        scope.launch {
            loadingTracks = true
            error = null
            val result = withContext(Dispatchers.IO) {
                AccountPlaylists.tracks(context, platform, playlist.id)
            }
            loadingTracks = false
            val tracks = result.getOrNull()
            if (tracks.isNullOrEmpty()) {
                error = result.exceptionOrNull()?.message
                    ?: "这个歌单里没有可播放的歌曲"
                return@launch
            }
            openedTracks = tracks
            openedPlaylist = playlist
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = CatBg,
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
        dragHandle = null
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.93f)
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(top = 14.dp, bottom = 12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "账号与歌单",
                        color = CatCream,
                        fontSize = 23.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "登录后打开网易云 / QQ 音乐里的歌单",
                        color = CatTextTertiary,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(top = 3.dp)
                    )
                }
                Icon(
                    painter = painterResource(R.drawable.ic_close),
                    contentDescription = "关闭",
                    tint = CatTextSecondary,
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .clickable(onClick = onDismiss)
                        .padding(8.dp)
                )
            }

            Spacer(Modifier.height(16.dp))
            PlatformTabs(platform) { next ->
                if (next != platform) {
                    platform = next
                    profile = AccountSession.load(context, next)
                }
            }
            Spacer(Modifier.height(14.dp))

            when {
                profile == null -> {
                    if (platform == AccountPlaylists.QQ) {
                        QqQrLoginPane(
                            onProfile = { loaded ->
                                AccountSession.save(context, loaded)
                                profile = loaded
                                notice = "已登录 ${loaded.nickname}"
                            },
                            modifier = Modifier.weight(1f)
                        )
                    } else {
                        LoginPane(
                            platform = platform,
                            onCookie = { detectedCookie = it },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                openedPlaylist != null -> AccountPlaylistDetail(
                    playlist = openedPlaylist!!,
                    tracks = openedTracks,
                    loading = loadingTracks,
                    savingKeys = savingKeys,
                    downloadedKeys = downloadedKeys,
                    onBack = {
                        openedPlaylist = null
                        openedTracks = emptyList()
                    },
                    onPlayAll = {
                        if (openedTracks.isNotEmpty()) {
                            onPlayTracks(openedTracks)
                            onDismiss()
                        }
                    },
                    onPlayTrack = { track ->
                        onPlayTracks(listOf(track))
                        onDismiss()
                    },
                    onSaveTrack = onSaveTrack,
                    modifier = Modifier.weight(1f)
                )
                else -> AccountPane(
                    profile = profile!!,
                    playlists = playlists,
                    loading = loadingPlaylists || loadingTracks,
                    onLogout = ::logout,
                    onPlaylist = ::openPlaylist,
                    modifier = Modifier.weight(1f)
                )
            }

            notice?.let {
                Text(
                    it,
                    color = CatMint,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 8.dp)
                )
            }
            error?.let {
                Text(
                    it,
                    color = Color(0xFFFF9DB2),
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 8.dp)
                )
            }
            Text(
                "会话只保存在本机应用私有空间；不会写入日志、导出或迁移备份。",
                color = CatTextTertiary,
                fontSize = 10.sp,
                lineHeight = 15.sp,
                modifier = Modifier.padding(top = 8.dp)
            )
        }
    }
}

@Composable
private fun PlatformTabs(selected: String, onSelect: (String) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(15.dp))
            .background(CatSurface)
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        PlatformTab(
            "网易云音乐",
            selected == AccountPlaylists.NETEASE,
            Modifier.weight(1f)
        ) {
            onSelect(AccountPlaylists.NETEASE)
        }
        PlatformTab(
            "QQ 音乐",
            selected == AccountPlaylists.QQ,
            Modifier.weight(1f)
        ) {
            onSelect(AccountPlaylists.QQ)
        }
    }
}

@Composable
private fun PlatformTab(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Box(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) CatSurfaceRaised else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            label,
            color = if (selected) CatLime else CatTextSecondary,
            fontSize = 13.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
        )
    }
}

@Composable
private fun QqQrLoginPane(
    onProfile: (AccountProfile) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var generation by remember { mutableIntStateOf(0) }
    var session by remember { mutableStateOf<QqQrLogin.QrSession?>(null) }
    var qrBitmap by remember { mutableStateOf<ImageBitmap?>(null) }
    var generating by remember { mutableStateOf(true) }
    var status by remember { mutableStateOf("正在生成二维码…") }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(generation) {
        generating = true
        session = null
        qrBitmap = null
        error = null
        status = "正在生成二维码…"
        val created = QqQrLogin.create()
        val qr = created.getOrNull()
        if (qr == null) {
            status = "二维码生成失败"
            error = created.exceptionOrNull()?.message ?: "网络不可用，请稍后重试"
            generating = false
            return@LaunchedEffect
        }
        val bitmap = withContext(Dispatchers.Default) {
            BitmapFactory.decodeByteArray(qr.image, 0, qr.image.size)?.asImageBitmap()
        }
        if (bitmap == null) {
            status = "二维码图片无法显示"
            error = "QQ 返回的二维码无法识别，请刷新重试"
            generating = false
            return@LaunchedEffect
        }
        qrBitmap = bitmap
        session = qr
        status = "等待手机 QQ 扫码"
        generating = false
    }

    LaunchedEffect(session) {
        val current = session ?: return@LaunchedEffect
        while (isActive) {
            delay(2_200)
            val result = QqQrLogin.poll(current)
            val poll = result.getOrNull()
            if (poll == null) {
                status = "网络波动，正在重试…"
                continue
            }
            when (poll.state) {
                QqQrLogin.State.WAITING -> status = "等待手机 QQ 扫码"
                QqQrLogin.State.SCANNED -> status = "已扫码，请在手机上确认登录"
                QqQrLogin.State.EXPIRED -> {
                    status = "二维码已过期，请点下方刷新"
                    return@LaunchedEffect
                }
                QqQrLogin.State.REFUSED -> {
                    status = "已在手机 QQ 上取消登录"
                    return@LaunchedEffect
                }
                QqQrLogin.State.FAILED -> {
                    status = poll.message ?: "登录失败，请刷新重试"
                    return@LaunchedEffect
                }
                QqQrLogin.State.SUCCESS -> {
                    val cookie = poll.cookie ?: return@LaunchedEffect
                    status = "登录成功，正在读取歌单…"
                    val loaded = AccountPlaylists.loadProfile(
                        context,
                        AccountPlaylists.QQ,
                        cookie
                    ).getOrNull() ?: AccountProfile(
                        platform = AccountPlaylists.QQ,
                        cookie = cookie,
                        nickname = "QQ 音乐用户",
                        uid = poll.uin.orEmpty(),
                        avatar = "https://q1.qlogo.cn/g?b=qq&nk=${poll.uin.orEmpty()}&s=100"
                    )
                    onProfile(loaded)
                    return@LaunchedEffect
                }
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(top = 4.dp, bottom = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Column(Modifier.fillMaxWidth()) {
            Text(
                "用手机 QQ 扫码登录",
                color = CatCream,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium
            )
            Text(
                "打开手机 QQ 的「扫一扫」，扫描下方二维码并确认授权。二维码由 QQ 官方登录网关生成，不需要在页面里输入账号密码。",
                color = CatTextTertiary,
                fontSize = 11.sp,
                lineHeight = 16.sp,
                modifier = Modifier.padding(top = 4.dp, bottom = 10.dp)
            )
        }
        Box(
            modifier = Modifier
                .size(236.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Color.White)
                .padding(12.dp),
            contentAlignment = Alignment.Center
        ) {
            val bitmap = qrBitmap
            if (bitmap != null) {
                Image(
                    bitmap = bitmap,
                    contentDescription = "QQ 登录二维码",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize()
                )
            } else if (generating) {
                CircularProgressIndicator(color = CatLime, strokeWidth = 2.dp)
            } else {
                Text("二维码暂不可用", color = Color(0xFF444444), fontSize = 12.sp)
            }
        }
        Text(
            status,
            color = if (error != null) Color(0xFFFF9DB2) else CatTextSecondary,
            fontSize = 12.sp,
            modifier = Modifier.padding(top = 12.dp)
        )
        error?.let { message ->
            Text(
                message,
                color = Color(0xFFFF9DB2),
                fontSize = 11.sp,
                modifier = Modifier.padding(top = 4.dp)
            )
        }
        Row(
            modifier = Modifier
                .padding(top = 14.dp)
                .clip(RoundedCornerShape(50))
                .background(CatSurfaceRaised)
                .clickable(enabled = !generating) { generation += 1 }
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                if (generating) "生成中…" else "刷新二维码",
                color = CatLime,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium
            )
        }
        Text(
            "若扫码后手机提示异常，可在 QQ 里退出当前登录设备后重新扫码。",
            color = CatTextTertiary,
            fontSize = 10.sp,
            lineHeight = 15.sp,
            modifier = Modifier.padding(top = 14.dp)
        )
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun LoginPane(
    platform: String,
    onCookie: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current

    Column(modifier.fillMaxWidth()) {
        Text(
            "在页面里登录你的音乐账号",
            color = CatCream,
            fontSize = 15.sp,
            fontWeight = FontWeight.Medium
        )
        Text(
            "打开网易云音乐网页版，用手机号或扫码登录，登录后会自动读取歌单。",
            color = CatTextTertiary,
            fontSize = 11.sp,
            lineHeight = 16.sp,
            modifier = Modifier.padding(top = 4.dp, bottom = 10.dp)
        )
        // Recreate the WebView when the platform changes. A reused WebView
        // keeps the previous provider's page and cookies, which made the QQ
        // tab show the NetEase login form.
        key(platform) {
            AndroidView(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 360.dp)
                    .weight(1f)
                    .clip(RoundedCornerShape(18.dp)),
                factory = { ctx ->
                    val web = WebView(ctx)
                    web.apply {
                        layoutParams = ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                        setBackgroundColor(AndroidColor.rgb(10, 11, 14))
                        settings.apply {
                            javaScriptEnabled = true
                            domStorageEnabled = true
                            @Suppress("DEPRECATION")
                            databaseEnabled = true
                            javaScriptCanOpenWindowsAutomatically = true
                            setSupportMultipleWindows(false)
                            mediaPlaybackRequiresUserGesture = false
                            builtInZoomControls = false
                            displayZoomControls = false
                            cacheMode = WebSettings.LOAD_DEFAULT
                            userAgentString =
                                "Mozilla/5.0 (Linux; Android 14; Pixel 8) " +
                                    "AppleWebKit/537.36 (KHTML, like Gecko) " +
                                    "Chrome/126.0.0.0 Mobile Safari/537.36"
                        }
                        CookieManager.getInstance().apply {
                            setAcceptCookie(true)
                            setAcceptThirdPartyCookies(web, true)
                        }
                        webViewClient = object : WebViewClient() {
                            override fun shouldInterceptRequest(
                                view: WebView,
                                request: WebResourceRequest
                            ): WebResourceResponse? {
                                val host = request.url.host.orEmpty()
                                val relevant = if (platform == AccountPlaylists.NETEASE) {
                                    host.endsWith("music.163.com")
                                } else {
                                    host.endsWith("qq.com")
                                }
                                if (relevant) {
                                    val cookie = request.requestHeaders.entries
                                        .firstOrNull { it.key.equals("Cookie", true) }
                                        ?.value
                                        .orEmpty()
                                    if (AccountPlaylists.hasSession(platform, cookie)) {
                                        view.post { onCookie(cookie) }
                                    }
                                }
                                return super.shouldInterceptRequest(view, request)
                            }
                        }
                        loadUrl(loginUrl(platform))
                    }
                    web
                },
                onRelease = { view ->
                    runCatching {
                        view.stopLoading()
                        view.destroy()
                    }
                }
            )
        }
        Text(
            "登录完成后保持此页打开几秒，账号会自动出现。",
            color = CatTextTertiary,
            fontSize = 10.sp,
            modifier = Modifier.padding(top = 8.dp)
        )
    }
}

@Composable
private fun AccountPane(
    profile: AccountProfile,
    playlists: List<AccountPlaylists.Playlist>,
    loading: Boolean,
    onLogout: () -> Unit,
    onPlaylist: (AccountPlaylists.Playlist) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(CatSurface)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            AccountAvatar(profile)
            Column(
                Modifier
                    .weight(1f)
                    .padding(horizontal = 11.dp)
            ) {
                Text(
                    profile.nickname,
                    color = CatTextPrimary,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    if (profile.platform == AccountPlaylists.QQ) "QQ 音乐" else "网易云音乐",
                    color = CatTextTertiary,
                    fontSize = 11.sp
                )
            }
            Text(
                "退出",
                color = CatTextSecondary,
                fontSize = 12.sp,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onLogout)
                    .padding(horizontal = 10.dp, vertical = 7.dp)
            )
        }
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "我的歌单",
                color = CatCream,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f)
            )
            if (loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(15.dp),
                    color = CatLime,
                    strokeWidth = 1.6.dp
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        if (playlists.isEmpty() && !loading) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(150.dp),
                contentAlignment = Alignment.Center
            ) {
                Text("这个账号还没有公开歌单", color = CatTextTertiary, fontSize = 12.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                items(playlists, key = { it.id }) { playlist ->
                    PlaylistRow(playlist) { onPlaylist(playlist) }
                }
            }
        }
    }
}

@Composable
private fun AccountPlaylistDetail(
    playlist: AccountPlaylists.Playlist,
    tracks: List<OnlineFavorite>,
    loading: Boolean,
    savingKeys: Set<String>,
    downloadedKeys: Set<String>,
    onBack: () -> Unit,
    onPlayAll: () -> Unit,
    onPlayTrack: (OnlineFavorite) -> Unit,
    onSaveTrack: (OnlineFavorite) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                painter = painterResource(R.drawable.ic_arrow_back),
                contentDescription = "返回",
                tint = CatTextSecondary,
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .clickable(onClick = onBack)
                    .padding(8.dp)
            )
            Column(
                Modifier
                    .weight(1f)
                    .padding(horizontal = 6.dp)
            ) {
                Text(
                    playlist.name,
                    color = CatCream,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    "${tracks.size} 首 · 点歌播放，点右侧下载",
                    color = CatTextTertiary,
                    fontSize = 11.sp
                )
            }
            Text(
                "播放全部",
                color = CatLime,
                fontSize = 11.sp,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0x1AD9FF57))
                    .clickable(enabled = tracks.isNotEmpty(), onClick = onPlayAll)
                    .padding(horizontal = 10.dp, vertical = 7.dp)
            )
        }
        Spacer(Modifier.height(12.dp))
        if (loading) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(22.dp),
                    color = CatLime,
                    strokeWidth = 1.8.dp
                )
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                items(tracks, key = { it.key }) { track ->
                    AccountTrackRow(
                        track = track,
                        saving = track.key in savingKeys,
                        downloaded = track.key in downloadedKeys,
                        onPlay = { onPlayTrack(track) },
                        onSave = { onSaveTrack(track) }
                    )
                }
            }
        }
    }
}

@Composable
private fun AccountTrackRow(
    track: OnlineFavorite,
    saving: Boolean,
    downloaded: Boolean,
    onPlay: () -> Unit,
    onSave: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(13.dp))
            .clickable(onClick = onPlay)
            .padding(vertical = 6.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        AsyncImage(
            model = track.coverUrl,
            contentDescription = null,
            modifier = Modifier
                .size(44.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(CatSurfaceRaised),
            contentScale = androidx.compose.ui.layout.ContentScale.Crop
        )
        Column(
            Modifier
                .weight(1f)
                .padding(horizontal = 10.dp)
        ) {
            Text(
                track.title,
                color = CatTextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                track.artist,
                color = CatTextTertiary,
                fontSize = 10.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Text(
            formatDuration(track.durationMs),
            color = CatTextTertiary,
            fontSize = 10.sp,
            modifier = Modifier.padding(end = 6.dp)
        )
        Row(
            Modifier
                .clip(RoundedCornerShape(9.dp))
                .background(
                    if (downloaded) Color(0x1AD9FF57) else CatSurfaceRaised
                )
                .clickable(enabled = !saving && !downloaded, onClick = onSave)
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (saving) {
                CircularProgressIndicator(
                    modifier = Modifier.size(11.dp),
                    color = CatLime,
                    strokeWidth = 1.4.dp
                )
            } else {
                Icon(
                    painter = painterResource(
                        if (downloaded) R.drawable.ic_check else R.drawable.ic_arrow_down
                    ),
                    contentDescription = null,
                    tint = if (downloaded) CatLime else CatTextSecondary,
                    modifier = Modifier.size(12.dp)
                )
            }
            Text(
                when {
                    saving -> "下载中"
                    downloaded -> "已存"
                    else -> "下载"
                },
                color = if (downloaded) CatLime else CatTextSecondary,
                fontSize = 10.sp,
                modifier = Modifier.padding(start = 3.dp)
            )
        }
    }
}

private fun formatDuration(ms: Long): String {
    val total = (ms.coerceAtLeast(0L) / 1000L).toInt()
    val minutes = total / 60
    val seconds = total % 60
    return "%d:%02d".format(minutes, seconds)
}

@Composable
private fun AccountAvatar(profile: AccountProfile) {
    AsyncImage(
        model = profile.avatar,
        contentDescription = null,
        modifier = Modifier
            .size(46.dp)
            .clip(CircleShape)
            .background(
                Brush.linearGradient(listOf(CatMint, CatLime))
            ),
        contentScale = androidx.compose.ui.layout.ContentScale.Crop
    )
}

@Composable
private fun PlaylistRow(
    playlist: AccountPlaylists.Playlist,
    onClick: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(15.dp))
            .background(CatSurface)
            .clickable(onClick = onClick)
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        AsyncImage(
            model = playlist.cover,
            contentDescription = null,
            modifier = Modifier
                .size(52.dp)
                .clip(RoundedCornerShape(11.dp))
                .background(CatSurfaceRaised),
            contentScale = androidx.compose.ui.layout.ContentScale.Crop
        )
        Column(
            Modifier
                .weight(1f)
                .padding(horizontal = 11.dp)
        ) {
            Text(
                playlist.name,
                color = CatTextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                "${playlist.count} 首",
                color = CatTextTertiary,
                fontSize = 11.sp
            )
        }
        Text(
            "打开",
            color = CatLime,
            fontSize = 11.sp,
            modifier = Modifier
                .clip(RoundedCornerShape(9.dp))
                .background(Color(0x1AD9FF57))
                .padding(horizontal = 9.dp, vertical = 6.dp)
        )
    }
}

private fun loginUrl(platform: String): String =
    if (platform == AccountPlaylists.QQ) {
        "https://graph.qq.com/oauth2.0/show?which=Login&display=mobile" +
            "&response_type=code&client_id=100497308" +
            "&redirect_uri=https%3A%2F%2Fy.qq.com%2Fportal%2Fwx_redirect.html" +
            "%3Flogin_type%3D1%26surl%3Dhttps%253A%252F%252Fy.qq.com%252F" +
            "&scope=get_user_info%2Cget_app_friends&state=state"
    } else {
        "https://music.163.com/#/login"
    }

private fun sessionCookie(platform: String): String {
    val manager = CookieManager.getInstance()
    val urls = if (platform == AccountPlaylists.QQ) {
        listOf("https://y.qq.com/", "https://qq.com/", "https://ptlogin2.qq.com/")
    } else {
        listOf("https://music.163.com/")
    }
    return urls.mapNotNull { manager.getCookie(it) }
        .filter { it.isNotBlank() }
        .joinToString("; ")
}
