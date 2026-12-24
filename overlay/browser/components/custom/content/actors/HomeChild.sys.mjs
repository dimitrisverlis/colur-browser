/* Carries words between our home page and the window around it. Only our own page gets this. */

export class CustomHomeChild extends JSWindowActorChild {
  handleEvent({ detail }) {
    const { name, data } = JSON.parse(detail)
    this.sendAsyncMessage(name, data)
  }

  receiveMessage({ data }) {
    const { document, contentWindow } = this
    // The page may have been left in the meantime.
    if (!contentWindow) return
    document.dispatchEvent(new contentWindow.CustomEvent('home:hear', { detail: JSON.stringify(data) }))
  }
}
