/* Carries words between the page about a page that stopped and the other end, which knows more about it. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

export class CustomCrashedChild extends JSWindowActorChild {
  handleEvent({ type, detail }) {
    if (type === 'DOMDocElementInserted') {
      // The page needs these from the first moment on, and cannot ask for them.
      const root = this.document.documentElement
      root.lang = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
      root.toggleAttribute('private', lazy.PrivateBrowsingUtils.isContentWindowPrivate(this.contentWindow))
      return
    }
    const { name, data } = JSON.parse(detail)
    this.sendAsyncMessage(name, data)
  }

  receiveMessage({ name, data }) {
    const { document, contentWindow } = this
    // The page may have been left in the meantime.
    if (!contentWindow) return
    document.dispatchEvent(new contentWindow.CustomEvent('crashed:hear', { detail: JSON.stringify({ name, data }) }))
  }
}
