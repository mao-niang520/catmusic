package com.catmusic.app.ui.components

import android.content.ContentResolver
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.catmusic.app.data.DesktopLyricsConfig
import com.catmusic.app.data.DesktopLyricsStyle
import com.catmusic.app.util.LyricLine
import com.catmusic.app.util.ParsedLyrics
import kotlinx.coroutines.isActive
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * A floating lyric layer drawn over the ordinary timed lyric page.
 *
 * It deliberately consumes the already-parsed [ParsedLyrics] instead of
 * touching the file parser, and uses the desktop lyric colour/size/outline so
 * the in-app stage and the desktop window feel like the same lyric material.
 * Motion is expressed through draw-only graphics layers: the positions,
 * breathing glow and depth blur never trigger lyric re-layout.
 */
@Composable
fun FloatingLyricsOverlay(
    trackId: String?,
    parsed: ParsedLyrics,
    activeIndex: Int,
    isPlaying: Boolean,
    isLandscape: Boolean,
    accent: Color,
    config: DesktopLyricsConfig,
    offsetMs: Long,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier
) {
    if (parsed.lines.isEmpty()) return

    val motionEnabled = rememberSystemMotionEnabled()
    // The phases stop advancing while playback is paused. This preserves the
    // last floating pose (no jump) and, importantly, stops invalidating the
    // overlay every frame when the lyric stage is static.
    val driftPhase = rememberLivingPhase(
        active = motionEnabled && isPlaying,
        radiansPerSecond = (PI * 2.0 / 46.0).toFloat(),
        label = "floatingLyricDrift"
    )
    val breathPhase = rememberLivingPhase(
        active = motionEnabled && isPlaying,
        radiansPerSecond = (PI * 2.0 / 8.6).toFloat(),
        label = "floatingLyricBreath"
    )
    val ambientMotion = animateFloatAsState(
        targetValue = if (motionEnabled && isPlaying) 1f else 0f,
        animationSpec = tween(1_400, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)),
        label = "floatingLyricAmbient"
    )
    val reveal = remember(trackId) { Animatable(0f) }
    LaunchedEffect(trackId) {
        reveal.snapTo(0f)
        reveal.animateTo(
            targetValue = 1f,
            animationSpec = tween(
                durationMillis = if (motionEnabled) 1_000 else 260,
                easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
            )
        )
    }

    val maxIndex = parsed.lines.lastIndex
    val focalIndex = activeIndex.coerceIn(0, maxIndex)
    val hasActive = activeIndex in 0..maxIndex
    // Keep the active line and two neighbours on each side. A tighter halo
    // reads as atmosphere instead of a wall of ghost text and also avoids
    // stacking four blurred layers in the upper air on a tall phone.
    val radius = 2
    val first = (focalIndex - radius).coerceAtLeast(0)
    val last = (focalIndex + radius).coerceAtMost(maxIndex)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .clipToBounds()
            // Keep every floating line between the top bar and the bottom
            // controls. The shared backdrop remains visible through this
            // inset; there is no panel behind the text.
            .padding(
                top = if (isLandscape) 10.dp else 20.dp,
                bottom = if (isLandscape) 10.dp else 16.dp
            )
    ) {
        val density = LocalDensity.current
        val widthPx = with(density) { maxWidth.toPx() }
        val heightPx = with(density) { maxHeight.toPx() }
        val activeSize = config.fontSizeSp
            .coerceIn(
                DesktopLyricsConfig.MIN_FONT_SIZE_SP,
                DesktopLyricsConfig.MAX_FONT_SIZE_SP
            ) * if (isLandscape) 0.92f else 1f
        val strokeWidthPx = with(density) {
            when (config.style) {
                DesktopLyricsStyle.OUTLINE -> 1.45.dp.toPx()
                DesktopLyricsStyle.NEON -> 0.85.dp.toPx()
                else -> 0f
            }
        }

        // The stage is completely transparent. It only adds a soft, open
        // accent bloom that helps the active line feel embedded in the air;
        // the full-screen dream backdrop remains the one visible background.
        Box(
            Modifier
                .fillMaxSize()
                .drawBehind {
                    drawFloatingAtmosphere(
                        phase = driftPhase.value,
                        accent = accent,
                        reveal = reveal.value,
                        motion = ambientMotion.value,
                        compact = isLandscape
                    )
                }
        )

        // Draw the active line last so its glow sits above the mist and the
        // faded context lines.
        val drawOrder = (first..last).sortedBy { if (hasActive && it == focalIndex) 1 else 0 }
        drawOrder.forEach { index ->
            val line = parsed.lines[index]
            key(index) {
                ScatterLyricLine(
                    index = index,
                    line = line,
                    distance = index - focalIndex,
                    isActive = hasActive && index == focalIndex,
                    isPlaying = isPlaying,
                    reducedMotion = !motionEnabled,
                    isLandscape = isLandscape,
                    widthPx = widthPx,
                    heightPx = heightPx,
                    activeSize = activeSize,
                    strokeWidthPx = strokeWidthPx,
                    baseColor = Color(config.colorArgb),
                    accent = accent,
                    style = config.style,
                    driftPhase = driftPhase,
                    breathPhase = breathPhase,
                    reveal = reveal,
                    offsetMs = offsetMs,
                    onSeek = onSeek
                )
            }
        }
    }
}

