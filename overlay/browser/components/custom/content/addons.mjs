/* Extensions: what each of them does on the page in front, and what people can do with them. The list behind
 * the puzzle button, the settings and the buttons on the bar all use this. The small windows of extensions
 * are their own. The engine opens them under their button on the bar, or else under the puzzle button. */

import { head, openList, part } from './list.mjs'
import { setShape } from './pages.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  Drivers: 'resource://custom/driving/drivers.sys.mjs',
  ExtensionParent: 'resource://gre/modules/ExtensionParent.sys.mjs',
  ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
  ExtensionsUI: 'resource:///modules/ExtensionsUI.sys.mjs',
  endRemoval: 'resource://custom/extension-notices.sys.mjs',
  lacksOf: 'resource://custom/webstore.sys.mjs',
  learnLacks: 'resource://custom/webstore.sys.mjs',
  OriginControls: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
  pageOf: 'resource://custom/webstore.sys.mjs',
})

const STORE = 'https://addons.mozilla.org/firefox/'
/** Where people find more of them. Those at Mozilla are made for this engine, so they come first. */
export const PLACES = { mozilla: STORE, chrome: 'https://chromewebstore.google.com/category/extensions' }
const PUZZLE = import.meta.resolve('./icons/puzzle.svg')
const CHANGES = ['onEnabled', 'onDisabled', 'onInstalled', 'onUninstalling', 'onUninstalled', 'onOperationCancelled']

/** It was removed, but can still come back as it was. */
export const isLeaving = ({ pendingOperations }) => Boolean(pendingOperations & lazy.AddonManager.PENDING_UNINSTALL)

/** What the person has added, by name. Parts of the browser that are built like extensions are not among it. */
export async function allAddons() {
  const all = (await lazy.AddonManager.getAddonsByTypes(['extension']))
    .filter(addon => !addon.hidden && !addon.isSystem && !addon.isBuiltin && !isLeaving(addon))
    .sort((a, b) => a.name.localeCompare(b.name))
  await Promise.all(all.map(lazy.learnLacks))
  return all
}

/** Calls `show` with all of them whenever one comes, goes or changes, for as long as the signal allows. */
export function followAddons(show, signal) {
  const changed = async () => {
    const addons = await allAddons()
    if (!signal.aborted) show(addons)
  }
  const listener = Object.fromEntries(CHANGES.map(name => [name, changed]))
  lazy.AddonManager.addAddonListener(listener)
  signal.addEventListener('abort', () => lazy.AddonManager.removeAddonListener(listener))
}

export const pictureOf = addon => lazy.AddonManager.getPreferredIconURL(addon, 32, window) ?? PUZZLE

/** Only those that are switched on have one. */
const policyOf = ({ id }) => WebExtensionPolicy.getByID(id)
const buttonOf = ({ extension }, kind = 'browser') => lazy.ExtensionParent.apiManager.global[`${kind}ActionFor`]?.(extension)

/* ---- In private windows only those work that the person allows there */

const PRIVATELY = { permissions: ['internal:privateBrowsingAllowed'], origins: [] }

export const worksHere = addon => policyOf(addon).canAccessWindow(window)

export const isAllowedPrivately = async ({ id }) => (await lazy.ExtensionPermissions.get(id)).permissions.includes(PRIVATELY.permissions[0])

export async function allowPrivately(addon, yes) {
  await lazy.ExtensionPermissions[yes ? 'add' : 'remove'](addon.id, PRIVATELY, policyOf(addon)?.extension)
  if (addon.isActive) await addon.reload()
}

/* ---- On the page in front */

/** Whether it reaches the page. */
function reachOf(addon) {
  const { quarantined, noAccess, hasAccess, temporaryAccess } = lazy.OriginControls.getState(policyOf(addon), gBrowser.selectedTab)
  if (quarantined) return 'stopped'
  if (noAccess) return 'away'
  return hasAccess || temporaryAccess ? 'works' : 'waits'
}

/** What it does there, as the name of a sentence in texts.mjs. Somebody could rely on what one from the Chrome Web Store
 * cannot do here. So that is said instead of any word that it works. */
export function stateOf(addon) {
  const pages = lazy.Drivers.pagesOf(addon.id)
  if (pages.length) return pages.includes(gBrowser.selectedBrowser.browserId) ? 'drives' : 'drivesElsewhere'
  const reach = reachOf(addon)
  const lacks = lazy.lacksOf(addon.id)
  if (!lacks.length || reach === 'stopped') return reach
  if (lacks.includes('proxy')) return 'proxy'
  return reach === 'away' ? reach : 'less'
}

/** What a press on it does now, if anything, and what it writes on its button, often a number. */
export function workOf(addon) {
  const policy = policyOf(addon)
  const tab = gBrowser.selectedTab
  const button = buttonOf(policy)
  if (button) {
    const { enabled, badgeText } = button.action.getContextData(tab)
    return { press: enabled ? () => button.triggerAction(window) : null, badge: badgeText }
  }
  const onPage = buttonOf(policy, 'page')
  if (onPage?.action.isShownForTab(tab)) return { press: () => onPage.triggerAction(window) }
  const panel = buttonOf(policy, 'sidebar')
  if (panel) return { press: () => panel.triggerAction(window) }
  if (reachOf(addon) !== 'waits') return {}
  return {
    press() {
      policy.extension.tabManager.addActiveTabPermission(tab)
      policy.extension.tabManager.activateScripts(tab)
    },
  }
}

/* ---- Its button on the bar */

const widgetOf = ({ id }) => {
  const policy = WebExtensionPolicy.getByID(id)
  return policy ? buttonOf(policy)?.widget : null
}

