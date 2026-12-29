/* One-time codes at the fields of pages, out of the locked file (vault.sys.mjs). The page's side finds a field for such a code (actors/CodesChild.sys.mjs),
 * and here somebody looks whether there is one for that site. The page hears the code only after a press, and before that only that there is one. */

import { CODES, offer, pressed } from './offers.sys.mjs'
import { ask, isOn, isOpen, items, open } from './vault.sys.mjs'
import { noteUse, originOf, siteName } from './vault-logins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
})

/** The name of the actor. The engine knows it as one of those who have something for a field (patches/codes.patch). */
const ACTOR = CODES
const [FILL, UNLOCK] = [`${ACTOR}:fill`, `${ACTOR}:unlock`]

/** Everything with codes for the site of this page, the very address first. Other addresses of the same site count too, as they do for passwords: many ask for
 * the code on another one. */
async function codesFor(origin) {
  const isMatch = (site, options) => lazy.LoginHelper.isOriginMatching(site, origin, options)
  const all = (await items()).filter(({ isGone, has }) => !isGone && has.includes('otp'))
  return all
    .flatMap(item => {
      const sites = item.sites.map(originOf).filter(Boolean)
      const exact = sites.find(site => isMatch(site, { schemeUpgrades: true }))
      const near = exact ?? sites.find(site => isMatch(site, { schemeUpgrades: true, acceptDifferentSubdomains: true }))
      return near ? [{ item, isExact: Boolean(exact), site: near }] : []
    })
    .sort((one, other) => Number(other.isExact) - Number(one.isExact))
}

const originIn = actor => originOf(actor.manager.documentPrincipal.originNoSuffix)

/** The lines for the list at the field, or null when there is nothing to say. `isSure` is a field of which the page itself says what it is for. */
export async function linesFor(actor, { isSure }) {
  const origin = originIn(actor)
  if (!origin || !isOn()) return null
  const lines = []
  if (isOpen()) for (const { item, isExact, site } of await codesFor(origin)) lines.push({ what: FILL, id: item.id, kind: 'code', name: item.user || item.title, site: isExact ? '' : siteName(site) })
  else if (isSure) lines.push({ what: UNLOCK, kind: 'unlock', isHarmless: true })
  if (!lines.length) return null
  return offer(actor.manager, lines).map((id, at) => ({ label: '•', secondary: '', fillMessageName: lines[at].what, fillMessageData: { id } }))
}

/** One that ends in a moment would not count any more when the page sends it. */
const LEAST = 3

async function codeOf(id) {
  const { code, left } = await ask('code', { id })
  if (left >= LEAST) return code
  await new Promise(resolve => lazy.setTimeout(resolve, left * 1000 + 50))
  return (await ask('code', { id })).code
}

export async function take(actor, what, { id: word }) {
  const line = pressed(actor, what, word)
  if (!line) return
  if (what === UNLOCK) {
    if (!(await open())) return
    actor.browsingContext.top.embedderElement.focus()
    actor.sendAsyncMessage('again')
    return
  }
  // Somebody can have changed it since.
  const { id } = line
  if (!(await codesFor(originIn(actor))).some(({ item }) => item.id === id)) return
  noteUse(id)
  actor.sendAsyncMessage('fill', { code: await codeOf(id) })
}

let isThere = false

/** Pages are only looked at while somebody has the locked file. */
export function useCodes(isWanted) {
  if (isWanted === isThere) return
  isThere = isWanted
  if (!isWanted) return ChromeUtils.unregisterWindowActor(ACTOR)
  return ChromeUtils.registerWindowActor(ACTOR, {
    parent: { esModuleURI: 'resource://custom/actors/CodesParent.sys.mjs' },
    child: { esModuleURI: 'resource://custom/actors/CodesChild.sys.mjs', events: { focusin: { capture: true } } },
    allFrames: true,
    messageManagerGroups: ['browsers', 'webext-browsers'],
  })
}
