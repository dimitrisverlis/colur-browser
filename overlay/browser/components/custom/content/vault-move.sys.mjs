/* From the engine's own store into the locked file, and back. Nothing is deleted on one side before it was read again on the other. */

import { ask, BROUGHT, end, isOn, ON } from './vault.sys.mjs'
import { engineStore, formOf, originOf, siteName, staysThere, useVault } from './vault-logins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { choose: 'resource://custom/account.sys.mjs', hasAccount: 'resource://custom/account.sys.mjs', isWanted: 'resource://custom/account.sys.mjs', carry: 'resource://custom/vault-forms.sys.mjs', giveBack: 'resource://custom/vault-forms.sys.mjs' })

const { logins, prefs } = Services

/** Pages of the engine and others fill in by themselves. With a locked file nothing is filled in without a press. */
const FILLS = 'signon.autofillForms'
const FILLED = 'custom.vault.filled'
/** Whether an account at Mozilla should carry the passwords, before all of this. */
const CARRIED = 'custom.vault.carried'

/** Only what is for a page. The rest stays there (vault-logins.sys.mjs). */
const inStore = async () => (await engineStore().getAllLogins()).filter(login => !staysThere(login))

/* ---- A copy of everything (copies.sys.mjs) brings the locked file along. It is opened with its main password, which only the person knows, so it
 * waits among their things until they have typed that. */

const WAITS = 'custom.vault.waits'

/** For the settings of a browser that is made out of such a copy: `settings` that have to stand there, and which of the old lines count no more
 * (`isOver`). `file` is where it lay then, and `lines` are all the settings from that time. */
export function waitFor(file, lines) {
  const wasFilled = !lines.includes(`user_pref("${FILLED}", false);`)
  const filling = `user_pref("${FILLS}"`
  return { settings: { [WAITS]: JSON.stringify({ file }), [FILLS]: wasFilled }, isOver: line => line.startsWith(filling) }
}

/** { file, isAsked }, or nothing when none waits: where it lay when the copy was made, and whether somebody was asked for its password. */
export const waiting = () => JSON.parse(prefs.getStringPref(WAITS, 'null'))
export const noteAsked = () => prefs.setStringPref(WAITS, JSON.stringify({ ...waiting(), isAsked: true }))

/** Whether it is worth looking there. The copy can come from another computer, or from somebody else, and a way that leads into a network could lead anywhere.
 * Among the things of the system there are some without an end. */
function canBeHere(file) {
  if (Services.appinfo.OS === 'WINNT') return /^[a-z]:\\/i.test(file)
  const [root, ...parts] = file.split('/')
  return root === '' && parts.every(part => !['', '.', '..'].includes(part)) && !/^(net|network|dev|proc|sys)$/i.test(parts[0])
}

/** Opens it. On the same computer the one from then still lies there, and is newer. Otherwise the one that came along goes to `path`, where nothing
 * lies yet. Throws a Trouble when the password is not right, and then all of it is as before. */
export async function takeWaiting(password, path) {
  const { file } = waiting()
  const brought = PathUtils.join(PathUtils.profileDir, BROUGHT)
  const isStillThere =
    canBeHere(file) &&
    (await ask('take', { file, password }).catch(error => {
      if (!['noFile', 'password', 'disk', 'damaged'].includes(error.wrong)) throw error
      return false
    }))
  if (!isStillThere) {
    await IOUtils.makeDirectory(PathUtils.parent(path), { createAncestors: true, ignoreExisting: true })
    await IOUtils.copy(brought, path, { noOverwrite: true })
    try {
      await ask('take', { file: path, password })
    } catch (error) {
      await IOUtils.remove(path, { ignoreAbsent: true })
      throw error
    }
  }
  prefs.clearUserPref(WAITS)
  await IOUtils.remove(brought, { ignoreAbsent: true })
}

/** Nobody knows its password any more, and somebody wants to begin anew. The file goes to `path`, where they can still find it. */
export async function leaveWaiting(path) {
  prefs.clearUserPref(WAITS)
  await IOUtils.move(PathUtils.join(PathUtils.profileDir, BROUGHT), path, { noOverwrite: true })
}

/** How many would come in. */
export const waitingIn = async () => (isOn() ? 0 : (await inStore()).length)

