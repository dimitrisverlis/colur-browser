/* The address that could not be shown. A page for a failure stands at an address of its own, and the engine writes the
 * other one into it. Neither the address in the bar nor the one of the tab is always right: when an address is badly
 * written, both are still those of the page before. */

/** `documentURI` is «about:neterror?e=…&u=…». `uri` is the address without a name and a password in it, or nothing when it is
 * badly written. */
export function failedAddress(documentURI) {
  let [, address = ''] = /[?&]u=([^&]*)/.exec(documentURI) ?? []
  try {
    address = decodeURIComponent(address)
    const uri = Services.io.newURI(address)
    // The source of a page is shown at «view-source:https://…».
    const inner = uri instanceof Ci.nsINestedURI ? uri.innermostURI : uri
    return { address, uri: inner.hasUserPass ? inner.mutate().setUserPass('').finalize() : inner }
  } catch {
    return { address, uri: null }
  }
}
