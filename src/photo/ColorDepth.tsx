import { useEffect, useRef, useState } from 'react'
import { errorText } from '../explain'
import { type WorkProps } from '../suite/workbench'
import { deepReady, paperOf } from '../suite/paper'
import { PrintSetup, usualPrint } from './print/Setup'
import { Help, Select } from '../suite/widgets'

const depths = ['8', '16'] as const
/** How many colors the project keeps. */
export function ColorDepth({ w }: WorkProps) {
  const { s, d } = w,
    ready = deepReady(),
    deep = d.depth === 16
  return (
    <>
      <Select
        label="Color depth"
        value={deep ? '16' : '8'}
        values={ready || deep ? depths : (['8'] as const)}
        format={(v) => (v === '16' ? 'High · 16-bit' : 'Standard · 8-bit')}
        set={(v) =>
          s.update(v === '16' ? { depth: 16 } : { depth: undefined, gamut: undefined }, 'Color depth')
        }
      />
      <button
        className="s-chip"
        aria-pressed={!!d.gamut}
        disabled={!ready && !d.gamut}
        onClick={() =>
          s.update(d.gamut ? { gamut: undefined } : { depth: 16, gamut: 'display-p3' }, 'Wide color')
        }
      >
        Wide color · Display P3
      </button>
      <Help>
        {!ready
          ? 'This browser draws 8 bits a color. Use a current Chrome or Edge for more.'
          : deep
            ? 'Smooth gradients and room for strong edits. Larger pictures take more memory and draw more slowly.'
            : 'Choose 16-bit for smooth gradients and heavy color edits, or wide color for more vivid colors on screens that show them.'}
      </Help>
    </>
  )
}

export type Proofing = 'off' | 'colors' | 'marks'
/** Look at the picture as it will print. */
export function PrintColorsPanel({
  w,
  proofing,
  show,
}: WorkProps & { proofing: Proofing; show: (v: Proofing) => void }) {
  const { s, d } = w
  return (
    <>
      <button
        className="s-chip"
        aria-pressed={proofing !== 'off'}
        onClick={() => show(proofing === 'off' ? 'colors' : 'off')}
      >
        Preview print colors
      </button>
      {proofing !== 'off' && (
        <>
          <label className="s-strip">
            <input
              type="checkbox"
              checked={proofing === 'marks'}
              onChange={(e) => show(e.target.checked ? 'marks' : 'colors')}
            />
            Gray out colors that can’t print
          </label>
          <PrintSetup value={d.print || usualPrint} set={(print) => s.update({ print }, 'Print colors')} />
        </>
      )}
      <Help>The preview changes only what you see. Choose Save or share, then Print, to save a CMYK file.</Help>
    </>
  )
}
/** The picture on screen, turned into print colors while the preview is on. */
export function useProof(w: WorkProps['w'], proofing: Proofing) {
  const { d } = w,
    print = d.print || usualPrint,
    key = proofing === 'off' ? '' : [proofing, d.gamut, ...Object.values(print)].join()
  const [ready, load] = useState<{ key: string; apply: (c: HTMLCanvasElement) => HTMLCanvasElement }>()
  const last = useRef(new WeakMap<HTMLCanvasElement, { stamp: unknown; shown: HTMLCanvasElement }>())
  useEffect(() => {
    if (!key) return
    let live = true
    void (async () => {
      const { loadPress, proof, proofTable } = await import('./print/print')
      const { profile } = await loadPress(print.profile)
      if (!live) return
      const table = proofTable(profile, print, paperOf(d).space, proofing === 'marks')
      last.current = new WeakMap()
      load({ key, apply: (c) => proof(c, table) })
    })().catch((e) => live && w.s.tell(errorText(e)))
    return () => {
      live = false
    }
  }, [key])
  const on = key && ready?.key === key ? ready.apply : undefined
  return {
    /** Changes when the canvas has to be drawn again. */
    stamp: on ? key : '',
    /** `stamp` tells whether the same canvas has been drawn on since. */
    show(c: HTMLCanvasElement, stamp: unknown) {
      if (!on) return c
      const old = last.current.get(c)
      if (old && old.stamp === stamp) return old.shown
      const shown = on(c)
      last.current.set(c, { stamp, shown })
      return shown
    },
  }
}
