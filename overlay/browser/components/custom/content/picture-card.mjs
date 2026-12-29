/* The picture that was just taken, on a small card: it is copied and lies in the downloads already, and here is what
 * people mostly want next. After a while it goes where it can be found later. */

import { copy, icon, iconTile, make, pictureButton, stay } from './make.mjs'
import { isDelete, keysHere } from './shown-keys.mjs'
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

const PASTE = keysHere('Ctrl V')

const WORDS = {
  el: {
    working: 'Μια στιγμή…',
    /** What became of the picture: what happened, and what can be done now. */
    states: {
      kept: ['Αντιγράφηκε και αποθηκεύτηκε', `Πατήστε ${PASTE} εκεί που τη θέλετε. Τη βρίσκετε και στις λήψεις.`],
      private: ['Αντιγράφηκε', `Πατήστε ${PASTE} εκεί που τη θέλετε. Σε ιδιωτικό παράθυρο δεν αποθηκεύεται μόνη της.`],
      asks: ['Αντιγράφηκε', `Πατήστε ${PASTE} εκεί που τη θέλετε, ή αποθηκεύστε τη.`],
      notKept: ['Δεν αποθηκεύτηκε', 'Αντιγράφηκε, αλλά ίσως γέμισε ο δίσκος. Πατήστε «Αποθήκευση» και διαλέξτε άλλο μέρος.'],
      onlyKept: ['Μόνο αποθηκεύτηκε', 'Τη βρίσκετε στις λήψεις. Η αντιγραφή δεν έγινε. Δοκιμάστε την ξανά.'],
      neither: ['Δεν αντιγράφηκε', 'Δοκιμάστε ξανά, ή αποθηκεύστε τη.'],
    },
    failed: 'Η φωτογραφία δεν βγήκε. Δοκιμάστε ξανά.',
    again: 'Αντιγράφηκε ξανά',
    cut: 'Η σελίδα είναι πολύ μεγάλη. Χώρεσε μόνο το πρώτο μέρος της.',
    asPdf: 'Όλη η σελίδα σε PDF',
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
    states: {
      kept: ['Copied and saved', `Press ${PASTE} where you want it. It is in your downloads too.`],
      private: ['Copied', `Press ${PASTE} where you want it. A private window does not save it by itself.`],
      asks: ['Copied', `Press ${PASTE} where you want it, or save it.`],
      notKept: ['Not saved', 'It was copied, but the disk may be full. Press Save and choose another place.'],
      onlyKept: ['Only saved', 'It is in your downloads. Copying did not work. Try it again.'],
      neither: ['Not copied', 'Try again, or save it.'],
    },
    failed: 'The picture could not be taken. Try again.',
    again: 'Copied again',
    cut: 'The page is very long. Only its first part fitted.',
    asPdf: 'The whole page as PDF',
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

/** Here something is still missing. */
const HALF = ['notKept', 'onlyKept', 'neither']

const PNG = 'image/png'
/** The longest name of a file, in letters. */
const LONGEST_NAME = 80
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
  // It is valid as long as nobody copies anything else, in this program or in another one. When another program holds the
  // clipboard right now, nobody can tell later, and then it stays there.
  let copied = null
  try {
    copied = clipboard.getDataSnapshotSync([PNG], clipboard.kGlobalClipboard)
  } catch {}
  return () => copied?.valid && copy('')
}

/** After the page. A page that is a file itself has an ending already, and two of them only confuse. The signs that no
 * file may have in its name mostly stand between two parts of it. */
function fileName(name = '') {
  const tidy = name
    .replace(/\.(pdf|png|jpe?g|gif|webp|avif|svg|html?|txt)$/i, '')
    .replace(/\s*[|/\\:]+\s*/g, ' - ')
    .replace(/\s+/g, ' ')
  // A small picture in a name counts as two signs, and must not be cut in half. Nor should a word.
  const letters = [...tidy]
  const short = letters.length > LONGEST_NAME ? letters.slice(0, LONGEST_NAME).join('').replace(/ \S*$/, '') : tidy
  // With its ending, or everything after a dot in the name would be taken for one.
  return lazy.DownloadPaths.sanitize(`${short.replace(/^[ .]+|[ .]+$/g, '') || text.here}.png`)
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

/** A name that nobody else has. If it is taken it gets a number. */
const freeFile = path => lazy.DownloadPaths.createNiceUniqueFile(new lazy.FileUtils.File(path))

const inDownloads = async name => freeFile(PathUtils.join(await lazy.Downloads.getPreferredDownloadsDirectory(), fileName(name)))

const listOf = () => lazy.Downloads.getList(isPrivate() ? lazy.Downloads.PRIVATE : lazy.Downloads.PUBLIC)

/** Writes it, and puts it among the downloads, where people look for it. If that goes wrong, a file that was chosen to be
 * replaced is still what it was. */
async function write(data, { path }, address) {
  const draft = `${path}.part`
  try {
    await IOUtils.write(path, new Uint8Array(data), { tmpPath: draft })
  } catch (error) {
    // Nobody needs half a picture, nor the empty file that only kept its name free.
    const isEmpty = await IOUtils.stat(path).then(({ size }) => !size, () => false)
    for (const left of isEmpty ? [draft, path] : [draft]) await IOUtils.remove(left, { ignoreAbsent: true }).catch(() => {})
    throw error
  }
  const download = await lazy.Downloads.createDownload({
    // It comes from no address. The one of its page is what the list shows.
    source: { url: `blob:${Services.uuid.generateUUID().toString().slice(1, -1)}`, originalUrl: address, isPrivate: isPrivate() },
    target: path,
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
  #calm = null
  #isSaving = false
  #gone = new AbortController()
  /** Its place among the downloads, once it is kept. */
  download = null
  /** Whether it could not be kept where it should. */
  hasFailed = false
  /** Takes it out of the clipboard, if it could be copied. */
  uncopy = null

  /** `picture` is the canvas and what is known about it. One that was thrown away and is wanted back has its `data`, its
   * `small` picture and the `path` of its file instead. */
  constructor(picture) {
    this.picture = picture
    // No button of the engine, because those cannot be dragged.
    this.view = make('div', { className: 'picture-view', on: { click: () => this.open(), keydown: event => /^( |Enter)$/.test(event.key) && this.open(), dragstart: event => this.#drag(event) } })
    this.sign = make('span', { className: 'picture-sign' })
    this.title = make('strong', { id: 'picture-card-title' }, words.working)
    this.hint = make('p')
    this.more = make('div', { className: 'picture-more' })
    this.actions = make('div', { className: 'picture-actions' })
    this.element = make(
      'section',
      { id: 'picture-card', className: 'own', role: 'dialog', tabindex: '-1', 'aria-labelledby': 'picture-card-title' },
      make('header', {}, make('div', { role: 'status' }, this.sign, this.title, this.hint), pictureButton('x', text.close, () => this.close(), { on: stay })),
      this.view,
      this.more,
      this.actions,
    )
    document.getElementById('tabbrowser-tabbox').append(this.element)
    this.small = picture.small ?? smallOf(picture.canvas, this.view.clientWidth || WIDEST)
    this.view.append(this.small)
    this.#changed()
    this.#listen()
    if (picture.hasKeyboard) this.element.focus()
    this.#arrive(picture.from)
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
      else if (isDelete(event) && this.data) this.erase()
      else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyC' && this.data) this.copyAgain()
      else return
      event.preventDefault()
      event.stopPropagation()
    })
  }

  /** There are other buttons now, and for a moment none of them can be pressed. */
  #changed() {
    clearTimeout(this.#calm)
    this.element.toggleAttribute('new', true)
    this.#calm = setTimeout(() => this.element.removeAttribute('new'), TWICE)
  }

  /** It is copied at once. It is kept as well, unless the person wants to be asked first. */
  async #begin() {
    const { canvas, data, path } = this.picture
    this.data = data ?? (await (await canvas.convertToBlob({ type: PNG })).arrayBuffer())
    this.picture.canvas = null
    this.#copy()
    if (path) await this.save(() => freeFile(path))
    else if (isPrivate() || wantsToChoose()) this.#show()
    else await this.save()
  }

  /** Another program may hold the clipboard for a moment. */
  #copy() {
    this.uncopy = null
    try {
      this.uncopy = copyPicture(this.data)
    } catch (error) {
      console.error(error)
    }
  }

  /** Where it could not be kept once it will not be kept the next time either. */
  async save(where = this.hasFailed || wantsToChoose() ? askWhere : inDownloads) {
    if (this.#isSaving) return
    this.#isSaving = true
    try {
      const file = await where(this.picture.name)
      if (!file) return
      this.download = await write(this.data, file, this.picture.address)
    } catch (error) {
      console.error(error)
      this.hasFailed = true
    } finally {
      this.#isSaving = false
    }
    this.#show()
  }

  get #state() {
    if (this.download) return this.uncopy ? 'kept' : 'onlyKept'
    if (!this.uncopy) return 'neither'
    return this.hasFailed ? 'notKept' : isPrivate() ? 'private' : 'asks'
  }

  /** What became of it, and what can be done with it now. */
  #show() {
    if (card !== this) return
    const { isCut = false, canBePdf, browser } = this.picture
    const isKept = Boolean(this.download)
    const state = this.#state
    const isHalf = HALF.includes(state)
    const [title, hint] = words.states[state]
    this.title.textContent = title
    this.hint.textContent = isCut && !isHalf ? words.cut : hint
    this.element.toggleAttribute('half', isHalf || isCut)
    this.sign.replaceChildren(icon(isHalf || isCut ? 'triangle-alert' : 'circle-check'))
    if (isKept) {
      for (const [name, value] of Object.entries({ role: 'button', tabindex: '0', draggable: 'true', title: words.open, 'aria-label': words.open })) this.view.setAttribute(name, value)
    }
    // The person may have left the page in the meantime, and then it would become a PDF of another one.
    const isPdfBetter = isCut && canBePdf && gBrowser.selectedBrowser === browser
    this.more.replaceChildren(...(isPdfBetter ? [make('button', { type: 'button', className: 'glass-button', on: { click: () => this.savePdf(), ...stay } }, icon('file-down'), words.asPdf)] : []))
    const hadKeyboard = this.actions.contains(document.activeElement)
    const tile = (picture, label, press, title) => make('button', { type: 'button', className: 'tile', title, on: { click: press, ...stay } }, iconTile(picture), make('span', {}, label))
    this.actions.replaceChildren(
      ...[
        !isKept && tile('download', words.save, () => this.save()),
        tile('copy', words.copy, () => this.copyAgain()),
        isKept && tile('external-link', words.open, () => this.open()),
        isKept && tile('folder-open', words.folder, () => this.showInFolder(), text.folder),
        tile('trash-2', words.erase, () => this.erase()),
      ].filter(Boolean),
    )
    if (hadKeyboard) this.actions.firstChild.focus()
    this.#changed()
    this.#leaveLater()
  }

  /* ---- What can be done with it */

  copyAgain() {
    const before = this.#state
    this.#copy()
    if (this.#state !== before) this.#show()
    if (this.uncopy) this.title.textContent = words.again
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

  /** It is gone from everywhere, until somebody wants it back. Then all of it comes back, the card too. */
  async erase() {
    const { picture, download, data, small } = this
    this.close()
    this.uncopy?.()
    const path = download?.target.path
    if (download) {
      await (await listOf()).remove(download)
      await IOUtils.remove(path, { ignoreAbsent: true })
    }
    say(words.erased, { picture: 'trash-2', undo: () => showPicture({ ...picture, from: null, data, small, path }) })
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
