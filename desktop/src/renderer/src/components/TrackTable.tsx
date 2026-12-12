import { useMemo } from 'react'
import type { Track } from '@shared/types'
import { Icon } from './Icon'
import { Cover } from './Cover'
import { formatTime } from '../lib/format'
import { useLibrary, albumKeyOf, artistKeyOf } from '../state/library'
import { usePlayer } from '../state/player'
import { useUI, type MenuItem } from '../state/ui'
import { navigate } from '../lib/router'

interface TrackTableProps {
  tracks: Track[]
  context?: string[]
  showAlbum?: boolean
  showArtist?: boolean
  showCover?: boolean
  showIndex?: boolean
  showPlays?: boolean
  showFavorite?: boolean
  emptyText?: string
  onRemove?: (trackId: string) => void
  removeLabel?: string
}

export function TrackTable({
  tracks,
  context,
  showAlbum = true,
  showArtist = true,
  showCover = true,
  showIndex = true,
  showPlays = false,
  showFavorite = true,
  emptyText = '这里还没有歌曲',
  onRemove,
  removeLabel = '从歌单移除'
}: TrackTableProps): JSX.Element {
  const currentId = usePlayer((s) => s.currentId)
  const playing = usePlayer((s) => s.playing)
  const favorites = useLibrary((s) => s.favorites)
  const stats = useLibrary((s) => s.stats)
  const playlists = useLibrary((s) => s.playlists)
  const openMenu = useUI((s) => s.openMenu)
  const openPrompt = useUI((s) => s.openPrompt)

  const favSet = useMemo(() => new Set(favorites), [favorites])
  const queue = context && context.length > 0 ? context : tracks.map((t) => t.id)

  const playTrack = (track: Track): void => {
    usePlayer.getState().playTrack(track.id, queue)
  }

  const menuFor = (track: Track, x: number, y: number): void => {
    const items: MenuItem[] = [
      { label: '播放', icon: 'play', onSelect: () => playTrack(track) },
      {
        label: favSet.has(track.id) ? '取消喜欢' : '喜欢',
        icon: 'heart',
        onSelect: () => useLibrary.getState().toggleFavorite(track.id)
      },
      { separator: true },
      { heading: true, label: '添加到歌单' },
      ...playlists.map((playlist) => ({
        label: playlist.name,
        icon: 'music' as const,
        checked: playlist.trackIds.includes(track.id),
        onSelect: () => useLibrary.getState().addToPlaylist(playlist.id, [track.id])
      })),
      {
        label: '新建歌单…',
        icon: 'plus' as const,
        onSelect: () =>
          openPrompt({
            title: '新建歌单',
            label: '给歌单起个名字',
            placeholder: '例如：深夜循环',
            confirmLabel: '创建并添加',
            onSubmit: (name) => {
              const id = useLibrary.getState().createPlaylist(name, [track.id])
              navigate('playlist', id)
            }
          })
      },
      { separator: true },
      {
        label: '在文件夹中显示',
        icon: 'folder',
        onSelect: () => void window.catmusic.reveal(track.id)
      }
    ]
    if (onRemove) {
      items.push({
        label: removeLabel,
        icon: 'trash',
        danger: true,
        onSelect: () => onRemove(track.id)
      })
    }
    openMenu(x, y, items)
  }

  if (tracks.length === 0) {
    return (
      <div className="table-empty">
        <div className="table-empty-icon">
          <Icon name="music" size={22} />
        </div>
        <p>{emptyText}</p>
      </div>
    )
  }

  return (
    <div className="track-table" data-album={showAlbum} data-artist={showArtist} data-plays={showPlays}>
      <div className="tt-head">
        {showIndex ? <span className="tt-c-index">#</span> : null}
        <span className="tt-c-title">标题</span>
        {showAlbum ? <span className="tt-c-album">专辑</span> : null}
        {showArtist ? <span className="tt-c-artist">歌手</span> : null}
        {showPlays ? <span className="tt-c-plays">播放</span> : null}
        <span className="tt-c-time">
          <Icon name="clock" size={13} />
        </span>
        <span className="tt-c-fav" />
        <span className="tt-c-more" />
      </div>
      <div className="tt-body">
        {tracks.map((track, index) => {
          const isCurrent = currentId === track.id
          const plays = stats[track.id]?.plays ?? 0
          return (
            <div
              key={track.id}
              className={`tt-row ${isCurrent ? 'current' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/catmusic-track', track.id)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onDoubleClick={() => playTrack(track)}
              onContextMenu={(e) => {
                e.preventDefault()
                menuFor(track, e.clientX, e.clientY)
              }}
            >
              {showIndex ? (
                <span className="tt-c-index">
                  <span className="tt-index-num">{index + 1}</span>
                  <button
                    className="tt-hover-play"
                    onClick={(e) => {
                      e.stopPropagation()
                      playTrack(track)
                    }}
                    aria-label="播放"
                  >
                    <Icon
                      name={isCurrent && playing ? 'pause' : 'play'}
                      size={13}
                      fill
                    />
                  </button>
                  {isCurrent ? <span className={`eq ${playing ? 'run' : ''}`}><i /><i /><i /></span> : null}
                </span>
              ) : null}

              <span className={`tt-c-title ${showCover ? 'with-cover' : ''}`}>
                {showCover ? (
                  <span className="tt-cover">
                    <Cover cover={track.cover} size={38} radius={9} seed={track.id} />
                  </span>
                ) : null}
                <span className="tt-title-text">
                  <span className={`tt-name ${isCurrent ? 'accent' : ''}`}>{track.title}</span>
                  <span className="tt-sub">
                    {showArtist ? null : (
                      <button
                        className="inline-link"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate('artist', artistKeyOf(track))
                        }}
                      >
                        {track.artist}
                      </button>
                    )}
                    {!showArtist && showAlbum ? ' · ' : null}
                    {showArtist ? null : track.album}
                  </span>
                </span>
              </span>

              {showAlbum ? (
                <span className="tt-c-album">
                  <button
                    className="inline-link ellipsis"
                    onClick={(e) => {
                      e.stopPropagation()
                      navigate('album', albumKeyOf(track))
                    }}
                  >
                    {track.album}
                  </button>
                </span>
              ) : null}

              {showArtist ? (
                <span className="tt-c-artist">
                  <button
                    className="inline-link ellipsis"
                    onClick={(e) => {
                      e.stopPropagation()
                      navigate('artist', artistKeyOf(track))
                    }}
                  >
                    {track.artist}
                  </button>
                </span>
              ) : null}

              {showPlays ? <span className="tt-c-plays">{plays > 0 ? plays : '—'}</span> : null}

              <span className="tt-c-time">{formatTime(track.duration)}</span>

              <span className="tt-c-fav">
                {showFavorite ? (
                  <button
                    className={`tt-heart ${favSet.has(track.id) ? 'liked' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      useLibrary.getState().toggleFavorite(track.id)
                    }}
                    aria-label={favSet.has(track.id) ? '取消喜欢' : '喜欢'}
                  >
                    <Icon name="heart" size={15} fill={favSet.has(track.id)} />
                  </button>
                ) : null}
              </span>

              <span className="tt-c-more">
                <button
                  className="tt-more"
                  onClick={(e) => {
                    e.stopPropagation()
                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                    menuFor(track, rect.right - 4, rect.bottom + 4)
                  }}
                  aria-label="更多"
                >
                  <Icon name="more" size={16} />
                </button>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
