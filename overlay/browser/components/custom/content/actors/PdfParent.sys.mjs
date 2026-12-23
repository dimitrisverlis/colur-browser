/* The other end of PdfChild. */

const SAVED = 'pdfjs:saveComplete'

export class CustomPdfParent extends JSWindowActorParent {
  #waiting = null

  receiveMessage({ name }) {
    if (name === 'pdf:find') this.#openFind()
    else this.#waitForSaved()
  }

  #openFind() {
    const browser = this.browsingContext.top.embedderElement
    const window = browser?.documentGlobal
    if (window?.gBrowser.selectedBrowser === browser) window.gLazyFindCommand('onFindCommand')
  }

  /** Whoever is asked where to put the file can also change their mind. Then this is not heard until the next time.
   * Another file can be saved in the meantime: PdfjsParent says whose it was. */
  #waitForSaved() {
    if (this.#waiting) return
    this.#waiting = whose => {
      if (whose !== this.browsingContext) return
      this.#stopWaiting()
      this.sendAsyncMessage('pdf:saved')
    }
    Services.obs.addObserver(this.#waiting, SAVED)
  }

  #stopWaiting() {
    if (this.#waiting) Services.obs.removeObserver(this.#waiting, SAVED)
    this.#waiting = null
  }

  didDestroy() {
    this.#stopWaiting()
  }
}
