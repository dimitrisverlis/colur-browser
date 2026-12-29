/* Certificates: those by which a page knows who somebody is, and authorities that somebody has added. The hundreds that come with the engine do
 * not stand here, because nobody has to decide anything about them. */

import { inTheMiddle } from './geometry.mjs'
import { make, wordButton } from './make.mjs'
import { about, sureButton } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const WORDS = {
  el: {
    title: 'Πιστοποιητικά',
    own: 'Δικά σας',
    ownHint: 'Με αυτά κάποιες σελίδες ξέρουν ποιος είστε. Όσα έχει ο υπολογιστής σας ισχύουν κι εδώ, και τα αλλάζετε στις ρυθμίσεις του.',
    noOwn: 'Κανένα',
    added: 'Αρχές που προσθέσατε',
    noAdded: 'Καμία',
    by: name => `Από: ${name}`,
    until: when => `ισχύει μέχρι ${when}`,
    over: when => `έληξε ${when}`,
    remove: 'Διαγραφή',
    sure: 'Ναι, διαγραφή',
    addOwn: 'Προσθήκη δικού σας',
    addOwnHint: 'Αρχείο .p12 ή .pfx, με τον κωδικό του.',
    addTheirs: 'Προσθήκη αρχής',
    addTheirsHint: 'Αρχείο .crt, .cer ή .pem, συνήθως από τη δουλειά ή το σχολείο σας.',
    choose: 'Επιλογή αρχείου',
    password: 'Ο κωδικός του αρχείου',
    wrongPassword: 'Ο κωδικός δεν ταιριάζει σε αυτό το αρχείο',
    unread: 'Το αρχείο δεν διαβάζεται, ή δεν έχει πιστοποιητικό',
    here: 'Υπάρχει ήδη εδώ',
    came: name => `Προστέθηκε: ${name}`,
    trust: name => `Να εμπιστεύεται ο browser όσα υπογράφει: ${name};`,
    trustHint: 'Όποιος έχει αυτή την αρχή μπορεί να διαβάζει ό,τι στέλνετε σε κάθε σελίδα, και τους κωδικούς σας. Μόνο αν σας το ζήτησε κάποιος που εμπιστεύεστε.',
    trustYes: 'Ναι, την εμπιστεύομαι',
  },
  en: {
    title: 'Certificates',
    own: 'Your own',
    ownHint: 'Some pages know by them who you are. Those that your computer has count here too, and are changed in its settings.',
    noOwn: 'None',
    added: 'Authorities that you have added',
    noAdded: 'None',
    by: name => `From: ${name}`,
    until: when => `good until ${when}`,
    over: when => `ended on ${when}`,
    remove: 'Delete',
    sure: 'Yes, delete it',
    addOwn: 'Add one of your own',
    addOwnHint: 'A .p12 or .pfx file, with its password.',
    addTheirs: 'Add an authority',
    addTheirsHint: 'A .crt, .cer or .pem file, mostly from your work or your school.',
    choose: 'Choose the file',
    password: 'The password of the file',
    wrongPassword: 'The password does not fit this file',
    unread: 'The file cannot be read, or has no certificate in it',
    here: 'It is here already',
    came: name => `Added: ${name}`,
    trust: name => `Shall the browser trust whatever is signed by: ${name}?`,
    trustHint: 'Whoever has this authority can read what you send to every page, and your passwords. Only if somebody whom you trust has asked you to.',
    trustYes: 'Yes, I trust it',
  },
}
const words = WORDS[language]

const store = () => Cc['@mozilla.org/security/x509certdb;1'].getService(Ci.nsIX509CertDB)
const { CA_CERT, USER_CERT } = Ci.nsIX509Cert
const { ERROR_BAD_PASSWORD, ERROR_PKCS12_CERT_COLLISION, ERROR_PKCS12_DUPLICATE_DATA, Success, TRUSTED_SSL } = Ci.nsIX509CertDB
/** Trusted for websites, and for nothing else. */
const FOR_PAGES = 'C,,'
/** Where the engine keeps those that somebody has added, and not those that came with it. */
const isAdded = cert => cert.certType & CA_CERT && store().isCertTrusted(cert, CA_CERT, TRUSTED_SSL) && !/builtin/i.test(cert.tokenName)
/** Those of Windows lie in a place that has this name. They are not ours to delete. */
const isOwn = cert => cert.certType & USER_CERT && !cert.tokenName.startsWith('OS Client Cert')

const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' })
const nameOf = cert => cert.displayName || cert.commonName || cert.organization || cert.subjectName

