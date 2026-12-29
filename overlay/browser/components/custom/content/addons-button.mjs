/* The list behind the puzzle button: every extension with one sentence about what it does on this page. */

import {
  add,
  allAddons,
  allowPrivately,
  doubtAbout,
  followAddons,
  hasButton,
  isPinned,
  openAddonList,
  openOptions,
  pictureOf,
  PLACES,
  problemOf,
  removeAddon,
  setPinned,
  stateOf,
  SUGGESTIONS,
  workOf,
  worksHere,
} from './addons.mjs'
import { stopOf } from './driven.mjs'
import { has } from './features.mjs'
import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { pressStore, sayWhyNot } from './webstore-page.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  ExtensionsUI: 'resource:///modules/ExtensionsUI.sys.mjs',
  isAwaited: 'resource://custom/webstore.sys.mjs',
  nameIn: 'resource://custom/webstore.sys.mjs',
  reasonOf: 'resource://custom/webstore.sys.mjs',
  whereIs: 'resource://custom/webstore.sys.mjs',
})

const picture = addon => make('img', { src: pictureOf(addon), alt: '', width: 32, height: 32 })
const title = words => make('span', { className: 'glass-title' }, words)
const note = words => make('span', { className: 'glass-note' }, words)

/** Something with one button that says what it does. Whoever only hears the buttons also hears for what. */
function offer(image, name, words, button) {
  button.ariaLabel = `${button.textContent}: ${name}`
  return make('li', { className: 'glass-row' }, image, make('div', { className: 'glass-text' }, title(name), note(words)), button)
}

const group = rows => (rows.length ? make('ul', { className: 'glass-list' }, ...rows) : null)

const closing = press => event => {
  closePopup()
  press(event)
}

function pinButton(addon) {
  const button = pictureButton('pin', '', () => {
    setPinned(addon, !isPinned(addon))
    show()
  })
  const show = () => {
    button.ariaPressed = String(isPinned(addon))
    button.title = button.ariaLabel = isPinned(addon) ? text.addon.unpin : text.addon.pin
  }
  show()
  return button
}

function addonRow(addon) {
  const { press, badge } = workOf(addon)
  const state = stateOf(addon)
  // One that uses a page in the place of the person.
  const stop = stopOf(addon.id)
  return make(
    'li',
    { className: 'glass-row', dataset: { state }, on: { contextmenu: event => openAddonList(event, addon) } },
    make(
      'button',
      { type: 'button', className: 'glass-page addon', disabled: !press, on: { click: closing(press) } },
      picture(addon),
      title(addon.name),
      note(text.addon.states[state]),
      badge ? make('b', {}, badge) : null,
    ),
    make(
      'div',
      { className: 'glass-actions' },
      stop ? wordButton(stop.words, closing(stop.press)) : hasButton(addon) ? pinButton(addon) : null,
      pictureButton('ellipsis', `${text.addon.more}: ${addon.name}`, event => openAddonList(event, addon)),
    ),
  )
}

/** Something to add that the person does not have yet. */
export function suggestionRow(suggestion) {
  const [name, words] = text.addon.suggestions[suggestion.page]
  const button = wordButton(text.addon.add, async () => {
    button.disabled = true
    button.textContent = text.addon.coming
    await add(suggestion)
    button.disabled = false
    button.textContent = text.addon.add
  })
  return offer(iconTile(suggestion.icon), name, words, button)
}

/** Those that the browser has stopped, or that the store has something against, and why. */
const stopped = addons => addons.filter(({ isActive }) => !isActive).map(addon => ({ addon, words: problemOf(addon) ?? doubtAbout(addon) })).filter(({ words }) => words)

/** Extensions that wait for an answer: a new version needs more than before, or another program brought one. */
const waiting = () => [
  ...[...lazy.ExtensionsUI.updates].map(update => ({ addon: update.addon, words: text.addon.needsMore, press: () => lazy.ExtensionsUI.showUpdate(gBrowser, update) })),
  ...[...lazy.ExtensionsUI.sideloaded].map(addon => ({ addon, words: text.addon.wasBrought, press: () => lazy.ExtensionsUI.showSideloaded(gBrowser, addon) })),
]

