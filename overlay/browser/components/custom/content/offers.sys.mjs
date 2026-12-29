/* What out of the locked file somebody can choose in the list under a field, and what they have pressed there.
 *
 * The page's own process makes that list, and tells the engine which line was chosen. One that somebody has taken over could write anything into a line, and
 * choose it without a hand. So until somebody presses, a page hears nothing but a word for each thing, which is another one each time and says nothing. What
 * stands in the line comes from here (suggestions.mjs), and what is behind it goes to the page only after a press on this very line, in the list of this very
 * page. */

/** What happens with a line, by the names that the engine has for it: a card or an address (vault-forms.sys.mjs), a one-time code (vault-codes.sys.mjs), and
 * opening the locked file for a password (vault-logins.sys.mjs). */
export const FORMS = 'FormAutofill:FillForm'
export const CODES = 'CustomCodes'
export const UNLOCK = 'PasswordManager:unlock'

/** How all of these words begin, and the numbers of our things among those of the engine (vault-forms.sys.mjs). */
export const PREFIX = 'keys-'
export const isOurs = word => typeof word === 'string' && word.startsWith(PREFIX)

/** For each page: what was offered at its fields, by its word. */
const offered = new WeakMap()
/** No list has so many. A page's process could ask without end. */
const MOST = 500

/** `lines` are { what, kind, … }: what happens with it, and what the list has to say about it. One that `isHarmless` leads to nothing secret by itself. Gives back
 * the words for the page's side, in the same order. */
export function offer(page, lines) {
  const all = offered.get(page) ?? new Map()
  offered.set(page, all)
  const words = lines.map(line => {
    const word = PREFIX + Services.uuid.generateUUID().toString().slice(1, -1)
    all.set(word, line)
    return word
  })
  for (const word of all.keys()) {
    if (all.size <= MOST) break
    all.delete(word)
  }
  return words
}

/** The word in what the page's side has written down for a line. Null when it is about nothing of ours. */
export function wordIn({ fillMessageName: what, fillMessageData: data }) {
  const word = data?.profile?.guid ?? data?.id
  if (isOurs(word)) return word
  return typeof what === 'string' && (what === UNLOCK || what.startsWith(`${CODES}:`)) ? PREFIX : null
}

/** What was offered there, or nothing when the page's side has made it up. */
export const offerAt = (page, word) => offered.get(page)?.get(word)

/* ---- Presses */

const last = new WeakMap()
/** The way to the page and back takes a moment, also on a slow computer. */
const SOON = 3000

export const notePress = (window, page, word) => last.set(window, { page, word, when: ChromeUtils.now() })

/** What was offered in the line that a hand has just chosen in the list of the page for which `actor` speaks, if it was this one. It counts once. */
export function pressed(actor, what, word) {
  const { topChromeWindow: window } = actor.browsingContext
  const press = last.get(window)
  last.delete(window)
  if (press?.page !== actor.manager || press.word !== word || ChromeUtils.now() - press.when > SOON) return null
  const line = offerAt(actor.manager, word)
  return line?.what === what ? line : null
}
