import { useMemo, useState } from 'react'
import { groupAlbums, useLibrary } from '../state/library'
import { AlbumCard } from '../components/Cards'
import { Icon } from '../components/Icon'

export function AlbumsView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const [sort, setSort] = useState<'name' | 'artist'>('name')

  const albums = useMemo(() => {
    const list = groupAlbums(tracks)
    if (sort === 'artist') {
      return [...list].sort(
        (a, b) => a.artist.localeCompare(b.artist, 'zh-Hans-CN') || a.name.localeCompare(b.name, 'zh-Hans-CN')
      )
    }
    return list
  }, [tracks, sort])

  return (
    <div className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">音乐馆</span>
          <h1>专辑</h1>
          <p className="view-sub">{albums.length} 张专辑 · {tracks.length} 首歌曲</p>
        </div>
        <div className="segmented">
          <button className={sort === 'name' ? 'active' : ''} onClick={() => setSort('name')}>
            按名称
          </button>
          <button className={sort === 'artist' ? 'active' : ''} onClick={() => setSort('artist')}>
            按歌手
          </button>
        </div>
      </header>

      {albums.length === 0 ? (
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="disc" size={22} />
          </div>
          <p>还没有专辑，添加音乐文件夹后会自动整理</p>
        </div>
      ) : (
        <div className="album-grid">
          {albums.map((album) => (
            <AlbumCard key={album.key} album={album} />
          ))}
        </div>
      )}
    </div>
  )
}
