import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LyricLine } from '../lib/lrc'
import { activeLyricIndex, lyricProgress, parseLrc } from '../lib/lrc'
import type { Rgb } from '../lib/palette'
import { audioTime } from '../state/player'
import { useLibrary } from '../state/library'
import { useWindowState } from '../state/windowState'

const EMPTY = '这首歌还没有歌词'

export function Lyrics({
  trackId,
  colors,
  translation,
  hasLyrics,
  onToggleTranslation,
  onSeek
}: {
  trackId: string
  colors: Rgb[]
  translation: boolean
  hasLyrics?: boolean
  onToggleTranslation: () => void
  onSeek?: (time: number) => void
}): JSX.Element {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [source, setSource] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty'>('loading')
  const [active, setActive] = useState(-1)
  const minimized = useWindowState((s) => s.minimized)

  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<(HTMLDivElement | null)[]>([])
  const activeRef = useRef(-1)
  const manualUntil = useRef(0)
  const colorsRef = useRef(colors)
  colorsRef.current = colors

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setLines([])
    setActive(-1)
    activeRef.current = -1
    setSource(null)
    if (!trackId) {
      setStatus('empty')
      return
    }
    window.catmusic
      .lyrics(trackId)
      .then((payload) => {
        if (cancelled) return
        if (!payload || !payload.raw.trim()) {
          setStatus('empty')
          return
        }
        const parsed = parseLrc(payload.raw)
        setSource(payload.source)
        if (parsed.length === 0) {
          setStatus('empty')
          return
        }
        setLines(parsed)
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('empty')
      })
    return () => {
      cancelled = true
    }
  }, [trackId, hasLyrics])

  useEffect(() => {
    if (minimized || status !== 'ready' || lines.length === 0) return
    let raf = 0
    let lastIndex = -2
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const time = audioTime() + useLibrary.getState().settings.lyricsOffsetMs / 1000
      const index = activeLyricIndex(lines, time)
      if (index !== lastIndex) {
        lastIndex = index
        activeRef.current = index
        setActive(index)
        scrollTo(index, true)
      }
      if (index >= 0) {
        const el = lineRefs.current[index]
        if (el) {
          el.style.setProperty('--p', String(lyricProgress(lines[index], time)))
          const words = el.querySelectorAll<HTMLElement>('[data-word]')
          words.forEach((word, i) => {
            const start = lines[index].words[i]?.time ?? 0
            const end =
              i + 1 < lines[index].words.length
                ? lines[index].words[i + 1].time
                : Math.min(lines[index].end, time + 6)
            const p = end > start ? (time - start) / (end - start) : 1
            word.style.setProperty('--wp', String(Math.max(0, Math.min(1, p))))
          })
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, lines, minimized])

  useEffect(() => {
    const onResize = (): void => scrollTo(activeRef.current, false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, lines])

  const scrollTo = (index: number, smooth: boolean): void => {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return
    if (performance.now() < manualUntil.current) return
    const el = index >= 0 ? lineRefs.current[index] : null
    const offset = el ? el.offsetTop + el.offsetHeight * 0.5 - viewport.clientHeight * 0.4 : 0
    track.style.transition = smooth ? 'transform 760ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none'
    track.style.transform = `translate3d(0, ${-offset}px, 0)`
  }

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (): void => {
      manualUntil.current = performance.now() + 3600
    }
    viewport.addEventListener('wheel', onWheel, { passive: true })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [])

  const accent = colorsRef.current[0]
  const accent2 = colorsRef.current[1]

  return (
    <div
      className="lyrics"
      style={
        {
          '--lyric-active': `rgb(${accent.r}, ${accent.g}, ${accent.b})`,
          '--lyric-active-2': `rgb(${accent2.r}, ${accent2.g}, ${accent2.b})`
        } as CSSProperties
      }
    >
      <div className="lyrics-head">
        <div className="lyrics-title">
          <span>歌词</span>
          {source && <span className="lyrics-source">{sourceLabel(source)}</span>}
        </div>
        <button
          type="button"
          className={`lyrics-translate${translation ? ' on' : ''}`}
          onClick={onToggleTranslation}
          title={translation ? '隐藏翻译' : '显示翻译'}
        >
          译
        </button>
      </div>

      <div className="lyrics-viewport" ref={viewportRef}>
        {status === 'ready' ? (
          <div className="lyrics-track" ref={trackRef}>
            {lines.map((line, i) => (
              <div
                key={`${line.time}-${i}`}
                ref={(el) => {
                  lineRefs.current[i] = el
                }}
                className={`lyric-line${i === active ? ' active' : ''}${i < active ? ' past' : ''}`}
                onClick={() => onSeek?.(line.time)}
              >
                <div className={`lyric-text${line.words.length > 0 ? ' lyric-words' : ''}`}>
                  {line.words.length > 0
                    ? line.words.map((word, wi) => (
                        <span key={wi} className="lyric-word" data-word={wi}>
                          {word.text}
                        </span>
                      ))
                    : line.text}
                </div>
                {line.translation && translation && (
                  <div className="lyric-translation">{line.translation}</div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className={`lyrics-empty${status === 'loading' ? ' loading' : ''}`}>
            {status === 'loading' ? (
              <>
                <span className="lyrics-skeleton" />
                <span className="lyrics-skeleton short" />
                <span className="lyrics-skeleton" />
              </>
            ) : (
              <>
                <div className="lyrics-empty-bars" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <p>{EMPTY}</p>
                <small>把 .lrc 文件放在歌曲同目录，或写入音频内嵌歌词</small>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function sourceLabel(source: string): string {
  if (source === 'embedded') return '内嵌'
  if (source === 'sidecar') return '本地'
  if (source === 'online') return '在线'
  return source
}
