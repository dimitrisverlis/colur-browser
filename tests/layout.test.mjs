// Where everything in the window stands, without a window: whatever somebody does with it, the list of pages never gets lost, nothing stands
// anywhere twice, and what was written down comes back as it was.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allParts, EDGES, inCorner, isColumn, layoutFor, mayStand, nextOf, PAGE_EDGES, pagesAt, partsAt, put, read, READY, roomFor, takeOut, tidy, whereIs, withPagesAt, write } from '../overlay/browser/components/custom/content/layout.mjs'

/** The same story again for the same number. */
function chance(seed) {
  let state = seed
  return most => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * most)
  }
}

/** What must be true of each of them. */
function look(layout, story) {
  const all = allParts(layout)
  assert.equal(all.filter(id => id === 'pages').length, 1, `the pages are there once: ${story}`)
  assert.equal(new Set(all).size, all.length, `nothing stands anywhere twice: ${story}`)
  assert.ok(PAGE_EDGES.includes(pagesAt(layout)), `the pages are where they can be: ${story}`)
  for (const [edge, lines] of Object.entries(layout.edges)) {
    assert.ok(EDGES.includes(edge) && lines.length && lines.every(line => line.length), `no empty line: ${story}`)
    if (!isColumn(edge)) assert.equal(lines.length, 1, `one line: ${story}`)
    else for (const line of lines) assert.ok(!line.includes('pages') || line.length === 1, `the pages have a line for themselves: ${story}`)
  }
  assert.deepEqual(read(write(layout)), layout, `it comes back as it was: ${story}`)
}

test('the ready ones, wherever the pages stand', () => {
  for (const chosen of ['', ...Object.keys(READY)]) {
    for (const isEasy of [false, true]) for (const place of PAGE_EDGES) {
      const layout = layoutFor({ chosen, place, isEasy })
      look(layout, `${chosen} ${place}`)
      assert.equal(pagesAt(layout), place)
      for (const id of ['address', 'controls', 'menu', 'addons']) assert.ok(whereIs(layout, id), `${id} is there: ${chosen} ${place}`)
    }
  }
})

test('the usual one is as it was from the beginning', () => {
  const { edges } = layoutFor({})
  assert.deepEqual(edges.left, [['menu'], ['search'], ['pages'], ['windows'], ['downloads', 'history', 'bookmarks', 'settings', 'space:1', 'fold']])
  assert.deepEqual(edges.bar, [['back', 'forward', 'reload', 'address', 'reading', 'star', 'shape', 'here', 'favourites', 'forget', 'addons', 'controls']])
  const top = layoutFor({ place: 'top' }).edges
  assert.deepEqual(Object.keys(top), ['top', 'bar'])
  assert.deepEqual(top.top, [['menu', 'pages', 'windows', 'downloads', 'history', 'bookmarks', 'settings', 'controls']])
  assert.deepEqual(layoutFor({ place: 'right' }).edges, { bar: edges.bar, right: edges.left })
})

test('a small window that a page has opened says whose page it is, whatever somebody has made of theirs', () => {
  for (const chosen of ['', 'side', '{"edges":{"left":[["pages"]]}}']) for (const place of PAGE_EDGES) {
    const layout = layoutFor({ chosen, place, isSmall: true })
    look(layout, `small, ${chosen} ${place}`)
    assert.deepEqual(partsAt(layout, 'bar').slice(0, 4), ['back', 'forward', 'reload', 'address'])
    assert.equal(partsAt(layout, 'bar').at(-1), 'controls')
  }
})

