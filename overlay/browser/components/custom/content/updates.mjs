/* A new version of this browser. It comes by itself. When it is there, one card asks for the moment to change
 * over, as in Workflow Repair, but never while somebody is in the middle of something. Whoever says «later» has
 * it at the next start. The engine finds, fetches and checks it; it only shows nothing of its own any more. */

import { iconTile, make, wordButton } from './make.mjs'
import { brand, text, version } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AppMenuNotifications: 'resource://gre/modules/AppMenuNotifications.sys.mjs',
  AppUpdater: 'resource://gre/modules/AppUpdater.sys.mjs',
  closeOthers: 'resource://custom/people.sys.mjs',
  comeBack: 'resource://custom/people.sys.mjs',
  othersOpen: 'resource://custom/people.sys.mjs',
  UpdateListener: 'resource://gre/modules/UpdateListener.sys.mjs',
})

const { updates: words } = text
const { prefs } = Services

/** What the engine can have to say, by its own names: [picture, title, hint, button]. */
const KINDS = {
  'update-restart': ['refresh-cw', words.ready, words.readyHint, words.now],
  'update-available': ['download', words.available, words.availableHint, words.download],
  'update-manual': ['triangle-alert', words.failed, words.failedHint, words.openPage],
  'update-unsupported': ['triangle-alert', words.tooOld, words.tooOldHint, words.more],
  'update-other-instance': ['app-window', words.elsewhere, words.elsewhereHint, null],
}

/** Whether there is a place from which new versions come by themselves (brand.json). */
const isSetUp = () => !Services.appinfo.updateURL.includes('.invalid')
/** Without such a place the engine looks in vain, and after some days it would say each time that a new version has not arrived. */
const isTrue = id => id !== 'update-manual' || isSetUp()

const waiting = () => lazy.AppMenuNotifications.notifications.find(({ id }) => Object.hasOwn(KINDS, id) && isTrue(id))

/** A browser that has closed its windows still has some work of its own. */
const LAST_WORK = 20_000

async function isAloneSoon(lock) {
  for (const end = Date.now() + LAST_WORK; lock.isOtherInstanceRunning(); await new Promise(resolve => setTimeout(resolve, 250))) if (Date.now() > end) return false
  return true
}

/** The new version comes in at a start, and only when the browser is open nowhere else (nsAppRunner.cpp). The others who have theirs open
 * here close it for a moment, and whenever nothing comes of it they open again. Nobody can ask whoever else is signed in to this computer. */
async function changeOver() {
  const lock = Cc['@mozilla.org/updates/update-sync-manager;1'].getService(Ci.nsIUpdateSyncManager)
  if (lock.isOtherInstanceRunning()) {
    const others = await lazy.othersOpen()
    if (others.length) say(words.closing(others.map(({ name }) => name)), { picture: 'hourglass', stays: true })
    if (!(await lazy.closeOthers()) || !(await isAloneSoon(lock))) {
      await lazy.comeBack()
      say(`${words.elsewhere}. ${words.elsewhereHint}`, { picture: 'app-window' })
      return
    }
  }
  lazy.UpdateListener.requestRestart()
  // A page here can want to stay. Then the others are not away for nothing.
  if (!Services.startup.attemptingQuit) await lazy.comeBack()
}

const press = (note, isFromCard) => (note.id === 'update-restart' ? changeOver() : lazy.AppMenuNotifications.callMainAction(window, note, isFromCard))

/** The line in our menu, for as long as a new version waits. */
export function updateLine() {
  const note = waiting()
  const [picture, , , label] = KINDS[note?.id] ?? []
  return label ? { picture, label, press: () => press(note, false) } : null
}

/* ---- The card */

const TYPING = 20_000
const AGAIN = 30_000

let typed = 0

const isBusy = () =>
  window.fullScreen ||
  Date.now() - typed < TYPING ||
  // A film or a song plays, or somebody is in a call.
  gBrowser.tabs.some(tab => tab.soundPlaying || tab._sharingState?.webRTC?.sharing)

