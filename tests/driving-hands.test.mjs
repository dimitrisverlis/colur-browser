// Input of Chrome's protocol: what a page hears of the mouse and the keyboard of an extension, in front and behind others, and that nothing of it
// reaches the person who works beside it.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { driver, skip } from './lib/driver.mjs'
import { complaints } from './lib/window.mjs'

/* ---- What an extension sends. Everything goes out at once, as Claude and Puppeteer do it. */

const WORTH = { left: 1, right: 2, middle: 4 }
const mouse = (type, x, y, more) => ['Input.dispatchMouseEvent', { type, x, y, ...more }]
const move = (x, y, more) => mouse('mouseMoved', x, y, more)
const press = (x, y, { button = 'left', clickCount = 1, ...more } = {}) => mouse('mousePressed', x, y, { button, buttons: WORTH[button], clickCount, force: 0.5, ...more })
const release = (x, y, { button = 'left', clickCount = 1, ...more } = {}) => mouse('mouseReleased', x, y, { button, buttons: 0, clickCount, ...more })
const turn = (x, y, deltaY, more) => mouse('mouseWheel', x, y, { deltaX: 0, deltaY, ...more })
const click = (x, y, { times = 1, ...more } = {}) => {
  const each = Array.from({ length: times }, (none, n) => [press(x, y, { ...more, clickCount: n + 1 }), release(x, y, { ...more, clickCount: n + 1 })])
  return [move(x, y), ...each.flat()]
}
const drag = (from, ...to) => [move(...from), press(...from), ...to.map(([x, y]) => move(x, y, { button: 'left', buttons: 1 })), release(...to.at(-1))]
const down = (key, number, { text, ...more } = {}) => ['Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, windowsVirtualKeyCode: number, text, ...more }]
const up = (key, number, { text, ...more } = {}) => ['Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: number, ...more }]
const strike = (...how) => [down(...how), up(...how)]
const type = words => [...words].flatMap(sign => strike(sign, sign.toUpperCase().charCodeAt(0), { text: sign }))
const insert = text => ['Input.insertText', { text }]
const [ALT, CTRL, SHIFT] = [1, 2, 8]
const ctrl = (letter, more = 0) => strike(letter, letter.toUpperCase().charCodeAt(0), { code: `Key${letter.toUpperCase()}`, modifiers: CTRL | more })
const tab = (modifiers = 0) => strike('Tab', 9, { code: 'Tab', modifiers })
const enter = strike('Enter', 13, { code: 'Enter', text: '\r' })
/** A key that only does what the names in the list say. */
const edit = (...commands) => ['Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', windowsVirtualKeyCode: 65, commands }]
/** A sign that stands on a key as the third one, as on many keyboards. Windows says Ctrl and Alt for it. */
const third = (sign, letter) => strike(sign, letter.charCodeAt(0), { code: `Key${letter}`, text: sign, modifiers: ALT | CTRL })

/* ---- A page that writes down what it hears */

const WATCH = `<script>
const heard = []
const note = (...words) => heard.push(words.filter(word => word !== '').join(' '))
const held = event => ['alt', 'ctrl', 'meta', 'shift'].filter(name => event[name + 'Key']).join('+')
const about = {
  mouse: event => [event.button, event.buttons, event.detail, held(event)].join('/'),
  key: event => [event.key, held(event)].join('/'),
  input: event => [event.inputType ?? '', event.data ?? ''].join('/'),
}
const KINDS = {
  mouse: 'pointerover pointermove mouseover mousemove pointerdown mousedown pointerup mouseup click dblclick auxclick contextmenu',
  key: 'keydown keypress keyup', input: 'beforeinput input change', other: 'focus blur wheel dragstart dragenter dragleave drop dragend',
}
for (const [kind, types] of Object.entries(KINDS)) {
  for (const type of types.split(' ')) addEventListener(type, event => event.target.id && note(type, event.target.id, about[kind]?.(event) ?? '', event.isTrusted ? '' : 'UNTRUSTED'), true)
}
</script>`
const STYLE = `<style>
  html, body { margin: 0 } body { width: 3000px; height: 3000px; font: 16px monospace }
  body > * { position: absolute; margin: 0; box-sizing: border-box; left: 20px; width: 200px; height: 30px }
</style>`
const DRAGS = `<script>
card.ondragstart = event => { event.dataTransfer.setData('text/plain', 'the card'); event.dataTransfer.effectAllowed = 'copyMove' }
place.ondragover = event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }
place.ondrop = event => { event.preventDefault(); note('got', event.dataTransfer.getData('text/plain')) }
card.ondragend = event => note('ended with', event.dataTransfer.dropEffect)
</script>`
const THINGS = `<div id=card draggable=true style="top: 260px; width: 100px; height: 40px; background: #cde">card</div>
<div id=place style="left: 200px; top: 260px; width: 100px; height: 40px; background: #edc">place</div>`

const PAGE = name => `<!doctype html><meta charset=utf-8><title>Page ${name}</title>${STYLE}
<button id=go style="top: 20px">Go</button><input id=field style="top: 60px"><textarea id=text style="top: 100px; height: 60px"></textarea>
<select id=choice style="top: 180px"><option>one<option>two<option>three</select><input id=slide type=range min=0 max=100 value=0 style="top: 220px">${THINGS}
<div id=box style="top: 320px; height: 80px; overflow: auto"><div style="height: 800px">long</div></div>
<a id=link href="/three?linked" target=_blank title="The words of a link" style="top: 420px">link</a><input id=day type=date style="top: 460px">
<button id=opens style="top: 500px" onclick="window.open('/three?opened').focus()">opens a page</button>
<button id=small style="top: 540px" onclick="window.open('/two?small', 'small', 'width=300,height=200')">opens a small one</button>
<button id=says style="top: 580px" onclick="note('says'); alert('Hello'); note('said')">says something</button><button id=last style="top: 620px">last</button>${WATCH}${DRAGS}`
/** Where these things are. */
const [GO, FIELD, TEXT, CHOICE] = [[60, 35], [60, 75], [60, 130], [60, 195]]
const [CARD, PLACE, BOX, LINK, DAY] = [[60, 280], [250, 280], [120, 360], [60, 435], [205, 475]]
const [OPENS, SMALL, SAYS, LAST, NOTHING] = [[60, 515], [60, 555], [60, 595], [60, 635], [700, 300]]

/** Frames of the same website and of another one, and a form at the end. */
const FRAMES = `<!doctype html><meta charset=utf-8><title>Page three</title>${STYLE}<input id=first style="top: 20px">
<iframe id=near src="/near" style="top: 60px; width: 400px; height: 150px; border: 0"></iframe>
<iframe id=far style="top: 420px; width: 400px; height: 400px; border: 3px solid; transform: rotate(10deg)"></iframe>${THINGS}
<form action="/sent" style="left: 500px; top: 20px"><input id=name name=name></form>${WATCH}${DRAGS}
<script>far.src = location.origin.replace('127.0.0.1', 'localhost') + '/far'</script>`
const INNER = name => `<!doctype html><meta charset=utf-8><title>${name}</title>${STYLE}<input id=${name}1 style="top: 20px"><input id=${name}2 style="top: 60px">
<div id=place style="top: 100px; height: 40px; background: #edc">place</div><div id=card></div>${WATCH}${DRAGS}<style>body { height: 700px !important }</style>`
/** Forms that answer to the name of a field where one asks for something of the engine. */
const NAMED = `<!doctype html><meta charset=utf-8><title>Page three</title>${STYLE}<style>form { width: 300px !important }</style>
<form id=whole style="top: 20px; height: 100px"><input name=browsingContext></form>
<form id=rich contenteditable style="top: 140px; height: 60px">words<input name=controllers hidden></form>
<form id=still tabindex=0 style="top: 220px; height: 60px"><input name=editor hidden></form>${WATCH}`
/** Places for writing with much room below their text. Three presses there mark the last line. */
const ROOMS = `<!doctype html><meta charset=utf-8><title>Page two</title>${STYLE}<style>body > * { height: 100px !important }</style>
<textarea id=short style="top: 20px">some</textarea><textarea id=lines style="top: 140px">one\ntwo three</textarea>
<textarea id=ending style="top: 260px">one\ntwo\n</textarea><input id=high value="some words" style="top: 380px">
<textarea id=kept style="top: 500px" onmousedown="event.preventDefault(); focus(); setSelectionRange(2, 2)">some</textarea>
<div id=blank contenteditable style="left: 300px; top: 140px">one<br>two<br><br></div><div id=rich contenteditable style="left: 300px; top: 20px"><div>one</div><div>two three</div></div>`
/** A point in the turned frame, as the page around it counts. */
function inFar([x, y]) {
  const [middle, angle] = [[20 + 200, 420 + 200], Math.PI / 18]
  const [right, below] = [20 + 3 + x - middle[0], 420 + 3 + y - middle[1]]
  return [middle[0] + right * Math.cos(angle) - below * Math.sin(angle), middle[1] + right * Math.sin(angle) + below * Math.cos(angle)]
}

/** Two buttons to press, and a frame that is closed to the extension. It tells what it hears. */
const OF_OTHER = 'Cannot access a chrome-extension:// URL of different extension'
const BY_BROWSER = 'This page cannot be scripted due to an ExtensionsSettings policy.'
const TELLS = `for (const type of ['pointerover', 'pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu', 'keydown', 'keyup', 'beforeinput', 'input', 'wheel', 'dragover', 'drop'])
  addEventListener(type, () => parent.postMessage('the frame: ' + type, '*'), true)
addEventListener('message', () => document.querySelector('input').focus())`
const INSIDE = '<!doctype html><meta charset=utf-8><title>Closed</title><body style="margin: 0; height: 900px"><input style="width: 200px; height: 100px">'
const HOST = `<!doctype html><meta charset=utf-8><title>Page host</title>${STYLE}<button id=go style="top: 20px">Go</button><input id=field style="top: 60px">${THINGS}${WATCH}${DRAGS}
<iframe id=frame style="left: 400px; top: 20px; width: 300px; height: 200px; border: 0"></iframe><script>addEventListener('message', ({ data }) => note(data))</script>`

/** A page whose styles take their time, and a picture in it even more. Nothing is drawn before the styles are there. */
async function latePage(t) {
  const late = { '/styles': ['text/css', 250], '/picture': ['image/png', 700] }
  const server = http.createServer(({ url }, response) => setTimeout(() => response.writeHead(200, { 'content-type': late[url][0] }).end(), late[url][1]))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = `http://127.0.0.1:${server.address().port}`
  return `${PAGE('late').replace('<title>', `<link rel=stylesheet href="${address}/styles"><title>`)}<img src="${address}/picture" hidden>`
}

/** Asks until the answer is this one. */
async function becomes(look, wanted) {
  let last
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 25))) {
    last = await look()
    if (JSON.stringify(last) === JSON.stringify(wanted)) break
  }
  assert.deepEqual(last, wanted)
}

