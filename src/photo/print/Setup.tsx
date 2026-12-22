import { type PrintColors, printIntents, printProfiles } from '../../suite/model'
import { Help, Select } from '../../suite/widgets'

export const usualPrint: PrintColors = { profile: 'fogra39', intent: 'relative' }
export const pressNames: Record<PrintColors['profile'], string> = {
  fogra39: 'Coated FOGRA39 · Europe',
  gracol: 'GRACoL 2006 · North America',
  swop: 'SWOP 2006 · US magazines',
}
/** Which printer and paper the colors are made for. */
export function PrintSetup({ value, set }: { value: PrintColors; set: (v: PrintColors) => void }) {
  return (
    <>
      <Select
        label="Printer and paper"
        value={value.profile}
        values={printProfiles}
        format={(v) => pressNames[v]}
        set={(profile) => set({ ...value, profile })}
      />
      <Select
        label="Colors ink can’t reach"
        value={value.intent}
        values={printIntents}
        format={(v) => (v === 'relative' ? 'Closest match' : 'Soften all to fit')}
        set={(intent) => set({ ...value, intent })}
      />
      <label className="s-strip">
        <input
          type="checkbox"
          checked={!!value.plainBlack}
          onChange={(e) => set({ ...value, plainBlack: e.target.checked || undefined })}
        />
        Print grays with black ink only
      </label>
      <Help>
        Ask your print shop which profile it wants. Black ink alone keeps small text sharp. Leave it off for
        photos, which look richer with all four inks.
      </Help>
    </>
  )
}
