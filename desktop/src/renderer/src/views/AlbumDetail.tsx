import { useMemo } from 'react'
import { artistKeyOf, groupAlbums, useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { TrackTable } from '../components/TrackTable'
import { orderTracks } from '../components/Cards'
import { formatTime } from '../lib/format'
import { navigate } from '../lib/router'

export function AlbumDetail({ id }: { id: string }): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const album = useMemo(() => groupAlbums(tracks).find((a) => a.key === id), [tracks, id])

  const ordered = useMemo(() => {
    if (!album) return []
    const map = new Map(tracks.map((t) => [t.id, t]))
    return orderTracks(album.trackIds.map((tid) => map.get(tid))).filter(Boolean) as typeof tracks
  }, [album, tracks])

  if (!album) {
    return (
      <div className="view">
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="disc" size={22} />
          </div>
          <p>这张专辑已经不在音乐馆里了</p>
        </div>
      </div>
    )
  }

  const total = ordered.reduce((sum, t) => sum + t.duration, 0)
  const artistKey = ordered[0] ? artistKeyOf(ordered[0]) : ''

  return (
    <div className="view detail-view">
      <button className="back-btn" onClick={() => navigate('albums')}>
        <Icon name="chevronLeft" size={15} />
        专辑
      </button>

      <header className="detail-head">
        <Cover cover={album.cover} seed={album.key} size={228} radius={22} className="detail-cover" />
        <div className="detail-info">
          <span className="eyebrow">专辑</span>
          <h1 className="detail-title">{album.name}</h1>
          <div className="detail-meta">
            <button className="inline-link strong" onClick={() => navigate('artist', artistKey)}>
              {album.artist}
            </button>
            {album.year ? <span>{album.year}</span> : null}
            <span>{ordered.length} 首</span>
            <span>{formatTime(total, true)}</span>
          </div>
          <div className="detail-actions">
            <button
              className="btn primary"
              onClick={() => usePlayer.getState().playQueue(ordered.map((t) => t.id), 0)}
            >
              <Icon name="play" size={16} fill />
              播放
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                const shuffled = [...ordered].sort(() => Math.random() - 0.5)
                usePlayer.getState().playQueue(shuffled.map((t) => t.id), 0)
              }}
            >
              <Icon name="shuffle" size={15} />
              随机播放
            </button>
          </div>
        </div>
      </header>

      <TrackTable
        tracks={ordered}
        showAlbum={false}
        showArtist={false}
        showCover={false}
        showIndex
        showPlays
        emptyText="这张专辑是空的"
      />
    </div>
  )
}
