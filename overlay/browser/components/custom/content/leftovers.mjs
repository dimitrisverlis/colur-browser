/* A few panels still have Firefox's look. Its style files are read only when the first of them is about to open,
 * so a window in which none of them ever opens holds nothing of it. */

/** These look like ours already. The last two hold what extensions show. */
const OURS = '#tab-preview-panel, #notification-popup, #invalid-form-popup, #PopupAutoComplete, #DateTimePickerPanel, #ColorPickerPanel, #customizationui-widget-panel, .browser-extension-panel'

export function buildLeftovers() {
  const read = ({ target }) => {
    if (target.localName !== 'panel' || target.matches(OURS)) return
    document.removeEventListener('popupshowing', read, true)
    windowUtils.loadSheetUsingURIString('chrome://custom/content/leftovers.css', windowUtils.AUTHOR_SHEET)
  }
  document.addEventListener('popupshowing', read, true)
}
