/* Extensions in the settings: what each of them is, what it may do, and the switches for that. */

import { has } from './features.mjs'
import { allAddons, allowPrivately, doubtAbout, followAddons, isAllowedPrivately, openOptions, pictureOf, PLACES, problemOf, removeAddon, SUGGESTIONS } from './addons.mjs'
import { suggestionRow } from './addons-button.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { extensionWords, openExtensions } from './moving-extensions.mjs'
import { keyRows } from './setting-keys.mjs'
import { about, switchRow } from './setting-rows.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  Extension: 'resource://gre/modules/Extension.sys.mjs',
  ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
  ExtensionsUI: 'resource:///modules/ExtensionsUI.sys.mjs',
  lacksOf: 'resource://custom/webstore.sys.mjs',
  pageOf: 'resource://custom/webstore.sys.mjs',
})

const NONE = { permissions: [], origins: [], data_collection: [] }

const hostOf = pattern => /:\/\/(?:\*\.)?([^/]*)/.exec(pattern)?.[1]

/** What it may do anyway, as sentences. What the person can decide, as { kind, names, sentence, isGiven }, and which of that
 * is about all sites or about one. And several single sites, where the sentence is only the name: some extensions have
 * hundreds of them, and the same one in several ways. */
async function permissionsOf(addon) {
  const { Extension, ExtensionPermissions } = lazy
  const required = { ...NONE, ...addon.userPermissions }
  const granted = await ExtensionPermissions.get(addon.id)
  // It can ask for single sites as well. Those that were allowed are only written there.
  const origins = [...new Set([...(addon.optionalOriginsNormalized ?? []), ...granted.origins])].filter(origin => !required.origins.includes(origin))
  const { every = [], single = [] } = Object.groupBy(origins, origin => (Extension.isAllSitesPermission(origin) ? 'every' : 'single'))
  const words = Extension.formatPermissionStrings({ permissions: required, optionalPermissions: { ...NONE, ...addon.optionalPermissions, origins: every } }, { fullDomainsList: true })
  const { dataCollectionPermissions: sends } = words

  const given = new Set(Object.values(granted).flat())
  const isGiven = names => names.some(name => given.has(name))
  // What has the same words is the same for people.
  const choices = (kind, all, sentenceOf) => Object.entries(Object.groupBy(all, sentenceOf)).map(([sentence, names]) => ({ kind, names, sentence, isGiven: isGiven(names) }))
  const optional = (kind, sentences = {}) => choices(kind, Object.keys(sentences), name => sentences[name])

  // Several sites that it always has stand in the list with the others.
  const { domainsSet: fixed = new Set(), msgIdIndex: at } = words.fullDomainsList ?? {}
  if (fixed.size) words.msgs.splice(at, 1)
  const always = [...new Set([...words.msgs, ...(sends?.msg && !sends.hasNone ? [sends.msg] : [])])]
  const isEverywhere = required.origins.some(origin => Extension.isAllSitesPermission(origin))
  const sites = isEverywhere ? [] : [...Array.from(fixed, sentence => ({ sentence })), ...choices('origins', single.filter(hostOf), hostOf)]
  const only = sites.length === 1 ? sites.map(site => ({ ...site, about: 'one', sentence: text.addon.may['one-domain']({ domain: site.sentence }) })) : []
  return {
    always,
    optional: [
      ...optional('permissions', words.optionalPermissions).filter(({ sentence }) => !always.includes(sentence)),
      ...optional('origins', words.optionalOrigins).map(choice => ({ ...choice, about: 'all', isGiven: isGiven(every) })),
      ...only,
      ...optional('data_collection', words.optionalDataCollectionPermissions),
    ],
    sites: only.length ? [] : sites.sort((a, b) => a.sentence.localeCompare(b.sentence)),
  }
}

function setPermission(addon, { kind, names }, yes) {
  // The engine writes into what it is given.
  const change = lazy.ExtensionPermissions.normalizeOptional(structuredClone({ ...NONE, [kind]: names }), addon.optionalPermissions)
  return lazy.ExtensionPermissions[yes ? 'add' : 'remove'](addon.id, change, WebExtensionPolicy.getByID(addon.id)?.extension)
}

const switchFor = (parts, value, set) => {
  const { element, show } = switchRow(parts, set)
  show(value)
  return element
}

/** Whether the engine may bring in new versions by itself. */
function updatesRow(addon) {
  const { AUTOUPDATE_DEFAULT, AUTOUPDATE_DISABLE } = lazy.AddonManager
  const set = yes => (addon.applyBackgroundUpdates = yes ? AUTOUPDATE_DEFAULT : AUTOUPDATE_DISABLE)
  return switchFor(about('refresh-cw', text.webstore.updates, text.webstore.updatesHint), lazy.AddonManager.shouldAutoUpdate(addon), set)
}

/** The sites where it may work, folded away. Those that it always has need no switch. */
const siteList = (addon, sites) =>
  make(
    'details',
    { className: 'set-panel', dataset: { sites: 'many' } },
    make('summary', { className: 'set-row' }, about('globe', text.addon.sites), icon('chevron-down')),
    make(
      'div',
      {},
      ...sites.map(site => {
        const name = make('span', { className: 'set-about' }, site.sentence)
        return site.kind ? switchFor(name, site.isGiven, yes => setPermission(addon, site, yes)) : make('div', { className: 'set-row' }, name)
      }),
    ),
  )

