export interface Rgb {
  r: number
  g: number
  b: number
}

const FALLBACK: Rgb[] = [
  { r: 66, g: 82, b: 126 },
  { r: 40, g: 50, b: 78 },
  { r: 22, g: 26, b: 38 },
  { r: 116, g: 138, b: 196 },
  { r: 8, g: 10, b: 16 }
]

const cache = new Map<string, Rgb[]>()

function medianCut(pixels: Rgb[], depth: number, out: Rgb[]): void {
  if (pixels.length === 0) return
  if (depth === 0 || pixels.length < 8) {
    let r = 0
    let g = 0
    let b = 0
    for (const p of pixels) {
      r += p.r
      g += p.g
      b += p.b
    }
    out.push({ r: r / pixels.length, g: g / pixels.length, b: b / pixels.length })
    return
  }
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0
  for (const p of pixels) {
    if (p.r < minR) minR = p.r
    if (p.r > maxR) maxR = p.r
    if (p.g < minG) minG = p.g
    if (p.g > maxG) maxG = p.g
    if (p.b < minB) minB = p.b
    if (p.b > maxB) maxB = p.b
  }
  const rRange = maxR - minR
  const gRange = maxG - minG
  const bRange = maxB - minB
  const channel = rRange >= gRange && rRange >= bRange ? 'r' : gRange >= bRange ? 'g' : 'b'
  pixels.sort((a, b) => a[channel] - b[channel])
  const mid = Math.floor(pixels.length / 2)
  medianCut(pixels.slice(0, mid), depth - 1, out)
  medianCut(pixels.slice(mid), depth - 1, out)
}

export function rgbToCss(c: Rgb, alpha = 1): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${alpha})`
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t }
}

export function luma(c: Rgb): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}

export function adjust(c: Rgb, targetLuma: number): Rgb {
  const l = luma(c) || 1
  const k = targetLuma / l
  return {
    r: Math.min(255, c.r * k),
    g: Math.min(255, c.g * k),
    b: Math.min(255, c.b * k)
  }
}

/** Extract a small, stable palette from cover art. Returns 5 colours. */
export async function extractPalette(url: string): Promise<Rgb[]> {
  const cached = cache.get(url)
  if (cached) return cached
  const fallback = [...FALLBACK]
  try {
    const img = await loadImage(url)
    const size = 56
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return fallback
    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    const pixels: Rgb[] = []
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const a = data[i + 3]
      if (a < 200) continue
      if (Math.max(r, g, b) < 24) continue
      pixels.push({ r, g, b })
    }
    if (pixels.length === 0) return fallback
    const raw: Rgb[] = []
    medianCut(pixels, 4, raw)
    const result = raw
      .filter((c) => luma(c) > 26)
      .sort((a, b) => saturation(b) - saturation(a))
      .slice(0, 5)
      .map((c) => adjust(c, Math.max(90, Math.min(190, luma(c) * 1.35))))
    while (result.length < 5) result.push(fallback[result.length % fallback.length])
    cache.set(url, result)
    return result
  } catch {
    return fallback
  }
}

function saturation(c: Rgb): number {
  const max = Math.max(c.r, c.g, c.b)
  const min = Math.min(c.r, c.g, c.b)
  return max === 0 ? 0 : (max - min) / max
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = url
  })
}

export const fallbackPalette = FALLBACK
