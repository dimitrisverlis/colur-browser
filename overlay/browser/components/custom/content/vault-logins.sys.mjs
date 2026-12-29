/* Passwords for pages out of the locked file (vault.sys.mjs), in the place of the engine's own store. The engine goes on finding fields, filling
 * them in and asking whether to keep something. It only gets and puts the passwords here. Of each it hears the secret part only for the page
 * that is in front.
 *
 * Its own store stays for whatever is not about a page: the account at Mozilla, whose key it keeps there as if it were a password, and sign-ins such
 * as the one for the network of an office, which is needed before anybody has opened anything. What nobody can read as an address stays there, too. */

import { offer, pressed, UNLOCK } from './offers.sys.mjs'
import { ask, CHANGED, isOn, isOpen, items, open } from './vault.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  finishMoving: 'resource://custom/vault-move.sys.mjs',
  JSONFile: 'resource://gre/modules/JSONFile.sys.mjs',
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  LoginManagerParent: 'resource://gre/modules/LoginManagerParent.sys.mjs',
  useCodes: 'resource://custom/vault-codes.sys.mjs',
  useForms: 'resource://custom/vault-forms.sys.mjs',
})

/** When each was used last and how often. It would be too much to write the locked file for that, and too little to lock it. */
const used = new lazy.JSONFile({ path: PathUtils.join(PathUtils.profileDir, 'passwords-used.json'), dataPostProcessor: data => ({ items: {}, ...data }) })

/** How often and when: [times, last], or nothing. */
export const usedOf = id => (used.dataReady ? used.data.items[id] : undefined)
export function noteUse(id) {
  if (!used.dataReady) return
  used.data.items[id] = [(usedOf(id)?.[0] ?? 0) + 1, Date.now()]
  used.saveSoon()
}

/** An address as somebody has written it in any program, for the engine: `shop.test/login` is `https://shop.test`. With Greek letters in it it is what
 * stands for them on the line, `https://xn--…`. For its pages the engine writes the same. For its own windows that ask for a name and a password it writes
 * the letters, and so did an older Firefox for all, so whatever comes from there goes through here before it is compared. */
export function originOf(site) {
  const address = URL.parse(/^[a-z][\w+.-]*:/i.test(site) ? site : `https://${site}`)
  return address && /^https?:$/.test(address.protocol) ? address.origin : null
}

/** Whether the engine keeps this one in its own store. */
export const staysThere = ({ origin }) => !originOf(origin)

const text = (value, otherwise = '') => (typeof value === 'string' ? value : otherwise)

/** What the browser remembers about the form of a password. Another program can have written anything there, and the engine would stumble over it. */
export function formOf({ ours }) {
  const { form, realm, userField, passwordField, changed, guid, origin } = Object(ours?.login)
  return {
    form: form ? (originOf(text(form)) ?? '') : '',
    realm: text(realm, null),
    userField: text(userField),
    passwordField: text(passwordField),
    changed: Number.isSafeInteger(changed) && changed > 0 && changed <= Date.now() ? changed : null,
    guid: /^\{[\da-f-]{36}\}$/i.test(guid) ? guid : null,
    origin: text(origin),
  }
}

/** One line for each site of a thing. The number of the thing and the place of the site make the name by which the engine knows it. */
const linesOf = item => item.sites.map((site, at) => ({ item, at, guid: `${item.id}.${at}`, origin: originOf(site), realm: formOf(item).realm })).filter(({ origin }) => origin)

function loginOf({ item, guid, origin, realm }, { user = item.user, password = '' } = {}) {
  const { form, userField, passwordField, changed } = formOf(item)
  const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo)
  login.init(origin, realm === null ? form : null, realm, user, password, userField, passwordField)
  login.QueryInterface(Ci.nsILoginMetaInfo)
  const [times, last] = usedOf(item.id) ?? [1, item.changed * 1000]
  return Object.assign(login, { guid, timeCreated: item.created * 1000, timeLastUsed: last, timePasswordChanged: changed ?? item.changed * 1000, timesUsed: times })
}

