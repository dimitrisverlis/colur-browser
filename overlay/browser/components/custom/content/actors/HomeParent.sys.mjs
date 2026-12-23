/* The other end of HomeChild: hands what the home page says to the window that shows it. */

/** What answers for the home pages of each window. */
export const homes = new WeakMap()

export class CustomHomeParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    const browser = this.browsingContext.top.embedderElement
    homes.get(browser?.documentGlobal)?.(browser, name, data, answer => this.sendAsyncMessage('hear', answer))
  }
}
