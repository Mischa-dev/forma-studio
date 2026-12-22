let place: HTMLElement | undefined
let timer = 0
/** Tell a screen reader what a key just did when the change is otherwise only visible. */
export function announce(text: string) {
  if (!place) {
    place = document.createElement('div')
    place.className = 'only-heard'
    place.setAttribute('aria-live', 'polite')
    document.body.append(place)
  }
  // Holding a key reports where it ends, and the same words twice are still read twice.
  place.textContent = ''
  clearTimeout(timer)
  timer = window.setTimeout(() => (place!.textContent = text), 120)
}

// Many buttons are named for what they change and show its value, such as a knob's number. The name
// is read alone, so the value is added as the button gets the keyboard.
const valued = new WeakSet<Element>()
if (typeof document !== 'undefined')
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (!(target instanceof HTMLButtonElement)) return
      if (target.hasAttribute('aria-description') && !valued.has(target)) return
      const name = target.getAttribute('aria-label')?.toLowerCase(),
        value = target.innerText.replace(/\s+/g, ' ').trim()
      if (name && value && value.length < 100 && !name.includes(value.toLowerCase())) {
        valued.add(target)
        target.setAttribute('aria-description', value)
      } else if (valued.has(target)) target.removeAttribute('aria-description')
    },
    true,
  )
