import type { CSSProperties } from 'react'

export type IconName =
  | 'home'
  | 'music'
  | 'disc'
  | 'mic'
  | 'clock'
  | 'heart'
  | 'plus'
  | 'sliders'
  | 'search'
  | 'play'
  | 'pause'
  | 'prev'
  | 'next'
  | 'shuffle'
  | 'repeat'
  | 'repeat1'
  | 'volume'
  | 'volumeX'
  | 'queue'
  | 'expand'
  | 'collapse'
  | 'minimize'
  | 'maximize'
  | 'close'
  | 'more'
  | 'folder'
  | 'image'
  | 'trash'
  | 'edit'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'check'
  | 'sparkles'
  | 'refresh'
  | 'arrowLeft'
  | 'grid'
  | 'lyrics'
  | 'playCircle'
  | 'sort'
  | 'drag'
  | 'chart'
  | 'timer'
  | 'monitor'
  | 'lock'
  | 'unlock'
  | 'globe'
  | 'download'
  | 'user'

const PATHS: Record<IconName, JSX.Element> = {
  home: <path d="M3 10.6 12 3l9 7.6V20a1 1 0 0 1-1 1h-5.2v-6.4H9.2V21H4a1 1 0 0 1-1-1z" />,
  music: (
    <>
      <path d="M9 18V5.2L20 3v12.6" />
      <circle cx="6.4" cy="18" r="2.6" />
      <circle cx="17.4" cy="15.6" r="2.6" />
    </>
  ),
  disc: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.4" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="10" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.4V12l3.2 2" />
    </>
  ),
  heart: <path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.2l7.7-7.6 1.1-1.1a5.5 5.5 0 0 0 0-7.8z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </>
  ),
  play: <path d="M8 4.8v14.4L19.2 12z" />,
  pause: <path d="M6.5 4.5h3.6v15H6.5zM13.9 4.5h3.6v15h-3.6z" />,
  prev: (
    <>
      <path d="M19 5.2v13.6L9.4 12z" />
      <path d="M5 5v14" />
    </>
  ),
  next: (
    <>
      <path d="M5 5.2v13.6L14.6 12z" />
      <path d="M19 5v14" />
    </>
  ),
  shuffle: (
    <>
      <path d="M16 3.5 20 7l-4 3.5" />
      <path d="M16 13.5 20 17l-4 3.5" />
      <path d="M4 7h3.2c4.6 0 5.2 10 9.8 10H20" />
      <path d="M4 17h3.2c1.7 0 2.8-1.4 3.8-3.2" />
    </>
  ),
  repeat: (
    <>
      <path d="M17 2.8 20.5 6 17 9.2" />
      <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
      <path d="M7 21.2 3.5 18 7 14.8" />
      <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
    </>
  ),
  repeat1: (
    <>
      <path d="M17 2.8 20.5 6 17 9.2" />
      <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
      <path d="M7 21.2 3.5 18 7 14.8" />
      <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
      <path d="M11.2 10.4 12.8 9.4v5.2" />
    </>
  ),
  volume: (
    <>
      <path d="M11 5 6.4 9H2.8v6h3.6L11 19z" />
      <path d="M14.5 8.6a4.8 4.8 0 0 1 0 6.8M17.6 5.6a9 9 0 0 1 0 12.8" />
    </>
  ),
  volumeX: (
    <>
      <path d="M11 5 6.4 9H2.8v6h3.6L11 19z" />
      <path d="m15 9.5 5 5M20 9.5l-5 5" />
    </>
  ),
  queue: (
    <>
      <path d="M4 6h11M4 12h11M4 18h7" />
      <path d="M17 15.5v5M14.5 18h5" />
    </>
  ),
  expand: <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5" />,
  collapse: <path d="M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3" />,
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1.5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  folder: <path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h4l2 2.4h7.6A2.2 2.2 0 0 1 21 9.6v8.2a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 17.8z" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 17 5-5 4 4 3-3 4 4" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4.2L20 8.2a2.2 2.2 0 0 0-3.1-3.1L5 16.8z" />
      <path d="m14.5 6.5 3 3" />
    </>
  ),
  chevronLeft: <path d="m14.5 5-7 7 7 7" />,
  chevronRight: <path d="m9.5 5 7 7-7 7" />,
  chevronDown: <path d="m5 9.5 7 7 7-7" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  sparkles: (
    <>
      <path d="M12 3.5 13.7 9l5.5 1.7-5.5 1.7L12 18l-1.7-5.6L4.8 10.7 10.3 9z" />
      <path d="M19 16.5v4M17 18.5h4" />
    </>
  ),
  refresh: (
    <>
      <path d="M20.5 11a8.5 8.5 0 1 0-2.2 6.1" />
      <path d="M20.5 4.5V11H14" />
    </>
  ),
  arrowLeft: <path d="M20 12H4m6-6-6 6 6 6" />,
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" />
    </>
  ),
  lyrics: (
    <>
      <path d="M5 6h9M5 11h14M5 16h11M5 21h6" />
      <path d="M18.5 15.5v-9l3 1" />
    </>
  ),
  playCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5 16 12l-6 3.5z" />
    </>
  ),
  sort: <path d="M8 5v14m0 0-3.5-3.5M8 19l3.5-3.5M16 19V5m0 0-3.5 3.5M16 5l3.5 3.5" />,
  drag: (
    <>
      <circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V4M4 20h16" />
      <rect x="7.5" y="12" width="3" height="5" rx="1" />
      <rect x="12.5" y="8" width="3" height="9" rx="1" />
      <rect x="17.5" y="5" width="3" height="12" rx="1" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13" r="7.5" />
      <path d="M12 9.5V13l2.4 1.8M9.5 2.8h5M12 2.8v2.4" />
    </>
  ),
  monitor: (
    <>
      <rect x="3" y="4.5" width="18" height="12.5" rx="2" />
      <path d="M9 21h6M12 17v4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M3.6 12h16.8M12 3.4c2.4 2.3 3.7 5.3 3.7 8.6S14.4 18.3 12 20.6C9.6 18.3 8.3 15.3 8.3 12S9.6 5.7 12 3.4z" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.5v11m0 0 4.2-4.2M12 14.5l-4.2-4.2" />
      <path d="M4.5 16.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20.2c0-3.6 3.2-6.2 7.2-6.2s7.2 2.6 7.2 6.2" />
    </>
  )
}

export function Icon({
  name,
  size = 18,
  className = '',
  style,
  fill = false
}: {
  name: IconName
  size?: number
  className?: string
  style?: CSSProperties
  fill?: boolean
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`icon ${fill ? 'fill' : ''} ${className}`}
      style={style}
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}

export function LogoMark({ size = 38 }: { size?: number }): JSX.Element {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path d="M15 14 9.5 6.5 20 9.5z" fill="currentColor" />
      <path d="M33 14 38.5 6.5 28 9.5z" fill="currentColor" />
      <path
        d="M24 10c-8.6 0-15 6.1-15 14.3C9 33 15.4 39 24 39s15-6 15-14.7C39 16.1 32.6 10 24 10z"
        fill="currentColor"
        opacity="0.95"
      />
      <path d="M21 18.5v11l9-5.5z" fill="#0b0c0f" />
    </svg>
  )
}
