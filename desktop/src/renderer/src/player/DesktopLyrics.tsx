import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LyricsSyncPayload } from '@shared/types'
import { activeLyricIndex, parseLrc } from '../lib/lrc'
import { Icon } from '../components/Icon'

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function DesktopLyrics(): JSX.Element {
  const [payload, setPayload] = useState<LyricsSyncPayload | null>(null)
  const [receivedAt, setReceivedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [locked, setLocked] = useState(false)
  const [raw, setRaw] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    void window.catmusic.desktopLyricsState().then((state) => {
      if (!alive) return
      setPayload(state.payload)
      setReceivedAt(performance.now())
      setNow(performance.now())
      setLocked(state.locked)
      setReady(true)
    })
    const offState = window.catmusic.onLyricsSync((next) => {
      setPayload(next)
      setReceivedAt(performance.now())
      setNow(performance.now())
    })
    const offLock = window.catmusic.onLyricsLock((value) => setLocked(value))
    return () => {
      alive = false
      offState()
      offLock()
    }
  }, [])

  useEffect(() => {
    if (!payload?.playing) return
    const timer = window.setInterval(() => setNow(performance.now()), 200)
    return () => window.clearInterval(timer)
  }, [payload?.playing])

  useEffect(() => {
    let alive = true
    const id = payload?.trackId ?? ''
    if (!id) {
      setRaw('')
      return () => undefined
    }
    void window.catmusic.lyrics(id).then((value) => {
      if (alive) setRaw(value?.raw ?? '')
    })
    return () => {
      alive = false
    }
  }, [payload?.trackId])

  const lines = useMemo(() => parseLrc(raw), [raw])
  const offset = (payload?.offsetMs ?? 0) / 1000
  const elapsed = payload?.playing ? Math.max(0, (now - receivedAt) / 1000) : 0
  const position = payload ? Math.min(payload.duration, payload.position + elapsed) : 0
  const index = payload ? activeLyricIndex(lines, Math.max(0, position + offset)) : -1
  const current = index >= 0 ? lines[index] : undefined
  const next = index >= 0 && index + 1 < lines.length ? lines[index + 1] : undefined
  const accent = payload?.accent ?? '#d9ff57'
  const color = payload?.color && payload.color !== 'accent' ? payload.color : accent
  const cover = payload?.cover ?? ''
  const showTranslation = Boolean(payload?.translation && current?.translation)
  const text =
    current?.text ??
    (payload ? (payload.playing ? (lines.length > 0 ? payload.title : '纯音乐 · 暂无歌词') : '已暂停') : 'Cat Music')
  const status = !payload ? '等待播放' : payload.playing ? '正在播放' : '已暂停'
  const progress = payload && payload.duration > 0 ? Math.min(1, position / payload.duration) : 0
  const style = payload?.style ?? 'glass'

  if (!ready) return <div className="dl dl-splash" />

  return (
    <div
      className={`dl style-${style}${locked ? ' is-locked' : ''}`}
      style={
        { '--dl-accent': color, '--dl-size': `${payload?.fontSize ?? 28}px` } as CSSProperties
      }
    >
      <div
        className="dl-wash"
        style={cover ? { backgroundImage: `url("${cover.replace(/"/g, '%22')}")` } : undefined}
      />
      <div className="dl-body">
        <div className="dl-art">
          {cover ? (
            <img src={cover} alt="" draggable={false} />
          ) : (
            <div className="dl-art-fallback">
              <Icon name="music" size={22} />
            </div>
          )}
          <span className="dl-art-ring" style={{ borderColor: color }} />
        </div>

        <div className="dl-meta">
          <span className="dl-eyebrow">
            <span className="dl-dot" style={{ background: color }} />
            {status}
          </span>
          <strong className="dl-title">{payload?.title ?? 'Cat Music'}</strong>
          <span className="dl-artist">{payload?.artist ?? '等待一首歌'}</span>
          <div className="dl-progress">
            <span style={{ width: `${Math.round(progress * 1000) / 10}%`, background: color }} />
          </div>
          <span className="dl-time">{formatTime(position)}</span>
        </div>

        <div className="dl-lyric">
          <div className="dl-current">{text}</div>
          {showTranslation && <div className="dl-translation">{current?.translation}</div>}
          {next && <div className="dl-next">{next.text}</div>}
        </div>
      </div>

      {!locked && (
        <div className="dl-tools">
          <button
            className="dl-tool"
            title="锁定歌词"
            onClick={() => void window.catmusic.setDesktopLyricsLock(true)}
          >
            <Icon name="lock" size={14} />
          </button>
          <button
            className="dl-tool"
            title="关闭桌面歌词"
            onClick={() => void window.catmusic.closeDesktopLyrics()}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {locked && <div className="dl-lock-hint">Ctrl + Shift + L 解锁</div>}
    </div>
  )
}
