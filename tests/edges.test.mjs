// The window in each arrangement that is ready, and in one that uses every edge: nothing lies on anything else, nothing reaches out of the window,
// the page has all the room that is left, and what opens beside a button finds room too.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const EVERYWHERE = JSON.stringify({
  edges: {
    top: [['menu', 'space:1', 'search']],
    bar: [['back', 'forward', 'address', 'star']],
    left: [['pages'], ['fold']],
    right: [['downloads'], ['history'], ['line:1'], ['bookmarks']],
    bottom: [['settings', 'space:2', 'reload', 'windows', 'addons', 'controls']],
  },
})
const BELOW = JSON.stringify({ edges: { bar: [['back', 'forward', 'reload', 'address', 'controls']], bottom: [['menu', 'pages', 'addons']] } })

const SIDE = { 'sidebar.verticalTabs': true }
const RIGHT = { ...SIDE, 'sidebar.position_start': false }
const TOP = { 'sidebar.verticalTabs': false }

/** name → the settings that make it */
const ALL = {
  'the usual one': SIDE,
  'the usual one at the right': RIGHT,
  'the usual one at the top': TOP,
  'all at the side': { ...SIDE, 'custom.layout': 'side' },
  'all at the right side': { ...RIGHT, 'custom.layout': 'side' },
  'in one line': { ...TOP, 'custom.layout': 'line' },
  'every edge at once': { ...SIDE, 'custom.layout': EVERYWHERE },
  'the pages below': { ...TOP, 'custom.layout': BELOW },
}

const HELP = `
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const isSeen = one => one.checkVisibility({ visibilityProperty: true }) && box(one).width > 0 && box(one).height > 0
  const crosses = (a, b) => a.left < b.right - 0.6 && b.left < a.right - 0.6 && a.top < b.bottom - 0.6 && b.top < a.bottom - 0.6
  const isIn = (a, b) => a.left >= b.left - 0.6 && a.top >= b.top - 0.6 && a.right <= b.right + 0.6 && a.bottom <= b.bottom + 0.6
  const edges = () => all('[data-edge]').filter(isSeen)
  const parts = () => all('.line > [data-part]').filter(isSeen)
  /** What is wrong with the window as it is now. */
  const look = () => {
    const wrong = []
    const places = parts().filter(one => !/^(space|gap)/.test(one.dataset.part)).map(one => ({ name: one.dataset.part, line: one.closest('.line'), edge: one.closest('[data-edge]'), at: box(one) }))
    for (const [index, one] of places.entries()) {
      for (const other of places.slice(index + 1)) if (crosses(one.at, other.at)) wrong.push(one.name + ' lies on ' + other.name)
      // With large letters and only pictures under each other a column can be higher than the window. Then all of it is moved with the wheel.
      const isLong = document.documentElement.hasAttribute('easy') && one.edge.scrollHeight > one.edge.clientHeight + 1
      if (!isIn(isLong ? { ...one.at, top: 100, bottom: 200 } : one.at, box(one.edge))) wrong.push(one.name + ' reaches out of its edge: ' + JSON.stringify([one.at, box(one.edge)]))
    }
    const all_ = edges().map(edge => [edge.dataset.edge, box(edge)])
    for (const [index, [name, at]] of all_.entries()) {
      for (const [other, there] of all_.slice(index + 1)) if (crosses(at, there)) wrong.push(name + ' lies on ' + other)
      if (at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight) wrong.push(name + ' reaches out of the window')
    }
    // In a folded column, and in a line that is very full, there is only room for the lock. The rest of it is one press away.
    const isFolded = Boolean($('[tight] #page-name')) || (document.documentElement.hasAttribute('narrow') && $('#sidebar-container').contains($('#page-name')))
    // The page has all that is left, up to the line around the window.
    const line = getComputedStyle(document.body).borderTopWidth === '0px' ? 0 : 1
    const side = name => all_.find(([one]) => one === name)?.[1]
    const page = box(gBrowser.selectedBrowser)
    const wanted = { left: side('left')?.right ?? line, right: side('right')?.left ?? innerWidth - line, top: (side('bar') ?? side('top'))?.bottom ?? line, bottom: side('bottom')?.top ?? innerHeight - line }
    for (const [name, value] of Object.entries(wanted)) if (Math.abs(page[name] - value) > 1) wrong.push('the page ends at ' + page[name] + ' and not at ' + value + ' (' + name + ')')
    const buttons = all('.titlebar-buttonbox-container').filter(isSeen).length
    if (buttons !== 1) wrong.push('the window buttons are there ' + buttons + ' times')
    if (!isSeen(isFolded ? $('#page-name') : $('.page-site b'))) wrong.push('nobody sees whose page it is')
    for (const tab of tabs()) if (!isSeen(tab)) wrong.push(tab.label + ' is not in the list')
    return wrong
  }
  const isInWindow = one => { const at = box(one); return at.left >= 0 && at.top >= 0 && at.right <= innerWidth && at.bottom <= innerHeight }
`

