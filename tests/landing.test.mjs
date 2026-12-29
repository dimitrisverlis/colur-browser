// Where a part lands that somebody pulls over the window, without a window: between the two parts that they see, in a new line, or nowhere.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { besideFrom, beyond, landing, stepFrom } from '../overlay/browser/components/custom/content/landing.mjs'
import { layoutFor, put, whereIs } from '../overlay/browser/components/custom/content/layout.mjs'

const rect = (left, top, right, bottom) => ({ left, top, right, bottom })
/** Parts of 40 points beside each other. */
const line = (row, ids, left, top, height = 40) => ({ row, rect: rect(left, top, left + 240, top + height), parts: ids.map((id, at) => ({ id, at, rect: rect(left + at * 40, top, left + at * 40 + 36, top + height) })) })

const BAR = { edge: 'bar', rect: rect(240, 0, 1300, 48), lines: [{ ...line(0, ['back', 'forward', 'address'], 250, 4), rect: rect(240, 0, 1300, 48) }] }
const LEFT = { edge: 'left', rect: rect(0, 0, 240, 800), lines: [line(0, ['menu'], 0, 0, 48), line(1, ['a', 'b', 'c'], 0, 60), line(2, ['pages'], 0, 110, 500), line(3, ['d', 'e'], 0, 740)] }
const RIGHT = { edge: 'right', rect: rect(1300, 0, 1364, 800), lines: [] }
const EDGES = [BAR, LEFT, RIGHT]
const at = (id, x, y) => {
  const { mark, ...place } = landing(EDGES, id, x, y) ?? {}
  return place
}

test('in a bar it lands between the two parts that somebody sees', () => {
  assert.deepEqual([255, 280, 300, 330, 900].map(x => at('star', x, 20).at), [0, 1, 1, 2, 3])
  assert.equal(at('star', 300, 20).edge, 'bar')
  const { mark } = landing(EDGES, 'star', 300, 20)
  assert.ok(mark.left > 285 && mark.right < 292, 'the mark stands in the gap')
  // A little below it is still meant.
  assert.equal(at('star', 300, 58).edge, 'bar')
  assert.deepEqual(at('star', 300, 90), {})
})

test('with Shift the arrows put a part beside those above or below it', () => {
  const layout = { edges: { left: [['a', 'b'], ['c'], ['unseen'], ['d'], ['pages'], ['e']] } }
  const beside = (id, key) => besideFrom(layout, id, whereIs(layout, id), key, one => one !== 'unseen')
  assert.deepEqual(beside('c', 'ArrowUp'), { edge: 'left', row: 0, at: 2, isNew: false })
  assert.deepEqual(beside('c', 'ArrowDown'), { edge: 'left', row: 3, at: 1, isNew: false })
  // The list of pages shares its line with nothing, and beside the first and the last one there is nobody.
  for (const [id, key] of [['d', 'ArrowDown'], ['pages', 'ArrowUp'], ['a', 'ArrowUp'], ['e', 'ArrowDown'], ['c', 'ArrowLeft']]) assert.equal(beside(id, key), null, `${id} ${key}`)
})

test('in a column it lands in a line, or between two of them', () => {
  assert.deepEqual(at('star', 50, 80), { edge: 'left', row: 1, at: 1, isNew: false })
  assert.deepEqual(at('star', 50, 63), { edge: 'left', row: 1, at: 0, isNew: true })
  assert.deepEqual(at('star', 50, 97), { edge: 'left', row: 2, at: 0, isNew: true })
  // Between two lines, and below the last one.
  assert.deepEqual(at('star', 50, 54), { edge: 'left', row: 1, at: 0, isNew: true })
  assert.deepEqual(at('star', 50, 795), { edge: 'left', row: 4, at: 0, isNew: true })
  // Beside the pages there is no room, only above and below them.
  assert.deepEqual(at('star', 50, 200), { edge: 'left', row: 2, at: 0, isNew: true })
  assert.deepEqual(at('star', 50, 580), { edge: 'left', row: 3, at: 0, isNew: true })
  // And what needs a line for itself gets one.
  assert.deepEqual(at('pages', 50, 80), { edge: 'left', row: 2, at: 0, isNew: true })
  assert.deepEqual(at('star', 1330, 400), { edge: 'right', row: 0, at: 0, isNew: true })
})

