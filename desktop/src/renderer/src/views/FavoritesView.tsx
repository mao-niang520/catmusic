import { useMemo } from 'react'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { TrackTable } from '../components/TrackTable'
import { Icon } from '../components/Icon'
import { formatTime } from '../lib/format'

export function FavoritesView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const favorites = useLibrary((s) => s.favorites)

  const list = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]))
    return favorites.map((id) => map.get(id)).filter(Boolean) as typeof tracks
  }, [favorites, tracks])

  const total = list.reduce((sum, t) => sum + t.duration, 0)

  return (
    <div className="view detail-view">
      <header className="favorites-hero">
        <div className="favorites-icon">
          <Icon name="heart" size={42} fill />
        </div>
        <div className="detail-info">
          <span className="eyebrow">收藏</span>
          <h1 className="detail-title">我喜欢的音乐</h1>
          <div className="detail-meta">
            <span>{list.length} 首</span>
            <span>{formatTime(total, true)}</span>
          </div>
          <div className="detail-actions">
            <button
              className="btn primary"
              disabled={list.length === 0}
              onClick={() => usePlayer.getState().playQueue(list.map((t) => t.id), 0)}
            >
              <Icon name="play" size={16} fill />
              播放全部
            </button>
            <button
              className="btn ghost"
              disabled={list.length === 0}
              onClick={() => {
                const shuffled = [...list].sort(() => Math.random() - 0.5)
                usePlayer.getState().playQueue(shuffled.map((t) => t.id), 0)
              }}
            >
              <Icon name="shuffle" size={15} />
              随机
            </button>
          </div>
        </div>
      </header>

      <TrackTable
        tracks={list}
        showAlbum
        showArtist
        showCover
        showPlays
        emptyText="点亮歌曲旁的爱心，它们会在这里集合"
      />
    </div>
  )
}
