import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useUI } from '../state/ui'
import { Icon } from './Icon'

export function Overlays(): JSX.Element {
  return (
    <>
      <MenuHost />
      <PromptHost />
      <ConfirmHost />
    </>
  )
}

function MenuHost(): JSX.Element | null {
  const menu = useUI((s) => s.menu)
  const close = useUI((s) => s.closeMenu)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0, ready: false })

  useLayoutEffect(() => {
    if (!menu) return
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const pad = 8
    setPos({
      left: Math.min(menu.x, window.innerWidth - width - pad),
      top: Math.min(menu.y, window.innerHeight - height - pad),
      ready: true
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [menu, close])

  if (!menu) return null
  return (
    <div
      ref={ref}
      className="menu glass"
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
      role="menu"
    >
      {menu.items.map((item, i) =>
        item.separator ? (
          <div key={i} className="menu-sep" />
        ) : item.heading ? (
          <div key={i} className="menu-heading">
            {item.label}
          </div>
        ) : (
          <button
            key={i}
            className={`menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}`}
            onClick={() => {
              if (item.disabled) return
              close()
              item.onSelect?.()
            }}
            role="menuitem"
          >
            <span className="menu-icon">{item.icon ? <Icon name={item.icon} size={15} /> : null}</span>
            <span className="menu-label">{item.label}</span>
            {item.checked ? <Icon name="check" size={14} className="menu-check" /> : null}
          </button>
        )
      )}
    </div>
  )
}

function PromptHost(): JSX.Element | null {
  const config = useUI((s) => s.prompt)
  const close = useUI((s) => s.closePrompt)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (config) {
      setValue(config.initial ?? '')
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [config])

  if (!config) return null

  const submit = (): void => {
    const trimmed = value.trim()
    if (!trimmed) return
    close()
    config.onSubmit(trimmed)
  }

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <form
        className="modal glass"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <h3>{config.title}</h3>
        {config.label ? <label className="modal-label">{config.label}</label> : null}
        {config.multiline ? (
          <textarea
            autoFocus
            className="modal-input"
            placeholder={config.placeholder}
            value={value}
            rows={4}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : (
          <input
            ref={inputRef}
            className="modal-input"
            placeholder={config.placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={!value.trim()}>
            {config.confirmLabel ?? '确定'}
          </button>
        </div>
      </form>
    </div>
  )
}

function ConfirmHost(): JSX.Element | null {
  const config = useUI((s) => s.confirm)
  const close = useUI((s) => s.closeConfirm)
  if (!config) return null
  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div className="modal glass" onMouseDown={(e) => e.stopPropagation()}>
        <h3>{config.title}</h3>
        <p className="modal-message">{config.message}</p>
        <div className="modal-actions">
          <button className="btn ghost" onClick={close}>
            取消
          </button>
          <button
            className={`btn ${config.danger ? 'danger' : 'primary'}`}
            onClick={() => {
              close()
              config.onConfirm()
            }}
          >
            {config.confirmLabel ?? '确定'}
          </button>
        </div>
      </div>
    </div>
  )
}