/** Which version it is, and what one can do with it. */
function footer(addon) {
  // The last address comes from the extension itself and can be anything.
  const page = [lazy.pageOf(addon), addon.amoListingURL, addon.homepageURL].find(address => /^https?:/.test(address))
  return make(
    'footer',
    {},
    make('span', { className: 'glass-note' }, [`${text.version} ${addon.version}`, addon.creator?.name].filter(Boolean).join('  ·  ')),
    make(
      'span',
      { className: 'set-actions' },
      page ? wordButton(text.addon.page, () => openWebLinkIn(page, 'tab')) : null,
      addon.optionsURL ? wordButton(text.addon.options, () => openOptions(addon)) : null,
      wordButton(text.addon.remove, () => removeAddon(addon)),
    ),
  )
}

/** Everything about one of them, for whoever wants to know. Of one that cannot be switched on it does not matter what it
 * could do. */
async function details(addon) {
  if (problemOf(addon)) return [footer(addon)]
  const [{ always, optional, sites }, privately, keys] = await Promise.all([permissionsOf(addon), isAllowedPrivately(addon), keyRows(addon)])
  const canChoose = addon.permissions & lazy.AddonManager.PERM_CAN_CHANGE_PRIVATEBROWSING_ACCESS
  const inStore = lazy.pageOf(addon)
  const lacks = lazy.lacksOf(addon.id)
  const choose = choice => {
    const element = switchFor(about('hand', choice.sentence), choice.isGiven, yes => setPermission(addon, choice, yes))
    // While the switch for all sites is on, the single ones are not shown (addons.css).
    if (choice.about) element.dataset.sites = choice.about
    return element
  }
  return [
    make('h5', {}, always.length || optional.length || sites.length ? text.addon.can : text.addon.canNothing),
    always.length ? make('ul', {}, ...always.map(sentence => make('li', {}, icon('check'), sentence))) : null,
    lacks.length ? make('h5', {}, text.webstore.lacks.title) : null,
    lacks.length ? make('ul', { className: 'addon-lacks' }, ...lacks.map(name => make('li', {}, icon('x'), text.webstore.lacks[name]))) : null,
    make(
      'div',
      { className: 'set-panel' },
      ...optional.map(choose),
      canChoose ? switchFor(about('eye-off', text.addon.privately, text.addon.privatelyHint), privately, yes => allowPrivately(addon, yes)) : null,
      inStore ? updatesRow(addon) : null,
    ),
    keys.length ? make('h5', {}, text.addon.keys.title) : null,
    keys.length ? make('div', { className: 'set-panel' }, ...keys) : null,
    footer(addon),
    sites.length ? siteList(addon, sites) : null,
  ]
}

/** `open` remembers which of them are unfolded, because the list is made anew whenever something changes. */
function addonRow(addon, open) {
  const problem = problemOf(addon)
  const why = problem ?? doubtAbout(addon)
  const more = make('div', { className: 'addon-more', hidden: true })
  const head = make(
    'button',
    { type: 'button', className: 'glass-page addon', 'aria-expanded': 'false', on: { click: () => unfold(more.hidden) } },
    make('img', { src: pictureOf(addon), alt: '', width: 32, height: 32 }),
    make('span', { className: 'glass-title' }, addon.name),
    make('span', { className: 'glass-note', dataset: why && { tone: problem ? 'red' : 'amber' } }, why ?? addon.description ?? ''),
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

/** Where there are more of them. */
function placeRow([id, address]) {
  const [name, words] = text.webstore.places[id]
  return make('div', { className: 'set-row' }, about('search', name, words), wordButton(text.open, () => openTrustedLinkIn(address, 'tab'), { 'aria-label': `${text.open}: ${name}` }))
}

/** A list with a title, which is not there while it is empty. */
function listOf(title) {
  const list = make('ul', { className: 'glass-list' })
  const element = make('section', { className: 'set-group', hidden: true }, title ? make('h4', {}, title) : null, list)
  const show = rows => {
    element.hidden = !rows.length
    list.replaceChildren(...rows)
  }
  return { element, show }
}

/** `first` is the extension that somebody wants to see right away. */
export function fillAddons(signal, first) {
  const open = new Set(first ? [first] : [])
  const usual = listOf()
  const fromStore = listOf(text.webstore.listed)
  const suggested = listOf(text.addon.begin)
  const show = addons => {
    const known = new Set(addons.map(({ id }) => id))
    const { store = [], others = [] } = Object.groupBy(addons, addon => (lazy.pageOf(addon) ? 'store' : 'others'))
    usual.show(others.map(addon => addonRow(addon, open)))
    fromStore.show(store.map(addon => addonRow(addon, open)))
    suggested.show(SUGGESTIONS.filter(() => has('proposals')).filter(({ id }) => !known.has(id)).map(suggestionRow))
  }
  const all = make(
    'div',
    { className: 'addon-lists' },
    usual.element,
    fromStore.element,
    suggested.element,
    make(
      'section',
      { className: 'set-group' },
      make('h4', {}, text.addon.find),
      make(
        'div',
        { className: 'set-panel' },
        make('div', { className: 'set-row' }, about('folder-open', extensionWords.title, extensionWords.about), wordButton(text.open, () => openExtensions(), { 'aria-label': `${text.open}: ${extensionWords.title}` })),
        ...Object.entries(PLACES).map(placeRow),
      ),
    ),
  )
  followAddons(show, signal)
  allAddons().then(addons => {
    show(addons)
    if (first) all.querySelector(`[data-addon="${CSS.escape(first)}"]`)?.scrollIntoView()
  })
  return all
}
