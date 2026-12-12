import { useCallback, useEffect, useRef, useState } from 'react'

export function Slider({
  value,
  onChange,
  onCommit,
  className = '',
  disabled = false,
  ariaLabel
}: {
  value: number
  onChange?: (value: number) => void
  onCommit?: (value: number) => void
  className?: string
  disabled?: boolean
  ariaLabel?: string
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [local, setLocal] = useState(value)
  const localRef = useRef(value)

  useEffect(() => {
    if (!dragging) {
      localRef.current = value
      setLocal(value)
    }
  }, [value, dragging])

  const valueFromEvent = useCallback((clientX: number): number => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  const update = useCallback(
    (clientX: number) => {
      const next = valueFromEvent(clientX)
      localRef.current = next
      setLocal(next)
      onChange?.(next)
    },
    [onChange, valueFromEvent]
  )

  const commit = useCallback(() => {
    onCommit?.(localRef.current)
  }, [onCommit])

  useEffect(() => {
    if (!dragging) return
    const move = (e: PointerEvent): void => update(e.clientX)
    const up = (): void => {
      setDragging(false)
      commit()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [dragging, update, commit])

  const percent = Math.max(0, Math.min(1, dragging ? local : value)) * 100

  return (
    <div
      ref={ref}
      className={`slider ${dragging ? 'dragging' : ''} ${disabled ? 'disabled' : ''} ${className}`}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={(e) => {
        if (disabled) return
        e.preventDefault()
        setDragging(true)
        update(e.clientX)
      }}
      onKeyDown={(e) => {
        if (disabled) return
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          const step = e.shiftKey ? 0.05 : 0.01
          const next = Math.max(0, Math.min(1, value + (e.key === 'ArrowRight' ? step : -step)))
          onChange?.(next)
          onCommit?.(next)
        }
      }}
    >
      <div className="slider-track">
        <div className="slider-fill" style={{ width: `${percent}%` }} />
        <div className="slider-knob" style={{ left: `${percent}%` }} />
      </div>
    </div>
  )
}