const secondsOf = time => Math.floor(time / 1000) || null

function thingOf(login) {
  login.QueryInterface(Ci.nsILoginMetaInfo)
  const { origin, username, password, formActionOrigin, httpRealm, usernameField, passwordField, guid, timeCreated, timePasswordChanged } = login
  return {
    fields: { Title: { value: siteName(origin) }, UserName: { value: username }, Password: { value: password, isSecret: true } },
    sites: [origin],
    // With its number and its origin it can go back as the same one.
    ours: { kind: 'login', login: { form: formActionOrigin ?? '', realm: httpRealm, userField: usernameField, passwordField, changed: timePasswordChanged, guid, origin } },
    created: secondsOf(timeCreated),
    changed: secondsOf(timePasswordChanged),
  }
}

/** By this two are the same for the engine. A window of the engine that asks for a name and a password says a `realm`, and a page has none. */
const faceOf = (origin, user, password, realm) => JSON.stringify([origin, user, password, realm ?? null])
const faceOfLogin = ({ origin, username, password, httpRealm }) => faceOf(originOf(origin), username, password, httpRealm)
const numberOf = login => login.QueryInterface(Ci.nsILoginMetaInfo).guid

/** All passwords for pages that lie in the file now, by what counts of them. */
async function inFile() {
  const items = (await ask('items')).filter(({ isGone, has, sites }) => !isGone && sites.length && has.includes('Password'))
  const all = items.length ? await ask('passwords', { ids: items.map(({ id }) => id) }) : []
  return items.flatMap((item, at) => item.sites.map(site => ({ item, site, realm: formOf(item).realm, ...all[at] })))
}

/** Without what stands before it: `http://www.shop.test` and `https://shop.test` are one place for whoever has an account there. */
const placeOf = origin => URL.parse(originOf(origin))?.host.replace(/^www\./, '')

/** Puts whatever lies in the engine's store into the file, and reads it there again. Gives back the numbers of all that are there now. */
async function copyOver() {
  const all = await inStore()
  const look = async () => {
    const there = await inFile()
    const faces = new Set(there.map(({ site, user, password, realm }) => faceOf(originOf(site), user, password, realm)))
    return { there, lacking: all.filter(login => !faces.has(faceOfLogin(login))) }
  }
  const { lacking } = await look()
  if (lacking.length) await ask('takeIn', { all: lacking.map(thingOf) })
  // The program takes two addresses of one place for the same thing and keeps one of them, and it does not know what a realm is. The engine finds only
  // what stands there as it is, so the rest comes in one by one: another address to the thing that has the others, and another realm on its own.
  const { there, lacking: left } = await look()
  const [more, alone] = [new Map(), []]
  for (const login of left) {
    const { origin, username, password, httpRealm } = login
    const same = there.find(one => one.user === username && one.password === password && one.realm === httpRealm && placeOf(one.site) === placeOf(origin))
    if (same) more.set(same.item.id, [...(more.get(same.item.id) ?? same.item.sites), origin])
    else alone.push(login)
  }
  if (more.size) await ask('change', { all: [...more].map(([id, sites]) => [id, { sites }]) })
  if (alone.length) await ask('add', { all: alone.map(thingOf) })
  if (left.length && (await look()).lacking.length) throw new Error('Not all passwords have arrived in the file')
  return new Set(all.map(numberOf))
}

/** Takes these out of it, and out of the older copy that it keeps beside it. That one can be opened with nothing but the sign-in to Windows. All others
 * stay: what is not for a page, what the engine itself cannot read any more, and what somebody has saved since they were counted. */
async function emptyStore(gone) {
  const store = engineStore()
  const stay = store._store.data.logins.filter(({ guid }) => !gone.has(guid))
  await store.removeAllUserFacingLoginsAsync(true)
  const { data, path, _options: options } = store._store
  data.logins.push(...stay.filter(login => !data.logins.includes(login)))
  // Otherwise it writes this a moment later. And the older copy it only looks after when nothing is left.
  await store._store._save()
  if (options.backupTo) await (data.logins.length ? IOUtils.copy(path, options.backupTo) : IOUtils.remove(options.backupTo, { ignoreAbsent: true }))
}

