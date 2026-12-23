/* What everything needs that opens at a field of a page: an answer from the page, and the right size. */

/** Asks the page about the field that has the keyboard (actors/FieldsChild.sys.mjs). */
export const ask = async question => Services.focus.focusedContentBrowsingContext?.currentWindowGlobal?.getActor('CustomFields').sendQuery(question)

/** Whoever has made the page larger needs large letters here as well. In Easy mode they are larger already. */
export function larger() {
  const zoom = Math.min(ZoomManager.getZoomForBrowser(gBrowser.selectedBrowser), 1.5)
  return Math.max(zoom / (document.documentElement.hasAttribute('easy') ? 1.19 : 1), 1)
}

/** A list is as wide as its field, but never wider than the page (fields.css). The engine only counts whole pixels.
 * Without this the list would end a little before the field. */
export function fitTo(list, { left, width }) {
  list.style.setProperty('--field-width', `${Math.ceil(left + width) - Math.floor(left)}px`)
  list.style.setProperty('--field-room', `${gBrowser.selectedBrowser.clientWidth - 8}px`)
}
