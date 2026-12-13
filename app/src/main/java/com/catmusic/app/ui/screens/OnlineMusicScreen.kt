package com.catmusic.app.ui.screens

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.catmusic.app.BuildConfig
import com.catmusic.app.R
import com.catmusic.app.data.MusicRepository
import com.catmusic.app.data.OnlineFavorite
import com.catmusic.app.online.MusicBridge
import com.catmusic.app.online.OnlineAudioBus
import kotlinx.coroutines.flow.collect
import org.json.JSONObject

/**
 * Full MusicDL online experience, running from bundled local assets inside
 * CatMusic. Search, resolve and playback happen in the local page; the native
 * side supplies the network bridge and the Android DownloadManager.
 */
@Composable
fun OnlineMusicScreen(
    modifier: Modifier = Modifier,
    active: Boolean = true,
    onExit: () -> Unit,
    onOnlinePlaybackStarted: () -> Unit = {},
    onPlayAccountPlaylist: (List<OnlineFavorite>) -> Unit = {},
    onSaveAccountTrack: (OnlineFavorite) -> Unit = {},
    accountSavingKeys: Set<String> = emptySet(),
    accountDownloadedKeys: Set<String> = emptySet()
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val activeState = rememberUpdatedState(active)
    var webView by remember { mutableStateOf<WebView?>(null) }
    var bridge by remember { mutableStateOf<MusicBridge?>(null) }
    var showAccount by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    if (activeState.value) webView?.onResume()
                }
                Lifecycle.Event.ON_PAUSE -> webView?.onPause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            bridge?.shutdown()
            bridge = null
            webView?.let { view ->
                try {
                    view.removeJavascriptInterface("Native")
                    view.stopLoading()
                    view.loadUrl("about:blank")
                    view.destroy()
                } catch (t: Throwable) {
                    Log.w("CatMusicOnline", "Unable to destroy the online WebView", t)
                }
            }
            webView = null
        }
    }

    // The page is kept alive after the first visit so returning to 在线 does
    // not rebuild the whole MusicDL WebView. Leaving the tab only hides the
    // view: the page stays resumed so an online song continues through the
    // Library and Settings tabs. Local playback sends an explicit pause
    // request through OnlineAudioBus, so the two players never overlap.
    LaunchedEffect(active, webView) {
        val current = webView ?: return@LaunchedEffect
        if (active) {
            current.visibility = View.VISIBLE
            current.onResume()
        } else {
            current.visibility = View.INVISIBLE
        }
    }

    // Local Media3 playback always wins. This catches play/resume actions from
    // the library, playlists, headset or media notification while the user is
    // away from the Online tab.
    LaunchedEffect(webView) {
        val current = webView ?: return@LaunchedEffect
        OnlineAudioBus.pauseRequests.collect {
            current.evaluateJavascript(PAUSE_ONLINE_MEDIA_JS, null)
        }
    }

    // Keep the hearts in the page in sync with the native favourites shelf.
    val repository = remember { MusicRepository.get(context) }
    val favorites by repository.onlineFavorites.collectAsStateWithLifecycle()
    LaunchedEffect(webView, favorites) {
        val view = webView ?: return@LaunchedEffect
        val keys = favorites.joinToString(separator = ",", prefix = "[", postfix = "]") {
            JSONObject.quote(it.key)
        }
        view.evaluateJavascript(
            "window.CatMusic&&window.CatMusic.setFavoriteKeys($keys);",
            null
        )
    }

    BackHandler(enabled = active) {
        val current = webView
        if (current == null) {
            onExit()
            return@BackHandler
        }
        current.evaluateJavascript(
            "(function(){try{return !!(window.AppNative&&window.AppNative.handleBack());}" +
                "catch(e){return false;}})()"
        ) { result ->
            if (result != "true") onExit()
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .statusBarsPadding()
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                createOnlineWebView(
                    context = ctx,
                    onCreated = { created, createdBridge ->
                        webView = created
                        bridge = createdBridge
                    },
                    onOnlinePlaybackStarted = onOnlinePlaybackStarted
                )
            },
            update = { view ->
                view.visibility = if (active) View.VISIBLE else View.INVISIBLE
            }
        )
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 12.dp, end = 14.dp)
                .clip(RoundedCornerShape(50))
                .background(ComposeColor(0xD915171C))
                .clickable { showAccount = true }
                .padding(horizontal = 12.dp, vertical = 8.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    painter = painterResource(R.drawable.ic_stat_cat),
                    contentDescription = null,
                    tint = ComposeColor(0xFFD9FF57),
                    modifier = Modifier.size(14.dp)
                )
                Text(
                    "账号",
                    color = ComposeColor(0xFFF5F5F2),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.padding(start = 5.dp)
                )
            }
        }
    }

    if (showAccount) {
        AccountSheet(
            onDismiss = { showAccount = false },
            onPlayTracks = { tracks ->
                showAccount = false
                onPlayAccountPlaylist(tracks)
            },
            onSaveTrack = onSaveAccountTrack,
            savingKeys = accountSavingKeys,
            downloadedKeys = accountDownloadedKeys
        )
    }
}

