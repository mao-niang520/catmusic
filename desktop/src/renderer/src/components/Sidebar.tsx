import { useMemo, useState } from 'react'
import type { DragEvent } from 'react'
import { Icon } from './Icon'
import { Cover } from './Cover'
import { useLibrary } from '../state/library'
import { useUI } from '../state/ui'
import { navigate, type Route } from '../lib/router'

const NAV = [
  { view: 'home', label: '首页', icon: 'home' },
  { view: 'online', label: '在线音乐', icon: 'globe' },
  { view: 'songs', label: '歌曲', icon: 'music' },
  { view: 'albums', label: '专辑', icon: 'disc' },
  { view: 'artists', label: '歌手', icon: 'mic' },
  { view: 'stats', label: '统计', icon: 'chart' },
  { view: 'recent', label: '最近播放', icon: 'clock' },
  { view: 'favorites', label: '我喜欢的音乐', icon: 'heart' }
] as const

export function Sidebar({ route }: { route: Route }): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const playlists = useLibrary((s) => s.playlists)
  const favorites = useLibrary((s) => s.favorites)
  const scanning = useLibrary((s) => s.scanning)
  const progress = useLibrary((s) => s.scanProgress)
  const createPlaylist = useLibrary((s) => s.createPlaylist)
  const openPrompt = useUI((s) => s.openPrompt)
  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks])
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const readTrackId = (e: DragEvent): string | null =>
    e.dataTransfer.getData('text/catmusic-track') || null

  return (
    <aside className="sidebar">
      <nav className="side-nav">
        <div className="side-section">音乐馆</div>
        {NAV.map((item) => {
          const active =
            route.view === item.view || (item.view === 'home' && route.view === 'search')
          return (
            <button
              key={item.view}
              className={`side-item ${active ? 'active' : ''} ${
                item.view === 'favorites' && dropTarget === 'favorites' ? 'drop' : ''
              }`}
              onClick={() => navigate(item.view)}
              onDragOver={
                item.view === 'favorites'
                  ? (e) => {
                      e.preventDefault()
                      setDropTarget('favorites')
                    }
                  : undefined
              }
              onDragLeave={
                item.view === 'favorites' ? () => setDropTarget((v) => (v === 'favorites' ? null : v)) : undefined
              }
              onDrop={
                item.view === 'favorites'
                  ? (e) => {
                      e.preventDefault()
                      setDropTarget(null)
                      const id = readTrackId(e)
                      if (id && !useLibrary.getState().favorites.includes(id)) {
                        useLibrary.getState().toggleFavorite(id)
                      }
                    }
                  : undefined
              }
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
              {item.view === 'songs' ? <em className="side-count">{tracks.length}</em> : null}
              {item.view === 'favorites' ? <em className="side-count">{favorites.length}</em> : null}
            </button>
          )
        })}
      </nav>

      <div className="side-playlists">
        <div className="side-section">
          <span>歌单</span>
          <button
            className="side-add"
            title="新建歌单"
            onClick={() =>
              openPrompt({
                title: '新建歌单',
                label: '给歌单起个名字',
                placeholder: '例如：深夜循环',
                confirmLabel: '创建',
                onSubmit: (name) => {
                  const id = createPlaylist(name)
                  navigate('playlist', id)
                }
              })
            }
          >
            <Icon name="plus" size={15} />
          </button>
        </div>
        <div className="side-playlist-list">
          {playlists.length === 0 ? (
            <p className="side-empty">收藏的旋律，值得有一席之地。</p>
          ) : (
            playlists.map((playlist) => {
              const covers = playlist.trackIds
                .map((id) => trackMap.get(id)?.cover ?? null)
                .filter((c): c is string => Boolean(c))
                .slice(0, 4)
              return (
                <button
                  key={playlist.id}
                  className={`side-playlist ${route.view === 'playlist' && route.id === playlist.id ? 'active' : ''} ${
                    dropTarget === playlist.id ? 'drop' : ''
                  }`}
                  onClick={() => navigate('playlist', playlist.id)}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDropTarget(playlist.id)
                  }}
                  onDragLeave={() => setDropTarget((v) => (v === playlist.id ? null : v))}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDropTarget(null)
                    const id = readTrackId(e)
                    if (id) useLibrary.getState().addToPlaylist(playlist.id, [id])
                  }}
                >
                  <PlaylistMosaic covers={covers} />
                  <span className="side-playlist-text">
                    <span className="side-playlist-name">{playlist.name}</span>
                    <span className="side-playlist-meta">{playlist.trackIds.length} 首</span>
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>

      <div className="side-bottom">
        {scanning ? (
          <div className="side-scan">
            <div className="side-scan-text">
              <span className="pulse-dot" />
              {progress?.phase === 'parsing'
                ? `读取 ${progress.done}/${progress.total}`
                : progress?.phase === 'walking'
                  ? '查找音乐文件…'
                  : '更新音乐馆…'}
            </div>
            <div className="side-scan-track">
              <div
                className="side-scan-fill"
                style={{
                  width:
                    progress && progress.total > 0
                      ? `${Math.min(100, (progress.done / progress.total) * 100)}%`
                      : '35%'
                }}
              />
            </div>
          </div>
        ) : (
          <button className="side-folder" onClick={() => void useLibrary.getState().addFolder()}>
            <Icon name="folder" size={16} />
            <span>添加音乐文件夹</span>
          </button>
        )}
        <button
          className={`side-item settings ${route.view === 'settings' ? 'active' : ''}`}
          onClick={() => navigate('settings')}
        >
          <Icon name="sliders" size={17} />
          <span>设置</span>
        </button>
      </div>
    </aside>
  )
}

function PlaylistMosaic({ covers }: { covers: string[] }): JSX.Element {
  if (covers.length === 0) {
    return (
      <span className="side-playlist-cover empty">
        <Icon name="music" size={14} />
      </span>
    )
  }
  if (covers.length === 1) {
    return <Cover cover={covers[0]} size={34} radius={9} className="side-playlist-cover" />
  }
  const slots = covers.slice(0, 4)
  while (slots.length < 4) slots.push(slots[slots.length % covers.length] ?? covers[0])
  return (
    <span className="side-playlist-cover mosaic">
      {slots.map((cover, i) => (
        <Cover key={i} cover={cover} radius={0} seed={`${cover}-${i}`} />
      ))}
    </span>
  )
}
