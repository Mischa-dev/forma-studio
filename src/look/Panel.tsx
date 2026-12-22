import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { Palette } from '../Landing'
import { Modal } from '../suite/widgets'
import { setLook, sizes, themes, useLook, type Theme } from './look'
import { roomFor } from './size'
import '../suite/workspace.css'
import './look.css'

const icons: Record<Theme, LucideIcon> = { Dark: Moon, Light: Sun, 'Match device': Monitor }
export default function LookPanel({ close }: { close: () => void }) {
  const look = useLook()
  return (
    <Modal title="Appearance and size" close={close} width={430} cls="look">
      <h3 id="look-theme">Theme</h3>
      <div className="look-themes" role="group" aria-labelledby="look-theme">
        {themes.map((theme) => {
          const Icon = icons[theme]
          return (
            <button
              type="button"
              key={theme}
              aria-pressed={look.theme === theme}
              onClick={() => setLook({ theme })}
            >
              <Icon size={20} />
              {theme}
            </button>
          )
        })}
      </div>
      <h3 id="look-size">Interface size</h3>
      <div className="look-sizes" role="group" aria-labelledby="look-size">
        {sizes.map((size) => (
          <button
            type="button"
            key={size}
            aria-label={size + '%'}
            aria-pressed={look.size === size}
            disabled={size > 100 && !roomFor(size / 100)}
            onClick={() => setLook({ size })}
          >
            {size}%
          </button>
        ))}
      </div>
      <p className="s-help">Makes every button, panel and word larger or smaller. Your work keeps its own zoom.</p>
      <h3>Accent color</h3>
      <Palette />
      <p className="s-help">These choices stay on this device and apply to all of Forma.</p>
    </Modal>
  )
}
