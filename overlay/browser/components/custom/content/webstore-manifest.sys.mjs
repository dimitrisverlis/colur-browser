/* The manifest of an extension for Chrome, in the words of this engine. Only in memory and each time it is read: the
 * package itself stays as it is. Most of this is about values that Chrome takes and for which the engine would refuse
 * the whole extension. What the engine merely does not know, it leaves out by itself.
 *
 * The manifest as its maker wrote it goes along as `webstore`, for the functions that we add (webstore-bridge.js). */

import { WebstorePackage } from './webstore-package.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs' })

const OWN_PAGES = 'chrome-extension://'
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isWeb = address => typeof address === 'string' && /^https?:\/\//.test(address)

/** Only entries that pass. Without any left the whole key goes, because an empty list is refused as well. */
function keep(owner, key, passes) {
  if (!Array.isArray(owner?.[key])) return
  owner[key] = owner[key].filter(passes)
  if (!owner[key].length) delete owner[key]
}

/** Pictures by size: only sizes that are numbers, and only names that are not empty. */
function mendPictures(owner, key) {
  const pictures = owner?.[key]
  if (isObject(pictures)) owner[key] = Object.fromEntries(Object.entries(pictures).filter(([size, file]) => /^[1-9]\d*$/.test(size) && file))
  if (!pictures || (isObject(pictures) && !Object.keys(owner[key]).length)) delete owner?.[key]
}

/** The background is a page here that nobody sees. A script written as a worker runs in it (webstore-scripts.sys.mjs). */
function background({ background }) {
  const worker = background?.service_worker
  if (!worker) return background
  return { scripts: [worker], ...(background.type ? { type: background.type } : {}) }
}

/** The panel at the side. The engine wants one page for it. Which one it really is, the extension says later. */
function sidebar({ side_panel: panel, permissions = [], action, name }) {
  if (!panel?.default_path && !permissions.includes('sidePanel')) return null
  return {
    default_panel: panel?.default_path || '_generated_background_page.html',
    default_title: action?.default_title || name,
    ...(action?.default_icon ? { default_icon: action.default_icon } : {}),
    open_at_install: false,
  }
}

/** What its own pages may load. For those that say nothing Chrome's words count. With the engine's own, every address that
 * begins with http:// or ws:// would turn into the safe kind, and programs on this computer know only the plain one. The
 * small pictures of websites come under Chrome's word (webstore-addresses.sys.mjs). */
function rules({ content_security_policy: own }) {
  const pages = own?.extension_pages ?? "script-src 'self'; object-src 'self'"
  return { ...own, extension_pages: pages.replace(/\bimg-src [^;]*'self'/, '$& chrome-extension:') }
}

function mendKeys(commands) {
  for (const command of Object.values(commands ?? {})) {
    if (typeof command.suggested_key === 'string') command.suggested_key = { default: command.suggested_key }
    for (const [system, keys] of Object.entries(command.suggested_key ?? {})) {
      const isRight = typeof keys === 'string' && lazy.ShortcutUtils.validate(keys, { extensionManifest: true }) === lazy.ShortcutUtils.IS_VALID
      if (!isRight) delete command.suggested_key[system]
    }
  }
}

function mendSearch(settings, name) {
  const search = settings?.search_provider
  if (!search) return
  search.name ||= name
  // The engine wants a picture out of the package.
  if (isWeb(search.favicon_url)) delete search.favicon_url
  if (!search.search_url) delete settings.search_provider
}

/** Websites on any port. Here that is so without saying it, and the engine refuses the star. A certain port stays, and such a
 * pattern fits no page: without the port the extension would reach more than its maker asked for. */
