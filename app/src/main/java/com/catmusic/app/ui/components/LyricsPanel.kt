package com.catmusic.app.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.catmusic.app.R
import com.catmusic.app.data.AdaptiveMotion
import com.catmusic.app.data.DesktopLyricsConfig
import com.catmusic.app.data.LyricMotionStyle
import com.catmusic.app.data.LyricDisplayLoader
import com.catmusic.app.data.LyricTranslationMode
import com.catmusic.app.data.Track
import com.catmusic.app.util.ParsedLyrics
import com.catmusic.app.util.formatClock
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlinx.coroutines.delay

private sealed interface LyricsState {
    data object Loading : LyricsState
    data object Missing : LyricsState
    data object Error : LyricsState
    data class Ready(val parsed: ParsedLyrics) : LyricsState
}

/**
 * The immersive lyric layer. It deliberately draws no card, no header and no
 * album art: the parent supplies a full-bleed gradient/sound field and this
 * layer keeps the current bilingual lyric floating in the middle of it.
 */
@Composable
fun ImmersiveLyrics(
    track: Track?,
    player: PlayerUiSnapshot,
    accent: Color,
    isLandscape: Boolean,
    offsetMs: Long,
    translationMode: LyricTranslationMode,
    lyricMotion: LyricMotionStyle = LyricMotionStyle.FLOAT,
    desktopLyricsConfig: DesktopLyricsConfig = DesktopLyricsConfig(),
    useFloatingOverlay: Boolean = true,
    onSeek: (Long) -> Unit,
    onImportLyrics: () -> Unit,
    modifier: Modifier = Modifier,
    leftAligned: Boolean = false
) {
    val context = LocalContext.current
    val lyricsKey = track?.lyricsFile

    var state by remember(track?.id, lyricsKey, translationMode) {
        mutableStateOf<LyricsState>(
            if (lyricsKey.isNullOrBlank()) LyricsState.Missing else LyricsState.Loading
        )
    }

    LaunchedEffect(track?.id, lyricsKey, translationMode) {
        if (lyricsKey.isNullOrBlank()) {
            state = LyricsState.Missing
            return@LaunchedEffect
        }
        state = LyricsState.Loading
        val base = LyricDisplayLoader.load(context, track, translationMode)
        if (base == null || base.lines.isEmpty()) {
            state = LyricsState.Missing
            return@LaunchedEffect
        }
        // Show the local document immediately; online completion can arrive a
        // moment later without holding the whole lyric page on a spinner.
        state = LyricsState.Ready(base)
        if (translationMode == LyricTranslationMode.ONLINE) {
            val enriched = LyricDisplayLoader.enrich(context, track, base)
            if (enriched !== base) state = LyricsState.Ready(enriched)
        }
    }

    val ready = state as? LyricsState.Ready
    val activeIndex by remember(ready, offsetMs) {
        derivedStateOf {
            val lyricPosition = (player.positionMs - offsetMs).coerceAtLeast(0L)
            ready?.parsed?.activeIndex(lyricPosition) ?: -1
        }
    }
    LaunchedEffect(activeIndex) {
        if (activeIndex >= 0) AdaptiveMotion.pulse()
    }

    Box(modifier = modifier, contentAlignment = Alignment.Center) {
        when (val current = state) {
            LyricsState.Loading -> CircularProgressIndicator(
                modifier = Modifier.size(26.dp),
                color = accent,
                strokeWidth = 2.dp
            )

            LyricsState.Missing -> LyricsPlaceholder(
                title = "还没有歌词",
                description = "导入 LRC 或 TXT 歌词，让文字浮在音乐里。",
                actionText = "导入歌词",
                accent = accent,
                onAction = onImportLyrics,
                modifier = Modifier.fillMaxSize()
            )

            LyricsState.Error -> LyricsPlaceholder(
                title = "歌词读取失败",
                description = "请选择 UTF-8、UTF-16 或 GBK 编码的 LRC / TXT 文件。",
                actionText = "重新选择",
                accent = accent,
                onAction = onImportLyrics,
                modifier = Modifier.fillMaxSize()
            )

            is LyricsState.Ready -> {
                if (current.parsed.hasTiming) {
                    // The floating stage is an overlay over the existing lyric
                    // implementation. `useFloatingOverlay = false` keeps the
                    // native timed rail available as a fallback.
                    if (useFloatingOverlay) {
                        FloatingLyricsOverlay(
                            trackId = track?.id,
                            parsed = current.parsed,
                            activeIndex = activeIndex,
                            isPlaying = player.isPlaying,
                            isLandscape = isLandscape,
                            accent = accent,
                            config = desktopLyricsConfig,
                            offsetMs = offsetMs,
                            onSeek = onSeek,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        TimedLyrics(
                            parsed = current.parsed,
                            activeIndex = activeIndex,
                            isLandscape = isLandscape,
                            leftAligned = leftAligned,
                            offsetMs = offsetMs,
                            lyricMotion = lyricMotion,
                            accent = accent,
                            onSeek = onSeek,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                } else {
                    PlainLyrics(
                        parsed = current.parsed,
                        leftAligned = leftAligned,
                        modifier = Modifier.fillMaxSize()
                    )
                }
            }
        }
    }
}

@Composable
private fun TimedLyrics(
    parsed: ParsedLyrics,
    activeIndex: Int,
    isLandscape: Boolean,
    leftAligned: Boolean,
    offsetMs: Long,
    lyricMotion: LyricMotionStyle,
    accent: Color,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier
) {
    val maxIndex = parsed.lines.lastIndex
    var selectedIndex by remember(parsed) { mutableStateOf<Int?>(null) }
    var isDragging by remember(parsed) { mutableStateOf(false) }
    var isTouching by remember(parsed) { mutableStateOf(false) }
    val latestSelected = rememberUpdatedState(selectedIndex)
    val latestActive = rememberUpdatedState(activeIndex.coerceIn(0, maxIndex))
    val latestOffset = rememberUpdatedState(offsetMs)
    val latestOnSeek = rememberUpdatedState(onSeek)

    LaunchedEffect(maxIndex) {
        selectedIndex = selectedIndex?.coerceIn(0, maxIndex)
    }

    // Previewing a lyric never changes playback. A tap commits the preview;
    // otherwise the live line returns after three seconds. Touch-down pauses
    // the countdown so a late tap still lands.
    LaunchedEffect(selectedIndex, isDragging, isTouching) {
        val selected = selectedIndex ?: return@LaunchedEffect
        if (!isDragging && !isTouching) {
            delay(3_000L)
            if (selectedIndex == selected) selectedIndex = null
        }
    }

    val seekModifier = if (parsed.hasTiming && maxIndex >= 0) {
        Modifier.pointerInput(parsed, isLandscape) {
            val lineStep = (if (isLandscape) 44.dp else 55.dp)
                .toPx()
                .coerceAtLeast(1f)
            val tapSlop = viewConfiguration.touchSlop.coerceAtLeast(6f)
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                isTouching = true
                val startIndex = (latestSelected.value ?: latestActive.value)
                    .coerceIn(0, maxIndex)
                var dragging = false
                try {
                    while (true) {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id }
                            ?: break
                        if (change.pressed) {
                            val dx = change.position.x - down.position.x
                            val dy = change.position.y - down.position.y
                            if (!dragging &&
                                abs(dy) > tapSlop &&
                                abs(dy) > abs(dx)
                            ) {
                                dragging = true
                                isDragging = true
                                selectedIndex = startIndex
                            }
                            if (dragging) {
                                val steps = (-dy / lineStep).roundToInt()
                                val target = (startIndex + steps).coerceIn(0, maxIndex)
                                if (selectedIndex != target) selectedIndex = target
                                change.consume()
                            }
                        } else {
                            if (dragging) {
                                change.consume()
                            } else {
                                val stayed =
                                    abs(change.position.x - down.position.x) <= tapSlop &&
                                        abs(change.position.y - down.position.y) <= tapSlop
                                val chosen = latestSelected.value
                                if (stayed && chosen != null) {
                                    parsed.lines.getOrNull(chosen)?.let { line ->
                                        latestOnSeek.value(
                                            (line.timeMs + latestOffset.value)
                                                .coerceAtLeast(0L)
                                        )
                                    }
                                    selectedIndex = null
                                    change.consume()
                                }
                            }
                            break
                        }
                    }
                } finally {
                    if (dragging) isDragging = false
                    isTouching = false
                }
            }
        }
    } else {
        Modifier
    }

    val displayIndex = selectedIndex?.coerceIn(0, maxIndex)
    val preview = displayIndex != null
    val targetIndex = (displayIndex ?: activeIndex.coerceAtLeast(0))
        .coerceIn(0, maxIndex)
    val targetTimeMs = displayIndex?.let { index ->
        parsed.lines.getOrNull(index)?.let { line ->
            (line.timeMs + offsetMs).coerceAtLeast(0L)
        }
    }
    val metrics = remember(isLandscape, leftAligned) {
        when {
            leftAligned -> TimedLyricMetrics(
                slot = 34.dp,
                mainSize = 15.sp,
                mainLineHeight = 19.sp,
                translationSize = 9.sp,
                translationLineHeight = 12.sp,
                horizontalPadding = 10.dp,
                topInset = 34.dp,
                bottomInset = 0.dp,
                mainMaxLines = 1
            )

            isLandscape -> TimedLyricMetrics(
                slot = 80.dp,
                mainSize = 22.sp,
                mainLineHeight = 28.sp,
                translationSize = 12.sp,
                translationLineHeight = 15.sp,
                horizontalPadding = 56.dp,
                topInset = 50.dp,
                bottomInset = 54.dp,
                mainMaxLines = 2
            )

            else -> TimedLyricMetrics(
                slot = 100.dp,
                mainSize = 25.sp,
                mainLineHeight = 32.sp,
                translationSize = 13.sp,
                translationLineHeight = 18.sp,
                horizontalPadding = 28.dp,
                topInset = 56.dp,
                bottomInset = 72.dp,
                mainMaxLines = 2
            )
        }
    }
    // A single continuously animated anchor replaces a cross-fade between two
    // fully-rendered windows. The old fade showed both lyric windows at once
    // and made line changes look like a ghosted double exposure; moving one
    // stable rail reads as a natural scroll instead.
    val anchor = remember(parsed) { Animatable(targetIndex.toFloat()) }
    val floatPhase = rememberLyricFloatPhase(lyricMotion == LyricMotionStyle.FLOAT)
    LaunchedEffect(targetIndex, parsed, isDragging) {
        val target = targetIndex.toFloat()
        val delta = target - anchor.value
        when {
            abs(delta) > 4f -> anchor.snapTo(target)
            isDragging -> anchor.animateTo(
                targetValue = target,
                animationSpec = tween(
                    durationMillis = 90,
                    easing = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)
                )
            )

            else -> anchor.animateTo(
                targetValue = target,
                animationSpec = tween(
                    durationMillis = 540,
                    easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
                )
            )
        }
    }

    BoxWithConstraints(modifier.then(seekModifier)) {
        val density = LocalDensity.current
        val slotPx = with(density) { metrics.slot.toPx() }
        val floatAmplitudePx = with(density) {
            (if (isLandscape) 3.dp else 4.5.dp).toPx()
        }
        val contentHeight = (maxHeight - metrics.topInset - metrics.bottomInset)
            .coerceAtLeast(metrics.slot)
        val halfViewportPx = with(density) { (contentHeight / 2).toPx() }
        val radius = (
            ceil(contentHeight.value / metrics.slot.value / 2f).toInt() + 1
            ).coerceAtLeast(3)
        val first = (targetIndex - radius).coerceAtLeast(0)
        val last = (targetIndex + radius).coerceAtMost(maxIndex)

        Box(
            Modifier
                .fillMaxSize()
                .padding(top = metrics.topInset, bottom = metrics.bottomInset)
                .clipToBounds()
        ) {
            for (index in first..last) {
                val line = parsed.lines[index]
                key(index) {
                    LyricSlot(
                        line = line,
                        distance = abs(index - targetIndex),
                        isActive = index == targetIndex,
                        leftAligned = leftAligned,
                        metrics = metrics,
                        motion = lyricMotion,
                        accent = accent,
                        onClick = if (!preview && parsed.hasTiming) {
                            {
                                onSeek(
                                    (line.timeMs + offsetMs).coerceAtLeast(0L)
                                )
                            }
                        } else {
                            null
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(metrics.slot)
                            // Translation is a draw-layer transform, not an
                            // offset layout pass: the whole rail can glide at
                            // 60/120 fps without re-laying out every lyric row.
                            .graphicsLayer {
                                var top = halfViewportPx - slotPx / 2f +
                                    (index - anchor.value) * slotPx
                                if (lyricMotion == LyricMotionStyle.FLOAT) {
                                    val amplitude = if (index == targetIndex) {
                                        floatAmplitudePx * 1.6f
                                    } else {
                                        floatAmplitudePx
                                    }
                                    top += sin(
                                        floatPhase.value + index * 0.85f
                                    ) * amplitude
                                }
                                translationY = top
                            }
                    )
                }
            }
        }
        if (targetTimeMs != null) {
            val hudShape = RoundedCornerShape(50)
            Row(
                modifier = Modifier
                    .align(
                        if (leftAligned) Alignment.TopStart
                        else Alignment.TopCenter
                    )
                    .padding(top = if (isLandscape) 2.dp else 8.dp)
                    .clip(hudShape)
                    .background(Color.Black.copy(alpha = 0.26f))
                    .border(1.dp, Color.White.copy(alpha = 0.07f), hudShape)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = formatClock(targetTimeMs),
                    style = MaterialTheme.typography.titleSmall.copy(
                        fontSize = if (isLandscape) 14.sp else 16.sp,
                        fontWeight = FontWeight.SemiBold
                    ),
                    color = accent
                )
                Spacer(Modifier.width(7.dp))
                Text(
                    text = if (isDragging) {
                        "上滑快进 · 下滑回退"
                    } else {
                        "点击跳转"
                    },
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontSize = if (isLandscape) 9.sp else 10.sp
                    ),
                    color = Color.White.copy(alpha = 0.58f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (!isDragging) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "3 秒后返回",
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontSize = if (isLandscape) 8.5.sp else 9.5.sp
                        ),
                        color = Color.White.copy(alpha = 0.30f),
                        maxLines = 1
                    )
                }
            }
        }
    }
}

