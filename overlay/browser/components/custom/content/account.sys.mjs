/* The account at Mozilla, who make our engine. Whoever has Firefox on their phone or on another computer can have the same favourites,
 * history, passwords and addresses on all of them, and see the pages that are open there. The engine does all of that work
 * (services/fxaccounts, services/sync), and this is the only place that talks with those parts. Less travels than with Firefox: no
 * settings, no extensions and no cards (services.sync.registerEngines in firefox-branding.js), and what somebody turns off here is
 * never deleted at Mozilla (patches/account.patch).
 *
 * As long as nobody signs in nothing of it runs, and Mozilla hears nothing. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  EnsureFxAccountsWebChannel: 'resource://gre/modules/FxAccountsWebChannel.sys.mjs',
  FxAccounts: 'resource://gre/modules/FxAccounts.sys.mjs',
  FxAccountsWebChannelHelpers: 'resource://gre/modules/FxAccountsWebChannel.sys.mjs',
  others: 'resource://custom/people.sys.mjs',
  SyncDisconnect: 'resource://services-sync/SyncDisconnect.sys.mjs',
  SyncedTabs: 'resource://services-sync/SyncedTabs.sys.mjs',
  UIState: 'resource://services-sync/UIState.sys.mjs',
  Weave: 'resource://services-sync/main.sys.mjs',
})
ChromeUtils.defineLazyGetter(lazy, 'account', () => ChromeUtils.importESModule('resource://gre/modules/FxAccounts.sys.mjs').getFxAccountsSingleton())

const { obs, prefs } = Services

/** Whoever shows something of it hears here that it has changed. */
export const CHANGED = 'custom-account'
const tell = () => obs.notifyObservers(null, CHANGED)

/** What somebody has to hear, whichever window they are in: { what, … }. `arrived` are the `pages` that came `from` another device, `again`
 * that Mozilla wants them to sign in again, `gone` that this browser was signed out from elsewhere, `joined` the `name` of a new device,
 * and `asks` that somebody wants to sign in, with the `address` of the page about it. */
export const NEWS = 'custom-account-news'
const tellAll = what => obs.notifyObservers({ wrappedJSObject: what }, NEWS)

/** The question before the things of two accounts, or of two people here, come together: { mail, person, answer }. `person` is who has
 * this account here already, if anybody has, and `answer` hears whether to go on. */
export const ASKS = 'custom-account-asks'

const { profileDir } = PathUtils
const SIGNED_IN = 'signedInUser.json'
/** What the engine keeps about whoever is signed in. After they have signed out there is nothing in it. */
const accountIn = async folder => (await IOUtils.readJSON(PathUtils.join(folder, SIGNED_IN)).catch(() => null))?.accountData ?? null
const hasAccount = async () => prefs.getStringPref('services.sync.username', '') !== '' || Boolean(await accountIn(profileDir))

/* ---- What travels. Everybody chooses that for this computer alone. The engine has switches of its own for it, but those count for all
 * devices of an account, and turning one off deletes there what was already in the account. So whatever is not wanted here is a thing that
 * this browser does not know of at all. */

/** The engine's names for each kind: in its list of parts → [as a part, its file and its name there]. */
const KINDS = {
  favourites: { Bookmarks: ['bookmarks', 'bookmarks.sys.mjs', 'BookmarksEngine'] },
  history: { History: ['history', 'history.sys.mjs', 'HistoryEngine'], Form: ['forms', 'forms.sys.mjs', 'FormEngine'] },
  passwords: { Password: ['passwords', 'passwords.sys.mjs', 'PasswordEngine'] },
  addresses: { Addresses: ['addresses', 'resource://autofill/FormAutofillSync.sys.mjs', 'AddressesEngine'] },
  pages: { Tab: ['tabs', 'tabs.sys.mjs', 'TabEngine'] },
}
export const kinds = Object.keys(KINDS)

/** Those that somebody has turned off here. */
const WITHOUT = 'custom.account.without'
const withoutNow = () => prefs.getStringPref(WITHOUT, '').split(',').filter(kind => kind in KINDS)

/** Has to be there before the engine makes its list, which it does once at the start. */
function setKinds() {
  const without = withoutNow()
  const parts = kinds.filter(kind => !without.includes(kind)).flatMap(kind => Object.keys(KINDS[kind]))
  prefs.getDefaultBranch('').setStringPref('services.sync.registerEngines', parts.join())
  // The box asks for the pages of other devices too, and needs that part for it.
  prefs.getDefaultBranch('').setBoolPref('browser.urlbar.suggest.remotetab', !without.includes('pages'))
}

