import { useEffect, useRef, useState } from 'react'
import { Icon, LogoMark } from './Icon'
import { navigate } from '../lib/router'

export function TitleBar({
  search,
  onSearch
}: {
  search: string
  onSearch: (value: string) => void
}): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.catmusic.window.isMaximized().then(setMaximized)
    return window.catmusic.window.onMaximized(setMaximized)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className="titlebar">
      <button className="tb-brand" onClick={() => navigate('home')} title="Cat Music">
        <span className="tb-logo">
          <LogoMark size={26} />
        </span>
        <span className="tb-name">CAT MUSIC</span>
        <span className="tb-tag">DESKTOP</span>
      </button>

      <div className="tb-search">
        <Icon name="search" size={15} />
        <input
          ref={inputRef}
          value={search}
          spellCheck={false}
          placeholder="搜索歌曲、专辑、歌手"
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onSearch('')
              e.currentTarget.blur()
            }
          }}
        />
        {search ? (
          <button className="tb-search-clear" onClick={() => onSearch('')} aria-label="清空搜索">
            <Icon name="close" size={13} />
          </button>
        ) : (
          <kbd className="tb-kbd">Ctrl K</kbd>
        )}
      </div>

      <div className="tb-drag" />

      <div className="tb-controls">
        <button className="tb-btn" onClick={() => window.catmusic.window.minimize()} aria-label="最小化">
          <Icon name="minimize" size={15} />
        </button>
        <button
          className="tb-btn"
          onClick={() => window.catmusic.window.toggleMaximize()}
          aria-label={maximized ? '还原' : '最大化'}
        >
          <Icon name={maximized ? 'collapse' : 'maximize'} size={13} />
        </button>
        <button className="tb-btn close" onClick={() => window.catmusic.window.close()} aria-label="关闭">
          <Icon name="close" size={15} />
        </button>
      </div>
    </header>
  )
}
