/* May a page open another program, and which one? The engine has two windows for this: permissionDialog.xhtml, when a page
 * asks that may not do it yet, and appChooser.xhtml, when nobody knows with which program. Both addresses lead here, and
 * people are asked once. The answer goes back through `outArgs`, as the engine expects it from the one it opened. */

import { allow, begin, byId, describe, describeUsual, fit, isThere, offerOthers, prepare, showWays, start, waitFor, wayChosen } from './ask.mjs'
import { icon, make, siteOf } from './make.mjs'
import { language } from './texts.mjs'

const { EnableDelayHelper } = ChromeUtils.importESModule('resource://gre/modules/PromptUtils.sys.mjs')
const { useHelperApp, useSystemDefault } = Ci.nsIHandlerInfo

const WORDS = {
  el: {
    /** Who asks: at the beginning of a sentence, and in the middle of one. */
    page: ['Αυτή η σελίδα', 'αυτή η σελίδα'],
    site: name => [name, `το ${name}`],
    file: ['Ένα αρχείο του υπολογιστή', 'αυτό το αρχείο'],
    addon: name => [`Το πρόσθετο «${name}»`, `το πρόσθετο «${name}»`],
    link: ['Αυτός ο σύνδεσμος'],
    /** What they want, by the beginning of the address. */
    wants: {
      mailto: 'θέλει να γράψετε ένα email',
      tel: 'θέλει να κάνετε μια κλήση',
      callto: 'θέλει να κάνετε μια κλήση',
      sms: 'θέλει να στείλετε ένα μήνυμα',
      other: 'θέλει να ανοίξει ένα άλλο πρόγραμμα',
    },
    linkOpens: 'ανοίγει με άλλο πρόγραμμα',
    may: name => `Να ανοίξει το ${name};`,
    mayUsual: 'Να ανοίξει το πρόγραμμα;',
    which: 'Με ποιο πρόγραμμα;',
    none: 'Δεν βρέθηκε πρόγραμμα για τέτοιους συνδέσμους.',
    identity: 'Μπορεί να σας ζητήσουν την ταυτότητά σας από το ψηφιακό σας πορτοφόλι. Συνεχίστε μόνο αν τους εμπιστεύεστε.',
    always: 'Πάντα, χωρίς ερώτηση',
    alwaysFor: who => `Μόνο όταν το ζητά ${who}`,
    alwaysThis: 'Πάντα με αυτό το πρόγραμμα',
    alwaysThisFor: {
      mailto: 'Για κάθε διεύθυνση email',
      tel: 'Για κάθε αριθμό τηλεφώνου',
      callto: 'Για κάθε αριθμό τηλεφώνου',
      sms: 'Για κάθε μήνυμα',
      other: 'Για κάθε τέτοιο σύνδεσμο',
    },
    changeable: 'Το αλλάζετε στις ρυθμίσεις.',
    usual: 'Το συνηθισμένο πρόγραμμα',
    notInPrivate: 'Δεν δουλεύει σε ιδιωτικά παράθυρα',
    /** For all the others that are on the computer, and when none is known at all. */
    another: { title: 'Άλλο πρόγραμμα', note: 'Το διαλέγετε από τον υπολογιστή' },
    first: { title: 'Επιλογή προγράμματος', note: 'Αν έχετε κάποιο στον υπολογιστή' },
    other: 'Με άλλο πρόγραμμα',
    no: 'Όχι',
    open: 'Άνοιγμα',
  },
  en: {
    page: ['This page', 'this page'],
    site: name => [name, name],
    file: ['A file on the computer', 'this file'],
    addon: name => [`The extension “${name}”`, `the extension “${name}”`],
    link: ['This link'],
    wants: {
      mailto: 'wants you to write an email',
      tel: 'wants you to make a call',
      callto: 'wants you to make a call',
      sms: 'wants you to send a message',
      other: 'wants to open another program',
    },
    linkOpens: 'opens with another program',
    may: name => `Open ${name}?`,
    mayUsual: 'Open the program?',
    which: 'With which program?',
    none: 'No program was found for links like this.',
    identity: 'You may be asked for your identity from your digital wallet. Go on only if you trust them.',
    always: 'Always, without asking',
    alwaysFor: who => `Only when ${who} asks`,
    alwaysThis: 'Always with this program',
    alwaysThisFor: {
      mailto: 'For every email address',
      tel: 'For every phone number',
      callto: 'For every phone number',
      sms: 'For every message',
      other: 'For every link like this',
    },
    changeable: 'You can change it in the settings.',
    usual: 'The usual program',
    notInPrivate: 'Does not work in private windows',
    another: { title: 'Another program', note: 'You choose it from the computer' },
    first: { title: 'Choose a program', note: 'If you have one on the computer' },
    other: 'With another program',
    no: 'No',
    open: 'Open',
  },
}