/** Turns one kind on or off, for this computer. */
export async function choose(kind, isWanted) {
  prefs.setStringPref(WITHOUT, [...withoutNow().filter(one => one !== kind), ...(isWanted ? [] : [kind])].join())
  setKinds()
  if (!(await hasAccount())) return
  const { Service } = lazy.Weave
  await Service.promiseInitialized
  const { engineManager } = Service
  for (const [part, file, name] of Object.values(KINDS[kind])) {
    const known = engineManager.get(part)
    if (isWanted && !known) {
      await engineManager.register(ChromeUtils.importESModule(file.includes(':') ? file : `resource://services-sync/engines/${file}`)[name])
      const engine = engineManager.get(part)
      // An account that has never heard of it would turn it off again.
      prefs.setBoolPref(`services.sync.engineStatusChanged.${engine.prefName}`, true)
      engine.enabled = true
      // Nobody has noted what changed meanwhile, so both sides are compared.
      await engine.resetClient()
      engine._tracker.start()
    } else if (!isWanted && known) {
      // What was open here would stand on the other devices for weeks.
      if (part === 'tabs') await known.removeClientData().catch(console.error)
      await engineManager.unregister(part)
    }
  }
  tell()
}

/* ---- What our windows ask */

const KIND_OF = { mobile: 'phone', phone: 'phone', tablet: 'tablet', desktop: 'computer' }

/** The engine looks for itself only a little later. Every look tells everybody that something may have changed, so only the first one is ours. */
let looked = null
async function stateNow() {
  await (looked ??= lazy.UIState.refresh())
  return lazy.UIState.get()
}

/** { kind, mail, last, isWorking, name, devices, without }: `off`, `unfinished` as long as somebody has not done everything on Mozilla's page,
 * `again` when they have to sign in once more, or `on`. `last` is when something came or went, `name` what the other devices call this
 * computer, and `devices` are the others: { id, name, kind, seen, canReceive }. */
export async function accountState() {
  if (!(await hasAccount())) return { kind: 'off', without: withoutNow() }
  wake()
  const { UIState } = lazy
  const { status, syncEnabled, email: mail, syncing: isWorking, lastSync: last } = await stateNow()
  const kind = { [UIState.STATUS_NOT_CONFIGURED]: 'off', [UIState.STATUS_NOT_VERIFIED]: 'unfinished', [UIState.STATUS_LOGIN_FAILED]: 'again' }[status] ?? (syncEnabled ? 'on' : 'unfinished')
  if (kind !== 'on') return { kind, mail, without: withoutNow() }
  const { device, commands } = lazy.account
  const devices = (device.recentDeviceList ?? [])
    .filter(({ isCurrentDevice }) => !isCurrentDevice)
    .map(one => ({ id: one.id, name: one.name, kind: KIND_OF[one.type] ?? '', seen: one.lastAccessTime, canReceive: Boolean(commands.sendTab.isDeviceCompatible(one)) }))
    .sort((a, b) => b.seen - a.seen)
  return { kind, mail, last: last ? last.getTime() : null, isWorking: Boolean(isWorking), name: device.getLocalName(), devices, without: withoutNow() }
}

/** What is open on the other devices, as follow.sys.mjs gives it: { id, name, kind, seen, pages: [{ address, title, when }], browser }. */
export async function pagesThere() {
  if (!(await hasAccount()) || withoutNow().includes('pages')) return []
  wake()
  await lazy.Weave.Service.promiseInitialized
  if (!lazy.Weave.Service.engineManager.get('tabs')) return []
  const all = await lazy.SyncedTabs.getTabClients()
  return all.map(({ id, name, clientType, lastModified, tabs }) => ({
    id: `mozilla/${id}`,
    name,
    kind: KIND_OF[clientType] ?? '',
    seen: lastModified,
    pages: tabs.map(({ url, title, lastUsed }) => ({ address: url, title: title === url ? '' : title, when: lastUsed * 1000 })).sort((a, b) => b.when - a.when),
    browser: 'Firefox',
  }))
}

/** Looks now, instead of in a few minutes. */
export async function lookNow() {
  const { Service, Status } = lazy.Weave
  await Service.promiseInitialized
  await Promise.all([Service.sync({ why: 'user' }), lazy.account.device.refreshDeviceList({ ignoreCached: true })])
  await lazy.account.commands.pollDeviceCommands()
  if (Status.service !== 'success.status_ok') throw new Error(`Mozilla: ${Status.service}`)
}

/** Sends these pages, { address, title }, to the device with this id. */
export async function send(id, pages) {
  const { device, commands } = lazy.account
  const to = device.recentDeviceList?.filter(one => one.id === id) ?? []
  if (!to.length) throw new Error('This device is not there any more')
  // Whoever has a password for all passwords is asked for it first: the key for sending lies among them.
  if (!Services.logins.isLoggedIn) Cc['@mozilla.org/login-manager/crypto/SDR;1'].getService(Ci.nsILoginManagerCrypto).encrypt('open')
  for (const { address, title } of pages) {
    const { failed } = await commands.sendTab.send(to, { url: address, title, private: false })
    if (failed.length) throw failed[0].error
  }
}

/** What the other devices call this computer. */
export const rename = name => lazy.account.device.setLocalName(name)

