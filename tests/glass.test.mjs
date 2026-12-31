// Whatever floats lets the page through. A ground that nobody meant, for example that of a page inside a card, would be a
// wall in front of the glass, and only pictures would show it. So this counts, at many places of each surface, how much of
// what lies behind is left after all grounds over it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { engine } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const alphaOf = colour => {
    const parts = colour.match(/[\\d.]+/g)
    return colour === 'transparent' ? 0 : /^(rgba|color|oklab|oklch)\\(/.test(colour) && (/^rgba/.test(colour) || colour.includes('/')) ? Number(parts.at(-1)) : 1
  }
  /** Every ground in it, also those of frames, as [left, top, right, bottom, alpha]. */
  const groundsOf = (element, dx = 0, dy = 0) => {
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return []
    const { left, top, right, bottom } = element.getBoundingClientRect(), alpha = alphaOf(element.ownerDocument.defaultView.getComputedStyle(element).backgroundColor)
    const inside = element.localName === 'browser' && element.contentDocument?.documentElement
    return [
      ...(alpha > 0 ? [[left + dx, top + dy, right + dx, bottom + dy, alpha]] : []),
      ...[...(element.openOrClosedShadowRoot?.children ?? []), ...element.children].flatMap(child => groundsOf(child, dx, dy)),
      ...(inside ? groundsOf(inside, dx + left, dy + top) : []),
    ]
  }
  /** Which part of it is a wall, in hundredths. */
  const walls = root => {
    const { left, top, width, height } = root.getBoundingClientRect(), grounds = groundsOf(root), side = 30
    let count = 0
    for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) {
      const x = left + (width * (i + 0.5)) / side, y = top + (height * (j + 0.5)) / side
      const free = grounds.reduce((rest, [l, t, r, b, alpha]) => (x >= l && x < r && y >= t && y < b ? rest * (1 - alpha) : rest), 1)
      if (free < 0.1) count++
    }
    return Math.round((100 * count) / side ** 2)
  }
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const card = () => all('.dialogOverlay[topmost]').filter(one => getComputedStyle(one).visibility === 'visible').map(one => one.querySelector('.dialogBox')).find(one => one?.getBoundingClientRect().height)
  const isGlass = root => alphaOf(getComputedStyle(root).backgroundColor) < 1 && getComputedStyle(root).backdropFilter !== 'none'
