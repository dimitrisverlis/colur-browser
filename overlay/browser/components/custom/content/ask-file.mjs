/* What should happen with a file that this browser does not show itself: open it, with which program, or keep it. The
 * engine (HelperAppDlg.sys.mjs) decides what is possible with such a file, and does what is chosen. */

import { allow, begin, byId, describe, describeUsual, fit, isThere, offerOthers, prepare, showWays, start, waitFor, wayChosen } from './ask.mjs'
import { drawingFor, kindOf } from './file-kinds.mjs'
import { icon, make, siteOf } from './make.mjs'
import { language } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  DownloadUtils: 'resource://gre/modules/DownloadUtils.sys.mjs',
})

const WORDS = {
  el: {
    what: 'Τι να κάνουμε με αυτό το αρχείο;',
    keep: 'Να το αποθηκεύσουμε;',
    from: place => `από ${place}`,
    inFolder: folder => `από τον φάκελο ${folder}`,
    kinds: {
      text: 'Έγγραφο',
      pdf: 'Έγγραφο',
      table: 'Πίνακας',
      slides: 'Παρουσίαση',
      picture: 'Εικόνα',
      sound: 'Ήχος',
      film: 'Βίντεο',
      subtitles: 'Υπότιτλοι',
      packed: 'Πακέτο με αρχεία',
      book: 'Βιβλίο',
      program: 'Πρόγραμμα',
      installer: 'Πρόγραμμα',
      disk: 'Αντίγραφο δίσκου',
      page: 'Σελίδα του διαδικτύου',
      code: 'Αρχείο για προγραμματιστές',
      letters: 'Γραμματοσειρά',
      mail: 'Μήνυμα email',
      date: 'Ημερολόγιο',
      contact: 'Επαφή',
      certificate: 'Ψηφιακό πιστοποιητικό',
      other: 'Αρχείο',
    },
    warning: 'Αυτό το αρχείο είναι πρόγραμμα. Μόλις το ανοίξετε, μπορεί να αλλάξει πράγματα στον υπολογιστή σας. Κρατήστε το μόνο αν το ζητήσατε εσείς.',
    openWith: name => `Άνοιγμα με το ${name}`,
    usual: 'Έτσι ανοίγουν συνήθως τέτοια αρχεία',
    openUsual: 'Άνοιγμα',
    openHere: 'Άνοιγμα εδώ',
    openHereNote: 'Σε αυτόν τον browser',
    another: { title: 'Άνοιγμα με άλλο πρόγραμμα', note: 'Το διαλέγετε από τον υπολογιστή' },
    which: 'Με ποιο πρόγραμμα;',
    save: 'Αποθήκευση',
    saveIn: ['Στην επιφάνεια εργασίας', 'Στις λήψεις σας', folder => `Στον φάκελο ${folder}`],
    saveAsk: 'Θα διαλέξετε εσείς πού',
    always: ending => `Πάντα έτσι για τα αρχεία .${ending}`,
    alwaysPlain: 'Πάντα έτσι για τέτοια αρχεία',
    changeable: 'Το αλλάζετε στις ρυθμίσεις, στις «Λήψεις»',
    failed: 'Το αρχείο δεν κατέβηκε',
    failedHint: 'Δείτε αν υπάρχει διαδίκτυο και χώρος στον δίσκο, και δοκιμάστε ξανά.',
    no: 'Όχι',
    close: 'Κλείσιμο',
    open: 'Άνοιγμα',
  },
  en: {
    what: 'What should happen with this file?',
    keep: 'Save it?',
    from: place => `from ${place}`,
    inFolder: folder => `from the folder ${folder}`,
    kinds: {
      text: 'Document',
      pdf: 'Document',
      table: 'Spreadsheet',
      slides: 'Presentation',
      picture: 'Picture',
      sound: 'Sound',
      film: 'Video',
      subtitles: 'Subtitles',
      packed: 'Package of files',
      book: 'Book',
      program: 'Program',
      installer: 'Program',
      disk: 'Copy of a disk',
      page: 'Web page',
      code: 'File for programmers',
      letters: 'Font',
      mail: 'Email',
      date: 'Calendar',
      contact: 'Contact',
      certificate: 'Digital certificate',
      other: 'File',
    },
    warning: 'This file is a program. Once you open it, it can change things on your computer. Keep it only if you asked for it yourself.',
    openWith: name => `Open with ${name}`,
    usual: 'This is how files like this usually open',
    openUsual: 'Open',
    openHere: 'Open here',
    openHereNote: 'In this browser',
    another: { title: 'Open with another program', note: 'You choose it from the computer' },
    which: 'With which program?',
    save: 'Save',
    saveIn: ['On the desktop', 'In your downloads', folder => `In the folder ${folder}`],
    saveAsk: 'You choose where',
    always: ending => `Always do this for .${ending} files`,
    alwaysPlain: 'Always do this for files like this',
    changeable: 'You can change it in the settings, under “Downloads”',
    failed: 'The file did not arrive',
    failedHint: 'See if there is internet and room on the disk, and try again.',
    no: 'No',
    close: 'Close',
    open: 'Open',
  },
}

