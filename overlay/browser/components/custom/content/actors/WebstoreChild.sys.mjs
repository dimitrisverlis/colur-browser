/* In the Chrome Web Store the button of an extension is there, but locked, because this is not Chrome. A button of ours
 * takes its place, in the same look. The line that asks people to change to Chrome goes, because it is not so here. The
 * rest of the page stays as it is.
 *
 * The page never loads anew when somebody goes on in it, and it can build any part of itself again. So this looks whenever
 * something in it has changed, before that is painted. It goes by what the parts are, never by the names of their classes. */

const EXTENSION = /^\/detail\/(?:[^/]+\/)?([a-p]{32})(?:\/|$)/
const LOCKED = 'button:is(:disabled, [aria-disabled="true"])'

const hide = element => element.style.setProperty('display', 'none', 'important')
const isSeen = element => element.checkVisibility()

export class CustomWebstoreChild extends JSWindowActorChild {
  #watcher = null
  #willLook = false
  /** The extension of the page, and what our button should say about it now. */
  #extension = null
  #now = null
  /** Our button, and the locked one behind it. */
  #button = null
  #locked = null

  handleEvent({ type, persisted }) {
    if (type === 'DOMDocElementInserted') {
      this.#watcher?.disconnect()
      this.#watcher = new this.contentWindow.MutationObserver(() => this.#lookSoon())
      this.#watcher.observe(this.document, { childList: true, subtree: true })
      this.#lookSoon()
    } else if (persisted && this.#extension) {
      // Somebody came back to it. Meanwhile it heard nothing.
      this.sendAsyncMessage('about', { extension: this.#extension })
    }
  }

  receiveMessage({ data }) {
    if (data.extension !== this.#extension || !this.contentWindow) return
    this.#now = data
    this.#look()
    this.#show()
  }

  didDestroy() {
    this.#watcher?.disconnect()
  }

  /** The extension that the address names. */
  get #named() {
    return EXTENSION.exec(this.contentWindow.location.pathname)?.[1] ?? null
  }

  #lookSoon() {
    if (this.#willLook) return
    this.#willLook = true
    this.contentWindow.requestAnimationFrame(() => {
      this.#willLook = false
      this.#look()
    })
  }

  #look() {
    if (this.#named !== this.#extension) {
      this.#takeAway()
      this.#extension = this.#named
      this.#now = null
      this.sendAsyncMessage('about', { extension: this.#extension })
    }
    if (!this.#now) return
    if (!this.#locked?.isConnected || !isSeen(this.#button)) this.#put()
    this.#hideLine()
  }

  /** Puts our button where the locked one is. */
  #put() {
    const locked = this.#findLocked()
    if (!locked) return
    this.#takeAway()
    const button = locked.cloneNode(true)
    // Whatever the page would do with its own button. Only the look stays.
    for (const { name } of [...button.attributes]) if (name !== 'class') button.removeAttribute(name)
    button.type = 'button'
    button.addEventListener('click', event => {
      event.stopPropagation()
      // A press with the keyboard counts no clicks.
      if (event.isTrusted && !this.#now.isLocked) this.sendAsyncMessage('press', { extension: this.#named, byKey: !event.detail })
    })
    this.#button = button
    this.#locked = locked
    locked.after(button)
    hide(locked)
    this.#show()
  }

  #takeAway() {
    this.#button?.remove()
    this.#locked?.style.removeProperty('display')
    this.#button = this.#locked = null
  }

  get #title() {
    return [...this.document.querySelectorAll('h1')].find(isSeen)
  }

  /** The first locked button with words next to the title. Whatever stands under another heading is about something else. */
  #findLocked() {
    for (let part = this.#title?.parentElement; part && !part.querySelector('h2'); part = part.parentElement) {
      const locked = [...part.querySelectorAll(LOCKED)].find(button => button !== this.#button && button.textContent.trim() && isSeen(button))
      if (locked) return locked
    }
    return null
  }

  /** Above the title a line asks people to change to Chrome, and has one button, which leads there. That is not true here. */
  #hideLine() {
    const title = this.#button && this.#title
    const { DOCUMENT_POSITION_FOLLOWING } = this.contentWindow.Node
    const isCall = button => button.textContent.includes('Chrome') && button.compareDocumentPosition(title) & DOCUMENT_POSITION_FOLLOWING && isSeen(button)
    for (let part = title?.parentElement; part; part = part.parentElement) {
      const call = [...part.querySelectorAll('button')].find(isCall)
      if (!call) continue
      const line = [...part.children].find(child => child.contains(call))
      if (line.querySelectorAll('button, a').length === 1) hide(line)
      return
    }
  }

  #show() {
    if (!this.#button) return
    const { SHOW_TEXT } = this.contentWindow.NodeFilter
    const walker = this.document.createTreeWalker(this.#button, SHOW_TEXT)
    let { words } = this.#now
    while (walker.nextNode()) {
      if (!walker.currentNode.data.trim()) continue
      walker.currentNode.data = words
      words = ''
    }
    // Not switched off, or whoever uses the keyboard would lose their place.
    this.#button.ariaDisabled = String(this.#now.isLocked)
    // Paler, but the words stay easy to read.
    this.#button.style.opacity = this.#now.isLocked ? 0.85 : ''
  }
}
