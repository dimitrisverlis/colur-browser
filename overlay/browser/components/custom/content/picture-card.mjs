/* The picture that was just taken, on a small card: it is copied and lies in the downloads already, and here is what
 * people mostly want next. After a while it goes where it can be found later. */

import { copy, iconTile, make, pictureButton, stay } from './make.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadPaths: 'resource://gre/modules/DownloadPaths.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  DownloadsCommon: 'moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs',
  FileUtils: 'resource://gre/modules/FileUtils.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const WORDS = {
  el: {
    working: 'Μια στιγμή…',
    kept: 'Αντιγράφηκε και αποθηκεύτηκε',
    keptHint: 'Πατήστε Ctrl V εκεί που τη θέλετε. Τη βρίσκετε και στις λήψεις.',
    copied: 'Αντιγράφηκε',
    privateHint: 'Πατήστε Ctrl V εκεί που τη θέλετε. Στο ιδιωτικό παράθυρο δεν αποθηκεύεται, εκτός αν το ζητήσετε.',
    askHint: 'Πατήστε Ctrl V εκεί που τη θέλετε, ή αποθηκεύστε τη.',
    notKept: 'Αντιγράφηκε, αλλά δεν αποθηκεύτηκε',
    notKeptHint: 'Ίσως δεν υπάρχει χώρος, ή λείπει ο φάκελος των λήψεων.',
    onlyKept: 'Αποθηκεύτηκε',
    onlyKeptHint: 'Τη βρίσκετε στις λήψεις. Η αντιγραφή δεν έγινε, δοκιμάστε την ξανά.',
    neither: 'Δεν αποθηκεύτηκε ακόμα',
    neitherHint: 'Δοκιμάστε ξανά με ένα από τα κουμπιά.',
    failed: 'Η φωτογραφία δεν βγήκε. Δοκιμάστε ξανά.',
    again: 'Αντιγράφηκε ξανά',
    cut: 'Η σελίδα είναι πολύ μεγάλη. Χώρεσε μόνο το πρώτο μέρος της.',
    asPdf: 'Όλη σε PDF',
    copy: 'Αντιγραφή',
    open: 'Άνοιγμα',
    folder: 'Φάκελος',
    save: 'Αποθήκευση',
    erase: 'Διαγραφή',
    erased: 'Η φωτογραφία διαγράφηκε',
    where: 'Πού να αποθηκευτεί η φωτογραφία;',
  },
  en: {
    working: 'One moment…',
    kept: 'Copied and saved',
    keptHint: 'Press Ctrl V where you want it. It is in your downloads too.',
    copied: 'Copied',
    privateHint: 'Press Ctrl V where you want it. A private window does not save it unless you ask.',
    askHint: 'Press Ctrl V where you want it, or save it.',
    notKept: 'Copied, but not saved',
    notKeptHint: 'There may be no room left, or the downloads folder is missing.',
    onlyKept: 'Saved',
    onlyKeptHint: 'It is in your downloads. Copying did not work, try it again.',
    neither: 'Not saved yet',
    neitherHint: 'Try again with one of the buttons.',
    failed: 'The picture could not be taken. Try again.',
    again: 'Copied again',
    cut: 'The page is very long. Only its first part fitted.',
    asPdf: 'All of it as PDF',
    copy: 'Copy',
    open: 'Open',
    folder: 'Folder',
    save: 'Save',
    erase: 'Delete',
    erased: 'The picture was deleted',
    where: 'Where should the picture be saved?',
  },
}
const words = WORDS[language]

const PNG = 'image/png'
/** So long it stays by itself. Whoever points at it or uses the keyboard in it has all the time in the world. */
const SHOWN = 16_000
/** The highest that the picture is on the card, and how wide it can be while nobody sees the card yet. */
const HIGHEST = 190
const WIDEST = 314
/** Many people press everything twice. The second press must not reach a button that appeared under the mouse. */
export const TWICE = 500

const isPrivate = () => lazy.PrivateBrowsingUtils.isWindowPrivate(window)
const wantsToChoose = () => !Services.prefs.getBoolPref('browser.download.useDownloadDir', true)

export function sayFailed(error) {
  console.error(error)
  say(words.failed, { picture: 'triangle-alert' })
}

/** Copies it, and gives back a way to take it out again. What is copied in a private window stays out of the list that
 * Windows keeps of copied things. */
