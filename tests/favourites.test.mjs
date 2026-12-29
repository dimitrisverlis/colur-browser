// The favourites: their window with folders, what can be done with each one and taken back, and those that stand beside the address.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const isMac = process.platform === 'darwin'
/** On a Mac the bars stay beside the page on the whole screen, except for whoever wants them to leave as everywhere else. */
const LEAVE = { 'browser.fullscreen.autohide': true }

const HELP = `
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const { bookmarks } = PlacesUtils
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const names = nodes => (nodes ?? []).map(one => one.typeCode === bookmarks.TYPE_FOLDER ? [one.title, ...names(one.children)] : one.title)
  const inside = async guid => names((await PlacesUtils.promiseBookmarksTree(guid)).children)
  const kept = async () => ({ bar: await inside(bookmarks.toolbarGuid), other: await inside(bookmarks.unfiledGuid) })
  const win = () => $('#bookmarks')
  const rows = () => [...win().querySelectorAll('.glass-list li')].map(one => [one.querySelector('.glass-title')?.textContent, one.querySelector('.glass-note')?.textContent])
  const row = name => [...win().querySelectorAll('.glass-list li')].find(one => one.querySelector('.glass-title')?.textContent === name)
  const way = () => [...win().querySelectorAll('.kept-step')].map(one => one.textContent)
  const show = async () => { if (!win()) await press('#open-bookmarks'); await until(() => win()?.querySelector('li')); await wait(150) }
  const menuOf = async name => { await press(row(name).querySelector('.glass-control')); await until(list) }
  const lines = () => [...list().querySelectorAll(':scope > .click-part > .click-line')].map(one => one.label)
  const undo = async () => { $('#toast .glass-button').click(); await wait(300) }
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const at = () => document.activeElement.querySelector?.('.glass-title')?.textContent ?? (document.activeElement.id || document.activeElement.localName)
  const bar = () => [...document.querySelectorAll('#favourites-bar .bar-item:not([hidden])')].map(one => one.textContent)
  const onBar = name => [...document.querySelectorAll('#favourites-bar .bar-item')].find(one => one.textContent === name)
  /** Pulls an open page out of the list and lets it go over something, with the engine's own work around it. */
  const pull = async (tab, target) => {
    hands.document = document
    gBrowser.selectedTab = tab; await wait(200)
    await hands.synthesizePlainDragAndDrop({ srcElement: tab, destElement: target, srcX: 40, srcY: 12, stepX: 10, stepY: 10, srcWindow: window, destWindow: window })
    await wait(500)
  }
  /** Drags one thing onto a point of another: 0 is its beginning, 1 its end. */
  const carry = async (from, to, at = 0.5, isAcross = false) => {
    const data = new DataTransfer()
    const send = (target, type, more = {}) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...more }))
    const { left, top, width, height } = to.getBoundingClientRect()
    const place = isAcross ? { clientX: left + width * at, clientY: top + height / 2 } : { clientX: left + width / 2, clientY: top + height * at }
    send(from, 'dragstart')
    send(to, 'dragover', place)
    const mark = $('[drop]')?.getAttribute('drop') ?? null
    send(to, 'drop', place)
    send(from, 'dragend')
    await wait(300)
    return mark
  }
`

