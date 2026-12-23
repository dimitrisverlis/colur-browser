/* What should happen with a file that this browser does not show itself: open it, with which program, or keep it. The
 * engine (HelperAppDlg.sys.mjs) decides what is possible with such a file, and does what is chosen. */

import { allow, byId, describe, describeUsual, findProgram, fit, isCard, prepare, start, way, wayChosen } from './ask.mjs'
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
    file: ending => `Αρχείο .${ending}`,
    plainFile: 'Αρχείο',
    program: ending => `Πρόγραμμα (.${ending})`,
    warning: 'Αυτό το αρχείο είναι πρόγραμμα. Μόλις το ανοίξετε, μπορεί να αλλάξει πράγματα στον υπολογιστή σας. Κρατήστε το μόνο αν το ζητήσατε εσείς.',
    openWith: name => `Άνοιγμα με το ${name}`,
    usual: 'Το συνηθισμένο για τέτοια αρχεία',
    openUsual: 'Άνοιγμα',
    openHere: 'Άνοιγμα εδώ',
    openHereNote: 'Σε αυτόν τον browser',
    find: 'Άνοιγμα με άλλο πρόγραμμα',
    findNote: 'Το διαλέγετε από τον υπολογιστή',
    which: 'Με ποιο πρόγραμμα;',
    save: 'Αποθήκευση',
    saveIn: ['Στην επιφάνεια εργασίας', 'Στις λήψεις σας', folder => `Στον φάκελο ${folder}`],
    saveAsk: 'Θα διαλέξετε εσείς πού',
    always: ending => `Πάντα έτσι για τα αρχεία .${ending}`,
    alwaysPlain: 'Πάντα έτσι για τέτοια αρχεία',
    no: 'Όχι',
    open: 'Άνοιγμα',
  },
  en: {
    what: 'What should happen with this file?',
    keep: 'Save it?',
    from: place => `from ${place}`,
    inFolder: folder => `from the folder ${folder}`,
    file: ending => `.${ending} file`,
    plainFile: 'File',
    program: ending => `Program (.${ending})`,
    warning: 'This file is a program. Once you open it, it can change things on your computer. Keep it only if you asked for it yourself.',
    openWith: name => `Open with ${name}`,
    usual: 'The usual one for files like this',
    openUsual: 'Open',
    openHere: 'Open here',
    openHereNote: 'In this browser',
    find: 'Open with another program',
    findNote: 'You choose it from the computer',
    which: 'With which program?',
    save: 'Save',
    saveIn: ['On the desktop', 'In your downloads', folder => `In the folder ${folder}`],
    saveAsk: 'You choose where',
    always: ending => `Always do this for .${ending} files`,
    alwaysPlain: 'Always do this for files like this',
    no: 'No',
    open: 'Open',
  },
}

const words = WORDS[language]

/** The engine's part. It reads and writes the parts of this page that nobody sees. */
let engine

/* ---- The file */

