import { useMemo, useState } from 'react'
import { Icon } from './Icon'
import { Cover } from './Cover'
import { Slider } from './Slider'
import { formatTime } from '../lib/format'
import { usePlayer } from '../state/player'
import { useLibrary, getTrack } from '../state/library'
import { navigate } from '../lib/router'

export function PlayerBar(): JSX.Element {
  const currentId = usePlayer((s) => s.currentId)
  const playing = usePlayer((s) => s.playing)
  const buffering = usePlayer((s) => s.buffering)
  const position = usePlayer((s) => s.position)
  const duration = usePlayer((s) => s.duration)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const favorites = useLibrary((s) => s.favorites)
  const onlineFavorites = useLibrary((s) => s.onlineFavorites)
  const tracks = useLibrary((s) => s.tracks)
  const [preview, setPreview] = useState<number | null>(null)

  const track = useMemo(() => {
    if (!currentId) return undefined
    return tracks.find((t) => t.id === currentId) ?? getTrack(currentId)
  }, [currentId, tracks])
  const liked = track?.online
    ? onlineFavorites.some((item) => item.source === track.online?.source && item.id === track.online?.id)
    : currentId
      ? favorites.includes(currentId)
      : false
  const displayPosition = preview ?? position
  const progress = duration > 0 ? displayPosition / duration : 0

  return (
    <footer className={`playerbar ${currentId ? 'has-track' : ''}`}>
      <div className="pb-left">
        <button
          className="pb-cover"
          onClick={() => currentId && navigate('player')}
          aria-label="打开播放页"
        >
          <Cover cover={track?.cover} size={54} radius={12} seed={currentId ?? 'empty'} />
          <span className="pb-cover-hover">
            <Icon name="expand" size={16} />
          </span>
        </button>
        <div className="pb-meta">
          <div className="pb-title">{track?.title ?? '未在播放'}</div>
          <div className="pb-artist">{track ? track.artist : '选一首歌，让房间有声音'}</div>
        </div>
        {track ? (
          <button
            className={`icon-btn heart ${liked ? 'liked' : ''}`}
            onClick={() => useLibrary.getState().toggleFavorite(track.id)}
            aria-label="喜欢"
          >
            <Icon name="heart" size={17} fill={liked} />
          </button>
        ) : null}
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button
            className={`icon-btn ${shuffle ? 'on' : ''}`}
            onClick={() => usePlayer.getState().toggleShuffle()}
            title="随机播放"
          >
            <Icon name="shuffle" size={16} />
          </button>
          <button className="icon-btn" onClick={() => usePlayer.getState().prev()} title="上一首">
            <Icon name="prev" size={17} fill />
          </button>
          <button
            className="pb-play"
            disabled={!currentId}
            onClick={() => usePlayer.getState().toggle()}
            aria-label={playing ? '暂停' : '播放'}
          >
            {buffering && playing ? (
              <span className="pb-spinner" />
            ) : (
              <Icon name={playing ? 'pause' : 'play'} size={19} fill />
            )}
          </button>
          <button className="icon-btn" onClick={() => usePlayer.getState().next()} title="下一首">
            <Icon name="next" size={17} fill />
          </button>
          <button
            className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`}
            onClick={() => usePlayer.getState().cycleRepeat()}
            title={repeat === 'one' ? '单曲循环' : repeat === 'all' ? '列表循环' : '循环关闭'}
          >
            <Icon name={repeat === 'one' ? 'repeat1' : 'repeat'} size={16} />
          </button>
        </div>
        <div className="pb-seek">
          <span className="pb-time">{formatTime(displayPosition)}</span>
          <Slider
            className="seek"
            value={progress}
            disabled={!currentId || duration <= 0}
            onChange={(v) => setPreview(v * duration)}
            onCommit={(v) => {
              usePlayer.getState().seek(v * duration)
              setPreview(null)
            }}
            ariaLabel="播放进度"
          />
          <span className="pb-time">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="pb-right">
        <button
          className="icon-btn"
          onClick={() => currentId && navigate('player')}
          title="歌词"
          disabled={!currentId}
        >
          <Icon name="lyrics" size={17} />
        </button>
        <button
          className="icon-btn"
          onClick={() => usePlayer.getState().toggleMute()}
          title={muted ? '取消静音' : '静音'}
        >
          <Icon name={muted || volume === 0 ? 'volumeX' : 'volume'} size={17} />
        </button>
        <Slider
          className="volume"
          value={muted ? 0 : volume}
          onChange={(v) => usePlayer.getState().setVolume(v)}
          ariaLabel="音量"
        />
        <button
          className="icon-btn expand"
          onClick={() => currentId && navigate('player')}
          title="展开播放页"
          disabled={!currentId}
        >
          <Icon name="expand" size={16} />
        </button>
      </div>
    </footer>
  )
}
