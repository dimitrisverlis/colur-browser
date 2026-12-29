// The home page as somebody wants it: where each part of it stands, how much it shows, and folders of favourites on it. The page itself can change
// nothing. Whoever touches nothing has the page as it was.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CAN_BE, forAll, kindOf, PARTS, partsOf, putHome, readHome, roomOnHome, sayHome, takeOutHome, usualHome, wayOf, writeHome } from '../overlay/browser/components/custom/content/home-layout.mjs'
import { mayStand, put, layoutFor, whereIs } from '../overlay/browser/components/custom/content/layout.mjs'
import { complaints, trial } from './lib/window.mjs'

/** The same story again for the same number. */
function chance(seed) {
  let state = seed
  return most => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * most)
  }
}

test('whatever is taken out goes back to where it was, and thousands of moves break nothing', () => {
  const usual = usualHome()
  for (const id of PARTS) {
    const without = takeOutHome(usual, id)
    assert.ok(!partsOf(without).includes(id))
    assert.deepEqual(putHome(without, id, roomOnHome(without, id)), usual, id)
  }
  const all = [...PARTS, 'home:kept:abcdefghijkl', 'home:kept:tiles']
  for (let seed = 1; seed <= 200; seed++) {
    const next = chance(seed)
    let layout = usual
    for (let step = 0; step < 40; step++) {
      const id = all[next(all.length)]
      const lines = layout.edges.home
      if (!next(5)) layout = takeOutHome(layout, id)
      else {
        const row = next(lines.length + 1)
        layout = putHome(layout, id, { row, at: next((lines[row]?.length ?? 0) + 1), isNew: !next(2) })
        assert.ok(whereIs(layout, id), `${id} is there: ${seed} ${step}`)
      }
      const there = partsOf(layout)
      assert.equal(new Set(there).size, there.length, `nothing stands there twice: ${seed} ${step}`)
      assert.ok(layout.edges.home.every(line => line.length && line.length <= 4), `no line is empty or too full: ${seed} ${step}`)
      assert.deepEqual(readHome(writeHome(layout)), layout)
    }
  }
})

test('the parts of the home page and those of the window never mix', () => {
  assert.equal(mayStand('home:clock', 'left'), false)
  assert.equal(mayStand('clock', 'home'), false)
  assert.equal(mayStand('home:clock', 'home'), true)
  const layout = layoutFor({})
  assert.deepEqual(put(layout, 'home:clock', { edge: 'bar', at: 0 }), layout)
  assert.deepEqual(partsOf(putHome(usualHome(), 'clock', { row: 0, at: 0 })), PARTS)
})

test('what makes no sense in a description is left out, and a broken one is none', () => {
  for (const broken of ['', 'null', '[]', '{}', '{"edges":{}}', '{"edges":{"home":"clock"}}', '{"edges":{"left":[["menu"]]}}', `{"edges":{"home":[${JSON.stringify(Array(41).fill('home:clock'))}]}}`, '{']) assert.equal(readHome(broken), null, broken)
  const read = readHome('{"edges":{"home":[["home:clock","menu",7,"home:clock"],"home:last",[],["home:kept:../../x","home:field"]]},"ways":{"home:clock":{"size":"large","evil":{"a":1}},"menu":{"named":true}},"wide":"huge","stands":"middle"}')
  assert.deepEqual(read, { edges: { home: [['home:clock'], ['home:field']] }, ways: { 'home:clock': { size: 'large' } }, stands: 'middle' })
  // The usual things are not written down.
  assert.deepEqual(sayHome(read, { stands: 'top' }), { edges: read.edges, ways: read.ways })
  const layout = { ...usualHome(), ways: { 'home:places': { across: 5, many: 999, as: 'balloons' } } }
  assert.deepEqual(wayOf(layout, 'home:places'), { as: 'tiles', across: 5, many: 8, said: ['across'] })
  for (const id of PARTS) assert.ok(CAN_BE[kindOf(id)], id)
  const mine = sayHome(putHome(usualHome(), 'home:kept:abcdefghijkl', { row: 0, isNew: true }), { ways: { 'home:kept:abcdefghijkl': { as: 'rows' } } })
  assert.deepEqual(forAll(mine), usualHome(), 'favourites belong to somebody, and go into no file')
})