function copyPicture(data) {
  const { clipboard } = Services
  const image = Cc['@mozilla.org/image/tools;1'].getService(Ci.imgITools).decodeImageFromArrayBuffer(data, PNG)
  const parcel = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable)
  parcel.init(docShell.QueryInterface(Ci.nsILoadContext))
  parcel.addDataFlavor('application/x-moz-nativeimage')
  parcel.setTransferData('application/x-moz-nativeimage', image)
  clipboard.setData(parcel, null, clipboard.kGlobalClipboard)
  // It is valid as long as nobody copies anything else, in this program or in another one.
  const copied = clipboard.getDataSnapshotSync([PNG], clipboard.kGlobalClipboard)
  return () => copied.valid && copy('')
}

/** After the page. A page that is a file itself has an ending already, and two of them only confuse. The signs that no
 * file may have in its name mostly stand between two parts of it. */
function fileName(name = '') {
  const words = name
    .replace(/\.(pdf|png|jpe?g|gif|webp|avif|svg|html?|txt)$/i, '')
    .replace(/\s*[|/\\:]+\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^[ .]+|[ .]+$/g, '')
  // With its ending, or everything after a dot in the name would be taken for one.
  return lazy.DownloadPaths.sanitize(`${words || text.here}.png`)
}

/** Where the person wants it, or nothing when they change their mind. */
async function askWhere(name) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(browsingContext, words.where, Ci.nsIFilePicker.modeSave)
  picker.appendFilters(Ci.nsIFilePicker.filterImages)
  picker.defaultExtension = 'png'
  picker.defaultString = fileName(name)
  picker.displayDirectory = new lazy.FileUtils.File(await lazy.Downloads.getPreferredDownloadsDirectory())
  const answer = await new Promise(resolve => picker.open(resolve))
  return answer === Ci.nsIFilePicker.returnCancel ? null : picker.file
}

/** In the downloads folder, named after the page. If the name is taken it gets a number. */
async function newFile(name) {
  const file = new lazy.FileUtils.File(await lazy.Downloads.getPreferredDownloadsDirectory())
  file.append(fileName(name))
  return lazy.DownloadPaths.createNiceUniqueFile(file)
}

const listOf = () => lazy.Downloads.getList(isPrivate() ? lazy.Downloads.PRIVATE : lazy.Downloads.PUBLIC)

/** Writes it, and puts it among the downloads, where people look for it. */
async function write(data, file, address) {
  try {
    await IOUtils.write(file.path, new Uint8Array(data))
  } catch (error) {
    // The name was taken already, and nobody needs a file with nothing in it.
    await IOUtils.remove(file.path, { ignoreAbsent: true }).catch(() => {})
    throw error
  }
  const download = await lazy.Downloads.createDownload({
    // It comes from no address. The one of its page is what the list shows.
    source: { url: `blob:${Services.uuid.generateUUID().toString().slice(1, -1)}`, originalUrl: address, isPrivate: isPrivate() },
    target: file.path,
    startTime: Date.now(),
    contentType: PNG,
    succeeded: true,
    openDownloadsListOnStart: false,
  })
  await download.target.refresh()
  await (await listOf()).add(download)
  return download
}

/** The picture as it is on the card, small. A long page shows its beginning. */
function smallOf(canvas, room) {
  const wide = canvas.width / devicePixelRatio
  const tall = canvas.height / devicePixelRatio
  const isLong = tall > wide * 1.6 && tall > HIGHEST
  const scale = Math.min(1, room / wide, isLong ? 1 : HIGHEST / tall)
  const width = Math.max(1, Math.round(wide * scale))
  const height = Math.max(1, Math.min(HIGHEST, Math.round(tall * scale)))
  const small = make('canvas', { width: Math.round(width * devicePixelRatio), height: Math.round(height * devicePixelRatio), 'aria-hidden': 'true' })
  small.style.width = `${width}px`
  small.style.height = `${height}px`
  small.toggleAttribute('long', isLong)
  // By halves, because what is made much smaller at once loses its thin lines and letters.
  let from = canvas
  let size = { width: canvas.width, height: Math.min(canvas.height, Math.round((canvas.width * height) / width)) }
  while (size.width > small.width * 2) {
    const half = { width: Math.ceil(size.width / 2), height: Math.ceil(size.height / 2) }
    const next = new OffscreenCanvas(half.width, half.height)
    next.getContext('2d', { willReadFrequently: true }).drawImage(from, 0, 0, size.width, size.height, 0, 0, half.width, half.height)
    from = next
    size = half
  }
  small.getContext('2d', { willReadFrequently: true }).drawImage(from, 0, 0, size.width, size.height, 0, 0, small.width, small.height)
  return small
}