/** The extension that the page of the Chrome Web Store in front is about. The button on that page does the same, as long as
 * it can be found there. */
async function offeredHere() {
  const { selectedBrowser: browser, selectedTab } = gBrowser
  const extension = lazy.nameIn(browser.currentURI.spec)
  const place = extension && (await lazy.whereIs(extension))
  if (!extension || place === 'here' || place === 'covered') return null
  // What the page says about itself ends with the name of the store.
  const name = selectedTab.label.replace(/ [-–] [^-–]*$/, '')
  const isComing = place === 'coming'
  const button = wordButton(isComing ? text.addon.coming : text.addon.add, closing(({ detail }) => pressStore(extension, browser, !detail)), { className: 'glass-button primary', disabled: isComing })
  return offer(iconTile('puzzle'), name, text.webstore.listed, button)
}

/** Where there are more of them, as lines that look like the others. */
const placeRow = ([id, address]) => {
  const [name, words] = text.webstore.places[id]
  const open = closing(() => openTrustedLinkIn(address, 'tab'))
  return make('li', { className: 'glass-row' }, make('button', { type: 'button', className: 'glass-page addon', on: { click: open } }, iconTile('search'), title(name), note(words), icon('external-link')))
}

function contents(addons, offered, openSettings) {
  const active = addons.filter(({ isActive }) => isActive)
  const here = active.filter(worksHere)
  const notHere = active.filter(addon => !worksHere(addon))
  const known = new Set(addons.map(({ id }) => id))
  // Whoever has a few of them knows the way. Until then there is something to begin with.
  const suggestions = has('proposals') && active.length < 3 ? SUGGESTIONS.filter(({ id }) => !known.has(id)).slice(0, active.length ? 2 : 4) : []
  return [
    make('header', { className: 'popup-head' }, iconTile('puzzle'), make('h2', {}, text.addons), pictureButton('settings', text.addon.all, closing(() => openSettings('addons')))),
    group([offered].filter(Boolean)),
    group([
      ...stopped(addons).map(({ addon, words }) => offer(picture(addon), addon.name, words, wordButton(text.addon.look, closing(() => openSettings('addons', addon.id))))),
      ...waiting().map(({ addon, words, press }) => offer(picture(addon), addon.name, words, wordButton(text.addon.look, closing(press), { className: 'glass-button primary' }))),
    ]),
    group(here.map(addonRow)),
    group(notHere.map(addon => offer(picture(addon), addon.name, text.addon.notPrivately, wordButton(text.addon.allow, () => allowPrivately(addon, true))))),
    suggestions.length ? make('h3', {}, active.length ? text.addon.alsoGood : text.addon.begin) : null,
    group(suggestions.map(suggestionRow)),
    make('h3', {}, text.addon.find),
    group(Object.entries(PLACES).map(placeRow)),
  ].filter(Boolean)
}

