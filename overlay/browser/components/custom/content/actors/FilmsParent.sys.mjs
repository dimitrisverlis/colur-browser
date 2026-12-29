/* Hears from FilmsChild that a film loses pictures. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { spareFilms: 'resource://custom/weak-computer.sys.mjs' })

export class CustomFilmsParent extends JSWindowActorParent {
  receiveMessage({ name }) {
    if (name !== 'lost') return
    const browser = this.browsingContext.top.embedderElement
    lazy.spareFilms()
    // The film that plays goes on as it began, so the page has to open once more.
    const window = browser?.documentGlobal
    if (window?.gBrowser?.selectedBrowser === browser) browser.dispatchEvent(new window.CustomEvent('custom:films', { bubbles: true }))
  }
}
