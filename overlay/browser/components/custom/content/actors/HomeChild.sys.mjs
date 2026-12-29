/* Carries words between our home page and the window around it. Only our own page gets this. */

export class CustomHomeChild extends JSWindowActorChild {
  handleEvent({ detail }) {
    const { name, data } = JSON.parse(detail)
    this.sendAsyncMessage(name, data)
  }

  receiveMessage({ name, data }) {
    const { document, contentWindow } = this
    // The page may have been left in the meantime.
    if (!contentWindow) return
    // A photograph comes as a file, and the page gets an address for it that only it can use.
    const detail = name === 'picture' ? contentWindow.URL.createObjectURL(data) : JSON.stringify(data)
    document.dispatchEvent(new contentWindow.CustomEvent(`home:${name}`, { detail }))
  }
}
