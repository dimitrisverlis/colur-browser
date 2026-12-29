/* What the browser has to say about a page, or about itself, and that waits for an answer: a window was kept
 * out, a page is stuck, a network wants a sign-in first. Firefox has bars across the window for this. Here they
 * are cards under the bar of the page. The engine puts them up and takes them away as before; it only meets
 * an element of ours where it expects its own. */

import { removeAddon } from './addons.mjs'
import { iconTile, make, pictureButton, siteOf, wordButton } from './make.mjs'
import { leavePage } from './leave-page.mjs'
import { openSettings } from './settings.mjs'
import { hasEdge, openInEdge } from './system.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { isVaultMissing, isVaultOn, sayWhenKept } from './vault.mjs'

const words = text.notes

/** Whatever these are about goes on by itself, or is a matter of Mozilla's. */
const NEVER = ['pending-crash-reports', 'pending-crash-reports-req', 'reset-profile-notification', 'startup-restore-session-suggestion']

/* ---- What each of them says here, under the name that the engine gives it. A function gets the note and tells
 * what differs from the engine's own words. Buttons are [name, press]; the first one is the main one. A note goes
 * away with a press on any of them. */

async function keptOut({ engine }) {
  const blocker = gBrowser.selectedBrowser.popupAndRedirectBlocker
  const isAway = blocker.isRedirectBlocked()
  const count = blocker.getBlockedPopupCount()
  const open = async () => {
    await blocker.unblockAllPopups()
    await blocker.unblockFirstRedirect()
  }
  return {
    picture: 'app-window',
    words: count ? words.windows(count) : isAway ? words.elsewhere : engine.label,
    buttons: [
      [isAway && !count ? words.goThere : words.open, open],
      [
        words.always,
        () => {
          Services.perms.addFromPrincipal(gBrowser.contentPrincipal, 'popup', Services.perms.ALLOW_ACTION)
          open()
        },
      ],
    ],
  }
}

function stuck(note) {
  const which = note.getAttribute('notification-tag')
  const tab = gBrowser.tabs.find(({ linkedBrowser }) => String(linkedBrowser.browserId) === which)
  const addon = WebExtensionPolicy.getByID(which)
  return {
    picture: 'hourglass',
    words: addon ? words.stuckAddon(addon.name) : tab ? words.stuck(tab.label) : which === 'selected-tab' ? words.stuckHere : words.stuckSomewhere,
    buttons: [
      [words.stop, () => note.engine.buttons.find(({ callback }) => callback).callback()],
      [words.wait, () => note.eventCallback('dismissed')],
    ],
  }
}