test('on a Mac the buttons of the window stand in its upper left corner, whatever somebody has made of it', () => {
  const at = (chosen, how) => {
    const layout = layoutFor({ chosen: typeof chosen === 'string' ? chosen : JSON.stringify(chosen), buttonsLeft: true, ...how })
    look(layout, `on a Mac: ${JSON.stringify(chosen)}`)
    return layout.edges
  }
  const usual = at('')
  assert.deepEqual(usual.left.slice(0, 2), [['controls', 'menu'], ['search']])
  assert.equal(usual.bar[0].at(-1), 'addons')
  // The line above everything is as wide as the window. With the pages at the right the bar begins at the left.
  assert.deepEqual(at('', { place: 'top' }).top[0].slice(0, 2), ['controls', 'menu'])
  assert.deepEqual(at('', { place: 'right' }).bar[0].slice(0, 2), ['controls', 'back'])
  assert.deepEqual(at('side').left[0], ['controls', 'menu'])
  assert.deepEqual(at('', { isSmall: true }).bar[0].slice(0, 2), ['controls', 'back'])
  // What needs a line for itself keeps it.
  assert.deepEqual(at({ edges: { left: [['pages'], ['menu']], bar: [['address', 'controls']] } }).left, [['controls'], ['pages'], ['menu']])
  assert.deepEqual(at({ edges: { left: [['address', 'star'], ['pages']], bar: [['back', 'controls']] } }).left, [['controls'], ['address', 'star'], ['pages']])
  // An edge that waits for the mouse does not take them along, as long as there is another one.
  const hidden = { edges: { left: [['menu'], ['pages']], bar: [['address', 'controls']] }, hides: ['left'] }
  assert.deepEqual(at(hidden).bar, [['controls', 'address']])
  assert.deepEqual(at({ ...hidden, hides: ['left', 'bar'] }).left[0], ['controls', 'menu'])
  assert.deepEqual(at(hidden, { isOnly: true }).left[0], ['controls', 'menu'])
  // With nothing up there they come out of the corner by themselves.
  assert.equal(whereIs(layoutFor({ chosen: '{"edges":{"right":[["pages"]],"bottom":[["address","controls"]]}}', place: 'right', buttonsLeft: true }), 'controls'), null)
  // Whatever somebody puts into that line goes behind them.
  assert.equal(roomFor(layoutFor({ chosen: '{"edges":{"right":[["pages"]],"bar":[["controls","address"]]}}', place: 'right', buttonsLeft: true }), 'clock').at, 2)
})

test('the engine only knows that the pages are in a line, and whether that is above or below stands in the description', () => {
  const below = tidy({ edges: { bar: [['address']], bottom: [['pages', 'menu']] } })
  assert.equal(pagesAt(layoutFor({ chosen: write(below), place: 'top' })), 'bottom')
  assert.equal(pagesAt(layoutFor({ chosen: write(below), place: 'left' })), 'left')
  assert.equal(pagesAt(layoutFor({ place: 'top' })), 'top')
})

test('a part lands where somebody has seen the line, whatever stood there before', () => {
  const layout = tidy({ edges: { bar: [['a', 'b', 'c', 'd']], left: [['x', 'y'], ['pages'], ['z']] } })
  const bar = (id, at) => partsAt(put(layout, id, { edge: 'bar', at }), 'bar').join('')
  // Before c, seen with everything still in its place.
  assert.deepEqual([bar('a', 2), bar('d', 2), bar('b', 2), bar('b', 1), bar('a', 4), bar('d', 0)], ['bacd', 'abdc', 'abcd', 'abcd', 'bcda', 'dabc'])
  assert.deepEqual(put(layout, 'z', { edge: 'left', row: 0, isNew: true }).edges.left, [['z'], ['x', 'y'], ['pages']])
  assert.deepEqual(put(layout, 'z', { edge: 'left', row: 1, isNew: true }).edges.left, [['x', 'y'], ['z'], ['pages']])
  assert.deepEqual(put(layout, 'z', { edge: 'left', row: 0, at: 1 }).edges.left, [['x', 'z', 'y'], ['pages']])
  assert.deepEqual(put(layout, 'a', { edge: 'left', row: 9 }).edges.left.at(-1), ['a'])
  assert.deepEqual(put(layout, 'a', { edge: 'right' }).edges.right, [['a']])
  // Beside the pages there is no room in a column.
  assert.deepEqual(put(layout, 'a', { edge: 'left', row: 1, at: 1 }).edges.left, [['x', 'y'], ['pages'], ['a'], ['z']])
  assert.deepEqual(put(layout, 'pages', { edge: 'left', row: 0, at: 1 }).edges.left, [['x'], ['pages'], ['y'], ['z']])
  // The engine cannot keep them there.
  assert.equal(put(layout, 'pages', { edge: 'bar' }), layout)
  assert.equal(put(layout, 'pages', { edge: 'float' }), layout)
  assert.equal(takeOut(layout, 'pages'), layout)
})

