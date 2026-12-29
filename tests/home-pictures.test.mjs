// Photographs behind the home page: those of the person, and new ones that come by themselves from a library where people give theirs away. They take
// turns, and nobody is asked for any before somebody has chosen them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commons, colourOf } from './lib/commons.mjs'
import { complaints, trial } from './lib/window.mjs'

/** What people get listens to no library but the real one, and no test may ask that. */
const only = { skip: process.env.BUILD !== 'quick' && 'only the quick build can be given a library of its own' }

const HELP = `
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const { albums } = ChromeUtils.importESModule('resource://custom/home-pictures.sys.mjs'), { own, net } = albums
  const prefs = Services.prefs, kind = value => value === undefined ? prefs.getStringPref('custom.home.picture') : prefs.setStringPref('custom.home.picture', value)
  const how = more => prefs.setStringPref('custom.home.photos', JSON.stringify(more)), place = (...names) => PathUtils.join(PathUtils.profileDir, ...names)
  const ids = async album => (await album.all()).map(({ id }) => id)
  const paint = async (name, colour, width = 3000, height = 1800) => { const canvas = document.createElement('canvas'); Object.assign(canvas, { width, height }); const pen = canvas.getContext('2d'); pen.fillStyle = colour; pen.fillRect(0, 0, width, height); const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); await IOUtils.write(place(name), new Uint8Array(await blob.arrayBuffer())); return place(name) }
  /* A window of Windows for choosing files that answers by itself with those in window.chosen. */
  if (!window.answer) {
    const file = path => { const one = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); one.initWithPath(path); return one }
    window.answer = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init(_context, _title, mode) { window.mode = mode }, appendFilters() {}, appendFilter() {}, get files() { const some = window.chosen.map(file); return { QueryInterface: ChromeUtils.generateQI(['nsISimpleEnumerator']), hasMoreElements: () => some.length > 0, getNext: () => some.shift(), [Symbol.iterator]: () => ({ next: () => ({ done: !some.length, value: some.shift() }) }) } }, open: heard => (heard.done ?? heard).call(heard, window.chosen?.length ? Ci.nsIFilePicker.returnOK : Ci.nsIFilePicker.returnCancel) }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: one => window.answer.QueryInterface(one) })
  }
  const lookWindow = async () => { if (!$('#backdrop')) { openPreferences(); await until(() => $('.set-nav [data-section="look"]')); $('.set-nav [data-section="look"]').click(); (await until(() => $('.set-pane [data-setting="homePicture"] .look-actions button'))).click(); await until(() => $('#backdrop')); $('#settings .glass-close').click(); await wait(200) } return $('#backdrop') }
  const pressKind = async value => { (await lookWindow()).querySelector('.look-top [data-value="' + value + '"]').click(); await wait(250) }
`

/** What the home page shows: the colour of its photograph, and the words in its corner. */
const SHOWN = `
  const layer = () => document.querySelector('#behind > div:last-child')
  const colour = async () => {
    const image = new Image(); image.src = layer().dataset.address; await image.decode(); const pen = new OffscreenCanvas(1, 1).getContext('2d'); pen.drawImage(image, 0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const rest = ms => new Promise(resolve => setTimeout(resolve, ms))
`
const near = (one, other) => one && other.every((value, at) => Math.abs(value - one[at]) < 12)

