/* What opens at a field of a web page. Firefox knows when, and what the page wants. How it looks, what it says and
 * what helps a little more comes from us. */

import { larger } from './at-field.mjs'
import { buildDropDown } from './drop-down.mjs'
import { buildPickerPanels } from './picker-panels.mjs'
import { buildSavedDetails } from './saved-details.mjs'
import { buildSuggestions } from './suggestions.mjs'
import { buildWrongField } from './wrong-field.mjs'

/** These take their size from fields.css. */
const LISTS = '#PopupAutoComplete, #ContentSelectDropdownPopup, #invalid-form-popup'

export function buildFields() {
  document.addEventListener('popupshowing', ({ target: list }) => list.matches(LISTS) && list.style.setProperty('--larger', larger()))
  buildPickerPanels()
  buildSuggestions()
  buildSavedDetails()
  buildDropDown()
  buildWrongField()
}
