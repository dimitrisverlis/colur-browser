/* A new version of this browser. It is looked for and fetched by itself (update-watch.sys.mjs), and one card at the bottom of the page says so from the
 * first moment on, as in Workflow Repair: how much of it is here, and then the question. It comes whatever somebody is doing, so it takes the keyboard from
 * nobody, and nothing closes before somebody presses. Whoever says «later» has it at the next start. */

import { iconTile, make, pictureButton, stay, wordButton } from './make.mjs'
import { brand, text, version } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AppMenuNotifications: 'resource://gre/modules/AppMenuNotifications.sys.mjs',
  AppUpdater: 'resource://gre/modules/AppUpdater.sys.mjs',
  BrowserWindowTracker: 'resource:///modules/BrowserWindowTracker.sys.mjs',
  closeOthers: 'resource://custom/people.sys.mjs',
  comeBack: 'resource://custom/people.sys.mjs',
  othersOpen: 'resource://custom/people.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  UpdateListener: 'resource://gre/modules/UpdateListener.sys.mjs',
})
ChromeUtils.defineLazyGetter(lazy, 'watcher', () => ChromeUtils.importESModule('resource://custom/update-watch.sys.mjs'))

const { updates: words } = text
const { obs, prefs, wm } = Services
const { STATUS } = lazy.AppUpdater

/* ---- Changing over */

/** What the card says while this window closes the browser and opens it again. */
let changing = null

