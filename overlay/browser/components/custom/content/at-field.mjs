/* What everything needs that opens at a field of a page: an answer from the page, and the right size. */

/** Asks the page about the field that has the keyboard (actors/FieldsChild.sys.mjs). */
export const ask = async question => Services.focus.focusedContentBrowsingContext?.currentWindowGlobal?.getActor('CustomFields').sendQuery(question)

/** Whoever has made the page larger needs large letters here as well. In Easy mode they are larger already. */
export function larger() {
  const zoom = Math.min(ZoomManager.getZoomForBrowser(gBrowser.selectedBrowser), 1.5)
  return Math.max(zoom / (document.documentElement.hasAttribute('easy') ? 1.19 : 1), 1)
}

/** A list is as wide as its field, but never wider than the place of the pages, or of what an extension shows beside
 * them (fields.css). A page that is a small window has all of that place for its lists. The engine would keep them
 * inside of the window, with room for two lines. */
export function fitTo(list, { left, width }) {
  const side = document.getElementById('sidebar-box').getBoundingClientRect()
  const at = left + width / 2 - mozInnerScreenX
  const place = at > side.left && at < side.right ? side : gBrowser.tabbox.getBoundingClientRect()
  list.setConstraintRect(new DOMRect(place.left + mozInnerScreenX, place.top + mozInnerScreenY, place.width, place.height))
  // The engine only counts whole pixels. Without this the list would end a little before the field.
  list.style.setProperty('--field-width', `${Math.ceil(left + width) - Math.floor(left)}px`)
  list.style.setProperty('--field-room', `${place.width - 8}px`)
}
