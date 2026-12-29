// A page can be a window over another page, or share the space with it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const space = () => box($('#tabbrowser-tabbox'))
  const place = tab => box(panel(tab))
  const isActive = tab => panel(tab).hasAttribute('active')
  const behind = () => all('.page-behind')
  const bar = tab => { const { left, top, width } = place(tab); return [left + width / 2, top + 20] }
  /** The small button on the entry of a page. */
  const lift = async tab => { mouse('mousemove', middle(tab)); await wait(150); await press(tab.querySelector('.tab-window')); await wait(300) }
  const near = (a, b, by = 1.5) => Math.abs(a - b) <= by
  const browsers = () => [...Services.wm.getEnumerator('navigator:browser')].length
  /** Pulls a page out of the list and lets it go over the page. */
  const pull = async (tab, x, y) => {
    await hands.synthesizePlainDragAndDrop({ srcElement: tab, destElement: gBrowser.selectedBrowser, srcX: 60, srcY: 12, dragEvent: { clientX: x, clientY: y } })
    await wait(500)
  }
`

test('pages as windows', { timeout: 120_000 }, async t => {
  const browser = await trial(t)
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))

  await step('the button on the bar and its second drawing', `await press('#page-shape'); await press(all('.shape-choice')[1]); await wait(400); return [shapes(), used(), isActive(tabs()[0]), Boolean($('#shapes'))]`, ['window full full', 'Page one', true, false])
  await step('both pages in sight are awake, the third one rests', `return tabs().filter(tab => tab.linkedBrowser.docShellIsActive).length`, 2)
  await step('it is moved by its title bar', `const from = place(tabs()[0]), at = bar(tabs()[0]); await drag(at, [at[0] - 120, at[1] + 40]); const to = place(tabs()[0]); return [near(to.left, from.left - 120), near(to.top, from.top + 40), near(to.width, from.width)]`, [true, true, true])
  await step('it is made larger by its corner', `const from = place(tabs()[0]); await drag([from.right + 1, from.bottom + 1], [from.right + 61, from.bottom + 31]); const to = place(tabs()[0]); return [near(to.width, from.width + 60), near(to.height, from.height + 30)]`, [true, true])
  await step('a press in the page behind uses that page, and the window stays', `await press([space().left + 60, space().top + 300]); return [used() !== 'Page one', shapes(), isActive(tabs()[0])]`, [true, 'window full full', false])
  await step('a press in the window uses its page again', `await press(middle(panel(tabs()[0]))); return [used(), isActive(tabs()[0])]`, ['Page one', true])
  await step('let go at the left side it takes half, and the other page has the rest', `await drag(bar(tabs()[0]), [space().left + 3, space().top + 350]); const one = place(tabs()[0]), other = box(behind()[0]); return [shape(tabs()[0]), behind().length, near(one.width + other.width, space().width), near(one.right, other.left), $('#rest h2').textContent.startsWith('Page')]`, ['left', 1, true, true, true])
  await step('the line between them can be pulled', `const from = place(tabs()[0]); await drag([from.right, from.top + 300], [from.right + 150, from.top + 300]); const to = place(tabs()[0]); return [near(to.width, from.width + 150, 3), near(to.width + box(behind()[0]).width, space().width), shape(tabs()[0])]`, [true, true, 'left'])
  await step('another page of the list comes to the other half', `const third = tabs().find(tab => shape(tab) === 'full' && !panel(tab).classList.contains('page-behind')); await press(third); return [used() === third.label, shape(tabs()[0]), $('#rest h2').textContent === third.label, $('#rest').hasAttribute('active')]`, [true, 'left', true, true])
  await step('the button on its entry gives it the whole space again', `await lift(tabs()[0]); const one = place(tabs()[0]); return [shapes(), used(), near(one.width, space().width), near(one.height, space().height), panel(tabs()[0]).getAttribute('style') || null]`, ['full full full', 'Page one', true, true, null])
  await step('it is put away by its own button and comes back from the list', `await lift(tabs()[1]); await press(panel(tabs()[1]).querySelector('.glass-minimise')); await wait(400); for (let n = 0; n < 40 && tabs()[1].linkedBrowser.docShellIsActive; n++) await wait(100); const away = [used() !== 'Page two', panel(tabs()[1]).hasAttribute('away'), tabs()[1].linkedBrowser.docShellIsActive]; const at = box(tabs()[1]); await press([at.left + 50, at.top + at.height / 2]); return [...away, used(), panel(tabs()[1]).hasAttribute('away')]`, [true, true, false, 'Page two', false])
  await step('of two windows the one in use lies above', `const height = tab => Number(getComputedStyle(panel(tab)).zIndex); await lift(tabs()[2]); const first = height(tabs()[2]) > height(tabs()[1]); const at = place(tabs()[1]); await press([at.right - 20, at.bottom - 60]); return [shapes(), first, height(tabs()[1]) > height(tabs()[2]), used()]`, ['full window window', true, true, 'Page two'])
  await step('one of our own windows lies above them, and under them after a press', `const height = element => Number(getComputedStyle(element).zIndex); await press('#open-history'); const above = height($('#history')) > height(panel(tabs()[1])); const at = place(tabs()[1]); await press([at.left + 40, at.bottom - 40]); const under = height($('#history')) < height(panel(tabs()[1])); $('#history .glass-close').click(); return [above, under]`, [true, true])
  await step('when the page behind is closed a window takes its place or stays', `gBrowser.removeTab(tabs()[0]); await wait(500); return [tabs().length, shapes().includes('full')]`, [2, true])
  await step('when the window is closed the page behind is in use', `const win = tabs().find(tab => tab.hasAttribute('floats')); gBrowser.selectedTab = win; await wait(300); panel(win).querySelector('.glass-close').click(); await wait(500); return [shapes(), gBrowser.splitViewBrowsers.length]`, ['full', 0])
  await step('a page alone gets an empty one behind it', `await press('#page-shape'); await press(all('.shape-choice')[3]); await wait(900); return shapes().split(' ').sort()`, ['full', 'right'])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('pages pulled out of the list', { timeout: 120_000 }, async t => {
  const browser = await trial(t)
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))

  await step('let go in the middle it is a window there', `const x = space().left + 600; await pull(tabs()[1], x, space().top + 200); const at = place(tabs()[1]); return [shapes(), used(), near(at.left + at.width / 2, x, 2), browsers(), $('.glass-snap').hidden]`, ['full window full', 'Page two', true, 1, true])
  await step('let go at the right side it takes half', `await pull(tabs()[2], space().right - 4, space().top + 300); return [shapes(), used(), near(place(tabs()[2]).right, space().right), browsers(), $('.glass-snap').hidden]`, ['full window right', 'Page three', true, 1, true])
  await step('the page behind can be pulled as well, and an empty one comes there', `await pull(tabs()[0], space().left + 3, space().top + 300); return [shapes(), tabs().length, browsers()]`, ['left window right full', 4, 1])
  await step('they stay where they were in the list', `return tabs().slice(0, 3).map(tab => tab.label)`, ['Page one', 'Page two', 'Page three'])
  await step(
    'a page that was closed comes back with one press',
    `const count = tabs().length; gBrowser.removeTab(tabs()[1], { isUserTriggered: true }); await wait(500)
     const said = $('#toast').textContent.includes('Page two'); $('#toast button').click(); await wait(1300)
     return [said, tabs().length - count, tabs().some(tab => tab.label === 'Page two'), $('#toast').hidden]`,
    [true, 0, true, true],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('what stays in sight when pages are closed', { timeout: 120_000 }, async t => {
  const browser = await trial(t)
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))
  const labels = `return tabs().map(tab => tab.label)`
  const all = ['Page one', 'Page two', 'Page three']

  // Firefox would turn to the next one in the list, which is Page three.
  await step('a window leaves the page that lay under it', `await lift(tabs()[1]); await press(panel(tabs()[1]).querySelector('.glass-close')); await wait(500); return [used(), shapes()]`, ['Page one', 'full full'])
  await step('and comes back with one press', `$('#toast .glass-button').click(); await wait(1000); ${labels}`, all)
  await step('a window that is alone fills the space', `gBrowser.selectedTab = tabs()[0]; await wait(200); await lift(tabs()[1]); gBrowser.removeAllTabsBut(tabs()[1], { isUserTriggered: true }); await wait(700); return [shapes(), used(), near(place(tabs()[0]).width, space().width), $('#toast').textContent.includes('2 pages')]`, ['full', 'Page two', true, true])
  await step('all that were closed in one go come back with one press', `$('#toast .glass-button').click(); await wait(1500); ${labels}`, all)
  await step('the middle button closes a page, and that can be taken back too', `await press(tabs()[2], { button: 1 }); await wait(300); const count = tabs().length, said = $('#toast').textContent.includes('Page three'); $('#toast .glass-button').click(); await wait(1000); return [count, said, tabs().length]`, [2, true, 3])
  await step(
    'our own windows lie above a page that was a window before',
    `await lift(tabs()[0]); await lift(tabs()[0]); await press('#open-history'); const at = place(tabs()[0]); await press([at.left + 40, at.bottom - 40])
     const height = element => Number(getComputedStyle(element).zIndex) || 0; const under = height(panel(tabs()[0])) < height($('#history')); $('#history .glass-close').click(); return [shape(tabs()[0]), under]`,
    ['full', true],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