function setChanging(sentence) {
  changing = sentence
  lazy.watcher.tell()
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
/** A browser that has closed its windows still has some work of its own. */
const LAST_WORK = 20_000

async function isAloneSoon(lock) {
  for (const end = Date.now() + LAST_WORK; lock.isOtherInstanceRunning(); await wait(250)) if (Date.now() > end) return false
  return true
}

/** The new version comes in at a start, and only when the browser is open nowhere else (nsAppRunner.cpp). The others who have theirs open
 * here close it for a moment, and whenever nothing comes of it they open again. Nobody can ask whoever else is signed in to this computer. */
async function changeOver() {
  if (changing) return
  setChanging(words.changingHint)
  try {
    const lock = Cc['@mozilla.org/updates/update-sync-manager;1'].getService(Ci.nsIUpdateSyncManager)
    if (lock.isOtherInstanceRunning()) {
      const others = await lazy.othersOpen()
      if (others.length) setChanging(words.closing(others.map(({ name }) => name)))
      if (!(await lazy.closeOthers()) || !(await isAloneSoon(lock))) {
        await lazy.comeBack()
        say(`${words.elsewhere}. ${words.elsewhereHint}`, { picture: 'app-window' })
        return
      }
    }
    // Closing many pages takes a moment, and the card should say by then why.
    await wait(50)
    lazy.UpdateListener.requestRestart()
    // A page here can want to stay. Then the others are not away for nothing.
    if (!Services.startup.attemptingQuit) await lazy.comeBack()
  } finally {
    if (!Services.startup.attemptingQuit) setChanging(null)
  }
}

/* ---- What there is to say */

const openPage = () => openTrustedLinkIn(prefs.getStringPref('app.update.url.manual'), 'tab')
/** What is new in the version that somebody has. */
const openNews = () => openTrustedLinkIn('{{website}}/releases/tag/v{{version}}', 'tab')

async function take() {
  await lazy.watcher.take()
  if (lazy.watcher.now().status === STATUS.CHECKING_FAILED) say(words.cannotLook, { picture: 'triangle-alert' })
}

/** So many hours after a «later» the card asks again. What takes more than a press waits for the next day. */
const later = id => lazy.watcher.later(id, id === 'update-restart' ? 4 : 24)

/** After this somebody goes on elsewhere, and the card has said what it had to say. */
const leadTo = open => note => {
  open(note)
  later(note.id)
}

/** Most of it by the names that the engine has for it: [picture, title, hint, button, what that does]. */
const KINDS = {
  coming: ['download', words.coming, words.comingHint],
  preparing: ['download', words.preparing, words.comingHint],
  changing: ['refresh-cw', words.changing],
  'update-restart': ['refresh-cw', words.ready, words.readyHint, words.now, changeOver],
  'update-available': ['download', words.ready, words.availableHint, words.download, take],
  'update-manual': ['triangle-alert', words.failed, words.failedHint, words.openPage, leadTo(openPage)],
  'by-hand': ['download', words.ready, words.notHere, words.openPage, leadTo(openPage)],
  'update-unsupported': ['triangle-alert', words.tooOld, words.tooOldHint, words.more, leadTo(note => lazy.AppMenuNotifications.callMainAction(window, note, true))],
}

/** What the engine is doing comes first. What went wrong it leaves behind as a note. */
const BY_STATUS = {
  [STATUS.DOWNLOADING]: 'coming',
  [STATUS.STAGING]: 'preparing',
  [STATUS.READY_FOR_RESTART]: 'update-restart',
  [STATUS.DOWNLOAD_AND_INSTALL]: 'update-available',
  [STATUS.MANUAL_UPDATE]: 'by-hand',
}

function noteNow() {
  if (changing) return { id: 'changing' }
  const id = BY_STATUS[lazy.watcher.now().known]
  return id ? { id } : lazy.AppMenuNotifications.notifications.find(one => Object.hasOwn(KINDS, one.id))
}

const act = note => KINDS[note.id][4](note)

const isPrivateOpen = () => [...wm.getEnumerator('navigator:browser')].some(one => lazy.PrivateBrowsingUtils.isWindowPrivate(one))
/** Whoever has private pages open has to know that these do not come back. */
const readyHint = () => (isPrivateOpen() ? `${words.readyHint} ${words.privateGo}` : words.readyHint)

/** The line in our menu, for as long as there is something to decide. It has no room for what would be lost, so then the card asks. */
export function updateLine() {
  const note = noteNow()
  const [picture, , , label] = KINDS[note?.id] ?? []
  return label ? { picture, label, press: () => (note.id === 'update-restart' && isPrivateOpen() ? lazy.watcher.askNow() : act(note)) } : null
}

/* ---- The card */

/** What else in this window shows something of it, as long as it is there. */
const others = new Set()

/** Of several windows only the one in front has it. */
const isInFront = () => lazy.BrowserWindowTracker.getTopWindow({ allowFromInactiveWorkspace: true }) === window

/** How much of it is here. As long as nobody knows, something moves. */
function meter() {
  const bar = make('progress', { className: 'update-bar', max: 100 })
  const number = make('span', { 'aria-hidden': 'true' })
  const set = share => {
    number.textContent = share === null ? '' : `${share}%`
    if (share === null) bar.removeAttribute('value')
    else bar.value = share
  }
  return { bar, number, set }
}

export function buildUpdates() {
  const place = document.getElementById('tabbrowser-tabbox')
  const card = make('section', { id: 'update', className: 'own', role: 'status', hidden: true, on: stay })
  const { bar, number, set } = meter()
  const sentence = make('p')
  let drawn
  let buttons
  let waiting
  let wasSeen = false

  /** Nobody may press a button that has just appeared under their mouse. The card is there already, so nothing reaches the page behind it. */
  function pause() {
    clearTimeout(waiting)
    if (!buttons) return
    buttons.inert = true
    waiting = setTimeout(() => (buttons.inert = false), prefs.getIntPref('security.dialog_enable_delay'))
  }

  /** Whoever has used the keyboard here goes on in the page. */
  function giveBack() {
    if (card.contains(document.activeElement)) gBrowser.selectedBrowser.focus()
  }

  const putAway = () => (KINDS[drawn][3] ? later(drawn) : lazy.watcher.putAside())

  function draw(note) {
    const [picture, title, , label] = KINDS[note.id]
    giveBack()
    drawn = note.id
    bar.ariaLabel = title
    buttons = label ? make('div', { className: 'note-buttons' }, wordButton(label, () => act(note), { className: 'glass-button primary' }), wordButton(words.later, putAway)) : null
    card.replaceChildren(
      iconTile(picture),
      make('div', {}, make('strong', {}, title), sentence, buttons ?? make('div', { className: 'update-share' }, bar, number)),
      ...(buttons || drawn === 'changing' ? [] : [pictureButton('x', words.hide, putAway)]),
    )
    pause()
  }

  function show() {
    const note = noteNow()
    const [, , hint, label] = KINDS[note?.id] ?? []
    document.documentElement.toggleAttribute('update', Boolean(label))
    const { known, share, isAside, isQuiet } = lazy.watcher.now()
    const isWanted = label ? !isQuiet(note.id) : note?.id === 'changing' || !isAside
    if (!note || !isWanted || !isInFront()) {
      giveBack()
      card.hidden = true
      return
    }
    if (card.hidden || drawn !== note.id) draw(note)
    sentence.textContent = changing ?? (note.id === 'update-restart' ? readyHint() : hint)
    set(known === STATUS.DOWNLOADING ? share : null)
    card.hidden = false
  }

  card.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || drawn === 'changing') return
    event.stopPropagation()
    putAway()
  })
  place.append(card)

  // What else stands at the bottom of the page goes above it (windows.css). After a film that filled the screen the card is there all at once.
  new ResizeObserver(() => {
    const isSeen = card.checkVisibility()
    place.style.setProperty('--update-room', isSeen ? `${card.offsetHeight + 10}px` : '0px')
    if (isSeen && !wasSeen) pause()
    wasSeen = isSeen
  }).observe(card)

  const showAll = () => [show, ...others].forEach(one => one())
  PanelUI.updateNotifications = show
  obs.addObserver(showAll, lazy.watcher.CHANGED)
  window.addEventListener('activate', () => {
    lazy.watcher.tell()
    lazy.watcher.lookAgain().catch(console.error)
  })
  window.addEventListener('unload', () => {
    clearTimeout(waiting)
    obs.removeObserver(showAll, lazy.watcher.CHANGED)
  })

  delayedStartupPromise.then(() => {
    const { appBuildID: now } = Services.appinfo
    const isNew = prefs.getStringPref('custom.build', now) !== now
    prefs.setStringPref('custom.build', now)
    if (isNew) {
      lazy.watcher.cameIn()
      say(words.done, { button: [words.news, openNews] })
    }
    lazy.watcher.watch()
  })
}