@SuppressLint("SetJavaScriptEnabled")
private fun createOnlineWebView(
    context: Context,
    onCreated: (WebView, MusicBridge) -> Unit,
    onOnlinePlaybackStarted: () -> Unit
): WebView {
    val webView = WebView(context).apply {
        setBackgroundColor(Color.rgb(11, 12, 15))
        setOverScrollMode(View.OVER_SCROLL_NEVER)
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
    }

    webView.settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        databaseEnabled = true
        allowFileAccess = true
        allowContentAccess = true
        allowFileAccessFromFileURLs = false
        allowUniversalAccessFromFileURLs = false
        javaScriptCanOpenWindowsAutomatically = false
        setSupportMultipleWindows(false)
        mediaPlaybackRequiresUserGesture = false
        mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        loadsImagesAutomatically = true
        builtInZoomControls = false
        displayZoomControls = false
        setSupportZoom(false)
        textZoom = 100
        cacheMode = WebSettings.LOAD_DEFAULT
        defaultTextEncodingName = "utf-8"
    }

    if (BuildConfig.DEBUG) {
        WebView.setWebContentsDebuggingEnabled(true)
    }

    CookieManager.getInstance().apply {
        setAcceptCookie(true)
        setAcceptThirdPartyCookies(webView, true)
    }

    val bridge = MusicBridge(context, webView) {
        onOnlinePlaybackStarted()
    }
    webView.addJavascriptInterface(bridge, "Native")

    webView.webChromeClient = object : WebChromeClient() {
        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            Log.d(
                "CatMusicOnline",
                "${message.message()} (${message.sourceId()}:${message.lineNumber()})"
            )
            return true
        }
    }

    webView.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest
        ): Boolean = openExternally(context, request.url?.toString().orEmpty())

        @Suppress("DEPRECATION")
        override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean =
            openExternally(context, url)
    }

    webView.loadUrl("file:///android_asset/musicdl/www/index.html")
    onCreated(webView, bridge)
    return webView
}

private const val PAUSE_ONLINE_MEDIA_JS =
    "(function(){try{document.querySelectorAll('audio,video').forEach(function(el){" +
        "try{el.pause();}catch(e){}});}catch(e){}})();"

private fun openExternally(context: Context, url: String): Boolean {
    // The bundled page handles its own relative assets; any web navigation is
    // an external link from the About panel and belongs in a real browser.
    if (url.startsWith("http://") || url.startsWith("https://")) {
        runCatching {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }.onFailure {
            Log.w("CatMusicOnline", "No activity can open $url", it)
        }
        return true
    }
    return !url.startsWith("file://")
}
