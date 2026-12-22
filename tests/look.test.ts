import test from 'node:test'
import assert from 'node:assert/strict'
import { bothThemes, isOwnFill, lightOf } from '../src/look/light'

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => sum + w * channel(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255), 0)
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}
test('Text that reads well in the dark theme reads well in the light one', () => {
  for (const back of ['#0c0d0f', '#1c1e21', '#27292f'])
    for (const text of ['#edeeee', '#c5c7ce', '#aaadb8', '#c0fa69', '#b29bff', '#ff7a83', '#ffd36b', '#7fd4ff'])
      if (contrast(text, back) >= 4.5) assert.ok(contrast(lightOf(text), lightOf(back)) >= 4.5, text + ' on ' + back)
})
test('Light colors turn dark and dark ones light, with transparency kept', () => {
  assert.ok(luminance(lightOf('#0c0d0f')) > 0.85)
  assert.ok(luminance(lightOf('#edeeee')) < 0.02)
  assert.equal(lightOf('#ffffff20').slice(7), '20')
  assert.equal(lightOf('#fff').length, 7)
})
test('Style values get both themes once, and pictures and own colors are left as they are', () => {
  const once = bothThemes('color', '#edeeee')
  assert.match(once, /^light-dark\(#[\da-f]{6}, #edeeee\)$/)
  assert.equal(bothThemes('color', once), once)
  assert.equal(bothThemes('mask', 'url(#shape)'), 'url(#shape)')
  assert.equal(bothThemes('grid-template', 'white-space'), 'white-space')
  assert.equal(bothThemes('background', 'var(--color)'), 'var(--color)')
  assert.match(bothThemes('color', 'var(--color)'), /^light-dark\(oklch\(from var\(--color\)/)
  // Orbit's --pad is a length.
  assert.equal(bothThemes('padding', 'var(--pad)'), 'var(--pad)')
  assert.ok(isOwnFill('background', 'var(--track)'))
  assert.ok(!isOwnFill('color', 'var(--track)'))
})
