/* «Μόνο το κείμενο» has an address of its own (about:reader?url=…), but to whoever reads it the text belongs to the page
 * that it came from. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ReaderMode: 'moz-src:///toolkit/components/reader/ReaderMode.sys.mjs',
})

/** The page behind such an address. Every other address is already its own. */
export const behindText = uri => (uri.spec.startsWith('about:reader?') && lazy.ReaderMode.getOriginalUrlObjectForDisplay(uri.spec)) || uri

/** The address of the page that a browser shows, or whose text it shows. Somebody may have signed in with a name and a password
 * in the address. Those are never shown, copied or given away. */
export const uriOf = ({ currentURI }) => Services.io.createExposableURI(behindText(currentURI))