export const hasButton = addon => Boolean(widgetOf(addon))
export const isPinned = addon => widgetOf(addon)?.areaType === CustomizableUI.TYPE_TOOLBAR

export function setPinned(addon, yes) {
  const { id } = widgetOf(addon)
  // In a narrow window the engine may have moved it away from the bar for a while.
  if (yes) gUnifiedExtensions._maybeMoveWidgetNodeBack(id)
  gUnifiedExtensions.pinToToolbar(id, yes)
}

/* ---- */

/** Why it cannot be switched on, if it cannot. */
export function problemOf(addon) {
  if (addon.blocklistState === Ci.nsIBlocklistService.STATE_BLOCKED) return text.addon.blocked
  if (!addon.isCorrectlySigned) return lazy.pageOf(addon) ? text.webstore.changed : text.addon.notChecked
  return addon.isCompatible ? null : text.addon.unfit
}

/** What the store has against it. The person may still turn it on. */
export const doubtAbout = addon => (addon.blocklistState === Ci.nsIBlocklistService.STATE_SOFTBLOCKED && lazy.pageOf(addon) ? text.webstore.doubtful : null)

/** Its own settings, in a window over the page. */
export function openOptions({ optionsURL }) {
  const open = gBrowser.tabs.find(({ linkedBrowser }) => linkedBrowser.currentURI.spec === optionsURL)
  if (open) gBrowser.selectedTab = open
  else setShape(gBrowser.addTrustedTab(optionsURL), 'window')
}

/** Takes it away. What it has stored goes together with the message. Until then it can come back as it was. */
export async function removeAddon(addon) {
  await addon.uninstall(true)
  say(`${text.addon.removed}: ${addon.name}`, { picture: 'trash-2', undo: () => isLeaving(addon) && addon.cancelUninstall(), gone: () => lazy.endRemoval(addon.id).catch(console.error) })
}

/** Whoever adds it again meanwhile gets it back as it was. */
export function bringBack(addon) {
  addon.cancelUninstall()
  say(`${text.addon.added}: ${addon.name}`, { picture: 'puzzle' })
}

/** On which pages it may work, for those that leave this to the person. */
function where(policy) {
  const tab = gBrowser.selectedTab
  const { quarantined, whenClicked, alwaysOn, hasAccess } = lazy.OriginControls.getState(policy, tab)
  if (quarantined) return [{ icon: 'shield-check', words: text.addon.allow, press: () => lazy.ExtensionsUI.showQuarantineConfirmation(tab.linkedBrowser, policy) }]
  if (!policy.extension.originControls || !alwaysOn) return []
  const by = change => async () => {
    await lazy.OriginControls[change](policy, tab.linkedBrowser.currentURI)
    gUnifiedExtensions.updateAttention()
  }
  return [
    { icon: 'circle-check', words: text.addon.always, checked: hasAccess, press: by('setAlwaysOn') },
    whenClicked && { icon: 'hand', words: text.addon.onPress, checked: !hasAccess, press: by('setWhenClicked') },
  ]
}

/** The list of one extension: ours first, then what the extension itself has to offer. */
export function openAddonList(event, addon) {
  const policy = policyOf(addon)
  const panel = buttonOf(policy, 'sidebar')
  const own = part({
    id: 'addon',
    head: head({ image: pictureOf(addon), title: addon.name, note: text.addon.states[stateOf(addon)] }),
    tiles: where(policy),
    lines: [
      hasButton(addon) && (isPinned(addon) ? { icon: 'pin-off', words: text.addon.unpin, press: () => setPinned(addon, false) } : { icon: 'pin', words: text.addon.pin, press: () => setPinned(addon, true) }),
      hasButton(addon) && panel && { icon: 'panel-left', words: text.addon.panel, press: () => panel.triggerAction(window) },
      addon.optionsURL && { icon: 'settings', words: text.addon.options, press: () => openOptions(addon) },
      { icon: 'trash-2', words: text.addon.remove, press: () => removeAddon(addon) },
    ],
  })
  openList(event, [own], list => {
    // The engine puts the lines of the extension on top.
    buttonOf(policy)?.updateContextMenu(list)
    list.prepend(own)
  })
}

/* ---- What people can add with one press. Mozilla checks every version of these. All of them are free, and
 * none of them begins with a request for money, as Dark Reader does. */

export const SUGGESTIONS = [
  { id: 'uBlock0@raymondhill.net', page: 'ublock-origin', icon: 'shield' },
  { id: 'sponsorBlocker@ajay.app', page: 'sponsorblock', icon: 'skip-forward' },
  { id: 'worldwide@radio', page: 'worldwide-radio', icon: 'radio' },
  { id: '{446900e4-71c2-419f-a6a7-df9c091e268b}', page: 'bitwarden-password-manager', icon: 'key-round' },
]

/** Fetches it. Then the browser asks, as it does for every extension, whether it may do what it needs to do. */
export async function add({ page }) {
  const install = await lazy.AddonManager.getInstallForURL(`${STORE}downloads/latest/${page}/latest.xpi`, { telemetryInfo: { source: 'suggestions' } })
  await new Promise(resolve => {
    const ends = ['onInstallEnded', 'onInstallFailed', 'onInstallCancelled', 'onDownloadFailed', 'onDownloadCancelled']
    install.addListener(Object.fromEntries(ends.map(name => [name, resolve])))
    lazy.AddonManager.installAddonFromAOM(gBrowser.selectedBrowser, Services.io.newURI(STORE), install)
  })
}
