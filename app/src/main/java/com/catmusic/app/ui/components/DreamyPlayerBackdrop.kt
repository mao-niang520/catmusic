package com.catmusic.app.ui.components

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * One full-bleed dream scene shared by the cover stage and the lyric stage.
 *
 * The background is deliberately not a stack of cards or a dark panel. It is
 * a single Canvas that covers every pixel of the player, including the space
 * behind the cutout and the navigation gesture area. All shapes are radial
 * gradients whose outer stop is fully transparent, so there is no rectangular
 * edge anywhere in the composition.
 *
 * Colour source:
 *  - [accent] is extracted from the current artwork (or its deterministic
 *    fallback palette) by NowPlayingScreen.
 *  - Every other tone is a lerp between that accent, white and deep space.
 *    No unrelated hue is introduced.
 *
 * The slow fields use periods of 21–31 seconds. They are driven by the shared
 * adaptive motion clock, so the scene remains cheap while paused and never
 * starts a second animation loop of its own.
 */
@Composable
fun DreamyPlayerBackdrop(
    accent: Color,
    modifier: Modifier = Modifier
) {
    val motionNanos = LocalAdaptiveMotionNanos.current
    val palette = remember(accent) { DreamPalette.from(accent) }

    Box(modifier.fillMaxSize()) {
        Canvas(Modifier.fillMaxSize()) {
            if (size.width <= 1f || size.height <= 1f) return@Canvas
            val width = size.width
            val height = size.height
            val span = size.maxDimension
            val seconds = motionNanos.value / 1_000_000_000f
            val twoPi = 2f * PI.toFloat()

            // Deep-space base. The diagonal is normalized to the canvas, so a
            // 16:9 landscape and a 9:20 portrait both stay edge-to-edge with no
            // stretched bitmap and no letterboxing.
            drawRect(
                brush = Brush.linearGradient(
                    colors = listOf(palette.top, palette.middle, palette.bottom),
                    start = Offset(0f, 0f),
                    end = Offset(width * 0.78f, height)
                )
            )

            // Primary cover-colour glow: a little above the visual centre so
            // the lyric stage has a luminous "sky" and the cover has a halo.
            // The radius is deliberately shorter than the screen diagonal so
            // the corners can fall back to deep space.
            val breath = 0.5f + 0.5f * sin(seconds * twoPi / 24f)
            val mainCenter = Offset(
                x = width * (0.50f + 0.014f * sin(seconds * twoPi / 29f)),
                y = height * (0.37f + 0.016f * cos(seconds * twoPi / 26f))
            )
            val mainRadius = span * (0.36f + 0.018f * breath)
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        palette.glow.copy(alpha = 0.31f + 0.035f * breath),
                        palette.glow.copy(alpha = 0.085f + 0.015f * breath),
                        Color.Transparent
                    ),
                    center = mainCenter,
                    radius = mainRadius
                ),
                radius = mainRadius,
                center = mainCenter
            )

            // A cool counter-light keeps the lower half from reading as a
            // single flat brown field when the sleeve is red or amber.
            val upperCool = Offset(
                x = width * (0.72f + 0.025f * sin(seconds * twoPi / 25f + 2.4f)),
                y = height * (0.17f + 0.018f * cos(seconds * twoPi / 28f + 0.6f))
            )
            val upperCoolRadius = span * 0.29f
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        palette.secondary.copy(alpha = 0.105f),
                        palette.secondary.copy(alpha = 0.030f),
                        Color.Transparent
                    ),
                    center = upperCool,
                    radius = upperCoolRadius
                ),
                radius = upperCoolRadius,
                center = upperCool
            )

            // Lower-left counter-light. It is wider and weaker than the main
            // glow; its only job is to stop the lower half from becoming a
            // flat dark field below the lyrics.
            val lowerCenter = Offset(
                x = width * (0.24f + 0.026f * cos(seconds * twoPi / 27f + 1.2f)),
                y = height * (0.68f + 0.022f * sin(seconds * twoPi / 23f + 0.4f))
            )
            val lowerRadius = span * 0.34f
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        palette.secondary.copy(alpha = 0.155f),
                        palette.secondary.copy(alpha = 0.042f),
                        Color.Transparent
                    ),
                    center = lowerCenter,
                    radius = lowerRadius
                ),
                radius = lowerRadius,
                center = lowerCenter
            )

            // Slow atmosphere. Three enormous, soft lobes drift on different
            // 21–31 s cycles. They are intentionally low-alpha: the fog should
            // be felt as a change in the air, not read as moving blobs.
            drawDreamFog(
                center = Offset(
                    x = width * (0.28f + 0.045f * sin(seconds * twoPi / 27f)),
                    y = height * (0.28f + 0.027f * cos(seconds * twoPi / 31f + 0.7f))
                ),
                radius = span * 0.35f,
                color = palette.fog,
                alpha = 0.050f
            )
            drawDreamFog(
                center = Offset(
                    x = width * (0.74f + 0.038f * cos(seconds * twoPi / 23f + 0.8f)),
                    y = height * (0.60f + 0.030f * sin(seconds * twoPi / 29f + 2.1f))
                ),
                radius = span * 0.32f,
                color = palette.fogBright,
                alpha = 0.040f
            )
            drawDreamFog(
                center = Offset(
                    x = width * (0.51f + 0.052f * sin(seconds * twoPi / 30f + 3.4f)),
                    y = height * (0.84f + 0.020f * cos(seconds * twoPi / 26f + 1.1f))
                ),
                radius = span * 0.38f,
                color = palette.secondary,
                alpha = 0.032f
            )

            // A whisper of cover-colour light in the upper-right corner adds
            // depth without another hard edge.
            val cornerCenter = Offset(width * 0.86f, height * 0.16f)
            val cornerRadius = span * 0.30f
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        palette.highlight.copy(alpha = 0.075f),
                        Color.Transparent
                    ),
                    center = cornerCenter,
                    radius = cornerRadius
                ),
                radius = cornerRadius,
                center = cornerCenter
            )

            // Bury the corners in deep space. This is a radial falloff, not a
            // rectangular mask, so the hue still flows to every screen edge.
            drawRect(
                brush = Brush.radialGradient(
                    colors = listOf(
                        Color.Transparent,
                        Color.Transparent,
                        palette.bottom.copy(alpha = 0.62f)
                    ),
                    center = Offset(width * 0.50f, height * 0.40f),
                    radius = span * 0.74f
                )
            )

            // Soft readability falloff behind the top bar and the bottom dock.
            // These are full-width gradients ending in transparent, not panels;
            // the background remains visible through the whole middle region.
            drawRect(
                brush = Brush.verticalGradient(
                    0.00f to palette.bottom.copy(alpha = 0.26f),
                    0.20f to Color.Transparent,
                    0.78f to Color.Transparent,
                    1.00f to palette.bottom.copy(alpha = 0.38f)
                )
            )
        }
    }
}

