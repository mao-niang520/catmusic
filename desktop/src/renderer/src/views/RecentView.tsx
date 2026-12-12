import { useMemo } from 'react'
import { useLibrary } from '../state/library'
import { TrackTable } from '../components/TrackTable'
import { Icon } from '../components/Icon'

export function RecentView(): JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const recent = useLibrary((s) => s.recent)

  const groups = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]))
    const buckets = new Map<string, typeof tracks>()
    for (const entry of recent) {
      const track = map.get(entry.trackId)
      if (!track) continue
      const date = new Date(entry.at)
      const today = new Date()
      const yesterday = new Date()
      yesterday.setDate(today.getDate() - 1)
      const label =
        date.toDateString() === today.toDateString()
          ? '今天'
          : date.toDateString() === yesterday.toDateString()
            ? '昨天'
            : `${date.getMonth() + 1} 月 ${date.getDate()} 日`
      const list = buckets.get(label) ?? []
      list.push(track)
      buckets.set(label, list)
    }
    return [...buckets.entries()]
  }, [recent, tracks])

  return (
    <div className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">足迹</span>
          <h1>最近播放</h1>
          <p className="view-sub">{recent.length} 条记录，按时间倒序</p>
        </div>
      </header>

      {groups.length === 0 ? (
        <div className="table-empty">
          <div className="table-empty-icon">
            <Icon name="clock" size={22} />
          </div>
          <p>还没有播放记录，听一首歌吧</p>
        </div>
      ) : (
        <div className="recent-groups">
          {groups.map(([label, list]) => (
            <section key={label} className="recent-group">
              <div className="recent-label">
                <h2>{label}</h2>
                <span>{list.length} 首</span>
              </div>
              <TrackTable
                tracks={list}
                showAlbum
                showArtist
                showCover
                showPlays={false}
                showIndex={false}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