/** Firefox would tell everybody the name of the person in Windows, and that of the computer. The engine forgets a name that somebody has
 * chosen whenever they sign in, so this is the one that it finds without any. */
function nameThis() {
  const brand = Services.strings.createBundle('chrome://branding/locale/brand.properties').GetStringFromName('brandShortName')
  const mine = prefs.getStringPref('custom.person.name', '')
  prefs.getDefaultBranch('').setStringPref('identity.fxaccounts.account.device.name', [brand, mine].filter(Boolean).join(', '))
}

/* ---- Beginning and ending */

/** The address of Mozilla's page on which somebody signs in, also once more. What happens there comes back by itself. */
export async function signInAddress() {
  wake()
  if (!(await lazy.FxAccounts.canConnectAccount())) throw new Error('The passwords are locked')
  return lazy.FxAccounts.config.promiseConnectAccountURI('preferences')
}

/** Where Mozilla shows the account itself: its password, the devices, and how it is closed. */
export const manageAddress = () => lazy.FxAccounts.config.promiseManageURI('preferences')

/** Only a page of Mozilla itself may be opened from what it sends. */
export const isOfAccount = address => URL.parse(address)?.origin === new URL(prefs.getStringPref('identity.fxaccounts.remote.root')).origin

/** Ends it on this computer. What came stays, and in the account everything is as it was. A look that is just going on ends first. */
export async function signOut() {
  await lazy.SyncDisconnect.disconnect(false)
  tell()
}

/** Who else here has this account in their own browser (people.sys.mjs), or nobody. */
async function whoHas(uid) {
  for (const { name, folder } of uid ? lazy.others() : []) if ((await accountIn(folder))?.uid === uid) return name
  return ''
}

/** What the page of Mozilla may ask for, and where Firefox would open windows of its own (FxAccountsWebChannel.sys.mjs). */
function replaceHelpers() {
  const { prototype: helpers } = lazy.FxAccountsWebChannelHelpers
  const { _getCapabilities: capabilities } = helpers
  const show = () => tellAll({ what: 'show' })
  Object.assign(helpers, {
    // This way it waits for the answer below.
    _selectableProfilesEnabled: () => true,
    async promptProfileSyncWarningIfNeeded(theirs) {
      const person = await whoHas(theirs.uid)
      if (!person && !this._needRelinkWarning(theirs)) return { action: 'continue' }
      const { promise, resolve } = Promise.withResolvers()
      obs.notifyObservers({ wrappedJSObject: { mail: theirs.email, person, answer: resolve } }, ASKS)
      return { action: (await promise) ? 'continue' : 'cancel' }
    },
    // Mozilla turns on whatever a browser has.
    _getCapabilities() {
      const without = withoutNow()
      const here = kinds.filter(kind => !without.includes(kind)).flatMap(kind => Object.values(KINDS[kind]).map(([part]) => part))
      return { ...Reflect.apply(capabilities, this, []), engines: here.filter(part => part !== 'forms') }
    },
    openSyncPreferences: show,
    openFirefoxView: show,
  })
}

/* ---- What the engine tells */

/** What the last look at the state gave, so that nobody hears twice that they have to sign in again. */
let isLost = false

async function hearState() {
  const { kind } = await accountState()
  if (kind === 'again' && !isLost) tellAll({ what: 'again' })
  isLost = kind === 'again'
  tell()
}

const LISTEN = {
  'sync-ui-state:update': hearState,
  'fxaccounts:devicelist_updated': tell,
  'services.sync.tabs.changed': tell,
  'fxaccounts:commands:open-uri'(subject) {
    const all = subject.wrappedJSObject.object
    const pages = all.map(({ uri: address, title }) => ({ address, title })).filter(({ address }) => /^https?:\/\//.test(address))
    if (pages.length) tellAll({ what: 'arrived', pages, from: all[0].sender?.name ?? '' })
  },
  'fxaccounts:device_connected'(_subject, name) {
    if (name) tellAll({ what: 'joined', name })
  },
  'fxaccounts:device_disconnected'(_subject, data) {
    if (JSON.parse(data).isLocalDevice) tellAll({ what: 'gone' })
  },
  'fxaccounts:verify_login'(_subject, data) {
    const { url: address } = JSON.parse(data)
    if (isOfAccount(address)) tellAll({ what: 'asks', address })
  },
}

let isAwake = false

/** Begins with it, once somebody has an account here or is about to sign in. */
function wake() {
  if (isAwake) return
  isAwake = true
  replaceHelpers()
  lazy.EnsureFxAccountsWebChannel()
  for (const [name, hear] of Object.entries(LISTEN)) obs.addObserver((subject, _topic, data) => Promise.resolve(hear(subject, data)).catch(console.error), name)
}

/** Before the first window. The engine looks at both a little later. */
export function prepareAccount() {
  setKinds()
  nameThis()
}

/** Goes on with it when the browser starts. */
export async function startAccount() {
  if (!(await hasAccount())) return
  wake()
  await hearState()
}
