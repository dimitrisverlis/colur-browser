// Favourites that stand in the window as tiles or as lines: each page opens at its own place, the place stays when the page closes, and pages go there
// from the list and back.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const { prefs } = Services
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const { bookmarks } = PlacesUtils
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const items = (name, win = window) => [...win.document.querySelectorAll('.line > [data-part="kept:' + name + '"] .kept-item')]
  const nameOf = one => one.title.split('\\n')[0]
  const tile = name => all('.line > .kept-part button.kept-item').find(one => nameOf(one) === name)
  /** What stands there: its name, and what its page does now. */
  const tiles = name => items(name).map(one => nameOf(one) + ['open', 'front'].filter(mark => one.hasAttribute(mark)).map(mark => ' ' + mark).join(''))
  const listed = () => gBrowser.visibleTabs.map(tab => tab.label)
  const inFolder = async name => ((await PlacesUtils.promiseBookmarksTree(prefs.getStringPref('custom.kept.folder.' + name))).children ?? []).map(({ title }) => title)
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const undo = async () => { $('#toast .glass-button').click(); await wait(500) }
  const path = () => gBrowser.selectedBrowser.currentURI.pathQueryRef
  const go = async where => { const { currentURI } = gBrowser.selectedBrowser; gBrowser.selectedBrowser.fixupAndLoadURIString(currentURI.prePath + where, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => path() === where); await wait(400) }
  const toPart = async (label, picture) => { await press(tabs().find(tab => tab.label === label && !tab.hidden), { button: 2 }); await until(list); await wait(150); await choose(picture); await wait(500) }
  /** Pulls a page out of the list and lets it go over something, with the engine's own work around it. */
  const pull = async (tab, target) => {
    hands.document = document
    gBrowser.selectedTab = tab; await wait(200)
    await hands.synthesizePlainDragAndDrop({ srcElement: tab, destElement: target, srcX: 40, srcY: 12, stepX: 10, stepY: 10, srcWindow: window, destWindow: window })
    await wait(600)
  }
  /** Drags one thing onto a point of another: 0 is its beginning, 1 its end. */
  const carry = async (from, to, [across, down] = [0.5, 0.5]) => {
    const data = new DataTransfer()
    const send = (target, type, more = {}) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...more }))
    const { left, top, width, height } = to.getBoundingClientRect(), place = { clientX: left + width * across, clientY: top + height * down }
    send(from, 'dragstart'); send(to, 'dragover', place)
    const mark = $('[drop]')?.getAttribute('drop') ?? ($('#kept-landing').hidden ? null : 'line')
    send(to, 'drop', place); send(from, 'dragend')
    await wait(500)
    return mark
  }
