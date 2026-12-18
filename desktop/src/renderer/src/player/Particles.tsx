import { useEffect, useRef } from 'react'
import type { Rgb } from '../lib/palette'
import { audioEnergy } from '../state/player'

interface Particle {
  x: number
  y: number
  z: number
  r: number
  speed: number
  sway: number
  phase: number
  color: number
  alpha: number
}

function makeSprite(color: Rgb): HTMLCanvasElement {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, `rgba(255,255,255,0.95)`)
  gradient.addColorStop(0.18, `rgba(${color.r},${color.g},${color.b},0.9)`)
  gradient.addColorStop(0.5, `rgba(${color.r},${color.g},${color.b},0.28)`)
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  return canvas
}

export function Particles({
  colors,
  enabled,
  still
}: {
  colors: Rgb[]
  enabled: boolean
  still: boolean
}): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !enabled) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let width = 0
    let height = 0
    let particles: Particle[] = []
    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 }
    let raf = 0

    const sprites = [colors[0], colors[1], colors[2]].map(makeSprite)

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(2, rect.width)
      height = Math.max(2, rect.height)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.round(Math.min(120, Math.max(46, (width * height) / 24000)))
      particles = Array.from({ length: count }, () => ({
        x: Math.random(),
        y: Math.random(),
        z: 0.35 + Math.random() * 0.65,
        r: 1.2 + Math.random() * 4.6,
        speed: 0.005 + Math.random() * 0.02,
        sway: 4 + Math.random() * 26,
        phase: Math.random() * Math.PI * 2,
        color: Math.floor(Math.random() * 3),
        alpha: 0.15 + Math.random() * 0.6
      }))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    const onMove = (e: PointerEvent): void => {
      pointer.tx = e.clientX / window.innerWidth
      pointer.ty = e.clientY / window.innerHeight
    }
    window.addEventListener('pointermove', onMove)

    const draw = (time: number, energy: { level: number; bass: number }): void => {
      pointer.x += (pointer.tx - pointer.x) * 0.03
      pointer.y += (pointer.ty - pointer.y) * 0.03
      ctx.clearRect(0, 0, width, height)
      ctx.globalCompositeOperation = 'lighter'
      for (const p of particles) {
        const drift = time * p.speed * (0.35 + energy.level * 1.6) * (still ? 0.15 : 1)
        const y = ((p.y - drift) % 1 + 1) % 1
        const sway = Math.sin(time * 0.00035 + p.phase) * p.sway * p.z
        const px = p.x * width + sway + (pointer.x - 0.5) * -28 * p.z
        const py = y * height + Math.cos(time * 0.00028 + p.phase) * p.sway * 0.4 + (pointer.y - 0.5) * -16 * p.z
        const size = p.r * 8 * p.z
        const alpha = p.alpha * (0.5 + energy.level * 0.9)
        ctx.globalAlpha = Math.min(0.85, alpha)
        ctx.drawImage(sprites[p.color], px - size / 2, py - size / 2, size, size)
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
    }

    if (still) {
      draw(0, { level: 0.2, bass: 0.2 })
      return () => {
        observer.disconnect()
        window.removeEventListener('pointermove', onMove)
        canvas.width = 1
        canvas.height = 1
      }
    }

    const loop = (time: number): void => {
      raf = requestAnimationFrame(loop)
      draw(time, audioEnergy())
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      canvas.width = 1
      canvas.height = 1
    }
  }, [colors, enabled, still])

  return <canvas ref={ref} className="particles-canvas" aria-hidden="true" />
}
