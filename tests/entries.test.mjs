// The windows over the page stand among the open pages and behave as in the taskbar of Workflow Repair.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const entry = name => all('.window-entry').find(one => one.textContent === name)
  const names = () => all('.window-entry').map(one => one.textContent)
  const how = id => { const win = document.getElementById(id); return !win ? 'closed' : win.hasAttribute('away') ? 'away' : win.hasAttribute('active') ? 'in front' : 'open' }
`

for (const place of ['side', 'top']) {
  test(`windows among the pages at the ${place}`, { timeout: 100_000 }, async t => {
    const browser = await trial(t, { settings: { 'sidebar.verticalTabs': place === 'side' } })
    const { hands } = browser
    const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await hands(HELP + code), wanted))

    await step(
      'a tool opens its window, and the window has an entry',
      `await press('#open-downloads'); return [how('downloads'), names(), entry('Downloads').ariaPressed, $('#open-downloads').ariaPressed]`,
      ['in front', ['Downloads'], 'true', 'true'],
    )
    await step(
      'a press on the entry puts it away, and the page has the keyboard',
      `await press(entry('Downloads')); return [how('downloads'), entry('Downloads').hasAttribute('away'), document.activeElement === gBrowser.selectedBrowser]`,
      ['away', true, true],
    )
    await step('another press brings it back', `await press(entry('Downloads')); return [how('downloads'), entry('Downloads').hasAttribute('away')]`, ['in front', false])
    await step(
      'its own button puts it away too',
      `await press($('#downloads .glass-minimise')); const a = how('downloads'); await press(entry('Downloads')); return [a, how('downloads')]`,
      ['away', 'in front'],
    )
    await step('the next window gets the next entry', `await press('#open-history'); return [names(), how('downloads'), how('history')]`, [['Downloads', 'History'], 'open', 'in front'])
    await step('a press on a window behind brings it to the front', `await press(entry('Downloads')); return [how('downloads'), how('history')]`, ['in front', 'open'])
    await step(
      'an entry can be pulled to another place, and that is no press',
      `const [x, y] = middle(entry('History')), [a, b] = middle(entry('Downloads')); await drag([x, y], [x + (a - x) * 1.2, y + (b - y) * 1.2]); return [names(), how('downloads'), how('history')]`,
      [['History', 'Downloads'], 'in front', 'open'],
    )
    await step(
      'the arrows go from entry to entry',
      `entry('History').focus(); await key('KEY_ArrowRight'); const a = document.activeElement.textContent; await key('KEY_End'); await key('KEY_ArrowRight'); return [a, document.activeElement.textContent, all('.window-entry').map(one => one.tabIndex)]`,
      ['Downloads', 'History', [0, -1]],
    )
    await step(
      'its list puts all windows next to each other',
      `await press(entry('History'), { button: 2 }); await choose('layout-grid'); const [a, b] = ['history', 'downloads'].map(id => box(document.getElementById(id))); return [a.right <= b.left, Math.round(a.top - b.top), Math.round(a.height - b.height)]`,
      [true, 0, 0],
    )
    await step(
      'its list puts it away and makes it fill a side',
      `await press(entry('History'), { button: 2 }); await choose('minus'); const a = how('history'); await press(entry('History'), { button: 2 }); await choose('panel-left'); return [a, how('history'), $('#history').getAttribute('zone')]`,
      ['away', 'in front', 'left'],
    )
    await step('the middle button closes it', `await press(entry('History'), { button: 1 }); return [names(), how('history'), $('#open-history').ariaPressed]`, [['Downloads'], 'closed', null])
    await step('the tool of a window in front closes it', `await press(entry('Downloads')); if (how('downloads') === 'away') await press(entry('Downloads')); await press('#open-downloads'); return [names(), how('downloads')]`, [[], 'closed'])

    await step(
      'a window that goes away while it is pulled leaves no shade behind',
      `await press('#open-history'); const { left, top } = box($('#history .glass-bar')), space = box($('#glass-layer')), from = [left + 90, top + 20], to = [space.left + 2, space.top + 300]
       mouse('mousemove', from); mouse('mousedown', from); for (let n = 1; n <= 8; n++) { mouse('mousemove', from.map((at, i) => at + ((to[i] - at) * n) / 8)); await wait(16) }
       const shade = !$('.glass-snap').hidden; await key('KEY_Escape'); const after = $('.glass-snap').hidden; mouse('mouseup', to); await wait(200); return [shade, how('history'), after]`,
      [true, 'closed', true],
    )

    const mark = `const markOf = tab => getComputedStyle(tab.querySelector('.tab-content'), '::after').backgroundColor;`
    await step(
      'a page that is a window has a mark in the list, and a press puts it away',
      `${mark} const tab = tabs()[1]
       mouse('mousemove', middle(tab)); await wait(150)
       tab.querySelector('.tab-window').click(); await wait(400)
       const before = [shapes(), used(), markOf(tab) !== 'rgba(0, 0, 0, 0)']
       const { left, top, height } = box(tab); const name = [left + 50, top + height / 2]
       await press(name); await wait(200)
       const away = [tab.hasAttribute('away'), panel(tab).hasAttribute('away'), used() !== 'Page two', markOf(tab)]
       await press(name); await wait(200)
       return [...before, ...away, tab.hasAttribute('away'), used()]`,
      ['full window full', 'Page two', true, true, true, true, 'rgba(0, 0, 0, 0)', false, 'Page two'],
    )
    await step(
      'all windows are closed at once, and no page is lost',
      `await press('#open-history'); await press(entry('History'), { button: 2 }); await choose('list-x'); return [names(), shapes(), tabs().length]`,
      [[], 'full full full', 3],
    )
    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })
}