`
const PAGES = { '/file.thing': { type: 'application/x-thing', body: 'x' } }

test('the page shows through whatever floats above it', { timeout: 90_000 }, async t => {
  const browser = await trial(t, { pages: PAGES, settings: { 'browser.download.always_ask_before_handling_new_types': true, 'security.dialog_enable_delay': 50 } })
  /** Opens something, and says whether it is glass and how much of it is a wall. Buttons and pictures may be. */
  const step = (name, open, surface, most, close = '') =>
    t.test(name, async () => {
      const [isGlass, walls] = await browser.hands(`${HELP} ${open}; const root = await until(() => ${surface}); await wait(300); const seen = [isGlass(root), walls(root)]; ${close}; await wait(200); return seen`)
      assert.ok(isGlass, 'it is glass')
      assert.ok(walls <= most, `${walls} percent of it are a wall`)
    })
  const shut = `root.querySelector('.glass-close').click()`

  await step('downloads', `await press('#open-downloads')`, `$('#downloads')`, 3, shut)
  await step('history', `await press('#open-history')`, `$('#history')`, 3, shut)
  // Two drawings and two buttons are in sight there.
  await step('settings', `await press('#open-settings')`, `$('#settings')`, 8, shut)
  await step('sharing, except for the square', `await press(tabs()[0], { button: 2 }); await wait(400); await choose('share-2')`, `$('#share')`, 22, shut)
  await step('the menu', `await press('#rail-brand')`, `$('#menu')`, 5, `await key('KEY_Escape')`)
  await step('the search in a page', `gLazyFindCommand('onFindCommand')`, `$('findbar:not([hidden])')`, 5, `await key('KEY_Escape')`)
  await step('a message at the bottom', `await press(tabs()[0], { button: 2 }); await wait(400); await choose('star')`, `$('#toast:not([hidden])')`, 5)
  await step('a card about the page', `const place = gBrowser.getNotificationBox(); place.appendNotification('try', { label: 'Something happened', priority: place.PRIORITY_INFO_LOW }, [])`, `$('notification-message')`, 5, `gBrowser.getNotificationBox().removeAllNotifications(true)`)
  await browser.page(`location.href = '/file.thing'`)
  await step('the question about a file', '', 'card()', 25, `card().querySelector('browser').contentDocument.getElementById('no').click()`)
  // Marionette itself would close every message as soon as it opens.
  await browser.chrome(`for (const one of [...Services.obs.enumerateObservers('common-dialog-loaded')]) Services.obs.removeObserver(one, 'common-dialog-loaded')`)
  await step(
    'a message of a page',
    `Services.prompt.asyncConfirm(gBrowser.selectedBrowser.browsingContext, Ci.nsIPrompt.MODAL_TYPE_CONTENT, 'Title', 'Some words')`,
    'card()',
    25,
    `card().querySelector('browser').contentDocument.querySelector('dialog').getButton('cancel').click()`,
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

/** Who draws. Without a graphics card the processor does the blurring, and with most numbers the engine's sums for that are a little too small. Then the page is
 * there twice, once blurred and once as sharp as before. On the desktop that nobody sees Windows lets the engine's program for the card only come without its
 * walls. Where there is no card, both are the same. */
const PAINTERS = { 'the processor draws': { 'gfx.webrender.software': true }, 'the graphics card draws': { 'security.sandbox.gpu.level': 0 } }

/** Points of the window as they are on the screen. Without the caret the engine would draw everything anew, and then the page is missing. */
const SCREEN = `
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), scale = devicePixelRatio
  canvas.width = Math.round(innerWidth * scale); canvas.height = Math.round(innerHeight * scale)
  const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.scale(scale, scale)
  const look = () => pen.drawWindow(window, 0, 0, innerWidth, innerHeight, 'red', pen.DRAWWINDOW_DRAW_CARET | pen.DRAWWINDOW_DRAW_VIEW | pen.DRAWWINDOW_USE_WIDGET_LAYERS)
  const line = (left, right, y) => pen.getImageData(Math.round(left * scale), Math.round(y * scale), Math.round((right - left) * scale), 1).data
  /** The largest step from one point to the next one in a row of them. */
  const edges = (...row) => { const data = line(...row); let most = 0; for (let i = 4; i < data.length; i += 4) most = Math.max(most, Math.abs(data[i] - data[i - 4])); return most }
  /** Which of the three colours is the strongest there, and by how much. */
  const colour = (x, y) => { const [r, g, b] = line(x, x + 1, y); return { red: r - Math.max(g, b), green: g - Math.max(r, b), blue: b - Math.max(r, g) } }
