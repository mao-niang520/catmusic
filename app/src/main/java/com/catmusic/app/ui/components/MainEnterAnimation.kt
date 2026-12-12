package com.catmusic.app.ui.components

import android.app.ActivityManager
import android.content.ContentResolver
import android.content.Context
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.Transition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.updateTransition
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

/**
 * CatMusic 主界面首屏入场时间轴（首页 + 播放页共用）。
 *
 * ── 如何接入 ─────────────────────────────────────────────────────────────
 * 1. 在每个“表面”的稳定父级调用一次 [rememberMainEnterAnimation]。
 *    首页在 CatMusicApp 根部创建（切换 tab 时不会销毁）；播放页在
 *    NowPlayingScreen 内创建（每次打开都会重新组合）。
 * 2. 各组件调用入口的阶段方法拿 [MainEnterPhase]，再套上 [mainEnter]：
 *       val phase = entry.text(0, isTitle = true)
 *       Text("标题", modifier = Modifier.mainEnter(phase).mainEnterBlur(phase))
 *    不要在组件内部各写独立的 animateFloatAsState —— 所有阶段动画都挂在
 *    同一个 updateTransition 上，顺序和曲线才不会散。
 * 3. 只播一次：CatMusicApp 用两个 rememberSaveable 布尔值记录首页/播放页
 *    是否已经播放，并把 !played 作为 play 参数、onStarted 里立刻把标记置 true。
 *    这样切 tab、返回、旋转屏幕、后台恢复都不会重播；进程重建且没有恢复
 *    保存状态时才会重新播放。play 必须在表面首次组合时为 true；播放页每次
 *    打开都是新的 NowPlayingScreen，因此这个条件成立。
 * 4. 关闭某阶段：最直接的是不调用该阶段 / 不给组件套 mainEnter；如果只想
 *    调时间，改 [MainEnterTimeline] 中对应的 delay/duration 常量（例如把
 *    某段 duration 改成 0，或把 delay 调到前一段）。示例：
 *      - 关闭封面模糊：把 cover() 的 blurDp 改成 0；
 *      - 关闭列表 stagger：不要给 content(index) 套 mainEnter，或把
 *        MaxStaggeredContentItems 设为 0；
 *      - 关闭某一整段：在该段组件处不读取 phase 即可，其余时间轴不变。
 *    全局降级见下方说明。
 *
 * ── 性能与降级 ───────────────────────────────────────────────────────────
 * - alpha / scale / translationY 全部在 graphicsLayer 里读取动画状态，
 *   不触发每帧重组，也不触发布局重排。
 * - 模糊只给封面和标题（[mainEnterBlur]），其余组件只用透明度和位移。
 * - 系统“移除动画”时（animator_duration_scale == 0），整段降级为统一的
 *   150ms 淡入，无位移、无缩放、无模糊、无 stagger。
 * - 低端设备（isLowRamDevice，或 Android 12 以下没有可靠 blur）通过
 *   [rememberMainEnterLowPerformance] 自动关闭模糊与 stagger，并缩短动画；
 *   调试时可把 [MainEnterTuning.ForceLowPerformance] 设为 true。
 *
 * ── 最终时间轴（毫秒） ──────────────────────────────────────────────────
 * 0–250   背景 / 玻璃底板       alpha 0→1, scale .98→1          Enter
 * 80–480  专辑封面              alpha 0→1, scale .94→1, blur 10→0 Enter
 * 220–480 标题                  0→1, y 12→0, blur 8→0           Text
 * 280–540 艺术家                0→1, y 12→0                     Text
 * 340–600 专辑 / 格式           0→1, y 12→0                     Text
 * 320–560 播放按钮              0→1, y 10→0                     Enter
 * 360–600 上一首                0→1, y 10→0                     Enter
 * 400–640 下一首                0→1, y 10→0                     Enter
 * 440–680 随机                  0→1, y 10→0                     Enter
 * 480–720 循环                  0→1, y 10→0                     Enter
 * 520–720 进度条                0→1, y 10→0                     Enter
 * 400–650 顶栏 / 迷你播放器     0→1, scale .97→1                Enter
 * 450–700 搜索 / 底部导航       0→1, scale .97→1                Enter
 * 500–750 今日聆听卡            0→1, scale .97→1                Enter
 * 550–800 段落标题 / 其他卡片   0→1, scale .97→1                Enter
 * 500–848 首屏列表前 5 项       每项 +32ms，0→1, y 10→0          Enter
 *
 * 整体在 848ms 内结束；单个组件不超过 400ms。禁止 spring / bounce / Linear。
 */
