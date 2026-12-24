/* The part of ours that stands next to the pages for failures (error-page.mjs). It tells them what only the engine knows
 * about the failure, and carries their few wishes to the browser. */

import { failedAddress } from 'resource://custom/actors/failed-address.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  SafeBrowsing: 'resource://gre/modules/SafeBrowsing.sys.mjs',
})

const { prefs } = Services

export class CustomErrorChild extends JSWindowActorChild {
  #isGone = false

  didDestroy() {
    this.#isGone = true
  }

  async handleEvent({ type, detail }) {
    // In a private window everything of ours is dark, and not only after a white moment.
    if (type === 'DOMDocElementInserted') return this.document.documentElement.toggleAttribute('private', this.browsingContext.usePrivateBrowsing)
    const { id, name } = JSON.parse(detail)
    // These are known at once, and the page waits for them before it shows anything.
    if (name === 'facts') this.#answer(id, this.#facts())
    else this.#answer(id, await this.sendQuery(name).catch(() => null))
  }

  #answer(id, answer) {
    // Whoever asked may have left in the meantime. After that the engine does not even let anybody look.
    if (this.#isGone || !this.contentWindow) return
    const { document, contentWindow } = this
    document.dispatchEvent(new contentWindow.CustomEvent('error:hear', { detail: JSON.stringify({ id, answer }) }))
  }

  #facts() {
    const { uri } = failedAddress(this.document.documentURI)
    const { failedChannel: channel } = this.docShell
    return {
      language: Services.locale.appLocaleAsBCP47,
      /** The name of the site in its own letters, as far as the engine thinks that nobody can be fooled by them. */
      site: /^https?$/.test(uri?.scheme) ? uri.displayHostPort : null,
      failure: channel?.status ? ChromeUtils.getXPCOMErrorName(channel.status) : null,
      isPlain: !(channel instanceof Ci.nsIHttpChannel) || channel.requestMethod === 'GET',
      reported: channel instanceof Ci.nsIClassifiedChannel && channel.matchedList ? this.#reported(uri, channel) : null,
    }
  }

  /** Who says that a page is dangerous, and where to tell them that they are wrong. */
  #reported(uri, { matchedList: list, matchedProvider: provider }) {
    const of = name => prefs.getStringPref(`browser.safebrowsing.provider.${provider}.${name}`, '')
    const bare = uri.mutate().setQuery('').finalize().spec
    const kind = { deceptiveBlocked: 'PhishMistake', malwareBlocked: 'MalwareMistake' }[/[?&]e=(\w+)/.exec(this.document.documentURI)?.[1]]
    return {
      by: of('advisoryName'),
      at: of('advisoryURL'),
      about: of('reportURL') && of('reportURL') + encodeURIComponent(bare),
      mistake: kind ? lazy.SafeBrowsing.getReportURL(kind, { list, provider, uri: bare }) : null,
    }
  }
}
