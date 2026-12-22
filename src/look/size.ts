// Makes the whole interface larger or smaller, the way a browser's own zoom does.
//
// CSS zoom scales what is drawn, but the browser keeps reporting pointer positions and boxes in
// window pixels while styles are in enlarged ones. Every editor compares the two, so this module
// reports all of them in the same enlarged pixels. At 100% nothing is replaced.
let ratio = 1
/** Window pixels in one interface pixel. */
export const uiSize = () => ratio
/** The narrowest window the workspaces are laid out for. */
const narrowest = 320

type Getter = () => number
const getter = (target: object, name: string) => Object.getOwnPropertyDescriptor(target, name)!.get as Getter
let realWidth: Getter = () => window.innerWidth
let ready = false
const scaledRect = (r: DOMRect, k: number) => new DOMRect(r.x / k, r.y / k, r.width / k, r.height / k)

function install() {
  ready = true
  const replace = (target: object, name: string, read: (real: Getter, self: unknown) => number) => {
    const real = getter(target, name)
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get() {
        return read(real, this)
      },
    })
    return real
  }
  const shrink = (real: Getter, self: unknown) => real.call(self) / ratio
  realWidth = replace(window, 'innerWidth', shrink).bind(window)
  replace(window, 'innerHeight', shrink)
  // Canvases ask for this to stay sharp.
  replace(window, 'devicePixelRatio', (real, self) => real.call(self) * ratio)
  for (const name of ['clientX', 'clientY', 'x', 'y', 'pageX', 'pageY', 'movementX', 'movementY'])
    replace(MouseEvent.prototype, name, shrink)
  if (typeof Touch === 'function')
    for (const name of ['clientX', 'clientY', 'pageX', 'pageY']) replace(Touch.prototype, name, shrink)

  // Some browsers already report boxes in enlarged pixels. Measure once to find out.
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;width:100px;height:1px;zoom:2'
  document.body.append(probe)
  const scaled = probe.getBoundingClientRect().width > 150
  probe.remove()
  if (scaled)
    for (const type of [Element, Range]) {
      const box = type.prototype.getBoundingClientRect,
        boxes = type.prototype.getClientRects
      type.prototype.getBoundingClientRect = function () {
        return scaledRect(box.call(this), ratio)
      }
      type.prototype.getClientRects = function () {
        const list = Array.from(boxes.call(this), (r) => scaledRect(r, ratio))
        return Object.assign(list, { item: (i: number) => list[i] ?? null }) as unknown as DOMRectList
      }
    }
  const at = Document.prototype.elementFromPoint,
    all = Document.prototype.elementsFromPoint
  Document.prototype.elementFromPoint = function (x, y) {
    return at.call(this, x * ratio, y * ratio)
  }
  Document.prototype.elementsFromPoint = function (x, y) {
    return all.call(this, x * ratio, y * ratio)
  }
  const matrix = SVGGraphicsElement.prototype.getScreenCTM
  SVGGraphicsElement.prototype.getScreenCTM = function () {
    const m = matrix.call(this)
    return m && new DOMMatrix().scale(1 / ratio).multiply(m)
  }
  const query = window.matchMedia
  window.matchMedia = (text) => query.call(window, scaledQuery(text))

  // Styles that load later, such as a workspace opened for the first time.
  document.addEventListener('load', (e) => e.target instanceof HTMLLinkElement && fitSheets(), true)
}
const scaledQuery = (text: string) =>
  text.replace(/(\d*\.?\d+)px/g, (_, n) => Math.round(+n * ratio * 100) / 100 + 'px')

// Layouts that change with the window's width follow the enlarged width.
const original = new WeakMap<CSSMediaRule, string>()
function fitRules(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const text = original.get(rule) ?? rule.media.mediaText
      original.set(rule, text)
      if (/px/.test(text)) {
        const next = scaledQuery(text)
        if (rule.media.mediaText !== next) rule.media.mediaText = next
      }
    }
    if ('cssRules' in rule && !(rule instanceof CSSStyleRule)) fitRules(rule.cssRules as CSSRuleList)
  }
}
function fitSheets() {
  for (const sheet of document.styleSheets) {
    try {
      fitRules(sheet.cssRules)
    } catch {
      // A stylesheet from an extension can't be read.
    }
  }
}

let wanted = 1
/** The largest size that still leaves room for the layout in this window. */
export const roomFor = (size: number) => realWidth() / size >= narrowest
function apply() {
  const next = wanted > 1 ? Math.max(1, Math.min(wanted, realWidth() / narrowest)) : wanted
  if (next === ratio) return
  if (!ready) install()
  ratio = next
  const root = document.documentElement
  root.style.setProperty('zoom', ratio === 1 ? null : String(ratio))
  root.style.setProperty('--ui-size', String(ratio))
  fitSheets()
}
export function setSize(size: number) {
  wanted = size
  const before = ratio
  apply()
  // Everything that measures itself against the window does it again.
  if (ratio !== before) window.dispatchEvent(new Event('resize'))
}
// First in line, so later listeners already see the new measurements.
window.addEventListener('resize', apply)
