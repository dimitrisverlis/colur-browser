// A picture of the page: what is seen, one piece, a frame, or all of it. Measured on the files that come out. Without a real
// window, because then what is copied stays in the browser and does not replace what a person at this computer has copied.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** Every line of these pages has a colour that says its number. */
const COLOUR = `const colour = n => [n * 4 % 256, n * 37 % 256, 255 - n * 3 % 256]`
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><rect width="360" height="200" fill="#0ea5e9"/></svg>'
const PAGES = {
  '/': `<!doctype html><title>Page one</title><style>body{margin:0;font:18px Arial}header{position:sticky;top:0;height:40px;background:#c00}img{display:block;margin:30px}p{margin:30px;width:500px}</style>
    <header></header><a href="/away"><img id="picture" src="/sea.svg"></a><p id="words">Two words</p><div id="rest" style="height:3000px;background:linear-gradient(#fff,#0a0)"></div>`,
  '/away': '<!doctype html><title>Page away</title>',
  '/sea.svg': { type: 'image/svg+xml', body: PICTURE },
  // It takes away the lines that nobody can see, as the endless pages do.
  '/feed': `<!doctype html><title>Page feed</title><style>body{margin:0}#all{position:relative;height:4000px}#all>div{position:absolute;left:0;right:0;height:100px}</style><div id="all"></div><script>${COLOUR}
    const show = () => { const from = Math.max(0, Math.floor(scrollY / 100) - 3), to = Math.min(40, from + 15); all.replaceChildren(...Array.from({ length: to - from }, (_, i) => { const line = document.createElement('div'); line.style.top = (from + i) * 100 + 'px'; line.style.background = 'rgb(' + colour(from + i) + ')'; return line })) }; addEventListener('scroll', show); show()</script>`,
  // The page itself does not move, only the list in it.
  '/chat': `<!doctype html><title>Page chat</title><style>html,body{height:100%;margin:0;overflow:hidden}body{display:flex}nav{width:200px;background:#222}#list{flex:1;overflow-y:auto}#list>div{height:80px}</style><nav></nav><div id="list"></div><script>${COLOUR}
    for (let n = 0; n < 40; n++) { const line = document.createElement('div'); line.style.background = 'rgb(' + colour(n) + ')'; list.append(line) } list.scrollTop = 500</script>`,
  // A talk: its head stays at the top and the field for the next words at the end. At its beginning older words come in above.
  '/talk': `<!doctype html><title>Page talk</title><style>html,body{height:100%;margin:0;overflow:hidden}#list{height:100%;overflow-y:auto}#list>div{height:80px}header,form{position:sticky;top:0;height:50px;background:rgb(1,2,3)}form{top:auto;bottom:0;height:90px}</style><div id="list"><header></header></div><script>${COLOUR}
    const line = n => { const line = document.createElement('div'); line.style.background = 'rgb(' + colour(n) + ')'; return line }
    for (let n = 0; n < 40; n++) list.append(line(n)); list.append(document.createElement('form')); list.scrollTop = 1e6
    let isOld = false; list.addEventListener('scroll', () => { if (list.scrollTop > 40 || isOld) return; isOld = true; setTimeout(() => { list.firstChild.after(...[95, 96, 97, 98, 99].map(line)); list.scrollTop += 400 }, 100) })</script>`,
  // A message lies over the end of the window, wherever the page stands.
  '/message': `<!doctype html><title>Page message</title><style>body{margin:0}#all>div{height:100px}aside{position:fixed;left:0;right:0;bottom:0;height:120px;background:rgb(1,2,3)}</style><div id="all"></div><aside></aside><script>${COLOUR}
    for (let n = 0; n < 40; n++) { const line = document.createElement('div'); line.style.background = 'rgb(' + colour(n) + ')'; all.append(line) }</script>`,
  '/article': `<!doctype html><html lang="en"><title>Page article</title><article><h1>A morning at the sea</h1>${'<p>The boats leave early, because the wind rises before noon. Nobody is in a hurry, and the coffee is still hot when the last rope falls into the water.</p>'.repeat(14)}</article>`,
  // Its parts fade in when somebody comes near, and away again.
  '/fade': `<!doctype html><title>Page fade</title><style>body{margin:0}div{height:200px;opacity:0;transition:opacity 300ms}.in{opacity:1}</style><script>${COLOUR}
    for (let n = 0; n < 12; n++) { const part = document.createElement('div'); part.style.background = 'rgb(' + colour(n) + ')'; document.documentElement.append(part) }
    const parts = document.querySelectorAll('div'), show = () => { for (const part of parts) part.classList.toggle('in', part.getBoundingClientRect().top < innerHeight - 60) }; addEventListener('scroll', show); show()</script>`,
}

