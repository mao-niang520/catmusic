import { useMemo } from 'react'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { formatHours, formatTime } from '../lib/format'
import { navigate } from '../lib/router'
import { dayKey, lastDays, useLibrary } from '../state/library'
import { usePlayer } from '../state/player'

export function StatsView(): JSX.Element {
  const stats = useLibrary((s) => s.stats)
  const history = useLibrary((s) => s.history)
  const tracks = useLibrary((s) => s.tracks)

  const model = useMemo(() => {
    const totalMs = Object.values(stats).reduce((sum, s) => sum + s.ms, 0)
    const plays = Object.values(stats).reduce((sum, s) => sum + s.plays, 0)
    const today = history[dayKey()] ?? 0
    const days = lastDays(7)
    const week = days.reduce((sum, key) => sum + (history[key] ?? 0), 0)
    const maxDay = Math.max(1, ...days.map((key) => history[key] ?? 0))

    const trackMap = new Map(tracks.map((t) => [t.id, t]))
    const top = Object.entries(stats)
      .flatMap(([id, value]) => {
        const track = trackMap.get(id)
        return track ? [{ track, value }] : []
      })
      .sort((a, b) => b.value.ms - a.value.ms)
      .slice(0, 8)
    const maxTrack = Math.max(1, ...top.map((item) => item.value.ms))

    const artistMap = new Map<string, { ms: number; plays: number }>()
    for (const [id, value] of Object.entries(stats)) {
      const item = trackMap.get(id)
      if (!item) continue
      const current = artistMap.get(item.artist) ?? { ms: 0, plays: 0 }
      artistMap.set(item.artist, { ms: current.ms + value.ms, plays: current.plays + value.plays })
    }
    const artists = [...artistMap.entries()]
      .sort((a, b) => b[1].ms - a[1].ms)
      .slice(0, 6)
      .map(([name, value]) => ({ name, ...value }))
    const recent = [...Object.entries(stats)]
      .sort((a, b) => b[1].lastPlayed - a[1].lastPlayed)
      .slice(0, 1)[0]
    const lastPlayed = recent ? new Date(recent[1].lastPlayed) : null

    return {
      totalMs,
      plays,
      today,
      week,
      days,
      maxDay,
      top,
      maxTrack,
      artists,
      lastPlayed
    }
  }, [stats, history, tracks])

  if (tracks.length === 0) {
    return (
      <div className="view stats-view">
        <header className="view-head">
          <div>
            <span className="eyebrow">聆听</span>
            <h1>统计</h1>
            <p className="view-sub">播放之后，这里会慢慢长出你的偏好。</p>
          </div>
        </header>
        <div className="stats-empty">
          <span className="stats-empty-mark">
            <Icon name="chart" size={22} />
          </span>
          <strong>还没有可统计的聆听</strong>
          <p>添加音乐并播放几首，累计时长、今日聆听与常听歌曲都会出现在这里。</p>
        </div>
      </div>
    )
  }

  return (
    <div className="view stats-view">
      <header className="view-head">
        <div>
          <span className="eyebrow">聆听</span>
          <h1>统计</h1>
          <p className="view-sub">所有时间只留在这台电脑上。</p>
        </div>
        {model.lastPlayed ? (
          <span className="stats-last">上次播放 · {model.lastPlayed.toLocaleString('zh-CN')}</span>
        ) : null}
      </header>

      <div className="stat-cards">
        <article className="stat-card primary">
          <span className="stat-label">累计聆听</span>
          <strong className="stat-value">{formatHours(model.totalMs)}</strong>
          <span className="stat-foot">{model.plays.toLocaleString('zh-CN')} 次播放</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">今日</span>
          <strong className="stat-value">{formatHours(model.today)}</strong>
          <span className="stat-foot">{dayKey().replaceAll('-', '.')}</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">近 7 天</span>
          <strong className="stat-value">{formatHours(model.week)}</strong>
          <span className="stat-foot">按本地日期统计</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">常听歌手</span>
          <strong className="stat-value small">{model.artists[0]?.name ?? '—'}</strong>
          <span className="stat-foot">
            {model.artists[0] ? formatHours(model.artists[0].ms) : '还没有记录'}
          </span>
        </article>
      </div>

      <section className="stats-panel">
        <div className="stats-panel-head">
          <h2>最近 7 天</h2>
          <span>{formatHours(model.week)}</span>
        </div>
        <div className="chart-bars">
          {model.days.map((key) => {
            const ms = history[key] ?? 0
            const height = Math.max(3, (ms / model.maxDay) * 100)
            const date = new Date(`${key}T00:00:00`)
            return (
              <div className="chart-col" key={key} title={`${key} · ${formatHours(ms)}`}>
                <span className="chart-value">{ms > 0 ? formatHours(ms) : ''}</span>
                <div className="chart-track">
                  <div
                    className={`chart-fill ${key === dayKey() ? 'today' : ''}`}
                    style={{ height: `${height}%` }}
                  />
                </div>
                <span className={`chart-day ${key === dayKey() ? 'today' : ''}`}>
                  {key === dayKey() ? '今天' : `${date.getMonth() + 1}/${date.getDate()}`}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <div className="stats-split">
        <section className="stats-panel">
          <div className="stats-panel-head">
            <h2>最常听</h2>
            <span>按累计时长</span>
          </div>
          <div className="top-list">
            {model.top.map(({ track, value }, index) => (
              <button
                className="top-row"
                key={track.id}
                onClick={() => {
                  navigate('player')
                  usePlayer.getState().playTrack(track.id)
                }}
              >
                <span className="top-rank">{String(index + 1).padStart(2, '0')}</span>
                <Cover cover={track.cover} size={36} radius={9} seed={track.id} />
                <span className="top-text">
                  <span className="top-title">{track.title}</span>
                  <span className="top-meta">{track.artist}</span>
                </span>
                <span className="top-time">{formatHours(value.ms)}</span>
                <span className="top-bar">
                  <span style={{ width: `${(value.ms / model.maxTrack) * 100}%` }} />
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="stats-panel">
          <div className="stats-panel-head">
            <h2>常听歌手</h2>
            <span>累计 {formatTime(model.totalMs / 1000, true)}</span>
          </div>
          <div className="artist-ranks">
            {model.artists.map((artist, index) => (
              <div className="artist-rank" key={artist.name}>
                <span className="top-rank">{String(index + 1).padStart(2, '0')}</span>
                <span className="artist-rank-name">{artist.name}</span>
                <span className="artist-rank-time">{formatHours(artist.ms)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
