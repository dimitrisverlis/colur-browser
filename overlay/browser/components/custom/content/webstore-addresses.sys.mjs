/* chrome-extension:// is what Chrome calls the files of an extension. Many extensions have this word written down in their
 * scripts and styles. The files of a package stay as they are, so here the engine learns what the word means: for the
 * extension itself the same file under its address here. Web pages get nothing by it, or they could find out which
 * extensions somebody has. */

const { URI_DANGEROUS_TO_LOAD, URI_IS_LOCAL_RESOURCE, URI_LOADABLE_BY_EXTENSIONS } = Ci.nsIProtocolHandler
const SCHEME = 'chrome-extension'

/** An extension by the name that it has in Chrome, or by the one that it has here. */
const isCalled = ({ id, mozExtensionHostname }, name) => name === mozExtensionHostname || (name.length === 32 && id.startsWith(`${name}@`))

/** Who can ask the browser itself, by window and extension. */
const asking = new Map()
const placeOf = (window, { id }) => `${window} ${id}`

/** The small picture of a website, which Chrome gives to extensions under such an address: _favicon/?pageUrl=…&size=32. It
 * lies in the main process, so this answers with a pipe through which it will come. */
function picture(address, loadInfo, extension) {
  const { pageUrl, size } = Object.fromEntries(new URLSearchParams(address.query))
  const pipe = Cc['@mozilla.org/pipe;1'].createInstance(Ci.nsIPipe)
  pipe.init(true, true, 0, 0xffffffff)
  const channel = Cc['@mozilla.org/network/input-stream-channel;1'].createInstance(Ci.nsIInputStreamChannel)
  channel.setURI(address)
  channel.contentStream = pipe.inputStream
  Object.assign(channel.QueryInterface(Ci.nsIChannel), { contentType: 'image/png', loadInfo })
  // To a page of the extension it counts as a file of its own.
  if (loadInfo.triggeringPrincipal.addonPolicy) channel.owner = loadInfo.triggeringPrincipal
  const ask = asking.get(placeOf(loadInfo.innerWindowID, extension))
  ask('icon', pageUrl, Number(size) || undefined)
    .then(signs => pipe.outputStream.write(signs, signs.length))
    .finally(() => pipe.outputStream.close())
  return channel
}

const handler = {
  QueryInterface: ChromeUtils.generateQI(['nsIProtocolHandler']),
  scheme: SCHEME,
  allowPort: () => false,
  newChannel(address, loadInfo) {
    const { addonPolicy, contentScriptAddonPolicy } = loadInfo.triggeringPrincipal
    const extension = addonPolicy ?? contentScriptAddonPolicy
    if (!extension || !isCalled(extension, address.host)) throw Components.Exception('Not a file of this extension', Cr.NS_ERROR_FILE_NOT_FOUND)
    if (address.filePath === '/_favicon/') return picture(address, loadInfo, extension)
    // Whether a script in a web page may load it there, the engine checks with the real address.
    return Services.io.newChannelFromURIWithLoadInfo(Services.io.newURI(extension.getURL(address.pathQueryRef)), loadInfo)
  },
}

export const WebstoreAddresses = {
  /** Once in every process that has pages of such extensions or pages of the web. Not in the main process: it opens whole
   * pages, and comes down when the address of one turns into another. */
  learn() {
    Services.io.registerProtocolHandler(SCHEME, handler, URI_DANGEROUS_TO_LOAD | URI_IS_LOCAL_RESOURCE | URI_LOADABLE_BY_EXTENSIONS, -1)
    this.learn = () => {}
  },

  /** Remembers how one place of an extension asks the browser itself. */
  know(context, ask) {
    const place = placeOf(context.innerWindowID, context.extension)
    asking.set(place, ask)
    context.callOnClose({ close: () => asking.delete(place) })
  },

  /** The text of a style file. Such files are also read for web pages, which may not use the word. */
  inStyle: (extension, text) => text.replace(/chrome-extension:\/\/([^/\s"')]+)\//g, (whole, name) => (isCalled(extension, name) ? extension.getURL() : whole)),
}
