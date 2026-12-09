import { useEffect, useId, useState, type ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'

export function IconButton({
  icon: Icon,
  label,
  active = false,
  onClick,
  className = '',
  disabled = false,
}: {
  icon: LucideIcon
  label: string
  active?: boolean
  onClick: () => void
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={`icon-button ${active ? 'is-active' : ''} ${className}`}
    >
      <Icon size={16} strokeWidth={1.7} />
    </button>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  unit = 'мм',
  min,
  max,
  step = 1,
  ariaLabel,
  compact = false,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  unit?: string
  min?: number
  max?: number
  step?: number
  ariaLabel?: string
  compact?: boolean
}) {
  const id = useId()
  const formatted = Number(value.toFixed(3)).toString()
  const [draft, setDraft] = useState(formatted)
  useEffect(() => setDraft(formatted), [formatted])
  const commit = () => {
    if (draft === formatted) return
    const parsed = Number(draft.replace(',', '.'))
    if (draft.trim() && Number.isFinite(parsed)) {
      const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed))
      onChange(next)
      setDraft(Number(next.toFixed(3)).toString())
    } else setDraft(formatted)
  }
  return (
    <div className={`number-field ${compact ? 'compact-field' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="input-with-unit">
        <input
          id={id}
          type="number"
          aria-label={ariaLabel ?? label}
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              setDraft(formatted)
              event.currentTarget.blur()
            }
          }}
        />
        <span>{unit}</span>
      </div>
    </div>
  )
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className="select-field">
      <label htmlFor={id}>{label}</label>
      <div className="select-wrap">
        <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} />
      </div>
    </div>
  )
}

export function Toggle({
  label,
  checked,
  onChange,
  description,
}: {
  label: string
  checked: boolean
  onChange: () => void
  description?: string
}) {
  return (
    <label className="toggle-row">
      <span>
        {label}
        {description ? <small>{description}</small> : null}
      </span>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="toggle-track" aria-hidden="true">
        <span />
      </span>
    </label>
  )
}

export function PanelSection({
  title,
  children,
  badge,
  defaultOpen = true,
}: {
  title: string
  children: ReactNode
  badge?: ReactNode
  defaultOpen?: boolean
}) {
  return (
    <details className="panel-section" open={defaultOpen}>
      <summary>
        <span>{title}</span>
        {badge ? <span className="section-badge">{badge}</span> : null}
        <ChevronDown size={14} />
      </summary>
      <div className="section-content">{children}</div>
    </details>
  )
}

export const mm = (value: number) => Math.round(value * 1000)
export const metres = (value: number) => value / 1000
export const dimension = (value: number) =>
  (value * 1000).toLocaleString('ru-RU', { maximumFractionDigits: 0 })

export function NullableNumberField({
  label,
  value,
  onChange,
  unit = 'мм',
  min,
  max,
  step = 1,
  ariaLabel,
  compact = false,
}: {
  label: string
  value: number | null
  onChange: (value: number | null) => void
  unit?: string
  min?: number
  max?: number
  step?: number
  ariaLabel?: string
  compact?: boolean
}) {
  const id = useId()
  const formatted = value === null ? '' : Number(value.toFixed(5)).toString()
  const [draft, setDraft] = useState(formatted)
  useEffect(() => setDraft(formatted), [formatted])
  const commit = () => {
    if (!draft.trim()) {
      onChange(null)
      return
    }
    const parsed = Number(draft.replace(',', '.'))
    if (Number.isFinite(parsed))
      onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed)))
    setDraft(formatted)
  }
  return (
    <div className={`number-field ${compact ? 'compact-field' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="input-with-unit">
        <input
          id={id}
          type="number"
          aria-label={ariaLabel ?? label}
          placeholder="Неизвестно"
          value={draft}
          min={min}
          max={max}
          step={step}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              setDraft(formatted)
              event.currentTarget.blur()
            }
          }}
        />
        <span>{unit}</span>
      </div>
    </div>
  )
}
export function TextField({
  label,
  value,
  onChange,
  ariaLabel,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
}) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <label className="text-field" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        aria-label={ariaLabel ?? label}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          onChange(draft)
          setDraft(value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(value)
            event.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}
export function CapabilityField({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean | null
  onChange: (value: boolean | null) => void
}) {
  return (
    <SelectField
      label={label}
      value={value === null ? 'unknown' : value ? 'yes' : 'no'}
      onChange={(next) => onChange(next === 'unknown' ? null : next === 'yes')}
      options={[
        { value: 'unknown', label: 'Неизвестно' },
        { value: 'yes', label: 'Поддерживается' },
        { value: 'no', label: 'Не поддерживается' },
      ]}
    />
  )
}