@Composable
private fun ScatterLyricLine(
    index: Int,
    line: LyricLine,
    distance: Int,
    isActive: Boolean,
    isPlaying: Boolean,
    reducedMotion: Boolean,
    isLandscape: Boolean,
    widthPx: Float,
    heightPx: Float,
    activeSize: Float,
    strokeWidthPx: Float,
    baseColor: Color,
    accent: Color,
    style: DesktopLyricsStyle,
    driftPhase: State<Float>,
    breathPhase: State<Float>,
    reveal: Animatable<Float, *>,
    offsetMs: Long,
    onSeek: (Long) -> Unit
) {
    val density = LocalDensity.current
    val distanceAbs = abs(distance)
    val seed = remember(index, line.text) { lyricSeed(index, line.text) }

    // The five visible lines are laid out by their distance from the active
    // line: two above, the focal line in the middle, two below. Every context
    // line owns a different height, so text can never overlap even when a
    // long line is clamped inward or its blur expands. Positions animate, so
    // when the song advances the whole constellation glides one row instead
    // of snapping or cross-fading into a pile.
    val (baseX, baseY) = when (distance) {
        -2 -> 0.28f to 0.15f
        -1 -> 0.72f to 0.29f
        0 -> 0.50f to 0.42f
        1 -> 0.28f to 0.69f
        else -> 0.72f to 0.83f
    }
    val targetScatterX = (baseX + (hash01(seed, 1) - 0.5f) * 0.035f)
        .coerceIn(0.14f, 0.86f)
    val targetScatterY = baseY + (hash01(seed, 2) - 0.5f) * 0.018f
    val scatterX by animateFloatAsState(
        targetValue = targetScatterX,
        animationSpec = tween(
            durationMillis = if (reducedMotion) 0 else 900,
            easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
        ),
        label = "floatingLyricX$index"
    )
    val scatterY by animateFloatAsState(
        targetValue = targetScatterY,
        animationSpec = tween(
            durationMillis = if (reducedMotion) 0 else 900,
            easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
        ),
        label = "floatingLyricY$index"
    )
    val tilt = (hash01(seed, 4) - 0.5f) * 9f
    // The measured glyph size stays stable for a line. The active line grows
    // through its graphics layer instead, so becoming current never triggers a
    // text re-measure / reflow.
    val sizeFactor = 0.64f + hash01(seed, 5) * 0.10f
    val driftAmpX = (0.008f + hash01(seed, 6) * 0.017f) *
        if (isLandscape) 0.70f else 1f
    val driftAmpY = 0.010f + hash01(seed, 7) * 0.022f
    val driftSpeed = 0.55f + hash01(seed, 8) * 0.95f
    val phaseOffset = hash01(seed, 9) * (PI * 2f).toFloat()

    var pressed by remember { mutableStateOf(false) }
    val pressState = animateFloatAsState(
        targetValue = if (pressed) 1f else 0f,
        animationSpec = tween(if (reducedMotion) 80 else 150),
        label = "floatingLyricPress$index"
    )
    val weightState = animateFloatAsState(
        targetValue = if (isActive) 1f else 0f,
        animationSpec = tween(
            durationMillis = if (reducedMotion) 240 else 920,
            easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
        ),
        label = "floatingLyricWeight$index"
    )
    val targetAlpha = if (isActive) {
        1f
    } else {
        when {
            !isPlaying -> if (distanceAbs <= 1) 0.20f else 0.08f
            distanceAbs == 0 -> 0.42f
            distanceAbs == 1 -> 0.29f
            distanceAbs == 2 -> 0.15f
            else -> 0.060f
        } * (0.78f + hash01(seed, 10) * 0.22f)
    }
    val alphaState = animateFloatAsState(
        targetValue = targetAlpha,
        animationSpec = tween(
            durationMillis = if (reducedMotion) 220 else 820,
            easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
        ),
        label = "floatingLyricAlpha$index"
    )
    val motionScaleState = animateFloatAsState(
        targetValue = if (isPlaying && !reducedMotion) 1f else 0f,
        animationSpec = tween(1_100, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)),
        label = "floatingLyricMotion$index"
    )

    val fontSp = activeSize * sizeFactor
    val maxLines = if (isActive) 2 else 1
    val displayText = if (isActive) splitActiveLine(line.text) else line.text
    val shadowColor = when {
        isActive -> accent.copy(alpha = 0.62f)
        distance > 0 -> Color(0xFF8FE8FF).copy(alpha = 0.18f)
        else -> Color(0xFFC3A8FF).copy(alpha = 0.16f)
    }
    val textStyle = TextStyle(
        fontSize = fontSp.sp,
        lineHeight = (fontSp * 1.24f).sp,
        fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
        letterSpacing = 0.3.sp,
        textAlign = TextAlign.Center,
        lineBreak = LineBreak.Heading,
        shadow = Shadow(
            color = shadowColor,
            offset = Offset.Zero,
            blurRadius = if (isActive) 24f else 12f
        )
    )
    val strokeStyle = textStyle.copy(
        drawStyle = Stroke(
            width = strokeWidthPx,
            cap = StrokeCap.Round,
            join = StrokeJoin.Round
        ),
        shadow = null
    )
    val mainColor = if (isActive) {
        lerp(baseColor, Color.White, 0.52f)
    } else {
        baseColor
    }
    val outlineColor = when (style) {
        DesktopLyricsStyle.OUTLINE -> Color.Black.copy(alpha = 0.76f)
        DesktopLyricsStyle.NEON -> accent.copy(alpha = 0.35f)
        else -> Color.Transparent
    }

    val near = distanceAbs <= 2
    val targetBlur = when {
        isActive -> 0f
        distanceAbs == 1 -> 1.25f
        distanceAbs == 2 -> 2.20f
        distanceAbs == 3 -> 3.20f
        else -> 4.20f
    }
    val canBlur = Build.VERSION.SDK_INT >= 31
    val blurDp = if (near && canBlur && !reducedMotion) {
        animateFloatAsState(
            targetValue = targetBlur,
            animationSpec = tween(680, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)),
            label = "floatingLyricBlur$index"
        ).value
    } else {
        targetBlur
    }
    val blurModifier = if (canBlur && blurDp > 0.10f) {
        Modifier.blur(blurDp.dp)
    } else {
        Modifier
    }

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier
                .widthIn(
                    max = with(density) {
                        // The active line owns the centre. Context lines stay
                        // narrower so they read as distant echoes instead of
                        // competing with the highlighted words.
                        (widthPx * if (isActive) 0.90f else 0.64f).toDp()
                    }
                )
                // A draw-only halo lets the active line glow out into the air
                // instead of sitting in a container. It is part of the text
                // layer, so the halo fades and moves with the line.
                .drawBehind {
                    if (isActive) {
                        val strength =
                            weightState.value * alphaState.value * reveal.value
                        if (strength > 0.01f) {
                            val glowCenter = Offset(
                                size.width * 0.5f,
                                size.height * 0.5f
                            )
                            val glowRadius = size.maxDimension * 0.92f +
                                14.dp.toPx()
                            drawCircle(
                                brush = Brush.radialGradient(
                                    colors = listOf(
                                        accent.copy(alpha = 0.13f * strength),
                                        accent.copy(alpha = 0.045f * strength),
                                        Color.Transparent
                                    ),
                                    center = glowCenter,
                                    radius = glowRadius
                                ),
                                radius = glowRadius,
                                center = glowCenter
                            )
                        }
                    }
                }
                .graphicsLayer {
                    val weight = weightState.value
                    val press = pressState.value
                    val motionScale = motionScaleState.value
                    val driftX = sin(driftPhase.value * driftSpeed + phaseOffset) *
                        widthPx * driftAmpX * motionScale * (1f - weight * 0.72f)
                    val driftY = cos(driftPhase.value * driftSpeed * 0.82f + phaseOffset) *
                        heightPx * driftAmpY * motionScale * (1f - weight * 0.72f)
                    val scatterPxX = (scatterX - 0.5f) * widthPx * 0.92f
                    // [scatterY] is a stable fraction of the stage, so the
                    // six context positions leave an empty band for the
                    // active line instead of colliding with it.
                    val scatterPxY = (scatterY - 0.5f) * heightPx
                    val lift = press * if (reducedMotion) 0f else 6.dp.toPx()
                    val breathe = if (reducedMotion) 0f else {
                        sin(breathPhase.value + phaseOffset * 0.35f) *
                            0.014f * weight * motionScale
                    }
                    val targetScale = 0.82f + weight * 0.28f + press * 0.035f + breathe
                    scaleX = targetScale
                    scaleY = targetScale
                    // Keep the whole scaled line inside the stage. Long lines
                    // are allowed to sit near an edge, but never run off it.
                    val maxX = ((widthPx - size.width * targetScale) / 2f)
                        .coerceAtLeast(0f)
                    val maxY = ((heightPx - size.height * targetScale) / 2f)
                        .coerceAtLeast(0f)
                    translationX = (scatterPxX * (1f - weight) + driftX)
                        .coerceIn(-maxX, maxX)
                    translationY = (
                        scatterPxY * (1f - weight) - heightPx * 0.045f * weight +
                            driftY - lift
                        ).coerceIn(-maxY, maxY)
                    rotationZ = tilt * (1f - weight * 0.78f)
                    val slowFlicker = if (reducedMotion || !isPlaying) {
                        1f
                    } else {
                        0.90f + 0.10f * sin(breathPhase.value * 0.52f + phaseOffset)
                    }
                    alpha = (alphaState.value * reveal.value * slowFlicker).let { base ->
                        base + (1f - base) * press
                    }.coerceIn(0f, 1f)
                }
                .then(blurModifier)
                .pointerInput(index, line.timeMs, offsetMs) {
                    detectTapGestures(
                        onPress = {
                            pressed = true
                            val released = tryAwaitRelease()
                            pressed = false
                            if (released) {
                                onSeek((line.timeMs + offsetMs).coerceAtLeast(0L))
                            }
                        }
                    )
                }
                .padding(horizontal = 10.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (strokeWidthPx > 0f) {
                Box {
                    Text(
                        text = displayText,
                        style = strokeStyle,
                        color = outlineColor,
                        textAlign = TextAlign.Center,
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = displayText,
                        style = textStyle,
                        color = mainColor,
                        textAlign = TextAlign.Center,
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            } else {
                Text(
                    text = displayText,
                    style = textStyle,
                    color = mainColor,
                    textAlign = TextAlign.Center,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis
                )
            }
            val translation = line.translation?.takeIf { it.isNotBlank() }
            if (isActive && translation != null) {
                Spacer(Modifier.height(3.dp))
                Text(
                    text = translation,
                    style = TextStyle(
                        fontSize = (fontSp * 0.50f).sp,
                        lineHeight = (fontSp * 0.66f).sp,
                        fontWeight = FontWeight.Normal,
                        letterSpacing = 0.15.sp,
                        textAlign = TextAlign.Center,
                        shadow = Shadow(
                            color = Color.Black.copy(alpha = 0.35f),
                            offset = Offset.Zero,
                            blurRadius = 8f
                        )
                    ),
                    color = baseColor.copy(alpha = 0.58f),
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawFloatingAtmosphere(
    phase: Float,
    accent: Color,
    reveal: Float,
    motion: Float,
    compact: Boolean
) {
    // No rectangle, no scrim, no saveLayer: every shape below ends in a fully
    // transparent stop, so the lyric overlay cannot cut a dark panel out of
    // the full-screen backdrop. "presence" keeps a gentle bloom even while
    // playback is paused; motion only controls the slow breathing.
    val presence = reveal.coerceIn(0f, 1f) * (0.58f + 0.42f * motion)
    val drift = sin(phase) * 0.038f * motion
    val breathe = 0.5f + 0.5f * sin(phase * 0.72f + 1.3f) * motion

    val centerGlow = Offset(
        x = size.width * (0.50f + drift),
        y = size.height * (if (compact) 0.44f else 0.45f)
    )
    val centerRadius = size.maxDimension * (if (compact) 0.52f else 0.60f)
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                accent.copy(alpha = (0.050f + 0.018f * breathe) * presence),
                accent.copy(alpha = (0.018f + 0.006f * breathe) * presence),
                Color.Transparent
            ),
            center = centerGlow,
            radius = centerRadius
        ),
        radius = centerRadius,
        center = centerGlow
    )

    // Two very low-alpha asymmetric echoes widen the air without tinting the
    // whole stage one flat colour.
    val lowerLeft = Offset(
        x = size.width * (0.22f - drift * 1.2f),
        y = size.height * 0.64f
    )
    val upperRight = Offset(
        x = size.width * (0.80f + drift),
        y = size.height * 0.28f
    )
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                accent.copy(alpha = 0.018f * presence),
                Color.Transparent
            ),
            center = lowerLeft,
            radius = size.maxDimension * 0.38f
        ),
        radius = size.maxDimension * 0.38f,
        center = lowerLeft
    )
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                Color.White.copy(alpha = 0.012f * presence),
                Color.Transparent
            ),
            center = upperRight,
            radius = size.maxDimension * 0.32f
        ),
        radius = size.maxDimension * 0.32f,
        center = upperRight
    )
}

