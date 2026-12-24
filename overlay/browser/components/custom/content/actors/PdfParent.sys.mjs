/* The other end of PdfChild. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Downloads: 'resource://gre/modules/Downloads.sys.mjs' })

const SAVED = 'pdfjs:saveComplete'

export class CustomPdfParent extends JSWindowActorParent {
  /** Hears of every save that is over, once this page has begun with one. */
  #listener = null

  receiveMessage({ name }) {
    if (name === 'pdf:find') this.#openFind()
    else this.#listen()
  }

  #openFind() {
    const browser = this.browsingContext.top.embedderElement
    const window = browser?.documentGlobal
    if (window?.gBrowser.selectedBrowser === browser) window.gLazyFindCommand('onFindCommand')
  }

  #listen() {
    if (this.#listener) return
    // Other pages save too. PdfjsParent says whose file it was, and from which address it was taken.
    this.#listener = (whose, _topic, address) => whose === this.browsingContext && this.#tell(address)
    Services.obs.addObserver(this.#listener, SAVED)
  }

  /** The news also comes when somebody was asked for a place and changed their mind. So the list of downloads has to know
   * the file too. */
  async #tell(address) {
    const all = await (await lazy.Downloads.getList(lazy.Downloads.ALL)).getAll()
    const isThere = all.some(({ source, succeeded }) => source.url === address && succeeded)
    if (isThere && this.#listener) this.sendAsyncMessage('pdf:saved', address)
  }

  didDestroy() {
    if (this.#listener) Services.obs.removeObserver(this.#listener, SAVED)
    this.#listener = null
  }
}