const words = WORDS[language]

/** The engine's part. It reads and writes the parts of this page that nobody sees. */
let engine

/* ---- The file */

function endingOf(name, info) {
  try {
    // The engine writes this behind some that could do harm.
    return (/\.([^.\s]{1,12})$/.exec(name.replace(/\.download$/, ''))?.[1] ?? info.primaryExtension).toLowerCase()
  } catch {
    // Neither its name nor its kind has one.
    return ''
  }
}

/** Where it comes from: a folder of this computer, a site, or the page that made it itself. */
function placeOf({ source, browsingContextId }) {
  const address = source instanceof Ci.nsINestedURI ? source.innermostURI : source
  if (address instanceof Ci.nsIFileURL) return words.inFolder(address.file.parent.path)
  const page = BrowsingContext.get(browsingContextId)?.top.embedderElement?.currentURI.spec
  const site = siteOf(address.spec) || siteOf(page ?? '')
  return site && words.from(site)
}

function showFile(isProgram) {
  const { MIMEInfo: info, contentLength: bytes } = engine.mLauncher
  const name = byId('location').value
  const ending = endingOf(name, info)
  const known = kindOf(ending, info.MIMEType)
  // Whatever can start by itself is a program to the engine, also when people would not call it so.
  const kind = isProgram && known !== 'installer' ? 'program' : known
  const size = bytes >= 0 ? lazy.DownloadUtils.convertByteUnits(bytes).join(' ') : ''
  byId('name').textContent = name
  byId('kind').textContent = [ending ? `${words.kinds[kind]} (.${ending})` : words.kinds[kind], size].filter(Boolean).join('  ·  ')
  byId('from').textContent = placeOf(engine.mLauncher)
  byId('from').title = engine.mSourcePath

  const drawing = drawingFor(kind)
  byId('picture').dataset.tone = drawing.tone
  byId('picture').append(icon(drawing.icon))
  byId('remember-title').textContent = ending ? words.always(ending) : words.alwaysPlain
}

/* ---- What can be done with it. Each way puts the engine's own controls as somebody would who sees them. */

const WAYS = {
  inside: { act: () => (byId('mode').selectedItem = byId('handleInternally')), answer: words.open },
  usual: {
    act() {
      byId('mode').selectedItem = byId('open')
      byId('openHandler').selectedIndex = 0
    },
    answer: words.open,
  },
  other: { act: () => engine.finishChooseApp(), answer: words.open },
  save: { act: () => (byId('mode').selectedItem = byId('save')), answer: words.save },
}

/** The one that is chosen, or the only one that there is. */
const way = () => WAYS[wayChosen()?.value ?? 'save']

async function whereItGoes() {
  if (!Services.prefs.getBoolPref('browser.download.useDownloadDir', true)) return words.saveAsk
  const place = words.saveIn[Services.prefs.getIntPref('browser.download.folderList', 1)]
  return typeof place === 'function' ? place(PathUtils.filename(await lazy.Downloads.getPreferredDownloadsDirectory())) : place
}