const HELP = `
  ${COLOUR}
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const layer = () => $('.picture-layer:not([gone])')
  const card = () => $('#picture-card')
  const said = () => card()?.querySelector('strong').textContent
  const buttons = () => all('.picture-actions .tile').map(one => one.textContent)
  const shoot = async () => { await key('S', { accelKey: true, shiftKey: true }); await wait(60) }
  const opened = async () => { card()?.querySelector('header button').click(); gBrowser.selectedBrowser.focus(); await shoot(); return Boolean(await until(layer)) }
  const finished = () => until(() => buttons().length)
  /** A point of the page in the window, and the place of what is lit in the page. */
  const at = (x, y) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const noted = () => said() + ': ' + card()?.querySelector('p').textContent
  const lit = () => { const frame = $('.picture-frame'), page = box(gBrowser.selectedBrowser); if (!frame || frame.hidden) return null; const { left, top, width, height } = box(frame); return [left - page.left, top - page.top, width, height].map(Math.round) }
  const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
  const files = async () => (await IOUtils.getChildren(await Downloads.getPreferredDownloadsDirectory())).map(one => PathUtils.filename(one)).sort()
  const listed = async kind => (await (await Downloads.getList(Downloads[kind])).getAll()).map(one => PathUtils.filename(one.target.path))
  /** From now on this answers when Windows would ask for a place. */
  const answerWith = async name => {
    const { FileUtils } = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs')
    const file = new FileUtils.File(PathUtils.join(await Downloads.getPreferredDownloadsDirectory(), name))
    const answer = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), file, init() {}, appendFilters() {}, open: heard => heard.done(Ci.nsIFilePicker.returnOK) }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => answer.QueryInterface(kind) })
  }
  /** The file that was made last: its size and the colours in it. */
  const newest = async () => {
    const folder = await Downloads.getPreferredDownloadsDirectory()
    const made = await Promise.all((await files()).map(async name => ({ name, when: (await IOUtils.stat(PathUtils.join(folder, name))).lastModified })))
    const { name } = made.sort((a, b) => b.when - a.when)[0]
    const image = await createImageBitmap(new Blob([await IOUtils.read(PathUtils.join(folder, name))], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(image, 0, 0)
    return { size: [image.width, image.height], point: (x, y) => [...pen.getImageData(x, y, 1, 1).data].slice(0, 3) }
  }
  /** The lines that are not in the picture where they belong. */
  const missing = ({ point }, count, height, first = 0) => Array.from({ length: count }, (_, n) => n).filter(n => String(point(20, first + n * height + height / 2)) !== String(colour(n)))
  /** Where that begins which stays at one place of the window. */
  const staying = ({ size, point }) => { const is = y => String(point(20, y)) === '1,2,3'; return Array.from({ length: size[1] / 10 }, (_, n) => n * 10).filter(y => is(y) && !is(y - 10)) }
`

/** On Linux a browser without any window can neither copy a picture nor hide its scroll bars. */
const HOW = process.platform === 'linux' && 'hidden'
const isMac = process.platform === 'darwin'
/** Without a window a Mac gives them a place of their own beside the page, and such a place is not in the picture. */
const BARS = isMac ? { 'ui.useOverlayScrollbars': 1 } : {}

