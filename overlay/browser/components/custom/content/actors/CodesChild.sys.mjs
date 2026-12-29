/* The part of ours that stands in a page and knows a field for a one-time code when somebody goes there. Some sites have one field for it, and some one for
 * each digit. */

import { plain } from '../words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { GenericAutocompleteItem: 'resource://gre/modules/FillHelpers.sys.mjs' })

const fields = Cc['@mozilla.org/satchel/form-fill-controller;1'].getService(Ci.nsIFormFillController)

const KINDS = ['text', 'tel', 'number', 'password', '']
/** Words for such a field, as `plain` writes them: without accents, in small letters, and with only one kind of sigma. */
const WORDS =
  /(^|[^a-z])(otp|totp|mfa|2fa|tfa|sms.?code|one.?time|two.?factor|2.?factor|two.?step|2.?step|multi.?factor|verif\w*.?(code|pin|number)|(auth\w*|login|sign.?in|confirm\w*|security|access|email|phone).?code|code.?(from|sent)|authenticator|passcode)|κωδικ[α-ω]* (μιασ χρησησ|επαληθευσησ|επιβεβαιωσησ|ασφαλειασ|ελεγχου|πιστοποιησησ|sms)|επαληθευσησ? (σε )?δυο|μιασ χρησησ/
/** And for what looks like one and is none: the digits on the back of a card, a code for a country, for a discount, for the post. */
const OTHERS = /cvv|cvc|csc|card|καρτ|post.?(al)?.?code|zip|ταχυδρ|country|χωρα|promo|coupon|discount|κουπον|gift|voucher|area.?code|captcha|invite|referral|barcode|qr/

const wordsOf = field => plain([field.name, field.id, field.placeholder, field.title, field.ariaLabel, ...[...(field.labels ?? [])].map(label => label.textContent)].join(' ')).slice(0, 2000)

const isText = field => field.localName === 'input' && KINDS.includes(field.type) && !field.readOnly && !field.disabled

/** The page says so itself, in the way that the rules for pages have for it. */
const isNamed = field => (field.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes('one-time-code')

/** The fields for single digits that stand together with this one, in their order. */
function digitsAround(field) {
  if (field.maxLength !== 1) return []
  let around = field.parentElement
  for (let up = 0; up < 4 && around; up++, around = around.parentElement) {
    const all = [...around.querySelectorAll('input')].filter(one => isText(one) && one.maxLength === 1)
    if (all.length >= 4) return all.length <= 10 ? all : []
  }
  return []
}

/** Nothing, 'sure' or 'maybe'. */
function howSure(field) {
  if (!isText(field)) return null
  const together = digitsAround(field)
  if (isNamed(field) || together.some(isNamed)) return 'sure'
  // A password has more letters than any code, and so has a field for the name of a street.
  if (field.maxLength > 0 && field.maxLength < 4 && !together.length) return null
  if (field.maxLength > 10 && field.maxLength < 1000) return null
  const words = [field, ...together].map(wordsOf).join(' ')
  const form = field.form
  if (OTHERS.test(words) || form?.querySelector('input[autocomplete*="cc-"]')) return null
  return WORDS.test(words) ? 'maybe' : null
}

/** What the engine shows as the list below a field. */
class Lines {
  QueryInterface = ChromeUtils.generateQI(['nsIAutoCompleteResult'])
  searchResult = Ci.nsIAutoCompleteResult.RESULT_SUCCESS
  defaultIndex = 0
  errorDescription = ''

  constructor(searchString, lines) {
    this.searchString = searchString
    this.lines = lines.map(({ label, secondary, fillMessageName, fillMessageData }) => new lazy.GenericAutocompleteItem('', label, secondary, fillMessageName, fillMessageData))
  }

  get matchCount() {
    return this.lines.length
  }
  getValueAt = at => this.lines[at].value
  getLabelAt = at => this.lines[at].label
  getCommentAt = at => this.lines[at].comment
  getStyleAt = at => this.lines[at].style
  getImageAt = at => this.lines[at].image ?? ''
  getFinalCompleteValueAt = at => this.lines[at].value
  isRemovableAt = () => false
  removeValueAt = () => false
}

export class CustomCodesChild extends JSWindowActorChild {
  /** The field for which the list was asked last. */
  #field = null
  /** Each of them was opened by itself only once. */
  #opened = new WeakSet()

  handleEvent({ composedTarget: field }) {
    if (!howSure(field)) return
    this.manager.getActor('AutoComplete').markAsAutoCompletableField(field, this)
    if (this.#opened.has(field) || field.value) return
    this.#opened.add(field)
    // The engine has to see the field first.
    Services.tm.dispatchToMainThread(() => {
      if (field.isConnected && field.ownerDocument.hasFocus() && !field.value) fields.QueryInterface(Ci.nsIFormFillController).showPopup()
    })
  }

  receiveMessage({ name, data }) {
    if (name === 'fill') this.#fill(data.code)
    else if (name === 'again') {
      const input = fields.QueryInterface(Ci.nsIAutoCompleteInput)
      input.controller.resetInternalState()
      fields.showPopup()
    }
  }

  #fill(code) {
    const field = this.#field?.deref()
    if (!field?.isConnected) return
    const together = digitsAround(field)
    if (!together.length) return field.setUserInput(code)
    // Some pages go on to the next field by themselves.
    const from = together.length === code.length ? 0 : Math.max(0, together.indexOf(field))
    for (const [at, digit] of [...code].entries()) together[from + at]?.setUserInput(digit)
  }

  /* ---- What the engine asks of everybody who has something for a field (AutoCompleteChild.sys.mjs) */

  actorName = 'CustomCodes'

  shouldSearchForAutoComplete(field) {
    return Boolean(howSure(field))
  }

  getAutoCompleteSearchOption(field) {
    this.#field = new WeakRef(field)
    return { isSure: howSure(field) === 'sure' }
  }

  searchResultToAutoCompleteResult(typed, _field, found) {
    return found ? new Lines(typed, found.lines) : null
  }
}
