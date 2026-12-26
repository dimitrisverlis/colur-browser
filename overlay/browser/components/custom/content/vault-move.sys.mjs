/* From the engine's own store into the locked file, and back. Nothing is deleted on one side before it was read again on the other. */

import { ask, isOn, ON } from './vault.sys.mjs'
import { engineStore, originOf, useVault } from './vault-logins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { choose: 'resource://custom/account.sys.mjs' })

const { logins, prefs } = Services

/** The rest of the engine's store belongs to the account at Mozilla. */
const isOfPage = ({ origin }) => !origin.startsWith('chrome://')
const mine = async () => (await logins.getAllLogins()).filter(isOfPage)

/** Pages of the engine and others fill in by themselves. With a locked file nothing is filled in without a press. */
const FILLS = 'signon.autofillForms'
const FILLED = 'custom.vault.filled'

/** How many would come in. */
export const waitingIn = async () => (isOn() ? 0 : (await mine()).length)

const siteName = origin => new URL(origin).hostname.replace(/^www\./, '') || origin

function thingOf(login) {
  login.QueryInterface(Ci.nsILoginMetaInfo)
  return {
    fields: { Title: { value: siteName(login.origin) }, UserName: { value: login.username }, Password: { value: login.password, isSecret: true } },
    sites: [login.origin],
    ours: { kind: 'login', login: { form: login.formActionOrigin ?? '', realm: login.httpRealm, userField: login.usernameField, passwordField: login.passwordField, changed: login.timePasswordChanged } },
  }
}

const faceOf = (origin, user, password) => JSON.stringify([origin, user, password])

/** All passwords for pages that lie in the file now, by what counts of them. */
async function inFile() {
  const items = (await ask('items')).filter(({ isGone, has, sites }) => !isGone && sites.length && has.includes('Password'))
  const all = items.length ? await ask('passwords', { ids: items.map(({ id }) => id) }) : []
  return items.flatMap((item, at) => item.sites.map(site => ({ item, site, ...all[at] })))
}
const facesIn = async () => new Set((await inFile()).map(({ site, user, password }) => faceOf(originOf(site), user, password)))

/** Brings all of them into the file, which is open, and lets the engine look for them there from now on. */
export async function moveIn() {
  if (isOn()) return
  const all = await mine()
  const there = await facesIn()
  const new_ = all.filter(({ origin, username, password }) => !there.has(faceOf(origin, username, password)))
  if (new_.length) await ask('add', { all: new_.map(thingOf) })
  const now = await facesIn()
  if (!all.every(({ origin, username, password }) => now.has(faceOf(origin, username, password)))) throw new Error('Not all passwords have arrived in the file')
  // An account at Mozilla would take this for a wish to delete them everywhere. From now on it does not carry passwords for this computer.
  await lazy.choose('passwords', false)
  for (const login of all) await engineStore().removeLoginAsync(login, true)
  prefs.setBoolPref(FILLED, prefs.getBoolPref(FILLS))
  prefs.setBoolPref(FILLS, false)
  prefs.setBoolPref(ON, true)
  useVault(true)
}

/** The passwords for pages come back into the engine's store. The file stays as it is, so nothing that lies only there is lost. */
export async function moveBack() {
  if (!isOn()) return
  const all = await inFile()
  useVault(false)
  try {
    const known = new Set((await mine()).map(({ origin, username, password }) => faceOf(origin, username, password)))
    for (const { item, site, user, password } of all) {
      const origin = originOf(site)
      if (!origin || !password || known.has(faceOf(origin, user, password))) continue
      const { form = '', realm = null, userField = '', passwordField = '' } = item.ours.login ?? {}
      const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo)
      login.init(origin, realm === null ? form : null, realm, user, password, userField, passwordField)
      // Two things in the file can be for the same name on the same site. The engine keeps one of them.
      await logins.addLogins([login])
    }
  } catch (error) {
    useVault(true)
    throw error
  }
  prefs.setBoolPref(FILLS, prefs.getBoolPref(FILLED, true))
  prefs.clearUserPref(FILLED)
  prefs.clearUserPref(ON)
  await ask('lock')
  await ask('forget')
}