/* ---- With the window */

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const frame = id => $('#arrange-veil [data-arrange="home:' + id + '"]'), page = () => box(gBrowser.selectedBrowser), drawer = () => box($('#arranging'))
  const rows = () => { const words = prefs.getStringPref('custom.home.layout', ''); return words ? JSON.parse(words).edges.home.map(line => line.map(id => id.replace(/^home:(kept:.*)?/, (_all, kept) => kept ? 'folder' : '')).join(' ')).join(' | ') : 'usual' }
  const ways = () => JSON.parse(prefs.getStringPref('custom.home.layout', '') || '{}').ways ?? {}
  const settle = async () => { let before; await until(async () => { const now = JSON.stringify(all('#arrange-veil [data-arrange]').map(one => [one.dataset.arrange, box(one)])); const is = now === before; before = now; await wait(120); return is }) }
  /** The page goes up or down until this part stands above the drawer. */
  const bring = async (id, isAbove = false) => { for (let n = 0; n < 14; n++) { const one = frame(id) && box(frame(id)); if (one && one.top > page().top + 10 && (one.bottom < drawer().top - 10 || one.top < page().top + 60)) return; const isUp = one ? one.top <= page().top + 10 : isAbove; hands.synthesizeWheelAtPoint(page().left + 20, page().top + 150, { deltaY: isUp ? -60 : 60, deltaMode: WheelEvent.DOM_DELTA_PIXEL }, window); await settle() } }
  /** The middle of what somebody sees of a part. */
  const grip = id => { const { left, right, top, bottom } = box(frame(id)); return [(left + right) / 2, (top + Math.min(bottom, drawer().top - 6)) / 2] }
  const openHome = async () => { const { left, top } = page(); await press([left + 30, top + 200], { button: 2 }); await until(list); await choose('layout-grid'); await until(() => frame('places')); await settle() }
  const pull = async (id, to) => { await drag(grip(id), to); await settle() }
  const done = async () => { await press($('.arrange-body .primary')); await until(() => !$('#arranging')) }
  const again = async name => { await press($('.arrange-body [aria-label="' + name + '"]')); await settle(); return rows() }
  const about = () => $('#arrange-ways')
  /** What the settings say about it, as the names of what is on, after a press on some of them. */
  const inSettings = async (turn = []) => { await press('#open-settings'); await until(() => $('#settings')); $('#settings [data-section="start"]').click(); const row = () => $('[data-setting="homeShows"]'); if (!row().checkVisibility()) $('.set-rarer').click(); await until(() => row().querySelector('[role="checkbox"]')); await wait(100); for (const name of turn) { row().querySelector('[data-value="' + name + '"]').click(); await wait(150) } const on = [...row().querySelectorAll('[aria-checked="true"]')].map(one => one.dataset.value).join(' '); $('#settings .glass-close').click(); await wait(150); return on }
