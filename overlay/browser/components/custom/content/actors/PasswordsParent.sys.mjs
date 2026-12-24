/* The other end of PasswordsChild. It believes nobody but Google's own page, in the very tab that was opened for this. */

/** Where the passwords are. Only a test puts something else here. */
export const GOOGLE = {
  origin: 'https://passwords.google.com',
  pages: 'https://passwords.google.com/*',
  start: 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fpasswords.google.com%2Foptions%3Fep%3D1',
}

/** No table with passwords has ever been larger. */
const MOST_BYTES = 16 * 1024 * 1024

const NAME = 'CustomPasswords'

/** Who waits for passwords: the page in this browser → what to do with them. */
const waiting = new Map()

/** The child does its work only in these tabs. Each window of the browser can have one. */
function tellWhere() {
  Services.ppmm.sharedData.set('custom:passwords', { origin: GOOGLE.origin, tabs: [...waiting.keys()].map(({ browserId }) => browserId) })
  Services.ppmm.sharedData.flush()
}

/** Hands the words of the next table from Google's page in `browser` to `take`. Gives back what ends the waiting. As long as
 * nobody waits, a new page gets nothing of ours, and in one that is still open it does nothing any more. */
export function waitForTable(browser, take) {
  waiting.set(browser, take)
  tellWhere()
  if (waiting.size === 1) {
    ChromeUtils.registerWindowActor(NAME, {
      parent: { esModuleURI: 'resource://custom/actors/PasswordsParent.sys.mjs' },
      child: { esModuleURI: 'resource://custom/actors/PasswordsChild.sys.mjs', events: { DOMWindowCreated: {} } },
      matches: [GOOGLE.pages, 'about:srcdoc*'],
      allFrames: true,
    })
  }
  return () => {
    if (!waiting.delete(browser)) return
    tellWhere()
    if (!waiting.size) ChromeUtils.unregisterWindowActor(NAME)
  }
}

/** The frame that holds the file has no rights of its own, only the note of who made it. */
const isTheirs = principal => (principal.isNullPrincipal ? principal.precursorPrincipal : principal)?.originNoSuffix === GOOGLE.origin

export class CustomPasswordsParent extends JSWindowActorParent {
  async receiveMessage({ data: table }) {
    const { top } = this.browsingContext
    const take = waiting.get(top.embedderElement)
    if (!take || !isTheirs(top.currentWindowGlobal.documentPrincipal) || !isTheirs(this.manager.documentPrincipal)) return
    if (!Blob.isInstance(table) || table.size > MOST_BYTES) return
    take(await table.text())
  }
}