const NOTES = {
  'popup-blocked': keptOut,
  'process-hang': stuck,
  'captive-portal-detected': ({ engine }) => ({ picture: 'globe', words: words.network, buttons: [[words.signIn, () => engine.buttons[0].callback(), 'stays']] }),
  'keyword-uri-fixup': ({ engine }) => ({ picture: 'signpost', words: words.didYouMean(siteOf(/https?:\S+\//.exec(engine.label)[0])), buttons: [[words.open, () => engine.buttons[0].callback()]] }),
  'blocked-badware-page': () => ({ picture: 'shield-alert', words: words.dangerous, buttons: [[text.work.leave, () => leavePage()]] }),
  drmContentDisabled: ({ engine }) => ({ picture: 'lock', words: words.locked, buttons: [[words.allow, () => engine.buttons.at(-1).callback()]] }),
  drmContentCDMInstalling: () => ({ picture: 'download', words: words.lockedSoon, buttons: [] }),
  'decoder-doctor-notification': () => ({ picture: 'video', words: words.cannotPlay, buttons: elsewhere() }),
  'offer-translation': () => ({ picture: 'languages' }),
  'locked-video': ({ engine }) => ({ picture: 'lock', words: engine.label, buttons: elsewhere() }),
  'webstore-twin': ({ engine: { label, buttons } }) => ({
    picture: 'puzzle',
    words: text.webstore.twin(label),
    buttons: [
      [text.webstore.takeTwin, () => buttons[0].callback()],
      [text.webstore.takeThis, () => buttons[1].callback()],
    ],
  }),
  'webstore-stopped': ({ engine: { label: addon } }) => {
    const isHarmful = addon.blocklistState === Ci.nsIBlocklistService.STATE_BLOCKED
    const { again, doubtful, harmful } = text.webstore.stopped
    return {
      picture: 'shield-alert',
      words: (isHarmful ? harmful : doubtful)(addon.name),
      buttons: [[text.addon.remove, () => removeAddon(addon)], ...(isHarmful ? [] : [[again, () => addon.enable()]])],
    }
  },
  'storage-pressure-notification': () => ({ picture: 'hard-drive', words: words.full, buttons: [] }),
  'places-locked': () => ({ picture: 'triangle-alert', words: words.lists, buttons: [] }),
  'search-engine-removal': ({ engine }) => searchChanged(engine),
  'search-settings-reset': ({ engine }) => searchChanged(engine),
  'unsigned-addons-disabled': () => ({ picture: 'puzzle', words: words.unchecked, buttons: [[text.addons, () => openSettings('addons')]] }),
  'refresh-blocked': ({ engine }) => ({ picture: 'refresh-cw', words: words.refresh, buttons: [[words.allowOnce, () => engine.buttons[0].callback()]] }),
  'reduced-protection-reload': ({ engine: { buttons } }) => ({
    picture: 'shield',
    words: words.looksWrong,
    buttons: [
      [words.lessProtection, () => buttons[1].callback()],
      [words.neverAgain, () => buttons[0].callback()],
    ],
  }),
  'file-picker-crashed': ({ engine: { label, buttons } }) => {
    const { path } = label['l10n-args']
    return {
      picture: 'triangle-alert',
      words: path ? words.keptElsewhere(path) : label['l10n-id'].endsWith('-open') ? words.noFileWindow : words.notKept,
      buttons: buttons.map(({ callback }) => [words.folder, () => callback()]),
    }
  },
  'OS Protocol Registration: mailto': note => ({
    picture: 'mail',
    words: words.mail(whoseMail(note)),
    buttons: [
      [text.yes, () => note.engine.buttons[0].callback(note)],
      [words.notNow, () => note.eventCallback('dismissed')],
    ],
  }),
}

const elsewhere = () => (hasEdge() ? [[text.work.edge, () => openInEdge(gBrowser.selectedBrowser)]] : [])
const searchChanged = ({ label }) => ({ picture: 'search', words: words.search(label['l10n-args'].newEngine), buttons: [[text.settings, () => openSettings('searchEngine')]] })
const whoseMail = ({ engine }) => engine.label['l10n-args'].url.replace(/^www\./, '')

/* ---- The card */

/** The engine names its words, or brings them along in a piece of a page. */
async function read(label) {
  if (!label?.['l10n-id']) return label?.textContent ?? label ?? ''
  const [message] = await document.l10n.formatMessages([{ id: label['l10n-id'], args: label['l10n-args'] }])
  // Marks such as <strong> belong to the engine's own way of showing it.
  return (message?.value ?? message?.attributes?.find(({ name }) => name === 'label')?.value ?? '').replace(/<[^>]*>/g, '')
}

class Note extends HTMLElement {
  static observedAttributes = ['value', 'notification-tag']

  /* The engine looks at these. */
  persistence = 0
  priority = 0
  timeout = 0
  dismissable = true
  updateComplete = Promise.resolve()

  /** What the engine wants to say, in its own words. */
  engine = { label: '', buttons: [] }
  #shown
  #turn = 0
  #pause = 0
  #ready = 0
  #waiting

  connectedCallback() {
    if (this.words) return
    this.className = 'own'
    this.role = 'alert'
    this.words = make('span', { className: 'note-words' })
    this.buttonContainer = make('span', { className: 'note-buttons' })
    this.append(this.words, this.buttonContainer, pictureButton('x', text.close, () => this.dismiss()))
    this.addEventListener('keydown', ({ key }) => key === 'Escape' && this.dismiss())
    window.addEventListener('focus', this)
  }

  disconnectedCallback() {
    window.removeEventListener('focus', this)
    clearTimeout(this.#waiting)
    this.eventCallback?.('disconnected')
  }

  attributeChangedCallback() {
    this.show()
  }

  set label(label) {
    this.engine.label = label
    this.show()
  }

  set messageL10nId(id) {
    this.label = { 'l10n-id': id }
  }

  setButtons(buttons) {
    this.engine.buttons = buttons
    this.show()
  }

  /** For somebody who has called it with the keyboard. */
  async takeKeyboard() {
    await this.#shown
    this.buttonContainer.firstChild.focus({ focusVisible: true })
  }

  /** What it says can change while it is there, and some of it has to be looked up first. */
  show() {
    this.#shown = this.#fill()
  }

  async #fill() {
    const name = this.getAttribute('value')
    if (!name || !this.words) return
    const turn = ++this.#turn
    const { picture = 'info', words: said, buttons } = (await NOTES[name]?.(this)) ?? {}
    const sentence = await read(said ?? this.engine.label)
    const all = buttons ?? (await this.#ofTheEngine())
    if (turn !== this.#turn) return
    this.words.textContent = sentence
    this.querySelector('.icon-tile')?.remove()
    this.prepend(iconTile(picture))
    this.buttonContainer.replaceChildren(
      ...all.map(([label, press, stays], at) =>
        wordButton(
          label,
          () => {
            // A press that comes too early makes it wait anew. A button that is switched off would not hear it.
            if (Date.now() < this.#ready) {
              this.handleEvent()
              return
            }
            press()
            if (!stays) this.close()
          },
          { className: `glass-button notification-button${at ? '' : ' primary'}` },
        ),
      ),
    )
    this.handleEvent()
  }

  /** For whatever has no words of ours yet. Links to the help pages of Mozilla are left out. */
  #ofTheEngine() {
    const useful = this.engine.buttons.filter(({ link, supportPage, callback }) => callback && !link && !supportPage)
    return Promise.all(useful.map(async button => [button['l10n-id'] ? await read(button) : button.label, () => button.callback(this, button)]))
  }

  close() {
    // Whoever has used the keyboard here goes on in the page.
    if (this.contains(document.activeElement)) gBrowser.selectedBrowser.focus()
    this.closest('.notificationbox-stack')?._notificationBox.removeNotification(this)
  }

  dismiss() {
    this.eventCallback?.('dismissed')
    this.close()
  }

  setAlertRole() {}

  /** A page could lure somebody to press at this place just before the card appears. So its buttons wait for a
   * moment, also when the window comes back to the front. */
  _initClickJackingProtection(pause) {
    this.#pause = pause
    this.handleEvent()
  }

  handleEvent() {
    if (!this.#pause) return
    const wait = isWaiting => {
      for (const button of this.buttonContainer.children) button.ariaDisabled = String(isWaiting)
    }
    clearTimeout(this.#waiting)
    this.#ready = Date.now() + this.#pause
    wait(true)
    this.#waiting = setTimeout(wait, this.#pause, false)
  }
}

/* ---- Films that are locked. Some services give the key only to browsers that they know. */

const LOCKED = /(^|\.)(netflix|disneyplus|primevideo|hbomax|max|skyshowtime|paramountplus|hulu|peacocktv|cosmotetv)\.(com|gr)$/

function locked({ detail: browser }) {
  const site = siteOf(browser.currentURI.spec)
  const box = gBrowser.getNotificationBox(browser)
  // The lock has come, so nobody has to wait for it or allow it any more.
  for (const name of ['drmContentDisabled', 'drmContentCDMInstalling']) box.getNotificationWithValue(name)?.close()
  if (!LOCKED.test(site) || box.getNotificationWithValue('locked-video')) return
  box.appendNotification('locked-video', { label: words.mayNotPlay(site), priority: box.PRIORITY_INFO_MEDIUM })
}

/* ---- */

/** Short confirmations are our short messages. */
const HINTS = { 'confirmation-hint-page-bookmarked': text.pageKept, 'reset-pbm-panel-complete': text.forgetPrivate.done }
const KEPT = ['confirmation-hint-password-created', 'confirmation-hint-password-updated']

export function buildNotes() {
  customElements.define('notification-message', Note)
  const box = MozElements.NotificationBox.prototype
  const { appendNotification } = box
  box.appendNotification = function (name, ...rest) {
    return NEVER.includes(name) ? document.createElement('notification-message') : appendNotification.call(this, name, ...rest)
  }
  // It waits for the end of a movement that our cards do not make.
  Object.defineProperty(box, '_allowAnimation', { value: false })
  document.getElementById('tabbrowser-tabbox').append(document.getElementById('notifications-toolbar'))
  window.addEventListener('LockedVideo', locked)
  delayedStartupPromise.then(() => ChromeUtils.importESModule('resource://custom/locked-video.sys.mjs'))

  ConfirmationHint.show = async (anchor, id, { l10nArgs } = {}) => {
    MozXULElement.insertFTLIfNeeded('browser/confirmationHints.ftl')
    const words = HINTS[id] ?? document.l10n.formatValue(id, l10nArgs)
    // This one comes before anything was kept, and a locked file can stay locked.
    if (KEPT.includes(id) && (isVaultOn() || isVaultMissing())) return sayWhenKept(words)
    return say(await words)
  }
}
