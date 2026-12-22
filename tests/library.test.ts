import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
})
const { searchLibrary, isFavorite, toggleFavorite, takes, worksIn } = await import('../src/suite/library')
type Item = import('../src/suite/library').LibraryItem
const item = (name: string, more: Partial<Item> = {}): Item => ({
  id: name,
  shelf: 'Sounds',
  name,
  about: '',
  works: ['studio'],
  ...more,
})
beforeEach(() => store.clear())

test('Search needs every word, forgives plurals and accents, and puts names first', () => {
  const list = [
    item('Late train', { terms: 'warm piano' }),
    item('Warm piano'),
    item('Piano café'),
    item('Cobalt', { shelf: 'Presets', about: 'Look' }),
  ]
  const names = (q: string) => searchLibrary(list, q).map((i) => i.name)
  assert.deepEqual(names('warm pianos'), ['Warm piano', 'Late train'])
  assert.deepEqual(names('CAFE'), ['Piano café'])
  assert.deepEqual(names('look'), ['Cobalt'])
  assert.deepEqual(names('  '), list.map((i) => i.name))
  assert.deepEqual(names('trombone'), [])
})
test('Favorite sounds are shared with the sound browser in Music', () => {
  store.set('forma-hearts', '["kick-1"]')
  const kick = item('Kick', { id: 'sound:kick-1', sound: { id: 'kick-1' } as Item['sound'] })
  const look = item('Cobalt', { id: 'look:Cobalt', shelf: 'Presets' })
  assert.equal(isFavorite(kick), true)
  toggleFavorite(kick)
  toggleFavorite(look)
  assert.deepEqual(JSON.parse(store.get('forma-hearts')!), [])
  assert.deepEqual(JSON.parse(store.get('forma-favorites')!), ['look:Cobalt'])
  assert.equal(isFavorite(look), true)
})
test('Damaged favorites are ignored instead of breaking the library', () => {
  store.set('forma-favorites', '{"a":')
  assert.equal(isFavorite(item('A')), false)
  store.set('forma-favorites', '{"a":1}')
  assert.equal(isFavorite(item('A')), false)
})
test('Each file goes only where it can be used', () => {
  assert.ok(!takes('image/png').includes('studio'))
  assert.ok(!takes('audio/mpeg').includes('photo'))
  assert.equal(worksIn(['photo', 'video']), 'Works in Photo and Video')
  assert.equal(worksIn(['studio']), 'Works in Music')
})
