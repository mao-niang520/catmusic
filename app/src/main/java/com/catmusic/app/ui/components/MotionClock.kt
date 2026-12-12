package com.catmusic.app.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import com.catmusic.app.data.AdaptiveMotion
import com.catmusic.app.data.LyricFrameRate
import kotlin.math.PI

/** Current refresh-rate policy, used by loops that choose their own cadence. */
val LocalMotionFrameRate = staticCompositionLocalOf { LyricFrameRate.ADAPTIVE }

/**
 * A display-clock-aligned time source throttled to the adaptive motion budget.
 *
 * Consumers read this state inside Canvas / graphicsLayer lambdas, so a frame
 * budget change invalidates drawing without recomposing the surrounding screen.
 */
val LocalAdaptiveMotionNanos = staticCompositionLocalOf<State<Long>> {
    mutableLongStateOf(0L)
}

/** 1f = idle; a menu-open ripple animates from 0f back to 1f. */
val LocalSceneRipple = staticCompositionLocalOf<State<Float>> {
    mutableFloatStateOf(1f)
}

@Composable
fun rememberAdaptiveMotionNanos(
    rate: LyricFrameRate,
    isPlaying: Boolean
): State<Long> {
    val frameNanos = remember { mutableLongStateOf(0L) }
    LaunchedEffect(rate, isPlaying) {
        var nextFrameAt = 0L
        while (true) {
            withFrameNanos { now ->
                val interval = AdaptiveMotion.frameIntervalNanos(rate, isPlaying)
                if (interval == 0L) {
                    nextFrameAt = 0L
                    frameNanos.longValue = now
                } else {
                    if (nextFrameAt == 0L) nextFrameAt = now + interval
                    // The adaptive boost can tighten the budget while a stale
                    // deadline is still far away; pull it back in that case.
                    if (nextFrameAt - now > interval * 2) nextFrameAt = now + interval
                    if (now >= nextFrameAt) {
                        frameNanos.longValue = now
                        nextFrameAt += interval
                        if (nextFrameAt <= now) nextFrameAt = now + interval
                    }
                }
            }
        }
    }
    return frameNanos
}

/**
 * Shared phase for the floating lyric motion. The state is read inside
 * graphicsLayer / Canvas lambdas, so it shifts layers without recomposing or
 * re-laying out any text while the rail is visibly moving.
 */
@Composable
fun rememberLyricFloatPhase(enabled: Boolean): State<Float> {
    val idle = remember { mutableFloatStateOf(0f) }
    if (!enabled) return idle
    val transition = rememberInfiniteTransition(label = "lyricFloat")
    return transition.animateFloat(
        initialValue = 0f,
        targetValue = (PI * 2.0).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(5600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "lyricFloatPhase"
    )
}
