/* Stands in Google's page while somebody exports their passwords there (google-passwords.mjs). The page puts the file
 * together in a small frame that nobody sees, and lets the browser save it. Here it is taken before that, so that it never
 * lies on the disk, open to everybody. */

const TABLE = /^text\/csv\b/i
/** What the page gets in place of the address of its file. Pressing it does nothing. */
const NOTHING = 'javascript:void 0'

/** Whose page this is. A frame without rights of its own knows only who made it. */
const makerOf = ({ nodePrincipal: principal }) => (principal.isNullPrincipal ? principal.precursorPrincipal : principal)?.originNoSuffix

export class CustomPasswordsChild extends JSWindowActorChild {
  /** Only in the tabs that were opened for this. In every other one the file is saved as usual. */
  get #isAwaited() {
    const { origin, tabs } = Services.cpmm.sharedData.get('custom:passwords') ?? {}
    return Boolean(tabs?.includes(this.browsingContext?.browserId)) && makerOf(this.document) === origin
  }

  /** A new page, or a new frame in it, before any script of its own has run. Frames like that one are on many pages, and
   * those of others are left alone. */
  handleEvent() {
    if (!this.#isAwaited) return
    const { contentWindow: window } = this
    const take = thing => {
      try {
        // The page can stay open longer than somebody waits for it.
        if (Blob.isInstance(thing) && TABLE.test(thing.type) && this.#isAwaited) {
          this.sendAsyncMessage('table', thing)
          return NOTHING
        }
      } catch {
        // Nobody is there any more to take it.
      }
      return window.URL.createObjectURL(thing)
    }
    Cu.exportFunction(take, window.wrappedJSObject.URL, { defineAs: 'createObjectURL' })
  }
}
