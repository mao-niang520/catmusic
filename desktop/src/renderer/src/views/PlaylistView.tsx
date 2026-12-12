import { useMemo } from 'react'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { useUI } from '../state/ui'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { TrackTable } from '../components/TrackTable'
import { formatTime } from '../lib/format'
import { navigate } from '../lib/router'

export function PlaylistView({ id }: { id: string }): JSX.Element {
  const playlists = useLibrary((s) => s.playlists)
  const tracks = useLibrary((s) => s.tracks)
  const playlist = playlists.find((p) => p.id === id)
  const openMenu = useUI((s) => s.openMenu)
  const openPrompt = useUI((s) => s.openPrompt)
  const openConfirm = useUI((s) => s.openConfirm)

  const list = useMemo(() => {
    if (!playlist) return []
    const map = new Map(tracks.map((t) => [t.id, t]))
    return playlist.trackIds.map((tid) => map.get(tid)).filter(Boolean) as typeof tracks
  }, [playlist, tracks])

  const covers = list.map((t) => t.cover).filter((c): c is string => Boolean(c)).slice(0, 4)
  const total = list.reduce((sum, t) => sum + t.duration, 0)

  if (!playlist) {
    return (
      <div className="view">
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="music" size={22} />
          </div>
          <p>这张歌单已经不在了</p>
        </div>
      </div>
    )
  }

  const remove = (trackId: string): void => {
    useLibrary.getState().removeFromPlaylist(playlist.id, trackId)
  }

  return (
    <div className="view detail-view">
      <header className="detail-head playlist-head">
        <div className={`playlist-art ${covers.length > 1 ? 'mosaic' : ''}`}>
          {covers.length > 1 ? (
            covers.length >= 4 ? (
              covers.map((cover, i) => <Cover key={i} cover={cover} radius={0} seed={`${playlist.id}-${i}`} />)
            ) : (
              <Cover cover={covers[0]} radius={18} seed={playlist.id} />
            )
          ) : (
            <Cover cover={covers[0]} radius={18} seed={playlist.id} />
          )}
        </div>
        <div className="detail-info">
          <span className="eyebrow">歌单</span>
          <h1 className="detail-title">{playlist.name}</h1>
          <div className="detail-meta">
            <span>{list.length} 首</span>
            <span>{formatTime(total, true)}</span>
            <span>创建于 {new Date(playlist.createdAt).toLocaleDateString('zh-CN')}</span>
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
            <button
              className="btn ghost icon-only"
              aria-label="更多"
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                openMenu(rect.right - 220, rect.bottom + 6, [
                  {
                    label: '重命名',
                    icon: 'edit',
                    onSelect: () =>
                      openPrompt({
                        title: '重命名歌单',
                        label: '歌单名称',
                        initial: playlist.name,
                        confirmLabel: '保存',
                        onSubmit: (name) => useLibrary.getState().renamePlaylist(playlist.id, name)
                      })
                  },
                  {
                    label: '删除歌单',
                    icon: 'trash',
                    danger: true,
                    onSelect: () =>
                      openConfirm({
                        title: '删除这张歌单？',
                        message: `「${playlist.name}」会从侧栏移除，歌曲文件不会受影响。`,
                        confirmLabel: '删除',
                        danger: true,
                        onConfirm: () => {
                          useLibrary.getState().deletePlaylist(playlist.id)
                          navigate('home')
                        }
                      })
                  }
                ])
              }}
            >
              <Icon name="more" size={18} />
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
        onRemove={remove}
        emptyText="歌单还是空的——从歌曲列表拖拽歌曲到左侧这张歌单即可"
      />
    </div>
  )
}