async function show(chosen) {
  const list = []
  if (!byId('handleInternally').hidden) list.push({ value: 'inside', title: words.openHere, note: words.openHereNote, image: 'chrome://branding/content/icon32.png' })
  if (engine.chosenApp && isThere(engine.chosenApp)) {
    const { title, ...look } = describe(engine.chosenApp)
    list.push({ value: 'other', title: words.openWith(title), ...look })
  }
  if (!byId('defaultHandler').hidden) {
    const { title, ...look } = describeUsual(engine.mLauncher.MIMEInfo)
    list.push({ value: 'usual', title: title ? words.openWith(title) : words.openUsual, note: words.usual, ...look })
  }
  list.push({ value: 'save', title: words.save, note: await whereItGoes(), picture: 'download' })
  showWays(list, list.some(({ value }) => value === chosen) ? chosen : 'save')
  name()
}

/** Says on the main button what it will do. */
const name = () => (byId('yes').textContent = way().answer)

/** The way that the engine would go by itself. */
function first() {
  const mode = byId('mode').selectedItem
  if (mode === byId('handleInternally')) return 'inside'
  if (mode !== byId('open')) return 'save'
  return byId('openHandler').selectedIndex === 1 ? 'other' : 'usual'
}

/** The connection broke, or there is no room for it. The engine calls this (file-question.sys.mjs). */
window.failed = () => {
  for (const id of ['ways', 'find', 'remember-row', 'warning', 'yes']) byId(id).hidden = true
  byId('question').replaceChildren(words.failed, make('p', {}, words.failedHint))
  byId('no').textContent = words.close
  fit()
  // It can be waiting behind another card.
  if (document.hasFocus()) start()
}

/* ---- */

async function build() {
  // Over a page the engine is handed over. In a window of its own it has been here already.
  const [handed] = window.arguments ?? []
  handed?.wrappedJSObject.connect(window)
  engine = window.dialog

  const { mLauncher: launcher, isExemptExecutableExtension: isExempt } = engine
  const isProgram = launcher.targetFileIsExecutable && !isExempt
  const canOnlyKeep = byId('normalBox').collapsed || byId('open').disabled
  showFile(isProgram)
  byId('warning').hidden = !isProgram
  if (isProgram) byId('warning').append(icon('triangle-alert'), make('span', {}, words.warning))
  byId('question').textContent = canOnlyKeep ? words.keep : words.what
  byId('ways').hidden = byId('find').hidden = canOnlyKeep
  byId('remember-row').hidden = canOnlyKeep || byId('rememberChoice').hidden
  byId('remember').checked = byId('rememberChoice').checked
  byId('remember-note').hidden = !byId('remember').checked
  byId('remember-note').textContent = words.changeable
  byId('no').textContent = words.no
  offerOthers(words.another, words.which, async program => {
    engine.chosenApp = program
    await show('other')
    fit()
    start()
  })

  if (canOnlyKeep) name()
  else await show(first())

  byId('ways').addEventListener('input', name)
  byId('remember').addEventListener('input', ({ target }) => {
    byId('remember-note').hidden = !target.checked
    fit()
  })
  byId('no').addEventListener('click', () => byId('unknownContentType').cancelDialog())
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    way().act()
    byId('rememberChoice').checked = byId('remember').checked
    byId('unknownContentType').acceptDialog()
  })

  // The engine has its own button for this, and switches it on when the first moment is over.
  waitFor(engine.delayHelper)
  const its = byId('unknownContentType').getButton('accept')
  const follow = () => allow(!its.disabled)
  new MutationObserver(follow).observe(its, { attributeFilter: ['disabled'] })
  follow()
}

prepare()
// The card is measured and shown when this is done.
document.mozSubdialogReady = new Promise(resolve => window.addEventListener('load', () => build().then(resolve), { once: true })).then(begin)
