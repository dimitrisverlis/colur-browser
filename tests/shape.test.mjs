// How large, how round and how far apart everything of the window is, and in which letters: in the window, on our own pages, and never on a page of
// the internet.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const set = async (name, value) => { if (typeof value === 'boolean') prefs.setBoolPref(name, value); else prefs.setStringPref(name, value); await wait(300) }
  const reset = async (...names) => { for (const name of names) prefs.clearUserPref(name); await wait(300) }
  const high = selector => Math.round(box($(selector)).height)
  const page = () => { const { left, top, right, bottom } = box($('#tabbrowser-tabbox')); return [left, top, innerWidth - right, innerHeight - bottom].map(Math.round) }
  const crosses = (a, b) => a.left < b.right - 0.6 && b.left < a.right - 0.6 && a.top < b.bottom - 0.6 && b.top < a.bottom - 0.6
  /** Parts that lie on each other, or reach out of their edge. */
  const wrong = () => {
    const parts = all('.line > [data-part]').filter(one => one.checkVisibility() && box(one).width && !/^(space|gap)/.test(one.dataset.part)), found = []
    parts.forEach((one, at) => { for (const other of parts.slice(at + 1)) if (crosses(box(one), box(other))) found.push(one.dataset.part + ' lies on ' + other.dataset.part); const host = one.closest('[data-edge]'), edge = box(host), own = box(one), isLong = host.scrollHeight > host.clientHeight + 1; if ((!isLong && (own.top < edge.top - 0.6 || own.bottom > edge.bottom + 0.6)) || own.left < edge.left - 0.6 || own.right > edge.right + 0.6) found.push(one.dataset.part + ' reaches out of its edge') })
    return found
  }
