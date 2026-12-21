import './fader.css'
export function Pan({
  value,
  set,
  label = 'Channel pan',
}: {
  label?: string
  value: number
  set: (v: number) => void
}) {
  const amount = Math.round(value * 100)
  return (
    <div className="cs-pan" title="Drag pan · Double-click to center" onDoubleClick={() => set(0)}>
      <div>
        <i style={{ left: Math.min(50, 50 + value * 50) + '%', width: Math.abs(value * 50) + '%' }} />
        <b style={{ left: 50 + value * 50 + '%' }} />
      </div>
      <span>{amount ? (amount > 0 ? 'R' : 'L') + Math.abs(amount) : 'C'}</span>
      <input
        type="range"
        min={-1}
        max={1}
        step={0.01}
        value={value}
        aria-label={label}
        onChange={(e) => set(+e.target.value)}
      />
    </div>
  )
}
export function Fader({
  label,
  display,
  maxDb = 0,
  value,
  set,
}: {
  label: string
  display: string
  maxDb?: number
  value: number
  set: (value: number, reset?: boolean) => void
}) {
  const position = Math.max(0, Math.min(1, (60 + 20 * Math.log10(Math.max(value, 1e-4))) / (60 + maxDb)))
  return (
    <div className="cs-slider">
      <i />
      <b style={{ bottom: position * 100 + '%' }} />
      <input
        type="range"
        min={0}
        max={1}
        step={0.001}
        aria-label={label}
        aria-valuetext={display}
        value={position}
        title={display + ' · Double-click or Alt-click for unity'}
        onPointerDown={(e) => {
          if (!e.altKey) return
          e.preventDefault()
          set(1, true)
        }}
        onDoubleClick={() => set(1, true)}
        onChange={(e) => set(+e.target.value ? 10 ** ((+e.target.value * (60 + maxDb) - 60) / 20) : 0)}
      />
    </div>
  )
}
