/* Shows our home page at about:home and about:newtab. It takes the place of Firefox's file with this name. */

const { ALLOW_SCRIPT, URI_CAN_LOAD_IN_PRIVILEGEDABOUT_PROCESS, URI_MUST_LOAD_IN_CHILD, URI_SAFE_FOR_UNTRUSTED_CONTENT } = Ci.nsIAboutModule

export class AboutNewTabRedirectorStub {
  QueryInterface = ChromeUtils.generateQI(['nsIAboutModule'])

  newChannel(address, loadInfo) {
    const channel = Services.io.newChannelFromURIWithLoadInfo(this.getChromeURI(), loadInfo)
    channel.originalURI = address
    return channel
  }

  // It has no more rights than any web page. What it shows it hears from the window.
  getURIFlags() {
    return ALLOW_SCRIPT | URI_CAN_LOAD_IN_PRIVILEGEDABOUT_PROCESS | URI_MUST_LOAD_IN_CHILD | URI_SAFE_FOR_UNTRUSTED_CONTENT
  }

  getChromeURI() {
    return Services.io.newURI('chrome://custom/content/home.html')
  }
}
