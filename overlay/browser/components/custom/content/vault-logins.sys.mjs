/* Passwords for pages out of the locked file (vault.sys.mjs), in the place of the engine's own store. The engine goes on finding fields, filling
 * them in and asking whether to keep something. It only gets and puts the passwords here. Of each it hears the secret part only for the page
 * that is in front.
 *
 * Its own store stays for the account at Mozilla, whose key it keeps there as if it were a password. */

import { ask, isOn, isOpen, items, open } from './vault.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  JSONFile: 'resource://gre/modules/JSONFile.sys.mjs',
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  LoginManagerParent: 'resource://gre/modules/LoginManagerParent.sys.mjs',
})

const ACCOUNT = 'chrome://FirefoxAccounts'
const isAccount = ({ origin }) => origin === ACCOUNT

/** When each was used last and how often. It would be too much to write the locked file for that, and too little to lock it. */
const used = new lazy.JSONFile({ path: PathUtils.join(PathUtils.profileDir, 'passwords-used.json'), dataPostProcessor: data => ({ items: {}, ...data }) })

/** An address as somebody has written it in any program, for the engine: `shop.test/login` is `https://shop.test`. */
export function originOf(site) {
  const address = URL.parse(/^[a-z][\w+.-]*:/i.test(site) ? site : `https://${site}`)
  return address && /^https?:$/.test(address.protocol) ? address.origin : null
}

/** One line for each site of a thing. The number of the thing and the place of the site make the name by which the engine knows it. */
const linesOf = item => item.sites.map((site, at) => ({ item, at, guid: `${item.id}.${at}`, origin: originOf(site), realm: item.ours.login?.realm ?? null })).filter(({ origin }) => origin)

function loginOf({ item, guid, origin, realm }, { user = item.user, password = '' } = {}) {
  const { form = '', userField = '', passwordField = '' } = item.ours.login ?? {}
  const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo)
  login.init(origin, realm === null ? form : null, realm, user, password, userField, passwordField)
  login.QueryInterface(Ci.nsILoginMetaInfo)
  const [times, last] = used.data?.items[item.id] ?? [1, item.changed * 1000]
  return Object.assign(login, { guid, timeCreated: item.created * 1000, timeLastUsed: last, timePasswordChanged: item.ours.login?.changed ?? item.changed * 1000, timesUsed: times })
}

/** The same rules as in the engine's own store: '' stands for any, and null for none. */
function fits(line, wanted, options) {
  const { formActionOrigin: form, origin } = loginOf(line)
  const isMatch = (own, asked) => lazy.LoginHelper.isOriginMatching(own, asked, options)
  return Object.entries(wanted).every(([name, value]) => {
    if (name === 'guid') return line.guid === value
    if (name === 'origin') return value === null || isMatch(origin, value)
    if (name === 'formActionOrigin') return value === null ? form === null : form === '' || value === '' || isMatch(form, value)
    if (name === 'httpRealm') return line.realm === value
    return true
  })
}

const OPTIONS = ['acceptDifferentSubdomains', 'schemeUpgrades', 'acceptRelatedRealms', 'relatedRealms']

async function find(matchData) {
  const options = Object.fromEntries(OPTIONS.filter(name => name in matchData).map(name => [name, matchData[name]]))
  const wanted = 'guid' in matchData ? { guid: matchData.guid } : Object.fromEntries(Object.entries(matchData).filter(([name]) => !OPTIONS.includes(name)))
  return (await items()).filter(({ isGone, has }) => !isGone && has.includes('Password')).flatMap(linesOf).filter(line => fits(line, wanted, options))
}

async function withPasswords(lines) {
  if (!lines.length) return []
  const all = await ask('passwords', { ids: lines.map(({ item }) => item.id) })
  return lines.map((line, at) => loginOf(line, all[at]))
}

const secret = value => ({ value, isSecret: true })
const plain = value => ({ value, isSecret: false })
const siteName = origin => new URL(origin).hostname.replace(/^www\./, '')