object MainEnterTimeline {
    const val BackgroundDelay = 0
    const val BackgroundDuration = 250

    const val CoverDelay = 80
    const val CoverDuration = 400

    const val TextDelay = 220
    const val TextDuration = 260
    const val TextStagger = 60

    const val ControlDelay = 320
    const val ControlDuration = 240
    const val ControlStagger = 40

    const val ProgressDelay = 520
    const val ProgressDuration = 200

    const val ChromeDelay = 400
    const val ChromeDuration = 250
    const val ChromeStagger = 50

    const val ContentDelay = 500
    const val ContentDuration = 220
    const val ContentStagger = 32
    /** 只有首屏前 5 项参与 stagger，屏幕外和滚动后出现的内容不参与。 */
    const val MaxStaggeredContentItems = 5

    const val ReducedMotionDuration = 150
    const val LowPerformanceDuration = 220
}

object MainEnterEasing {
    /** Material 3 Emphasized Decelerate：快起慢收，主视觉与控件使用。 */
    val Enter = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1.0f)

    /** 文本稍软：easeOutQuint。 */
    val Text = CubicBezierEasing(0.2f, 0f, 0f, 1.0f)

    /** 加速离场；本次首屏进入不使用，保留给后续退出动画。 */
    val Exit = CubicBezierEasing(0.3f, 0f, 0.8f, 0.15f)
}

/** 调试开关：没有设置页，只在开发/验证降级分支时改这里。 */
object MainEnterTuning {
    const val ForceLowPerformance = false
    const val ForceReduceMotion = false
}

@Stable
class MainEnterPhase internal constructor(
    /**
     * 0→1 的入场进度。只在 graphicsLayer / drawBehind / 原生背景的
     * snapshotFlow 中读取；不要在普通组合代码里逐帧读取。
     */
    val progress: State<Float>,
    val offsetYDp: Float,
    val scaleFrom: Float,
    val blurDp: Float,
    val reduceMotion: Boolean,
    val lowPerformance: Boolean
)