function endingOf(name, info) {
  try {
    return (/\.([^.\s]{1,12})$/.exec(name)?.[1] ?? info.primaryExtension).toLowerCase()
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
  const what = isProgram ? words.program(ending) : info.description || (ending ? words.file(ending) : words.plainFile)
  const size = bytes >= 0 ? lazy.DownloadUtils.convertByteUnits(bytes).join(' ') : ''
  byId('name').textContent = name
  byId('kind').textContent = [what, size].filter(Boolean).join('  ·  ')
  byId('from').textContent = placeOf(engine.mLauncher)
  byId('from').title = engine.mSourcePath

  const image = make('img', { src: `moz-icon://file.${ending || 'bin'}?size=32&contentType=${info.MIMEType}`, alt: '' })
  image.addEventListener('error', () => image.replaceWith(icon('file')))
  byId('picture').append(image)
  byId('remember-title').textContent = ending ? words.always(ending) : words.alwaysPlain
}

/* ---- What can be done with it. Each way puts the engine's own controls as somebody would who sees them. */

const ways = {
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
const FIND = 'find'

async function whereItGoes() {
  if (!Services.prefs.getBoolPref('browser.download.useDownloadDir', true)) return words.saveAsk
  const place = words.saveIn[Services.prefs.getIntPref('browser.download.folderList', 1)]
  return typeof place === 'function' ? place(PathUtils.filename(await lazy.Downloads.getPreferredDownloadsDirectory())) : place
}

async function showWays(select) {
  const { MIMEInfo: info } = engine.mLauncher
  const list = []
  if (!byId('handleInternally').hidden) list.push({ value: 'inside', title: words.openHere, note: words.openHereNote, image: 'chrome://branding/content/icon32.png' })
  if (engine.chosenApp) {
    const { title, ...look } = describe(engine.chosenApp)
    list.push({ value: 'other', title: words.openWith(title), ...look })
  }
  if (!byId('defaultHandler').hidden) {
    const { title, ...look } = describeUsual(info)
    list.push({ value: 'usual', title: title ? words.openWith(title) : words.openUsual, note: words.usual, ...look })
  }
  list.push({ value: 'save', title: words.save, note: await whereItGoes(), picture: 'download' })
  list.push({ value: FIND, title: words.find, note: words.findNote, picture: 'folder-search' })
  byId('ways').replaceChildren(...list.map(way))
  const wanted = document.querySelector(`[name="way"][value="${select}"]`) ?? document.querySelector('[name="way"][value="save"]')
  wanted.checked = true
  show()
}

/** The way that the engine would go by itself. */
function first() {
  const mode = byId('mode').selectedItem
  if (mode === byId('handleInternally')) return 'inside'
  if (mode !== byId('open')) return 'save'
  return byId('openHandler').selectedIndex === 1 ? 'other' : 'usual'
}

async function find(before) {
  const program = await findProgram(words.which)
  if (program) engine.chosenApp = program
  await showWays(program ? 'other' : before)
  fit()
  start()
}

/** The way that is chosen, or the only one that there is. */
let last = 'save'

function show() {
  last = wayChosen()?.value ?? last
  byId('yes').textContent = ways[last].answer
}

/* ---- */

async function begin() {
  // Over a page the engine is handed over. In a window of its own it has been here already.
  const [handed] = window.arguments ?? []
  if (handed) handed.wrappedJSObject.connect(window)
  engine = window.dialog

  const { mLauncher: launcher, isExemptExecutableExtension: isExempt } = engine
  const isProgram = launcher.targetFileIsExecutable && !isExempt
  const canOnlyKeep = byId('normalBox').collapsed || byId('open').disabled
  showFile(isProgram)
  byId('warning').hidden = !isProgram
  if (isProgram) byId('warning').append(icon('triangle-alert'), make('span', {}, words.warning))
  byId('question').textContent = canOnlyKeep ? words.keep : words.what
  byId('ways').hidden = canOnlyKeep
  byId('remember-row').hidden = canOnlyKeep || byId('rememberChoice').hidden
  byId('remember').checked = byId('rememberChoice').checked
  byId('no').textContent = words.no

  if (canOnlyKeep) show()
  else await showWays(first())

  byId('ways').addEventListener('input', ({ target }) => (target.value === FIND ? find(last) : show()))
  byId('no').addEventListener('click', () => byId('unknownContentType').cancelDialog())
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    ways[last].act()
    byId('rememberChoice').checked = byId('remember').checked
    byId('unknownContentType').acceptDialog()
  })

  start()

  // The engine says when that moment is over.
  const its = byId('unknownContentType').getButton('accept')
  const follow = () => allow(!its.disabled)
  new MutationObserver(follow).observe(its, { attributeFilter: ['disabled'] })
  follow()
  if (!isCard()) fit()
}

prepare()
// The card is measured and shown when this is done.
document.mozSubdialogReady = new Promise(resolve => window.addEventListener('load', () => begin().then(resolve), { once: true }))