/** The same rules as in the engine's own store: '' stands for any, and null for none. */
function fits(line, wanted, options) {
  const { formActionOrigin: form, origin } = loginOf(line)
  const isMatch = (own, asked) => lazy.LoginHelper.isOriginMatching(own, originOf(asked) ?? asked, options)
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
/** For people, in the letters in which they write it. */
export const siteName = origin => Services.io.newURI(originOf(origin)).displayHost.replace(/^www\./, '')

const about = login => ({
  form: login.formActionOrigin ?? '',
  realm: login.httpRealm,
  userField: login.usernameField,
  passwordField: login.passwordField,
  changed: login.QueryInterface(Ci.nsILoginMetaInfo).timePasswordChanged || Date.now(),
})

const tell = (what, ...how) => lazy.LoginHelper.notifyStorageChanged(what, ...how)

/* ---- The engine says that a password was saved before it has even tried. With a locked file somebody can still close the window for the main password
 * then. So whoever wants to say it asks here how it goes on (vault.mjs). */

/** Those who want to say it, in the order in which somebody has pressed. The engine begins with the work a moment later. */
const asking = []
const SOON = 10_000
/** When the engine has just kept one without a press, which is one that it has made up for a field. That it says only afterwards. */
let keptAlone = -Infinity
const JUST = 2000

/** Resolves as soon as the password that the engine keeps next was kept or not: { isKept, whose, again }. `again()` tries it once more and gives back
 * `whose`, see VaultStorage. */
export function howItGoes() {
  const isOver = Date.now() - keptAlone < JUST
  keptAlone = -Infinity
  return isOver ? Promise.resolve({ isKept: true }) : new Promise(tell => asking.push({ tell, since: Date.now() }))
}

function whoAsks() {
  while (asking.length && Date.now() - asking[0].since > SOON) asking.shift()
  return asking.shift()?.tell
}

/** `work` gets a place for what else there is to say. There also stands whether it `isAgain`: the file can have been opened since the first time, but what
 * the engine wanted then it has decided without seeing anything. */
async function noted(work) {
  const tell = whoAsks()
  const attempt = async (said = {}) => ({ result: await work(said), said })
  try {
    const { result, said } = await attempt()
    if (tell) tell({ isKept: true, ...said })
    else keptAlone = Date.now()
    return result
  } catch (error) {
    tell?.({ isKept: false, again: () => attempt({ isAgain: true }).then(({ said }) => said) })
    throw error
  }
}

export class VaultStorage {
  /** `old` is the engine's own store. */
  constructor(old) {
    this.old = old
    used.load().catch(console.error)
  }

  /** While it is locked nothing is found. The engine would say nothing at all to somebody who signs in then, but they can still keep that. */
  isLoggedIn = true
  uiBusy = false

  /** Without a site, for example with only a number, it can lie in either of them. */
  async searchLoginsAsync(matchData, ...more) {
    const { origin } = matchData
    const [canBeHere, canBeThere] = [!origin || !staysThere(matchData), !origin || staysThere(matchData)]
    const [ours, theirs] = await Promise.all([canBeHere ? find(matchData).then(withPasswords) : [], canBeThere ? this.old.searchLoginsAsync(matchData, ...more) : []])
    return [...ours, ...theirs.filter(staysThere)]
  }

  async getAllLogins() {
    const [ours, theirs] = await Promise.all([find({}).then(withPasswords), this.old.getAllLogins()])
    return [...ours, ...theirs.filter(staysThere)]
  }

  async countLoginsAsync(origin, formActionOrigin, httpRealm) {
    if (origin && staysThere({ origin })) return this.old.countLoginsAsync(origin, formActionOrigin, httpRealm)
    return (await find(Object.fromEntries(Object.entries({ origin, formActionOrigin, httpRealm }).filter(([, value]) => value !== '')))).length
  }

  /** Somebody who has just signed in can have a locked file. Then they open it first, and it can turn out that this one was there already. */
  addLoginsAsync(logins, continueOnDuplicates = false) {
    return noted(said => this.#add(logins, continueOnDuplicates, said))
  }

  /** A page on which somebody changes their password often does not ask for their name, and a password that the engine has made up for a field is kept before
   * the site has taken it. While the file was locked nobody could see what is there, so such a one is always kept on its own and takes nobody's place. With
   * only one name for this site it can be that one's, and only the person knows: `said.whose` is { name, take }, and `take()` puts it there. */
  async #add(logins, continueOnDuplicates, said) {
    const [theirs, ours] = [logins.filter(staysThere), logins.filter(one => !staysThere(one))]
    const done = theirs.length ? await this.old.addLoginsAsync(theirs, continueOnDuplicates) : []
    if (!ours.length) return done
    const wasOpen = isOpen() && !said.isAgain
    if (!(await open())) throw new Error('The passwords are locked')
    const new_ = []
    for (const login of ours) {
      const there = await find({ origin: login.origin, httpRealm: login.httpRealm })
      const same = there.find(({ item }) => item.user === login.username)
      const [known] = same ? await withPasswords([same]) : []
      if (known && known.password === login.password) {
        if (continueOnDuplicates) continue
        if (wasOpen) throw lazy.LoginHelper.createLoginAlreadyExistsError(known.guid)
        // While it was locked nobody could know that it is there already.
        done.push(known)
      } else if (known && (wasOpen || login.username)) done.push(await this.change(same.item, known, login))
      else new_.push({ login, named: there.filter(({ item }) => item.user) })
    }
    if (!new_.length) return done
    const ids = await ask('add', {
      all: new_.map(({ login }) => ({ fields: { Title: plain(siteName(login.origin)), UserName: plain(login.username), Password: secret(login.password) }, sites: [login.origin], ours: { kind: 'login', login: about(login) } })),
    })
    for (const [at, { login, named }] of new_.entries()) {
      const guid = `${ids[at]}.0`
      const kept = login.clone()
      kept.QueryInterface(Ci.nsILoginMetaInfo).guid = guid
      done.push(kept)
      tell('addLogin', kept)
      if (!login.username && !wasOpen && named.length === 1) said.whose = { name: named[0].item.user, take: () => this.#give(guid, named[0].guid) }
    }
    return done
  }

  /** What was kept without a name is the new password of this one. */
  async #give(from, to) {
    if (!(await open())) throw new Error('The passwords are locked')
    const [[alone], [whose]] = await Promise.all([find({ guid: from }), find({ guid: to })])
    if (!alone || !whose) throw new Error('No matching logins')
    const [kept, before] = await withPasswords([alone, whose])
    const after = before.clone()
    Object.assign(after.QueryInterface(Ci.nsILoginMetaInfo), { password: kept.password, timePasswordChanged: kept.timePasswordChanged })
    await this.change(whose.item, before, after)
    await this.removeLoginAsync(kept)
  }

  /** Gives back how the engine knows it now. */
  async change(item, before, after) {
    const fields = { UserName: plain(after.username), ...(after.password !== before.password && { Password: secret(after.password) }) }
    const sites = item.sites.map(site => (originOf(site) === before.origin ? (before.origin === after.origin ? site : after.origin) : site))
    await ask('change', { all: [[item.id, { fields, sites, ours: { ...item.ours, login: { ...item.ours.login, ...about(after) } } }]] })
    tell('modifyLogin', [before, after])
    const now = after.clone()
    now.QueryInterface(Ci.nsILoginMetaInfo).guid = before.QueryInterface(Ci.nsILoginMetaInfo).guid
    return now
  }

  async lineOf(login) {
    const { guid } = login.QueryInterface(Ci.nsILoginMetaInfo)
    const [line] = guid ? await find({ guid }) : (await find({ origin: login.origin, httpRealm: login.httpRealm })).filter(({ item }) => item.user === login.username)
    if (!line) throw new Error('No matching logins')
    return line
  }

  modifyLoginAsync(oldLogin, newLoginData, ...more) {
    return noted(() => this.#modify(oldLogin, newLoginData, ...more))
  }

  async #modify(oldLogin, newLoginData, ...more) {
    if (staysThere(oldLogin)) return this.old.modifyLoginAsync(oldLogin, newLoginData, ...more)
    if (!(await open())) throw new Error('The passwords are locked')
    const line = await this.lineOf(oldLogin)
    const [before] = await withPasswords([line])
    const after = lazy.LoginHelper.buildModifiedLogin(before, newLoginData)
    await this.change(line.item, before, after)
  }

  /** Nobody is asked for the main password for this. Whoever deletes one has seen it a moment before. */
  async removeLoginAsync(login, ...more) {
    if (staysThere(login)) return this.old.removeLoginAsync(login, ...more)
    if (!isOpen()) throw new Error('The passwords are locked')
    const line = await this.lineOf(login)
    const [before] = await withPasswords([line])
    // Of a thing for several sites only this one goes.
    if (line.item.sites.length > 1) await ask('change', { all: [[line.item.id, { sites: line.item.sites.toSpliced(line.at, 1) }]] })
    else await ask('remove', { ids: [line.item.id], bin: BIN() })
    return tell('removeLogin', before)
  }

  async recordPasswordUseAsync(login, ...more) {
    if (staysThere(login)) return this.old.recordPasswordUseAsync(login, ...more)
    // It was there as it is, so that is true too.
    whoAsks()?.({ isKept: true })
    noteUse(login.QueryInterface(Ci.nsILoginMetaInfo).guid.split('.')[0])
    return undefined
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
    const [id] = offer(this.manager, [{ what: UNLOCK, kind: 'unlock', isHarmless: true }])
    return { ...found, autocompleteItems: [...(found.autocompleteItems ?? []), { image: '', label: 'unlock', secondary: '', fillMessageName: UNLOCK, fillMessageData: { id } }] }
  }
  actor.onAutoCompleteEntrySelected = async function (what, more) {
    if (what !== UNLOCK) return take.call(this, what, more)
    if (!pressed(this, UNLOCK, more?.id) || !(await open())) return null
    // The list opens again, now with the passwords in it.
    this.getRootBrowser().focus()
    return this.sendAsyncMessage('PasswordManager:repopulateAutocompletePopup')
  }
}

let isGuarded = false

/** An extension that may clear what the browser has stored, and a few pages of the engine, take all passwords at once out of here. Whoever has the
 * locked file looks at them in its own window, and nothing else empties it. */
function guard() {
  if (isGuarded) return
  isGuarded = true
  const { LoginHelper } = lazy
  const { getAllUserFacingLogins: all } = LoginHelper
  LoginHelper.getAllUserFacingLogins = () => (isOn() ? Promise.resolve([]) : all.call(LoginHelper))
  // The engine is trying a second store for all passwords, which would get a copy of these.
  Services.prefs.clearUserPref('signon.rustMirror.enabled')
  // Somebody can have ended the browser while the passwords were moving.
  const finish = () => {
    if (!isOpen()) return
    Services.obs.removeObserver(finish, CHANGED)
    lazy.finishMoving().catch(console.error)
  }
  Services.obs.addObserver(finish, CHANGED)
}

/** From now on the engine asks here, or in its own store again. */
export function useVault(isWanted) {
  const old = engineStore()
  manager()._storage = isWanted ? new VaultStorage(old) : old
  lazy.useForms(isWanted).catch(console.error)
  lazy.useCodes(isWanted)
  if (!isWanted) return
  offerToOpen()
  guard()
}