test('favourites', { timeout: 100_000 }, async t => {
  const browser = await trial(t, { settings: LEAVE })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const { url } = browser.web

  await t.test('without any, the window says how to begin, and leads to the other browser', async () => {
    const seen = await run(`await press('#open-bookmarks'); await until(() => win()?.querySelector('.glass-empty')); const words = win().querySelector('.glass-empty').textContent; await press(win().querySelector('.glass-empty .glass-button')); const isOpen = Boolean(await until(() => $('#moving'))); $('#moving .glass-close').click(); return { words, isOpen }`)
    assert.deepEqual(seen, { words: 'You have no favourites yetPress the star while you are on a page to keep it here.From another browser', isOpen: true })
  })

  await run(
    `const day = 24 * 60 * 60 * 1000, page = (title, at, days) => ({ title, url: args[0] + at, dateAdded: new Date(Date.now() - days * day) }), folder = (title, ...children) => ({ type: bookmarks.TYPE_FOLDER, title, children })
     await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: [page('Bank', 'bank', 9), folder('Work', page('Mail', 'mail', 8), page('Notes', 'notes', 7)), page('Weather', 'weather', 6)] })
     await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [page('Older', 'older', 5), folder('Recipes', page('Bread', 'bread', 4), folder('Sweet', page('Cake', 'cake', 3), page('Ice', 'ice', 2)), page('Soup', 'soup', 2)), page('Newer', 'two', 1)] })`,
    url,
  )

  await t.test('at the top stand the bar, the own folders, and the pages with the newest first', async () => {
    assert.deepEqual(await run(`await show(); return { rows: rows(), way: way() }`), {
      rows: [
        ['Favourites bar', '4 pages'],
        ['Recipes', '4 pages'],
        ['Newer', '127.0.0.1'],
        ['Older', '127.0.0.1'],
      ],
      way: ['Favourites'],
    })
  })

  await t.test('a folder opens in place, and the way back stands above it', async () => {
    const seen = await run(`await press(row('Recipes').querySelector('.kept-main')); await press(row('Sweet').querySelector('.kept-main')); const deep = { rows: rows().map(([name]) => name), way: way() }; await press(all('#bookmarks .kept-step')[1]); return { deep, back: rows().map(([name]) => name) }`)
    assert.deepEqual(seen, { deep: { rows: ['Cake', 'Ice'], way: ['Favourites', 'Recipes', 'Sweet'] }, back: ['Bread', 'Sweet', 'Soup'] })
  })

  await t.test('the keyboard alone is enough', async () => {
    const seen = await run(`
      win().querySelector('.glass-search input').focus()
      const steps = []
      await key('VK_DOWN'); steps.push(at())
      await key('VK_DOWN'); await key('VK_RETURN'); await wait(150); steps.push(way().at(-1), at())
      // On a Mac that key deletes.
      await key(${isMac ? "'VK_UP', { accelKey: true }" : "'VK_BACK_SPACE'"}); await wait(150); steps.push(way().at(-1), at())
      return steps`)
    // Back in the folder outside, the keyboard is on the one from which it came.
    assert.deepEqual(seen, ['Bread', 'Sweet', 'Cake', 'Recipes', 'Sweet'])
  })

  await t.test('the search looks into every folder and says where it was', async () => {
    const seen = await run(`const field = win().querySelector('.glass-search input'); field.focus(); await type('ca'); const found = rows(); field.value = ''; field.dispatchEvent(new Event('input')); return found`)
    assert.deepEqual(seen, [['Cake', '127.0.0.1  ·  Sweet']])
  })

  await t.test('one gets another name, also with the keyboard', async () => {
    const seen = await run(`
      await menuOf('Bread'); const offered = lines(); await choose('pencil'); await wait(200)
      const field = win().querySelector('.kept-name'); field.value = ''; await type('Dark bread'); await key('VK_RETURN'); await wait(300)
      const after = rows().map(([name]) => name), keyboard = at()
      row('Soup').querySelector('.kept-main').focus(); await key('VK_F2'); await type('x'); await key('VK_ESCAPE'); await wait(300)
      return { offered, after, keyboard, given: rows().map(([name]) => name), isOpen: Boolean(win()) }`)
    assert.deepEqual(seen, { offered: ['In a new page', 'Change the name', 'Move to', 'Delete'], after: ['Dark bread', 'Sweet', 'Soup'], keyboard: 'Dark bread', given: ['Dark bread', 'Sweet', 'Soup'], isOpen: true })
  })

  await t.test('whoever goes elsewhere while they write a name keeps it, stays where they went, and can take it back', async () => {
    const seen = await run(`
      const field = win().querySelector('.glass-search input')
      row('Soup').querySelector('.kept-main').focus(); await key('VK_F2'); await type('Fish'); await press(field); await wait(200); await type('q')
      const typed = field.value; field.value = ''; field.dispatchEvent(new Event('input')); const named = rows().map(([name]) => name), words = said()
      await undo(); const back = rows().map(([name]) => name)
      // A slow press on another line, while the name is still being written.
      row('Soup').querySelector('.kept-main').focus(); await key('VK_F2'); await type('Fish')
      const there = middle(row('Sweet').querySelector('.kept-main')); mouse('mousemove', there); mouse('mousedown', there); await wait(250); mouse('mouseup', there); await wait(300)
      const open = way().at(-1); await press(all('#bookmarks .kept-step')[1]); await undo()
      return { typed, named, words, back, open, end: rows().map(([name]) => name) }`)
    assert.deepEqual(seen, { typed: 'q', named: ['Dark bread', 'Sweet', 'Fish'], words: 'New name: Fish', back: ['Dark bread', 'Sweet', 'Soup'], open: 'Sweet', end: ['Dark bread', 'Sweet', 'Soup'] })
  })

  await t.test('after one was deleted with the keyboard the next one has it', async () => {
    const seen = await run(`row('Dark bread').querySelector('.kept-main').focus(); await key('VK_DELETE'); await wait(400); const next = [at(), rows().map(([name]) => name)]; await undo(); return { next, back: rows().map(([name]) => name) }`)
    assert.deepEqual(seen, { next: ['Sweet', ['Sweet', 'Soup']], back: ['Dark bread', 'Sweet', 'Soup'] })
  })

  await t.test('a folder that was deleted comes back with everything in it, to where it was', async () => {
    const seen = await run(`
      const ids = async () => { const { guid, dateAdded } = await bookmarks.fetch({ url: args[0] + 'cake' }); return [guid, dateAdded.getTime()] }
      const before = await ids()
      await menuOf('Sweet'); await choose('trash-2'); await wait(300)
      const words = said(), gone = (await kept()).other
      await undo()
      return { words, gone, back: (await kept()).other, same: String(before) === String(await ids()) }`, url)
    assert.deepEqual(seen, {
      words: 'Deleted: Sweet',
      gone: ['Older', ['Recipes', 'Dark bread', 'Soup'], 'Newer'],
      back: ['Older', ['Recipes', 'Dark bread', ['Sweet', 'Cake', 'Ice'], 'Soup'], 'Newer'],
      same: true,
    })
  })

  await t.test('one goes into another folder from its list, and comes back', async () => {
    const seen = await run(`
      await menuOf('Soup')
      const move = [...list().querySelectorAll('menu')].find(one => one.label === 'Move to')
      const places = [...move.menupopup.children].map(one => [one.label, one.disabled])
      move.menupopup.children[3].doCommand(); list().hidePopup(); await wait(300)
      const words = said(), there = (await kept()).bar
      await undo()
      return { places, words, there, back: (await kept()).other }`)
    assert.deepEqual(seen, {
      places: [
        ['Outside of folders', false],
        ['Recipes', true],
        ['Sweet', false],
        ['Favourites bar', false],
        ['Work', false],
      ],
      words: 'Moved to the favourites bar: Soup',
      there: ['Bank', ['Work', 'Mail', 'Notes'], 'Weather', 'Soup'],
      back: ['Older', ['Recipes', 'Dark bread', ['Sweet', 'Cake', 'Ice'], 'Soup'], 'Newer'],
    })
  })

  await t.test('a new folder is there at once and waits for its name', async () => {
    const seen = await run(`await press('#bookmarks .kept-way > .glass-control'); await until(() => win().querySelector('.kept-name')); await type('Fish'); await key('VK_RETURN'); await wait(300); const made = said(); await undo(); const gone = (await kept()).other[1]; await press('#bookmarks .kept-way > .glass-control'); await until(() => win().querySelector('.kept-name')); await type('Fish'); await key('VK_RETURN'); await wait(300); return { made, gone, rows: rows(), other: (await kept()).other }`)
    assert.deepEqual(seen, {
      made: 'New folder: Fish',
      gone: ['Recipes', 'Dark bread', ['Sweet', 'Cake', 'Ice'], 'Soup'],
      rows: [
        ['Fish', 'no pages'],
        ['Dark bread', '127.0.0.1'],
        ['Sweet', '2 pages'],
        ['Soup', '127.0.0.1'],
      ],
      other: ['Older', ['Recipes', ['Fish'], 'Dark bread', ['Sweet', 'Cake', 'Ice'], 'Soup'], 'Newer'],
    })
  })

  await t.test('dragging puts one into a folder, or between two others', async () => {
    const seen = await run(`
      const marks = [await carry(row('Soup'), row('Fish'))]
      marks.push(await carry(row('Sweet'), row('Dark bread'), 0.1)); const words = [said()]
      // Also another place in the same folder can be taken back.
      await undo(); const back = (await kept()).other[1].slice(1); await carry(row('Sweet'), row('Dark bread'), 0.1)
      marks.push(await carry(row('Fish'), row('Dark bread'), 0.9))
      marks.push(await carry(row('Sweet'), all('#bookmarks .kept-step')[0])); words.push(said())
      const other = (await kept()).other
      // A folder cannot go into itself.
      await press(row('Fish').querySelector('.kept-main')); await carry(all('#bookmarks .kept-step')[1], row('Soup'))
      return { marks, words, back, other, same: String((await kept()).other) === String(other) }`)
    assert.deepEqual(seen, { marks: ['into', 'before', 'after', 'into'], words: ['Moved: Sweet', 'Taken out of its folder: Sweet'], back: [['Fish', 'Soup'], 'Dark bread', ['Sweet', 'Cake', 'Ice']], other: ['Older', ['Recipes', 'Dark bread', ['Fish', 'Soup']], 'Newer', ['Sweet', 'Cake', 'Ice']], same: true })
  })

  await t.test('the star takes a page out, and one press puts it back exactly where it was', async () => {
    const seen = await run(`
      $('#bookmarks .glass-close').click()
      gBrowser.selectedTab = tabs()[1]; await until(() => $('#page-star').ariaPressed === 'true')
      const { guid, dateAdded } = await bookmarks.fetch({ url: args[0] + 'two' })
      await press('#page-star'); const gone = (await kept()).other
      await undo()
      const back = await bookmarks.fetch({ url: args[0] + 'two' })
      return { gone, back: (await kept()).other, same: back.guid === guid && back.dateAdded.getTime() === dateAdded.getTime() }`, url)
    assert.deepEqual(seen, { gone: ['Older', ['Recipes', 'Dark bread', ['Fish', 'Soup']], ['Sweet', 'Cake', 'Ice']], back: ['Older', ['Recipes', 'Dark bread', ['Fish', 'Soup']], 'Newer', ['Sweet', 'Cake', 'Ice']], same: true })
  })

  await t.test('with Ctrl Shift B they stand beside the address, and the page loses nothing for them', async () => {
    const seen = await run(`
      const page = () => box($('#tabbrowser-tabbox')).top, before = page(), wasSeen = $('#favourites-bar').checkVisibility()
      await key('b', { accelKey: true, shiftKey: true }); await until(() => bar().length); await wait(200)
      const line = box($('#nav-bar')), place = box($('#favourites-bar')), last = all('#page-bar > *').filter(one => box(one).width).at(-1), next = $('#unified-extensions-button')
      return { wasSeen, moved: page() - before, isInLine: place.top >= line.top && place.bottom <= line.bottom, isBeside: place.left >= box(last).right && place.right <= box(next).left, bar: bar() }`)
    assert.deepEqual(seen, { wasSeen: false, moved: 0, isInLine: true, isBeside: true, bar: ['Bank', 'Work', 'Weather'] })
  })

  await t.test('each of them stays in its place, whichever page is open', async () => {
    const seen = await run(`
      const places = () => all('#favourites-bar .bar-item').map(one => Math.round(box(one).left)).join(), seen = [places()], before = gBrowser.selectedTab
      // One that cannot be kept, a page with a long name, and one that can be read without its pictures.
      const blank = gBrowser.addTrustedTab('about:license'); gBrowser.selectedTab = blank; await wait(700); seen.push(places())
      gBrowser.selectedTab = before; before.label = 'A page with a name that goes on and on and does not end anywhere near here'; before.dispatchEvent(new CustomEvent('TabAttrModified', { bubbles: true, detail: { changed: ['label'] } })); await wait(200); seen.push(places())
      $('#page-reading').hidden = false; await wait(200); seen.push(places()); $('#page-reading').hidden = true
      gBrowser.removeTab(blank); await wait(200); return new Set(seen).size`)
    assert.equal(seen, 1)
  })

  await t.test('each new page has them in a line of their own at its top, also for whoever does not want them elsewhere', async () => {
    const seen = await run(`
      const line = $('#favourites-bar'), turn = value => Services.prefs.setBoolPref('custom.favourites.bar', value), before = gBrowser.selectedTab, count = tabs().length
      const how = () => { const { left, top, right, height } = box(line), space = box($('#tabbrowser-tabbox')); return line.hidden ? 'none' : !line.hasAttribute('row') ? 'beside' : left === space.left && right === space.right && top === space.top && height === 38 ? 'line' : 'odd' }
      const field = () => { const { top } = box(gURLBar); return Math.round(top) }
      const seen = { on: [how()] }
      BrowserCommands.openTab(); await until(() => how() === 'line'); await wait(500); seen.on.push(how(), bar().length); const withIt = field()
      gBrowser.selectedTab = before; await wait(200); seen.on.push(how())
      turn(false); await wait(200); seen.off = [how()]; gBrowser.selectedTab = tabs().at(-1); await wait(200); seen.off.push(how(), bar().length)
      // Nothing on the page moves for it, and a folder opens as everywhere else.
      Services.prefs.setBoolPref('custom.home.favourites', false); await wait(200); seen.off.push(how()); gURLBar.focus(); await wait(200); seen.isStill = Math.abs(field() - withIt) <= 1; Services.prefs.clearUserPref('custom.home.favourites'); await wait(200)
      await press(onBar('Work')); await until(list); seen.folder = [...list().children].map(one => one.label); list().hidePopup(); await wait(200)
      // One of them opens on that very page, and with that the line goes.
      await press(onBar('Weather')); await until(() => gBrowser.currentURI.spec.endsWith('/weather')); await wait(300); seen.after = [how(), tabs().length - count]
      gBrowser.removeTab(gBrowser.selectedTab); gBrowser.selectedTab = before; turn(true); await wait(300); return seen`)
    assert.deepEqual(seen, { on: ['beside', 'line', 3, 'beside'], off: ['none', 'line', 3, 'none'], isStill: true, folder: ['Mail', 'Notes'], after: ['none', 1] })
  })

  await t.test('there an open page can be let go on them too, and in a small window the others stand behind the last button', async () => {
    const seen = await run(`
      const before = gBrowser.selectedTab, home = gBrowser.addTrustedTab('about:home'); gBrowser.selectedTab = home; await until(() => $('#favourites-bar').hasAttribute('row')); await wait(400)
      const two = tabs().find(tab => tab.label === 'Page two'); hands.document = document
      // Pulled without going to it first, so that the home page stays in front.
      const data = new DataTransfer(); data.mozSetDataAt('text/x-moz-url', args[0] + 'three\\nPage three', 0); const target = onBar('Weather'), { left, top, width, height } = box(target)
      for (const type of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: left + width * 0.9, clientY: top + height / 2 })); await wait(400); const now = bar(); await undo(); await wait(200)
      const more = await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: Array.from({ length: 12 }, (_, at) => ({ title: 'Another one ' + at, url: args[0] + 'another' + at })) }); await until(() => bar().length > 5)
      window.resizeTo(560, 700); await wait(500); const small = [bar().length < 8, !$('#favourites-rest').hidden, $('#favourites-bar').hasAttribute('pictures')]
      window.resizeTo(1320, 860); await bookmarks.remove(more.map(({ guid }) => ({ guid }))); await wait(500); const back = bar()
      window.fullScreen = true; gBrowser.selectedBrowser.focus(); await until(() => document.documentElement.hasAttribute('alone')); await wait(300); const whole = box($('#favourites-bar')).top; window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(400)
      gBrowser.removeTab(home); gBrowser.selectedTab = before; await wait(200); return { now, back, whole, small }`, url)
    assert.deepEqual(seen, { now: ['Bank', 'Work', 'Weather', 'Page three'], back: ['Bank', 'Work', 'Weather'], whole: 0, small: [true, true, false] })
  })

  await t.test('a page of the bar opens here, or beside with Ctrl, and a folder shows what is in it', async () => {
    const seen = await run(`
      await press(onBar('Weather')); await until(() => gBrowser.currentURI.spec.endsWith('/weather'))
      const here = [gBrowser.currentURI.spec.replace(args[0], ''), tabs().length]
      await press(onBar('Bank'), { accelKey: true }); await until(() => tabs().length === 4)
      const beside = [tabs().at(-1).linkedBrowser.currentURI.spec.replace(args[0], ''), gBrowser.currentURI.spec.replace(args[0], '')]
      await press(onBar('Work')); await until(list)
      const work = [...list().children].map(one => one.label)
      list().hidePopup()
      return { here, beside: [beside[1], tabs().length], work }`, url)
    assert.deepEqual(seen, { here: ['weather', 3], beside: ['weather', 4], work: ['Mail', 'Notes'] })
  })

  await t.test('in the list of a folder the middle button opens one page, and the right one its own list', async () => {
    const seen = await run(`
      const line = async name => { await press(onBar('Work')); await until(list); return [...list().children].find(one => one.label === name) }
      const click = async (one, button) => { const at = middle(one); for (const type of ['mousemove', 'mousedown', ...(button === 2 ? ['contextmenu'] : []), 'mouseup']) hands.synthesizeMouseAtPoint(...at, { type, button }, window); await wait(400) }
      const count = tabs().length
      await click(await line('Mail'), 1); const after = [tabs().length - count, tabs().filter(tab => tab.linkedBrowser.currentURI.spec.endsWith('/mail')).length]
      const front = gBrowser.currentURI.spec
      await click(await line('Notes'), 2); const offered = lines(); const isSame = gBrowser.currentURI.spec === front
      const open = () => all('menupopup').filter(one => one.state === 'open').length, left = [open()]
      for (let at = 0; at < 2; at++) { await key('VK_ESCAPE'); await wait(200); left.push(open()) }
      gBrowser.removeTab(tabs().find(tab => tab.linkedBrowser.currentURI.spec.endsWith('/mail')))
      return { after, offered, isSame, left }`)
    assert.deepEqual(seen, { after: [1, 1], offered: ['In a new page', 'Move to', 'Delete'], isSame: true, left: [2, 1, 0] })
  })

  await t.test('a picture that comes later is there without anything else', async () => {
    const seen = await run(`
      const image = () => onBar('Bank').querySelector('img'), before = image().naturalWidth
      await PlacesUtils.favicons.setFaviconForPage(Services.io.newURI(args[0] + 'bank'), Services.io.newURI(args[0] + 'bank.png'), Services.io.newURI(args[1]))
      await until(() => image().naturalWidth !== before, 3000); return [before === image().naturalWidth, image().naturalWidth]`, url, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwAEAQH/7yMK/gAAAABJRU5ErkJggg==')
    assert.deepEqual(seen, [false, 1])
  })

  await t.test('what does not fit stands behind its last button', async () => {
    const seen = await run(`
      await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: Array.from({ length: 24 }, (_, at) => ({ title: 'Page number ' + at, url: args[0] + 'many' + at })) })
      await until(() => !$('#favourites-rest').hidden); await wait(200)
      const shown = bar().length, room = box($('.bar-items')), last = box(all('#favourites-bar .bar-item:not([hidden])').at(-1))
      await press('#favourites-rest'); await until(list)
      const rest = [...list().children].map(one => one.label); list().hidePopup()
      return { fits: last.right <= room.right + 0.5, all: shown + rest.length, last: rest.at(-1) }`, url)
    assert.deepEqual(seen, { fits: true, all: 27, last: 'Page number 23' })
  })

  await t.test('dragging works on the bar too, also from the window', async () => {
    const seen = await run(`
      const marks = [await carry(onBar('Weather'), onBar('Bank'), 0.1, true), await carry(onBar('Weather'), onBar('Work'), 0.5, true)]
      await show(); marks.push(await carry(row('Newer'), onBar('Bank'), 0.9, true))
      return { marks, bar: (await kept()).bar.slice(0, 3) }`)
    assert.deepEqual(seen, { marks: ['before', 'into', 'after'], bar: ['Bank', 'Newer', ['Work', 'Mail', 'Notes', 'Weather']] })
  })

  await t.test('an open page can be pulled out of the list onto the bar or into a folder, and stays open', async () => {
    const seen = await run(`
      const count = tabs().length, windows = () => [...Services.wm.getEnumerator('navigator:browser')].length
      const three = tabs().find(tab => tab.label === 'Page three')
      await pull(three, onBar('Bank')); const words = said()
      const onIt = (await kept()).bar.slice(0, 3).filter(one => one === 'Page three').length
      await undo(); const gone = !(await kept()).bar.includes('Page three')
      await show(); await press('#bookmarks .kept-way > .glass-control'); await until(() => win().querySelector('.kept-name')); await type('Empty'); await key('VK_RETURN'); await wait(300)
      await press(row('Empty').querySelector('.kept-main'))
      await pull(three, win().querySelector('.glass-empty'))
      return { words, onIt, gone, folder: rows().map(([name]) => name), pages: tabs().length - count, windows: windows(), shapes: shapes() }`)
    assert.deepEqual(seen, { words: 'Added to favourites', onIt: 1, gone: true, folder: ['Page three'], pages: 0, windows: 1, shapes: Array(4).fill('full').join(' ') })
  })

  await t.test('also when the pages stand at the top', async () => {
    const seen = await run(`
      Services.prefs.setBoolPref('sidebar.verticalTabs', false); await until(() => !$('#tabbrowser-tabs').verticalMode); await wait(600)
      const count = tabs().length, windows = () => [...Services.wm.getEnumerator('navigator:browser')].length, three = tabs().find(tab => tab.label === 'Page three')
      const line = box($('#nav-bar')), place = box($('#favourites-bar')), isInLine = place.top >= line.top && place.bottom <= line.bottom
      await pull(three, onBar('Bank')); const words = said(), onIt = (await kept()).bar.slice(0, 3).includes('Page three'); await undo()
      Services.prefs.setBoolPref('sidebar.verticalTabs', true); await until(() => $('#tabbrowser-tabs').verticalMode); await wait(600)
      return { isInLine, words, onIt, pages: tabs().length - count, windows: windows() }`)
    assert.deepEqual(seen, { isInLine: true, words: 'Added to favourites', onIt: true, pages: 0, windows: 1 })
  })

  await t.test('with less room their names get shorter, then there are only pictures, and at last one button', async () => {
    const seen = await run(`
      const before = await PlacesUtils.promiseBookmarksTree(bookmarks.toolbarGuid)
      await bookmarks.remove(before.children.slice(3).map(({ guid }) => ({ guid }))); await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: ['A shop', 'News of the day', 'The weather here'].map((title, at) => ({ title, url: args[0] + 'less' + at })) }); await until(() => bar().length === 6)
      const button = $('#favourites-rest'), seen = {}
      // On Windows the buttons of a window are 112 wide and its edges 13. Where that is different the bar would have more room in the same window.
      const more = ${process.platform === 'win32'} ? 0 : 125 - (outerWidth - innerWidth) - all('#nav-bar .titlebar-buttonbox-container').reduce((sum, one) => sum + box(one).width, 0)
      for (const width of [1800, 1500, 1200, 1100, 900]) {
        window.resizeTo(width - more, 860); await wait(450)
        const shown = all('#favourites-bar .bar-item:not([hidden])'), words = shown.filter(one => box(one.lastElementChild).width > 20 && getComputedStyle(one.lastElementChild).clipPath === 'none')
        const isCut = words.some(({ lastElementChild: one }) => one.scrollWidth > one.clientWidth + 1), end = box($('#favourites-bar')).right
        seen[width] = [shown.length, words.length, isCut, button.hidden ? '' : button.title, shown.every(one => box(one).right <= end + 0.5) && end <= box($('#unified-extensions-button')).left + 0.5]
      }
      // Behind the button that stands there alone are all of them.
      await press(button); await until(list); const behind = list().children.length; list().hidePopup()
      window.resizeTo(1320, 860); await wait(450); return { seen, behind }`, url)
    assert.deepEqual(seen, {
      // How many there are, how many of them with words, whether some words are cut, and what the last button says. A folder keeps its word.
      seen: { 1800: [6, 6, false, '', true], 1500: [6, 6, true, '', true], 1200: [6, 1, false, '', true], 1100: [3, 1, false, 'The others', true], 900: isMac ? [2, 0, false, 'The others', true] : [0, 0, false, 'Favourites', true] },
      // On a Mac the bar is narrower by the buttons of the window, which stand elsewhere. So other things have made room in it already (bar.css).
      behind: isMac ? 4 : 6,
    })
  })

  await t.test('on the whole screen those that are turned on do not stand over the page', async () => {
    const seen = await run(`
      const isOn = () => $('#favourites-bar').checkVisibility(), turn = value => Services.prefs.setBoolPref('custom.favourites.bar', value)
      // As long as somebody writes in our window the engine leaves the bars where they are.
      $('#bookmarks .glass-close').click(); gBrowser.selectedBrowser.focus()
      turn(false); await until(() => !isOn())
      window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(400)
      turn(true); await wait(400); const away = [box($('#favourites-bar')).bottom <= 0, box($('#navigator-toolbox')).bottom <= 0]
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(400)
      return { away, back: isOn() }`)
    assert.deepEqual(seen, { away: [true, true], back: true })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('favourites of somebody in a hurry, and of somebody with very many', { timeout: 60_000 }, async t => {
  const browser = await trial(t)
  const run = (code, ...args) => browser.hands(HELP + `const title = () => rows().map(([name]) => name);` + code, ...args)
  const { url } = browser.web
  await run(
    `const page = title => ({ title, url: args[0] + title.toLowerCase().replaceAll(' ', '-') }), folder = (title, ...children) => ({ type: bookmarks.TYPE_FOLDER, title, children })
     await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: [page('Bank'), folder('Work', page('Mail')), page('Weather')] })
     await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [folder('Recipes', folder('Sweet', page('Cake')), page('Bread'), page('Soup')), folder('Many', ...Array.from({ length: 400 }, (_, at) => page('Line ' + at))), { title: 'Router', url: 'http://anna:secret@192.168.1.1/start' }, { title: 'Program', url: 'javascript:void(document.title)' }] })`,
    url,
  )

  await t.test('whoever presses twice on a folder gets into that one, and opens nothing in it', async () => {
    const seen = await run(`await show(); const there = middle(row('Recipes').querySelector('.kept-main')); for (const clickCount of [1, 2]) hands.synthesizeMouseAtPoint(...there, { clickCount }, window); await wait(400); return { way: way(), page: used() }`)
    assert.deepEqual(seen, { way: ['Favourites', 'Recipes'], page: 'Page one' })
  })

  await t.test('Delete that is held down takes one', async () => {
    const seen = await run(`
      row('Sweet').querySelector('.kept-main').focus()
      for (let at = 0; at < 15; at++) { hands.synthesizeKey('VK_DELETE', { type: 'keydown', repeat: at > 0 }, window); await wait(30) }
      hands.synthesizeKey('VK_DELETE', { type: 'keyup' }, window); await wait(300); const left = title(); await undo(); return { left, back: title() }`)
    assert.deepEqual(seen, { left: ['Bread', 'Soup'], back: ['Sweet', 'Bread', 'Soup'] })
  })

  await t.test('in the field for a name the mouse marks letters, and the name stays when the window is closed', async () => {
    const seen = await run(`
      row('Bread').querySelector('.kept-main').focus(); await key('VK_F2')
      const field = win().querySelector('.kept-name'), { left, right, top, height } = box(field), marked = () => field.value.slice(field.selectionStart, field.selectionEnd)
      await press([right - 8, top + height / 2]); const none = marked(); await drag([left + 3, top + height / 2], [right - 8, top + height / 2]); const whole = marked()
      await type('Rye bread'); await press('#open-bookmarks'); await wait(300); const isClosed = !win(), named = (await kept()).other[0].at(-2), words = said(); await undo(); return { none, whole, isClosed, named, words, back: (await kept()).other[0].at(-2) }`)
    assert.deepEqual(seen, { none: '', whole: 'Bread', isClosed: true, named: 'Rye bread', words: 'New name: Rye bread', back: 'Bread' })
  })

  await t.test('the last name that somebody wrote is the one that counts, and not one that they had given up', async () => {
    const names = async first => run(`
      await show(); if (way().length < 2) await press(row('Recipes').querySelector('.kept-main')); row('Soup').querySelector('.kept-main').focus()
      await key('VK_F2'); await type('Given up'); await key(args[0]); await wait(300); if (args[0] === 'VK_RETURN') $('#toast .glass-control')?.click()
      win().querySelectorAll('.kept-main')[2].focus(); await key('VK_F2'); await type('Wanted'); await press('#open-bookmarks'); await wait(400); const named = (await kept()).other[0].at(-1); await undo(); return [named, (await kept()).other[0].at(-1)]`, first)
    assert.deepEqual(await names('VK_ESCAPE'), ['Wanted', 'Soup'])
    assert.deepEqual(await names('VK_RETURN'), ['Wanted', 'Given up'])
    await run(`await bookmarks.update({ guid: (await bookmarks.search({ title: 'Given up' }))[0].guid, title: 'Soup' })`)
  })

  await t.test('whoever makes one folder after the other gets each of them, with its name', async () => {
    const seen = await run(`
      await show(); if (way().length < 2) await press(row('Recipes').querySelector('.kept-main')); const more = '#bookmarks .kept-way > .glass-control', writes = () => until(() => win().querySelector('.kept-name'))
      await press(more); await writes(); await type('Holidays'); await press(more); await writes(); await wait(200); await type('Winter'); await key('VK_RETURN'); await wait(300); const both = title()
      // Two presses right after each other are still one.
      const there = middle($(more)); for (const clickCount of [1, 2]) hands.synthesizeMouseAtPoint(...there, { clickCount }, window); await writes(); await key('VK_ESCAPE'); await wait(300); const three = title()
      for (const name of ['Holidays', 'Winter', 'New folder']) for (const { guid, title } of await bookmarks.search({ title: name })) if (title === name) await bookmarks.remove(guid)
      await wait(200); return { both, three, left: title() }`)
    assert.deepEqual(seen, { both: ['Winter', 'Holidays', 'Sweet', 'Bread', 'Soup'], three: ['New folder', 'Winter', 'Holidays', 'Sweet', 'Bread', 'Soup'], left: ['Sweet', 'Bread', 'Soup'] })
  })

  await t.test('Enter in the search opens the first one, and of very many only some are drawn', async () => {
    const seen = await run(`
      await show(); const field = win().querySelector('.glass-search input'); field.focus(); await type('line'); const many = [win().querySelectorAll('.kept-main').length, win().querySelector('.kept-rest')?.textContent]
      await type(' 399'); const few = title(); field.select(); await type('cake'); await key('VK_RETURN'); await until(() => gBrowser.currentURI.spec.endsWith('/cake')); return { many, few, page: gBrowser.currentURI.spec.replace(args[0], ''), isClosed: !win() }`, url)
    assert.deepEqual(seen, { many: [300, 'There are more. Write a few more letters.'], few: ['Line 399'], page: 'cake', isClosed: true })
  })

  await t.test('whoever comes back out of a folder sees it, wherever it stands in the list', async () => {
    const seen = await run(`
      const made = await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: Array.from({ length: 40 }, (_, at) => ({ type: bookmarks.TYPE_FOLDER, title: 'Folder ' + at, children: [{ title: 'Inside ' + at, url: args[0] + 'inside' + at }] })) }); await show(); await until(() => row('Folder 35'))
      const isSeen = name => { const { top, bottom } = box(row(name)), list = box(win().querySelector('.glass-list')); return top >= list.top && bottom <= list.bottom }
      const first = isSeen('Folder 35'); row('Folder 35').scrollIntoView(); await press(row('Folder 35').querySelector('.kept-main')); const within = title(); await press(all('#bookmarks .kept-step')[0]); const back = isSeen('Folder 35')
      await bookmarks.remove(made.filter(({ title }) => title.startsWith('Folder '))); await wait(200); return { first, within, back }`, url)
    assert.deepEqual(seen, { first: false, within: ['Inside 35'], back: true })
  })

  await t.test('«Open all» counts only what it opens', async () => {
    const seen = await run(`
      const [one] = await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [{ type: bookmarks.TYPE_FOLDER, title: 'Mixed', children: [{ title: 'Page', url: args[0] + 'mixed' }, { title: 'Program', url: 'javascript:void(0)' }] }] }); await show(); await until(() => row('Mixed')); row('Mixed').scrollIntoView(); await menuOf('Mixed'); const [first] = lines(); list().hidePopup(); await bookmarks.remove(one.guid); await wait(200); return first`, url)
    assert.equal(seen, 'Open all (1)')
  })

  await t.test('beside the mouse stands no password and no small program', async () => {
    const seen = await run(`await show(); return ['Router', 'Program'].map(name => row(name).querySelector('.kept-main').title)`)
    assert.deepEqual(seen, ['http://192.168.1.1/start', ''])
  })

  await t.test('whoever has the keyboard on the bar keeps it when something changes there', async () => {
    const seen = await run(`
      Services.prefs.setBoolPref('custom.favourites.bar', true); await until(() => onBar('Work')); onBar('Work').focus()
      const [bank, work] = (await PlacesUtils.promiseBookmarksTree(bookmarks.toolbarGuid)).children, where = [], look = async () => { await wait(300); where.push(document.activeElement.textContent) }
      await bookmarks.update({ guid: bank.guid, title: 'My bank' }); await look(); await bookmarks.remove(work.guid); await look(); return where`)
    assert.deepEqual(seen, ['Work', 'Weather'])
  })

  await t.test('several pages that are pulled there keep their order, and go in one press', async () => {
    const seen = await run(`
      gBrowser.selectedTab = tabs()[1]; const [, two, three] = tabs(); gBrowser.addToMultiSelectedTabs(two); gBrowser.addToMultiSelectedTabs(three); gBrowser.addToMultiSelectedTabs(tabs()[0]); await wait(200)
      hands.document = document; await hands.synthesizePlainDragAndDrop({ srcElement: three, destElement: onBar('Weather'), srcX: 40, srcY: 12, stepX: 10, stepY: 10, srcWindow: window, destWindow: window }); await wait(500)
      const now = bar(); await undo(); gBrowser.clearMultiSelectedTabs(); return { now, back: bar(), windows: [...Services.wm.getEnumerator('navigator:browser')].length }`)
    // They land before or behind the one that is there.
    assert.deepEqual(seen.now.filter(name => !['My bank', 'Weather'].includes(name)).slice(1), ['Page two', 'Page three'])
    assert.deepEqual([seen.now.length, seen.back, seen.windows], [5, ['My bank', 'Weather'], 1])
  })

  await t.test('what is no page of the internet is refused with a word', async () => {
    const seen = await run(`
      const home = gBrowser.addTrustedTab('about:home'); await wait(600); await pull(home, onBar('Weather')); const pulled = said()
      const data = new DataTransfer(); data.setData('text/x-moz-url', 'file:///C:/letter.pdf\\nLetter'); onBar('Weather').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); await wait(300)
      gBrowser.removeTab(home); return { pulled, dropped: said(), bar: bar(), windows: [...Services.wm.getEnumerator('navigator:browser')].length }`)
    const words = 'This cannot be a favourite, because it is no page of the internet'
    assert.deepEqual(seen, { pulled: words, dropped: words, bar: ['My bank', 'Weather'], windows: 1 })
  })

  await t.test('on a full bar it lands behind the last one in sight, and on its last button behind all of them', async () => {
    const seen = await run(`
      await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: Array.from({ length: 30 }, (_, at) => ({ title: 'Page number ' + at, url: args[0] + 'number' + at })) })
      await until(() => !$('#favourites-rest').hidden); await show(); await press(row('Recipes').querySelector('.kept-main')); const count = bar().length
      await carry(row('Bread'), $('.bar-items'), 0.99, true); const behind = (await kept()).bar.indexOf('Bread'); await undo()
      await carry(row('Soup'), $('#favourites-rest'), 0.5, true); return { isBehind: behind === count, last: (await kept()).bar.at(-1), isFull: count < 32 }`, url)
    assert.deepEqual(seen, { isBehind: true, last: 'Soup', isFull: true })
  })

  await t.test('the keyboard is never on something that nobody sees', async () => {
    const seen = await run(`
      const where = []; const look = async () => { await wait(300); where.push(document.activeElement === gBrowser.selectedBrowser ? 'the page' : document.activeElement.id || document.activeElement.textContent) }
      // One comes in front, and the last one in sight has no room any more.
      all('#favourites-bar .bar-item:not([hidden])').at(-1).focus(); await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, index: 0, title: 'One in front of all', url: args[0] + 'front' }); await look()
      const { children } = await PlacesUtils.promiseBookmarksTree(bookmarks.toolbarGuid); await bookmarks.remove(children.slice(1).map(({ guid }) => ({ guid }))); await until(() => bar().length === 1); onBar('One in front of all').focus()
      await bookmarks.remove(children[0].guid); await look(); return where`, url)
    assert.deepEqual(seen, ['favourites-rest', 'the page'])
  })

  await t.test('a page that has not opened yet is not called something else', async () => {
    // It never answers. Somebody has opened it with a link.
    const silent = createServer((question, answer) => question.url === '/open' && answer.setHeader('content-type', 'text/html').end('<title>Opener</title><a target="_blank" href="/slow" style="display: block; height: 200px; background: tan">Go on</a>'))
    await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve))
    try {
      const seen = await run(`
        $('#bookmarks .glass-close')?.click(); const opener = gBrowser.addTrustedTab(args[0] + '/open'); gBrowser.selectedTab = opener; await until(() => opener.label === 'Opener'); await wait(400)
        const { left, top } = box(gBrowser.selectedBrowser); await press([left + 60, top + 60]); const late = await until(() => tabs().find(tab => tab !== opener && tab.linkedBrowser.currentURI.spec === 'about:blank')); await wait(300)
        await pull(late, $('#favourites-bar')); const words = [said()]
        // The same for the key that keeps all open pages, when there is no other one.
        const others = tabs().filter(tab => tab !== late), hidden = others.filter(tab => !tab.selected); gBrowser.selectedTab = late; for (const tab of others) gBrowser.hideTab(tab); $('#toast .glass-control')?.click(); await key('d', { accelKey: true, shiftKey: true }); await wait(500); words.push(said())
        for (const tab of others) gBrowser.showTab(tab); gBrowser.selectedTab = opener; gBrowser.removeTab(late); gBrowser.removeTab(opener); return { words, bar: (await kept()).bar }`, `http://127.0.0.1:${silent.address().port}`)
      assert.deepEqual(seen, { words: Array(2).fill('This page has not opened yet. Try again in a moment.'), bar: [] })
    } finally {
      silent.closeAllConnections()
      silent.close()
    }
  })

  await t.test('Ctrl Shift D keeps every open page, without any window of Firefox', async () => {
    const seen = await run(`
      $('#bookmarks .glass-close')?.click(); await bookmarks.eraseEverything(); await key('d', { accelKey: true, shiftKey: true }); await wait(800)
      const now = (await kept()).other.length, words = said(); await undo(); return { now, words, dialogs: all('browser.dialogFrame').length, left: (await kept()).other }`)
    assert.deepEqual(seen, { now: 3, words: 'Added to favourites', dialogs: 0, left: [] })
    // With nothing to keep it says so.
    const none = await run(`const home = gBrowser.addTrustedTab('about:home'); gBrowser.selectedTab = home; for (const tab of tabs()) if (tab !== home) gBrowser.removeTab(tab); await wait(400); $('#toast .glass-control')?.click(); await key('d', { accelKey: true, shiftKey: true }); await wait(500); return [said(), (await kept()).other]`)
    assert.deepEqual(none, ['This cannot be a favourite, because it is no page of the internet', []])
  })

  await t.test('what is taken back finds its folders where they are by then', async () => {
    // An account, or the bridge to another browser, can have brought some of it back meanwhile, elsewhere and without what was in it.
    const seen = await run(`
      const { takeOut } = ChromeUtils.importESModule('resource://custom/kept.sys.mjs')
      await bookmarks.eraseEverything()
      const page = title => ({ title, url: 'https://' + title.toLowerCase() + '.test/' }), folder = (title, ...children) => ({ title, type: bookmarks.TYPE_FOLDER, children })
      const made = await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [page('Mail'), folder('Trips', page('Map'), folder('Crete', page('Hotel'), folder('Beaches', page('Falasarna')), page('Ship'))), page('News')] })
      const find = title => made.find(one => one.title === title).guid
      const before = (await kept()).other
      const first = await takeOut([find('Trips'), find('News')]); await first(); const same = (await kept()).other
      const second = await takeOut([find('Trips')])
      await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: [{ guid: find('Crete'), ...folder('Crete') }] })
      await second(); return { isSame: JSON.stringify(before) === JSON.stringify(same), then: await kept() }`)
    assert.deepEqual(seen, { isSame: true, then: { bar: [['Crete', 'Hotel', ['Beaches', 'Falasarna'], 'Ship']], other: ['Mail', ['Trips', 'Map'], 'News'] } })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
