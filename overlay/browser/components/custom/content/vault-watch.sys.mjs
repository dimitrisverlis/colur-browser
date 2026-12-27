/* Which passwords want a look: the same one in several places, those that somebody would guess, and those of sites from which passwords were stolen
 * since they were set. The program that holds them says the first two without telling any of them (keys/src/watch.rs). For the last one Mozilla
 * keeps a list of such sites, which comes to every browser as a whole: nobody hears from here which sites somebody uses. */

import { ask, items } from './vault.sys.mjs'
import { formOf, originOf } from './vault-logins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { clearTimeout: 'resource://gre/modules/Timer.sys.mjs', LoginBreaches: 'resource:///modules/LoginBreaches.sys.mjs', setTimeout: 'resource://gre/modules/Timer.sys.mjs' })

/** By the number of a thing: { same, isWeak, stolen }, with the numbers of all that have the same one, itself too, and when passwords were stolen. */
export async function watchOver() {
  const [{ same, weak, quiet }, all] = await Promise.all([ask('lookOver'), items()])
  const isQuiet = new Set(quiet)
  const found = new Map()
  const note = (id, what) => isQuiet.has(id) || found.set(id, { same: [], isWeak: false, stolen: null, ...found.get(id), ...what })
  for (const group of same) for (const id of group) note(id, { same: group })
  for (const id of weak) note(id, { isWeak: true })
  // Only what the engine looks at: no name and no password.
  const logins = all
    .filter(({ id, kind, isGone, has, sites }) => kind === 'login' && !isGone && has.includes('Password') && !isQuiet.has(id) && sites.some(originOf))
    .map(item => ({ guid: item.id, origin: item.sites.map(originOf).find(Boolean), timePasswordChanged: formOf(item).changed ?? item.changed * 1000 }))
  const stolen = await lazy.LoginBreaches.getPotentialBreachesByLoginGUID(logins).catch(error => {
    console.error(error)
    return new Map()
  })
  for (const [id, { BreachDate: when }] of stolen) note(id, { stolen: Date.parse(when) || Date.now() })
  return found
}

export const keepQuiet = id => ask('keepQuiet', { id })

const LONGEST = 4000

/** Where somebody changes the password of a site. Many say it at an address that is the same everywhere. */
export async function changePage(origin) {
  const address = `${origin}/.well-known/change-password`
  // The engine knows no `AbortSignal.timeout` outside of a window.
  const patience = new AbortController()
  const end = lazy.setTimeout(() => patience.abort(), LONGEST)
  const answer = await fetch(address, { method: 'HEAD', credentials: 'omit', signal: patience.signal }).catch(() => null)
  lazy.clearTimeout(end)
  return answer?.ok && answer.url !== address ? answer.url : origin
}