`

test('arranging the home page', { timeout: 200_000 }, async t => {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  /** Where the parts are on the page itself, in the order in which somebody reads them. */
  const seen = () =>
    browser.page(`await new Promise(resolve => setTimeout(resolve, 250)); const { left, width } = document.querySelector('main').getBoundingClientRect()
      return [...document.querySelectorAll('[data-part]')].map(one => [one.dataset.part.slice(5), one.getBoundingClientRect()]).filter(([, box]) => box.height).map(([name, box]) => name + (box.width < width * 0.7 ? (box.left - left > width * 0.3 ? ' right' : ' left') : '')).join(', ')`)
  await browser.goto('about:home')

  await t.test('as long as nobody touches it, it is as it was', async () => {
    await browser.page(`for (let n = 0; n < 60 && !document.querySelector('.places'); n++) await new Promise(resolve => setTimeout(resolve, 50))`)
    assert.equal(await seen(), 'hello left, clock right, field, places')
    assert.equal(await run('return rows()'), 'usual')
  })

  await t.test('the right button on the page opens it for arranging, and every part has a frame, also one without anything in it', async () => {
    assert.deepEqual(await run(`await openHome(); return { tab: $('.arrange-tabs [aria-selected="true"]').dataset.side, frames: all('#arrange-veil [data-arrange]').map(one => one.dataset.arrange.slice(5)), low: drawer().height < 300, empty: all('#arrange-cover [data-arrange-edge]').map(one => one.dataset.arrangeEdge) }`), {
      tab: 'home',
      frames: ['hello', 'clock', 'field', 'places', 'last', 'phone'],
      low: true,
      // Edges with nothing in them would only take away room from the page.
      empty: ['bar', 'left'],
    })
    const [there, at] = [await browser.page(`const one = document.querySelector('#field').getBoundingClientRect(); return [one.left, one.top, one.width, one.height]`), await run(`const one = box(frame('field')), whole = page(); return [one.left - whole.left, one.top - whole.top, one.width, one.height]`)]
    // A little larger than what is in it.
    const wanted = [there[0] - 5, there[1] - 5, there[2] + 10, there[3] + 10]
    at.forEach((value, index) => assert.ok(Math.abs(value - wanted[index]) < 1.5, `${at} ${there}`))
  })

  await t.test('a part goes to a line of its own, and beside another one, and each step can be taken back', async () => {
    const said = await run(`
      const said = []; const field = box(frame('field')); await pull('clock', [field.left + 300, field.bottom - 4]); said.push(rows())
      await bring('last'); const at = grip('places'); await pull('last', [box(frame('places')).right - 60, at[1]]); said.push(rows()); await bring('hello', true)
      for (const name of ['Undo', 'Undo', 'Do it again']) said.push(await again(name)); return said`)
    assert.deepEqual(said, ['hello | field | clock | places | last phone', 'hello | field | clock | places last | phone', 'hello | field | clock | places | last phone', 'usual', 'hello | field | clock | places | last phone'])
    assert.match(await seen(), /^hello left, field, clock left, places/)
  })

  await t.test('a press opens what there is to say about it', async () => {
    const said = await run(`
      await press(frame('clock')); await until(about); about().querySelector('[data-value="large"]').click(); await wait(150); about().querySelector('[data-value="middle"]').click(); await wait(150); await key('VK_ESCAPE'); await settle()
      await bring('places'); await press(grip('places')); await until(about); const more = [...about().querySelectorAll('.set-steps')].map(one => one.querySelectorAll('button')[1]); more[0].click(); await wait(100); more[0].click(); await wait(100); more[1].click(); await wait(100); await key('VK_ESCAPE'); await settle(); return ways()`)
    assert.deepEqual(said, { 'home:clock': { size: 'large', at: 'middle' }, 'home:places': { across: 6, many: 10 } })
    const looks = await browser.page(`const clock = document.querySelector('#clock'), { left, right } = clock.getBoundingClientRect(), whole = document.querySelector('main').getBoundingClientRect(), tiles = [...document.querySelectorAll('.places > li')], first = tiles[0].getBoundingClientRect().top
      return [parseFloat(getComputedStyle(clock).fontSize) > 90, Math.abs((left + right) / 2 - (whole.left + whole.right) / 2) < 2, tiles.filter(one => one.getBoundingClientRect().top === first).length]`)
    assert.deepEqual(looks, [true, true, 6])
  })

  await t.test('and that lies inside the window, whole, however large the part is', async () => {
    const seen = await run(`
      const seen = {}
      for (const id of ['hello', 'field', 'places', 'last']) {
        await bring(id, id === 'hello'); await press(grip(id)); await until(about); await wait(200); const { left, right, top, bottom } = box(about())
        seen[id] = [left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight, about().scrollHeight <= about().clientHeight + 1]; await key('VK_ESCAPE'); await settle()
      }
      return seen`)
    assert.deepEqual(seen, { hello: [true, true], field: [true, true], places: [true, true], last: [true, true] })
  })

  await t.test('whatever is let go beside the page waits in the drawer, and comes back from there', async () => {
    const said = await run(`
      await bring('hello', true); const { left, top } = page(); await pull('hello', [left + 12, top + 300]); const out = [rows().includes('hello'), Boolean(frame('hello')), Boolean($('[data-choice="home:hello"]'))]
      await press($('[data-choice="home:hello"]')); await until(() => frame('hello')); await settle(); return [...out, rows()]`)
    // The clock is beside it for everybody, so it goes there.
    assert.deepEqual(said, [false, false, true, 'field | hello clock | places | last phone'])
  })

  await t.test('only with the keyboard: up and down, beside another one, out and back again', async () => {
    const said = await run(`
      const at = () => document.activeElement.dataset.arrange, said = [], turn = async (name, more) => { const before = rows(), used = at(); await key(name, more); await until(() => rows() !== before); await until(() => at() === used); await settle() }
      frame('clock').focus(); await turn('VK_UP'); said.push(rows()); await turn('VK_UP'); said.push(rows()); await turn('VK_DOWN', { shiftKey: true }); said.push(rows(), at())
      frame('field').focus(); for (let n = 0; n < 3; n++) await turn('VK_DOWN'); said.push(rows(), at())
      await key('VK_DELETE'); await until(() => !rows().includes('field')); await settle(); said.push(rows())
      $('[data-choice="home:field"]').focus(); await key('VK_RETURN'); await until(() => at() === 'home:field'); said.push(rows(), at()); return said`)
    assert.deepEqual(said, [
      'field | clock | hello | places | last phone',
      'clock | field | hello | places | last phone',
      'field clock | hello | places | last phone',
      'home:clock',
      'clock | hello | places | field | last phone',
      'home:field',
      'clock | hello | places | last phone',
      'clock | hello | field | places | last phone',
      'home:field',
    ])
  })

  await t.test('a folder of favourites stands there with its pages, and a folder in it opens in its place', async () => {
    await run(`
      await done(); const { bookmarks } = PlacesUtils; await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [{ title: 'Kitchen', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Bread', url: 'https://bread.test/' }, { title: 'Soup', url: 'https://soup.test/' }, { title: 'A trick', url: 'javascript:alert(1)' }, { title: 'Sweets', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Cake', url: 'https://cake.test/' }] }] }] }); await wait(400)
      await openHome(); await press(await until(() => all('[data-choice^="home:kept:"]').find(one => one.textContent === 'Kitchen'))); await until(() => rows().endsWith('| folder')); await settle(); await done()`)
    const kitchen = () => browser.page(`await new Promise(resolve => setTimeout(resolve, 250)); const part = document.querySelector('[data-part^="home:kept:"]'); part.scrollIntoView(); return [part.querySelector('h2').textContent, ...[...part.querySelectorAll('.name')].map(one => one.textContent), Boolean(part.querySelector('.back'))]`)
    assert.deepEqual(await kitchen(), ['Kitchen', 'Bread', 'Soup', 'Sweets', false])
    await browser.page(`document.querySelector('[data-part^="home:kept:"] li button').click()`)
    assert.deepEqual(await kitchen(), ['Sweets', 'Cake', true])
    await browser.page(`document.querySelector('[data-part^="home:kept:"] .back').click()`)
    assert.deepEqual(await kitchen(), ['Kitchen', 'Bread', 'Soup', 'Sweets', false])
    // Whatever changes in it changes there too.
    await run(`const { bookmarks } = PlacesUtils; const { guid } = await bookmarks.fetch({ url: 'https://bread.test/' }); await bookmarks.update({ guid, title: 'Rye bread' }); await wait(500)`)
    assert.equal((await kitchen())[1], 'Rye bread')
  })

  await t.test('it is there in the next page too, from the first moment on, and the settings show the same', async () => {
    await browser.goto('about:home')
    assert.match(await seen(), /^clock (right|left), hello left, field, places/)
    assert.equal(await browser.page(`return document.documentElement.hasAttribute('laid') && getComputedStyle(document.querySelector('main')).visibility`), 'visible')
    const said = await run(`const said = [await inSettings()]; await inSettings(['places', 'phone']); said.push(rows()); await inSettings(['clock', 'places', 'phone']); said.push(rows()); said.push(await inSettings(['clock'])); said.push(rows()); return said`)
    assert.deepEqual(said, ['favourites clock places last phone', 'clock | hello | field | last | folder', 'field | places | last phone | folder', 'favourites clock places last phone', 'hello clock | field | places | last phone | folder'])
  })

  await t.test('narrow and in the middle, and as at first with one press', async () => {
    const said = await run(`
      await openHome(); $('.arrange-side [data-value="narrow"]').click(); await wait(200); $('.arrange-side [data-value="middle"]').click(); await settle(); const { wide, stands } = JSON.parse(prefs.getStringPref('custom.home.layout')); return [wide, stands]`)
    assert.deepEqual(said, ['narrow', 'middle'])
    assert.equal(await browser.page(`return Math.round(document.querySelector('main').getBoundingClientRect().width)`), 600)
    const after = await run(`const first = all('.arrange-body > footer button').find(one => one.textContent === 'As at first'); await press(first); await settle(); const now = [rows(), first.disabled]; now.push(await again('Undo') !== 'usual'); await press(first); await settle(); await done(); return [...now, rows()]`)
    assert.deepEqual(after, ['usual', true, true, 'usual'])
  })

  await t.test('the box lies on the field wherever that is, and rises when there would be no room for what it shows', async () => {
    const said = await run(`
      prefs.setStringPref('custom.home.layout', JSON.stringify({ edges: { home: [['home:clock'], ['home:places'], ['home:field']] } })); await wait(600); gURLBar.focus(); await wait(300)
      const rest = box(gURLBar).top; await type('a'); await until(() => $('#box-list').children.length); const open = box(gURLBar).top; await key('VK_ESCAPE'); await key('VK_ESCAPE'); await wait(200); prefs.clearUserPref('custom.home.layout'); return [rest, open, innerHeight]`)
    const [rest, open, high] = said
    assert.ok(rest > high * 0.5 && open < high * 0.45, said.join())
  })

  await t.test('a private window has its own page, and nothing to arrange there', async () => {
    const said = await run(`
      prefs.setStringPref('custom.home.layout', JSON.stringify({ edges: { home: [['home:places'], ['home:field']] } }))
      const next = OpenBrowserWindow({ private: true }); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(900)
      // The quick build still has another page there, but this one is ours in every window.
      next.gBrowser.selectedBrowser.fixupAndLoadURIString('about:home', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await wait(1200)
      const there = selector => next.document.querySelector(selector); next.gURLBar.focus(); await wait(300); const top = box(next.gURLBar).top, name = next.gBrowser.selectedTab.label
      there('#rail-brand').click(); await until(() => there('#menu')); [...next.document.querySelectorAll('#menu .menu-line')].find(one => /Arrange/.test(one.textContent)).click(); await until(() => there('.arrange-tabs')); await wait(200)
      const sides = [...next.document.querySelectorAll('.arrange-tabs button')].map(one => one.dataset.side); next.close(); await wait(300); window.focus(); prefs.clearUserPref('custom.home.layout'); return { name, top: Math.round(top / 100), sides }`)
    assert.deepEqual(said, { name: 'Private window', top: 2, sides: ['parts', 'ready', 'shape'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