test('what nobody can see counts all the same', () => {
  // The third line holds windows, and none is open. The second part in the bar is not there on this page.
  const left = { ...LEFT, lines: LEFT.lines.map(one => (one.row > 2 ? { ...one, row: one.row + 1 } : one)) }
  const bar = { ...BAR, lines: [{ ...BAR.lines[0], parts: BAR.lines[0].parts.map(one => (one.at ? { ...one, at: one.at + 1 } : one)) }] }
  const place = (x, y) => landing([bar, left], 'star', x, y)
  assert.equal(place(50, 580).row, 3)
  assert.equal(place(50, 795).row, 5)
  assert.deepEqual([255, 280, 900].map(x => place(x, 20).at), [0, 2, 4])
})

test('the pages cannot stand in the bar', () => {
  assert.deepEqual(at('pages', 600, 20), {})
  assert.equal(at('pages', 1330, 400).edge, 'right')
})

test('with the arrows a part goes to every place, and never stays where it was without a word', () => {
  const isSeen = id => !['favourites', 'reading', 'forget', 'windows'].includes(id)
  let layout = layoutFor({})
  const press = (id, key) => {
    const place = stepFrom(layout, whereIs(layout, id), key, isSeen)
    if (place) layout = put(layout, id, place)
    return place
  }
  press('star', 'ArrowLeft')
  // «reading» is not there most of the time, so it is passed over.
  assert.deepEqual(layout.edges.bar[0].slice(2, 6), ['reload', 'star', 'address', 'reading'])
  press('star', 'ArrowRight')
  assert.equal(layout.edges.bar[0].indexOf('star'), layout.edges.bar[0].indexOf('address') + 1)
  for (let n = 0; n < 9; n++) press('back', 'ArrowLeft')
  assert.equal(layout.edges.bar[0][0], 'back')
  assert.equal(press('back', 'ArrowLeft'), null)

  press('history', 'ArrowUp')
  assert.deepEqual(layout.edges.left.slice(-2), [['history'], ['downloads', 'bookmarks', 'settings', 'space:1', 'fold']])
  press('history', 'ArrowUp')
  assert.deepEqual(layout.edges.left.map(ids => ids[0]), ['menu', 'search', 'history', 'pages', 'windows', 'downloads'])
  for (let n = 0; n < 5; n++) press('history', 'ArrowUp')
  assert.equal(layout.edges.left[0][0], 'history')
  for (let n = 0; n < 9; n++) press('history', 'ArrowDown')
  assert.equal(layout.edges.left.at(-1)[0], 'history')
  assert.equal(press('star', 'ArrowUp'), null)
})

test('at the end of an edge the arrows lead into the next one that can have it', () => {
  const layout = layoutFor({})
  assert.deepEqual(beyond(layout, 'back', { edge: 'bar' }, 'ArrowLeft'), { edge: 'left', row: 0, at: 0, isNew: true })
  assert.deepEqual(beyond(layout, 'back', { edge: 'bar' }, 'ArrowUp'), { edge: 'top', row: 0, at: 0, isNew: false })
  assert.equal(beyond(layout, 'controls', { edge: 'right' }, 'ArrowLeft').at, layout.edges.bar[0].length)
  // The bar cannot have the pages.
  assert.equal(beyond(layout, 'pages', { edge: 'left' }, 'ArrowRight').edge, 'right')
  assert.equal(beyond(layout, 'back', { edge: 'top' }, 'ArrowUp'), null)
})
