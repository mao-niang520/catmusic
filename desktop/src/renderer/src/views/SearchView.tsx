import { useMemo } from 'react'
import { groupAlbums, groupArtists, useLibrary } from '../state/library'
import { TrackTable } from '../components/TrackTable'
import { AlbumCard, ArtistCard } from '../components/Cards'
import { Icon } from '../components/Icon'

export function SearchView({ query }: { query: string }): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const q = query.trim().toLowerCase()

  const matchedTracks = useMemo(() => {
    if (!q) return []
    return tracks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q)
      )
      .slice(0, 50)
  }, [tracks, q])

  const albums = useMemo(() => {
    if (!q) return []
    return groupAlbums(tracks)
      .filter((a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q))
      .slice(0, 6)
  }, [tracks, q])

  const artists = useMemo(() => {
    if (!q) return []
    return groupArtists(tracks)
      .filter((a) => a.name.toLowerCase().includes(q))
      .slice(0, 8)
  }, [tracks, q])

  if (!q) {
    return (
      <div className="view search-view">
        <div className="search-hero">
          <span className="search-hero-icon">
            <Icon name="search" size={26} />
          </span>
          <h1>搜索你的音乐</h1>
          <p>输入歌曲、专辑或歌手的名字，按 Ctrl K 随时开始。</p>
          <div className="search-hints">
            {['最近播放', '我喜欢的音乐', '专辑', '歌手'].map((hint) => (
              <span key={hint} className="search-hint">
                {hint}
              </span>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const nothing = matchedTracks.length === 0 && albums.length === 0 && artists.length === 0

  return (
    <div className="view search-view">
      <header className="view-head">
        <div>
          <span className="eyebrow">搜索</span>
          <h1>“{query}”</h1>
          <p className="view-sub">
            {matchedTracks.length} 首歌曲 · {albums.length} 张专辑 · {artists.length} 位歌手
          </p>
        </div>
      </header>

      {nothing ? (
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="search" size={22} />
          </div>
          <p>没有找到与“{query}”相关的内容</p>
        </div>
      ) : null}

      {matchedTracks.length > 0 ? (
        <section className="search-section">
          <div className="section-head">
            <h2>歌曲</h2>
          </div>
          <TrackTable tracks={matchedTracks} showAlbum showArtist showCover />
        </section>
      ) : null}

      {albums.length > 0 ? (
        <section className="search-section">
          <div className="section-head">
            <h2>专辑</h2>
          </div>
          <div className="album-grid search-grid">
            {albums.map((album) => (
              <AlbumCard key={album.key} album={album} />
            ))}
          </div>
        </section>
      ) : null}

      {artists.length > 0 ? (
        <section className="search-section">
          <div className="section-head">
            <h2>歌手</h2>
          </div>
          <div className="artist-grid search-grid">
            {artists.map((artist) => (
              <ArtistCard key={artist.key} artist={artist} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
