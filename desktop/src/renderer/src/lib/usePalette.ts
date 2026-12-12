import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { extractPalette, fallbackPalette, rgbToCss, type Rgb } from './palette'

export function usePalette(url: string | null | undefined): Rgb[] {
  const [palette, setPalette] = useState<Rgb[]>(fallbackPalette)
  useEffect(() => {
    let alive = true
    if (!url) {
      setPalette(fallbackPalette)
      return
    }
    void extractPalette(url).then((next) => {
      if (alive) setPalette(next)
    })
    return () => {
      alive = false
    }
  }, [url])
  return palette
}

export function paletteCss(palette: Rgb[]): CSSProperties {
  return {
    '--p0': rgbToCss(palette[0] ?? fallbackPalette[0]),
    '--p1': rgbToCss(palette[1] ?? fallbackPalette[1]),
    '--p2': rgbToCss(palette[2] ?? fallbackPalette[2])
  } as CSSProperties
}