@Stable
class MainEnterAnimation internal constructor(
    private val transition: Transition<Boolean>,
    val reduceMotion: Boolean,
    val lowPerformance: Boolean
) {
    /** 阶段 0 · 0–250ms · Enter：背景 / 玻璃底板，alpha 0→1 + scale .98→1。 */
    @Composable
    fun background(): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.BackgroundDelay,
        staggerIndex = 0,
        staggerMillis = 0,
        duration = MainEnterTimeline.BackgroundDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 0f,
        scaleFrom = 0.98f,
        blurDp = 0f,
        label = "mainEnter.background"
    )

    /** 阶段 1 · 80–480ms · Enter：封面，alpha 0→1 + scale .94→1 + blur 10→0。 */
    @Composable
    fun cover(): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.CoverDelay,
        staggerIndex = 0,
        staggerMillis = 0,
        duration = MainEnterTimeline.CoverDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 0f,
        scaleFrom = 0.94f,
        blurDp = 10f,
        label = "mainEnter.cover"
    )

    /**
     * 阶段 2 · 220–600ms · Text：标题(0, 220ms)、艺术家(1, 280ms)、
     * 专辑/格式(2, 340ms)；每行 stagger 60ms，标题额外 blur 8→0。
     */
    @Composable
    fun text(index: Int, isTitle: Boolean = false): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.TextDelay,
        staggerIndex = index,
        staggerMillis = MainEnterTimeline.TextStagger,
        duration = MainEnterTimeline.TextDuration,
        easing = MainEnterEasing.Text,
        offsetYDp = 12f,
        scaleFrom = 1f,
        blurDp = if (isTitle) 8f else 0f,
        label = "mainEnter.text.$index"
    )

    /**
     * 阶段 3 · 320–720ms · Enter：播放按钮(0, 320ms)、上一首(1, 360ms)、
     * 下一首(2, 400ms)、随机(3, 440ms)、循环(4, 480ms)，stagger 40ms。
     */
    @Composable
    fun control(index: Int): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.ControlDelay,
        staggerIndex = index,
        staggerMillis = MainEnterTimeline.ControlStagger,
        duration = MainEnterTimeline.ControlDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 10f,
        scaleFrom = 1f,
        blurDp = 0f,
        label = "mainEnter.control.$index"
    )

    /** 阶段 3 收尾 · 520–720ms · Enter：进度条最后落位。 */
    @Composable
    fun seekControl(): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.ProgressDelay,
        staggerIndex = 0,
        staggerMillis = 0,
        duration = MainEnterTimeline.ProgressDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 10f,
        scaleFrom = 1f,
        blurDp = 0f,
        label = "mainEnter.progress"
    )

    /** 阶段 4 · 400–800ms · Enter：周边 chrome 与卡片，50ms stagger。 */
    @Composable
    fun chrome(index: Int): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.ChromeDelay,
        staggerIndex = index,
        staggerMillis = MainEnterTimeline.ChromeStagger,
        duration = MainEnterTimeline.ChromeDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 8f,
        scaleFrom = 0.97f,
        blurDp = 0f,
        label = "mainEnter.chrome.$index"
    )

    /** 阶段 5 · 500–848ms · Enter：首屏列表/网格前 5 项，每项 32ms stagger。 */
    @Composable
    fun content(index: Int): MainEnterPhase = phase(
        baseDelay = MainEnterTimeline.ContentDelay,
        staggerIndex = index,
        staggerMillis = MainEnterTimeline.ContentStagger,
        duration = MainEnterTimeline.ContentDuration,
        easing = MainEnterEasing.Enter,
        offsetYDp = 10f,
        scaleFrom = 1f,
        blurDp = 0f,
        label = "mainEnter.content.$index"
    )

    @Composable
    private fun phase(
        baseDelay: Int,
        staggerIndex: Int,
        staggerMillis: Int,
        duration: Int,
        easing: Easing,
        offsetYDp: Float,
        scaleFrom: Float,
        blurDp: Float,
        label: String
    ): MainEnterPhase {
        val reduced = reduceMotion
        val low = lowPerformance
        val effectiveDelay = when {
            reduced -> 0
            low -> baseDelay
            else -> baseDelay + staggerIndex * staggerMillis
        }
        val effectiveDuration = when {
            reduced -> MainEnterTimeline.ReducedMotionDuration
            low -> minOf(duration, MainEnterTimeline.LowPerformanceDuration)
            else -> duration
        }
        val effectiveEasing = if (reduced) MainEnterEasing.Text else easing
        val animated = transition.animateFloat(
            transitionSpec = {
                tween(
                    durationMillis = effectiveDuration,
                    delayMillis = effectiveDelay,
                    easing = effectiveEasing
                )
            },
            label = label
        ) { started -> if (started) 1f else 0f }

        return remember(animated, reduced, low) {
            MainEnterPhase(
                progress = animated,
                offsetYDp = when {
                    reduced -> 0f
                    low -> offsetYDp * 0.5f
                    else -> offsetYDp
                },
                scaleFrom = when {
                    reduced || low -> 1f
                    else -> scaleFrom
                },
                blurDp = when {
                    reduced || low -> 0f
                    else -> blurDp
                },
                reduceMotion = reduced,
                lowPerformance = low
            )
        }
    }
}

