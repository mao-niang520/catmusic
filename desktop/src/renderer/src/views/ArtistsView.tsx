import { useMemo } from 'react'
import { groupArtists, useLibrary } from '../state/library'
import { ArtistCard } from '../components/Cards'
import { Icon } from '../components/Icon'

export function ArtistsView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const artists = useMemo(() => groupArtists(tracks), [tracks])

  return (
    <div className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">音乐馆</span>
          <h1>歌手</h1>
          <p className="view-sub">{artists.length} 位歌手</p>
        </div>
      </header>

      {artists.length === 0 ? (
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="mic" size={22} />
          </div>
          <p>还没有歌手信息，添加音乐文件夹后会自动整理</p>
        </div>
      ) : (
        <div className="artist-grid">
          {artists.map((artist) => (
            <ArtistCard key={artist.key} artist={artist} />
          ))}
        </div>
      )}
    </div>
  )
}