export function buildAddonsButton({ openSettings }) {
  const { button } = gUnifiedExtensions
  // The engine has another name for it, and writes that again whenever the dot comes or goes.
  const nameIt = () => {
    button.removeAttribute('data-l10n-id')
    button.label = button.tooltipText = text.addons
  }
  const { updateAttention } = gUnifiedExtensions
  gUnifiedExtensions.updateAttention = function () {
    updateAttention.call(this)
    nameIt()
  }
  nameIt()

  const toggle = async () => {
    const [addons, offered] = await Promise.all([allAddons(), offeredHere()])
    togglePopup(button, {
      id: 'addons',
      label: text.addons,
      fill(signal) {
        const all = make('div', { className: 'popup-parts' })
        const show = now => all.replaceChildren(...contents(now, offered, openSettings))
        show(addons)
        followAddons(show, signal)
        return [all]
      },
    })
  }

  gUnifiedExtensions.togglePanel = async event => {
    if (event?.type === 'mousedown' && event.button) return
    if (event?.type === 'keypress' && ![' ', 'Enter'].includes(event.key)) return
    await toggle()
  }
  // The engine opens its panel before it presses a button in there. The button only has to exist for that.
  gUnifiedExtensions.openPanel = async (event, reason) => {
    if (reason === 'extension_browser_action_popup') void gUnifiedExtensions.panel
    else await toggle()
  }

  // The engine opens the small window of an extension below its button. From a column it goes beside it, and from the lower edge above it.
  const BESIDE = { left: 'topright topleft', right: 'topleft topright', bottom: 'topright bottomright' }
  document.addEventListener(
    'popupshowing',
    ({ target }) => {
      if (target.id !== 'customizationui-widget-panel') return
      const place = BESIDE[target.anchorNode?.closest('[data-edge]')?.dataset.edge]
      if (place) target.moveToAnchor(target.anchorNode, place)
    },
    true,
  )

  document.addEventListener('contextmenu', async event => {
    const id = event.target.closest?.('[data-edge] .unified-extensions-item')?.dataset.extensionid
    if (!id) return
    event.preventDefault()
    openAddonList(event, await lazy.AddonManager.getAddonByID(id))
  })

  // Whatever asks for Firefox's page about extensions gets ours, or the settings of the extension itself.
  BrowserAddonUI.openAddonsMgr = async view => {
    const [, part, id] = /^addons:\/\/(detail|shortcuts)\/([^/]+)/.exec(view) ?? []
    const addon = id && (await lazy.AddonManager.getAddonByID(decodeURIComponent(id)))
    if (addon?.optionsURL && part === 'detail') openOptions(addon)
    else openSettings('addons', addon?.id)
  }
  BrowserAddonUI.removeAddon = async id => removeAddon(await lazy.AddonManager.getAddonByID(id))
  // Some extensions show their button only on certain pages, in the address field. Ours is not always there.
  BrowserPageActions.panelAnchorNodeForAction = () => button

  window.addEventListener('ExtensionAdded', ({ detail: { addon } }) => {
    if (addon.type === 'theme') {
      // Themes are drawn for the window of Firefox.
      addon.uninstall()
      say(text.addon.noThemes, { picture: 'palette', button: [text.addon.colours, () => openSettings('look')] })
    } else {
      say(`${text.addon.added}: ${addon.name}`, { picture: 'puzzle', button: hasButton(addon) && !isPinned(addon) ? [text.addon.onBar, () => setPinned(addon, true)] : null })
    }
  })
  window.addEventListener('ExtensionChanged', ({ detail: { name, what, turnOff } }) => {
    // It is said only once, so it waits for an answer.
    say(`${name}: ${text.addon.changed[what]}`, { picture: 'puzzle', button: [text.addon.turnOff, turnOff], stays: true })
  })

  // One did not come in. The engine has a panel of its own for this.
  const { observe } = gXPInstallObserver
  gXPInstallObserver.observe = async function (subject, topic) {
    if (topic !== 'addon-install-failed') return observe.call(this, subject, topic)
    const { browser, installs } = subject.wrappedJSObject
    if (!gBrowser.browsers.includes(browser)) return undefined
    // Whoever waits for it says so themselves. With the panel goes the engine's knowledge of that.
    const isAwaited = lazy.isAwaited(installs[0])
    this._removeProgressNotification(browser)
    if (!isAwaited) sayWhyNot(lazy.reasonOf(installs[0]))
    return undefined
  }

  delayedStartupPromise.then(() => {
    ChromeUtils.importESModule('resource://custom/extension-notices.sys.mjs')
    const mark = () => button.toggleAttribute('waiting', waiting().length > 0)
    lazy.ExtensionsUI.on('change', mark)
    window.addEventListener('unload', () => lazy.ExtensionsUI.off('change', mark))
    mark()
  })
}
