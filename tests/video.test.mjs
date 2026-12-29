// Videos and sounds: our controls on them, what they say when one does not play, the small window of a video, and the
// notice on the whole screen.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { engine } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

/** A video of eight seconds without sound, from the tests of the engine. With a slower clock it lasts a minute and a half. */
function film() {
  const data = readFileSync(path.join(engine, 'toolkit/components/pictureinpicture/tests/test-video-long.mp4'))
  for (const box of ['mvhd', 'mdhd']) {
    const at = data.indexOf(box) + 16
    data.writeUInt32BE(data.readUInt32BE(at) / 12, at)
  }
  return data
}

/** A minute of silence. */
function silence() {
  const rate = 8000
  const data = Buffer.alloc(44 + 60 * rate, 128)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate, 28)
  data.writeUInt16LE(1, 32)
  data.writeUInt16LE(8, 34)
  data.write('data', 36)
  data.writeUInt32LE(60 * rate, 40)
  return data
}

const VIDEO = { type: 'video/mp4', body: film() }
/** This one is only there after somebody has brought it. */
const late = { type: 'video/mp4', isThere: false, get body() { return this.isThere ? VIDEO.body : 'no video at all' } }
/** The same video in two pieces. When the second one is there, the engine nearly always corrects the length that it has
 * told before. */
async function inPieces(t) {
  const { body, type } = VIDEO
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': type })
    response.write(body.subarray(0, body.length / 2))
    setTimeout(() => response.end(body.subarray(body.length / 2)), 150)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  return `http://127.0.0.1:${server.address().port}/video.mp4`
}
const words = lines => ({ type: 'text/vtt', body: `WEBVTT\n\n00:00.000 --> 01:30.000\n${lines}\n` })
const HEARS = `<script>window.heard = 0; for (const name of ['mousedown', 'mouseup', 'click', 'pointerdown', 'keydown']) addEventListener(name, () => heard++, true)</script>`

const PAGES = {
  '/video.mp4': VIDEO,
  '/late.mp4': late,
  '/silence.wav': { type: 'audio/wav', body: silence() },
  '/en.vtt': words('Good morning'),
  '/el.vtt': words('Καλημέρα'),
  '/film': `<!doctype html><title>A morning at the sea</title><body style="margin:20px"><video controls width="700" src="/video.mp4"><track kind="subtitles" srclang="en" src="/en.vtt"><track kind="subtitles" srclang="el" src="/el.vtt"></video>`,
  '/heard': `<!doctype html><title>Page heard</title><body style="margin:20px">${HEARS}<video controls width="700" src="/video.mp4"></video>`,
  '/sound': `<!doctype html><title>Page sound</title><body style="margin:20px"><audio controls style="width:600px" src="/silence.wav"></audio>`,
  '/late': `<!doctype html><title>Page late</title><body style="margin:20px"><video controls width="700" src="/late.mp4"></video>`,
  '/live': `<!doctype html><title>Page live</title><body style="margin:20px"><video controls autoplay width="700"></video><script>
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d'); setInterval(() => pen.fillRect(0, 0, 300, 150), 50); document.querySelector('video').srcObject = canvas.captureStream(20)</script>`,
  // This page has controls of its own.
  '/own': `<!doctype html><title>Page own</title><body style="margin:20px">${HEARS}<video width="700" src="/video.mp4"></video>`,
}

const HELP = `
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const inPage = ([x, y]) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const small = () => Services.wm.getMostRecentWindow('Toolkit:PictureInPicture')
  const inSmall = id => small().document.getElementById(id)
  /** The small window is there when its controls are. They come with it for a moment. */
  const opened = () => until(() => small()?.document.getElementById('controls')?.hasAttribute('showing') && inSmall('position').textContent)
  const closed = () => until(() => !small())
  const pressSmall = async id => {
    const at = middle(inSmall(id))
    for (const type of ['mousemove', 'mousedown', 'mouseup']) { hands.synthesizeMouseAtPoint(...at, { type }, small()); await wait(60) }
    await wait(250)
  }
`

