import { themed } from '../look/look'
import { useEffect, useRef } from 'react'
import './stereo.css'
const trace = (n: number) => (n >= 1e-4 ? (20 * Math.log10(n)).toFixed(1) : '−∞')

export function fit(el: HTMLCanvasElement) {
  const r = Math.min(2, devicePixelRatio || 1)
  const w = el.clientWidth,
    h = el.clientHeight
  if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
    el.width = Math.round(w * r)
    el.height = Math.round(h * r)
  }
  const g = el.getContext('2d')!
  g.setTransform(r, 0, 0, r, 0, 0)
  return { g, w, h }
}
type Output = { stereoScope: () => readonly AnalyserNode[] | undefined; readonly masterReduction: number }
export function Stereo({
  clean,
  engine,
  label = 'Glue GR · dB',
}: {
  clean: boolean
  engine: Output
  label?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const cells = el.parentElement!.querySelectorAll('output')
    let left = new Float32Array(2048),
      right = new Float32Array(2048)
    let handle = 0,
      stamp = -1,
      peak = 0,
      rms = 0,
      corr = 0
    function paint(now: number) {
      handle = requestAnimationFrame(paint)
      if (now - stamp < 40) return
      stamp = now
      const { g, w, h } = fit(el)
      if (!w || !h) return
      const channels = engine.stereoScope()
      if (channels?.length === 2) {
        const n = channels[0].fftSize
        if (left.length !== n) {
          left = new Float32Array(n)
          right = new Float32Array(n)
        }
        channels[0].getFloatTimeDomainData(left)
        channels[1].getFloatTimeDomainData(right)
      } else {
        left.fill(0)
        right.fill(0)
      }
      g.fillStyle = '#111317b8'
      g.fillRect(0, 0, w, h)
      const r = Math.min(w, h) * 0.43,
        cx = w / 2,
        cy = h / 2
      g.beginPath()
      g.arc(cx, cy, r, 0, 2 * Math.PI)
      for (let j = 0; j < 4; j++) {
        const a = (j / 4 + 0.125) * 2 * Math.PI
        g.moveTo(cx, cy)
        g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
      }
      g.strokeStyle = '#3e444e'
      g.stroke()
      let m = 0,
        ll = 0,
        rr = 0,
        lr = 0
      g.beginPath()
      for (let n = 0; n < left.length; n++) {
        const l = left[n],
          r = right[n]
        m = Math.max(m, Math.abs(l), Math.abs(r))
        ll += l * l
        rr += r * r
        lr += l * r
      }
      peak = Math.max(m, 0.94 * peak)
      const factor = r / Math.max(0.15, peak * 1.8)
      for (let n = 0; n < left.length; n += 3)
        g.lineTo(cx + factor * (right[n] - left[n]), cy - factor * (right[n] + left[n]))
      g.strokeStyle = '#adfe9980'
      g.lineWidth = 0.72
      g.stroke()
      rms = 0.8 * rms + 0.2 * Math.sqrt((ll + rr) / (2 * left.length))
      corr = 0.75 * corr + (0.25 * lr) / Math.max(1e-8, Math.sqrt(ll * rr))
      cells[0].textContent = trace(peak)
      cells[0].style.color = peak >= 1 ? themed('#ff866b') : ''
      cells[1].textContent = trace(rms)
      cells[2].textContent = corr.toFixed(2)
      cells[3].textContent = clean ? 'Off' : engine.masterReduction.toFixed(1)
    }
    handle = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(handle)
  }, [clean, engine])
  return (
    <div className="eq-stereo">
      <div>
        MASTER <span>L / R</span>
      </div>
      <canvas ref={ref} aria-label="Stereo phase scope" />
      {['Peak dBFS', 'RMS dBFS', 'Correlation', label].map((v) => (
        <div key={v}>
          {v}
          <output>–</output>
        </div>
      ))}
    </div>
  )
}