/** Brings all of them into the file, which is open, and lets the engine look for them there from now on. */
export async function moveIn() {
  if (isOn()) return
  await copyOver()
  // An account at Mozilla would take this for a wish to delete them everywhere. From now on it does not carry passwords for this computer. Whoever has just
  // left another file behind (leaveFile) had wanted that before.
  prefs.setBoolPref(CARRIED, lazy.isWanted('passwords') || prefs.getBoolPref(CARRIED, false))
  await lazy.choose('passwords', false)
  prefs.setBoolPref(FILLED, prefs.getBoolPref(FILLS))
  prefs.setBoolPref(FILLS, false)
  prefs.setBoolPref(ON, true)
  // It has to stand on the disk before they go. Otherwise a computer that stops at this moment would know neither of them nor of the file. Only when the
  // engine is given the name of the file it waits until it is written.
  prefs.savePrefFile(Services.dirsvc.get('PrefF', Ci.nsIFile))
  useVault(true)
  // Only from now on nobody saves anything there any more. So all of them are read once more: somebody can have changed one while they were on their way.
  // Should that not work, it is tried again at the next opening.
  await finishMoving().catch(console.error)
  // Cards and addresses come after that, and by themselves at each opening.
  await lazy.carry().catch(console.error)
}

/** The browser can have been ended in the middle of that. Then the rest of it is done as soon as the file is open again. */
export async function finishMoving() {
  if (!isOn() || !(await inStore()).length) return
  await emptyStore(await copyOver())
}

/** The passwords for pages come back into the engine's store, as they were. The file stays as it is, so nothing that lies only there is lost. */
export async function moveBack() {
  if (!isOn()) return
  // Two things in the file can be for the same name on the same site. The engine keeps the first that it gets, so the newest one goes first.
  const whenOf = ({ item }) => formOf(item).changed ?? item.changed * 1000
  const all = (await inFile()).sort((one, other) => whenOf(other) - whenOf(one))
  await lazy.giveBack()
  useVault(false)
  try {
    const here = await inStore()
    const known = new Set(here.map(faceOfLogin))
    const numbers = new Set(here.map(numberOf))
    for (const { item, site, user, password } of all) {
      const origin = originOf(site)
      const { form, realm, userField, passwordField, changed, guid, origin: first } = formOf(item)
      if (!origin || !password || known.has(faceOf(origin, user, password, realm))) continue
      // In the letters in which the engine had it.
      const isFirst = origin === originOf(first)
      const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo)
      login.init(isFirst ? first : origin, realm === null ? form : null, realm, user, password, userField, passwordField)
      Object.assign(login.QueryInterface(Ci.nsILoginMetaInfo), { timeCreated: item.created * 1000, timePasswordChanged: changed ?? item.changed * 1000 })
      // The same number again, or an account would take it for another one.
      if (guid && isFirst && !numbers.has(guid)) {
        login.guid = guid
        numbers.add(guid)
      }
      await logins.addLogins([login])
    }
  } catch (error) {
    useVault(true)
    throw error
  }
  await carryAgain()
  await withoutFile()
  // Nothing is left for it to do, and its picture beside the clock goes too.
  await end()
}

/** An account at Mozilla carries passwords as before all of this. */
async function carryAgain() {
  if (prefs.getBoolPref(CARRIED, true)) await lazy.choose('passwords', true).catch(console.error)
  prefs.clearUserPref(CARRIED)
}

/** The engine fills in passwords again as before all of this, and the program looks into no file any more. */
async function withoutFile() {
  // First, because a window with a form in it remembers then what somebody was writing, and forgets that only when the file goes (vault.mjs).
  await ask('lock')
  prefs.setBoolPref(FILLS, prefs.getBoolPref(FILLED, true))
  prefs.clearUserPref(FILLED)
  prefs.clearUserPref(ON)
  await ask('forget')
}

/** Nobody remembers the main password any more, and somebody wants to begin anew. The file stays where it is, for the day when they do remember, and
 * nothing out of it is here until then. An account at Mozilla that is here does not bring its passwords by itself either: nobody has shown that they know
 * the main password, and then all of them would lie here open for whoever sits at this computer. */
export async function leaveFile() {
  if (!isOn()) return
  useVault(false)
  if (!(await lazy.hasAccount())) await carryAgain()
  await withoutFile()
}