const about = login => ({
  form: login.formActionOrigin ?? '',
  realm: login.httpRealm,
  userField: login.usernameField,
  passwordField: login.passwordField,
  changed: login.QueryInterface(Ci.nsILoginMetaInfo).timePasswordChanged || Date.now(),
})

const tell = (what, ...how) => lazy.LoginHelper.notifyStorageChanged(what, ...how)

export class VaultStorage {
  /** `old` is the engine's own store. */
  constructor(old) {
    this.old = old
    used.load().catch(console.error)
  }

  /** While it is locked nothing is found. The engine would say nothing at all to somebody who signs in then, but they can still keep that. */
  isLoggedIn = true
  uiBusy = false

  async searchLoginsAsync(matchData, ...more) {
    if (matchData.origin === ACCOUNT) return this.old.searchLoginsAsync(matchData, ...more)
    return withPasswords(await find(matchData))
  }

  async getAllLogins() {
    const [ours, theirs] = await Promise.all([find({}).then(withPasswords), this.old.getAllLogins()])
    return [...ours, ...theirs.filter(isAccount)]
  }

  async countLoginsAsync(origin, formActionOrigin, httpRealm) {
    if (origin === ACCOUNT) return this.old.countLoginsAsync(origin, formActionOrigin, httpRealm)
    return (await find(Object.fromEntries(Object.entries({ origin, formActionOrigin, httpRealm }).filter(([, value]) => value !== '')))).length
  }

  /** Somebody who has just signed in can have a locked file. Then they open it first, and it can turn out that this one was there already. */
  async addLoginsAsync(logins, continueOnDuplicates = false) {
    const [theirs, ours] = [logins.filter(isAccount), logins.filter(one => !isAccount(one))]
    const done = theirs.length ? await this.old.addLoginsAsync(theirs, continueOnDuplicates) : []
    if (!ours.length) return done
    if (!(await open())) throw new Error('The passwords are locked')
    const new_ = []
    for (const login of ours) {
      const [same] = (await find({ origin: login.origin, httpRealm: login.httpRealm })).filter(({ item }) => item.user === login.username)
      if (!same) {
        new_.push(login)
        continue
      }
      const [known] = await withPasswords([same])
      if (known.password !== login.password) await this.change(same.item, known, login)
      else if (!continueOnDuplicates) throw lazy.LoginHelper.createLoginAlreadyExistsError(known.guid)
    }
    if (!new_.length) return done
    const ids = await ask('add', {
      all: new_.map(login => ({ fields: { Title: plain(siteName(login.origin)), UserName: plain(login.username), Password: secret(login.password) }, sites: [login.origin], ours: { kind: 'login', login: about(login) } })),
    })
    for (const [at, login] of new_.entries()) {
      const kept = login.clone()
      kept.QueryInterface(Ci.nsILoginMetaInfo).guid = `${ids[at]}.0`
      done.push(kept)
      tell('addLogin', kept)
    }
    return done
  }

  async change(item, before, after) {
    const fields = { UserName: plain(after.username), ...(after.password !== before.password && { Password: secret(after.password) }) }
    const sites = item.sites.map(site => (originOf(site) === before.origin ? (before.origin === after.origin ? site : after.origin) : site))
    await ask('change', { all: [[item.id, { fields, sites, ours: { ...item.ours, login: { ...item.ours.login, ...about(after) } } }]] })
    tell('modifyLogin', [before, after])
  }

  async lineOf(login) {
    const { guid } = login.QueryInterface(Ci.nsILoginMetaInfo)
    const [line] = guid ? await find({ guid }) : (await find({ origin: login.origin, httpRealm: login.httpRealm })).filter(({ item }) => item.user === login.username)
    if (!line) throw new Error('No matching logins')
    return line
  }

