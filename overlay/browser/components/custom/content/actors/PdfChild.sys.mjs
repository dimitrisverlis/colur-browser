/* What the reader for PDF files cannot do on its own: open the card that finds a word, which belongs to the window and is the
 * same on every page, and hear whether a file was really saved. */

export class CustomPdfChild extends JSWindowActorChild {
  handleEvent({ type }) {
    // Any page can send an event with these names. Only the reader is heard.
    if (this.document.nodePrincipal.originNoSuffix === 'resource://pdf.js') this.sendAsyncMessage(type)
  }

  receiveMessage({ name, data: detail }) {
    const { document, contentWindow } = this
    // The page may have been left in the meantime.
    if (!contentWindow) return
    document.dispatchEvent(new contentWindow.CustomEvent(name, Cu.cloneInto({ detail }, contentWindow)))
  }
}
