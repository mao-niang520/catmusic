import { useMemo, useState } from 'react'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { TrackTable } from '../components/TrackTable'
import { Icon } from '../components/Icon'
import { formatTime } from '../lib/format'

type SortKey = 'added' | 'title' | 'artist' | 'album' | 'duration' | 'plays'

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'added', label: '最近添加' },
  { key: 'title', label: '标题' },
  { key: 'artist', label: '歌手' },
  { key: 'album', label: '专辑' },
  { key: 'duration', label: '时长' },
  { key: 'plays', label: '播放' }
]

export function SongsView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const stats = useLibrary((s) => s.stats)
  const scanning = useLibrary((s) => s.scanning)
  const [sort, setSort] = useState<SortKey>('added')
  const [asc, setAsc] = useState(false)

  const sorted = useMemo(() => {
    const list = [...tracks]
    const collator = new Intl.Collator('zh-Hans-CN')
    list.sort((a, b) => {
      switch (sort) {
        case 'title':
          return collator.compare(a.title, b.title)
        case 'artist':
          return collator.compare(a.artist, b.artist)
        case 'album':
          return collator.compare(a.album, b.album) || (a.discNo ?? 1) - (b.discNo ?? 1) || (a.trackNo ?? 0) - (b.trackNo ?? 0)
        case 'duration':
          return a.duration - b.duration
        case 'plays':
          return (stats[a.id]?.plays ?? 0) - (stats[b.id]?.plays ?? 0)
        default:
          return a.addedAt - b.addedAt
      }
    })
    return asc ? list : list.reverse()
  }, [tracks, sort, asc, stats])

  const total = tracks.reduce((sum, t) => sum + t.duration, 0)

  return (
    <div className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">音乐馆</span>
          <h1>歌曲</h1>
          <p className="view-sub">
            {tracks.length} 首 · {formatTime(total, true)}
            {scanning ? ' · 正在更新' : ''}
          </p>
        </div>
        <div className="view-actions">
          <button
            className="btn primary"
            disabled={sorted.length === 0}
            onClick={() => useLibrary.getState().scan()}
          >
            <Icon name="refresh" size={15} />
            重新扫描
          </button>
          <button
            className="btn"
            disabled={sorted.length === 0}
            onClick={() => usePlayer.getState().playQueue(sorted.map((t) => t.id), 0)}
          >
            <Icon name="play" size={15} fill />
            播放全部
          </button>
          <button
            className="btn icon-only"
            title="随机播放"
            disabled={sorted.length === 0}
            onClick={() => {
              const shuffled = [...sorted].sort(() => Math.random() - 0.5)
              usePlayer.getState().playQueue(shuffled.map((t) => t.id), 0)
            }}
          >
            <Icon name="shuffle" size={16} />
          </button>
        </div>
      </header>

      <div className="filter-bar">
        <div className="segmented">
          {SORTS.map((item) => (
            <button
              key={item.key}
              className={sort === item.key ? 'active' : ''}
              onClick={() => {
                if (sort === item.key) setAsc((v) => !v)
                else {
                  setSort(item.key)
                  setAsc(item.key === 'title' || item.key === 'artist' || item.key === 'album')
                }
              }}
            >
              {item.label}
              {sort === item.key ? (
                <Icon name="chevronDown" size={11} className={asc ? 'flip' : ''} />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <TrackTable
        tracks={sorted}
        showAlbum
        showArtist
        showCover
        showPlays
        emptyText="还没有歌曲，先添加一个音乐文件夹"
      />
    </div>
  )
}
