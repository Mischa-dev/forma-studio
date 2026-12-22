import { bothThemes, isOwnFill } from '../src/look/light.ts'

type Declaration = {
  prop: string
  value: string
  cloneBefore: (change: { prop: string; value: string }) => unknown
  parent?: { some: (test: (node: object) => boolean) => boolean }
}
const screen = /(?<![\w.-])(\d*\.?\d+)(d|s|l)?(vw|vh|vmin|vmax)\b/g
/**
 * Adds the light theme to every stylesheet as it is built, and keeps sizes that follow the window
 * right when the interface is enlarged. See src/look/light.ts and src/look/size.ts.
 */
export const themes = () => ({
  postcssPlugin: 'forma-themes',
  Declaration(decl: Declaration) {
    // A changed declaration is offered again.
    if (decl.value.includes('--ui-size')) return
    if (isOwnFill(decl.prop, decl.value) && !decl.parent?.some((node) => 'prop' in node && node.prop === 'color-scheme'))
      decl.cloneBefore({ prop: 'color-scheme', value: 'dark' })
    const value = bothThemes(decl.prop, decl.value).replace(screen, (size) => `calc(${size}/var(--ui-size,1))`)
    if (value !== decl.value) decl.value = value
  },
})