test('photographs behind the home page', { timeout: 110_000 }, async t => {
  const library = await commons()
  t.after(() => library.close())
  const browser = await trial(t, { settings: { 'ui.systemUsesDarkTheme': 0, 'custom.home.net.test': `${library.address}/w/api.php` } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const page = code => browser.page(SHOWN + code)
  const waitsFor = async (test, ms = 9000) => {
    const end = Date.now() + ms
    for (;;) {
      const seen = await page(`return { has: Boolean(layer()), count: document.querySelectorAll('#behind > div').length, colour: layer() ? await colour() : null, bare: document.documentElement.hasAttribute('bare'), words: document.querySelector('#corner').textContent, buttons: document.querySelectorAll('#corner button').length, drawing: getComputedStyle(document.body, '::before').display }`)
      if (test(seen) || Date.now() > end) return seen
      await new Promise(resolve => setTimeout(resolve, 60))
    }
  }

  await t.test('whoever has not chosen them gets the drawing, and nobody is asked for anything', async () => {
    await browser.goto('about:home')
    const seen = await waitsFor(({ buttons }) => buttons)
    assert.deepEqual([seen.has, seen.drawing, seen.buttons, seen.words], [false, 'block', 1, ''])
    assert.deepEqual(library.headers, [])
  })

  await t.test('several of their own at once: as large as any screen needs them, in their own folder, and the files stay as they are', async () => {
    const seen = await run(`
      await IOUtils.writeUTF8(place('letter.jpg'), 'no picture at all'); window.chosen = [await paint('red.png', '#c02020'), place('letter.jpg'), await paint('green.png', '#20a020', 640, 400), await paint('blue.png', '#2040c0', 1600, 1000)]
      const { size, lastModified } = await IOUtils.stat(window.chosen[0]); await pressKind('own'); await until(() => kind() === 'own'); const said = await until(() => $('#toast:not([hidden])') && $('#toast > span:not(.glass-icon)').textContent)
      const after = await IOUtils.stat(window.chosen[0]), theirs = await own.all(), image = new Image(); image.src = URL.createObjectURL(await File.createFromFileName(own.pathOf(theirs[0].id))); await image.decode()
      return { mode: window.mode === Ci.nsIFilePicker.modeOpenMultiple, said, names: theirs.map(({ name }) => name), same: after.size === size && after.lastModified === lastModified, wide: [image.naturalWidth, image.naturalHeight], folder: PathUtils.filename(own.folder), shown: $('#backdrop .look-album').childElementCount }`)
    assert.deepEqual(seen, { mode: true, said: 'This picture does not open: letter.jpg', names: ['red.png', 'green.png', 'blue.png'], same: true, wide: [2560, 1536], folder: 'home-pictures', shown: 3 })
    // The drawing of the usual home page goes when the first of them is there.
    const first = await waitsFor(({ colour, drawing }) => drawing === 'none' && near(colour, [192, 32, 32]))
    assert.ok(near(first.colour, [192, 32, 32]), JSON.stringify(first))
    // Nothing is said about them, but they can be gone through.
    assert.deepEqual([first.drawing, first.buttons, first.words], ['none', 3, ''])
  })

  await t.test('the arrows on the page lead to the next one and back', async () => {
    const seen = []
    for (const [button, wanted] of [[1, [32, 160, 32]], [1, [32, 64, 192]], [1, [192, 32, 32]], [0, [32, 64, 192]], [0, [32, 160, 32]]]) {
      await page(`document.querySelectorAll('#corner button')[${button}].click()`)
      seen.push(near((await waitsFor(({ colour }) => near(colour, wanted))).colour, wanted))
    }
    assert.deepEqual(seen, [true, true, true, true, true])
    // The one before it does not stay in the memory.
    assert.equal((await waitsFor(({ count }) => count === 1)).count, 1)
  })

  await t.test('they take turns: with each new page, or after a while, and an open page changes by itself', async () => {
    await run(`how({ every: 'page' })`)
    const colours = []
    for (let n = 0; n < 3; n++) {
      await browser.goto('about:home')
      colours.push(String((await waitsFor(({ has }) => has)).colour.map(value => Math.round(value / 32))))
    }
    assert.equal(new Set(colours).size, 3, colours.join(' and '))
    // Whoever goes to another page and comes back has the same one.
    const kept = await run(`const before = (await own.current()).id; for (const at of [1, 0]) { gBrowser.selectedTab = gBrowser.tabs[at]; await wait(400) } const after = (await own.current()).id; return before === after`)
    assert.ok(kept)
    // Nobody wants to wait here for a minute, so the clock of the album goes on by one.
    const seen = await run(`
      gBrowser.selectedTab = gBrowser.tabs[0]; how({ every: 1 }); await wait(200); const first = await own.current(), left = await own.left(); const { Date: clock } = Cu.getGlobalForObject(own), real = clock.now
      try {
        await wait(200); const still = (await own.current()).id === first.id; own.left = async () => 200; clock.now = () => real.call(clock) + 61_000; how({ every: 1, much: 99 })
        const isOther = await until(async () => JSON.parse(await IOUtils.readUTF8(PathUtils.join(own.folder, 'list.json'))).now !== first.id); delete own.left; how({ every: 0 }); const stays = (await own.current()).id === (await own.current({ isNew: true })).id
        return { left: left > 30_000 && left <= 60_000, still, isOther: Boolean(isOther), stays, never: await own.left() }
      } finally { clock.now = real; delete own.left }`)
    assert.deepEqual(seen, { left: true, still: true, isOther: true, stays: true, never: null })
  })

  // Only in what we compile ourselves a private window has our page (AboutRedirector.cpp).
  await t.test('in a private window there is nothing of it, and nobody is asked for more', { skip: process.env.BUILD === 'quick' }, async () => {
    const asked = library.headers.length
    await run(`window.next = OpenBrowserWindow({ private: true }); await new Promise(resolve => window.next.addEventListener('load', resolve, { once: true })); await window.next.delayedStartupPromise; await wait(900)`)
    const [here, handles] = [await browser.send('WebDriver:GetWindowHandle'), await browser.send('WebDriver:GetWindowHandles')].map(answer => answer.value ?? answer)
    let seen = null
    for (const handle of handles) {
      await browser.send('WebDriver:SwitchToWindow', { handle, focus: false })
      seen ??= await page(`return document.documentElement.hasAttribute('private') ? { has: Boolean(layer()), corner: getComputedStyle(document.querySelector('#corner')).display, drawing: getComputedStyle(document.body, '::before').content } : null`)
    }
    await browser.send('WebDriver:SwitchToWindow', { handle: here, focus: false })
    await run(`window.next.close(); await wait(300); window.focus()`)
    assert.deepEqual([seen, library.headers.length], [{ has: false, corner: 'none', drawing: 'none' }, asked])
  })

  await t.test('one of them can be shown, and others go; without any the drawing comes back', async () => {
    const seen = await run(`
      const win = await lookWindow(), photos = () => [...win.querySelectorAll('.look-photo')]
      await until(() => photos().every(one => one.querySelector('img').complete && one.querySelector('img').naturalWidth)); photos()[2].querySelector('button').click(); await until(async () => (await own.current()).name === 'blue.png'); const now = (await own.current()).name, marked = await until(() => photos()[2].hasAttribute('chosen'))
      photos()[2].querySelector('.glass-control').click(); await until(() => photos().length === 2); const next = (await own.current()).name, files = (await IOUtils.getChildren(own.folder)).map(one => PathUtils.filename(one)).filter(one => one.endsWith('.webp')).length
      photos()[0].querySelector('.glass-control').click(); await until(() => photos().length === 1); photos()[0].querySelector('.glass-control').click(); await until(() => kind() === 'theme'); return { now, marked, next: next !== 'blue.png', files, kind: kind(), left: (await own.all()).length }`)
    assert.deepEqual(seen, { now: 'blue.png', marked: true, next: true, files: 2, kind: 'theme', left: 0 })
    assert.equal((await waitsFor(({ drawing }) => drawing === 'block')).drawing, 'block')
  })

  await t.test('new ones come by themselves, only good ones, and each says who has taken it', only, async () => {
    assert.deepEqual(library.headers, [])
    await pressNet()
    const seen = await waitsFor(({ has }) => has)
    const id = await run(`return (await net.current()).id`)
    assert.ok(near(seen.colour, colourOf(Number(id.slice(1)))), JSON.stringify([seen, id]))
    assert.equal(seen.words, `Hill number ${id.slice(1)} by the sea.Maria P. & Co  ·  CC BY-SA 4.0`)
    const links = await page(`return [...document.querySelectorAll('#corner a')].map(({ href, target, rel }) => [href, target, rel])`)
    assert.deepEqual(links, [[`${library.address}/wiki/File:Hill_number_${id.slice(1)}.jpg`, '_blank', 'noopener noreferrer'], ['https://creativecommons.org/licenses/by-sa/4.0', '_blank', 'noopener noreferrer']])
    const all = await run(`await until(() => !net.isBusy); return { ids: await ids(net), unseen: (await net.all()).filter(({ seen }) => !seen).length, files: (await IOUtils.getChildren(net.folder)).map(one => PathUtils.filename(one)).sort() }`)
    // One shows, and three wait for their turn. What was broken, or not for everybody, or no good for a page, is not among them.
    assert.equal(all.unseen, 3)
    assert.ok(all.ids.length === 4 && all.ids.every(one => Number(one.slice(1)) < 100 && one !== 'c2'), String(all.ids))
    assert.deepEqual(all.files, [...all.ids.map(one => `${one}.webp`), 'list.json'].sort())
    // Nothing of this person goes there.
    for (const headers of library.headers) assert.deepEqual([headers.cookie, headers.referer, headers.authorization], [undefined, undefined, undefined])
    assert.ok(library.asked.every(({ gsrsort, gsrsearch, iiurlwidth }) => gsrsort === 'random' && /Featured pictures of/.test(gsrsearch) && ['1920', '3840'].includes(iiurlwidth)))
  })

  async function pressNet() {
    await run(`await pressKind('net'); await until(() => kind() === 'net')`)
  }

  await t.test('one that somebody does not want goes and never comes again, and others take its place', only, async () => {
    const before = await run(`return (await net.current()).id`)
    await page(`document.querySelectorAll('#corner button')[2].click()`)
    const seen = await run(`const gone = args[0]; await until(async () => (await net.current()).id !== gone && !net.isBusy && (await net.lacks()) === 0); const { refused } = JSON.parse(await IOUtils.readUTF8(PathUtils.join(net.folder, 'list.json'))); return { is: (await ids(net)).includes(gone), refused, file: await IOUtils.exists(net.pathOf(gone)), unseen: (await net.all()).filter(({ seen }) => !seen).length }`, before)
    assert.deepEqual(seen, { is: false, refused: [before], file: false, unseen: 3 })
  })

  await t.test('whoever wants to see something else gets that, and at least one thing stays chosen', only, async () => {
    const asked = library.asked.length
    const seen = await run(`
      const win = await lookWindow(), choose_ = async topic => { win.querySelector('.look-part [data-value="' + topic + '"]').click(); await wait(150) }
      await choose_('space'); for (const topic of ['nature', 'sea', 'sky', 'greece']) await choose_(topic); await choose_('space'); const { topics } = JSON.parse(prefs.getStringPref('custom.home.photos'))
      await until(async () => !net.isBusy && (await net.all()).every(({ topic }) => topic === 'space') && (await net.lacks()) === 0); return { topics, all: (await net.all()).map(({ topic }) => topic) }`)
    assert.deepEqual(seen, { topics: ['space'], all: ['space', 'space', 'space', 'space'] })
    assert.ok(library.asked.slice(asked).at(-1).gsrsearch.includes('astronomy') || library.asked.at(-1).gsrsearch.includes('galaxies'))
  })

  await t.test('so many come in a day and no more, and then the ones that are there take turns', only, async () => {
    const seen = await run(`
      const passed = []; for (let n = 0; n < 40; n++) { await net.step(1); passed.push((await net.current()).id); if (n % 3 === 0) { gBrowser.reload(); await until(async () => !net.isBusy && (await net.lacks()) === 0, 1500) } }
      const { count } = JSON.parse(await IOUtils.readUTF8(PathUtils.join(net.folder, 'list.json'))); return { count, there: (await net.all()).length, again: new Set(passed).size < passed.length }`)
    assert.deepEqual([seen.count, seen.again], [16, true])
    assert.ok(seen.there <= 30, String(seen.there))
  })

  await t.test('when the library does not answer the others stay, and the window says so with a way to try again', only, async () => {
    const seen = {}
    for (const mood of ['busy', 'odd']) {
      // Something of before is there, and nobody asks for more yet.
      await run(`(await lookWindow()).querySelector('.look-top [data-value="theme"]').click(); await wait(250); await until(() => !net.isBusy); await net.newTopics(); for (const { id } of (await net.all()).slice(1)) await net.remove(id)`)
      library.mood = mood
      const asked = library.headers.length
      seen[mood] = await run(`
        const win = await lookWindow(), before = (await net.all()).length; win.querySelector('.look-top [data-value="net"]').click(); const button = () => win.querySelector('.look-now .glass-button')
        // That the last look has failed is still remembered while the next one is on its way.
        const words = await until(() => net.hasFailed && !net.isBusy && button()?.checkVisibility() && win.querySelector('.look-state')?.textContent)
        return { words, button: Boolean(button()?.checkVisibility()) && button().textContent, stays: (await net.all()).length === before && before > 0 }`)
      // Whoever was told to come later does not knock again and again.
      await run(`for (let n = 0; n < 4; n++) { gBrowser.reload(); await wait(250) }`)
      seen[mood].asked = library.headers.length - asked
    }
    const failed = { words: 'No photographs came. Perhaps you have no internet right now.', button: 'Try again', stays: true, asked: 1 }
    assert.deepEqual(seen, { busy: failed, odd: failed })
    library.mood = 'fine'
    assert.ok(await run(`$('#backdrop .look-now .glass-button').click(); return Boolean(await until(async () => !net.isBusy && !net.hasFailed && (await net.lacks()) === 0))`))
  })

  await t.test('what the window holds lies one below the other, over its whole width', only, async () => {
    const seen = await run(`const pane = (await lookWindow()).querySelector('.look-parts'), room = box(pane); return [...pane.children].filter(one => one.checkVisibility()).map(one => box(one)).map((one, at, every) => one.left - room.left < 40 && one.width > room.width - 80 && (!at || one.top >= every[at - 1].bottom))`)
    assert.ok(seen.length > 2)
    assert.deepEqual([...new Set(seen)], [true])
  })

  await t.test('how much of it shows and how far it is blurred can be pulled', only, async () => {
    const seen = await run(`
      const win = await lookWindow(), rules = [...win.querySelectorAll('.look-parts input')]; rules[0].focus(); await key('VK_HOME'); await wait(100); rules[1].focus(); await key('VK_END'); await wait(300); return JSON.parse(prefs.getStringPref('custom.home.photos'))`)
    assert.deepEqual([seen.much, seen.blur], [10, 40])
    assert.deepEqual(await page(`await rest(300); const one = document.querySelector('#behind'); return [getComputedStyle(one).opacity, getComputedStyle(layer()).filter]`), ['0.1', 'blur(40px)'])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !/No picture that can be drawn|Wikimedia Commons|JSON\.parse|not valid JSON/.test(one)), []))
})

test('the only photograph of an earlier version becomes the first of several', { timeout: 60_000 }, async t => {
  const browser = await trial(t)
  const seen = await browser.hands(`${HELP}
    await IOUtils.move(await paint('old.png', '#c0a020', 800, 500), place('home-picture.webp')); kind('own'); const [one] = await own.all(); return { id: one.id, now: (await own.current()).id, before: await IOUtils.exists(place('home-picture.webp')), file: await IOUtils.exists(own.pathOf('first')) }`)
  assert.deepEqual(seen, { id: 'first', now: 'first', before: false, file: true })
  await browser.goto('about:home')
  const there = await browser.page(`${SHOWN} for (let n = 0; n < 80 && !layer(); n++) await rest(50); return layer() ? await colour() : null`)
  assert.ok(near(there, [192, 160, 32]), String(there))
})
