/* May a page open another program, and which one? The engine has two windows for this: permissionDialog.xhtml, when a page
 * asks that may not do it yet, and appChooser.xhtml, when nobody knows with which program. Both addresses lead here, and
 * people are asked once. The answer goes back through `outArgs`, as the engine expects it from the one it opened. */

import { allow, byId, describe, describeUsual, findProgram, fit, isCard, prepare, start, way, wayChosen } from './ask.mjs'
import { icon, make, siteOf } from './make.mjs'
import { language } from './texts.mjs'

const { EnableDelayHelper } = ChromeUtils.importESModule('resource://gre/modules/PromptUtils.sys.mjs')
const { useHelperApp, useSystemDefault } = Ci.nsIHandlerInfo

const WORDS = {
  el: {
    /** What the page wants, by the beginning of the address. */
    wants: {
      mailto: 'θέλει να γράψετε ένα email',
      tel: 'θέλει να κάνετε μια κλήση',
      callto: 'θέλει να κάνετε μια κλήση',
      sms: 'θέλει να στείλετε ένα μήνυμα',
      other: 'θέλει να ανοίξει ένα άλλο πρόγραμμα',
    },
    page: 'Αυτή η σελίδα',
    file: 'Ένα αρχείο του υπολογιστή',
    addon: name => `Το πρόσθετο «${name}»`,
    link: 'Αυτός ο σύνδεσμος',
    linkOpens: 'ανοίγει σε άλλο πρόγραμμα',
    may: name => `Να ανοίξει το ${name};`,
    which: 'Με ποιο πρόγραμμα;',
    none: 'Δεν βρέθηκε πρόγραμμα για τέτοιους συνδέσμους.',
    identity: 'Μπορεί να σας ζητήσουν την ταυτότητά σας από το ψηφιακό σας πορτοφόλι. Συνεχίστε μόνο αν τους εμπιστεύεστε.',
    always: 'Πάντα, χωρίς ερώτηση',
    alwaysFor: who => `Όταν το ζητά: ${who}`,
    alwaysThis: 'Πάντα με αυτό το πρόγραμμα',
    alwaysThisFor: kind => `Για κάθε σύνδεσμο που αρχίζει με ${kind}:`,
    notInPrivate: 'Δεν δουλεύει σε ιδιωτικά παράθυρα',
    find: 'Άλλο, από τον υπολογιστή',
    findFirst: 'Επιλογή από τον υπολογιστή',
    other: 'Με άλλο πρόγραμμα',
    no: 'Όχι',
    open: 'Άνοιγμα',
  },
  en: {
    wants: {
      mailto: 'wants you to write an email',
      tel: 'wants you to make a call',
      callto: 'wants you to make a call',
      sms: 'wants you to send a message',
      other: 'wants to open another program',
    },
    page: 'This page',
    file: 'A file on the computer',
    addon: name => `The extension “${name}”`,
    link: 'This link',
    linkOpens: 'opens in another program',
    may: name => `Open ${name}?`,
    which: 'With which program?',
    none: 'No program was found for links like this.',
    identity: 'You may be asked for your identity from your digital wallet. Go on only if you trust them.',
    always: 'Always, without asking',
    alwaysFor: who => `When asked by: ${who}`,
    alwaysThis: 'Always with this program',
    alwaysThisFor: kind => `For every link that begins with ${kind}:`,
    notInPrivate: 'Does not work in private windows',
    find: 'Another one, from the computer',
    findFirst: 'Choose one from the computer',
    other: 'With another program',
    no: 'No',
    open: 'Open',
  },
}

const words = WORDS[language]

const asked = window.arguments[0].wrappedJSObject ?? window.arguments[0]
const { outArgs: answer, principal, browsingContext, canPersistPermission, preferredHandlerName: known } = asked
const handler = asked.handler.QueryInterface(Ci.nsIHandlerInfo)
/** Whether somebody has to say yes, or only which program. */
const isPermission = document.documentURI.endsWith('/permissionDialog.xhtml')
const kind = handler.type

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

/** A name, and a picture. Whoever types an address has asked for it themselves: then it is only a link. */
function speaker() {
  if (!principal || principal.isSystemPrincipal) return { picture: icon('link'), name: words.link }
  const addon = principal.addonPolicy ?? principal.contentScriptAddonPolicy
  if (addon) return { picture: icon('puzzle'), name: words.addon(addon.name) }
  // A page inside a page can be without a name of its own. Then the one counts that made it.
  const from = principal.isNullPrincipal ? principal.precursorPrincipal : principal
  if (from?.schemeIs('file')) return { picture: icon('file'), name: words.file }
  const site = from?.isContentPrincipal ? siteOf(from.URI.spec) : ''
  const tab = pageAround()
  const isPage = site && site === siteOf(tab?.linkedBrowser.currentURI.spec ?? '')
  return { picture: isPage ? pictureOf(tab) : icon('globe'), name: site || words.page }
}

/* ---- The programs */