export function buildUpdates() {
  const card = make('section', { id: 'update', className: 'own', role: 'status', hidden: true })
  // It lies half over our own bar. A page can draw a card like this one, but not there.
  document.body.append(card)
  let later

  function show() {
    clearTimeout(later)
    const note = waiting()
    document.documentElement.toggleAttribute('update', Boolean(note))
    const asks = note && !note.dismissed && !note.options.badgeOnly && Services.focus.activeWindow === window
    if (asks && isBusy()) later = setTimeout(show, AGAIN)
    card.hidden = !asks || isBusy()
    if (card.hidden) return
    const [picture, title, hint, label] = KINDS[note.id]
    card.replaceChildren(
      iconTile(picture),
      make(
        'div',
        {},
        make('strong', {}, title),
        make('p', {}, hint),
        make(
          'div',
          { className: 'note-buttons' },
          label ? wordButton(label, () => press(note, true), { className: 'glass-button primary' }) : null,
          wordButton(words.later, () => lazy.AppMenuNotifications.callSecondaryAction(window, note)),
        ),
      ),
    )
  }

  PanelUI.updateNotifications = show
  window.addEventListener('activate', show)
  window.addEventListener('keydown', () => (typed = Date.now()), true)
  window.addEventListener('unload', () => clearTimeout(later))

  delayedStartupPromise.then(() => {
    const { appBuildID: now } = Services.appinfo
    const before = prefs.getStringPref('custom.build', now)
    prefs.setStringPref('custom.build', now)
    if (before !== now) say(words.done, { picture: 'circle-check' })
  })
}

/* ---- In the settings: which version this is, and whether there is a newer one. It looks when somebody comes by. */

const { STATUS } = lazy.AppUpdater
const openPage = () => openTrustedLinkIn(prefs.getStringPref('app.update.url.manual'), 'tab')
const actButton = (label, press) => wordButton(label, press, { className: 'glass-button primary' })

const STATES = {
  [STATUS.CHECKING]: [words.checking],
  [STATUS.NO_UPDATES_FOUND]: [words.latest],
  [STATUS.DOWNLOADING]: [words.coming],
  [STATUS.STAGING]: [words.preparing],
  [STATUS.READY_FOR_RESTART]: [words.readyHint, words.now, changeOver],
  [STATUS.DOWNLOAD_AND_INSTALL]: [words.available, words.download, updater => updater.allowUpdateDownload()],
  [STATUS.DOWNLOAD_FAILED]: [words.failed, words.openPage, openPage],
  [STATUS.MANUAL_UPDATE]: [words.failed, words.openPage, openPage],
  [STATUS.INTERNAL_ERROR]: [words.cannotLook, words.again, updater => updater.check()],
  [STATUS.CHECKING_FAILED]: [words.cannotLook, words.again, updater => updater.check()],
  [STATUS.UNSUPPORTED_SYSTEM]: [words.tooOld],
  [STATUS.OTHER_INSTANCE_HANDLING_UPDATES]: [words.elsewhere],
}

export function versionHead(signal) {
  const state = make('p', { role: 'status' })
  const bar = make('progress', { hidden: true })
  const row = make('div', { className: 'update-state' }, state, bar)
  if (isSetUp()) {
    const updater = new lazy.AppUpdater()
    const show = (status, done, all) => {
      const [sentence, label, press] = STATES[status] ?? ['']
      bar.hidden = status !== STATUS.DOWNLOADING
      if (all > 0) {
        bar.max = all
        bar.value = done
      }
      state.replaceChildren(sentence, ...(label ? [actButton(label, () => press(updater))] : []))
    }
    updater.addListener(show)
    updater.check()
    signal.addEventListener('abort', () => {
      updater.removeListener(show)
      updater.stop()
    })
  } else state.replaceChildren(words.byHand, actButton(words.openPage, openPage))
  return make(
    'header',
    { className: 'set-headline' },
    make('img', { src: 'chrome://branding/content/icon128.png', alt: '', width: 56, height: 56 }),
    make('div', {}, make('h3', {}, `${brand} ${version}`), make('p', {}, text.builtOn), make('p', {}, `${text.engine} ${Services.appinfo.version}`), row),
  )
}
