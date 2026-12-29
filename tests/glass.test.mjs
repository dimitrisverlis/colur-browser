// Whatever floats lets the page through. A ground that nobody meant, for example that of a page inside a card, would be a
// wall in front of the glass, and only pictures would show it. So this counts, at many places of each surface, how much of
// what lies behind is left after all grounds over it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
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

// Without a graphics card the processor does the blurring, and with most numbers the engine's sums for that are a little too
// small. Then the page is there twice, once blurred and once as sharp as before.
test('behind the glass nothing stays sharp, also without a graphics card', { timeout: 60_000 }, async t => {
  const lines = '<title>Page lines</title><style>html{height:100%;background:repeating-linear-gradient(90deg,#000 0 3px,#fff 3px 6px)}</style>'
  const browser = await trial(t, { pages: { '/lines': lines }, settings: { 'gfx.webrender.software': true, 'ui.systemUsesDarkTheme': 1 } })
  await browser.goto(`${browser.web.url}lines`)
  const [beside, behind] = await browser.hands(`await press('#open-history'); await wait(700)
    const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), scale = devicePixelRatio
    canvas.width = Math.round(innerWidth * scale); canvas.height = Math.round(innerHeight * scale)
    const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.scale(scale, scale)
    // As it is on the screen. Without the caret the engine would draw everything anew, and then the page is missing.
    pen.drawWindow(window, 0, 0, innerWidth, innerHeight, 'red', pen.DRAWWINDOW_DRAW_CARET | pen.DRAWWINDOW_DRAW_VIEW | pen.DRAWWINDOW_USE_WIDGET_LAYERS)
    /** The largest step from one point to the next one in a row of them. */
    const edges = (left, right, y) => {
      const { data } = pen.getImageData(Math.round(left * scale), Math.round(y * scale), Math.round((right - left) * scale), 1)
      let most = 0
      for (let i = 4; i < data.length; i += 4) most = Math.max(most, Math.abs(data[i] - data[i - 4]))
      return most
    }
    const win = box($('#history')), page = box(gBrowser.selectedBrowser)
    // At its lower end nothing stands in it.
    return [edges(page.left + 10, page.left + 90, page.bottom - 8), edges(win.left + 30, win.right - 30, win.bottom - 30)]`)
  assert.ok(beside > 200, 'the lines are there')
  assert.ok(behind <= 1, `a step of ${behind} is left of them`)
})
