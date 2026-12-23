/* The list behind the puzzle button: every extension with one sentence about what it does on this page. */

import {
  add,
  allAddons,
  allowPrivately,
  followAddons,
  hasButton,
  isPinned,
  openAddonList,
  openOptions,
  pictureOf,
  removeAddon,
  setPinned,
  stateOf,
  STORE,
  SUGGESTIONS,
  workOf,
  worksHere,
} from './addons.mjs'
import { iconTile, make, pictureButton, wordButton } from './make.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  ExtensionsUI: 'resource:///modules/ExtensionsUI.sys.mjs',
})

const picture = addon => make('img', { src: pictureOf(addon), alt: '', width: 32, height: 32 })
const title = words => make('span', { className: 'glass-title' }, words)
const note = words => make('span', { className: 'glass-note' }, words)

/** Something with one button that says what it does. */
const offer = (image, name, words, button) => make('li', { className: 'glass-row' }, image, make('div', { className: 'glass-text' }, title(name), note(words)), button)

const group = rows => (rows.length ? make('ul', { className: 'glass-list' }, ...rows) : null)

const closing = press => () => {
  closePopup()
  press()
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
      hasButton(addon) ? pinButton(addon) : null,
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

/** Extensions that wait for an answer: a new version needs more than before, or another program brought one. */
const waiting = () => [
  ...[...lazy.ExtensionsUI.updates].map(update => ({ addon: update.addon, words: text.addon.needsMore, press: () => lazy.ExtensionsUI.showUpdate(gBrowser, update) })),
  ...[...lazy.ExtensionsUI.sideloaded].map(addon => ({ addon, words: text.addon.wasBrought, press: () => lazy.ExtensionsUI.showSideloaded(gBrowser, addon) })),
]

function contents(addons, openSettings) {
  const active = addons.filter(({ isActive }) => isActive)
  const here = active.filter(worksHere)
  const notHere = active.filter(addon => !worksHere(addon))
  const known = new Set(addons.map(({ id }) => id))
  // Whoever has a few of them knows the way. Until then there is something to begin with.
  const suggestions = active.length < 3 ? SUGGESTIONS.filter(({ id }) => !known.has(id)).slice(0, active.length ? 2 : 4) : []
  return [
    make('header', { className: 'popup-head' }, iconTile('puzzle'), make('h2', {}, text.addons), pictureButton('settings', text.addon.all, closing(() => openSettings('addons')))),
    group(waiting().map(({ addon, words, press }) => offer(picture(addon), addon.name, words, wordButton(text.addon.look, closing(press), { className: 'glass-button primary' })))),
    group(here.map(addonRow)),
    group(notHere.map(addon => offer(picture(addon), addon.name, text.addon.notPrivately, wordButton(text.addon.allow, () => allowPrivately(addon, true))))),
    suggestions.length ? make('h3', {}, active.length ? text.addon.alsoGood : text.addon.begin) : null,
    group(suggestions.map(suggestionRow)),
    make('button', { type: 'button', className: 'menu-line', on: { click: closing(() => openTrustedLinkIn(STORE, 'tab')) } }, iconTile('search'), make('span', {}, text.addon.find)),
  ].filter(Boolean)
}

export function buildAddonsButton({ openSettings }) {
  const { button } = gUnifiedExtensions
  const toggle = async () => {
    const addons = await allAddons()
    togglePopup(button, {
      id: 'addons',
      label: text.addons,
      fill(signal) {
        const all = make('div', { className: 'popup-parts' })
        const show = now => all.replaceChildren(...contents(now, openSettings))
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

  document.getElementById('nav-bar').addEventListener('contextmenu', async event => {
    const id = event.target.closest('.unified-extensions-item')?.dataset.extensionid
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

  delayedStartupPromise.then(() => {
    ChromeUtils.importESModule('resource://custom/extension-notices.sys.mjs')
    const mark = () => button.toggleAttribute('waiting', waiting().length > 0)
    lazy.ExtensionsUI.on('change', mark)
    window.addEventListener('unload', () => lazy.ExtensionsUI.off('change', mark))
    mark()
  })
}
