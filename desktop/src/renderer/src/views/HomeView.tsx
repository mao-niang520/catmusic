import { useEffect, useMemo, useState } from 'react'
import { coverUrl } from '../lib/media'
import { formatHours, greeting, todayLabel } from '../lib/format'
import { dayKey, groupAlbums, lastDays, useLibrary, albumKeyOf } from '../state/library'
import { usePlayer } from '../state/player'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { navigate } from '../lib/router'
import { playIds } from '../components/Cards'

const QUOTES = [
  '有些歌不是突然好听，而是终于听懂了。',
  '把灯关掉，让声音把房间重新点亮。',
  '今天也要留一点时间，给喜欢的旋律。',
  '耳机戴上的一刻，世界就只剩下节拍。',
  '好歌不怕晚，怕的是再也想不起来。',
  '让一首歌，替你记住今天。'
]

function clockText(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function HomeView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const recent = useLibrary((s) => s.recent)
  const stats = useLibrary((s) => s.stats)
  const history = useLibrary((s) => s.history)
  const playlists = useLibrary((s) => s.playlists)
  const favorites = useLibrary((s) => s.favorites)
  const backgroundImage = useLibrary((s) => s.backgroundImage)
  const currentId = usePlayer((s) => s.currentId)
  const playing = usePlayer((s) => s.playing)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const albumGroups = useMemo(() => {
    const added = new Map<string, number>()
    for (const track of tracks) {
      const key = albumKeyOf(track)
      added.set(key, Math.max(added.get(key) ?? 0, track.addedAt))
    }
    return groupAlbums(tracks)
      .map((group) => ({ ...group, addedAt: added.get(group.key) ?? 0 }))
      .sort((a, b) => b.addedAt - a.addedAt)
  }, [tracks])

  const totalMs = Object.values(stats).reduce((sum, item) => sum + item.ms, 0)
  const totalPlays = Object.values(stats).reduce((sum, item) => sum + item.plays, 0)
  const todayMs = history[dayKey()] ?? 0
  const weekMs = useMemo(
    () => lastDays(7).reduce((sum, day) => sum + (history[day] ?? 0), 0),
    [history]
  )

  const continueTrack = useMemo(() => {
    for (const entry of recent) {
      const track = tracks.find((item) => item.id === entry.trackId)
      if (track) return track
    }
    return tracks[0]
  }, [recent, tracks])

  const heroTrack = useMemo(
    () => tracks.find((track) => track.id === currentId) ?? continueTrack,
    [currentId, continueTrack, tracks]
  )

  const heroArt = heroTrack?.cover
    ? coverUrl(heroTrack.cover)
    : backgroundImage
      ? backgroundImage
      : null

  const resume = (): void => {
    if (!continueTrack) return
    const album = tracks.filter(
      (track) => track.album === continueTrack.album && track.artist === continueTrack.artist
    )
    const ids = (album.length > 1 ? album : tracks).map((track) => track.id)
    const index = Math.max(0, ids.indexOf(continueTrack.id))
    playIds(ids, index)
  }

  const shuffleAll = (): void => {
    if (tracks.length === 0) return
    const ids = tracks.map((track) => track.id)
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
    }
    playIds(ids, 0)
  }

  const dailyAlbum = albumGroups[new Date().getDate() % Math.max(1, albumGroups.length)]
  const recentTracks = recent
    .map((entry) => tracks.find((track) => track.id === entry.trackId))
    .filter(Boolean)
    .slice(0, 4) as typeof tracks

  const forYou = useMemo(() => {
    const ranked = [...tracks]
      .filter((track) => track.id !== heroTrack?.id)
      .sort((a, b) => (stats[b.id]?.plays ?? 0) - (stats[a.id]?.plays ?? 0))
    return ranked.slice(0, 3)
  }, [tracks, stats, heroTrack])

  const quote = QUOTES[new Date().getDate() % QUOTES.length]

  return (
    <div className="view home-view mh-view">
      <section className="mh-hero">
        {heroArt ? (
          <div className="mh-hero-art" style={{ backgroundImage: `url("${heroArt}")` }} />
        ) : (
          <div className="mh-hero-art mh-hero-art-empty" />
        )}
        <div className="mh-hero-veil" />
        <div className="mh-hero-content">
          <div className="mh-hero-top">
            <span className="mh-brand">
              <span className="mh-brand-dot" />
              CAT MUSIC
            </span>
            <span className="mh-date">{todayLabel()}</span>
          </div>

          <div className="mh-clock">{clockText(now)}</div>
          <div className="mh-greeting">{greeting()}</div>
          <p className="mh-now">
            {heroTrack ? (
              <>
                {playing ? '正在听' : '上次听到'} <b>{heroTrack.title}</b>
                <span>{heroTrack.artist}</span>
              </>
            ) : (
              '音乐馆还是空的，先选一个文件夹。'
            )}
          </p>

          <div className="mh-hero-actions">
            <button className="mh-primary" onClick={resume} disabled={!continueTrack}>
              <Icon name="play" size={15} fill />
              继续聆听
            </button>
            <button className="mh-ghost" onClick={shuffleAll} disabled={tracks.length === 0}>
              <Icon name="shuffle" size={15} />
              随机播放
            </button>
          </div>

          <div className="mh-hero-footer">
            <span className="mh-quote">“{quote}”</span>
            <div className="mh-hero-stats">
              <span>
                <b>{tracks.length}</b> 首歌
              </span>
              <span>
                <b>{albumGroups.length}</b> 张专辑
              </span>
              <span>
                <b>{formatHours(totalMs)}</b> 累计
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="mh-dash">
        <div className="mh-dash-head">
          <div>
            <div className="eyebrow">今天想听什么</div>
            <h1>让房间先有声音</h1>
          </div>
          <button className="mh-icon" onClick={() => navigate('settings')} aria-label="设置">
            <Icon name="sliders" size={17} />
          </button>
        </div>

        <div className="mh-cards">
          <button className="mh-card mh-card-continue" onClick={resume} disabled={!continueTrack}>
            <span className="mh-card-eyebrow">继续聆听</span>
            {continueTrack ? (
              <>
                <span className="mh-card-body">
                  <Cover cover={continueTrack.cover} seed={continueTrack.id} size={46} radius={12} />
                  <span>
                    <b>{continueTrack.title}</b>
                    <em>{continueTrack.artist}</em>
                  </span>
                </span>
                <span className="mh-card-arrow">
                  <Icon name="chevronRight" size={15} />
                </span>
              </>
            ) : (
              <span className="mh-card-empty">还没有播放记录</span>
            )}
          </button>

          <button className="mh-card" onClick={() => navigate('songs')}>
            <span className="mh-card-eyebrow">音乐馆</span>
            <span className="mh-card-number">{tracks.length}</span>
            <span className="mh-card-meta">
              {albumGroups.length} 张专辑 · {formatHours(totalMs)}
            </span>
            <span className="mh-card-arrow">
              <Icon name="chevronRight" size={15} />
            </span>
          </button>

          <button
            className="mh-card mh-card-art"
            onClick={() => dailyAlbum && navigate('album', dailyAlbum.key)}
            disabled={!dailyAlbum}
          >
            <span className="mh-card-eyebrow">今日推荐</span>
            {dailyAlbum ? (
              <>
                <Cover cover={dailyAlbum.cover} seed={dailyAlbum.key} size={46} radius={12} />
                <span className="mh-card-meta">
                  <b>{dailyAlbum.name}</b>
                  <em>{dailyAlbum.artist}</em>
                </span>
              </>
            ) : (
              <span className="mh-card-empty">添加音乐后生成</span>
            )}
            <span className="mh-card-arrow">
              <Icon name="chevronRight" size={15} />
            </span>
          </button>

          <button className="mh-card" onClick={() => navigate('recent')}>
            <span className="mh-card-eyebrow">最近播放</span>
            <span className="mh-card-number">{recent.length}</span>
            <span className="mh-card-meta">
              {recentTracks[0] ? `最后一首 · ${recentTracks[0].title}` : '还没有记录'}
            </span>
            <span className="mh-card-arrow">
              <Icon name="chevronRight" size={15} />
            </span>
          </button>
        </div>

        <div className="mh-listen">
          <div className="mh-listen-head">
            <span className="mh-card-eyebrow">今日聆听</span>
            <button className="mh-link" onClick={() => navigate('stats')}>
              查看画像
              <Icon name="chevronRight" size={13} />
            </button>
          </div>
          <div className="mh-listen-grid">
            <div>
              <b>{formatHours(todayMs)}</b>
              <span>今天</span>
            </div>
            <div>
              <b>{formatHours(weekMs)}</b>
              <span>近 7 天</span>
            </div>
            <div>
              <b>{totalPlays}</b>
              <span>总播放</span>
            </div>
          </div>
        </div>

        <div className="mh-for-you">
          <div className="mh-listen-head">
            <span className="mh-card-eyebrow">为你推荐</span>
            <span className="mh-hint">按播放偏好挑的</span>
          </div>
          <div className="mh-mini-list">
            {forYou.length > 0 ? (
              forYou.map((track) => (
                <button
                  key={track.id}
                  className="mh-mini"
                  onClick={() => playIds([track.id], 0)}
                >
                  <Cover cover={track.cover} seed={track.id} size={38} radius={10} />
                  <span>
                    <b>{track.title}</b>
                    <em>{track.artist}</em>
                  </span>
                  <span className="mh-mini-play">
                    <Icon name="play" size={12} fill />
                  </span>
                </button>
              ))
            ) : (
              <span className="mh-card-empty">多听几首，这里就会认识你。</span>
            )}
          </div>
        </div>

        <div className="mh-bottom">
          <button className="mh-tile" onClick={() => navigate('online')}>
            <span className="mh-tile-icon">
              <Icon name="globe" size={18} />
            </span>
            <span>
              <b>在线音乐</b>
              <em>五个平台一起搜，找到就能听</em>
            </span>
            <Icon name="chevronRight" size={15} />
          </button>
          <button className="mh-tile" onClick={() => navigate('favorites')}>
            <span className="mh-tile-icon">
              <Icon name="heart" size={18} fill />
            </span>
            <span>
              <b>我喜欢的音乐</b>
              <em>{favorites.length} 首收藏</em>
            </span>
            <Icon name="chevronRight" size={15} />
          </button>
          <button className="mh-tile" onClick={() => navigate('playlist', playlists[0]?.id)} disabled={!playlists[0]}>
            <span className="mh-tile-icon">
              <Icon name="queue" size={18} />
            </span>
            <span>
              <b>{playlists[0]?.name ?? '我的歌单'}</b>
              <em>{playlists[0] ? `${playlists[0].trackIds.length} 首` : '还没有歌单'}</em>
            </span>
            <Icon name="chevronRight" size={15} />
          </button>
        </div>
      </section>
    </div>
  )
}