test('videos and sounds', { timeout: 170_000 }, async t => {
  const pieces = `<!doctype html><title>Page pieces</title><body style="margin:20px"><video controls width="700" src="${await inPieces(t)}"></video>`
  const browser = await trial(t, {
    pages: { ...PAGES, '/pieces': pieces },
    settings: { 'media.autoplay.default': 0, 'dom.w3c_touch_events.enabled': 1, 'network.dns.localDomains': 'example.test', 'full-screen-api.transition-duration.enter': '0 0', 'full-screen-api.transition-duration.leave': '0 0' },
  })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

  /** Code in the page with all rights, because our controls are in a closed tree. */
  const inside = async (code, ...args) => {
    await browser.send('Marionette:SetContext', { value: 'content' })
    const { value } = await browser.send('WebDriver:ExecuteAsyncScript', {
      script: `const done = arguments[arguments.length - 1], args = [...arguments].slice(0, -1)
        const film = document.querySelector('video, audio'), part = id => film.openOrClosedShadowRoot.getElementById(id)
        const seen = id => { const one = part(id); return Boolean(one?.getClientRects().length) && getComputedStyle(one).opacity !== '0' }
        const words = id => part(id).ariaLabel ?? part(id).textContent
        ;(async () => { ${code} })().then(value => done({ value }), error => done({ error: String(error) }))`,
      args,
      newSandbox: true,
      sandbox: 'system',
    })
    if (value.error) throw new Error(value.error)
    return value.value
  }
  /** What a person sees after a moment: a press arrives in the page a little later than it was made. */
  const soon = async (look, wanted, isRight = isDeepStrictEqual) => {
    const end = Date.now() + 10_000
    for (;;) {
      const found = await look()
      if (isRight(found, wanted) || Date.now() > end) return found
      await wait(80)
    }
  }
  const sees = async (code, wanted) => assert.deepEqual(await soon(() => inside(code), wanted), wanted)
  const at = async (wanted, off = 5) => {
    const isNear = found => Math.abs(found - wanted) <= off
    const found = await soon(() => inside('return film.seeking ? NaN : film.currentTime'), wanted, isNear)
    assert.ok(isNear(found), `${found} instead of about ${wanted}`)
  }

  const open = async where => {
    await browser.goto(browser.web.url + where)
    await sees('return film.readyState === 4 || Boolean(film.error)', true)
  }
  const placeOf = (id, x = 0.5) => inside('const r = part(args[0]).getBoundingClientRect(); return [r.left + r.width * args[1], r.top + r.height / 2]', id, x)
  /** The mouse comes first, and with it the controls. */
  const press = async (id, x) => run(`mouse('mousemove', inPage(args[0])); await wait(150); await press(inPage(args[0]))`, await placeOf(id, x))
  /** Many people press everything twice, and that has to do the same as once. Some are slower than others. */
  const pressTwice = async (id, between = 150) =>
    run(
      `const at = inPage(args[0])
       mouse('mousemove', at); await wait(150)
       for (const clickCount of [1, 2]) { mouse('mousedown', at, { clickCount }); mouse('mouseup', at, { clickCount }); await wait(args[1]) }`,
      await placeOf(id),
      between,
    )
  /** Here the mouse lies when it has nothing to do. */
  const REST = [900, 600]
  const touch = async id => {
    await inside(
      `const [offsetX, offsetY] = args
       const finger = { identifier: 1, offsetX, offsetY, radiiX: 1, radiiY: 1, rotationAngle: 0, pressure: 1, tiltX: 0, tiltY: 0, twist: 0 }
       for (const type of ['touchstart', 'touchend']) { window.synthesizeTouchEvent(type, [finger], 0, {}); await new Promise(resolve => setTimeout(resolve, 60)) }`,
      ...(await placeOf(id)),
    )
    // Afterwards the engine puts the mouse back to where it lies. That does not mean that it left.
    await run("mouse('mousemove', inPage(args[0])); await wait(250)", REST)
  }
  const key = name => run('await key(args[0]); await wait(120)', name)
  /** Slowly onto something, as a hand does it. */
  const over = place => run(`for (const more of [-60, -30, -4, 0]) { mouse('mousemove', inPage([args[0][0] + more, args[0][1]])); await wait(100) }`, place)

  await t.test('a video: one large button, and every button says what it does', async () => {
    await open('film')
    // Many pages ask for controls only later, and all that the video has is there by then.
    await inside('film.controls = false; film.controls = true')
    await sees(
      `return ['clickToPlay', 'back', 'forward', 'mute', 'subtitles', 'pictureInPictureToggle', 'whole'].map(id => seen(id) && words(id))`,
      ['Play', '10 seconds back', '10 seconds forward', 'This video has no sound', 'Subtitles', 'In a small window', 'Whole screen'],
    )
    await pressTwice('clickToPlay')
    const PLAYS = [`return [film.paused, seen('clickToPlay'), words('play'), Boolean(document.fullscreenElement)]`, [false, false, 'Pause', false]]
    await sees(...PLAYS)
    // The large button goes soon after the video plays. In a system with a slow double click the second press lands on the video itself, where two of them mean the whole screen.
    await open('film')
    await pressTwice('clickToPlay', 700)
    await wait(300)
    await sees(...PLAYS)
    // The keys belong to the video now.
    await key(' ')
    await sees('return film.paused', true)
    await key(' ')
    await sees('return film.paused', false)
  })

  await t.test('the controls leave when nobody moves, and come with the mouse', async () => {
    await over([260, 100])
    await sees(`return seen('controlBar')`, true)
    await sees(`return seen('controlBar')`, false)
    await over([300, 120])
    await sees(`return seen('controlBar')`, true)
  })

  await t.test('a press on the line goes there, the keys go ten seconds, and space stops it', async () => {
    await press('line', 0.5)
    await at(49)
    await key('KEY_ArrowRight')
    await at(60)
    await key('KEY_ArrowLeft')
    await key('KEY_ArrowLeft')
    await at(41)
    await key(' ')
    await sees(`return [film.paused, words('position') === '0:' + Math.floor(film.currentTime), words('length') === '1:' + Math.floor(film.duration - 60)]`, [true, true, true])
  })

  await t.test('subtitles, with the keyboard alone', async () => {
    await over(REST)
    // A key arrives in the page a little later than it was pressed.
    const reached = () => inside(`return [...film.openOrClosedShadowRoot.querySelectorAll('button, input')].find(one => one.matches(':focus'))?.id ?? ''`)
    const way = [await reached()]
    while (way.length < 13 && way.at(-1) !== 'subtitles') {
      await key('KEY_Tab')
      way.push(await soon(reached, way.at(-1), (found, before) => found !== before))
      // Nothing moves any more.
      if (way.at(-1) === way.at(-2)) break
    }
    const around = way.at(-1) === 'subtitles' ? '' : await run(`const one = document.activeElement; return [one?.id || one?.localName, Services.prefs.getIntPref('accessibility.tabfocus', -1), Boolean(Services.focus.activeWindow)].join()`)
    assert.equal(way.at(-1), 'subtitles', `${way.join(' > ')}, in the window: ${around}, in the page: ${await inside('return document.activeElement?.localName')}`)
    await key(' ')
    await sees(`return [...part('list').children].map(one => one.textContent)`, ['No subtitles', 'English', 'Greek'])
    // Everything else leaves the picture by now. The list waits for whoever reads slowly.
    await wait(3000)
    await key('KEY_ArrowDown')
    await key('KEY_ArrowDown')
    await key('KEY_Enter')
    await sees(`return [part('list').hidden, [...film.textTracks].map(one => one.mode)]`, [true, ['disabled', 'showing']])
  })

  await t.test('a finger first brings the controls, and only then stops the video', async () => {
    await inside('film.play()')
    // The controls wait longer for the keyboard, which was here just now. They leave with the mouse.
    await over([260, 100])
    await over(REST)
    await sees(`return seen('controlBar')`, false)
    const after = async () => {
      await touch('stage')
      return inside(`return [film.paused, seen('controlBar')]`)
    }
    assert.deepEqual([await after(), await after(), await after()], [[false, true], [true, true], [false, true]])
    await sees(`return seen('controlBar')`, false)
  })

  await t.test('the page hears nothing of what is pressed on the controls', async () => {
    await open('heard')
    await press('clickToPlay')
    await sees('return film.paused', false)
    await press('forward')
    await at(11)
    await press('stage')
    await sees('return [film.paused, window.wrappedJSObject.heard]', [true, 0])
  })

  await t.test('a video that arrives in pieces has its length, and one without an end is live', async () => {
    await open('pieces')
    await sees('return film.buffered.length && film.buffered.end(0) > 95', true)
    await wait(600)
    await press('clickToPlay')
    await press('line', 0.5)
    await at(48)
    await sees(`return [words('length') === '1:' + Math.floor(film.duration - 60), seen('live')]`, [true, false])
    await open('live')
    await sees(`return [words('length'), seen('way'), words('live')]`, ['', false, 'Live'])
  })

  await t.test('a sound is a card with a line, its length and its volume', async () => {
    await open('sound')
    await sees(`return [words('play'), words('length'), seen('whole'), seen('clickToPlay')]`, ['Play', '1:00', false, false])
    await press('play')
    await press('mute')
    await sees(`return [film.paused, film.muted, words('mute')]`, [false, true, 'With sound'])
    await press('volume', 0.5)
    await sees('return [film.muted, film.volume > 0.4 && film.volume < 0.6]', [false, true])
  })

  await t.test('a video that does not play says so, and one press tries it again', async () => {
    await open('late')
    await sees(`return [part('note').querySelector('strong').textContent, words('answer'), seen('controlBar')]`, ['This video does not play here', 'Try again', false])
    late.isThere = true
    await press('answer')
    await sees(`return [film.paused, film.currentTime > 0, seen('note')]`, [false, true, false])
  })

  await t.test('the small window: called like its page, and the page says where the video is', async () => {
    await over(REST)
    await open('film')
    // The first thing that a finger does here. The engine itself only knows a mouse that has pointed at the video before.
    await touch('pictureInPictureToggle')
    await inside('film.play()')
    assert.deepEqual(await run(`await opened(); await until(() => small().document.title && inSmall('playpause').title === 'Pause'); return [small().document.title, inSmall('unpip').title, inSmall('playpause').title]`), ['A morning at the sea', 'Back to the page', 'Pause'])
    await sees(`return [part('note').querySelector('strong').textContent, words('bringBack')]`, ['The video is in the small window', 'Bring it back here'])
  })

  await t.test('its buttons work, and back on the page the video goes on', async () => {
    const before = await inside('return film.currentTime')
    await run(`await pressSmall('seekForward')`)
    await at(before + 12, 4)
    await run(`await pressSmall('playpause')`)
    await sees('return film.paused', true)
    assert.equal(await run(`await until(() => inSmall('playpause').title === 'Play'); return inSmall('playpause').title`), 'Play')
    await run(`await pressSmall('playpause')`)
    await sees('return film.paused', false)
    assert.equal(await run(`await pressSmall('unpip'); return Boolean(await closed())`), true)
    await sees(`return [film.paused, seen('note')]`, [false, false])
  })

  await t.test('closing it stops the video', async () => {
    await press('pictureInPictureToggle')
    assert.equal(await run(`await opened(); await pressSmall('close'); return Boolean(await closed())`), true)
    await sees('return film.paused', true)
  })

  await t.test('a video with controls of the page has one small button, and the page does not hear it', async () => {
    await open('own')
    await inside('film.play()')
    await sees(`return seen('pictureInPictureToggle')`, false)
    const button = await placeOf('pictureInPictureToggle')
    await over(button)
    await sees(`return [seen('pictureInPictureToggle'), part('pictureInPictureToggle').textContent]`, [true, 'In a small window'])
    await pressTwice('pictureInPictureToggle')
    assert.equal(await run('await opened(); return until(() => small().document.title)'), 'Page own')
    // The button that brings it back stands in the page.
    await sees(`return [part('pictureInPictureToggle').textContent, film.paused]`, ['Bring it back here', false])
    await wait(700)
    await pressTwice('pictureInPictureToggle')
    assert.equal(await run('return Boolean(await closed())'), true)
    await sees('return [film.paused, window.wrappedJSObject.heard]', [false, 0])
  })

  await t.test('whoever does not want that button hides it with the right button of the mouse, and can take that back', async () => {
    const button = await placeOf('pictureInPictureToggle')
    await over(button)
    await sees(`return part('pictureInPictureToggle').classList.contains('hovering')`, true)
    const lines = await run(
      `await press(inPage(args[0]), { button: 2 }); await until(list)
       const [move, hide] = list().querySelectorAll('menuitem')
       list().activateItem(hide)
       return [move.label, hide.label]`,
      button,
    )
    assert.deepEqual(lines, ['To the other side of the video', 'Do not show this button'])
    await sees(`return part('pictureInPictureToggle').hidden`, true)
    await run(`await until(() => $('#toast .glass-button')); $('#toast .glass-button').click()`)
    await sees(`return part('pictureInPictureToggle').hidden`, false)
  })

  await t.test('the whole screen: who fills it and how one gets out, and the notice leaves by itself', async () => {
    await open('film')
    // A real press would bring this window to the front again, after the small one was there.
    await run(`window.focus(); await until(() => Services.focus.activeWindow === window); window.told_ = []; const begun = performance.now()
      for (const name of ['activate', 'deactivate', 'fullscreen', 'MozDOMFullscreen:Entered', 'MozDOMFullscreen:Exited']) window.addEventListener(name, () => told_?.push([Math.round(performance.now() - begun), name]), true)`)
    await press('whole')
    // On a Mac the whole window goes to another place first. Then the notice can begin anew. It waits until the window is in use, and on a Mac of GitHub nobody is there
    // to press in it.
    const { said, told } = await run(`const notice = $('#fullscreen-warning'), begun = performance.now(), told = []; let since = 0, said = ''
      while (performance.now() - begun < 12000 && !(said && performance.now() - since > 1400)) {
        const isThere = notice.hasAttribute('onscreen')
        if (!isThere && performance.now() - begun > 3000 && Services.focus.activeWindow !== window) window.focus()
        if (isThere !== Boolean(said)) { since = performance.now(); told.push([Math.round(since - begun), isThere]); said = isThere ? notice.innerText.replace(/\\s+/g, ' ').trim() || 'nothing' : '' }
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      const events = window.told_; window.told_ = null
      return { said, told: [told, events, { whole: window.fullScreen, page: document.documentElement.hasAttribute('inDOMFullscreen'), front: Services.focus.activeWindow === window }] }`)
    assert.match(said, /^The page 127\.0\.0\.1:\d+ fills the whole screen To leave, press [Ee]sc Leave$/, JSON.stringify(told))
    assert.equal(await run(`return Boolean(await until(() => !$('#fullscreen-warning').hasAttribute('onscreen')))`), true)
    await key('KEY_Escape')
    await sees('return Boolean(document.fullscreenElement)', false)
    // Where the connection is not safe, the name has the same sign as in our bar.
    assert.equal(await run(`return Boolean($('.notice-unsafe'))`), false)
    await browser.goto(`${browser.web.url.replace('127.0.0.1', 'example.test')}film`)
    await sees('return film.readyState', 4)
    await press('whole')
    assert.match(await run(`await until(() => $('#fullscreen-warning').hasAttribute('onscreen')); return $('.notice-unsafe')?.nextSibling.textContent`), /^example\.test:\d+$/)
    await key('KEY_Escape')
    await sees('return Boolean(document.fullscreenElement)', false)
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