`

const LINKS = `<!doctype html><title>Page links</title><a style="position:fixed;left:40px;top:40px" id="here" href="/two">here</a><a style="position:fixed;left:40px;top:100px" id="there">elsewhere</a>
<script>there.href = location.href.replace('127.0.0.1', 'localhost').replace('links', 'three')</script>`

async function begin(t, settings = {}) {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, 'custom.layout': 'side', ...settings }, pages: { '/links': LINKS, '/mail': '<title>Page mail</title>', '/news': '<title>Page news</title>' } })
  return { ...browser, run: (code, ...args) => browser.hands(HELP + code, ...args) }
}

test('pages with a place of their own', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('nothing is seen of it until somebody puts a page there', async () => {
    const seen = await run(`return { parts: all('.line > .kept-part').map(one => [one.dataset.part, box(one).height]), pin: all('.kept-drop').some(one => one.checkVisibility()) }`)
    assert.deepEqual(seen, { parts: [['kept:tiles', 0], ['kept:pins', 0]], pin: false })
  })

  await t.test('from the list for a page it goes to its place, and leaves the list', async () => {
    const seen = await run(`
      await toPart('Page two', 'layout-grid'); const words = said()
      await toPart('Page three', 'pin')
      return { words, tiles: tiles('tiles'), pins: tiles('pins'), listed: listed(), folders: [await inFolder('tiles'), await inFolder('pins')], heading: $('[data-part="kept:pins"] h2').textContent }`)
    assert.deepEqual(seen, { words: 'Added to favourites', tiles: ['Page two open'], pins: ['Page three open'], listed: ['Page one'], folders: [['Page two'], ['Page three']], heading: 'Pinned' })
  })

  await t.test('a press turns to it, the keys count it first, and the list does not show it meanwhile', async () => {
    const seen = await run(`
      const steps = []
      await press(tile('Page two')); steps.push(used(), tiles('tiles')[0], listed().join())
      await key('2', { accelKey: true }); await wait(200); steps.push(used())
      await key('1', { accelKey: true }); await wait(200); steps.push(used())
      await press(tile('Page three')); steps.push(used(), tiles('tiles')[0], tiles('pins')[0])
      return steps`)
    assert.deepEqual(seen, ['Page two', 'Page two open front', 'Page one', 'Page one', 'Page two', 'Page three', 'Page two open', 'Page three open front'])
  })

  await t.test('it stays when its page closes, and opens anew with the next press', async () => {
    const seen = await run(`
      const count = tabs().length
      await key('w', { accelKey: true }); await wait(400); const closed = [tabs().length - count, tiles('pins'), used()]
      await press(tile('Page three')); await until(() => used() === 'Page three')
      await press(tile('Page three'), { button: 1 }); await wait(300); const middleOne = tiles('pins')
      return { closed, middleOne, again: (await press(tile('Page three'), { button: 1 }), await until(() => tabs().some(tab => tab.label === 'Page three')), await wait(200), [tiles('pins')[0], used() !== 'Page three']) }`)
    assert.deepEqual(seen, { closed: [-1, ['Page three'], 'Page one'], middleOne: ['Page three'], again: ['Page three open', true] })
  })

  await t.test('whoever has gone somewhere else in it gets back with one more press', async () => {
    const seen = await run(`
      await toPart('Page one', 'layout-grid'); await press(tile('Page one')); await go('/links')
      const away = path(); await press(tile('Page one')); await until(() => path() === '/')
      const home = path(); await press(tile('Page one')); await wait(300)
      return { away, home, still: path(), tiles: tiles('tiles'), listed: listed().length }`)
    assert.deepEqual(seen, { away: '/links', home: '/', still: '/', tiles: ['Page two open', 'Page one open front'], listed: 0 })
  })

  await t.test('without any page in the list the window stays, and the next page is in the list again', async () => {
    const seen = await run(`
      const steps = [listed().length]
      await key('w', { accelKey: true }); await wait(400); steps.push(used(), window.closed)
      await key('t', { accelKey: true }); await until(() => listed().length === 1); await wait(300)
      gBrowser.removeTab(gBrowser.selectedTab, { isUserTriggered: true }); await wait(400); steps.push(listed().length, window.closed, tiles('tiles').some(one => one.endsWith('front')) || tiles('pins').some(one => one.endsWith('front')))
      return steps`)
    assert.deepEqual(seen, [0, 'Page two', false, 0, false, true])
  })

  await t.test('a link to another site opens in the list, and closing that leads back', async () => {
    const seen = await run(`
      await press(tile('Page two')); await go('/links')
      const { left, top } = box(gBrowser.selectedBrowser), count = tabs().length
      await press([left + 60, top + 110]); await until(() => tabs().length > count); await wait(700)
      const elsewhere = [tabs().length - count, listed().length, gBrowser.selectedTab.hidden]
      if (!gBrowser.selectedTab.hidden) gBrowser.removeTab(gBrowser.selectedTab); else gBrowser.removeTab(gBrowser.visibleTabs[0]); await wait(300)
      const back = [tiles('tiles')[0], path()]
      await press([left + 50, top + 50]); await until(() => path() === '/two'); return { elsewhere: elsewhere.slice(0, 2), back, here: [path(), tabs().length - count] }`)
    assert.deepEqual(seen, { elsewhere: [1, 1], back: ['Page two open front', '/links'], here: ['/two', 0] })
  })

  await t.test('whoever deletes the favourite has its page in the list, and one that was closed by mistake comes back to its place', async () => {
    const seen = await run(`
      await press(tile('Page two'), { button: 2 }); await until(list); await wait(150); await choose('trash-2'); await wait(600)
      const gone = [tiles('tiles'), listed()]
      await undo(); const back = tiles('tiles').map(one => one.split(' open')[0])
      await press(tile('Page one')); await until(() => tiles('tiles').includes('Page one open front')); gBrowser.removeTab(gBrowser.selectedTab); await wait(400)
      const closed = tiles('tiles').find(one => one.startsWith('Page one'))
      await key('t', { accelKey: true, shiftKey: true }); await until(() => tiles('tiles').some(one => one.startsWith('Page one open')))
      return { gone, back, closed, again: tiles('tiles').find(one => one.startsWith('Page one')), listed: listed() }`)
    assert.deepEqual(seen, { gone: [['Page one'], ['Page two']], back: ['Page two', 'Page one'], closed: 'Page one', again: 'Page one open front', listed: ['Page two'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('after the next start each of them has its page again, also those that sleep', { timeout: 120_000 }, async t => {
  const last = { 'browser.startup.page': 3 }
  const first = await begin(t, last)
  const before = await first.run(`
    for (const name of ['Page two', 'Page three']) await toPart(name, 'layout-grid')
    gBrowser.selectedTab = tabs().find(tab => tab.label === 'Page one'); await wait(400); return { tiles: tiles('tiles'), listed: listed() }`)
  assert.deepEqual(before, { tiles: ['Page two open', 'Page three open'], listed: ['Page one'] })
  const { profile, web } = first
  await first.quit()
  await first.exited

  const again = await trial(t, { profile, web, settings: { 'sidebar.verticalTabs': true, 'custom.layout': 'side', ...last } })
  const seen = await again.hands(HELP + `
    await until(() => items('tiles')[1]?.title && listed().includes('Page one')); await wait(1500)
    const count = tabs().length, lost = tabs().filter(tab => tab.hidden && !tab.hasAttribute('kept')).length, asleep = tabs().filter(tab => tab.hasAttribute('pending')).length
    tile('Page three').click(); await until(() => used() === 'Page three'); await wait(300)
    return { lost, asleep, tiles: tiles('tiles'), same: tabs().length === count, listed: listed() }`)
  assert.deepEqual(seen, { lost: 0, asleep: 2, tiles: ['Page two', 'Page three open front'], same: true, listed: ['Page one'] })
  assert.deepEqual(await complaints(again), [])
  await again.quit()
  await again.exited

  // In a window without their part they are pages of the list, and none is lost.
  const third = await trial(t, { profile, web, settings: { 'sidebar.verticalTabs': true, 'custom.layout': '', ...last } })
  const after = await third.hands(HELP + `await until(() => listed().length === 3); await wait(500); return { listed: listed().toSorted(), lost: tabs().filter(tab => tab.hidden).length }`)
  assert.deepEqual(after, { listed: ['Page one', 'Page three', 'Page two'], lost: 0 })
  await third.quit()
  await third.exited
})

test('pulling them about, folders, and other windows', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run, web } = browser

  await t.test('while a page is in somebody’s hand the empty places show where they are, and it can be let go there', async () => {
    const seen = await run(`
      tabs()[1].dispatchEvent(new CustomEvent('dragstart', { bubbles: true })); await wait(100)
      const drops = all('.kept-drop').filter(one => one.checkVisibility()).map(one => [one.textContent, box(one).width > 80]), over = box(all('.kept-drop')[0]).right <= box(all('.kept-drop')[1]).left
      window.dispatchEvent(new DragEvent('dragend', { bubbles: true })); await wait(100)
      const count = tabs().length
      await pull(tabs()[1], $('[data-part="kept:tiles"] .kept-drop').parentElement.parentElement.nextElementSibling ? $('.line > [data-part="kept:tiles"]') : null)
      return { drops, over, gone: all('.kept-drop').some(one => one.checkVisibility()), count: tabs().length - count }`)
    assert.deepEqual([seen.drops, seen.over, seen.gone, seen.count], [[['Essentials', true], ['Pinned', true]], true, false, 0])
  })

  await t.test('a page pulled onto a tile stands beside it, and a tile pulled onto the list is a page there', async () => {
    const seen = await run(`
      if (!tiles('tiles').length) await toPart('Page two', 'layout-grid')
      await pull(tabs().find(tab => tab.label === 'Page three'), tile('Page two')); const both = [tiles('tiles').map(one => one.split(' open')[0]).sort(), listed()]
      const windows = [...Services.wm.getEnumerator('navigator:browser')].length
      const mark = await carry(tile('Page two'), gBrowser.visibleTabs[0], [0.5, 0.1]); const words = said()
      const out = [tiles('tiles').map(one => one.split(' open')[0]), listed(), used()]
      await undo(); return { both, windows, mark, words, out, back: [tiles('tiles').map(one => one.split(' open')[0]).sort(), listed()] }`)
    assert.deepEqual(seen, {
      both: [['Page three', 'Page two'], ['Page one']],
      windows: 1,
      mark: 'line',
      words: 'Taken out of its folder: Page two',
      out: [['Page three'], ['Page two', 'Page one'], 'Page two'],
      back: [['Page three', 'Page two'], ['Page one']],
    })
  })

  await t.test('a folder opens in its place and stays open, and what is pulled onto it goes into it', async () => {
    const seen = await run(`
      await toPart('Page one', 'pin')
      const pins = prefs.getStringPref('custom.kept.folder.pins')
      await bookmarks.insertTree({ guid: pins, children: [{ title: 'Work', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Mail', url: args[0] + 'mail' }] }, { title: 'News', url: args[0] + 'news' }] }); await until(() => tile('Work'))
      const steps = [tiles('pins').join()]
      await press(tile('Work')); steps.push(tiles('pins').join(), tile('Work').ariaExpanded, prefs.getStringPref('custom.kept.opened') !== '')
      const mark = await carry(tile('News'), tile('Work')); await until(() => tiles('pins').length === 4); steps.push(mark, tiles('pins').join())
      await press(tile('Mail')); await until(() => used() === 'Page mail'); steps.push(tiles('pins').find(one => one.startsWith('Mail')))
      tile('Work').focus(); await key('KEY_ArrowDown'); steps.push(nameOf(document.activeElement)); await key('KEY_Delete'); await wait(300); steps.push(tiles('pins').find(one => one.startsWith('Mail')))
      await press(tile('Work')); steps.push(tiles('pins').join())
      return steps`, web.url)
    assert.deepEqual(seen, [
      'Page one open,Work,News',
      'Page one open,Work,Mail,News', 'true', true,
      'into', 'Page one open,Work,Mail,News',
      'Mail open front',
      'Mail', 'Mail',
      'Page one open,Work',
    ])
  })

  await t.test('each window has the same ones with pages of its own, and a closed window brings them back', async () => {
    const seen = await run(`
      const other = OpenBrowserWindow(); await until(() => other.gBrowserInit?.delayedStartupFinished, 15000); await until(() => items('tiles', other)[0]?.title)
      const theirs = () => items('tiles', other).map(one => nameOf(one) + (one.hasAttribute('open') ? ' open' : ''))
      const before = theirs(), mine = tiles('tiles').map(one => one.replace(' front', ''))
      items('tiles', other)[0].click(); await until(() => theirs()[0].endsWith('open')); const after = theirs(), count = other.gBrowser.tabs.length
      other.gBrowser.addTrustedTab(args[0] + 'news'); await wait(700)
      other.close(); await wait(700)
      const again = new Promise(resolve => { const see = win => { Services.obs.removeObserver(see, 'sessionstore-single-window-restored'); resolve(win) }; Services.obs.addObserver(see, 'sessionstore-single-window-restored') })
      SessionStore.undoCloseWindow(0); const third = await Promise.race([again, wait(9000)])
      if (!third) return { before, after, none: true }
      await until(() => items('tiles', third).some(one => one.hasAttribute('front')), 5000)
      const held = third.gBrowser.tabs.filter(tab => tab.hidden).length, shown = third.gBrowser.visibleTabs.length
      third.close(); await wait(400); window.focus()
      return { before, mine, after, count, held, shown }`, web.url)
    const [one, two] = seen.before
    assert.deepEqual(seen, { before: [one, two], mine: seen.mine, after: [`${one} open`, two], count: 2, held: 1, shown: 2 })
  })

  await t.test('a tile says that its page uses the camera, or that an extension uses the page', async () => {
    const seen = await run(`
      const other = gBrowser.addTrustedTab(args[0] + 'news', { skipAnimation: true }); await until(() => other.label === 'Page news')
      const mine = () => items('tiles')[0]; gBrowser.selectedTab = other; await wait(200); mine().click(); await until(() => mine().hasAttribute('front')); const tab = gBrowser.selectedTab
      const say = async (name, value) => { if (value === null) tab.removeAttribute(name); else tab.setAttribute(name, value); gBrowser._tabAttrModified(tab, [name]); await wait(150) }
      gBrowser.selectedTab = other; await wait(200); const told = [mine().dataset.uses, mine().hasAttribute('driven')]
      await say('sharing', 'camera'); const sign = getComputedStyle(mine().querySelector('.kept-sign')); told.push(mine().dataset.uses, sign.display, sign.maskImage.includes('video.svg'), mine().ariaDescription)
      await say('sharing', null); await say('driven', ''); told.push(mine().dataset.uses, mine().hasAttribute('driven'), getComputedStyle(mine().querySelector('.kept-sign')).display); await say('driven', null); told.push(mine().hasAttribute('driven')); return told`, web.url)
    assert.deepEqual(seen, ['', false, 'camera', 'block', true, 'The camera is on', '', true, 'block', false])
  })

  await t.test('a page of theirs stays under a window that opens over it, and a small script of somebody’s works on it', async () => {
    const seen = await run(`
      items('tiles')[0].click(); await until(() => gBrowser.selectedTab.hasAttribute('kept')); const kept = gBrowser.selectedTab, count = tabs().length
      const other = tabs().find(tab => tab.label === 'Page news'); other.querySelector('.tab-window').click(); await wait(500); const under = $('.page-behind') === panel(kept), told = [under, tabs().length === count]
      gBrowser.selectedTab = other; other.querySelector('.tab-window').click(); await wait(400)
      const folder = prefs.getStringPref('custom.kept.folder.tiles'), { guid } = await bookmarks.insert({ parentGuid: folder, type: bookmarks.TYPE_FOLDER, title: 'Scripts' }); await bookmarks.insert({ parentGuid: guid, url: 'javascript:void(document.title = "Changed by hand")', title: 'Rename' }); await wait(500)
      kept.selected || (gBrowser.selectedTab = kept); await wait(200); await press(tile('Scripts')); await until(list); list().activateItem([...list().children].find(one => one.label === 'Rename')); await until(() => gBrowser.selectedTab.label === 'Changed by hand')
      told.push(gBrowser.selectedTab === kept, kept.label, tabs().length === count); await bookmarks.remove(guid); gBrowser.removeTab(other); await wait(400); return told`)
    assert.deepEqual(seen, [true, true, true, 'Changed by hand', true])
  })

  await t.test('without their part in the window their pages are in the list, and as lines or in the bar they work too', async () => {
    const seen = await run(`
      const names = () => tiles('tiles').map(one => one.split(' open')[0]).sort(), steps = []
      await press(tile('Page three')); await until(() => used() === 'Page three')
      const lay = async (edges, ways) => { prefs.setStringPref('custom.layout', JSON.stringify({ edges, ways })); await wait(500) }
      await lay({ left: [['menu'], ['pages']], bar: [['address', 'controls']] }); steps.push(names().length, listed().includes('Page three'), used())
      await lay({ left: [['menu'], ['kept:tiles'], ['pages']], bar: [['address', 'controls']] }, { 'kept:tiles': { as: 'rows', titled: true } }); steps.push(names().join(), box(tile('Page two')).width > 150, $('[data-part="kept:tiles"] h2').checkVisibility())
      await press(tile('Page two')); await until(() => used() === 'Page two'); steps.push(tiles('tiles').find(one => one.startsWith('Page two')))
      await lay({ left: [['pages']], bar: [['kept:tiles', 'address', 'controls']] }); steps.push(box(tile('Page two')).top < 48 && box(tile('Page two')).width < 40, tiles('tiles').find(one => one.startsWith('Page two')))
      // Like links, for whoever wants that.
      await lay({ left: [['kept:tiles'], ['pages']], bar: [['address', 'controls']] }, { 'kept:tiles': { stays: false } }); steps.push(listed().includes('Page two'))
      const count = tabs().length; await press(tile('Page three')); await until(() => path() === '/three'); steps.push(tabs().length - count, gBrowser.selectedTab.hidden)
      return steps`)
    assert.deepEqual(seen, [0, true, 'Page three', 'Page three,Page two', true, true, 'Page two open front', true, 'Page two open front', true, 0, false])
  })

  await t.test('while arranging, the drawer has them and every folder of favourites', async () => {
    const seen = await run(`
      await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [{ title: 'Recipes', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Soup', url: args[0] + 'mail' }] }] }); await wait(400)
      await press([box($('#nav-bar')).left + 3, box($('#nav-bar')).top + 4], { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); await wait(300)
      const chip = title => all('.arrange-chip').find(one => one.textContent === title)
      const there = ['Essentials', 'Pinned', 'Recipes'].map(title => Boolean(chip(title)))
      chip('Recipes').scrollIntoView(); await wait(50); await press(chip('Recipes')); await wait(200)
      const line = tile('Soup'), at = line?.closest('[data-edge]').dataset.edge
      await press($('[data-arrange="kept:tiles"]')); await until(() => $('#arrange-ways')); const ways = all('#arrange-ways [role="switch"], #arrange-ways [role="radio"]').map(one => one.textContent)
      $('#arrange-ways [data-value="rows"]').click(); await wait(300); const as = $('.line > [data-part="kept:tiles"]').dataset.as
      await key('VK_ESCAPE'); await wait(100); await press($('.arrange-body .primary')); await wait(200)
      return { there, at, as, ways }`, web.url)
    assert.deepEqual(seen.there, [false, true, true])
    assert.deepEqual([seen.at, seen.as, seen.ways.slice(0, 2)], ['left', 'rows', ['Tiles', 'Lines with names']])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