let card = null

class PictureCard {
  #timer = null
  #gone = new AbortController()
  /** Its place among the downloads, once it is kept. */
  download = null
  /** Takes it out of the clipboard, if it could be copied. */
  uncopy = null

  constructor({ canvas, name, address, browser, isCut, canBePdf, from, hasKeyboard }) {
    Object.assign(this, { canvas, name, address, browser, isCut, canBePdf })
    // No button of the engine, because those cannot be dragged.
    this.view = make('div', { className: 'picture-view', on: { click: () => this.open(), keydown: event => /^( |Enter)$/.test(event.key) && this.open(), dragstart: event => this.#drag(event) } })
    this.title = make('strong', { id: 'picture-card-title' }, words.working)
    this.hint = make('span')
    this.actions = make('div', { className: 'picture-actions' })
    this.element = make(
      'section',
      { id: 'picture-card', className: 'own', role: 'dialog', tabindex: '-1', 'aria-labelledby': 'picture-card-title' },
      make('header', {}, make('div', { role: 'status' }, this.title, this.hint), pictureButton('x', text.close, () => this.close(), { on: stay })),
      this.view,
      this.actions,
    )
    document.getElementById('tabbrowser-tabbox').append(this.element)
    this.small = smallOf(canvas, this.view.clientWidth || WIDEST)
    this.view.append(this.small)
    this.element.toggleAttribute('new', true)
    setTimeout(() => this.element.removeAttribute('new'), TWICE)
    this.#listen()
    if (hasKeyboard) this.element.focus()
    this.#arrive(from)
    this.#begin().catch(error => {
      this.close()
      sayFailed(error)
    })
  }

  #listen() {
    const { element } = this
    // Most people still have the keyboard in the page, and there Escape puts the card away too. The page hears it as well.
    const inPage = event => event.key === 'Escape' && document.activeElement === gBrowser.selectedBrowser && this.close()
    window.addEventListener('keydown', inPage, { capture: true, signal: this.#gone.signal })
    element.addEventListener('mouseenter', () => this.#stay())
    element.addEventListener('mouseleave', () => this.#leaveLater(SHOWN / 2))
    element.addEventListener('focusin', () => this.#stay())
    element.addEventListener('focusout', ({ relatedTarget }) => element.contains(relatedTarget) || this.#leaveLater())
    element.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.close()
      else if (event.key === 'Delete' && this.data) this.erase()
      else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyC' && this.data) this.copyAgain()
      else return
      event.preventDefault()
      event.stopPropagation()
    })
  }

  /** It is copied at once. It is kept as well, unless the person wants to be asked first. */
  async #begin() {
    const blob = await this.canvas.convertToBlob({ type: PNG })
    this.data = await blob.arrayBuffer()
    this.canvas = null
    this.#copy()
    if (isPrivate()) this.#say(words.copied, words.privateHint)
    else if (wantsToChoose()) this.#say(words.copied, words.askHint)
    else await this.save(() => newFile(this.name))
  }

  /** Another program may hold the clipboard for a moment. */
  #copy() {
    try {
      this.uncopy = copyPicture(this.data)
    } catch (error) {
      console.error(error)
    }
  }

  async save(where = () => (wantsToChoose() ? askWhere(this.name) : newFile(this.name))) {
    try {
      const file = await where()
      if (!file) return
      this.download = await write(this.data, file, this.address)
      if (this.uncopy) this.#say(words.kept, words.keptHint)
      else this.#say(words.onlyKept, words.onlyKeptHint)
    } catch (error) {
      console.error(error)
      this.#say(words.notKept, words.notKeptHint)
    }
  }

  /** What became of it, and what can be done with it now. */
  #say(title, hint) {
    if (card !== this) return
    const isKept = Boolean(this.download)
    const isNowhere = !isKept && !this.uncopy
    this.title.textContent = isNowhere ? words.neither : title
    this.hint.textContent = isNowhere ? words.neitherHint : this.isCut ? words.cut : hint
    if (isKept) {
      for (const [name, value] of Object.entries({ role: 'button', tabindex: '0', draggable: 'true', title: words.open, 'aria-label': words.open })) this.view.setAttribute(name, value)
    }
    const tile = (picture, label, press, title) => make('button', { type: 'button', className: 'tile', title, on: { click: press, ...stay } }, iconTile(picture), make('span', {}, label))
    // The person may have left the page in the meantime, and then it would become a PDF of another one.
    const isPdfBetter = this.isCut && this.canBePdf && gBrowser.selectedBrowser === this.browser
    this.actions.replaceChildren(
      ...[
        !isKept && tile('download', words.save, () => this.save()),
        tile('copy', words.copy, () => this.copyAgain()),
        isPdfBetter && tile('file-down', words.asPdf, () => this.savePdf()),
        isKept && tile('external-link', words.open, () => this.open()),
        isKept && tile('folder-open', words.folder, () => this.showInFolder(), text.folder),
        tile('trash-2', words.erase, () => this.erase()),
      ].filter(Boolean),
    )
    this.#leaveLater()
  }

  /* ---- What can be done with it */

  copyAgain() {
    this.uncopy = null
    this.#copy()
    const { onlyKept, onlyKeptHint, neither, neitherHint } = words
    if (this.uncopy) this.title.textContent = words.again
    else [this.title.textContent, this.hint.textContent] = this.download ? [onlyKept, onlyKeptHint] : [neither, neitherHint]
  }

  /** A PDF has as many pages as it needs. */
  async savePdf() {
    const { PAGE_WORK } = await import('./page-work.mjs')
    this.close()
    PAGE_WORK.find(({ id }) => id === 'pdf').press()
  }

  open() {
    if (this.download) lazy.DownloadsCommon.openDownload(this.download)
  }

  showInFolder() {
    lazy.DownloadsCommon.showDownloadedFile(new lazy.FileUtils.File(this.download.target.path))
  }

  /** It is gone from everywhere, until somebody wants it back. */
  async erase() {
    const { download, data, address } = this
    this.close()
    this.uncopy?.()
    const path = download?.target.path
    if (download) {
      await (await listOf()).remove(download)
      await IOUtils.remove(path, { ignoreAbsent: true })
    }
    say(words.erased, {
      picture: 'trash-2',
      async undo() {
        if (path) await write(data, new lazy.FileUtils.File(path), address)
        copyPicture(data)
      },
    })
  }

  /** It can be pulled off the card into a letter, a page or a folder. */
  #drag(event) {
    const file = new lazy.FileUtils.File(this.download.target.path)
    const { dataTransfer } = event
    dataTransfer.mozSetDataAt('application/x-moz-file', file, 0)
    dataTransfer.setData('text/uri-list', Services.io.newFileURI(file).spec)
    dataTransfer.effectAllowed = 'copy'
    dataTransfer.setDragImage(this.small, 20, 20)
  }