test('the pages go to another edge, and what stood around them goes along', () => {
  const own = tidy({ edges: { left: [['menu'], ['search'], ['pages'], ['downloads', 'space:1', 'fold']], bar: [['address', 'controls']], right: [['clock']] } })
  assert.deepEqual(withPagesAt(own, 'top').edges, { top: [['menu', 'pages', 'downloads', 'controls']], bar: [['address']], right: [['clock']] })
  assert.deepEqual(withPagesAt(own, 'right').edges, { bar: own.edges.bar, left: [['clock']], right: own.edges.left })
  assert.equal(withPagesAt(own, 'left'), own)
})

test('thousands of stories: moving, taking out, and going to another edge', () => {
  const names = ['menu', 'search', 'windows', 'address', 'back', 'star', 'favourites', 'controls', 'clock', 'do:print', 'addon:{a-b}', 'kept:abc', 'pages']
  for (let seed = 1; seed <= 3000; seed++) {
    const random = chance(seed)
    const one = list => list[random(list.length)]
    let layout = layoutFor({ chosen: one(['', 'side']), place: one(PAGE_EDGES), isEasy: Boolean(random(2)) })
    const story = [seed]
    for (let step = 0; step < 14; step++) {
      const what = random(10)
      if (what < 6) {
        const id = random(6) ? one([...names, ...allParts(layout)]) : nextOf(layout, one(['space', 'gap', 'line']))
        const place = { edge: one(EDGES), row: random(6), at: random(6), isNew: Boolean(random(2)) }
        const next = put(layout, id, place)
        story.push(`${id} to ${JSON.stringify(place)}`)
        if (mayStand(id, place.edge)) assert.equal(whereIs(next, id).edge, place.edge, story.join(', '))
        layout = next
      } else if (what < 8) {
        const id = one(allParts(layout))
        layout = takeOut(layout, id)
        story.push(`without ${id}`)
        if (id !== 'pages') assert.equal(whereIs(layout, id), null, story.join(', '))
      } else {
        const place = one(PAGE_EDGES)
        layout = withPagesAt(layout, place)
        story.push(`pages at ${place}`)
        assert.equal(pagesAt(layout), place)
      }
      look(layout, story.join(', '))
      // On a Mac the same with its buttons in the corner: once is enough, and nothing else moves.
      const onMac = inCorner(layout, { isOnly: random(4) === 0 })
      look(onMac, `on a Mac: ${story.join(', ')}`)
      const others = all => EDGES.map(edge => (all.edges[edge] ?? []).map(line => line.filter(id => id !== 'controls')).filter(line => line.length))
      assert.deepEqual(others(onMac), others(layout), story.join(', '))
      const { edge, row, at } = whereIs(onMac, 'controls') ?? { edge: 'nowhere', row: 0, at: 0 }
      assert.deepEqual([['top', 'left', 'bar', 'nowhere'].includes(edge), row, at], [true, 0, 0], story.join(', '))
    }
  }
})

test('nothing that somebody has written wrong, or that a stranger has made, breaks it', () => {
  for (const words of ['', 'nonsense', '{}', '[]', 'null', '{"edges":null}', '7']) assert.equal(read(words), null, words)
  const odd = read('{"edges":{"left":[["menu",7,null,"menu","<img src=x>"],"no",[]],"moon":[["star"]],"bar":[["pages","star"]]},"sizes":{"left":1e9,"right":200,"moon":3},"hides":["left","moon"],"ways":{"menu":{"names":true,"x-y":1,"deep":{}},"star":{}},"more":1}')
  assert.deepEqual(odd, { edges: { left: [['menu'], ['pages']], bar: [['star']] }, sizes: { right: 200 }, hides: ['left'], ways: { menu: { names: true } } })
  look(layoutFor({ chosen: '{"edges":{}}' }), 'an empty one')
  assert.deepEqual(layoutFor({ chosen: '{broken' }), layoutFor({}))
  assert.deepEqual(layoutFor({ chosen: 'constructor' }), layoutFor({}))
  assert.equal(read(JSON.stringify({ edges: { left: [Array.from({ length: 900 }, (_, at) => `do:${at}`)] } })), null)
})
