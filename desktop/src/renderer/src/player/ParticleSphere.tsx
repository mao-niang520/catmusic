import { useEffect, useRef } from 'react'
import { audioEnergy } from '../state/player'

interface Point {
  x: number
  y: number
  z: number
  orbit: number
}

/** Dense latitude bands + meridians make the same dotted-shell look as Mineradio's globe. */
function buildSphere(): Point[] {
  const points: Point[] = []
  const latitudeBands = 30
  for (let i = 1; i < latitudeBands; i += 1) {
    const phi = -Math.PI / 2 + (Math.PI * i) / latitudeBands
    const y = Math.sin(phi)
    const radius = Math.cos(phi)
    const count = Math.max(10, Math.round(radius * 112))
    for (let j = 0; j < count; j += 1) {
      const theta = (j / count) * Math.PI * 2
      points.push({ x: Math.cos(theta) * radius, y, z: Math.sin(theta) * radius, orbit: 0 })
    }
  }

  const meridians = 18
  const meridianSteps = 26
  for (let m = 0; m < meridians; m += 1) {
    const theta = (m / meridians) * Math.PI * 2
    for (let s = 1; s < meridianSteps; s += 1) {
      const phi = -Math.PI / 2 + (Math.PI * s) / meridianSteps
      const radius = Math.cos(phi)
      points.push({
        x: Math.cos(theta) * radius,
        y: Math.sin(phi),
        z: Math.sin(theta) * radius,
        orbit: 0
      })
    }
  }

  // Two shallow orbital rings at the foot of the sphere, like the reference image.
  for (let ring = 0; ring < 2; ring += 1) {
    const radius = 1.16 + ring * 0.16
    const tilt = 1.12 + ring * 0.08
    const count = 170
    for (let i = 0; i < count; i += 1) {
      const theta = (i / count) * Math.PI * 2
      const x = Math.cos(theta) * radius
      const z0 = Math.sin(theta) * radius
      const y = -z0 * Math.sin(tilt) - 0.2
      const z = z0 * Math.cos(tilt)
      points.push({ x, y, z, orbit: ring + 1 })
    }
  }

  // A sparse Fibonacci shell fills the gaps between the latitude bands.
  const golden = Math.PI * (3 - Math.sqrt(5))
  const scatter = 1700
  for (let i = 0; i < scatter; i += 1) {
    const y = 1 - (i / (scatter - 1)) * 2
    const radius = Math.sqrt(Math.max(0, 1 - y * y))
    const theta = golden * i
    points.push({ x: Math.cos(theta) * radius, y, z: Math.sin(theta) * radius, orbit: 0 })
  }

  return points
}

export function ParticleSphere({ still }: { still: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    const points = buildSphere()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
    let width = 0
    let height = 0
    let radius = 0
    let raf = 0

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(2, rect.width)
      height = Math.max(2, rect.height)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      radius = Math.min(width, height) * 0.4
    }

    const draw = (time: number): void => {
      const energy = audioEnergy()
      pointer.x += (pointer.tx - pointer.x) * 0.035
      pointer.y += (pointer.ty - pointer.y) * 0.035
      const angle = time * 0.00013 + pointer.x * 0.55
      const tilt = -0.3 + pointer.y * 0.28 + Math.sin(time * 0.00017) * 0.035
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)
      const cosT = Math.cos(tilt)
      const sinT = Math.sin(tilt)
      const cx = width / 2
      const cy = height / 2
      const pulse = 1 + Math.min(0.06, energy.bass * 0.055)
      const r = radius * pulse

      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = '#ffffff'

      for (let i = 0; i < points.length; i += 1) {
        const p = points[i]
        const x1 = p.x * cosA - p.z * sinA
        const z1 = p.x * sinA + p.z * cosA
        const y2 = p.y * cosT - z1 * sinT
        const z2 = p.y * sinT + z1 * cosT
        const perspective = 1 / (1 + z2 * 0.34)
        const sx = cx + x1 * r * perspective
        const sy = cy + y2 * r * perspective
        const depth = Math.max(0, Math.min(1, (z2 + 1) / 2))
        const alpha = p.orbit
          ? 0.16 + depth * 0.34
          : 0.26 + depth * 0.72
        const size = (p.orbit ? 1.35 : 1.85) * perspective * (1 + energy.bass * 0.35)

        if (!p.orbit && depth > 0.58) {
          ctx.globalAlpha = 0.09 + energy.level * 0.05
          ctx.fillRect(sx - 1.6, sy - 1.6, size + 3.2, size + 3.2)
        }
        ctx.globalAlpha = Math.min(0.98, alpha * (0.84 + energy.level * 0.24))
        ctx.fillRect(sx, sy, size, size)
      }
      ctx.globalAlpha = 1
    }

    resize()
    const observer = new ResizeObserver(() => {
      resize()
      if (still) draw(0)
    })
    observer.observe(canvas)

    const onMove = (event: PointerEvent): void => {
      pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2
      pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2
    }

    if (still) {
      draw(0)
      return () => {
        observer.disconnect()
        canvas.width = 1
        canvas.height = 1
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    const loop = (time: number): void => {
      raf = requestAnimationFrame(loop)
      draw(time)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      canvas.width = 1
      canvas.height = 1
    }
  }, [still])

  return <canvas ref={ref} className="particle-sphere-canvas" aria-hidden="true" />
}