private data class DreamPalette(
    val top: Color,
    val middle: Color,
    val bottom: Color,
    val glow: Color,
    val secondary: Color,
    val fog: Color,
    val fogBright: Color,
    val highlight: Color
) {
    companion object {
        private val DeepSpace = Color(0xFF0B0B1A)

        fun from(accent: Color): DreamPalette {
            // The artwork accent is intentionally softened for labels and
            // icons elsewhere. For a large light field we keep the same hue
            // but lift its value and limit its saturation, otherwise a
            // black-and-white sleeve collapses into a grey or brick wash.
            val glow = accent.vividForLightField()
            val companion = glow.companionTone()
            return DreamPalette(
                // Deep space only barely tinted at the edges.
                top = lerp(DeepSpace, companion, 0.055f),
                middle = lerp(DeepSpace, glow, 0.045f),
                bottom = DeepSpace,
                glow = glow,
                secondary = companion,
                fog = lerp(glow, Color.White, 0.34f),
                fogBright = lerp(companion, Color.White, 0.30f),
                highlight = lerp(glow, Color.White, 0.68f)
            )
        }

        private fun Color.vividForLightField(): Color {
            val hsv = FloatArray(3)
            AndroidColor.colorToHSV(toArgb(), hsv)
            hsv[1] = hsv[1].coerceIn(0.32f, 0.56f)
            hsv[2] = hsv[2].coerceIn(0.84f, 0.94f)
            return Color(AndroidColor.HSVToColor(hsv))
        }

        /**
         * A low, cool relative of the sleeve colour. Rotating the hue keeps
         * the ambience tied to the artwork while giving the scene a second
         * light source; it is never used as a flat fill, only in soft fog.
         */
        private fun Color.companionTone(): Color {
            val hsv = FloatArray(3)
            AndroidColor.colorToHSV(toArgb(), hsv)
            hsv[0] = (hsv[0] + 235f) % 360f
            hsv[1] = 0.40f
            hsv[2] = 0.58f
            return Color(AndroidColor.HSVToColor(hsv))
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawDreamFog(
    center: Offset,
    radius: Float,
    color: Color,
    alpha: Float
) {
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                color.copy(alpha = alpha),
                color.copy(alpha = alpha * 0.38f),
                Color.Transparent
            ),
            center = center,
            radius = radius
        ),
        radius = radius,
        center = center
    )
}
