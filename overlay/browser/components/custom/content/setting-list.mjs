/* Every setting of the browser, once. The settings window, the box and the undo list all read this.
 *
 * A setting has a `kind` that says how it is drawn, `read()` and `write(value)` for its value, and
 * `prefs`, the engine's own names of it, so that the window notices when something else changes it. One that can
 * fail says what then `failed`.
 * Its words are in setting-texts.mjs under the same id. */

import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  clearSince: 'resource://custom/moving-in.sys.mjs',
  CrashSubmit: 'resource://gre/modules/CrashSubmit.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  Preferences: 'resource://gre/modules/Preferences.sys.mjs',
  Sanitizer: 'resource:///modules/Sanitizer.sys.mjs',
  SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs',
  ZoomUI: 'resource:///modules/ZoomUI.sys.mjs',
})

const { Preferences: prefs } = lazy

const pref = (name, extra) => ({
  prefs: [name],
  read: () => prefs.get(name),
  write: value => prefs.set(name, value),
  reset: () => prefs.reset(name),
  changed: () => prefs.isSet(name),
  ...extra,
})

const onOff = (name, on = true, off = false) =>
  pref(name, {
    kind: 'switch',
    read: () => prefs.get(name) === on,
    write: value => prefs.set(name, value ? on : off),
  })

const cards = (options, rest) => ({ kind: 'cards', options, ...rest })

const ASK = 0
const NEVER = 2
const mayAsk = what => onOff(`permissions.default.${what}`, ASK, NEVER)

const DARK = 'ui.systemUsesDarkTheme'
const COOKIE_ANSWERS = ['cookiebanners.service.mode', 'cookiebanners.service.mode.privateBrowsing']
const STILL = 'ui.prefersReducedMotion'
const REPORTS = 'browser.crashReports.unsubmittedCheck.autoSubmit2'

const HOUR = 60 * 60 * 1000
const FORGET = ['history', 'cookies', 'offlineApps', 'cache', 'formdata', 'downloads', 'sessions']

/** Forgets what happened since `start`, a time in milliseconds, or everything without it. Of that time nothing comes again from
 * another browser either. */
const forget = start =>
  start
    ? lazy.clearSince(start, () => lazy.Sanitizer.sanitize(FORGET, { ignoreTimespan: false, range: [start * 1000, Date.now() * 1000] }))
    : lazy.Sanitizer.sanitize(FORGET, {})

/** The other devices of an account at Mozilla keep the history that they have. */
const hasAccount = () => Boolean(prefs.get('services.sync.username'))

/* ---- Blocking adverts is the work of an extension that people know and trust. */
const BLOCKER = {
  id: 'uBlock0@raymondhill.net',
  address: 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi',
}

async function blockAdverts(value) {
  const blocker = await lazy.AddonManager.getAddonByID(BLOCKER.id)
  if (blocker) return value ? blocker.enable() : blocker.disable()
  if (!value) return undefined
  const install = await lazy.AddonManager.getInstallForURL(BLOCKER.address, { telemetryInfo: { source: 'settings' } })
  return install.install()
}

/* ---- */

export const SECTIONS = [
  { id: 'overview', icon: 'layout-grid' },
  { id: 'look', icon: 'palette' },
  { id: 'start', icon: 'search' },
  { id: 'safety', icon: 'shield-check' },
  { id: 'passwords', icon: 'key-round' },
  { id: 'downloads', icon: 'download' },
  { id: 'sites', icon: 'hand' },
  { id: 'language', icon: 'languages' },
  { id: 'addons', icon: 'puzzle' },
  { id: 'help', icon: 'circle-help' },
  { id: 'advanced', icon: 'wrench' },
]

