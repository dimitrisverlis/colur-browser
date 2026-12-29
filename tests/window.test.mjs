// The window itself: nothing in it may be drawn by a style of Firefox, and the small windows of pages have our bar too.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

// Goes through everything that can be seen and looks up which rule decides each of its properties.
const PAINTERS = `
  const found = new Set()
  const sheetOf = rule => { let sheet = rule.parentStyleSheet; while (sheet?.parentStyleSheet && !sheet.href) sheet = sheet.parentStyleSheet; return sheet?.href ?? '' }
  const look = (element, pseudo = '') => {
    const winners = new Map()
    for (const rule of InspectorUtils.getMatchingCSSRules(element, pseudo)) {
      const style = rule.style ?? rule
      for (let at = 0; at < (style?.length ?? 0); at++) {
        const property = style[at], important = style.getPropertyPriority(property) === 'important'
        if (!winners.get(property)?.important || important) winners.set(property, { rule, important })
      }
    }
    for (const [property, { rule }] of winners) if (/^chrome:\\/\\/browser\\/(skin|content)\\//.test(sheetOf(rule))) found.add(sheetOf(rule) + ' ' + rule.selectorText + ' ' + property)
  }
  const walk = element => {
    look(element)
    for (const pseudo of ['::before', '::after']) if (getComputedStyle(element, pseudo).content !== 'none') look(element, pseudo)
    for (const child of [...(element.openOrClosedShadowRoot?.children ?? []), ...element.children]) if (child.checkVisibility()) walk(child)
  }
  walk(document.documentElement)
  return [...found]
`

for (const place of ['side', 'top']) {
  test(`our own look, with the pages at the ${place}`, { timeout: 60_000 }, async t => {
    const browser = await trial(t, { settings: { 'sidebar.verticalTabs': place === 'side' } })
    await t.test('no style of Firefox decides anything in the window', async () => {
      await browser.hands(`gBrowser.pinTab(tabs()[1]); await press('#open-settings'); await press('#open-history'); await wait(500)`)
      assert.deepEqual(await browser.hands(PAINTERS), [])
    })
    await t.test('nor in the box', async () => {
      await browser.hands(`await key('k', { accelKey: true }); await wait(500)`)
      assert.deepEqual(await browser.hands(PAINTERS), [])
    })
    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })
}

test('a small window that a page opens', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { pages: { '/opens': `<!doctype html><title>Page opens</title><button style="margin:40px" onclick="open('/two', 'small', 'width=460,height=380')">Sign in</button>` } })
  await browser.goto(`${browser.web.url}opens`)
  const small = `const small = [...Services.wm.getEnumerator('navigator:browser')].find(one => !one.toolbar.visible), part = selector => small?.document.querySelector(selector)
    const sees = selector => Boolean(part(selector)?.checkVisibility({ visibilityProperty: true }) && box(part(selector)).width);`

  await t.test('it has our bar with the name of the page and all its buttons', async () => {
    const spot = JSON.parse(await browser.page(`const r = document.querySelector('button').getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2])`))
    const seen = await browser.hands(
      `const { left, top } = box(gBrowser.selectedBrowser); await press([left + args[0][0], top + args[0][1]]); await wait(1800); ${small}
       return { name: part('#page-name strong').textContent, buttons: ['.titlebar-min', '.titlebar-max', '.titlebar-close'].map(name => sees('#nav-bar ' + name)), list: sees('#TabsToolbar'), shape: sees('#page-shape'), bar: small.document.documentElement.hasAttribute('customtitlebar'), wide: part('body').scrollWidth <= small.innerWidth }`,
      spot,
    )
    assert.deepEqual(seen, { name: 'Page two', buttons: [true, true, true], list: false, shape: false, bar: true, wide: true })
  })
  await t.test('it closes with its button', async () => {
    assert.equal(await browser.hands(`${small} part('#nav-bar .titlebar-close').doCommand(); await wait(800); return small.closed`), true)
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('a long address', { timeout: 60_000 }, async t => {
  const address = `/news/2026/12/23/${'an-address-that-does-not-fit-'.repeat(8)}.html`
  const browser = await trial(t, { pages: { [address]: '<title>Page long</title>' } })
  await browser.goto(browser.web.url + address.slice(1))
  await t.test('the box shows its beginning, and all of it is chosen', async () => {
    const seen = await browser.hands(`await press('#page-name'); await wait(400); const { scrollLeft, scrollWidth, clientWidth, selectionStart, selectionEnd, value } = gURLBar.inputField; return [scrollLeft, scrollWidth > clientWidth, selectionStart, selectionEnd === value.length]`)
    assert.deepEqual(seen, [0, true, 0, true])
  })
})

test('a maximised window has its line on all four sides, whatever opens in it', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { settings: { 'ui.systemUsesDarkTheme': 0 } })
  /** How much of each side is blue in a picture of the window, as a part of a hundred. */
  const lines = async () =>
    browser.page(
      `const image = new Image(); image.src = 'data:image/png;base64,' + args[0]; await image.decode()
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true }); pen.drawImage(image, 0, 0); const { width, height } = image
      const share = points => Math.round((100 * points.filter(([x, y]) => { const [red, , blue] = pen.getImageData(Math.floor(x), Math.floor(y), 1, 1).data; return blue > 150 && blue - red > 90 }).length) / points.length)
      const along = Array.from({ length: 60 }, (_, at) => (at + 0.5) / 60)
      return { top: share(along.map(part => [part * width, 1])), right: share(along.map(part => [width - 2, part * height])), bottom: share(along.map(part => [part * width, height - 2])), left: share(along.map(part => [1, part * height])) }`,
      (await browser.screenshot()).toString('base64'),
    )
  await browser.hands('window.maximize(); await wait(900)')
  const seen = { nothing: await lines() }
  for (const [name, button] of [['menu', '#rail-brand'], ['extensions', '#unified-extensions-button']]) {
    await browser.hands(`$('${button}').click(); await wait(500)`)
    seen[name] = [await browser.hands(`return Boolean($('.popup'))`), await lines()]
    await browser.hands(`await key('VK_ESCAPE'); await wait(200)`)
  }
  const whole = { top: 100, right: 100, bottom: 100, left: 100 }
  assert.deepEqual(seen, { nothing: whole, menu: [true, whole], extensions: [true, whole] })
})