/**
 * Chinese lyric files often separate two phrases with a space. Letting the
 * text engine wrap at the last character can leave a one-character tail
 * ("侧 / 脸还是很美"), so active lines longer than ten characters prefer the
 * space nearest their middle as an intentional two-line break.
 */
private fun splitActiveLine(text: String): String {
    if (text.length <= 10) return text
    // Do not force a two-line break on Latin lyrics; their own word wrapping
    // is better. CJK/kana/hangul phrases usually read better as balanced lines.
    val hasCjk = text.any {
        it.code in 0x3040..0x9FFF || it.code in 0xAC00..0xD7AF
    }
    if (!hasCjk) return text
    val middle = text.length / 2
    var best = -1
    for (i in text.indices) {
        if (text[i] != ' ') continue
        if (best < 0 || abs(i - middle) < abs(best - middle)) best = i
    }
    if (best <= 0 || best >= text.lastIndex) return text
    val first = text.substring(0, best).trimEnd()
    val second = text.substring(best + 1).trimStart()
    if (first.isEmpty() || second.isEmpty()) return text
    return "$first\n$second"
}

@Composable
private fun rememberLivingPhase(
    active: Boolean,
    radiansPerSecond: Float,
    label: String
): State<Float> {
    val phase = remember(label) { mutableFloatStateOf(0f) }
    LaunchedEffect(active, radiansPerSecond, label) {
        if (!active) return@LaunchedEffect
        var lastFrame = withFrameNanos { it }
        while (isActive) {
            withFrameNanos { now ->
                val delta = ((now - lastFrame) / 1_000_000_000.0).toFloat()
                    .coerceIn(0f, 0.05f)
                lastFrame = now
                phase.floatValue =
                    (phase.floatValue + delta * radiansPerSecond) % (PI * 2.0).toFloat()
            }
        }
    }
    return phase
}

