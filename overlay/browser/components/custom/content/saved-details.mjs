/* The addresses and the cards that the browser fills in. It asks to keep them when they are typed into a page. In this
 * window they can be seen and deleted. Whoever has the locked file finds them there, with everything else (vault.mjs). */

import { icon, iconTile, make } from './make.mjs'
import { sureButton } from './setting-rows.mjs'
import { language } from './texts.mjs'
import { isVaultOn, openVault } from './vault.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  areInEngine: 'resource://custom/vault-forms.sys.mjs',
  CreditCard: 'resource://gre/modules/CreditCard.sys.mjs',
  formAutofillStorage: 'resource://autofill/FormAutofillStorage.sys.mjs',
})

const WORDS = {
  el: {
    addresses: { title: 'Διευθύνσεις', none: 'Δεν έχετε αποθηκευμένες διευθύνσεις', hint: 'Όταν γράφετε μια διεύθυνση σε μια σελίδα, θα σας ρωτάμε αν θέλετε να τη θυμόμαστε.' },
    creditCards: { title: 'Κάρτες', none: 'Δεν έχετε αποθηκευμένες κάρτες', hint: 'Όταν πληρώνετε σε μια σελίδα, θα σας ρωτάμε αν θέλετε να θυμόμαστε την κάρτα.' },
    until: date => `έως ${date}`,
    erase: ['Διαγραφή', 'Ναι, διαγραφή'],
  },
  en: {
    addresses: { title: 'Addresses', none: 'You have no saved addresses', hint: 'When you type an address into a page, we will ask whether to remember it.' },
    creditCards: { title: 'Cards', none: 'You have no saved cards', hint: 'When you pay on a page, we will ask whether to remember the card.' },
    until: date => `until ${date}`,
    erase: ['Delete', 'Yes, delete'],
  },
}
const words = WORDS[language]

/** What is said about one of them: a picture, a name, and the rest of it. */
const ABOUT = {
  addresses: one => ({
    picture: iconTile('map-pin'),
    title: one.name || one.organization || one.email || one.tel,
    note: [one['street-address']?.replaceAll('\n', ', '), one['address-level2'], one['postal-code'], one['country-name']].filter(Boolean).join(', '),
  }),
  creditCards: one => ({
    picture: make('img', { className: 'field-card', src: lazy.CreditCard.getCreditCardLogo(one['cc-type']), alt: '' }),
    title: `•••• ${one['cc-number'].slice(-4)}`,
    note: [one['cc-name'], one['cc-exp'] && words.until(one['cc-exp'].split('-').reverse().join('/'))].filter(Boolean).join('  ·  '),
  }),
}

async function fill({ body, closed: { signal } }, kind) {
  const list = make('ul', { className: 'glass-list' })
  body.append(list)
  await lazy.formAutofillStorage.initialize()
  const storage = lazy.formAutofillStorage[kind]

  const row = one => {
    const { picture, title, note } = ABOUT[kind](one)
    const about = make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, title), make('span', { className: 'glass-note' }, note))
    return make('li', { className: 'glass-row' }, picture, about, sureButton(...words.erase, () => storage.remove(one.guid)))
  }
  const show = async () => {
    const all = await storage.getAll()
    if (signal.aborted) return
    list.replaceChildren(...all.map(row))
    const { none, hint } = words[kind]
    if (!all.length) list.append(make('div', { className: 'glass-empty' }, icon(kind === 'addresses' ? 'map-pin' : 'credit-card'), make('strong', {}, none), make('p', {}, hint)))
  }
  Services.obs.addObserver(show, 'formautofill-storage-changed')
  signal.addEventListener('abort', () => Services.obs.removeObserver(show, 'formautofill-storage-changed'))
  show()
}

/** The names under which Firefox asks for them (FormAutofillPreferences.sys.mjs), and how the locked file calls them. */
const PARTS = { 'privacy-address-autofill': ['addresses', 'map-pin', 'address'], 'privacy-payment-methods-autofill': ['creditCards', 'credit-card', 'card'] }

async function openDetails([kind, picture, group]) {
  if (isVaultOn() && !(await lazy.areInEngine(kind))) return openVault({ group })
  return openWindow({ id: kind, title: words[kind].title, icon: picture, fill: win => fill(win, kind) })
}

export function buildSavedDetails() {
  // By then the way to our settings is laid (lead.mjs).
  window.addEventListener(
    'load',
    () => {
      const { openPreferences } = window
      window.openPreferences = part => {
        return Object.hasOwn(PARTS, part) ? openDetails(PARTS[part]).catch(console.error) : openPreferences(part)
      }
    },
    { once: true },
  )
}