const FIND = 'find'
/** Every program by its number in the list. Nothing stands for the one that the computer itself uses. */
const programs = []

function listPrograms() {
  const { possibleApplicationHandlers: possible, preferredApplicationHandler: preferred, hasDefaultHandler } = handler
  const isUsualChosen = handler.preferredAction === useSystemDefault || !preferred
  if (hasDefaultHandler) programs.push({ program: null, isChosen: isUsualChosen, ...describeUsual(handler) })
  for (let at = 0; at < possible.length; at++) {
    const program = possible.queryElementAt(at, Ci.nsIHandlerApp)
    const isForbidden = program instanceof Ci.nsIWebHandlerApp && asked.usePrivateBrowsing && WebExtensionPolicy.getByURI(Services.io.newURI(program.uriTemplate))?.privateBrowsingAllowed === false
    const isChosen = !isForbidden && (!hasDefaultHandler || !isUsualChosen) && Boolean(preferred?.equals(program))
    programs.push({ program, isChosen, ...describe(program), ...(isForbidden ? { disabled: true, note: words.notInPrivate } : {}) })
  }
  // Linux knows more programs than the engine has written down.
  const gio = Cc['@mozilla.org/gio-service;1']?.getService(Ci.nsIGIOService)
  for (const program of gio?.getAppsForURIScheme(kind).enumerate(Ci.nsIHandlerApp) ?? []) {
    const isListed = program.name === handler.defaultDescription || programs.some(one => one.program && program.equals(one.program))
    if (!isListed) programs.push({ program, ...describe(program) })
  }
}

const chosen = () => programs[wayChosen()?.value]

/** Every program, and a way to look for another one. */
function showPrograms(at = programs.findIndex(({ isChosen, disabled }) => isChosen && !disabled)) {
  const select = at >= 0 ? at : programs.findIndex(({ disabled }) => !disabled)
  byId('ways').replaceChildren(
    ...programs.map((one, value) => way({ ...one, value: String(value) })),
    way({ value: FIND, title: programs.length ? words.find : words.findFirst, picture: 'folder-search' }),
  )
  if (select >= 0) document.querySelector(`[name="way"][value="${select}"]`).checked = true
  show()
}

/** Whether the list is there. With only one program that is known there is nothing to choose. */
let isOpen = false
/** The program that was chosen before somebody went to look for another one. */
let before = null
/** Whether it was in sight long enough to be answered. */
let isReady = false

async function find() {
  const program = await findProgram(words.which)
  if (program) {
    const listed = programs.findIndex(one => one.program instanceof Ci.nsILocalHandlerApp && one.program.equals(program))
    if (listed < 0) programs.unshift({ program, ...describe(program) })
    showPrograms(Math.max(listed, 0))
  } else showPrograms(programs.indexOf(before))
  fit()
  start()
}

/** Says what will happen now. */
function show() {
  const one = chosen()
  before = one ?? before
  byId('ways').hidden = byId('other').hidden = false
  byId(isOpen ? 'other' : 'ways').hidden = true
  byId('question').textContent = isOpen ? (programs.length ? words.which : words.none) : words.may(one.title)
  allow(isReady && Boolean(one))
  byId('remember-row').hidden = !one || (isPermission && !canPersistPermission)
}

/* ---- */

function begin() {
  prepare()
  const { picture, name } = speaker()
  const isAsked = name !== words.link
  byId('picture').append(picture)
  byId('who').textContent = name
  byId('wants').textContent = isAsked ? (words.wants[kind] ?? words.wants.other) : words.linkOpens
  document.title = `${name} ${byId('wants').textContent}`

  const isIdentity = Services.prefs.getStringPref('privacy.wallet_schemes', '').split(',').includes(kind)
  byId('warning').hidden = !isIdentity
  if (isIdentity) byId('warning').append(icon('triangle-alert'), make('span', {}, words.identity))

  byId('remember-title').textContent = isPermission ? words.always : words.alwaysThis
  byId('remember-note').textContent = isPermission ? words.alwaysFor(name) : words.alwaysThisFor(kind)
  byId('no').textContent = words.no
  byId('yes').textContent = words.open
  byId('other').textContent = words.other

  listPrograms()
  isOpen = !isPermission || !known || !programs.some(({ isChosen }) => isChosen)
  showPrograms()

  byId('ways').addEventListener('input', event => (event.target.value === FIND ? find() : show()))
  byId('other').addEventListener('click', () => {
    isOpen = true
    show()
    fit()
    wayChosen()?.focus()
  })
  byId('no').addEventListener('click', () => window.close())
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    if (!byId('yes').disabled) accept()
  })
  // Without a page around it, nobody else does this.
  window.addEventListener('load', () => isCard() || fit())

  // A page must not be able to put this under a press that was meant for something else.
  const ready = value => () => {
    isReady = value
    show()
  }
  if (isPermission || asked.enableButtonDelay) new EnableDelayHelper({ disableDialog: ready(false), enableDialog: ready(true), focusTarget: window })
  else ready(true)()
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

begin()