`
const LINES = '<title>Page lines</title><style>html{height:100%;background:repeating-linear-gradient(90deg,#000 0 3px,#fff 3px 6px)}</style>'
const COLOURS = '<title>Page colours</title><style>html{background:#e00000}div{height:100vh}div+div{background:#00c000}</style><div></div><div></div>'

for (const [name, painter] of Object.entries(PAINTERS)) {
  test(`${name}: behind the glass nothing stays sharp`, { timeout: 60_000 }, async t => {
    const browser = await trial(t, { pages: { '/lines': LINES }, settings: { ...painter, 'ui.systemUsesDarkTheme': 1 } })
    await browser.goto(`${browser.web.url}lines`)
    const [beside, behind] = await browser.hands(`${SCREEN} await press('#open-history'); await wait(700); look()
      const win = box($('#history')), page = box(gBrowser.selectedBrowser)
      // At its lower end nothing stands in it.
      return [edges(page.left + 10, page.left + 90, page.bottom - 8), edges(win.left + 30, win.right - 30, win.bottom - 30)]`)
    assert.ok(beside > 200, 'the lines are there')
    assert.ok(behind <= 1, `a step of ${behind} is left of them`)
  })

  test(`${name}: the glass shows what lies behind it at that moment, also another glass`, { timeout: 90_000 }, async t => {
    const browser = await trial(t, { pages: { '/colours': COLOURS }, settings: painter })
    await browser.goto(`${browser.web.url}colours`)
    /** The colour in the middle of the lower end of a window. */
    const under = (id, more = '') => browser.hands(`${SCREEN} ${more}; await wait(700); look(); const win = box($('#${id}')); return colour(win.left + win.width / 2, win.bottom - 30)`)

    assert.ok((await under('history', `await press('#open-history')`)).red > 20, 'the page is red')
    await browser.page('scrollTo(0, innerHeight)')
    assert.ok((await under('history')).green > 20, 'it was scrolled to its green half')
    await browser.page(`document.documentElement.style.background = document.querySelector('div + div').style.background = '#0000e0'`)
    assert.ok((await under('history')).blue > 20, 'now all of it is blue')

    // The second one lies over the first, and lets it through as well as the page beside it.
    const [alone, both] = await browser.hands(`${SCREEN}
      await press('#open-downloads'); await wait(500)
      const [one, other] = ['history', 'downloads'].map(id => $('#' + id))
      for (const [win, left] of [[one, 40], [other, 240]]) Object.assign(win.style, { left: left + 'px', top: '60px', width: '520px', height: '420px' })
      await wait(700); look()
      const [first, second] = [box(one), box(other)]
      const at = x => line(x, x + 1, second.bottom - 30)
      return [[...at(second.right - 40)], [...at(first.right - 40)]]`)
    assert.ok(both.some((value, at) => Math.abs(value - alone[at]) > 3), 'the glass below changes the one above it')
  })

  // The front one goes into its place among the pages, or is turned, which none of ours is. Neither may lose its blur, and it lies over the page and over the other one.
  test(`${name}: over another glass it stays one, whatever happens to it`, { timeout: 60_000 }, async t => {
    const browser = await trial(t, { pages: { '/lines': LINES }, settings: { ...painter, 'ui.systemUsesDarkTheme': 1, 'ui.prefersReducedMotion': 0 } })
    await browser.goto(`${browser.web.url}lines`)
    const [still, turned, going] = await browser.hands(`${SCREEN}
      await press('#open-history'); await wait(400); await press('#open-downloads'); await wait(500)
      const [one, other] = ['history', 'downloads'].map(id => $('#' + id))
      for (const [win, left] of [[one, 40], [other, 300]]) Object.assign(win.style, { left: left + 'px', top: '60px', width: '520px', height: '420px' })
      // Below its middle nothing stands in it.
      const sharp = () => { look(); const { left, top, width, height } = box(other); return edges(left + width * 0.2, left + width * 0.8, top + height * 0.8) }
      await wait(700); const still = sharp()
      other.style.rotate = '3deg'; await wait(700); const turned = sharp()
      other.style.rotate = ''; await wait(400)
      $('#downloads .glass-bar button').click()
      // It has hardly begun then.
      for (const move of other.getAnimations()) move.effect.updateTiming({ duration: 60_000 })
      await wait(700); return [still, turned, sharp(), other.getAnimations().length]`)
    assert.ok(still <= 1, `it stands still, and a step of ${still} is left`)
    assert.ok(turned <= 3, `it is turned, and a step of ${turned} is left`)
    assert.ok(going <= 3, `it goes away, and a step of ${going} is left`)
  })

  test(`${name}: a film that has gone does not stay in the glass`, { timeout: 60_000 }, async t => {
    const film = readFileSync(path.join(engine, 'dom/media/test/gizmo.mp4'))
    const page = '<!doctype html><title>Page film</title><style>body{margin:0;background:#fff}video{position:fixed;inset:0;width:100vw;height:100vh;object-fit:fill}</style><video muted autoplay loop src="/film.mp4"></video>'
    const browser = await trial(t, { pages: { '/film.mp4': { type: 'video/mp4', body: film }, '/film': page }, settings: { ...painter, 'media.autoplay.default': 0 } })
    await browser.goto(`${browser.web.url}film`)
    /** The colour of the lower part of the glass. */
    const look = (before = '') =>
      browser.hands(`${SCREEN} ${before}; await wait(900); look(); const win = box($('#history')), data = line(win.left + 30, win.right - 30, win.bottom - 30), sums = [0, 0, 0]
        data.forEach((value, i) => i % 4 < 3 && (sums[i % 4] += value)); return sums.map(one => Math.round(one / (data.length / 4)))`)
    const away = (one, other) => Math.max(...one.map((value, at) => Math.abs(value - other[at])))
    const playing = await look(`await press('#open-history'); await wait(1500)`)
    // All at once, as on a site that puts its film into a corner. Nothing else changes behind the glass then.
    await browser.page(`Object.assign(document.querySelector('video').style, { width: '200px', height: '150px', right: 'auto', bottom: 'auto' })`)
    const gone = await look()
    // So its picture is made anew.
    const anew = await look(`$('#history').style.width = box($('#history')).width - 20 + 'px'`)
    assert.ok(away(playing, anew) > 5, `the film was there: ${playing}, and without it ${anew}`)
    assert.ok(away(gone, anew) <= 2, `${gone} is left of it, and not ${anew}`)
  })

  test(`${name}: a glass that has gone leaves nothing behind`, { timeout: 60_000 }, async t => {
    const browser = await trial(t, { pages: { '/colours': COLOURS }, settings: painter })
    await browser.goto(`${browser.web.url}colours`)
    const [before, after] = await browser.hands(`${SCREEN}
      const whole = () => { look(); const page = box(gBrowser.selectedBrowser); return [0.2, 0.4, 0.6, 0.8].map(part => [...line(page.left + 4, page.right - 30, page.top + page.height * part)].join()) }
      await wait(500); const before = whole()
      for (const id of ['history', 'settings', 'downloads']) { await press('#open-' + id); await wait(400); $('#' + id + ' .glass-close').click(); await wait(300) }
      await press('#rail-brand'); await wait(300); await key('KEY_Escape')
      mouse('mousemove', [4, innerHeight / 2]); await wait(900)
      return [before, whole()]`)
    const changed = after.flatMap((row, at) => row.split(',').flatMap((value, i) => (value === before[at].split(',')[i] ? [] : [[at, i >> 2]])))
    assert.deepEqual(changed.slice(0, 5), [], `${changed.length} values have changed`)
    assert.deepEqual(await complaints(browser), [])
  })
}

// Whoever draws the page anew for each frame because there is glass over it makes a weak computer slow. Only the engine as Mozilla has compiled it, and that of a
// Mac, still need that (windows.css). Ours falls back to it by itself when something around a glass is more than it can do as a layer (glass.rs), and nobody sees
// that. So the painter is asked to draw a line around each of its pictures here: a green one around a layer, a red one around anything else.
const ONLY_OURS = process.env.BUILD === 'quick' || process.platform === 'darwin'
test('the page stays a layer of its own under the glass', { timeout: 90_000, skip: ONLY_OURS }, async t => {
  const browser = await trial(t, { settings: { ...PAINTERS['the graphics card draws'], 'gfx.webrender.debug.picture-borders': true } })
  const step = (name, open, surface, close) =>
    t.test(name, async () => {
      const [isGlass, edge] = await browser.hands(`${SCREEN}
        ${open}; await wait(700); look()
        const root = ${surface}, isGlass = getComputedStyle(root).backdropFilter !== 'none', page = box(gBrowser.selectedBrowser)
        // The line is three points wide, and lies in the page.
        const edge = colour(page.left + 1.5 / scale, page.top + page.height * 0.6)
        ${close}; await wait(300)
        return [isGlass, edge]`)
      assert.ok(isGlass, 'it is glass')
      assert.ok(edge.green > 150, `the edge of the page is ${JSON.stringify(edge)}`)
    })
  const say = `(await import('chrome://custom/content/toast.mjs')).say('Some words')`
  const card = `const place = gBrowser.getNotificationBox(); place.appendNotification('try', { label: 'Something happened', priority: place.PRIORITY_INFO_LOW }, [])`
  await step('a window', `await press('#open-history')`, `$('#history')`, `$('#history .glass-close').click()`)
  await step('the menu', `await press('#rail-brand')`, `$('#menu')`, `await key('KEY_Escape')`)
  await step('the box', `await press('#rail-search')`, `$('#urlbar > .urlbar-background')`, `await key('KEY_Escape')`)
  await step('the search in a page', `gLazyFindCommand('onFindCommand')`, `$('findbar:not([hidden])')`, `await key('KEY_Escape')`)
  await step('a message at the bottom', say, `$('#toast')`, `$('#toast').hidden = true`)
  await step('a card about the page', card, `$('notification-message')`, `gBrowser.getNotificationBox().removeAllNotifications(true)`)
  await step('a window that comes into sight', `await press('#open-history'); $('#history').animate([{ scale: 0.985, opacity: 0.4 }, { scale: 0.99, opacity: 0.8 }], { duration: 60_000 })`, `$('#history')`, `$('#history .glass-close').click()`)
})
