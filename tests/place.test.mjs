// The open pages stand at the side or at the top, and change from one to the other while the browser is in use.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** Where everything lies, in whole pixels, and what is wrong with it. */
const LAYOUT = `
  const layout = () => {
    const seen = element => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 0
    const parts = {
      menu: $('#sidebar-container'), strip: $('#TabsToolbar'), bar: $('#nav-bar'), page: panel(gBrowser.selectedTab),
      buttons: all('.titlebar-buttonbox-container').find(seen), pages: $('#tabbrowser-tabs'), tools: $('.rail-tools'), entries: $('#window-entries'),
    }
    const places = Object.fromEntries(Object.entries(parts).filter(([, part]) => part && seen(part)).map(([name, part]) => { const r = box(part); return [name, [r.left, r.top, r.right, r.bottom].map(Math.round)] }))
    const wrong = []
    const crosses = (a, b) => places[a] && places[b] && places[a][0] < places[b][2] && places[b][0] < places[a][2] && places[a][1] < places[b][3] && places[b][1] < places[a][3]
    for (const [a, b] of [['menu', 'bar'], ['menu', 'page'], ['menu', 'strip'], ['strip', 'bar'], ['strip', 'page'], ['bar', 'page']]) if (crosses(a, b)) wrong.push(a + ' lies over ' + b)
    if (all('.titlebar-buttonbox-container').filter(seen).length !== 1) wrong.push('the window buttons are there ' + all('.titlebar-buttonbox-container').filter(seen).length + ' times')
    for (const tab of tabs()) if (!seen(tab)) wrong.push(tab.label + ' is not in the list')
    for (const [name, [left, top, right, bottom]] of Object.entries(places)) if (left < 0 || top < 0 || right > innerWidth + 1 || bottom > innerHeight + 1) wrong.push(name + ' reaches out of the window')
    // Nothing may stand half behind an edge: every part of the list lies inside of what holds it.
    const holder = places.menu ?? places.strip
    for (const name of ['pages', 'tools', 'entries']) if (places[name] && (places[name][0] < holder[0] || places[name][1] < holder[1] || places[name][2] > holder[2] || places[name][3] > holder[3])) wrong.push(name + ' reaches out of its place')
    const edge = getComputedStyle(document.body).borderTopWidth === '0px' ? 0 : 1
    const [left, top, right, bottom] = places.page
    if (Math.abs(right - (innerWidth - edge)) > 1 || Math.abs(bottom - (innerHeight - edge)) > 1) wrong.push('the page does not reach the edges')
    if (Math.abs(left - (places.menu?.[2] ?? edge)) > 1 || Math.abs(top - places.bar[3]) > 1) wrong.push('there is a gap before the page')
    for (const win of all('.glass-window')) {
      const r = box(win), space = box($('#tabbrowser-tabbox'))
      if (r.left < space.left - 1 || r.top < space.top - 1 || r.right > space.right + 1 || r.bottom > space.bottom + 1) wrong.push(win.id + ' reaches out of the page')
    }
    return { at: places.menu ? 'side' : 'top', wrong, places }
  }
  /** Until all is in its place, which takes longer on a computer with much to do. What is still wrong then stays wrong. */
  const turn = async place => {
    Services.prefs.setBoolPref('sidebar.verticalTabs', place === 'side'); await wait(300)
    for (const end = Date.now() + 3000; Date.now() < end; await wait(50)) { const { at, wrong } = layout(); if (at === place && !wrong.length) break }
    await wait(200)
  }
`

for (const place of ['side', 'top']) {
  const other = place === 'side' ? 'top' : 'side'
  test(`the pages go from the ${place} to the ${other} and back`, { timeout: 100_000 }, async t => {
    const browser = await trial(t, { settings: { 'sidebar.verticalTabs': place === 'side' } })
    const { hands } = browser
    const look = code => hands(LAYOUT + code)
    const fine = (seen, at) => assert.deepEqual([seen.at, seen.wrong], [at, []])

    const first = await look(`gBrowser.pinTab(tabs()[2]); await wait(300); return layout()`)
    fine(first, place)

    await t.test('with nothing else open', async () => {
      fine(await look(`await turn('${other}'); return layout()`), other)
      assert.deepEqual(await look(`await turn('${place}'); return layout()`), first)
    })
    await t.test('while windows are open, which keep their place', async () => {
      await look(`await press('#open-downloads'); await press('#open-settings'); return layout()`)
      const before = await look(`return all('.glass-window').map(one => one.getAttribute('style'))`)
      const there = await look(`await turn('${other}'); return layout()`)
      fine(there, other)
      const back = await look(`await turn('${place}'); return { ...layout(), windows: all('.glass-window').map(one => one.getAttribute('style')) }`)
      fine(back, place)
      assert.deepEqual(back.windows, before)
      await look(`all('.glass-window .glass-close').forEach(one => one.click())`)
    })
    await t.test('from the list for the empty room', async () => {
      const seen = await look(`await press('#nav-bar', { button: 2 }); await choose('${place === 'side' ? 'panel-top' : 'panel-left'}'); await wait(400); return layout()`)
      fine(seen, other)
      fine(await look(`await turn('${place}'); return layout()`), place)
    })
    await t.test('again and again, quickly', async () => {
      const seen = await look(`for (let n = 0; n < 9; n++) { Services.prefs.setBoolPref('sidebar.verticalTabs', n % 2 === ${place === 'side' ? 1 : 0}); await wait(30) } await wait(500); return layout()`)
      fine(seen, other)
    })
    await t.test('the menu can be folded, and pages still go to the top', async () => {
      const seen = await look(`await turn('side'); $('#rail-fold').click(); await wait(300); return layout()`)
      fine(seen, 'side')
      // On a Mac the buttons of the window stand above the pictures.
      assert.equal(seen.places.menu[2] - seen.places.menu[0], process.platform === 'darwin' ? 78 : 60)
      fine(await look(`await turn('top'); return layout()`), 'top')
    })
    await t.test('a page can be opened and closed afterwards', async () => {
      const seen = await look(`await turn('side'); gBrowser.addTrustedTab('about:blank'); await wait(300); gBrowser.removeTab(tabs().at(-1)); await wait(300); return { ...layout(), count: tabs().length, used: used() }`)
      fine(seen, 'side')
      assert.deepEqual([seen.count, seen.used], [3, 'Page one'])
    })
    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })
}
