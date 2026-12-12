import { useMemo } from 'react'
import type { AlbumGroup, ArtistGroup } from '../state/library'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { navigate } from '../lib/router'
import { formatTime } from '../lib/format'

export function AlbumCard({ album }: { album: AlbumGroup }): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const ordered = useMemo(
    () => orderTracks(album.trackIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean)),
    [album.trackIds, tracks]
  )
  const total = ordered.reduce((sum, t) => sum + (t?.duration ?? 0), 0)

  const play = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const ids = ordered.filter(Boolean).map((t) => t!.id)
    playIds(ids)
  }

  return (
    <article className="album-card" onClick={() => navigate('album', album.key)}>
      <div className="album-art">
        <Cover cover={album.cover} seed={album.key} radius={14} />
        <button className="album-play" onClick={play} aria-label={`播放 ${album.name}`}>
          <Icon name="play" size={18} fill />
        </button>
      </div>
      <div className="album-name ellipsis">{album.name}</div>
      <div className="album-sub ellipsis">
        {album.artist}
        {album.year ? ` · ${album.year}` : ''}
      </div>
      <div className="album-meta">{ordered.length} 首 · {formatTime(total)}</div>
    </article>
  )
}

export function ArtistCard({ artist }: { artist: ArtistGroup }): JSX.Element {
  return (
    <article className="artist-card" onClick={() => navigate('artist', artist.key)}>
      <div className="artist-art">
        <Cover cover={artist.cover} seed={artist.key} radius="50%" />
      </div>
      <div className="artist-name ellipsis">{artist.name}</div>
      <div className="artist-meta">
        {artist.albumCount} 张专辑 · {artist.trackIds.length} 首
      </div>
    </article>
  )
}

export function orderTracks<T extends { discNo: number | null; trackNo: number | null; title: string }>(
  tracks: (T | undefined)[]
): (T | undefined)[] {
  return [...tracks].sort((a, b) => {
    if (!a || !b) return 0
    const disc = (a.discNo ?? 1) - (b.discNo ?? 1)
    if (disc !== 0) return disc
    const no = (a.trackNo ?? 0) - (b.trackNo ?? 0)
    if (no !== 0) return no
    return a.title.localeCompare(b.title, 'zh-Hans-CN')
  })
}

export function playIds(ids: string[], startIndex = 0): void {
  if (ids.length === 0) return
  usePlayer.getState().playQueue(ids, startIndex)
}