/* ---- In the settings: which version this is, and whether there is a newer one. It looks when somebody comes by. */

const actButton = (label, press) => wordButton(label, press, { className: 'glass-button primary' })
const fetchIt = () => lazy.watcher.take().catch(console.error)

const STATES = {
  [STATUS.CHECKING]: [words.checking],
  [STATUS.NO_UPDATES_FOUND]: [words.latest],
  [STATUS.DOWNLOADING]: [words.coming],
  [STATUS.STAGING]: [words.preparing],
  [STATUS.READY_FOR_RESTART]: [() => `${words.ready}. ${readyHint()}`, words.now, changeOver],
  [STATUS.DOWNLOAD_AND_INSTALL]: [words.ready, words.download, fetchIt],
  [STATUS.DOWNLOAD_FAILED]: [words.failed, words.again, fetchIt],
  [STATUS.MANUAL_UPDATE]: [`${words.ready}. ${words.notHere}`, words.openPage, openPage],
  // Whoever looks after the computers of an office can want it so, and so can whoever has packed it for a system with updates of its own.
  [STATUS.UPDATE_DISABLED_BY_POLICY]: [words.byHand, words.openPage, openPage],
  [STATUS.NO_UPDATER]: [words.byHand, words.openPage, openPage],
  [STATUS.INTERNAL_ERROR]: [words.cannotLook, words.again, fetchIt],
  [STATUS.CHECKING_FAILED]: [words.cannotLook, words.again, fetchIt],
  [STATUS.UNSUPPORTED_SYSTEM]: [words.tooOld],
  [STATUS.OTHER_INSTANCE_HANDLING_UPDATES]: [words.checking],
}
const MOVING = [STATUS.DOWNLOADING, STATUS.STAGING]
/** So often another browser of this program can be in the way, because it looks too. After that it has found something, or takes its time. */
const PATIENCE = 3

export function versionHead(signal) {
  const state = make('p', { role: 'status' })
  const { bar, set } = meter()
  bar.ariaLabel = words.coming
  const row = make('div', { className: 'update-state' }, state, bar)
  let tries = 0

  const show = () => {
    const { status, share } = lazy.watcher.now()
    const isTheirs = status === STATUS.OTHER_INSTANCE_HANDLING_UPDATES && tries > PATIENCE
    const [sentence, label, press] = isTheirs ? [words.byOther] : (STATES[status] ?? [''])
    bar.hidden = !MOVING.includes(status)
    set(share)
    state.replaceChildren(typeof sentence === 'function' ? sentence() : sentence, ...(label ? [actButton(label, press)] : []))
  }

  async function look() {
    for (; !signal.aborted; tries++) {
      await lazy.watcher.look()
      if (lazy.watcher.now().status !== STATUS.OTHER_INSTANCE_HANDLING_UPDATES) return
      show()
      await wait(2000)
    }
  }

  others.add(show)
  signal.addEventListener('abort', () => others.delete(show))
  show()
  look().catch(console.error)
  return make(
    'header',
    { className: 'set-headline' },
    make('img', { src: 'chrome://branding/content/icon128.png', alt: '', width: 56, height: 56 }),
    make('div', {}, make('h3', {}, `${brand} ${version}`), make('p', {}, text.builtOn), make('p', {}, `${text.engine} ${Services.appinfo.version}`), row, wordButton(words.news, openNews)),
  )
}
