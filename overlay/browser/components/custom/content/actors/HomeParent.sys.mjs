/* The other end of HomeChild: hands what the home page says to the window that shows it. */

/** What answers for the home pages of each window. */
export const homes = new WeakMap()

export class CustomHomeParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    const browser = this.browsingContext.top.embedderElement
    // Somebody can close the tab before the answer is there.
    homes.get(browser?.documentGlobal)?.(browser, name, data, (answer, what = 'hear') => this.isGone || this.sendAsyncMessage(what, answer))
  }

  didDestroy() {
    this.isGone = true
  }
}