/** One arrangement in a browser of its own. */
async function tryOne(t, name, settings) {
  const browser = await trial(t, { settings: { ...settings, 'custom.favourites.bar': false } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)

  await t.test('nothing lies on anything else, in a window of any width, also in Easy mode', async () => {
    const seen = await run(`
      const wrong = {}
      for (const isEasy of [false, true]) {
        Services.prefs.setBoolPref('custom.easy', isEasy)
        for (const width of [480, 640, 820, 1000, 1320, 1700]) {
          window.resizeTo(width, 860); await wait(350)
          const found = look()
          if (found.length) wrong[width + (isEasy ? ' easy' : '')] = found.slice(0, 6)
        }
      }
      Services.prefs.clearUserPref('custom.easy'); window.resizeTo(1320, 860); await wait(400)
      return wrong`)
    assert.deepEqual(seen, {})
  })

  await t.test('the menu and the list of extensions open inside of the window, wherever their buttons are', async () => {
    const seen = await run(`
      const wrong = []
      for (const height of [860, 520]) {
        window.resizeTo(1320, height); await wait(350)
        for (const [button, popup] of [['#rail-brand', '#menu'], ['#unified-extensions-button', '#addons']]) {
          await press(button)
          const open = await until(() => $(popup))
          if (!open) { wrong.push(popup + ' does not open'); continue }
          await wait(200)
          if (!isInWindow(open)) wrong.push(popup + ' reaches out of the window at ' + height + ': ' + JSON.stringify(box(open)))
          if (crosses(box(open), box($(button)))) wrong.push(popup + ' lies on its button at ' + height)
          await key('VK_ESCAPE'); await wait(150)
        }
      }
      window.resizeTo(1320, 860); await wait(350)
      return wrong`)
    assert.deepEqual(seen, [])
  })

  await t.test('the box opens in the middle of the page', async () => {
    const seen = await run(`
      await key('k', { accelKey: true }); await wait(400)
      const at = box($('#urlbar')), page = box(gBrowser.selectedBrowser), field = gURLBar.focused
      await key('VK_ESCAPE'); await wait(200)
      return { off: Math.abs((at.left + at.right) / 2 - (page.left + page.right) / 2) < 2, field, gone: !document.documentElement.hasAttribute('box') }`)
    assert.deepEqual(seen, { off: true, field: true, gone: true })
  })

  await t.test('pages, windows and buttons do their work there', async () => {
    const seen = await run(`
      const had = tabs().length
      await press(tabs()[1]); const second = used()
      await key('t', { accelKey: true }); await wait(500); const opened = tabs().length - had
      gBrowser.removeTab(gBrowser.selectedTab); await wait(300)
      gBrowser.selectedTab = tabs()[0]; await wait(200)
      await key('j', { accelKey: true }); await wait(300); const isOpen = Boolean($('#downloads'))
      const entry = $('#window-entries .window-entry'), stands = entry ? isSeen(entry) : null
      $('#downloads .glass-close').click(); await wait(200)
      return { second, opened, isOpen, stands }`)
    // Where somebody has put them away, windows still open and close.
    assert.deepEqual(seen, { second: 'Page two', opened: 1, isOpen: true, stands: name !== 'the pages below' })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
}

// Two at a time. More of them only wait for each other. Elsewhere the windows of one test share a screen on which only one can be in front.
describe('every arrangement', { concurrency: process.platform === 'win32' ? 2 : 1 }, () => {
  for (const [name, settings] of Object.entries(ALL)) test(name, { timeout: 100_000 }, t => tryOne(t, name, settings))
})