const words = WORDS[language]

const asked = window.arguments[0].wrappedJSObject ?? window.arguments[0]
const { outArgs: answer, principal, browsingContext, canPersistPermission, preferredHandlerName: known } = asked
const handler = asked.handler.QueryInterface(Ci.nsIHandlerInfo)
const kind = handler.type
/** Whether somebody has to say yes, or only which program. The engine tells each of them something else. */
const isPermission = document.documentURI.endsWith('/permissionDialog.xhtml')
const isPrivate = asked.usePrivateBrowsing ?? browsingContext?.usePrivateBrowsing

/* ---- Who asks */

/** The page in front of which this stands, as an entry in the list of pages. */
function pageAround() {
  const { gBrowser } = window.docShell.chromeEventHandler?.documentGlobal ?? {}
  return gBrowser?.getTabForBrowser(browsingContext?.top.embedderElement)
}

/** Its picture. It is drawn, because this page may not load any from the internet. */
function pictureOf(tab) {
  const image = tab?.iconImage
  if (!image?.naturalWidth) return icon('globe')
  const canvas = make('canvas', { width: 56, height: 56 })
  canvas.getContext('2d').drawImage(image, 0, 0, 56, 56)
  return canvas
}

/** Their picture and their name. Whoever types an address has asked for it themselves: then it is only a link. */
function speaker() {
  if (!principal || principal.isSystemPrincipal) return { picture: icon('link'), who: words.link }
  const addon = principal.addonPolicy ?? principal.contentScriptAddonPolicy
  if (addon) return { picture: icon('puzzle'), who: words.addon(addon.name) }
  // A page inside a page can be without a name of its own. Then the one counts that made it.
  const from = principal.isNullPrincipal ? principal.precursorPrincipal : principal
  if (from?.schemeIs('file')) return { picture: icon('file'), who: words.file }
  const site = from?.isContentPrincipal ? siteOf(from.URI.spec) : ''
  const tab = pageAround()
  const isPage = site && site === siteOf(tab?.linkedBrowser.currentURI.spec ?? '')
  return { picture: isPage ? pictureOf(tab) : icon('globe'), who: site ? words.site(site) : words.page }
}

const { picture, who } = speaker()

/* ---- The programs */

/** Every one by its number in the list. `program: null` stands for the one that the computer itself uses. */
const programs = []

/** An extension that is not allowed in private windows does not see what is opened there either. */
const isForbidden = program =>
  isPrivate && program instanceof Ci.nsIWebHandlerApp && WebExtensionPolicy.getByURI(Services.io.newURI(program.uriTemplate))?.privateBrowsingAllowed === false

function listPrograms() {
  const { possibleApplicationHandlers: possible, preferredApplicationHandler: preferred, hasDefaultHandler } = handler
  const isUsual = hasDefaultHandler && (handler.preferredAction === useSystemDefault || !preferred)
  if (hasDefaultHandler) programs.push({ program: null, isChosen: isUsual, ...describeUsual(handler) })
  for (let at = 0; at < possible.length; at++) {
    const program = possible.queryElementAt(at, Ci.nsIHandlerApp)
    if (!isThere(program)) continue
    const [disabled, note] = isForbidden(program) ? [true, words.notInPrivate] : []
    const look = describe(program)
    programs.push({ program, ...look, note: note ?? look.note, disabled, isChosen: !disabled && !isUsual && Boolean(preferred?.equals(program)) })
  }
  // Linux knows more programs than the engine has written down.
  const gio = Cc['@mozilla.org/gio-service;1']?.getService(Ci.nsIGIOService)
  for (const program of gio?.getAppsForURIScheme(kind).enumerate(Ci.nsIHandlerApp) ?? []) {
    const isListed = program.name === handler.defaultDescription || programs.some(one => one.program && program.equals(one.program))
    if (!isListed) programs.push({ program, ...describe(program) })
  }
}

