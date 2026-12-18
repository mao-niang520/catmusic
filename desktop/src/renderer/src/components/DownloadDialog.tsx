import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { OnlineDownloadOption, OnlineDownloadResult, OnlineTrack } from '@shared/types'
import { formatBytes } from '../lib/format'
import { Cover } from './Cover'
import { Icon } from './Icon'

interface Props {
  open: boolean
  track: OnlineTrack | null
  onClose: () => void
  onDone: (result: OnlineDownloadResult, track: OnlineTrack) => void
}

function messageOf(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  return raw.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '')
}

export function DownloadDialog({ open, track, onClose, onDone }: Props): JSX.Element | null {
  const [options, setOptions] = useState<OnlineDownloadOption[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [serial, setSerial] = useState(0)
  const trackKey = track ? `${track.source}:${track.id}:${track.mediaMid ?? ''}` : ''

  useEffect(() => {
    if (!open || !track) return
    let cancelled = false
    setOptions([])
    setSelectedId('')
    setError('')
    setDownloading(false)
    setLoading(true)
    window.catmusic
      .downloadOptions(track)
      .then((list) => {
        if (cancelled) return
        setOptions(list)
        const preferred = list.find((item) => item.label === '高品') ?? list[0]
        setSelectedId(preferred?.id ?? '')
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(messageOf(err) || '查询可用音质失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, trackKey, serial])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !downloading) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, downloading, onClose])

  if (!open || !track) return null

  const selected = options.find((item) => item.id === selectedId)
  const selectedSize = selected && selected.size !== null ? formatBytes(selected.size) : ''

  async function handleDownload(): Promise<void> {
    if (!track || !selected || downloading) return
    setDownloading(true)
    setError('')
    try {
      const result = await window.catmusic.downloadOnline(track, selected.id)
      onDone(result, track)
      onClose()
    } catch (err) {
      setError(messageOf(err) || '下载失败，换一个音质或版本试试')
    } finally {
      setDownloading(false)
    }
  }

  return createPortal(
    <div
      className="dl-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="选择下载音质"
      onClick={(event) => {
        if (event.target === event.currentTarget && !downloading) onClose()
      }}
    >
      <div className="dl-card">
        <button
          className="dl-close"
          onClick={onClose}
          aria-label="关闭"
          disabled={downloading}
        >
          <Icon name="close" size={16} />
        </button>
        <div className="dl-eyebrow">下载音乐</div>
        <h2>选择音质</h2>
        <p className="dl-sub">同一首歌的清晰度不同，文件大小也不同。</p>

        <div className="dl-track">
          <Cover cover={track.cover} size={52} radius={14} seed={track.id} />
          <div className="dl-track-copy">
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
          </div>
        </div>

        <div className="dl-label-row">
          <span>可用音质</span>
          <span>大小按实际文件计算</span>
        </div>

        {loading ? (
          <div className="dl-loading">
            <span className="auth-spinner" />
            <p>正在查询可用音质和文件大小…</p>
          </div>
        ) : null}

        {!loading && options.length === 0 ? (
          <div className="dl-error-box">
            <p>{error || '这首歌暂时没有可下载的音质。'}</p>
            <button className="btn" onClick={() => setSerial((value) => value + 1)}>
              <Icon name="refresh" size={14} />
              重新查询
            </button>
          </div>
        ) : null}

        {!loading && options.length > 0 ? (
          <>
            <div className="dl-options" role="radiogroup" aria-label="下载音质">
              {options.map((option) => {
                const active = option.id === selectedId
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`dl-option ${active ? 'active' : ''}`}
                    disabled={downloading}
                    onClick={() => setSelectedId(option.id)}
                  >
                    <span className="dl-radio" aria-hidden="true" />
                    <span className="dl-option-copy">
                      <span className="dl-option-name">
                        {option.label}
                        {option.label === '高品' ? <em className="dl-badge">推荐</em> : null}
                      </span>
                      <span className="dl-option-note">{option.note}</span>
                    </span>
                    <span className="dl-size">
                      {option.size !== null ? formatBytes(option.size) : '大小未知'}
                    </span>
                  </button>
                )
              })}
            </div>

            {error ? <div className="dl-error">{error}</div> : null}

            <div className="dl-foot">
              <p className="dl-hint">保存时自动写入歌词与封面。无损音质文件较大，请留意剩余磁盘空间。</p>
              <div className="dl-actions">
                <button className="btn ghost" onClick={onClose} disabled={downloading}>
                  取消
                </button>
                <button
                  className="btn primary"
                  onClick={() => void handleDownload()}
                  disabled={downloading || !selected}
                >
                  <Icon name={downloading ? 'refresh' : 'download'} size={15} />
                  {downloading ? '下载中…' : `下载${selectedSize ? ` · ${selectedSize}` : ''}`}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
