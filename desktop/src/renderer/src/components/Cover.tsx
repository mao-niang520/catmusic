import type { CSSProperties } from 'react'
import { coverUrl } from '../lib/media'
import { Icon } from './Icon'

export function Cover({
  cover,
  size,
  radius = 12,
  className = '',
  seed = '',
  style,
  eager = false
}: {
  cover: string | null | undefined
  size?: number | string
  radius?: number | string
  className?: string
  seed?: string
  style?: CSSProperties
  eager?: boolean
}): JSX.Element {
  const url = coverUrl(cover)
  const hue = hashHue(seed || cover || 'catmusic')
  return (
    <div
      className={`cover ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        ...style
      }}
    >
      {url ? (
        <img src={url} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} />
      ) : (
        <div
          className="cover-fallback"
          style={{
            background: `linear-gradient(145deg, hsl(${hue} 45% 26%), hsl(${(hue + 48) % 360} 55% 13%) 62%, #0c0d10)`
          }}
        >
          <Icon name="music" size={typeof size === 'number' ? Math.max(16, size * 0.32) : 22} />
        </div>
      )}
    </div>
  )
}

function hashHue(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i++) hash = (hash * 31 + input.charCodeAt(i)) % 360
  return hash
}
