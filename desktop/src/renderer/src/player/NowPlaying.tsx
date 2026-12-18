import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Icon } from '../components/Icon'
import { Cover } from '../components/Cover'
import { Slider } from '../components/Slider'
import { formatTime } from '../lib/format'
import { coverUrl } from '../lib/media'
import { navigate } from '../lib/router'
import { usePalette } from '../lib/usePalette'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { useWindowState } from '../state/windowState'
import { onlineKey } from '../lib/online'
import { Aurora } from './Aurora'
import { Lyrics } from './Lyrics'
import { Particles } from './Particles'
import { ParticleSphere } from './ParticleSphere'

function sleepLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function NowPlaying(): JSX.Element {
  const currentId = usePlayer((s) => s.currentId)
  const playing = usePlayer((s) => s.playing)
  const buffering = usePlayer((s) => s.buffering)
  const position = usePlayer((s) => s.position)
  const duration = usePlayer((s) => s.duration)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const error = usePlayer((s) => s.error)
  const sleepRemaining = usePlayer((s) => s.sleepRemaining)
  const sleepEndsAt = usePlayer((s) => s.sleepEndsAt)
  const tracks = useLibrary((s) => s.tracks)
  const online = useLibrary((s) => s.online)
  const favorites = useLibrary((s) => s.favorites)
  const onlineFavorites = useLibrary((s) => s.onlineFavorites)
  const settings = useLibrary((s) => s.settings)
  const updateSettings = useLibrary((s) => s.updateSettings)
  const minimized = useWindowState((s) => s.minimized)

  const track = useMemo(
    () => (currentId ? tracks.find((t) => t.id === currentId) ?? online[currentId] ?? null : null),
    [currentId, tracks, online]
  )
  const [sleepOpen, setSleepOpen] = useState(false)
  const [lyricsOn, setLyricsOn] = useState(false)
  const colors = usePalette(track?.cover ? coverUrl(track.cover) : null)
  const liked = track?.online
    ? onlineFavorites.some((item) => onlineKey(item) === onlineKey(track.online!))
    : currentId
      ? favorites.includes(currentId)
      : false

  useEffect(() => {
    void window.catmusic.desktopLyricsVisible().then(setLyricsOn)
    return window.catmusic.onDesktopLyricsVisibility(setLyricsOn)
  }, [])

  useEffect(() => {
    if (!sleepOpen) return
    const close = (): void => setSleepOpen(false)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [sleepOpen])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) {
        return
      }
      if (event.code === 'Space') {
        event.preventDefault()
        usePlayer.getState().toggle()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        usePlayer.getState().seek(usePlayer.getState().position - (event.shiftKey ? 15 : 5))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        usePlayer.getState().seek(usePlayer.getState().position + (event.shiftKey ? 15 : 5))
      } else if (event.key === 'Escape') {
        navigate('home')
      } else if (event.key.toLowerCase() === 'f') {
        window.catmusic.window.toggleFullscreen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const style = {
    '--np-0': `rgb(${colors[0].r}, ${colors[0].g}, ${colors[0].b})`,
    '--np-1': `rgb(${colors[1].r}, ${colors[1].g}, ${colors[1].b})`,
    '--np-2': `rgb(${colors[2].r}, ${colors[2].g}, ${colors[2].b})`
  } as CSSProperties

  const progress = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0

  return (
    <div className={`nowplaying ${settings.waveform ? 'sphere-stage' : ''}`} style={style}>
      {!minimized && (
        <>
          <Aurora colors={colors} enabled={settings.effects} still={settings.reduceMotion} />
          <Particles
            colors={colors}
            enabled={settings.particles && !settings.reduceMotion}
            still={settings.reduceMotion}
          />
        </>
      )}
      <div className="np-scrim" />

      <header className="np-top">
        <button className="np-back" onClick={() => navigate('home')} aria-label="收起播放页">
          <Icon name="chevronDown" size={18} />
          <span>收起</span>
        </button>
        <div className="np-top-right">
          <button
            className={`icon-btn ${settings.particles ? 'on' : ''}`}
            onClick={() => updateSettings({ particles: !settings.particles })}
            title={settings.reduceMotion ? '已开启减少动态，粒子保持静止' : settings.particles ? '关闭粒子动效' : '开启粒子动效'}
            aria-pressed={settings.particles}
          >
            <Icon name="sparkles" size={16} />
          </button>
          <button
            className={`icon-btn ${settings.waveform ? 'on' : ''}`}
            onClick={() => updateSettings({ waveform: !settings.waveform })}
            title={settings.waveform ? '关闭音浪 · 粒子星球' : '开启音浪 · 粒子星球'}
            aria-pressed={settings.waveform}
          >
            <Icon name="globe" size={16} />
          </button>
          <div className="np-menu-wrap" onPointerDown={(event) => event.stopPropagation()}>
            <button
              className={`icon-btn np-timer-btn ${sleepEndsAt ? 'on' : ''}`}
              onClick={() => setSleepOpen((v) => !v)}
              title="定时暂停"
            >
              <Icon name="timer" size={16} />
              {sleepRemaining > 0 ? <span className="np-timer-text">{sleepLabel(sleepRemaining)}</span> : null}
            </button>
            {sleepOpen ? (
              <div className="np-pop">
                <span className="np-pop-title">定时暂停</span>
                <div className="np-pop-grid">
                  {[15, 30, 45, 60, 90].map((minutes) => (
                    <button
                      key={minutes}
                      className="np-pop-item"
                      onClick={() => {
                        usePlayer.getState().setSleepTimer(minutes)
                        setSleepOpen(false)
                      }}
                    >
                      {minutes} 分钟
                    </button>
                  ))}
                </div>
                <button
                  className="np-pop-clear"
                  disabled={!sleepEndsAt}
                  onClick={() => {
                    usePlayer.getState().clearSleepTimer()
                    setSleepOpen(false)
                  }}
                >
                  关闭定时
                </button>
              </div>
            ) : null}
          </div>
          <button
            className={`icon-btn ${lyricsOn ? 'on' : ''}`}
            onClick={() => void window.catmusic.toggleDesktopLyrics().then(setLyricsOn)}
            title="桌面歌词"
          >
            <Icon name="monitor" size={16} />
          </button>
          <button
            className="icon-btn"
            onClick={() => window.catmusic.window.toggleFullscreen()}
            title="全屏"
          >
            <Icon name="expand" size={16} />
          </button>
        </div>
      </header>

      <div className={`np-body ${settings.waveform ? 'sphere' : ''}`}>
        <section className={`np-left ${settings.waveform ? 'sphere-mode' : ''}`}>
          {settings.waveform ? (
            <div className="np-sphere">
              {!minimized && <ParticleSphere still={settings.reduceMotion} />}
            </div>
          ) : (
            <div className="np-cover-block">
              <div className="np-cover-glow" aria-hidden="true" />
              <div className="np-cover">
                <Cover cover={track?.cover} size={356} radius={20} seed={currentId ?? 'silence'} eager />
                <div className="np-cover-sheen" aria-hidden="true" />
              </div>
            </div>
          )}

          <div className="np-meta">
            <h1 className="np-title" title={track?.title}>
              {track?.title ?? '选择一首歌'}
            </h1>
            <div className="np-sub">
              {track ? (
                <>
                  <span>{track.artist}</span>
                  {track.album ? <span className="np-dot">·</span> : null}
                  {track.album ? <span className="np-album">{track.album}</span> : null}
                </>
              ) : (
                <span>从音乐馆里挑一首，开始今天的聆听</span>
              )}
            </div>
          </div>

          <div className="np-wave line">
            <Slider
              className="np-line"
              value={progress}
              onChange={(ratio) => usePlayer.getState().seek(ratio * duration)}
              ariaLabel="播放进度"
            />
          </div>
          <div className="np-times">
            <span>{formatTime(position)}</span>
            <span className="np-times-mid">
              {error ? <span className="np-error">{error}</span> : null}
            </span>
            <span>{formatTime(duration)}</span>
          </div>

          <div className="np-controls">
            <button
              className={`np-ghost ${shuffle ? 'on' : ''}`}
              onClick={() => usePlayer.getState().toggleShuffle()}
              title="随机播放"
            >
              <Icon name="shuffle" size={18} />
            </button>
            <button className="np-ghost" onClick={() => usePlayer.getState().prev()} title="上一首">
              <Icon name="prev" size={22} fill />
            </button>
            <button
              className="np-play"
              onClick={() => usePlayer.getState().toggle()}
              disabled={!currentId}
              aria-label={playing ? '暂停' : '播放'}
            >
              {buffering && playing ? (
                <span className="np-spinner" />
              ) : (
                <Icon name={playing ? 'pause' : 'play'} size={23} fill />
              )}
            </button>
            <button className="np-ghost" onClick={() => usePlayer.getState().next()} title="下一首">
              <Icon name="next" size={22} fill />
            </button>
            <button
              className={`np-ghost ${repeat !== 'off' ? 'on' : ''}`}
              onClick={() => usePlayer.getState().cycleRepeat()}
              title={repeat === 'one' ? '单曲循环' : repeat === 'all' ? '列表循环' : '循环关闭'}
            >
              <Icon name={repeat === 'one' ? 'repeat1' : 'repeat'} size={18} />
            </button>
            <button
              className={`np-side np-like ${liked ? 'liked' : ''}`}
              onClick={() => currentId && useLibrary.getState().toggleFavorite(currentId)}
              disabled={!currentId}
              title={liked ? '取消喜欢' : '喜欢'}
            >
              <Icon name="heart" size={19} fill={liked} />
            </button>
          </div>

          <div className="np-volume">
            <button
              className="np-volume-btn"
              onClick={() => usePlayer.getState().toggleMute()}
              title="静音"
            >
              <Icon name={muted || volume === 0 ? 'volumeX' : 'volume'} size={15} />
            </button>
            <Slider
              className="np-volume-slider"
              value={muted ? 0 : volume}
              onChange={(next) => usePlayer.getState().setVolume(next)}
              ariaLabel="音量"
            />
          </div>
        </section>

        <section className="np-right">
          <Lyrics
            trackId={currentId ?? ''}
            colors={colors}
            hasLyrics={track?.hasLyrics}
            translation={settings.lyricsTranslation}
            onToggleTranslation={() =>
              useLibrary.getState().updateSettings({ lyricsTranslation: !settings.lyricsTranslation })
            }
            onSeek={(time) => usePlayer.getState().seek(time)}
          />
        </section>
      </div>
    </div>
  )
}