`

test('size, corners, room and letters', { timeout: 200_000 }, async t => {
  // On a Mac the bars stay on the whole screen, unless somebody wants it otherwise.
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, 'browser.fullscreen.autohide': true } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)

  await t.test('buttons and lines are closer together or have more room, and nothing lies on anything else', async () => {
    const seen = await run(`
      const said = {}, trouble = []
      const look = () => [high('#nav-bar'), high('#page-star'), high('.tabbrowser-tab .tab-background'), high('#open-downloads')]
      for (const value of ['usual', 'dense', 'roomy']) {
        await set('custom.shape.density', value); said[value] = look()
        for (const layout of ['', 'side', 'line']) for (const width of [640, 1320]) {
          prefs.setBoolPref('sidebar.verticalTabs', layout !== 'line'); await set('custom.layout', layout); window.resizeTo(width, 860); await wait(350)
          const found = wrong(); if (found.length) trouble.push([value, layout, width, ...found.slice(0, 3)].join(' '))
        }
        prefs.setBoolPref('sidebar.verticalTabs', true); await set('custom.layout', ''); window.resizeTo(1320, 860); await wait(300)
      }
      // Easy mode has sizes of its own.
      await set('custom.easy', true); said.easy = look(); await reset('custom.easy', 'custom.shape.density'); said.again = look()
      return { ...said, trouble }`)
    assert.deepEqual(seen, { usual: [48, 36, 36, 32], dense: [41, 30, 30, 28], roomy: [56, 42, 44, 38], easy: [60, 44, 46, 42], again: [48, 36, 36, 32], trouble: [] })
  })

  await t.test('corners are straight or round, in the window and on our own pages, and no page of the internet hears of it', async () => {
    const outside = await browser.page(`const { documentElement: root } = document; return ['--shape-round', '--shape-letters'].map(name => getComputedStyle(root).getPropertyValue(name)).join()`)
    const seen = await run(`
      const radius = () => { const { borderRadius } = getComputedStyle($('#page-star')); return Math.round(parseFloat(borderRadius) * 10) / 10 }
      const said = [radius()]; await set('custom.shape.corners', 'straight'); said.push(radius()); await set('custom.shape.corners', 'round'); said.push(radius()); return said`)
    const still = await browser.page(`return getComputedStyle(document.documentElement).getPropertyValue('--shape-round')`)
    await browser.goto('about:home')
    const home = await browser.page(`return getComputedStyle(document.documentElement).getPropertyValue('--look-round').trim()`)
    await run(`await reset('custom.shape.corners')`)
    const after = await browser.page(`return getComputedStyle(document.documentElement).getPropertyValue('--look-round').trim()`)
    await browser.goto(browser.web.url)
    assert.deepEqual({ outside, seen, still, home, after }, { outside: ',', seen: [5, 0, 8.5], still: '', home: '1.7', after: '1' })
  })

  await t.test('other letters go to the window and to our pages, and a strange name breaks nothing', async () => {
    const seen = await run(`
      const face = () => getComputedStyle($('#rail-search')).fontFamily.split(',')[0].replaceAll('"', ''), said = [face()]
      await set('custom.shape.letters', 'Georgia'); said.push(face())
      await set('custom.shape.letters', 'x"; } * { display: none } :root { --a: "'); said.push($('#nav-bar').checkVisibility())
      await reset('custom.shape.letters'); said.push(face()); return said`)
    assert.deepEqual(seen, ['Fira Sans', 'Georgia', true, 'Fira Sans'])
  })

  await t.test('there can be some room around the page, wherever everything else stands', async () => {
    const seen = await run(`
      const said = {}; const usual = page()
      await set('custom.shape.gap', 'small'); said.small = page().map((one, at) => one - usual[at]); await set('custom.shape.gap', 'large'); said.large = page().map((one, at) => one - usual[at])
      said.round = getComputedStyle($('#tabbrowser-tabbox')).borderRadius
      await set('custom.layout', 'side'); said.side = [page()[1], page()[2], page()[3]].map(one => Math.abs(one - 12) <= 1)
      gBrowser.selectedBrowser.focus(); window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(400); said.whole = page(); window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(400)
      await reset('custom.layout', 'custom.shape.gap'); said.again = page().join() === usual.join(); return said`)
    assert.deepEqual(seen, { small: [6, 1, 6, 6], large: [12, 1, 12, 12], round: '8px', side: [true, true, true], whole: [0, 0, 0, 0], again: true })
  })

  await t.test('bars that stay on the whole screen stand beside the page, and those that leave lie over it', async () => {
    const seen = await run(`
      const whole = async work => { window.fullScreen = true; await until(() => document.documentElement.getAttribute('sizemode') === 'fullscreen'); await wait(600); const found = await work(); window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(400); return found }
      const about = () => { const [left, top] = page(), side = box($('#sidebar-container')), bar = box($('#nav-bar')); return { left, top, width: Math.round(side.width), height: Math.round(bar.bottom), isSeen: side.right > 0 && bar.bottom > 0 } }
      gBrowser.selectedBrowser.focus(); await set('browser.fullscreen.autohide', false); const stays = await whole(about); await set('browser.fullscreen.autohide', true); const leaves = await whole(about); await reset('browser.fullscreen.autohide'); return { stays, leaves }`)
    assert.ok(seen.stays.isSeen && seen.stays.width > 100 && Math.abs(seen.stays.left - seen.stays.width) <= 1 && Math.abs(seen.stays.top - seen.stays.height) <= 1, JSON.stringify(seen))
    assert.deepEqual([seen.leaves.left, seen.leaves.top, seen.leaves.isSeen], [0, 0, false], JSON.stringify(seen))
  })

  await t.test('less of the page shows through what floats, for whoever wants that', async () => {
    const seen = await run(`
      await press('#rail-brand'); const alpha = () => { const { backgroundColor: colour } = getComputedStyle($('#menu')); const canvas = new OffscreenCanvas(1, 1).getContext('2d'); canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1); return canvas.getImageData(0, 0, 1, 1).data[3] / 255 }
      const usual = alpha(); await set('custom.shape.cover', 'less'); const less = alpha(); await reset('custom.shape.cover'); await key('KEY_Escape'); return [less > usual + 0.05, less < 1]`)
    assert.deepEqual(seen, [true, true])
  })

  await t.test('all of it stands in the drawer too, and is taken back there like everything else', async () => {
    const seen = await run(`
      await press([box($('#nav-bar')).left + 3, box($('#nav-bar')).top + 4], { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); await wait(250)
      $('.arrange-tabs [data-side="shape"]').click(); await wait(100)
      const rows = all('.arrange-side [data-setting]').map(one => one.dataset.setting).join(' ')
      $('[data-setting="density"] [data-value="dense"]').click(); await wait(250); const said = [high('#nav-bar')]
      $('[data-setting="corners"] [data-value="round"]').click(); await wait(250)
      const [undo] = all('.arrange-body > footer > .glass-control'), [before] = all('.arrange-body > footer > .glass-button')
      await press(undo); said.push(prefs.getStringPref('custom.shape.corners'), high('#nav-bar')); await press(undo); said.push(high('#nav-bar'), undo.disabled)
      $('[data-setting="density"] [data-value="roomy"]').click(); await wait(250); await press(before); said.push(high('#nav-bar'))
      await press($('.arrange-body .primary')); await reset('custom.shape.density', 'custom.shape.corners'); return { rows, said }`)
    assert.deepEqual(seen, { rows: 'theme density corners pageGap windowLetters glass glassCover', said: [41, 'usual', 41, 48, true, 48] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