  /* ---- Coming and going */

  #stay() {
    clearTimeout(this.#timer)
  }

  #leaveLater(after = SHOWN) {
    this.#stay()
    const { element } = this
    if (!element.isConnected || element.matches(':hover') || element.contains(document.activeElement)) return
    this.#timer = setTimeout(() => this.#leave(), after)
  }

  #arrive(from) {
    if (!from || matchMedia('(prefers-reduced-motion)').matches) return
    const to = this.small.getBoundingClientRect()
    const x = from.left + from.width / 2 - to.left - to.width / 2
    const y = from.top + from.height / 2 - to.top - to.height / 2
    this.small.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, {}], { duration: 260, easing: 'cubic-bezier(0.2, 0.85, 0.3, 1)' })
  }

  /** It goes into the button behind which it lies from now on, among the downloads. */
  async #leave() {
    const { element } = this
    // A film fills the screen, and nobody has seen it yet.
    if (!element.checkVisibility()) {
      this.#leaveLater()
      return
    }
    const home = document.getElementById('open-downloads')
    if (this.download && home?.checkVisibility() && !matchMedia('(prefers-reduced-motion)').matches) {
      const from = element.getBoundingClientRect()
      const to = home.getBoundingClientRect()
      const x = to.left + to.width / 2 - from.left - from.width / 2
      const y = to.top + to.height / 2 - from.top - from.height / 2
      element.toggleAttribute('leaving', true)
      await element.animate([{}, { transform: `translate(${x}px, ${y}px) scale(${to.width / from.width}, ${to.height / from.height})`, opacity: 0.2 }], { duration: 260, easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)' }).finished.catch(() => {})
    }
    this.close()
  }

  close() {
    if (card !== this) return
    card = null
    const hadKeyboard = this.element.contains(document.activeElement)
    this.#stay()
    this.#gone.abort()
    this.element.remove()
    if (hadKeyboard) gBrowser.selectedBrowser.focus()
  }
}

export const closeCard = () => card?.close()

export function showPicture(picture) {
  closeCard()
  card = new PictureCard(picture)
}