/**
 * 创建一条只向前播放的入场时间轴。
 *
 * [play] 必须在目标表面第一次组合时为 true；engine 会把内部 transition 从
 * false 推到 true，并在设置的延迟内跑完。调用 [onStarted] 后父级应立即把
 * rememberSaveable 的“已播放”标记置 true，这样后续重组传入 play=false 也
 * 不会反向播放，只会保持最终状态。若创建时 play=false，则直接处于最终状态。
 */
@Composable
fun rememberMainEnterAnimation(
    play: Boolean,
    onStarted: () -> Unit = {},
    reduceMotion: Boolean = rememberSystemReducedMotion(),
    lowPerformance: Boolean = rememberMainEnterLowPerformance(),
    label: String = "mainEnter"
): MainEnterAnimation {
    var started by remember { mutableStateOf(!play) }
    val latestOnStarted by rememberUpdatedState(onStarted)

    LaunchedEffect(play, label) {
        if (play && !started) {
            started = true
            latestOnStarted()
        }
    }

    val transition = updateTransition(targetState = started, label = label)
    return remember(transition, reduceMotion, lowPerformance) {
        MainEnterAnimation(
            transition = transition,
            reduceMotion = reduceMotion,
            lowPerformance = lowPerformance
        )
    }
}

/**
 * 入场属性组合：alpha + 微小 translationY + 轻 scale。
 * 读取动画状态发生在 graphicsLayer 内，因此不会因每帧进度触发重组或布局。
 */
fun Modifier.mainEnter(phase: MainEnterPhase): Modifier = this.graphicsLayer {
    val progress = phase.progress.value.coerceIn(0f, 1f)
    alpha = progress
    translationY = if (phase.reduceMotion) {
        0f
    } else {
        (1f - progress) * phase.offsetYDp.dp.toPx()
    }
    val scale = phase.scaleFrom + (1f - phase.scaleFrom) * progress
    scaleX = scale
    scaleY = scale
}

/**
 * 只给封面和标题使用的模糊揭示。低性能 / reduce-motion 时直接返回原
 * modifier，不创建 RenderEffect。
 *
 * 这个扩展需要在组合阶段读取进度（Modifier.blur 的半径不是图形层属性），
 * 因此只用在两个元素上；其余元素禁止使用。
 */
@Composable
fun Modifier.mainEnterBlur(phase: MainEnterPhase): Modifier {
    if (phase.blurDp <= 0f || phase.lowPerformance || phase.reduceMotion) {
        return this
    }
    val progress = phase.progress.value.coerceIn(0f, 1f)
    val radius = phase.blurDp * (1f - progress)
    return if (radius > 0.12f) blur(radius.dp) else this
}

/** 系统“移除动画”检测；和悬浮歌词共用同一系统设置。 */
@Composable
fun rememberSystemReducedMotion(): Boolean {
    if (MainEnterTuning.ForceReduceMotion) return true
    val resolver = LocalContext.current.contentResolver
    var reduced by remember { mutableStateOf(readAnimatorScale(resolver) <= 0.01f) }

    DisposableEffect(resolver) {
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                reduced = readAnimatorScale(resolver) <= 0.01f
            }
        }
        resolver.registerContentObserver(
            Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
            false,
            observer
        )
        onDispose { resolver.unregisterContentObserver(observer) }
    }
    return reduced
}

/**
 * 低端 / 无 blur 设备判断。Android 12 以下 Modifier.blur 没有可靠的
 * RenderEffect，因此也按降级处理；低内存设备关闭 stagger 和模糊。
 */
@Composable
fun rememberMainEnterLowPerformance(): Boolean {
    if (MainEnterTuning.ForceLowPerformance) return true
    val context = LocalContext.current
    return remember(context) {
        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE)
            as? ActivityManager
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            activityManager?.isLowRamDevice == true
    }
}

private fun readAnimatorScale(resolver: ContentResolver): Float =
    runCatching {
        Settings.Global.getFloat(
            resolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            1f
        )
    }.getOrDefault(1f)