function mendPatterns(owner, key) {
  if (Array.isArray(owner[key])) owner[key] = owner[key].map(pattern => pattern.replace(/^([^/]+\/\/[^/]+):\*\//, '$1/'))
}

/** Which files web pages and other extensions may see. */
function mendFiles(manifest) {
  keep(manifest, 'web_accessible_resources', entry => {
    if (!isObject(entry)) return true
    mendPatterns(entry, 'matches')
    const matches = entry.matches ?? []
    const others = [...(entry.extension_ids ?? []), ...matches.filter(match => match.startsWith(OWN_PAGES)).map(match => match.slice(OWN_PAGES.length).split('/')[0])]
    entry.matches = matches.filter(match => !match.startsWith(OWN_PAGES))
    entry.extension_ids = [...new Set(others)].filter(id => id === '*' || WebstorePackage.NAME.test(id)).map(id => (id === '*' ? id : WebstorePackage.idOf(id)))
    for (const key of ['matches', 'extension_ids']) if (!entry[key].length) delete entry[key]
    return entry.matches || entry.extension_ids
  })
}

function mendScripts(manifest) {
  keep(manifest, 'content_scripts', script => {
    for (const key of ['matches', 'exclude_matches']) {
      mendPatterns(script, key)
      // Pages of Chrome itself and of other extensions do not exist here.
      keep(script, key, match => !/^chrome(-extension)?:/.test(match))
    }
    return script.matches
  })
}

/** What a person has to allow on its own: scripts that people write themselves, and to use pages in the place of the person. Whoever adds an
 * extension from the store is asked for the second one right away (webstore.sys.mjs). */
const LATER = ['debugger', 'userScripts']

/** Chrome's own words for places and permissions that the engine has under another name. */
function mendPermissions(manifest) {
  for (const key of ['host_permissions', 'optional_host_permissions']) mendPatterns(manifest, key)
  // To change the connection in Chrome's way does not work here, and the question says so (webstore.sys.mjs). So nothing gets
  // it in the engine's way either: nobody would have been asked.
  for (const key of ['permissions', 'optional_permissions']) keep(manifest, key, name => name !== 'proxy')
  const { permissions } = manifest
  if (!Array.isArray(permissions)) return
  const later = permissions.filter(name => LATER.includes(name))
  if (!later.length) return
  manifest.permissions = permissions.filter(name => !LATER.includes(name))
  manifest.optional_permissions = [...new Set([...(manifest.optional_permissions ?? []), ...later])]
}

/** `chrome` is what stands in the package. */
function understood(chrome) {
  const manifest = structuredClone(chrome)
  // What a package says about itself for this kind of browser does not count. Its id comes from its proof.
  delete manifest.browser_specific_settings
  delete manifest.applications

  manifest.background = background(manifest)
  if (!manifest.background) delete manifest.background
  const panel = sidebar(manifest)
  if (panel) manifest.sidebar_action = panel
  manifest.content_security_policy = rules(manifest)

  mendPermissions(manifest)
  mendScripts(manifest)
  mendFiles(manifest)
  mendKeys(manifest.commands)
  mendSearch(manifest.chrome_settings_overrides, manifest.name)
  mendPictures(manifest, 'icons')
  for (const place of [manifest.action, manifest.sidebar_action]) mendPictures(place, 'default_icon')

  // It works in private windows or it does not. Twice at the same time is not possible here.
  if (manifest.incognito === 'split') manifest.incognito = 'spanning'
  // Only the new page can be replaced.
  for (const page of ['history', 'bookmarks']) delete manifest.chrome_url_overrides?.[page]
  if (!manifest.options_ui?.page) delete manifest.options_ui
  if (!isWeb(manifest.homepage_url)) delete manifest.homepage_url
  if (manifest.omnibox) manifest.omnibox.keyword = manifest.omnibox.keyword?.replaceAll(' ', '') || delete manifest.omnibox
  keep(manifest.declarative_net_request, 'rule_resources', () => true)
  if (!manifest.declarative_net_request?.rule_resources) delete manifest.declarative_net_request

  manifest.webstore = chrome
  return manifest
}

/* ---- Rules for requests: those in the lists of the package (ExtensionDNRStore), and those that an extension adds while it
 * runs (webstore-bridge.js) */

/** Conditions that the engine does not know, and would leave out. Such a rule would stop far more than its maker meant, for
 * example the script with which people pay. So the whole rule stays out. */
const UNKNOWN = ['responseHeaders', 'excludedResponseHeaders', 'topDomains', 'excludedTopDomains']
/** Kinds of requests that do not exist here. */
const NOWHERE = ['webbundle', 'webtransport']
const HOSTS = ['initiatorDomains', 'excludedInitiatorDomains', 'requestDomains', 'excludedRequestDomains']

/** To the engine the address of a web socket begins with https://. So a rule that names ws:// or wss:// would never fit one, and with the other word
 * it would also fit pages. Such a rule is meant for sockets alone. */
const SOCKET = /\bws(?=s?\??:\\?\/\\?\/)/
const SOCKETS = 'websocket'
function mendSocket(condition) {
  const key = ['regexFilter', 'urlFilter'].find(name => SOCKET.test(condition[name] ?? ''))
  if (!key) return condition
  const { excludedResourceTypes: not = [], resourceTypes: only = [SOCKETS], ...rest } = condition
  const resourceTypes = only.filter(kind => kind === SOCKETS && !not.includes(kind))
  return { ...rest, [key]: condition[key].replace(new RegExp(SOCKET, 'g'), 'http'), resourceTypes }
}

function mendRule(rule) {
  // The first two are Chrome's older words.
  const { domains, excludedDomains, ...theirs } = rule?.condition ?? {}
  const condition = mendSocket(theirs)
  if (UNKNOWN.some(name => condition[name])) return []
  if (domains) condition.initiatorDomains = domains
  if (excludedDomains) condition.excludedInitiatorDomains = excludedDomains
  // The engine wants such an address as it stands in a link: [::1].
  for (const key of HOSTS) if (condition[key]) condition[key] = condition[key].map(host => (/^[^[]*:/.test(host) ? `[${host}]` : host))
  for (const key of ['resourceTypes', 'excludedResourceTypes']) if (condition[key]) condition[key] = condition[key].filter(kind => !NOWHERE.includes(kind))
  // It was only meant for those.
  if (condition.resourceTypes && !condition.resourceTypes.length) return []
  return [{ ...rule, condition }]
}
const mendRules = rules => rules.flatMap(mendRule)

export const WebstoreManifest = { mendRules, understood }
