/* The other end of WebstoreChild: tells a page of the Chrome Web Store what its button should say, also when the extension
 * comes or goes in another way, and hands a press to the window that shows the page. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  follow: 'resource://custom/webstore.sys.mjs',
  text: 'resource://custom/texts.mjs',
  twinOf: 'resource://custom/webstore.sys.mjs',
  whereIs: 'resource://custom/webstore.sys.mjs',
})

/** What answers in each window (webstore-page.mjs). */
export const stores = new WeakMap()

export class CustomWebstoreParent extends JSWindowActorParent {
  /** The extension that the page is about now, and what ends the news about it. */
  #extension = null
  #end = null

  receiveMessage({ name, data: { extension, byKey } }) {
    const browser = this.browsingContext.top.embedderElement
    const store = stores.get(browser?.documentGlobal)
    if (name === 'press') {
      store?.press(extension, browser, byKey)
      return
    }
    this.#extension = extension
    this.#end ??= lazy.follow(() => this.#tell())
    this.#tell()
    store?.goesOn(browser)
  }

  didDestroy() {
    this.#extension = null
    this.#end?.()
  }

  async #tell() {
    const extension = this.#extension
    if (!extension) return
    const place = await lazy.whereIs(extension)
    if (extension !== this.#extension) return
    const { button, covered } = lazy.text.webstore
    const isLocked = place === 'coming' || place === 'covered'
    this.sendAsyncMessage('now', { extension, words: button[place] ?? covered(lazy.twinOf(extension).name), isLocked })
  }
}