@Composable
private fun rememberSystemMotionEnabled(): Boolean {
    val context = LocalContext.current
    val resolver = context.contentResolver
    var enabled by remember { mutableStateOf(readAnimatorScale(resolver) > 0.01f) }
    DisposableEffect(resolver) {
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                enabled = readAnimatorScale(resolver) > 0.01f
            }
        }
        resolver.registerContentObserver(
            Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
            false,
            observer
        )
        onDispose { resolver.unregisterContentObserver(observer) }
    }
    return enabled
}

private fun readAnimatorScale(resolver: ContentResolver): Float =
    runCatching {
        Settings.Global.getFloat(
            resolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            1f
        )
    }.getOrDefault(1f)

private fun lyricSeed(index: Int, text: String): Int {
    var hash = index * 0x9E3779B1.toInt() xor text.hashCode()
    hash = hash xor (hash ushr 16)
    hash *= 0x7FEB352D
    hash = hash xor (hash ushr 15)
    hash *= 0x846CA68B.toInt()
    hash = hash xor (hash ushr 16)
    return hash
}

private fun hash01(seed: Int, salt: Int): Float {
    var x = seed xor (salt * 0x9E3779B1.toInt())
    x = x xor (x ushr 16)
    x *= 0x85EBCA6B.toInt()
    x = x xor (x ushr 13)
    x *= 0xC2B2AE35.toInt()
    x = x xor (x ushr 16)
    return ((x ushr 8) and 0xFFFFFF) / 16_777_216f
}
