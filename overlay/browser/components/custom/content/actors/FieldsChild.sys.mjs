/* The part of ours that stands next to a web page and knows its fields: what one of them is for, and what was
 * suggested for it. It answers for the field that has the keyboard. */

import { plain } from '../words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  FormHistoryChild: 'resource://gre/actors/FormHistoryChild.sys.mjs',
})

const BIRTH = /birth|bday|(^|[^a-z])dob([^a-z]|$)|geburt|naissance|nacimiento|nascita|gennis|gennhs|genethl|γεννησ|γεννηθ|γενεθλ/

/** Also inside the parts of a page that hide their insides. A page may have a button of its own that opens a calendar.
 * Then the keyboard is on that button. */
function fieldOf(document) {
  let field = document.activeElement
  while (field?.openOrClosedShadowRoot?.activeElement) field = field.openOrClosedShadowRoot.activeElement
  return field?.localName === 'input' ? field : document.querySelector('input:open')
}

const ANSWERS = {
  /** What stands in the field. Nobody has to know a password for this. */
  typed: field => (field.hasBeenTypePassword ? '' : field.value),

  isSecret: field => field.hasBeenTypePassword,

  /** All that the page says about its field, for people and for programs. */
  isBirth: field =>
    BIRTH.test(plain([field.name, field.id, field.autocomplete, field.placeholder, field.title, field.ariaLabel, ...[...(field.labels ?? [])].map(label => label.textContent)].join(' '))),

  /** The colours that the page suggests, red, green and blue from 0 to 1. */
  colours: field =>
    [...(field.list?.options ?? [])]
      .map(({ value }) => InspectorUtils.colorToRGBA(value))
      .filter(Boolean)
      .map(({ r, g, b }) => [r / 255, g / 255, b / 255]),

  hasPassword(field, actor) {
    const logins = actor.manager.getActor('LoginManager')
    const [, password] = logins.stateForDocument(field.ownerDocument).getUserNameAndPasswordFields(field)
    return Boolean(password)
  },

  /** Takes the chosen entry out of the list and out of the memory, as Firefox does it for the Delete key. */
  forget(field) {
    const controller = Cc['@mozilla.org/autocomplete/controller;1'].getService(Ci.nsIAutoCompleteController)
    const chosen = controller.input.popup.selectedIndex
    if (chosen < 0) return null
    const value = controller.getValueAt(chosen)
    const { matchCount } = controller
    controller.handleDelete()
    return controller.matchCount < matchCount ? { fieldname: lazy.FormHistoryChild.getInputName(field), value } : null
  },
}

export class CustomFieldsChild extends JSWindowActorChild {
  receiveMessage({ name }) {
    const field = fieldOf(this.document)
    return field && Object.hasOwn(ANSWERS, name) ? ANSWERS[name](field, this) : null
  }
}
