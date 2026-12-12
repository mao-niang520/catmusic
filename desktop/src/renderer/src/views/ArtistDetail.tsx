import { useMemo } from 'react'
import { artistKeyOf, groupAlbums, useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { TrackTable } from '../components/TrackTable'
import { AlbumCard } from '../components/Cards'
import { formatTime } from '../lib/format'
import { navigate } from '../lib/router'

export function ArtistDetail({ id }: { id: string }): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const stats = useLibrary((s) => s.stats)

  const artistTracks = useMemo(
    () => tracks.filter((t) => artistKeyOf(t) === id),
    [tracks, id]
  )
  const albums = useMemo(
    () => groupAlbums(artistTracks),
    [artistTracks]
  )
  const topTracks = useMemo(
    () => [...artistTracks].sort((a, b) => (stats[b.id]?.plays ?? 0) - (stats[a.id]?.plays ?? 0)),
    [artistTracks, stats]
  )

  if (artistTracks.length === 0) {
    return (
      <div className="view">
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="mic" size={22} />
          </div>
          <p>这位歌手已经不在音乐馆里了</p>
        </div>
      </div>
    )
  }

  const name = artistTracks[0].artist
  const cover = artistTracks.find((t) => t.cover)?.cover ?? null
  const total = artistTracks.reduce((sum, t) => sum + t.duration, 0)

  return (
    <div className="view detail-view">
      <button className="back-btn" onClick={() => navigate('artists')}>
        <Icon name="chevronLeft" size={15} />
        歌手
      </button>

      <header className="detail-head artist-detail-head">
        <Cover cover={cover} seed={id} size={190} radius="50%" className="detail-cover artist-detail-cover" />
        <div className="detail-info">
          <span className="eyebrow">歌手</span>
          <h1 className="detail-title">{name}</h1>
          <div className="detail-meta">
            <span>{artistTracks.length} 首</span>
            <span>{albums.length} 张专辑</span>
            <span>{formatTime(total, true)}</span>
          </div>
          <div className="detail-actions">
            <button
              className="btn primary"
              onClick={() => usePlayer.getState().playQueue(artistTracks.map((t) => t.id), 0)}
            >
              <Icon name="play" size={16} fill />
              播放
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                const shuffled = [...artistTracks].sort(() => Math.random() - 0.5)
                usePlayer.getState().playQueue(shuffled.map((t) => t.id), 0)
              }}
            >
              <Icon name="shuffle" size={15} />
              随机播放
            </button>
          </div>
        </div>
      </header>

      {albums.length > 0 ? (
        <section className="detail-section">
          <div className="section-head">
            <h2>专辑</h2>
          </div>
          <div className="album-grid">
            {albums.map((album) => (
              <AlbumCard key={album.key} album={album} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="detail-section">
        <div className="section-head">
          <h2>歌曲</h2>
          <span className="panel-hint">按播放次数排序</span>
        </div>
        <TrackTable
          tracks={topTracks}
          showAlbum
          showArtist={false}
          showCover
          showPlays
          emptyText="这位歌手还没有歌曲"
        />
      </section>
    </div>
  )
}