const chosen = () => programs[wayChosen()?.value]

function showPrograms(at = programs.findIndex(({ isChosen }) => isChosen)) {
  showWays(
    programs.map((one, value) => ({ ...one, value, title: one.title || words.usual })),
    at >= 0 ? at : programs.findIndex(({ disabled }) => !disabled),
  )
  show()
}

/** One that somebody has found on the computer. */
function add(program) {
  const listed = programs.findIndex(one => one.program instanceof Ci.nsILocalHandlerApp && one.program.equals(program))
  if (listed < 0) programs.unshift({ program, ...describe(program) })
  showPrograms(Math.max(listed, 0))
  fit()
  start()
}

/* ---- What stands in the card now */

/** Whether the list is there. With only one program that is known there is nothing to choose. */
let isOpen = false
/** Whether it was in sight long enough to be answered. */
let isReady = false

/** For what «always» counts. Our settings have a list of the pages that may do this, so it can be taken back there. */
function noteOnAlways() {
  if (!isPermission) return words.alwaysThisFor[kind] ?? words.alwaysThisFor.other
  const note = words.alwaysFor(who[1])
  return byId('remember').checked ? `${note}. ${words.changeable}` : note
}

function show() {
  const one = chosen()
  byId('ways').hidden = byId('find').hidden = !isOpen
  byId('other').hidden = isOpen
  byId('question').textContent = !isOpen ? (one.title ? words.may(one.title) : words.mayUsual) : programs.length ? words.which : words.none
  byId('remember-row').hidden = !one || (isPermission && !canPersistPermission)
  byId('remember-note').textContent = noteOnAlways()
  allow(isReady && Boolean(one))
}

function build() {
  prepare()
  byId('picture').append(picture)
  byId('who').textContent = who[0]
  byId('wants').textContent = who === words.link ? words.linkOpens : (words.wants[kind] ?? words.wants.other)
  document.title = `${who[0]} ${byId('wants').textContent}`

  if (Services.prefs.getStringPref('privacy.wallet_schemes', '').split(',').includes(kind)) {
    byId('warning').hidden = false
    byId('warning').append(icon('triangle-alert'), make('span', {}, words.identity))
  }
  byId('remember-title').textContent = isPermission ? words.always : words.alwaysThis
  byId('no').textContent = words.no
  byId('yes').textContent = words.open
  byId('other').textContent = words.other

  listPrograms()
  offerOthers(programs.length ? words.another : words.first, words.which, add)
  isOpen = !isPermission || !known || !programs.some(({ isChosen }) => isChosen)
  showPrograms()

  byId('ways').addEventListener('input', show)
  byId('remember').addEventListener('input', () => {
    show()
    fit()
  })
  byId('other').addEventListener('click', () => {
    isOpen = true
    show()
    fit()
    start()
  })
  byId('no').addEventListener('click', () => window.close())
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    if (!byId('yes').disabled) accept()
  })
  window.addEventListener('load', begin)

  // A page must not be able to put this under a press that was meant for something else.
  const ready = value => () => {
    isReady = value
    show()
  }
  waitFor(new EnableDelayHelper({ disableDialog: ready(false), enableDialog: ready(true), focusTarget: window }))
}

function accept() {
  const { program } = chosen()
  const remember = byId('remember').checked
  const action = program ? useHelperApp : useSystemDefault
  answer.QueryInterface(Ci.nsIWritablePropertyBag)
  if (isPermission) {
    // The engine would open its second window for a program that is not known yet. Here it is known now, and it is kept:
    // the next page that asks gets the same question, with this program in it.
    if (isOpen) {
      handler.preferredAction = action
      if (program) handler.preferredApplicationHandler = program
      handler.alwaysAskBeforeHandling = false
      Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService).store(handler)
    }
    answer.setProperty('remember', remember)
    answer.setProperty('granted', true)
  } else {
    answer.setProperty('preferredAction', action)
    if (program) answer.setProperty('preferredApplicationHandler', program)
    answer.setProperty('alwaysAskBeforeHandling', !remember)
    answer.setProperty('openHandler', true)
  }
  window.close()
}

build()