  async modifyLoginAsync(oldLogin, newLoginData, ...more) {
    if (isAccount(oldLogin)) return this.old.modifyLoginAsync(oldLogin, newLoginData, ...more)
    if (!(await open())) throw new Error('The passwords are locked')
    const line = await this.lineOf(oldLogin)
    const [before] = await withPasswords([line])
    const after = lazy.LoginHelper.buildModifiedLogin(before, newLoginData)
    return this.change(line.item, before, after)
  }

  async removeLoginAsync(login, ...more) {
    if (isAccount(login)) return this.old.removeLoginAsync(login, ...more)
    if (!(await open())) throw new Error('The passwords are locked')
    const line = await this.lineOf(login)
    const [before] = await withPasswords([line])
    // Of a thing for several sites only this one goes.
    if (line.item.sites.length > 1) await ask('change', { all: [[line.item.id, { sites: line.item.sites.toSpliced(line.at, 1) }]] })
    else await ask('remove', { ids: [line.item.id], bin: BIN() })
    return tell('removeLogin', before)
  }

  async recordPasswordUseAsync(login) {
    if (isAccount(login)) return this.old.recordPasswordUseAsync(login)
    const [id] = login.QueryInterface(Ci.nsILoginMetaInfo).guid.split('.')
    const [times] = used.data.items[id] ?? [0]
    used.data.items[id] = [times + 1, Date.now()]
    return used.saveSoon()
  }

  /** Nobody deletes a whole file with passwords by clearing something in the browser. */
  async removeAllUserFacingLoginsAsync() {}
  removeAllLoginsAsync = () => this.old.removeAllLoginsAsync()

  // What the engine remembers for the account and about sites from which passwords were stolen.
  getSyncID = () => this.old.getSyncID()
  setSyncID = id => this.old.setSyncID(id)
  getLastSync = () => this.old.getLastSync()
  setLastSync = time => this.old.setLastSync(time)
  recordBreachAlertDismissal = guid => this.old.recordBreachAlertDismissal(guid)
  getBreachAlertDismissalsByLoginGUID = () => this.old.getBreachAlertDismissalsByLoginGUID()
  addPotentiallyVulnerablePassword = async () => {}
  isPotentiallyVulnerablePassword = async () => false
  arePotentiallyVulnerablePasswords = async () => []
  clearAllPotentiallyVulnerablePasswords = async () => {}
}

/** The folder in the file for what was deleted, when there is none yet. */
export const BIN = () => (Services.locale.appLocaleAsBCP47.startsWith('el') ? 'Κάδος' : 'Recycle Bin')

const manager = () => Services.logins.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIVariant)

/** The engine's own one, also while it asks here. */
export const engineStore = () => manager()._storage.old ?? manager()._storage

/** What a line in the list under a field is called that opens the locked file (suggestions.mjs). */
export const UNLOCK = 'PasswordManager:unlock'
let isOffered = false

/** While the file is locked nothing would open at a field for a password, and nobody would know why. */
function offerToOpen() {
  if (isOffered) return
  isOffered = true
  const { prototype: actor } = lazy.LoginManagerParent
  const { doAutocompleteSearch: search, onAutoCompleteEntrySelected: take } = actor
  actor.doAutocompleteSearch = async function (...how) {
    const found = await search.apply(this, how)
    if (!isOn() || isOpen()) return found
    return { ...found, autocompleteItems: [...(found.autocompleteItems ?? []), { image: '', label: 'unlock', secondary: '', fillMessageName: UNLOCK, fillMessageData: {} }] }
  }
  actor.onAutoCompleteEntrySelected = async function (what, more) {
    if (what !== UNLOCK) return take.call(this, what, more)
    if (!(await open())) return null
    // The list opens again, now with the passwords in it.
    this.getRootBrowser().focus()
    return this.sendAsyncMessage('PasswordManager:repopulateAutocompletePopup')
  }
}

/** From now on the engine asks here, or in its own store again. */
export function useVault(isWanted) {
  const old = engineStore()
  manager()._storage = isWanted ? new VaultStorage(old) : old
  if (isWanted) offerToOpen()
}