async function choose(title, endings) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, title, Ci.nsIFilePicker.modeOpen)
  picker.appendFilter(title, endings)
  picker.appendFilters(Ci.nsIFilePicker.filterAll)
  return (await new Promise(resolve => picker.open(resolve))) === Ci.nsIFilePicker.returnOK ? picker.file : null
}

/** The first one in a file, which can hold it as bytes or as letters between two lines. */
async function readFrom(path) {
  const bytes = await IOUtils.read(path)
  const [, letters] = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(new TextDecoder('latin1').decode(bytes)) ?? []
  return letters ? letters.replace(/\s+/g, '') : bytes.toBase64()
}

function fill(win) {
  const place = make('div', { className: 'moving' })
  win.body.classList.add('moving-body')
  win.body.append(place)
  const note = make('p', { className: 'set-hint set-wrong', role: 'status' })
  const group = (title, hint, ...rows) => make('section', { className: 'set-group' }, make('h4', {}, title), hint ? make('p', { className: 'set-hint set-first' }, hint) : null, make('div', { className: 'set-panel' }, ...rows))
  const asked = make('div', { className: 'set-panel', hidden: true })

  function row(cert) {
    const { notAfter } = cert.validity
    const end = new Date(notAfter / 1000)
    const facts = [words.by(cert.issuerOrganization || cert.issuerCommonName || cert.issuerName), end < new Date() ? words.over(day.format(end)) : words.until(day.format(end))].join('  ·  ')
    return make(
      'div',
      { className: 'set-row' },
      about('signature', nameOf(cert), facts),
      sureButton(words.remove, words.sure, () => {
        store().deleteCertificate(cert)
        setTimeout(show)
      }),
    )
  }
  const nothing = sentence => make('div', { className: 'set-row' }, make('span', { className: 'set-about set-hint' }, sentence))

  function show() {
    const all = store().getCerts()
    const [own, added] = [all.filter(isOwn), all.filter(isAdded)]
    place.replaceChildren(
      asked,
      note,
      group(words.own, words.ownHint, ...(own.length ? own.map(row) : [nothing(words.noOwn)]), make('div', { className: 'set-row' }, about('plus', words.addOwn, words.addOwnHint), wordButton(words.choose, addOwn))),
      group(words.added, null, ...(added.length ? added.map(row) : [nothing(words.noAdded)]), make('div', { className: 'set-row' }, about('plus', words.addTheirs, words.addTheirsHint), wordButton(words.choose, addTheirs))),
    )
  }

  /** A question stands on top until somebody has answered it. */
  function ask(...parts) {
    note.textContent = ''
    asked.replaceChildren(...parts)
    asked.hidden = !parts.length
    win.body.scrollTop = 0
  }

  async function addOwn() {
    const file = await choose(words.addOwn, '*.p12; *.pfx')
    if (!file) return
    const field = make('input', { type: 'password', 'aria-label': words.password, autofocus: true })
    const go = wordButton(
      text.addon.add,
      () => {
        const result = store().importPKCS12File(file, field.value)
        const isHere = [ERROR_PKCS12_CERT_COLLISION, ERROR_PKCS12_DUPLICATE_DATA].includes(result)
        if (result === ERROR_BAD_PASSWORD) return void (note.textContent = words.wrongPassword)
        if (result !== Success && !isHere) return void (note.textContent = words.unread)
        ask()
        say(isHere ? words.here : words.came(file.leafName), { picture: 'signature' })
        return show()
      },
      { className: 'glass-button primary' },
    )
    field.addEventListener('keydown', ({ key }) => key === 'Enter' && go.click())
    ask(make('div', { className: 'set-row', dataset: { look: 'field' } }, about('key-round', words.password, file.leafName), make('span', { className: 'set-field' }, make('label', { className: 'glass-search' }, field), go)))
    field.focus()
  }

  async function addTheirs() {
    const file = await choose(words.addTheirs, '*.crt; *.cer; *.pem; *.der')
    if (!file) return
    let cert
    const letters = await readFrom(file.path)
    try {
      cert = store().constructX509FromBase64(letters)
    } catch {
      ask()
      note.textContent = words.unread
      return
    }
    ask(
      make(
        'div',
        { className: 'set-row' },
        about('triangle-alert', words.trust(nameOf(cert)), words.trustHint),
        sureButton(text.addon.add, words.trustYes, () => {
          store().addCertFromBase64(letters, FOR_PAGES)
          setTimeout(() => {
            ask()
            say(words.came(nameOf(cert)), { picture: 'signature' })
            show()
          })
        }),
      ),
    )
  }
  show()
}

export const openCertificates = () => openWindow({ id: 'certificates', title: words.title, icon: 'signature', size: { width: 620, height: 560 }, place: inTheMiddle, fill }, { anew: true })
