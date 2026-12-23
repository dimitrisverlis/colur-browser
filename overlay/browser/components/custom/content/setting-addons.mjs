/* Extensions in the settings: what each of them is, what it may do, and the switches for that. */

import { allAddons, allowPrivately, followAddons, isAllowedPrivately, openOptions, pictureOf, removeAddon, STORE, SUGGESTIONS } from './addons.mjs'
import { suggestionRow } from './addons-button.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { keyRows } from './setting-keys.mjs'
import { about, switchRow } from './setting-rows.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  Extension: 'resource://gre/modules/Extension.sys.mjs',
  ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
  ExtensionsUI: 'resource:///modules/ExtensionsUI.sys.mjs',
})

const NONE = { permissions: [], origins: [], data_collection: [] }

/** Why it cannot be switched on, if it cannot. */
function problemOf({ blocklistState, isCompatible, isCorrectlySigned }) {
  if (blocklistState === Ci.nsIBlocklistService.STATE_BLOCKED) return text.addon.blocked
  if (!isCorrectlySigned) return text.addon.notChecked
  return isCompatible ? null : text.addon.unfit
}

/** What it may do anyway, as sentences, and what the person can allow it on top, as switches. */
async function permissionsOf(addon) {
  const required = { ...NONE, ...addon.userPermissions }
  const granted = await lazy.ExtensionPermissions.get(addon.id)
  // It can ask for single sites as well. Those that were allowed are only written there.
  const origins = [...new Set([...(addon.optionalOriginsNormalized ?? []), ...granted.origins.filter(origin => !required.origins.includes(origin))])]
  const words = lazy.Extension.formatPermissionStrings(
    { permissions: required, optionalPermissions: { ...NONE, ...addon.optionalPermissions, origins }, fileSchemeAllowed: granted.permissions.includes('internal:fileSchemeAllowed') },
    { buildOptionalOrigins: true },
  )
  const { dataCollectionPermissions: sends } = words
  const isGiven = name =>
    Object.values(granted).some(names => names.includes(name)) ||
    (lazy.Extension.isAllSitesPermission(name) && granted.origins.some(origin => lazy.Extension.isAllSitesPermission(origin)))
  const optional = (kind, sentences = {}) => Object.entries(sentences).map(([name, sentence]) => ({ kind, name, sentence: sentence.replace('*://', ''), isGiven: isGiven(name) }))
  return {
    always: [...words.msgs, ...(sends?.msg && !sends.hasNone ? [sends.msg] : [])],
    optional: [
      ...optional('permissions', words.optionalPermissions),
      ...optional('origins', words.optionalOrigins),
      ...optional('data_collection', words.optionalDataCollectionPermissions),
    ],
  }
}

function setPermission(addon, { kind, name }, yes) {
  const change = lazy.ExtensionPermissions.normalizeOptional({ ...NONE, [kind]: [name] }, addon.optionalPermissions)
  return lazy.ExtensionPermissions[yes ? 'add' : 'remove'](addon.id, change, WebExtensionPolicy.getByID(addon.id)?.extension)
}

const switchFor = (parts, value, set) => {
  const { element, show } = switchRow(parts, set)
  show(value)
  return element
}

