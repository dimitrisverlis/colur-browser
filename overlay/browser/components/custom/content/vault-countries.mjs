/* Countries, for addresses. In the file each of them is a word of two letters, as pages want it, and somebody reads and types its name. */

import { language } from './texts.mjs'
import { plain } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { FormAutofill: 'resource://autofill/FormAutofill.sys.mjs' })

const names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' })
const english = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
const isCode = words => /^[a-z]{2}$/i.test(words)

/** Its name, or what stands there when it is none of them. */
export const countryName = words => (isCode(words) ? names.of(words.toUpperCase()) : undefined) ?? words

/** All of them by name, for the list below the field. */
export const allCountries = () => [...lazy.FormAutofill.countries.keys()].map(code => names.of(code)).filter(Boolean).sort((one, other) => one.localeCompare(other, language))

/** Its two letters out of what somebody has typed, in Greek or in English, and otherwise just that. */
export function countryCode(typed) {
  const wanted = plain(typed.trim())
  if (isCode(wanted) && names.of(wanted.toUpperCase())) return wanted.toUpperCase()
  const found = [...lazy.FormAutofill.countries.keys()].find(code => [names.of(code), english.of(code)].some(name => name && plain(name) === wanted))
  return found ?? typed.trim()
}
