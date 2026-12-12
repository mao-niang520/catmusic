import type { MouseEvent } from 'react'
import type { OnlineTrack } from '@shared/types'
import { Cover } from './Cover'
import { Icon } from './Icon'

interface OnlineRowProps {
  track: OnlineTrack
  active: boolean
  favorite: boolean
  saving: boolean
  busy?: boolean
  onPlay: () => void
  onFavorite: () => void
  onSave: () => void
  onMore: (event: MouseEvent<HTMLButtonElement>) => void
  onRemove?: () => void
}

function mmss(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const SOURCE_LABEL: Record<OnlineTrack['source'], string> = {
  qq: 'QQ',
  netease: '网易',
  migu: '咪咕',
  kuwo: '酷我',
  kugou: '酷狗'
}

export function OnlineRow({
  track,
  active,
  favorite,
  saving,
  busy,
  onPlay,
  onFavorite,
  onSave,
  onMore,
  onRemove
}: OnlineRowProps): JSX.Element {
  return (
    <div
      className={`online-row ${active ? 'active' : ''}`}
      data-source={track.source}
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onPlay()
        }
      }}
    >
      <Cover cover={track.cover} size={48} radius={12} seed={track.title} />
      <span className="online-main">
        <span className="online-title">
          {track.title}
          {track.vip && <em className="online-vip">VIP</em>}
        </span>
        <span className="online-meta">
          {track.artist}
          {track.album ? ` · ${track.album}` : ''}
        </span>
      </span>
      <span className="online-quality">
        {SOURCE_LABEL[track.source]} · {track.quality || '在线'}
      </span>
      <button
        type="button"
        className={`online-icon-btn ${favorite ? 'on' : ''}`}
        title={favorite ? '取消收藏' : '收藏'}
        aria-label={favorite ? '取消收藏' : '收藏'}
        onClick={(event) => {
          event.stopPropagation()
          onFavorite()
        }}
      >
        <Icon name="heart" size={16} fill={favorite} />
      </button>
      <button
        type="button"
        className={`online-save ${saving ? 'busy' : ''}`}
        title="保存到音乐馆"
        disabled={saving}
        onClick={(event) => {
          event.stopPropagation()
          onSave()
        }}
      >
        <Icon name={saving ? 'refresh' : 'download'} size={15} />
        <span>{saving ? '保存中' : '保存'}</span>
      </button>
      <span className="online-time">{mmss(track.duration)}</span>
      <button
        type="button"
        className="online-icon-btn more"
        title="更多"
        aria-label="更多"
        onClick={(event) => {
          event.stopPropagation()
          onMore(event)
        }}
      >
        <Icon name="more" size={16} />
      </button>
      <span className={`online-play ${active ? 'on' : ''}`}>
        <Icon name={busy ? 'refresh' : active ? 'pause' : 'play'} size={15} fill />
      </span>
      {onRemove && (
        <button
          type="button"
          className="online-icon-btn remove"
          title="从歌单移除"
          aria-label="从歌单移除"
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  )
}
