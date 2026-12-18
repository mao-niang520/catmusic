import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AuthAccount, AuthQrStart, AuthSource } from '@shared/types'
import { Icon } from '../components/Icon'

const SOURCE_LABELS: Record<AuthSource, string> = {
  netease: '网易云音乐',
  qq: 'QQ 音乐'
}

interface Props {
  open: boolean
  source: AuthSource
  onClose: () => void
  onSuccess: (account: AuthAccount) => void
}

export function AuthDialog({ open, source: initialSource, onClose, onSuccess }: Props): JSX.Element | null {
  const [source, setSource] = useState<AuthSource>(initialSource)
  const [session, setSession] = useState<AuthQrStart | null>(null)
  const [status, setStatus] = useState('正在获取二维码…')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [serial, setSerial] = useState(0)
  const done = useRef(false)

  useEffect(() => {
    if (!open) return
    setSource(initialSource)
  }, [open, initialSource])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    done.current = false
    setSession(null)
    setError('')
    setStatus('正在获取二维码…')
    setLoading(true)
    window.catmusic
      .startAuth(source)
      .then((next) => {
        if (cancelled) return
        setSession(next)
        setStatus('打开手机 App，扫一扫上面的二维码')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : '二维码获取失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, source, serial])

  useEffect(() => {
    if (!open || !session || done.current) return
    let cancelled = false
    const timer = window.setInterval(() => {
      if (cancelled || done.current) return
      window.catmusic
        .pollAuth(source, session.sessionId)
        .then((result) => {
          if (cancelled || done.current) return
          setStatus(result.message)
          if (result.status === 'success' && result.account) {
            done.current = true
            window.clearInterval(timer)
            onSuccess(result.account)
            return
          }
          if (result.status === 'expired' || result.status === 'refused' || result.status === 'error') {
            done.current = true
            window.clearInterval(timer)
            if (result.status === 'error') setError(result.message)
          }
        })
        .catch(() => {
          // 单次轮询失败不打断整个登录流程
        })
    }, 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [open, session, source, onSuccess])

  if (!open) return null

  return createPortal(
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="登录音乐账号"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="auth-card">
        <button className="auth-close" onClick={onClose} aria-label="关闭">
          <Icon name="close" size={16} />
        </button>
        <div className="auth-eyebrow">账号登录</div>
        <h2>登录你的音乐账号</h2>
        <p className="auth-sub">登录后可以读取自己的歌单，并在音质允许时播放会员歌曲。</p>

        <div className="auth-tabs" role="tablist" aria-label="选择登录平台">
          {(['netease', 'qq'] as AuthSource[]).map((item) => (
            <button
              key={item}
              role="tab"
              aria-selected={source === item}
              className={source === item ? 'active' : ''}
              onClick={() => {
                if (source === item) return
                setSource(item)
                setSession(null)
                setStatus('正在获取二维码…')
                setError('')
              }}
            >
              {SOURCE_LABELS[item]}
            </button>
          ))}
        </div>

        <div className="auth-qr">
          {session?.qrSvg ? (
            <div className="auth-qr-svg" dangerouslySetInnerHTML={{ __html: session.qrSvg }} />
          ) : session?.qrImage ? (
            <img src={session.qrImage} alt={`${SOURCE_LABELS[source]}登录二维码`} />
          ) : (
            <div className="auth-qr-loading">
              <span className="auth-spinner" />
              {loading ? '正在生成二维码' : '二维码加载失败'}
            </div>
          )}
        </div>

        <div className={`auth-status ${error ? 'error' : ''}`}>{error || status}</div>

        <div className="auth-actions">
          <button
            className="btn"
            onClick={() => {
              setSession(null)
              setStatus('正在获取二维码…')
              setError('')
              setSerial((value) => value + 1)
            }}
          >
            <Icon name="refresh" size={14} />
            刷新二维码
          </button>
          <span>二维码 5 分钟内有效</span>
        </div>
      </div>
    </div>,
    document.body
  )
}
