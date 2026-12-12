import { useEffect, useRef } from 'react'
import type { Rgb } from '../lib/palette'

export function Waveform({
  peaks,
  progress,
  colors,
  onSeek
}: {
  peaks: Float32Array | null
  progress: number
  colors: Rgb[]
  onSeek?: (ratio: number) => void
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const progressRef = useRef(progress)
  const peaksRef = useRef(peaks)
  const colorsRef = useRef(colors)
  progressRef.current = progress
  peaksRef.current = peaks
  colorsRef.current = colors

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let width = 0
    let height = 0
    let dpr = 1
    let hover: number | null = null

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = Math.max(2, rect.width)
      height = Math.max(2, rect.height)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    const draw = (): void => {
      const data = peaksRef.current
      const ratio = Math.max(0, Math.min(1, progressRef.current))
      const c = colorsRef.current
      ctx.clearRect(0, 0, width, height)
      const count = 120
      const step = width / count
      const barWidth = Math.max(1.2, step * 0.42)
      const mid = height / 2

      for (let i = 0; i < count; i++) {
        const p = i / count
        const source = data
          ? data[Math.min(data.length - 1, Math.floor(p * data.length))]
          : 0.12 + 0.08 * Math.sin(i * 0.5)
        const amp = Math.max(0.04, Math.min(1, source)) * (height * 0.46)
        const x = i * step + (step - barWidth) / 2
        const played = p <= ratio
        if (played) {
          const gradient = ctx.createLinearGradient(0, mid - amp, 0, mid + amp)
          gradient.addColorStop(0, `rgba(${c[0].r},${c[0].g},${c[0].b},1)`)
          gradient.addColorStop(1, `rgba(${c[1].r},${c[1].g},${c[1].b},0.75)`)
          ctx.fillStyle = gradient
          ctx.shadowColor = `rgba(${c[0].r},${c[0].g},${c[0].b},0.55)`
          ctx.shadowBlur = 10
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.17)'
          ctx.shadowBlur = 0
        }
        roundedBar(ctx, x, mid - amp, barWidth, amp * 2, barWidth / 2)
      }
      ctx.shadowBlur = 0

      if (hover !== null) {
        ctx.fillStyle = 'rgba(255,255,255,0.18)'
        ctx.fillRect(hover * width, 0, 1, height)
      }
    }

    let raf = 0
    const schedule = (): void => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(draw)
    }
    schedule()

    const interval = window.setInterval(draw, 60)

    const onMove = (e: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect()
      hover = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      canvas.style.cursor = onSeek ? 'pointer' : 'default'
      draw()
    }
    const onLeave = (): void => {
      hover = null
      draw()
    }
    const seekAt = (e: PointerEvent): void => {
      if (!onSeek) return
      const rect = canvas.getBoundingClientRect()
      onSeek(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)))
    }
    const onDown = (e: PointerEvent): void => {
      seekAt(e)
      if (!onSeek) return
      const move = (ev: PointerEvent): void => seekAt(ev)
      const up = (): void => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    }

    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('pointerdown', onDown)

    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(interval)
      observer.disconnect()
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointerdown', onDown)
    }
  }, [onSeek])

  return <canvas ref={canvasRef} className="waveform-canvas" aria-hidden="true" />
}

function roundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
  ctx.fill()
}