/** Everything about one of them, for whoever wants to know. */
async function details(addon) {
  const [{ always, optional }, privately, keys] = await Promise.all([permissionsOf(addon), isAllowedPrivately(addon), keyRows(addon)])
  const canChoose = addon.permissions & lazy.AddonManager.PERM_CAN_CHANGE_PRIVATEBROWSING_ACCESS
  // The second address comes from the extension itself and can be anything.
  const page = [addon.amoListingURL, addon.homepageURL].find(address => /^https?:/.test(address))
  return [
    make('h5', {}, always.length || optional.length ? text.addon.can : text.addon.canNothing),
    always.length ? make('ul', {}, ...always.map(sentence => make('li', {}, icon('check'), sentence))) : null,
    make(
      'div',
      { className: 'set-panel' },
      ...optional.map(permission => switchFor(about('hand', permission.sentence), permission.isGiven, yes => setPermission(addon, permission, yes))),
      canChoose ? switchFor(about('eye-off', text.addon.privately, text.addon.privatelyHint), privately, yes => allowPrivately(addon, yes)) : null,
    ),
    keys.length ? make('h5', {}, text.addon.keys.title) : null,
    keys.length ? make('div', { className: 'set-panel' }, ...keys) : null,
    make(
      'footer',
      {},
      make('span', { className: 'glass-note' }, [`${text.version} ${addon.version}`, addon.creator?.name].filter(Boolean).join('  ·  ')),
      page ? wordButton(text.addon.page, () => openWebLinkIn(page, 'tab')) : null,
      addon.optionsURL ? wordButton(text.addon.options, () => openOptions(addon)) : null,
      wordButton(text.addon.remove, () => removeAddon(addon)),
    ),
  ]
}

/** `open` remembers which of them are unfolded, because the list is made anew whenever something changes. */
function addonRow(addon, open) {
  const problem = problemOf(addon)
  const more = make('div', { className: 'addon-more', hidden: true })
  const head = make(
    'button',
    { type: 'button', className: 'glass-page addon', 'aria-expanded': 'false', on: { click: () => unfold(more.hidden) } },
    make('img', { src: pictureOf(addon), alt: '', width: 32, height: 32 }),
    make('span', { className: 'glass-title' }, addon.name),
    make('span', { className: 'glass-note' }, problem ?? addon.description ?? ''),
    icon('chevron-down'),
  )
  async function unfold(yes) {
    if (yes) more.replaceChildren(...(await details(addon)).filter(Boolean))
    more.hidden = !yes
    head.ariaExpanded = String(yes)
    open[yes ? 'add' : 'delete'](addon.id)
  }
  const isOn = make(
    'button',
    {
      type: 'button',
      role: 'switch',
      className: 'set-switch',
      disabled: Boolean(problem),
      'aria-checked': String(addon.isActive),
      'aria-label': addon.name,
      on: {
        click() {
          if (addon.isActive) addon.disable()
          // Another program put it here. The person has not said yes to it yet.
          else if (!addon.seen) lazy.ExtensionsUI.showSideloaded(gBrowser, addon)
          else addon.enable()
        },
      },
    },
    make('span', { className: 'set-track', 'aria-hidden': 'true' }),
  )
  if (open.has(addon.id)) unfold(true)
  return make('li', { dataset: { addon: addon.id, off: !addon.isActive } }, make('div', { className: 'glass-row' }, head, isOn), more)
}

/** `first` is the extension that somebody wants to see right away. */
export function fillAddons(signal, first) {
  const open = new Set(first ? [first] : [])
  const list = make('ul', { className: 'glass-list' })
  const suggested = make('ul', { className: 'glass-list' })
  const suggestions = make('section', { className: 'set-group' }, make('h4', {}, text.addon.begin), suggested)
  const show = addons => {
    const known = new Set(addons.map(({ id }) => id))
    const missing = SUGGESTIONS.filter(({ id }) => !known.has(id))
    list.hidden = !addons.length
    list.replaceChildren(...addons.map(addon => addonRow(addon, open)))
    suggestions.hidden = !missing.length
    suggested.replaceChildren(...missing.map(suggestionRow))
  }
  followAddons(show, signal)
  allAddons().then(addons => {
    show(addons)
    if (first) list.querySelector(`[data-addon="${CSS.escape(first)}"]`)?.scrollIntoView()
  })
  return make(
    'div',
    {},
    make('section', { className: 'set-group' }, list),
    suggestions,
    make('p', { className: 'set-more' }, wordButton(text.addon.find, () => openTrustedLinkIn(STORE, 'tab'), { className: 'glass-button primary' })),
  )
}