private data class TimedLyricMetrics(
    val slot: Dp,
    val mainSize: TextUnit,
    val mainLineHeight: TextUnit,
    val translationSize: TextUnit,
    val translationLineHeight: TextUnit,
    val horizontalPadding: Dp,
    val topInset: Dp,
    val bottomInset: Dp,
    val mainMaxLines: Int
)

@Composable
private fun LyricSlot(
    line: com.catmusic.app.util.LyricLine,
    distance: Int,
    isActive: Boolean,
    leftAligned: Boolean,
    metrics: TimedLyricMetrics,
    motion: LyricMotionStyle,
    accent: Color,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier
) {
    val baseAlpha = when (distance) {
        0 -> 1f
        1 -> 0.46f
        else -> 0.30f
    }
    val mainColor by animateColorAsState(
        targetValue = if (isActive) {
            Color(0xFFFFFAF6)
        } else {
            Color(0xFFE2C7D2).copy(alpha = baseAlpha)
        },
        animationSpec = tween(380),
        label = "lyricColor"
    )
    val translationColor by animateColorAsState(
        targetValue = if (isActive) {
            Color(0xFFEDE0E6).copy(alpha = 0.84f)
        } else {
            Color(0xFFD6C1CB).copy(alpha = baseAlpha * 0.70f)
        },
        animationSpec = tween(380),
        label = "lyricTranslationColor"
    )
    val emphasis by animateFloatAsState(
        targetValue = if (isActive) 1f else 0f,
        animationSpec = tween(
            durationMillis = 420,
            easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
        ),
        label = "lyricEmphasis"
    )
    val activeGlow = Shadow(
        color = Color.White.copy(alpha = 0.30f),
        offset = Offset.Zero,
        blurRadius = 18f
    )
    val translation = line.translation?.takeIf { it.isNotBlank() }
    val clickModifier = if (onClick != null) {
        Modifier.bouncyClickable(pressScale = 0.99f, onClick = onClick)
    } else {
        Modifier
    }
    val align = if (leftAligned) TextAlign.Start else TextAlign.Center

    Box(modifier = modifier, contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .then(clickModifier)
                .padding(horizontal = metrics.horizontalPadding),
            horizontalAlignment = if (leftAligned) {
                Alignment.Start
            } else {
                Alignment.CenterHorizontally
            }
        ) {
            val mainStyle = MaterialTheme.typography.headlineMedium.copy(
                fontSize = metrics.mainSize,
                lineHeight = metrics.mainLineHeight,
                fontWeight = if (isActive) {
                    FontWeight.ExtraBold
                } else {
                    FontWeight.SemiBold
                },
                letterSpacing = 0.3.sp,
                textAlign = align,
                shadow = if (isActive) activeGlow else null,
                lineBreak = LineBreak.Heading
            )
            val echoStyle = mainStyle.copy(shadow = null)
            val tilt = when {
                motion != LyricMotionStyle.TILT -> 0f
                isActive -> -3.2f
                else -> -1.0f
            }
            Box(Modifier.fillMaxWidth()) {
                if (isActive && motion == LyricMotionStyle.ECHO) {
                    Text(
                        text = line.text,
                        style = echoStyle,
                        color = accent.copy(alpha = 0.20f),
                        textAlign = align,
                        maxLines = metrics.mainMaxLines,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .graphicsLayer {
                                translationY = -4.dp.toPx()
                                scaleX = 1.015f
                                scaleY = 1.015f
                            }
                    )
                    Text(
                        text = line.text,
                        style = echoStyle,
                        color = Color.White.copy(alpha = 0.08f),
                        textAlign = align,
                        maxLines = metrics.mainMaxLines,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .graphicsLayer {
                                translationY = 4.dp.toPx()
                                scaleX = 0.995f
                                scaleY = 0.995f
                            }
                    )
                }
                Text(
                    text = line.text,
                    style = mainStyle,
                    color = mainColor,
                    textAlign = align,
                    maxLines = metrics.mainMaxLines,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .fillMaxWidth()
                        .graphicsLayer {
                            val scale = 1f + emphasis * 0.05f
                            scaleX = scale
                            scaleY = scale
                            rotationZ = tilt
                            transformOrigin = if (leftAligned) {
                                TransformOrigin(0f, 0.5f)
                            } else {
                                TransformOrigin.Center
                            }
                        }
                )
            }
            if (translation != null) {
                Spacer(Modifier.height(4.dp))
                Text(
                    text = translation,
                    style = MaterialTheme.typography.bodyMedium.copy(
                        fontSize = metrics.translationSize,
                        lineHeight = metrics.translationLineHeight,
                        fontWeight = FontWeight.Normal,
                        textAlign = align,
                        lineBreak = LineBreak.Paragraph
                    ),
                    color = translationColor,
                    textAlign = align,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

@Composable
private fun PlainLyrics(
    parsed: ParsedLyrics,
    leftAligned: Boolean,
    modifier: Modifier = Modifier
) {
    LazyColumn(
        modifier = modifier,
        horizontalAlignment = if (leftAligned) {
            Alignment.Start
        } else {
            Alignment.CenterHorizontally
        },
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = if (leftAligned) 0.dp else 28.dp,
            end = if (leftAligned) 0.dp else 28.dp,
            top = if (leftAligned) 4.dp else 90.dp,
            bottom = if (leftAligned) 4.dp else 90.dp
        ),
        verticalArrangement = Arrangement.spacedBy(if (leftAligned) 9.dp else 14.dp)
    ) {
        items(parsed.lines) { line ->
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = if (leftAligned) {
                    Alignment.Start
                } else {
                    Alignment.CenterHorizontally
                }
            ) {
                Text(
                    text = line.text,
                    style = MaterialTheme.typography.headlineSmall.copy(
                        fontSize = if (leftAligned) 16.sp else 22.sp,
                        lineHeight = if (leftAligned) 22.sp else 30.sp,
                        fontWeight = FontWeight.Medium,
                        textAlign = if (leftAligned) TextAlign.Start else TextAlign.Center
                    ),
                    color = Color(0xFFE9DEE4).copy(alpha = 0.72f),
                    textAlign = if (leftAligned) TextAlign.Start else TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
                if (!line.translation.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = line.translation,
                        style = MaterialTheme.typography.bodySmall.copy(
                            fontSize = if (leftAligned) 10.5.sp else 13.5.sp,
                            lineHeight = if (leftAligned) 14.sp else 18.sp,
                            textAlign = if (leftAligned) TextAlign.Start else TextAlign.Center
                        ),
                        color = Color(0xFFD6C1CB).copy(alpha = 0.46f),
                        textAlign = if (leftAligned) TextAlign.Start else TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }
    }
}

@Composable
private fun LyricsPlaceholder(
    title: String,
    description: String,
    actionText: String,
    accent: Color,
    onAction: () -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.padding(horizontal = 36.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(
            painter = painterResource(R.drawable.ic_lyrics),
            contentDescription = null,
            tint = accent.copy(alpha = 0.68f),
            modifier = Modifier.size(30.dp)
        )
        Spacer(Modifier.height(14.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.headlineSmall.copy(
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center
            ),
            color = Color(0xFFF3EAEC)
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = description,
            style = MaterialTheme.typography.bodyMedium.copy(
                textAlign = TextAlign.Center,
                lineHeight = 21.sp
            ),
            color = Color(0xFFD9C8CE).copy(alpha = 0.52f)
        )
        Spacer(Modifier.height(20.dp))
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(50))
                .background(Color.White.copy(alpha = 0.055f))
                .bouncyClickable(pressScale = 0.94f, onClick = onAction)
                .padding(horizontal = 16.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                painter = painterResource(R.drawable.ic_add),
                contentDescription = null,
                tint = accent.copy(alpha = 0.85f),
                modifier = Modifier.size(14.dp)
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = actionText,
                style = MaterialTheme.typography.labelLarge,
                color = Color.White.copy(alpha = 0.66f)
            )
        }
    }
}