test('the mouse and the keyboard of an extension', { skip, timeout: 170_000 }, async t => {
  const late = await latePage(t)
  const browser = await driver(t, {
    pages: { '/': PAGE('one'), '/two': PAGE('two'), '/three': FRAMES, '/rooms': ROOMS, '/near': INNER('near'), '/far': INNER('far'), '/late': late, '/host': HOST, '/closed': `${INSIDE}<script>${TELLS}</script>` },
    settings: {
      // Where the screen shows everything larger, a page can only stand still at whole points of the screen, and so not at every number.
      'layout.css.devPixelsPerPx': '1.0',
      // Things glide as they do for people.
      'ui.prefersReducedMotion': 0,
      // The engine shows a page a moment after it is ready. Here that moment is longer, so that presses come before it.
      'nglayout.initialpaint.delay': 150,
      'nglayout.initialpaint.delay_in_oopif': 150,
      'extensions.quarantinedDomains.enabled': true,
      'extensions.quarantinedDomains.list': 'closed.house.localhost',
    },
    // An extension can mark its presses, and a script of its own in the page can tell them from others by that.
    manifest: { content_scripts: [{ matches: ['*://localhost/*'], js: ['guard.js'], run_at: 'document_start', all_frames: true }] },
    files: { 'guard.js': `addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('guard', 'here')); addEventListener('pointerdown', ({ twist }) => document.documentElement.setAttribute('twist', twist), true); for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) addEventListener(type, event => { if (type.startsWith('pointer')) globalThis.isMarked = event.twist === 45; if (globalThis.isMarked) event.stopImmediatePropagation() }, true)` },
  })
  const { ask, attach, detach, run, start, tabs } = browser
  const PATHS = ['/', '/two', '/three']
  const [FRONT, BACK, THIRD] = [0, 1, 2]

  /** Sends all of them at once. Gives back what went wrong. */
  const all = async (which, commands) => (await ask('sendAll', { tabId: tabs[which] }, commands)).filter(({ error }) => error).map(({ error }) => JSON.parse(error))
  /** Code in a page or in a frame of it, wherever it lies. */
  const inside = (which, code, where = PATHS[which]) => ask('inside', tabs[which], where, code)
  const heard = async (which, wanted, where) => (await inside(which, 'return heard.splice(0)', where)).filter(line => wanted.test(line))
  const calm = (which, where) => inside(which, 'scrollTo({ top: 0, left: 0, behavior: "instant" }); box.scrollTop = 0; heard.length = 0', where)

  /** What the person has: the page in front, who has the keyboard, and what is open in the window. */
  const person = () =>
    run(`const isOpen = ({ state }) => ['open', 'showing'].includes(state)
      const { activeWindow } = Services.focus
      const place = ({ document, gBrowser, gURLBar }) => gURLBar?.focused ? 'address' : document.activeElement === gBrowser?.selectedBrowser ? 'page' : 'elsewhere'
      return {
        front: gBrowser.selectedTab.label,
        keyboard: (activeWindow === window ? '' : 'another window: ') + (activeWindow ? place(activeWindow) : 'none'),
        open: [...all('menupopup, panel, tooltip').filter(isOpen), ...all('findbar').filter(({ hidden }) => !hidden)].map(({ id, localName }) => id || localName),
        pages: gBrowser.tabs.length,
        windows: [...Services.wm.getEnumerator(null)].length,
      }`)
  const UNTOUCHED = { front: 'Page one', keyboard: 'page', open: [], pages: 4, windows: 1 }
  // The person has already looked for a word in each of these pages. Only since then the engine has its field for that there.
  await run('for (const tab of gBrowser.tabs) await gBrowser.getFindBar(tab)')
  // The engine can miss a frame that is just being loaded when the extension comes. Then the script of the extension is not in it until it is loaded once more.
  const guard = () => inside(THIRD, `return document.documentElement.getAttribute('guard')`, '/far').catch(() => null)
  if ((await guard()) !== 'here') {
    await run('tabs()[2].linkedBrowser.reload()')
    await becomes(guard, 'here')
  }

  /** The pages that others have opened, and what closes them. */
  const opened = () => run(`return gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.pathQueryRef).filter(address => address.startsWith('/three?')).sort()`)
  const tidy = async () => {
    await run(`for (const one of Services.wm.getEnumerator('navigator:browser')) if (one !== window) one.close()
      gBrowser.selectedTab = tabs()[0]
      for (const tab of [...gBrowser.tabs]) if (tab.linkedBrowser.currentURI.query) gBrowser.removeTab(tab, { animate: false })
      await until(() => Services.wm.getMostRecentWindow('navigator:browser') === window)
      window.focus(); gURLBar.value = ''; gBrowser.selectedBrowser.focus()`)
    await becomes(person, UNTOUCHED)
  }
  /** Until the small window is there, and the person has the keyboard again. */
  const opensSmall = mine =>
    run(`await until(() => [...Services.wm.getEnumerator('navigator:browser')].some(({ gBrowser }) => gBrowser?.selectedBrowser.currentURI.query === 'small'))
      await until(() => Services.focus.activeWindow === ${mine})`)
  assert.deepEqual(await person(), UNTOUCHED)

  for (const [where, which] of [['behind another page', BACK], ['in front', FRONT]]) {
    await t.test(`${where}: a press is what Chrome makes of it`, async () => {
      await attach(which)
      assert.deepEqual(await all(which, click(...GO)), [])
      // The same commands gave this in Chromium, only that there the mouse is over something before it moves.
      const first = ['pointerover go -1/0/0/', 'pointermove go -1/0/0/', 'mouseover go 0/0/0/', 'mousemove go 0/0/0/']
      const once = n => ['pointerdown go 0/1/0/', `mousedown go 0/1/${n}/`, 'pointerup go 0/0/0/', `mouseup go 0/0/${n}/`, `click go 0/0/${n}/`]
      const ofMouse = /^(pointer|mouse|click|dblclick|auxclick|contextmenu)/
      assert.deepEqual(await heard(which, ofMouse), [...first, ...once(1)])
      const again = ['pointermove go -1/0/0/', 'mousemove go 0/0/0/']
      await all(which, click(...GO, { times: 3 }))
      assert.deepEqual(await heard(which, ofMouse), [...again, ...once(1), ...once(2), 'dblclick go 0/0/2/', ...once(3)])
      await all(which, click(...GO, { button: 'right' }))
      // Windows opens the list when the right button is let go, the other systems when it is pressed, and Chrome does the same there.
      const isLate = process.platform === 'win32'
      const right = ['pointerdown go 2/2/0/', 'mousedown go 2/2/1/', ...(isLate ? [] : ['contextmenu go 2/2/0/']), 'pointerup go 2/0/0/', 'mouseup go 2/0/1/', 'auxclick go 2/0/1/', ...(isLate ? ['contextmenu go 2/0/0/'] : [])]
      assert.deepEqual(await heard(which, ofMouse), [...again, ...right])
      await all(which, click(...GO, { modifiers: CTRL | SHIFT }))
      assert.deepEqual(await heard(which, /^click/), ['click go 0/0/1/ctrl+shift'])
      // It counts as one of a person, and what a listener puts off for a moment happens before the next listener.
      await inside(which, `const once = { once: true }
        go.addEventListener('click', () => { note('first', navigator.userActivation.isActive); Promise.resolve().then(() => note('between')) }, once)
        go.addEventListener('click', () => note('second'), once)`)
      await all(which, click(...GO))
      assert.deepEqual(await heard(which, /^(first|between|second)/), ['first true', 'between', 'second'])
      assert.deepEqual(await person(), UNTOUCHED)
    })

    await t.test(`${where}: it writes, also in Greek and with emoji`, async () => {
      assert.deepEqual(await all(which, [...click(...TEXT), ...type('a')]), [])
      const letter = ['keydown text a/', 'keypress text a/', 'beforeinput text insertText/a', 'input text insertText/a', 'keyup text a/']
      assert.deepEqual(await heard(which, /^(key|beforeinput|input)/), letter)
      await all(which, [insert('Καλημέρα κόσμε 😀'), ...enter, ...type('ώ😀!'), ...third('@', 'Q')])
      const written = ['insertText/Καλημέρα κόσμε 😀', 'insertLineBreak/', 'insertText/ώ', 'insertText/😀', 'insertText/!', 'insertText/@']
      assert.deepEqual(await heard(which, /^beforeinput/), written.map(what => `beforeinput text ${what}`))
      assert.equal(await inside(which, 'return text.value'), 'aΚαλημέρα κόσμε 😀\nώ😀!@')
      // The two halves of Enter, as others send it. Together they make one line.
      await all(which, [down('Enter', 13), ['Input.dispatchKeyEvent', { type: 'char', text: '\r' }], up('Enter', 13)])
      assert.equal(await inside(which, 'return text.value.split("\\n").length'), 3)
      // Words that are still being put together, as with an input method.
      const compose = text => ['Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }]
      await all(which, [...click(...FIELD), compose('k'), compose('か'), compose('かん'), insert('感')])
      assert.equal(await inside(which, 'return field.value'), '感')
    })

    await t.test(`${where}: shortcuts work in the page and do nothing in the browser`, async () => {
      await all(which, [...click(...TEXT), ...ctrl('a'), ...type('new'), ...ctrl('a'), ...strike('Delete', 46), insert('words'), ...ctrl('z')])
      assert.equal(await inside(which, 'return text.value'), '')
      await calm(which)
      await all(which, [...ctrl('t'), ...ctrl('w'), ...ctrl('l'), ...ctrl('n'), ...ctrl('k'), ...strike('F5', 116), ...strike('F6', 117)])
      const keys = ['keydown text t/ctrl', 'keydown text w/ctrl', 'keydown text l/ctrl', 'keydown text n/ctrl', 'keydown text k/ctrl', 'keydown text F5/', 'keydown text F6/']
      assert.deepEqual(await heard(which, /^keydown/), keys)
      // The engine would open its field for finding after each of these, and take the next letters for it.
      await calm(which)
      for (const keys of [type('/'), type("'"), ctrl('f')]) {
        await all(which, [...click(...GO), ...keys, ...type('e')])
        assert.deepEqual(await person(), UNTOUCHED)
      }
      assert.deepEqual(await heard(which, /^keypress/), ['/', 'e', "'", 'e', 'e'].map(key => `keypress go ${key}/`))
      await all(which, [...click(...TEXT), ...type('x/y')])
      assert.equal(await inside(which, 'return text.value'), 'x/y')
    })

    await t.test(`${where}: Tab stays in the page`, async () => {
      const focused = 'return document.activeElement.id'
      await all(which, [...click(...LAST), ...tab()])
      assert.equal(await inside(which, focused), 'go')
      await all(which, tab(SHIFT))
      assert.equal(await inside(which, focused), 'last')
      await all(which, [...click(...FIELD), ...tab(), ...tab()])
      assert.equal(await inside(which, focused), 'choice')
      assert.deepEqual(await person(), UNTOUCHED)
    })

    await t.test(`${where}: a list, a slider, and a thing that is dragged onto another`, async () => {
      await calm(which)
      await all(which, [...click(...CHOICE), ...strike('ArrowDown', 40), ...strike('ArrowDown', 40)])
      assert.equal(await inside(which, 'return choice.value'), 'three')
      assert.deepEqual(await heard(which, /^(input|change) choice/), ['input choice /', 'change choice /', 'input choice /', 'change choice /'])
      await all(which, drag([28, 235], [60, 235], [100, 235], [212, 235]))
      assert.equal(await inside(which, 'return slide.value'), '100')
      await calm(which)
      await all(which, drag(CARD, [120, 285], PLACE))
      assert.deepEqual(await heard(which, /^(mouseup|click|drop|got|dragstart|dragend|ended)/), ['dragstart card', 'drop place', 'got the card', 'dragend card', 'ended with move'])
      // Nothing hangs on the mouse afterwards.
      await all(which, click(...GO))
      assert.deepEqual(await heard(which, /^(click|drag)/), ['click go 0/0/1/'])
    })

    await t.test(`${where}: it scrolls exactly so far, and has arrived when the answer comes`, async () => {
      const places = 'return [scrollX, scrollY, box.scrollTop]'
      await calm(which)
      await all(which, [turn(...NOTHING, 300), turn(...NOTHING, 0, { deltaX: 100 })])
      assert.deepEqual(await inside(which, places), [100, 300, 0])
      await calm(which)
      await all(which, [turn(...BOX, 100)])
      assert.deepEqual(await inside(which, places), [0, 0, 100])
      // To its end, and then the page goes on.
      await all(which, [turn(...BOX, 5000), turn(...BOX, 50)])
      assert.deepEqual(await inside(which, places), [0, 50, 720])
      await calm(which)
      const gesture = yDistance => ['Input.synthesizeScrollGesture', { x: NOTHING[0], y: NOTHING[1], xDistance: 0, yDistance, gestureSourceType: 'mouse', speed: 8000 }]
      await all(which, [gesture(-600), gesture(0), gesture(150)])
      assert.deepEqual(await inside(which, places), [0, 450, 0])
      // With Ctrl it would be larger or smaller, and nothing moves.
      await all(which, [turn(...NOTHING, 100, { modifiers: CTRL })])
      assert.deepEqual(await inside(which, places), [0, 450, 0])
      // This one glides.
      await calm(which)
      await all(which, [...click(...GO), ...strike('End', 35)])
      await becomes(() => inside(which, 'return scrollY === document.scrollingElement.scrollTopMax'), true)
      await calm(which)
    })

    await t.test(`${where}: nothing of the page opens in the window of the person`, async () => {
      await all(which, [...click(...CHOICE), ...click(...DAY), move(...LINK), ...click(...NOTHING, { button: 'middle' })])
      // After this time the words of a link would have come up.
      await all(which, [move(...LINK), move(LINK[0] + 5, LINK[1])])
      await new Promise(resolve => setTimeout(resolve, 900))
      assert.deepEqual(await person(), UNTOUCHED)
      if (which === BACK) assert.equal(await run('return XULBrowserWindow.overLink'), '')
      await all(which, [move(...NOTHING)])
      await calm(which)
    })
    await detach(which)
  }

  /** The person presses something in the page in front. */
  const byPerson = point => run(`const page = box(gBrowser.selectedBrowser); await press([page.left + args[1], page.top + args[2]])`, ...point)
  const hasList = { ...UNTOUCHED, open: ['ContentSelectDropdownPopup'] }

  await t.test('when the person presses it a list opens as always', async () => {
    await attach(FRONT)
    await all(FRONT, click(...CHOICE))
    await byPerson(CHOICE)
    await becomes(person, hasList)
    await run(`$('#ContentSelectDropdownPopup').hidePopup(); gBrowser.selectedBrowser.focus()`)
    await detach(FRONT)
  })

  await t.test('what a page behind opens stays behind', async () => {
    await attach(BACK)
    await all(BACK, [...click(...LINK), ...click(...OPENS), ...click(...LINK, { modifiers: CTRL | SHIFT })])
    await becomes(opened, ['/three?linked', '/three?linked', '/three?opened'])
    assert.deepEqual(await person(), { ...UNTOUCHED, pages: 7 })
    // A small window opens in front. The person has the keyboard again before anybody can press a key.
    await run('gURLBar.focus()')
    await all(BACK, click(...SMALL))
    await opensSmall('window')
    assert.deepEqual(await person(), { ...UNTOUCHED, keyboard: 'address', pages: 7, windows: 2 })
    await tidy()
    await detach(BACK)
  })

  await t.test('a person in another window keeps the keyboard, whatever a page in front of this one opens', async () => {
    await attach(FRONT)
    await run(`window.other = OpenBrowserWindow({ private: true })
      await until(() => other.gBrowserInit?.delayedStartupFinished && Services.focus.activeWindow === other)
      other.gURLBar.focus()`)
    const BUSY = { ...UNTOUCHED, keyboard: 'another window: address' }
    await all(FRONT, click(...OPENS))
    await becomes(person, { ...BUSY, front: 'Page three', pages: 5, windows: 2 })
    await run('gBrowser.selectedTab = tabs()[0]')
    await all(FRONT, [...click(...LINK, { modifiers: CTRL }), ...click(...LINK, { modifiers: SHIFT }), ...click(...SMALL)])
    await opensSmall('other')
    await becomes(opened, ['/three?linked', '/three?linked', '/three?opened'])
    // The page wants its small window in front again.
    await inside(FRONT, `go.addEventListener('click', () => window.open('', 'small').focus(), { once: true })`)
    await all(FRONT, click(...GO))
    assert.deepEqual(await person(), { ...BUSY, pages: 7, windows: 3 })
    // A small window has no room for a page that it opens.
    const [small] = await ask('tabs', `${browser.web.url}two?small`)
    await ask('attach', { tabId: small })
    await ask('inside', small, '/two', 'link.focus()')
    await ask('sendAll', { tabId: small }, enter)
    await becomes(opened, ['/three?linked', '/three?linked', '/three?linked', '/three?opened'])
    assert.deepEqual(await person(), { ...BUSY, pages: 8, windows: 3 })
    await tidy()
    await detach(FRONT)
  })

  await t.test('from a page in front it comes to the front', async () => {
    await attach(FRONT)
    await all(FRONT, click(...OPENS))
    await becomes(async () => (await person()).front, 'Page three')
    await tidy()
    await detach(FRONT)
  })

  await t.test('the person writes in the address field meanwhile and loses nothing', async () => {
    await Promise.all([attach(FRONT), attach(BACK)])
    for (const which of [FRONT, BACK]) await inside(which, 'scrollTo({ top: 0, behavior: "instant" }); text.value = field.value = ""')
    const words = 'the quick brown fox jumps over the lazy dog'
    const commands = [...click(...TEXT), ...type(words), ...click(...FIELD), ...type(words), insert(' κόσμε'), ...click(...GO), turn(...NOTHING, 200)]
    await run('gURLBar.focus(); gURLBar.select()')
    const answers = await Promise.all([FRONT, BACK].map(which => start('sendAll', { tabId: tabs[which] }, commands)))
    const own = 'www.example.com/what-the-person-writes'
    const field = await run(`for (const letter of args[1]) { hands.synthesizeKey(letter, {}, window); await wait(5) } return gURLBar.value`, own)
    for (const answer of answers) assert.deepEqual((await answer()).filter(({ error }) => error), [])
    assert.equal(field, own)
    assert.deepEqual(await run('return [gURLBar.value, gURLBar.focused]'), [own, true])
    for (const which of [FRONT, BACK]) assert.deepEqual(await inside(which, 'return [text.value, field.value, scrollY]'), [words, `${words} κόσμε`, 200])
    await run(`gURLBar.handleRevert(); gURLBar.view.close(); gBrowser.selectedBrowser.focus()`)
    await Promise.all([calm(FRONT), calm(BACK)])
    await Promise.all([detach(FRONT), detach(BACK)])
  })

  await t.test('while the page says something every press is forgotten, and the one before it waits', async () => {
    await attach(BACK)
    await inside(BACK, 'text.value = ""')
    const DIALOG = `const button = () => gBrowser.getTabDialogBox(tabs()[1].linkedBrowser).getContentDialogManager().dialogs[0]?.frameContentWindow?.Dialog?.ui?.button0\n`
    const answers = await start('sendAll', { tabId: tabs[BACK] }, [...click(...SAYS), ...click(...GO)])
    await run(`${DIALOG} await until(button)`)
    assert.deepEqual(await all(BACK, [...click(...TEXT), ...type('no'), insert('no'), mouse('press', 1, 1)]), [{ code: -32602, message: "Unexpected event type 'press'" }])
    await run(`${DIALOG} button().click(); await until(() => !button())`)
    assert.deepEqual((await answers()).filter(({ error }) => error), [])
    assert.deepEqual(await heard(BACK, /^(says|said|click)/), ['click says 0/0/1/', 'says', 'said', 'click go 0/0/1/'])
    await all(BACK, [...click(...TEXT), ...type('yes')])
    assert.equal(await inside(BACK, 'return text.value'), 'yes')
    await detach(BACK)
  })

  await t.test('it lets go in the middle, and nothing hangs', async () => {
    await attach(BACK)
    await calm(BACK)
    // The mouse has the number that it has in every Chrome. That of the person has another one, so a page cannot hold both at once.
    await inside(BACK, `go.addEventListener('pointerdown', ({ pointerId, pointerType }) => note('number', pointerId, pointerType), { once: true })`)
    await all(BACK, [move(...GO), press(...GO)])
    assert.deepEqual(await inside(BACK, 'return heard.filter(line => line.startsWith("number"))'), ['number 1 mouse'])
    await detach(BACK)
    await attach(BACK)
    assert.deepEqual(await heard(BACK, /^(mousedown|mouseup|click)/), ['mousedown go 0/1/1/'])
    // What was held would be dragged with the next move, and what was dragged would still hang on the mouse.
    await all(BACK, [move(...CARD), press(...CARD)])
    await detach(BACK)
    await attach(BACK)
    await all(BACK, [move(...PLACE), move(...CARD), press(...CARD), move(...PLACE, { button: 'left', buttons: 1 })])
    await detach(BACK)
    const ofDrag = 'return heard.filter(line => /^(drag|drop|got|ended)/.test(line))'
    await becomes(() => inside(BACK, ofDrag), ['dragstart card', 'dragenter place', 'dragleave place', 'dragend card', 'ended with none'])
    await inside(BACK, 'heard.length = 0')
    await attach(BACK)
    await all(BACK, click(...GO))
    assert.deepEqual(await heard(BACK, /^(click|drag)/), ['click go 0/0/1/'])
    // "Press and hold" of Claude ends in this way, or beside the page. No click comes, and nothing is dragged with the next move.
    for (const [x, y, how] of [[...CARD, { button: 'right' }], [-1, -1]]) await all(BACK, [move(...CARD), press(...CARD), release(x, y, how), move(...PLACE)])
    assert.deepEqual(await heard(BACK, /^(click|drag)/), [])
  })

  await t.test('the page hears of the move first, and then that something is dragged', async () => {
    await calm(BACK)
    await all(BACK, [move(...CARD), press(...CARD), move(...PLACE, { button: 'left', buttons: 1 })])
    const moves = [['card', '0'], ['place', '1']].map(([where, buttons]) => [`pointermove ${where} -1/${buttons}/0/`, `mousemove ${where} 0/${buttons}/0/`])
    assert.deepEqual(await heard(BACK, /^(pointermove|mousemove|dragstart)/), [...moves.flat(), 'dragstart card'])
    await all(BACK, [release(...PLACE)])
    await calm(BACK)
  })

  await t.test('the extension can carry further by itself what it drags', async () => {
    await all(BACK, [['Input.setInterceptDrags', { enabled: true }], move(...CARD), press(...CARD), move(...PLACE, { button: 'left', buttons: 1 })])
    const told = (await browser.heard('Input.dragIntercepted')).find(({ method }) => method === 'Input.dragIntercepted')
    const data = { items: [{ mimeType: 'text/plain', data: 'the card' }], dragOperationsMask: 17 }
    assert.deepEqual(told.params, { data })
    assert.deepEqual(await heard(BACK, /^(drop|dragenter)/), [])
    const drop = ['dragEnter', 'dragOver', 'drop'].map(what => ['Input.dispatchDragEvent', { type: what, x: PLACE[0], y: PLACE[1], data }])
    await all(BACK, [...drop, release(...PLACE)])
    assert.deepEqual(await heard(BACK, /^(drop|got|ended)/), ['drop place', 'got the card', 'ended with move'])
    await all(BACK, [['Input.setInterceptDrags', { enabled: false }], move(...CARD), press(...CARD), move(...PLACE, { button: 'left', buttons: 1 }), ['Input.cancelDragging'], release(...PLACE)])
    assert.deepEqual(await heard(BACK, /^(drop|got|ended)/), ['ended with none'])
  })

  await t.test('what is let go where nobody takes it opens nothing', async () => {
    // The engine would leave the page for it, and tells the window so first.
    await run(`window.left = []; const { linkedBrowser: page } = tabs()[1]; const { droppedLinkHandler } = page
      page.droppedLinkHandler = (event, links) => left.push(...links.map(({ url }) => url)); window.asBefore = () => (page.droppedLinkHandler = droppedLinkHandler)`)
    const links = ['text/uri-list', 'text/plain'].map(mimeType => ({ items: [{ mimeType, data: `${browser.web.url}three?dropped` }], dragOperationsMask: 1 }))
    for (const data of links) assert.deepEqual(await all(BACK, ['dragEnter', 'dragOver', 'drop'].map(what => ['Input.dispatchDragEvent', { type: what, x: NOTHING[0], y: NOTHING[1], data }])), [])
    assert.deepEqual(await heard(BACK, /^drop/), [])
    assert.deepEqual(await run('asBefore(); return left'), [])
  })

  await t.test('what it cannot do is said as in Chrome', async () => {
    const params = -32602
    const at = { x: 1, y: 1 }
    const WRONG = [
      ['dispatchMouseEvent', { type: 'press', ...at }, params, "Unexpected event type 'press'"],
      ['dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'thumb' }, params, 'Invalid mouse button'],
      ['dispatchMouseEvent', { type: 'mouseMoved', ...at, force: 2 }, params, "'force' should be in the range of [0,1]"],
      ['dispatchMouseEvent', { type: 'mouseMoved', ...at, twist: 400 }, params, "'twist' should be in the range of [0,359]"],
      ['dispatchMouseEvent', { type: 'mouseWheel', ...at }, params, "'deltaX' and 'deltaY' are expected for mouseWheel event"],
      ['dispatchMouseEvent', { type: 'mousePressed' }, params, 'Invalid parameters'],
      ['dispatchKeyEvent', { type: 'down' }, params, "Unexpected event type 'down'"],
      ['dispatchKeyEvent', { type: 'keyDown', text: 'word' }, params, "Invalid 'text' parameter"],
      ['dispatchKeyEvent', { type: 'keyDown', windowsVirtualKeyCode: 70000 }, params, "Invalid 'windowsVirtualKeyCode' parameter"],
      ['dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] }, params, 'Must send a TouchStart first to start a new touch.'],
      ['dispatchTouchEvent', { type: 'touchStart', touchPoints: [] }, params, 'TouchStart and TouchMove must have at least one touch point.'],
      ['dispatchDragEvent', { type: 'drop', ...at, data: { items: [], files: ['a.txt'], dragOperationsMask: 1 } }, params, 'Not allowed'],
      ['synthesizeScrollGesture', { x: 50000, y: 1, yDistance: 5 }, params, 'Position out of bounds'],
      ['synthesizeScrollGesture', { ...at, yDistance: 5, speed: 0 }, params, 'Speed must be positive'],
      ['imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0, replacementStart: 1 }, params, 'Either both replacement start/end are specified or neither.'],
      ['enable', {}, -32601, "'Input.enable' wasn't found"],
      ['setIgnoreInputEvents', { ignore: true }, -32601, "'Input.setIgnoreInputEvents' wasn't found"],
    ]
    const said = await all(BACK, WRONG.map(([name, how]) => [`Input.${name}`, how]))
    assert.deepEqual(said.map(({ code, message }) => [code, message]), WRONG.map(([, , code, message]) => [code, message]))
    await calm(BACK)
  })

  await t.test('fingers', async () => {
    await inside(BACK, `for (const type of ['touchstart', 'touchmove', 'touchend']) go.addEventListener(type, ({ touches }) => note(type, touches.length))`)
    const touch = (what, ...points) => ['Input.dispatchTouchEvent', { type: what, touchPoints: points.map(([x, y]) => ({ x, y })) }]
    assert.deepEqual(await all(BACK, [touch('touchStart', GO), touch('touchMove', [GO[0] + 1, GO[1]]), touch('touchEnd')]), [])
    assert.deepEqual(await heard(BACK, /^(touch|click)/), ['touchstart 1', 'touchmove 1', 'touchend 0', 'click go 0/0/1/'])
    await detach(BACK)
  })

  /* ---- Frames */

  const focusedIn = async () => [
    await inside(THIRD, 'return document.activeElement.id'),
    await inside(THIRD, 'return document.activeElement.id', '/near'),
    await inside(THIRD, 'return document.activeElement.id', '/far'),
  ]

  await t.test('a frame of another website hears the press and the keys, also when it is turned', async () => {
    await attach(THIRD)
    assert.deepEqual(await all(THIRD, [...click(...inFar([60, 35])), ...type('far'), ...click(60, 60 + 35), ...type('near'), ...click(60, 35), ...type('page')]), [])
    assert.equal(await inside(THIRD, 'return far1.value', '/far'), 'far')
    assert.equal(await inside(THIRD, 'return near1.value', '/near'), 'near')
    assert.equal(await inside(THIRD, 'return first.value'), 'page')
    assert.deepEqual(await heard(THIRD, /^(mousedown|click)/, '/far'), ['mousedown far1 0/1/1/', 'click far1 0/0/1/'])
  })

  await t.test('on the border of the frame the page around it hears the press', async () => {
    await inside(THIRD, 'heard.length = 0')
    await all(THIRD, click(...inFar([-2, 100])))
    assert.deepEqual(await heard(THIRD, /^(mousedown|click)/), ['mousedown far 0/1/1/', 'click far 0/0/1/'])
    assert.deepEqual(await heard(THIRD, /^(mousedown|click)/, '/far'), [])
    await all(THIRD, click(60, 35))
    await inside(THIRD, 'heard.length = 0')
  })

  await t.test('Tab goes through all of them, forwards and back', async () => {
    const WAY = [['near', 'near1'], ['near', 'near2'], ['far', 'far1'], ['far', 'far2'], ['name'], ['first']]
    const where = async () => {
      const [page, near, far] = await focusedIn()
      return page === 'near' ? [page, near] : page === 'far' ? [page, far] : [page]
    }
    const way = []
    for (const modifiers of [0, SHIFT]) {
      for (const none of WAY) {
        await all(THIRD, tab(modifiers))
        way.push(await where())
      }
    }
    assert.deepEqual(way, [...WAY, ['name'], ...WAY.slice(0, 4).reverse(), ['first']])
    assert.deepEqual(await person(), UNTOUCHED)
  })

  await t.test('it scrolls in the frame, and then the page around it', async () => {
    const point = inFar([300, 200])
    await all(THIRD, [turn(...point, 100)])
    assert.deepEqual([await inside(THIRD, 'return scrollY'), await inside(THIRD, 'return scrollY', '/far')], [0, 100])
    await all(THIRD, [turn(...point, 5000), turn(...point, 40)])
    assert.deepEqual([await inside(THIRD, 'return scrollY'), await inside(THIRD, 'return scrollY === document.scrollingElement.scrollTopMax', '/far')], [40, true])
    for (const where of ['/three', '/far']) await inside(THIRD, 'scrollTo({ top: 0, behavior: "instant" }); heard.length = 0', where)
  })

  await t.test('a thing is dragged from the page into the frame', async () => {
    await all(THIRD, drag(CARD, [150, 300], inFar([80, 115]), inFar([90, 120])))
    assert.deepEqual(await heard(THIRD, /^(drop|got)/, '/far'), ['drop place', 'got the card'])
    assert.deepEqual(await heard(THIRD, /^(drop|ended)/), ['ended with move'])
  })

  const outside = (what, [x, y]) => ['Input.dispatchDragEvent', { type: what, x, y, data: { items: [{ mimeType: 'text/plain', data: 'from outside' }], dragOperationsMask: 17 } }]
  await t.test('what comes from outside goes over the page into the frame', async () => {
    const point = inFar([80, 115])
    const ofThis = /^(drag|drop|got|click)/
    assert.deepEqual(await all(THIRD, [outside('dragEnter', PLACE), outside('dragOver', point), outside('drop', point)]), [])
    assert.deepEqual(await heard(THIRD, ofThis), ['dragenter place', 'dragleave place'])
    assert.deepEqual(await heard(THIRD, ofThis, '/far'), ['dragenter place', 'drop place', 'got from outside'])
    // One that nobody carries further does not hang on the mouse.
    await all(THIRD, [outside('dragEnter', PLACE), ...click(60, 35)])
    assert.deepEqual(await heard(THIRD, ofThis), ['dragenter place', 'dragleave place', 'click first 0/0/1/'])
  })

  await t.test('only the scripts of the extension itself see its mark', async () => {
    await all(THIRD, click(...inFar([60, 75]), { twist: 45 }))
    const got = await heard(THIRD, /^(pointerdown|mousedown|click)/, '/far')
    // When this fails it says whether the script of the extension was there, and what it read.
    const about = await inside(THIRD, `return ['guard', 'twist'].map(name => name + ': ' + document.documentElement.getAttribute(name)).join(', ')`, '/far')
    assert.deepEqual(got, [], about)
    await all(THIRD, click(...inFar([60, 75])))
    assert.deepEqual(await heard(THIRD, /^(pointerdown|mousedown|click)/, '/far'), ['pointerdown far2 0/1/0/', 'mousedown far2 0/1/1/', 'click far2 0/0/1/'])
  })

  await t.test('after something was let go the next press goes into the frame, also when nobody has said that the button is up', async () => {
    const drop = ['dragEnter', 'dragOver', 'drop'].map(what => outside(what, PLACE))
    const carried = [['Input.setInterceptDrags', { enabled: true }], move(...CARD), press(...CARD), move(...PLACE, { button: 'left', buttons: 1 })]
    assert.deepEqual(await all(THIRD, [...carried, ...drop, ['Input.setInterceptDrags', { enabled: false }], ...click(...inFar([60, 35]))]), [])
    assert.deepEqual(await heard(THIRD, /^(dragstart|ended|click)/), ['dragstart card', 'ended with move'])
    assert.deepEqual(await heard(THIRD, /^click/, '/far'), ['click far1 0/0/1/'])
  })

  await t.test('a frame cannot send a press or a text on into the page around it', async () => {
    // As if somebody had taken over the process of the frame: it says that what is meant for it belongs into another frame. The page around it
    // and the frame itself are not in it.
    const numbers = await run(`const { browsingContext: top } = tabs()[2].linkedBrowser
      const frame = top.children.find(({ currentWindowGlobal: page }) => page.documentURI.filePath === '/far')
      const ready = new Promise(done => Services.ppmm.addMessageListener('test:ready', ({ data }) => data === frame.currentWindowGlobal.osPid && done()))
      Services.ppmm.loadProcessScript('data:,' + encodeURIComponent(args[1]), false)
      await ready
      return [top.id, frame.id]`,
      `{ const { default: Hands } = ChromeUtils.importESModule('resource://custom/driving/in-page/hands.sys.mjs')
        const { carryOut } = Hands.prototype
        Hands.prototype.carryOut = async function (data) {
          const [, id] = /^belongs to (.+)$/.exec(this.view?.document.title) ?? []
          return id ? { frame: { id: Number(id), x: 60, y: 35 } } : carryOut.call(this, data)
        }
        Services.cpmm.sendAsyncMessage('test:ready', Services.appinfo.processID) }`)
    await all(THIRD, click(...inFar([60, 35])))
    await inside(THIRD, 'first.value = ""; first.focus(); far.focus(); heard.length = 0')
    for (const number of numbers) {
      await inside(THIRD, `document.title = 'belongs to ${number}'`, '/far')
      assert.deepEqual(await all(THIRD, [...click(...inFar([60, 35])), ...type('a'), insert('b'), outside('dragOver', inFar([80, 115]))]), [])
    }
    assert.deepEqual(await heard(THIRD, /^(pointerdown|mousedown|click|key|input|drag)/), [])
    await inside(THIRD, 'document.title = "far"; heard.length = 0', '/far')
    await all(THIRD, [...click(...inFar([60, 35]))])
    assert.deepEqual(await heard(THIRD, /^click/, '/far'), ['click far1 0/0/1/'])
  })

  await t.test('the page takes the frame away in the middle of a press', async () => {
    await inside(THIRD, `near1.addEventListener('pointerdown', () => frameElement.remove())`, '/near')
    assert.deepEqual(await all(THIRD, click(60, 60 + 35)), [])
    await inside(THIRD, `addEventListener('message', () => far.remove(), { once: true })`)
    await inside(THIRD, `far1.addEventListener('mousedown', () => parent.postMessage('away', '*'))`, '/far')
    const point = inFar([60, 35])
    assert.deepEqual(await all(THIRD, [move(...point), press(...point)]), [])
    await becomes(() => inside(THIRD, 'return document.querySelectorAll("iframe").length'), 0)
    assert.deepEqual(await all(THIRD, [release(...point), ...click(60, 35), ...type('!')]), [])
    assert.deepEqual(await heard(THIRD, /^(click|input)/), ['click first 0/0/1/', 'input first insertText/!'])
  })

  await t.test('a form is sent with Enter', async () => {
    await all(THIRD, [...click(560, 35), ...type('Nobody'), ...enter])
    await becomes(() => run('return tabs()[2].linkedBrowser.currentURI.pathQueryRef'), '/sent?name=Nobody')
  })

  await t.test('three presses mark the line as in Chrome, also in the empty part below the text', async () => {
    await run(`tabs()[2].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, `${browser.web.url}rooms`)
    await becomes(() => run('return tabs()[2].linkedBrowser.contentTitle'), 'Page two')
    const inRooms = code => inside(THIRD, code, '/rooms')
    const marked = {}
    for (const [id, y] of [['short', 100], ['lines', 220], ['ending', 340], ['high', 460], ['kept', 580]]) {
      assert.deepEqual(await all(THIRD, click(60, y, { times: 3 })), [])
      marked[id] = await inRooms(`return ${id}.value.slice(${id}.selectionStart, ${id}.selectionEnd)`)
    }
    // A Chromium said this for the same page. At "kept" the page has prevented it.
    assert.deepEqual(marked, { short: 'some', lines: 'two three', ending: 'two\n', high: 'some words', kept: '' })
    await all(THIRD, [...click(60, 100, { times: 3 }), insert('10'), ...click(340, 100, { times: 3 }), insert('new'), ...click(340, 220, { times: 3 }), insert('new')])
    assert.deepEqual(await inRooms('return [short.value, rich.innerText, blank.innerText]'), ['10', 'one\nnew', 'one\ntwo\nnew'])
    // The end of the line belongs to it.
    await all(THIRD, click(40, 150, { times: 3 }))
    assert.equal(await inRooms('return lines.value.slice(lines.selectionStart, lines.selectionEnd)'), 'one\n')
  })

  await t.test('a page that cannot be seen yet hears the press and the keys as soon as it can', async () => {
    await run(`tabs()[2].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, `${browser.web.url}late`)
    await becomes(() => run('return tabs()[2].linkedBrowser.currentURI.pathQueryRef'), '/late')
    assert.deepEqual(await all(THIRD, [...click(...FIELD), ...type('soon')]), [])
    assert.equal(await inside(THIRD, 'return field.value', '/late'), 'soon')
  })

  /* ---- What is closed to the extension */

  const other = path.join(browser.profile, 'other')
  mkdirSync(other)
  writeFileSync(path.join(other, 'manifest.json'), JSON.stringify({ manifest_version: 2, name: 'Other', version: '1', browser_specific_settings: { gecko: { id: 'other@example.invalid' } }, web_accessible_resources: ['frame.html', 'frame.js'] }))
  writeFileSync(path.join(other, 'frame.html'), `${INSIDE}<script src="frame.js"></script>`)
  writeFileSync(path.join(other, 'frame.js'), TELLS)
  const { port } = new URL(browser.web.url)
  const host = await run(
    `const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
     file.initWithPath(args[1])
     const { id } = await AddonManager.installTemporaryAddon(file)
     const { linkedBrowser: page } = tabs()[2]
     page.fixupAndLoadURIString(args[2], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
     await until(() => page.contentTitle === 'Page host')
     return WebExtensionPolicy.getByID(id).mozExtensionHostname`,
    other,
    `http://open.house.localhost:${port}/host`,
  )

  const SHUT = [
    ['another extension', `moz-extension://${host}/frame.html`, OF_OTHER],
    ['a website that is closed', `http://closed.house.localhost:${port}/closed`, BY_BROWSER],
  ]
  for (const [whose, address, CLOSED] of SHUT) {
    await t.test(`no press and no key lands in a frame of ${whose}`, async () => {
      const onHost = code => inside(THIRD, code, '/host')
      const said = async commands => (await all(THIRD, commands)).map(({ message }) => message)
      const lines = () => onHost('return heard.splice(0).filter(line => /^(the frame|click|drop|got|keydown|input)/.test(line))')
      await onHost(`return new Promise(done => { frame.onload = () => done(1); frame.src = ${JSON.stringify(address)} })`)
      const IN_FRAME = [500, 70]
      assert.deepEqual(await said(click(...IN_FRAME)), [CLOSED])
      assert.deepEqual(await said(click(...IN_FRAME, { button: 'right' })), [CLOSED])
      assert.deepEqual(await said([['Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 500, y: 70 }] }]]), [CLOSED])
      // Passing over it, and letting something go there, is no mistake. It hears nothing of that either.
      assert.deepEqual(await said([...drag(CARD, [300, 200], IN_FRAME), move(...IN_FRAME), turn(...IN_FRAME, 100)]), [])
      assert.equal(await onHost('return scrollY'), 100)
      // The page brings it under the mouse in the middle of a press.
      await onHost(`scrollTo({ top: 0, behavior: 'instant' }); heard.length = 0
        addEventListener('pointerdown', () => { frame.style.left = '0'; frame.style.top = '0' }, { once: true, capture: true })`)
      assert.deepEqual(await said(click(...GO)), [])
      assert.deepEqual(await lines(), [])
      await onHost(`frame.style.left = '400px'; frame.style.top = '20px'; frame.focus(); frame.contentWindow.postMessage('focus', '*')`)
      await becomes(async () => said([insert('no')]), [CLOSED])
      assert.deepEqual(await said([...type('a'), down('😀', 0, { text: '😀' })]), [CLOSED, CLOSED, CLOSED])
      // Or it gives it the keyboard while a key goes down.
      await onHost(`addEventListener('keydown', () => frame.focus(), { once: true, capture: true })`)
      await all(THIRD, [...click(...FIELD), ...type('b')])
      assert.deepEqual(await lines(), ['click field 0/0/1/', 'keydown field b/'])
      await all(THIRD, [...click(...FIELD), ...type('c')])
      assert.equal(await onHost('const { value } = field; field.value = ""; return value'), 'c')
    })
  }
  await detach(THIRD)

  await t.test('afterwards everything is as it was', async () => {
    // The extension has pressed something a moment ago, but it uses no page any more.
    await byPerson(CHOICE)
    await becomes(person, hasList)
    await run(`$('#ContentSelectDropdownPopup').hidePopup(); gBrowser.selectedBrowser.focus()`)
    await becomes(person, UNTOUCHED)
  })

  assert.deepEqual(await complaints(browser), [])
})

test('what an extension copies does not touch the clipboard of the person', { skip, timeout: 60_000 }, async t => {
  // Without any window. That browser has a clipboard of its own, and not that of whoever works on this computer.
  // A press counts for a second in it, so that nobody has to wait for five.
  const settings = { 'dom.user_activation.transient.timeout': 1000 }
  const browser = await driver(t, { pages: { '/': PAGE('one'), '/two': PAGE('two'), '/three': NAMED }, settings, visible: false })
  const { ask, attach, run, tabs } = browser
  const all = async (which, commands) => (await ask('sendAll', { tabId: tabs[which] }, commands)).filter(({ error }) => error)
  const inside = (which, code) => ask('inside', tabs[which], ['/', '/two', '/three'][which], code)
  const OWN = 'what the person has copied'
  const kept = `const transferable = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable)
    transferable.init(null)
    transferable.addDataFlavor('text/plain')
    Services.clipboard.getData(transferable, Ci.nsIClipboard.kGlobalClipboard)
    const data = {}
    transferable.getTransferData('text/plain', data)
    return data.value.QueryInterface(Ci.nsISupportsString).data`
  await run(`Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(args[1])`, OWN)
  await attach(0)
  await attach(1)

  await t.test('a page in front asks the person nothing after a press of the extension, and leaves them the mouse', async () => {
    await run('gBrowser.selectedBrowser.focus()')
    const does = work => inside(0, `heard.length = 0; go.addEventListener('click', () => { ${work} }, { once: true })`)
    const said = () => inside(0, 'return heard.filter(line => /^(read|refused|has|gives)/.test(line))')
    await does(`navigator.clipboard.readText().then(() => note('read'), ({ name }) => note('refused', name))`)
    await all(0, click(...GO))
    await becomes(said, ['refused NotAllowedError'])
    await does(`document.addEventListener('pointerlockchange', () => note(document.pointerLockElement ? 'has it' : 'gives it back')); go.requestPointerLock()`)
    await all(0, click(...GO))
    await becomes(said, ['has it', 'gives it back'])
    // A busy page hears the press late, and there it counts only from then on.
    await inside(0, `heard.length = 0; go.addEventListener('mousedown', () => go.requestPointerLock(), { once: true })
      setTimeout(() => { for (const end = Date.now() + 1500; Date.now() < end; ); })`)
    await all(0, [press(...GO)])
    await becomes(said, ['has it', 'gives it back'])
    await all(0, [release(...GO)])
  })

  await t.test('what the person has copied does not come into the page', async () => {
    await all(0, [...click(...TEXT), ...ctrl('v')])
    assert.equal(await inside(0, 'return text.value'), '')
  })

  await t.test('no field with a name out of the engine changes anything in that', async () => {
    await attach(2)
    assert.deepEqual(await all(2, click(280, 70)), [])
    assert.deepEqual(await inside(2, 'return heard.filter(line => line.startsWith("click"))'), ['click whole 0/0/1/'])
    assert.deepEqual(await all(2, [...click(200, 170), ...ctrl('v'), ...type('!')]), [])
    assert.equal(await inside(2, 'return rich.innerText.trim()'), 'words!')
    // Nothing can be written in this one. It does not go to where somebody has written before.
    await inside(2, 'still.focus()')
    assert.deepEqual(await all(2, [insert('no')]), [])
    assert.deepEqual(await inside(2, 'return [document.activeElement.id, rich.innerText.trim()]'), ['still', 'words!'])
  })

  await t.test('of the editing commands only those of Chrome work, and none of them reaches what the person has copied', async () => {
    // These two are the engine's own.
    await all(0, [...click(...TEXT), insert('one two'), edit('pasteQuote'), edit('selectAll'), edit('copyOrDelete'), edit('moveToEndOfDocument')])
    assert.equal(await run(kept), OWN)
    assert.equal(await inside(0, 'return text.value'), 'one two')
    await all(0, [edit('moveToBeginningOfDocument', 'moveWordForwardAndModifySelection'), edit('Cut'), edit('moveToEndOfDocument', 'insertNewline'), edit('paste')])
    assert.equal(await inside(0, 'const { value } = text; text.value = ""; return value.trimEnd()'), process.platform === 'win32' ? 'two\none' : ' two\none')
    assert.equal(await run(kept), OWN)
  })

  await t.test('from one page to the other', async () => {
    await inside(0, 'field.value = "one two"')
    await all(0, [...click(...FIELD), ...ctrl('a'), ...ctrl('c')])
    await all(1, [...click(...TEXT), ...ctrl('v'), ...ctrl('v')])
    assert.equal(await inside(1, 'return text.value'), 'one twoone two')
    await all(1, [...ctrl('a'), ...ctrl('x'), ...click(...FIELD), ...ctrl('v')])
    assert.deepEqual(await inside(1, 'return [text.value, field.value]'), ['', 'one twoone two'])
  })

  await t.test('with its look, but without its scripts', async () => {
    const bad = '<b>rich</b><img src=x onerror="window.bad = 1">'
    for (const which of [0, 1]) await inside(which, 'box.contentEditable = true; box.innerHTML = ""')
    await inside(0, `box.innerHTML = ${JSON.stringify(bad)}`)
    await all(0, [...click(...BOX), ...ctrl('a'), ...ctrl('c')])
    await all(1, [...click(...BOX), ...ctrl('v')])
    assert.deepEqual(await inside(1, 'return [box.querySelector("b").textContent, box.querySelector("img").hasAttribute("onerror"), window.bad ?? null]'), ['rich', false, null])
  })

  await t.test('a page can take part in it, and nobody copies a password', async () => {
    await inside(0, `addEventListener('copy', event => { event.preventDefault(); event.clipboardData.setData('text/plain', 'by the page') }, { once: true })`)
    await inside(1, `addEventListener('paste', event => { event.preventDefault(); note('pasted', event.clipboardData.getData('text/plain')) }, { once: true })`)
    await all(0, [...click(...FIELD), ...ctrl('c')])
    await all(1, [...click(...GO), ...ctrl('v')])
    assert.deepEqual(await inside(1, 'return heard.filter(line => line.startsWith("pasted"))'), ['pasted by the page'])
    // Whoever puts nothing in changes nothing.
    await inside(0, `addEventListener('copy', event => event.preventDefault(), { once: true })`)
    await all(0, ctrl('c'))
    await inside(0, 'field.type = "password"; field.value = "secret"')
    await all(0, [...click(...FIELD), ...ctrl('a'), ...ctrl('c')])
    await all(1, [...click(...TEXT), ...ctrl('v')])
    assert.equal(await inside(1, 'return text.value'), 'by the page')
  })

  await t.test('when the extension lets go, a page that is busy gets nothing more out of its press', async () => {
    await run('gBrowser.selectedTab = tabs()[0]; gBrowser.selectedBrowser.focus()')
    await inside(0, `window.asks = {
      mouse: () => go.requestPointerLock(),
      list: () => { try { choice.showPicker(); note('asked') } catch ({ name }) { note('asked', name) } },
      clipboard: () => navigator.clipboard.readText().then(() => note('read'), ({ name }) => note('refused', name)),
    }`)
    const isOpen = () => run(`return all('#ContentSelectDropdownPopup, #clipboardReadPasteMenuPopup').filter(({ state }) => ['open', 'showing'].includes(state)).map(({ id }) => id)`)
    const lines = () => inside(0, 'return heard.filter(line => /^(has|gives|asked|read|refused)/.test(line))')
    const ANSWERS = { mouse: ['has it', 'gives it back'], list: ['asked'], clipboard: ['refused NotAllowedError'] }
    for (const comesBack of [false, true]) {
      for (const [what, answer] of Object.entries(ANSWERS)) {
        await all(0, click(...GO))
        // It asks while the end is already on its way to it.
        await inside(0, `heard.length = 0; setTimeout(() => { for (const end = Date.now() + 400; Date.now() < end; ); asks.${what}() })`)
        await browser.detach(0)
        if (comesBack) await attach(0)
        await becomes(lines, answer)
        assert.deepEqual(await isOpen(), [])
        if (!comesBack) await attach(0)
      }
    }
    // A press of the person counts at once.
    await all(0, click(...GO))
    await browser.detach(0)
    await run('const page = box(gBrowser.selectedBrowser); await press([page.left + args[1], page.top + args[2]])', ...CHOICE)
    await becomes(isOpen, ['ContentSelectDropdownPopup'])
    await run(`$('#ContentSelectDropdownPopup').hidePopup()`)
    // In the end nothing of ours stands in the engine any more.
    for (const which of [1, 2]) await browser.detach(which)
    const ours = () => run(`const { PointerLockParent } = ChromeUtils.importESModule('resource:///actors/PointerLockParent.sys.mjs')
      const { ClipboardContextMenu } = ChromeUtils.importESModule('resource://gre/modules/ClipboardContextMenu.sys.mjs')
      const { get } = Object.getOwnPropertyDescriptor(CanonicalBrowsingContext.prototype, 'canOpenModalPicker')
      return [PointerLockParent.prototype.receiveMessage, ClipboardContextMenu.confirmUserPaste, get].filter(one => String(one).includes('isMade')).length`)
    await becomes(ours, 0)
  })

  assert.equal(await run(kept), OWN)
  assert.deepEqual(await complaints(browser), [])
})