export const SETTINGS = {
  colours: cards(['auto', 'light', 'dark'], {
    section: 'look',
    icon: 'moon',
    pictures: true,
    prefs: [DARK],
    read: () => (prefs.isSet(DARK) ? (prefs.get(DARK) ? 'dark' : 'light') : 'auto'),
    write: value => (value === 'auto' ? prefs.reset(DARK) : prefs.set(DARK, value === 'dark' ? 1 : 0)),
  }),
  pagesPlace: cards(['side', 'top'], {
    section: 'look',
    icon: 'panel-left',
    pictures: true,
    prefs: ['sidebar.verticalTabs'],
    read: () => (prefs.get('sidebar.verticalTabs') ? 'side' : 'top'),
    write: value => prefs.set('sidebar.verticalTabs', value === 'side'),
  }),
  textSize: {
    section: 'look',
    icon: 'a-large-small',
    kind: 'steps',
    steps: [0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5, 1.7, 2],
    show: value => `${Math.round(value * 100)}%`,
    read: () => lazy.ZoomUI.getGlobalValue(),
    write: value =>
      new Promise((resolve, reject) => {
        Cc['@mozilla.org/content-pref/service;1']
          .getService(Ci.nsIContentPrefService2)
          .setGlobal(FullZoom.name, value, Cu.createLoadContext(), { handleCompletion: resolve, handleError: reject })
      }),
  },
  easy: { section: 'look', icon: 'user-round', ...onOff('custom.easy') },
  names: { section: 'look', icon: 'scan-text', ...onOff('custom.toolbar.names') },
  favouritesBar: { section: 'look', icon: 'star', ...onOff('custom.favourites.bar') },
  glass: { section: 'look', icon: 'app-window', ...onOff('custom.glass') },
  motion: {
    section: 'look',
    icon: 'play',
    kind: 'switch',
    prefs: [STILL],
    read: () => !matchMedia('(prefers-reduced-motion)').matches,
    write: value => prefs.set(STILL, value ? 0 : 1),
    changed: () => prefs.isSet(STILL),
    reset: () => prefs.reset(STILL),
  },

  startWith: cards(['home', 'last'], {
    section: 'start',
    icon: 'power',
    prefs: ['browser.startup.page'],
    read: () => (prefs.get('browser.startup.page') === 3 ? 'last' : 'home'),
    write: value => prefs.set('browser.startup.page', value === 'last' ? 3 : 1),
  }),
  searchEngine: {
    section: 'start',
    icon: 'search',
    kind: 'cards',
    async read() {
      return (await lazy.SearchService.getDefault()).name
    },
    async write(name) {
      const engine = (await lazy.SearchService.getVisibleEngines()).find(one => one.name === name)
      await lazy.SearchService.setDefault(engine, lazy.SearchService.CHANGE_REASON.USER)
    },
    async options() {
      const engines = await lazy.SearchService.getVisibleEngines()
      return Promise.all(engines.map(async engine => ({ value: engine.name, title: engine.name, image: await engine.getIconURL(32) })))
    },
  },
  suggestions: { section: 'start', icon: 'list-filter', ...onOff('browser.search.suggest.enabled') },

  adverts: {
    section: 'safety',
    icon: 'shield',
    kind: 'switch',
    slow: true,
    read: async () => Boolean((await lazy.AddonManager.getAddonByID(BLOCKER.id))?.isActive),
    write: blockAdverts,
    failed: () => say(text.guide.advertsFailed, { picture: 'triangle-alert' }),
  },
  tracking: cards(['standard', 'strict'], {
    section: 'safety',
    icon: 'eye-off',
    ...pref('browser.contentblocking.category'),
    read: () => (prefs.get('browser.contentblocking.category') === 'strict' ? 'strict' : 'standard'),
  }),
  cookies: {
    section: 'safety',
    icon: 'cookie',
    kind: 'switch',
    prefs: COOKIE_ANSWERS,
    read: () => COOKIE_ANSWERS.every(name => prefs.get(name)),
    write: value => COOKIE_ANSWERS.forEach(name => prefs.set(name, value ? 1 : 0)),
  },
  httpsOnly: { section: 'safety', icon: 'lock', ...onOff('dom.security.https_only_mode') },
  forget: {
    section: 'safety',
    icon: 'trash-2',
    kind: 'actions',
    sure: true,
    actions: {
      hour: () => forget(Date.now() - HOUR),
      today: () => forget(new Date().setHours(0, 0, 0, 0)),
      everything: () => forget(),
    },
    hasMore: hasAccount,
  },
  forgetOnClose: { section: 'safety', icon: 'log-out', ...onOff('privacy.sanitize.sanitizeOnShutdown'), hasMore: hasAccount },

  savePasswords: { section: 'passwords', icon: 'key-round', ...onOff('signon.rememberSignons') },
  fillPasswords: { section: 'passwords', icon: 'keyboard', ...onOff('signon.autofillForms') },
  savedDetails: {
    section: 'passwords',
    icon: 'map-pin',
    kind: 'actions',
    // The windows for them stand at these names of the engine (saved-details.mjs).
    actions: {
      addresses: () => openPreferences('privacy-address-autofill'),
      cards: () => openPreferences('privacy-payment-methods-autofill'),
    },
  },

  downloadFolder: {
    section: 'downloads',
    icon: 'folder-open',
    kind: 'folder',
    prefs: ['browser.download.dir', 'browser.download.folderList'],
    read: () => lazy.Downloads.getPreferredDownloadsDirectory(),
    write(path) {
      prefs.set('browser.download.dir', path)
      prefs.set('browser.download.folderList', 2)
    },
  },
  askWhere: { section: 'downloads', icon: 'circle-help', ...onOff('browser.download.useDownloadDir', false, true) },

  askNotifications: { section: 'sites', icon: 'bell', ...mayAsk('desktop-notification') },
  askLocation: { section: 'sites', icon: 'map-pin', ...mayAsk('geo') },
  askCamera: { section: 'sites', icon: 'video', ...mayAsk('camera') },
  askMicrophone: { section: 'sites', icon: 'mic', ...mayAsk('microphone') },
  autoplay: cards(['silent', 'sound', 'never'], {
    section: 'sites',
    icon: 'play',
    prefs: ['media.autoplay.default'],
    read: () => ['sound', 'silent', null, null, null, 'never'][prefs.get('media.autoplay.default')] ?? 'silent',
    write: value => prefs.set('media.autoplay.default', { sound: 0, silent: 1, never: 5 }[value]),
  }),
  filmButton: { section: 'sites', icon: 'picture-in-picture-2', ...onOff('media.videocontrols.picture-in-picture.video-toggle.enabled') },

  language: cards(['el', 'en'], {
    section: 'language',
    icon: 'languages',
    restart: true,
    prefs: ['intl.locale.requested'],
    read: () => (Services.locale.requestedLocale.startsWith('el') ? 'el' : 'en'),
    write(value) {
      Services.locale.requestedLocales = value === 'el' ? ['el', 'en-US'] : ['en-US']
    },
  }),
  offerTranslation: { section: 'language', icon: 'globe', ...onOff('browser.translations.automaticallyPopup') },
  spelling: { section: 'language', icon: 'check', ...onOff('layout.spellcheckDefault', 1, 0) },

  crashReports: {
    section: 'help',
    icon: 'bug',
    ...onOff(REPORTS),
    async write(isWanted) {
      // What happened while somebody did not want this is not told afterwards either.
      if (isWanted && !prefs.get(REPORTS) && prefs.get('custom.crashes.asked')) for (const id of await lazy.CrashSubmit.pendingIDs(new Date(0))) await lazy.CrashSubmit.ignore(id)
      prefs.set(REPORTS, isWanted)
    },
  },

  hardware: { section: 'advanced', icon: 'cpu', restart: true, ...onOff('layers.acceleration.disabled', false, true) },
  engine: {
    section: 'advanced',
    icon: 'wrench',
    kind: 'actions',
    actions: { open: () => openTrustedLinkIn('about:config', 'tab') },
  },
}

for (const [id, setting] of Object.entries(SETTINGS)) setting.id = id

/* ---- What was changed lately, so that every change can be taken back. */

const LOG = 'custom.settings.changes'
const KEPT = 12

export function recentChanges() {
  try {
    return JSON.parse(prefs.get(LOG, '[]')).filter(({ id }) => SETTINGS[id])
  } catch {
    return []
  }
}

const keep = changes => prefs.set(LOG, JSON.stringify(changes.slice(0, KEPT)))

/** Changes a setting and remembers how it was. */
export async function change(setting, value) {
  const before = await setting.read()
  await setting.write(value)
  if (before === value) return
  const others = recentChanges().filter(({ id }) => id !== setting.id)
  const first = recentChanges().find(({ id }) => id === setting.id)
  // Back to where it started: there is nothing left to take back.
  if (first?.before === value) keep(others)
  else keep([{ id: setting.id, before: first ? first.before : before, after: value, when: Date.now() }, ...others])
}

export async function takeBack(id) {
  const found = recentChanges().find(one => one.id === id)
  if (!found) return
  await SETTINGS[id].write(found.before)
  keep(recentChanges().filter(one => one.id !== id))
}
