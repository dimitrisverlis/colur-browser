/* Telling the maker of the browser that something went wrong, or could be better. What is sent stands in the window
 * before it is sent, and nothing about pages goes along unless the person adds it. */

import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { about, choiceRow, switchRow } from './setting-rows.mjs'
import { language, text, version } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CrashSubmit: 'resource://gre/modules/CrashSubmit.sys.mjs',
  SessionStartup: 'resource:///modules/sessionstore/SessionStartup.sys.mjs',
})

const { report: words } = text
const { prefs, appinfo, sysinfo } = Services

const ADDRESS = 'custom.report.address'
const TOLD = 'custom.report.crash'
const HOUR = 60 * 60 * 1000

/** Until there is somebody who reads it, nobody is asked to write (brand.json). */
export const canReport = () => !prefs.getStringPref(ADDRESS, '.invalid').includes('.invalid')

const KINDS = ['page', 'browser', 'lost', 'idea']
const COLOURS = { page: 'globe', browser: 'app-window', lost: 'circle-help', idea: 'wand-sparkles' }

/** What was written and not sent yet is still there when the window opens again. */
let draft = { kind: 'page', words: '', email: '' }

/** What the program and the computer are. It stands in the window word for word. */
const facts = () => ({
  [words.version]: `${version} (Firefox ${appinfo.version}, ${appinfo.appBuildID})`,
  [words.system]: ['name', 'version', 'build'].map(name => sysinfo.getProperty(name, '')).join(' ').trim(),
  [words.graphics]: Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).adapterDescription,
  [words.language]: language,
})

/** The browser window as it looks behind this one. */
async function takePicture(frame) {
  frame.style.visibility = 'hidden'
  try {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const scale = Math.min(1, 1600 / innerWidth) * devicePixelRatio
    const image = await browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0, 0, innerWidth, innerHeight), scale, 'white')
    const canvas = make('canvas', { width: image.width, height: image.height })
    canvas.getContext('2d').drawImage(image, 0, 0)
    image.close()
    return canvas
  } finally {
    frame.style.visibility = ''
  }
}

/** Drags a black box over what nobody else should see. It is painted into the picture itself. */
function cover(canvas) {
  const paint = canvas.getContext('2d')
  let before = null
  let from = null
  const at = ({ offsetX, offsetY }) => [(offsetX * canvas.width) / canvas.clientWidth, (offsetY * canvas.height) / canvas.clientHeight]
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId)
    before = paint.getImageData(0, 0, canvas.width, canvas.height)
    from = at(event)
  })
  canvas.addEventListener('pointermove', event => {
    if (!from) return
    const to = at(event)
    paint.putImageData(before, 0, 0)
    paint.fillRect(from[0], from[1], to[0] - from[0], to[1] - from[1])
  })
  canvas.addEventListener('lostpointercapture', () => (from = null))
}

async function send(report, canvas) {
  const parcel = new FormData()
  parcel.append('report', JSON.stringify(report))
  if (canvas) parcel.append('picture', await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85)), 'picture.webp')
  const answer = await fetch(prefs.getStringPref(ADDRESS), { method: 'POST', body: parcel, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (!answer.ok) throw new Error(`The report was not accepted: ${answer.status}`)
}

function fillReport(win) {
  const page = gBrowser.currentURI
  const isSite = /^https?$/.test(page.scheme)
  // All of it, as it goes out, but never with a name and a password in it.
  const whole = Services.io.createExposableURI(page).displaySpec
  let canvas = null
  let withAddress = false

  const kinds = choiceRow(
    null,
    KINDS.map(value => ({ value, title: words.kinds[value], image: import.meta.resolve(`./icons/${COLOURS[value]}.svg`) })),
    value => {
      draft.kind = value
      kinds.show(value)
    },
    { look: 'cards', label: words.title },
  )
  kinds.show(draft.kind)

  const story = make('textarea', { rows: 4, maxlength: 5000, placeholder: words.whatHint, 'aria-label': words.what, autofocus: true })
  story.value = draft.words
  const email = make('input', { type: 'email', maxlength: 200, 'aria-label': words.email, placeholder: words.emailHint })
  email.value = draft.email
  const problem = make('p', { className: 'report-problem', role: 'alert', hidden: true })
  const go = wordButton(words.send, submit, { className: 'glass-button primary' })

  const picture = make('div', { className: 'report-picture' })
  const add = wordButton(words.addPicture, async () => {
    canvas = await takePicture(win.frame)
    cover(canvas)
    picture.replaceChildren(
      make('div', { className: 'report-canvas' }, canvas, pictureButton('trash-2', words.noPicture, () => showPicture())),
      make('p', { className: 'set-hint' }, words.cover),
    )
  })
  function showPicture() {
    canvas = null
    picture.replaceChildren(make('div', { className: 'set-row' }, about('camera', words.picture, words.pictureHint), add))
  }
  showPicture()

  const address = switchRow(about('link', words.address, whole), value => (withAddress = value))
  address.show(false)

  const check = () => {
    draft = { ...draft, words: story.value, email: email.value }
    go.disabled = !story.value.trim() || !email.checkValidity()
  }
  story.addEventListener('input', check)
  email.addEventListener('input', check)
  check()

  async function submit() {
    go.disabled = true
    go.textContent = words.sending
    problem.hidden = true
    try {
      await send({ ...draft, address: withAddress ? whole : null, facts: facts() }, canvas)
      draft = { kind: 'page', words: '', email: '' }
      win.close()
      say(words.sent, { picture: 'send' })
    } catch (error) {
      console.error(error)
      problem.textContent = words.failed
      problem.hidden = false
      go.textContent = words.send
      go.disabled = false
    }
  }

  win.body.classList.add('report-body')
  win.body.append(
    make(
      'div',
      { className: 'report-parts' },
      kinds.element,
      make('label', { className: 'report-field' }, make('span', {}, words.what), story),
      make('div', { className: 'set-panel' }, picture, isSite ? address.element : null),
      make('label', { className: 'report-field' }, make('span', {}, words.email), email),
      make(
        'details',
        {},
        make('summary', {}, words.also, icon('chevron-down')),
        make('dl', {}, ...Object.entries(facts()).flatMap(([name, value]) => [make('dt', {}, name), make('dd', {}, value)])),
        make('p', { className: 'set-hint' }, words.never),
      ),
    ),
    make('footer', { className: 'guide-foot' }, problem, go),
  )
}

const report = { id: 'report', title: words.title, icon: 'message-square-warning', size: { width: 560, height: 700 }, fill: fillReport }

export function openReport(kind) {
  if (kind) draft.kind = kind
  openWindow(report, { anew: Boolean(kind) })
}

/** The browser fell over and came back by itself. It says so, because nobody should wonder where their window went. Only
 * the person knows what they were doing then, so they can tell us once there is somebody who reads it. */
export async function askAfterCrash() {
  await delayedStartupPromise
  await lazy.SessionStartup.onceInitialized
  // The same is true when the power went out. Only a crash of our own leaves something behind.
  const [id] = lazy.SessionStartup.previousSessionCrashed ? await lazy.CrashSubmit.pendingIDs(new Date(Date.now() - HOUR)) : []
  if (!id || prefs.getStringPref(TOLD, '') === id) return
  prefs.setStringPref(TOLD, id)
  say(words.afterCrash, { picture: 'circle-alert', button: canReport() ? [words.tell, () => openReport('browser')] : null })
}