/** Everything is kept in the profile of the test, which goes away with it. */
const prepare = profile => {
  const folder = path.join(profile, 'pictures')
  mkdirSync(folder)
  appendFileSync(path.join(profile, 'user.js'), `user_pref("browser.download.folderList", 2);\nuser_pref("browser.download.dir", ${JSON.stringify(folder)});\n`)
}

test('a picture of the page', { timeout: 170_000 }, async t => {
  const browser = await trial(t, { visible: HOW, pages: PAGES, prepare, settings: BARS })
  const go = async where => browser.goto(browser.web.url + where)
  const step = (name, code, wanted, where) =>
    t.test(name, async () => {
      if (where !== undefined) await go(where)
      assert.deepEqual(await browser.hands(HELP + code), wanted)
    })

  await step('the keys ask what it should show, and the first choice has the keyboard', `return [await opened(), document.activeElement.textContent, lit(), await files()]`, [true, 'What you see', null, []], '')
  await step('Escape leaves, and the page has the keyboard again', `await key('KEY_Escape'); return [Boolean(layer()), document.activeElement === gBrowser.selectedBrowser, await files()]`, [false, true, []])
  await step(
    'the same keys twice take what is seen: it is a file, a download, and copied',
    `await opened(); await shoot(); await finished(); const { width, height } = box(gBrowser.selectedBrowser), { size, point } = await newest()
     return [said(), String(size) === String([width, height]), point(5, 5), await files(), await listed('PUBLIC')]`,
    ['Copied and saved', true, [204, 0, 0], ['Page one.png'], ['Page one.png']],
  )
  await step(
    'keys that are only held down ask once, and make no pictures',
    `await wait(600); const before = await files(), tip = hands._getTIP(window), send = (type, key, code, repeat = false) => tip[type](new KeyboardEvent('', { key, code, repeat }))
     card()?.querySelector('header button').click(); gBrowser.selectedBrowser.focus(); await wait(60); const keys = [${isMac ? "['Meta', 'MetaLeft']" : "['Control', 'ControlLeft']"}, ['Shift', 'ShiftLeft'], ['S', 'KeyS']]; for (const one of keys) send('keydown', ...one)
     await until(layer); for (let n = 0; n < 10; n++) { send('keydown', 'S', 'KeyS', true); await wait(30) } for (const one of keys.reverse()) send('keyup', ...one)
     await wait(300); const open = Boolean(layer()); await key('KEY_Escape'); return [open, String(await files()) === String(before)]`,
    [true, true],
  )
  await step(
    'the picture under the mouse is lit, and a press takes just that and does not reach the page',
    `await opened(); const p = at(200, 150); mouse('mousemove', p); await until(lit); const seen = lit(); await press(p); await finished(); const { size, point } = await newest()
     return [seen, size, point(2, 2), gBrowser.selectedTab.label]`,
    [[30, 70, 360, 200], [360, 200], [14, 165, 233], 'Page one'],
  )
  await step(
    'Enter takes what the mouse has lit',
    `await opened(); mouse('mousemove', at(210, 160)); await until(lit); await key('KEY_Enter'); await finished(); return [(await newest()).size, card().contains(document.activeElement)]`,
    [[360, 200], true],
  )
  await step('of a paragraph only as much as its words are wide', `await opened(); mouse('mousemove', at(60, 312)); await until(lit); const [left, , width] = lit(); await key('KEY_Escape'); return [left, width < 140]`, [22, true])
  await step(
    'a frame is drawn, pulled at its corner, moved, and taken',
    `await opened(); await drag(at(100, 100), at(300, 200)); const first = lit(); const corner = middle($('.picture-frame [data-edges=se]')); await drag(corner, [corner[0] + 50, corner[1] + 30]); const second = lit()
     await drag(at(150, 150), at(170, 140)); const third = lit(); await press('.picture-tools .primary'); await finished(); return [first, second, third, (await newest()).size]`,
    [[100, 100, 200, 100], [100, 100, 250, 130], [120, 90, 250, 130], [250, 130]],
  )
  await step(
    'with the keyboard alone',
    `await opened(); await key('KEY_ArrowRight'); await key('KEY_Enter'); await until(() => $('.picture-layer[own]')); const [left, top, width, height] = lit()
     await key('KEY_ArrowRight'); await key('KEY_ArrowDown', { shiftKey: true }); const now = lit(); await key('KEY_Enter'); await finished(); const taken = (await newest()).size
     const has = card().contains(document.activeElement); await key('KEY_Escape')
     return [now[0] - left, now[1] - top, now[2] - width, now[3] - height, String(taken) === String([now[2], now[3]]), has, Boolean(card()), document.activeElement === gBrowser.selectedBrowser]`,
    [10, 0, 0, 10, true, true, false, true],
  )
  await t.test('the whole page, with its header once and at the top, and the page stands where it was', async () => {
    await go('')
    await browser.page('scrollTo(0, 900)')
    const tall = await browser.page('return document.documentElement.scrollHeight')
    const found = await browser.hands(`${HELP} await opened(); await press('[data-choice=whole]'); await finished(); const { size, point } = await newest(); return [size[1], point(5, 5), String(point(5, 905)) === '204,0,0']`)
    assert.deepEqual([...found, await browser.page('return scrollY')], [tall, [204, 0, 0], false, 900])
  })
  await step('a page whose parts fade in and away again', `await opened(); await press('[data-choice=whole]'); await finished(); const picture = await newest(); return [picture.size[1], missing(picture, 12, 200)]`, [2400, []], 'fade')
  await step('a page that takes away what nobody sees', `await opened(); await press('[data-choice=whole]'); await finished(); const picture = await newest(); return [picture.size[1], missing(picture, 40, 100)]`, [4000, []], 'feed')
  await step(
    'a list inside the page, all of it, and the list stands where it was',
    `await opened(); await press('[data-choice=whole]'); await finished(); const picture = await newest(); return [picture.size[1], missing(picture, 40, 80), box(gBrowser.selectedBrowser).width - picture.size[0]]`,
    [3200, [], 200],
    'chat',
  )
  await t.test('and the list is where it was', async () => assert.equal(await browser.page(`return document.querySelector('#list').scrollTop`), 500))
  await step(
    'a talk has its head only at the beginning and its field only at the end, and older words that come in do not disturb',
    `await opened(); await press('[data-choice=whole]'); await finished(); const picture = await newest(); return [picture.size[1], missing(picture, 40, 80, 50), staying(picture)]`,
    [3340, [], [0, 3250]],
    'talk',
  )
  await step(
    'a message that stays at the end of the window is at the end of the page',
    `await opened(); await press('[data-choice=whole]'); await finished(); const picture = await newest(); return [picture.size[1], missing(picture, 40, 100), staying(picture)]`,
    [4000, [39], [3880]],
    'message',
  )
  await t.test('only the text of a page, without our strip above it and our buttons under it, and both are back afterwards', async () => {
    await browser.goto(`about:reader?url=${encodeURIComponent(`${browser.web.url}article`)}`)
    const ours = () => browser.page("const { height } = document.querySelector('.end').getBoundingClientRect(); return [document.documentElement.dataset.state, height > 0 && Math.round(height), document.documentElement.scrollHeight]")
    let [state, height, tall] = await ours()
    for (let n = 0; n < 40 && state !== 'ready'; n++) {
      await new Promise(resolve => setTimeout(resolve, 100))
      ;[state, height, tall] = await ours()
    }
    const [size, colours] = await browser.hands(`${HELP} await opened(); await press('[data-choice=whole]'); await finished(); const { size, point } = await newest(); return [size[1], new Set(Array.from({ length: size[0] / 4 }, (_, n) => String(point(n * 4, 24)))).size]`)
    assert.ok(height > 30 && size <= tall - height, `${size} of ${tall}, and our buttons take ${height}`)
    assert.equal(colours, 1)
    assert.deepEqual(await ours(), ['ready', height, tall])
  })
  await step(
    'a page in a window of its own',
    `await press('#page-shape'); await press(all('.shape-choice')[1]); await wait(400); await opened(); const page = box(gBrowser.selectedBrowser), over = box(layer()); await shoot(); await finished()
     return [page.width < 1000, String(Object.values(over)) === String(Object.values(page)), String((await newest()).size) === String([page.width, page.height].map(Math.round))]`,
    [true, true, true],
    '',
  )
  await step(
    'it can be thrown away, and it comes back with its card, next to another one that was taken meanwhile',
    `await wait(600); await opened(); await shoot(); await finished(); const before = await files(); await wait(600); all('.picture-actions .tile').at(-1).click(); await until(async () => (await files()).length < before.length)
     const without = await files(), words = $('#toast span:not(.glass-icon)').textContent, undo = $('#toast .glass-button')
     await opened(); await drag(at(20, 60), at(120, 110)); await press('.picture-tools .primary'); await finished(); const between = await files(); undo.click(); await until(async () => (await files()).length > between.length); await finished()
     return [before.length - without.length, words, String(between) === String(before), (await files()).length - before.length, said()]`,
    [1, 'The picture was deleted', true, 1, 'Copied and saved'],
  )
  await step(
    'when it could not be kept that is said, and then the person is asked for another place',
    `const { write } = IOUtils; IOUtils.write = () => Promise.reject(new Error('no room')); await opened(); await shoot(); await finished(); const first = noted(), offered = buttons(); IOUtils.write = write
     await answerWith('Another place.png'); await wait(600); $('.picture-actions .tile').click(); await until(() => buttons().length === 4); return [first, offered, said(), (await files()).includes('Another place.png'), (await files()).some(name => name.endsWith('.part'))]`,
    ['Not saved: It was copied, but the disk may be full. Press Save and choose another place.', ['Save', 'Copy', 'Delete'], 'Copied and saved', true, false],
  )
  await step(
    'when the page stops working the tool goes too',
    `await opened(); const { osPid } = gBrowser.selectedBrowser.frameLoader.remoteTab; Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(osPid); await until(() => !layer()); return [Boolean(layer()), $('#tabbrowser-tabbox').hasAttribute('picture')]`,
    [false, false],
  )
  await step('nothing of the picture tool of Firefox is there', `return [Services.prefs.getBoolPref('screenshots.browser.component.enabled'), all('screenshots-buttons').length, Boolean(CustomizableUI.getWidget('screenshot-button')?.provider === CustomizableUI.PROVIDER_API)]`, [false, 0, false])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('a private window keeps nothing without being asked', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { visible: false, pages: PAGES, prepare, settings: { 'browser.privatebrowsing.autostart': true } })
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))
  await step('it is only copied', `await opened(); await shoot(); await finished(); return [said(), buttons(), await files()]`, ['Copied', ['Save', 'Copy', 'Delete'], []])
  await step(
    'a double press saves it once and presses nothing else, and only the private list knows',
    `const { DownloadsCommon } = ChromeUtils.importESModule('moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs'); let shown = 0; DownloadsCommon.openDownload = () => shown++
     await wait(600); const { right, top } = box($('.picture-actions .tile')), place = [right - 8, top + 20]; mouse('mousemove', place); for (const clickCount of [1, 2]) { mouse('mousedown', place, { clickCount }); mouse('mouseup', place, { clickCount }); await wait(140) }
     await until(() => buttons().length === 4); return [said(), shown, await files(), await listed('PRIVATE'), await listed('PUBLIC')]`,
    ['Copied and saved', 0, ['Page one.png'], ['Page one.png'], []],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
