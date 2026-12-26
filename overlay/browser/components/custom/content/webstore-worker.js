/* In Chrome the background of an extension is a worker, which has neither a window nor a document. Many extensions look for these names to find
 * out where they are, and some give them to themselves. Here it is a page (webstore-scripts.sys.mjs), and a page cannot get rid of them. Only
 * this script can, in our own build of the engine (patches/webstore-worker.patch). In Mozilla's, which the quick build uses, both stay.
 * Web pages can load this file too, and keep what they have. */
if (location.protocol === 'moz-extension:') {
  delete globalThis.document
  delete globalThis.window
}
