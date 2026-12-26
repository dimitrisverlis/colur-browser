/* Files that a page wants or gives, for the extension that uses it: the window of the computer in which somebody chooses them, and what the page
 * saves (Page.fileChooserOpened, Page.downloadWillBegin). An extension can keep that window closed, but it cannot give a page a file of the
 * person. In Chrome somebody has to allow that in the settings of the extension, and this browser has no such switch. */

import { Downloads } from 'resource://gre/modules/Downloads.sys.mjs'
import { INVALID, check, refuse } from './errors.sys.mjs'
import { frameIdOf } from './ids.sys.mjs'

const { nsIComponentRegistrar, nsIFactory, nsIFilePicker } = Ci

/* ---- The window for choosing files. The engine makes every one of them by one name, also for pages, whose processes ask the main process
 * for it (FilePickerParent.cpp). */

const NAME = '@mozilla.org/filepicker;1'
const REAL = '@mozilla.org/parent/filepicker;1'
const registrar = Components.manager.QueryInterface(nsIComponentRegistrar)

/** The tabs in which none opens: their number → what is done instead of it, with { context, isSeveral }. In the end that says whether the page
 * shall hear that nothing was chosen. */
const held = new Map()

/** The real one, but in these tabs it never opens. */
function makePicker() {
  const real = Cc[REAL].createInstance(nsIFilePicker)
  let page = null
  let instead = null
  const ours = {
    QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']),
    init(context, title, mode, ...more) {
      page = { context, isSeveral: mode === nsIFilePicker.modeOpenMultiple }
      real.init(context, title, mode, ...more)
    },
    open(callback) {
      instead = held.get(page?.context?.top.browserId)
      if (!instead) return real.open(callback)
      // "Yes" without any file is something of which a page hears nothing. Its field can ask again afterwards.
      instead(page).then(isCancelled => callback.done(isCancelled ? nsIFilePicker.returnCancel : nsIFilePicker.returnOK))
    },
    get file() {
      return instead ? null : real.file
    },
    get files() {
      // An empty list. Without any the engine would stop (FilePickerParent.cpp).
      return instead ? Cc['@mozilla.org/array;1'].createInstance(Ci.nsIArray).enumerate() : real.files
    },
  }
  for (const name in real) {
    if (name in ours) continue
    const get = () => (typeof real[name] === 'function' ? real[name].bind(real) : real[name])
    Object.defineProperty(ours, name, { get, set: value => void (real[name] = value) })
  }
  return ours
}

let factory = null
let before = null
function hold(browserId, instead) {
  held.set(browserId, instead)
  if (factory) return
  factory = { QueryInterface: ChromeUtils.generateQI(['nsIFactory']), createInstance: kind => makePicker().QueryInterface(kind) }
  factory.id = Services.uuid.generateUUID()
  before = registrar.contractIDToCID(NAME)
  registrar.registerFactory(factory.id, 'files for a page that an extension uses', NAME, factory.QueryInterface(nsIFactory))
}
function letGo(browserId) {
  if (!held.delete(browserId) || held.size) return
  registrar.unregisterFactory(factory.id, factory)
  // The engine's own is there again under its name.
  registrar.registerFactory(before, '', NAME, null)
  factory = null
}

/* ---- */

const stateOf = ({ stopped, succeeded }) => (succeeded ? 'completed' : stopped ? 'canceled' : 'inProgress')

export default class Files {
  /** The downloads of this tab → the name that they have for the extension. */
  #names = new WeakMap()
  #isListening = false

  constructor(session) {
    this.session = session
  }

  end() {
    this.rest()
  }

  /* ---- Choosing files */

  'Page.setInterceptFileChooserDialog'(params) {
    const { cancel, enabled, mode } = check(params, { enabled: 'boolean', cancel: 'boolean?', mode: 'string?' })
    if (cancel !== undefined && mode !== undefined) refuse("Cannot specify both 'cancel' and 'mode'", INVALID)
    if (mode !== undefined && !['cancel', 'handle'].includes(mode)) refuse("Invalid mode: must be 'handle' or 'cancel'", INVALID)
    if (!enabled) return this.#letGo()
    if (mode === 'handle') refuse('Not allowed')
    this.session.note('files', true)
    this.session.toAll('page.followFiles', true)
    hold(this.session.browserId, async about => {
      await this.#tell(about)
      return cancel ?? mode === 'cancel'
    })
  }
  #letGo() {
    if (!held.has(this.session.browserId)) return
    letGo(this.session.browserId)
    this.session.note('files', false)
    this.session.toAll('page.followFiles', false)
  }

  /** Which field it is only its document knows. */
  async #tell({ context, isSeveral }) {
    const frameId = frameIdOf(context)
    // This part gives the elements their numbers.
    this.session.part('document')
    const asking = await this.session.ask(context, 'page.asking').catch(() => ({}))
    const { backendNodeId, isSeveral: isMany = isSeveral } = asking
    const mode = isMany ? 'selectMultiple' : 'selectSingle'
    this.session.say('Page.fileChooserOpened', { frameId, mode, ...(backendNodeId ? { backendNodeId } : {}) })
  }

  'Page.handleFileChooser'(params) {
    check(params, { requestId: 'string', action: 'string', paths: 'array?' })
    refuse('Not allowed')
  }
  'DOM.setFileInputFiles'(params) {
    check(params, { files: 'array', backendNodeId: 'number?', nodeId: 'number?', objectId: 'string?' })
    refuse('Not allowed')
  }
  'DOM.getFileInfo'(params) {
    check(params, { objectId: 'string' })
    refuse('Not allowed')
  }

  /* ---- What the page saves */

  /** Together with Page.enable. */
  async follow() {
    this.#isListening = true
    const list = (this.list ??= await Downloads.getList(Downloads.ALL))
    if (!this.#isListening || this.view) return
    let isOld = true
    // It begins with all those that are there already.
    this.view = { onDownloadAdded: download => isOld || this.#begins(download), onDownloadChanged: download => this.#goesOn(download) }
    list.addView(this.view)
    isOld = false
  }
  rest() {
    this.#letGo()
    this.#isListening = false
    if (this.view) this.list.removeView(this.view)
    this.view = null
  }

  #begins(download) {
    const { source, target } = download
    const context = BrowsingContext.get(source.browsingContextId)
    if (context?.top.browserId !== this.session.browserId) return
    const guid = Services.uuid.generateUUID().toString().slice(1, -1)
    this.#names.set(download, guid)
    const suggestedFilename = PathUtils.filename(target.path)
    this.session.say('Page.downloadWillBegin', { frameId: frameIdOf(context), guid, url: source.url, suggestedFilename })
    this.#goesOn(download)
  }
  #goesOn(download) {
    const guid = this.#names.get(download)
    if (!guid) return
    const { currentBytes: receivedBytes, totalBytes } = download
    const state = stateOf(download)
    // Not every website says how long a file is.
    this.session.say('Page.downloadProgress', { guid, totalBytes: totalBytes || (state === 'completed' ? receivedBytes : 0), receivedBytes, state })
    if (state !== 'inProgress') this.#names.delete(download)
  }
}
