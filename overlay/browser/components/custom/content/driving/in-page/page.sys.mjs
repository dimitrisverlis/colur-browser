/* What a document tells of itself: that it has been read, that everything in it is there, and that nothing more is on its way to it
 * (driving/frames.sys.mjs). Its measures (driving/pictures.sys.mjs), the files of which it is made (driving/pages.sys.mjs), which of its fields
 * asks the person for files (driving/files.sys.mjs), and what shall not be on paper (driving/paper.sys.mjs). */

import { NetUtil } from 'resource://gre/modules/NetUtil.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { refuse } from '../errors.sys.mjs'

/** How many requests may be under way while the network counts as quiet, and for how long that has to last. The numbers are Chrome's. */
const QUIET = { networkAlmostIdle: 2, networkIdle: 0 }
const LASTS = 500
const LOOKS_EVERY = 100

/** The engine says this right before the window for choosing files opens. */
const ASKING = 'file-input-picker-opening'

/** Frames have a list of their own, and what scripts ask for Chrome does not name here. */
const NOT_NAMED = ['beacon', 'embed', 'fetch', 'frame', 'iframe', 'object', 'xmlhttprequest']
/** By what was asked for, when the answer did not say what it is. These two have no parent, because a website can call a type "constructor". */
const ASKED_AS = { __proto__: null, audio: 'Media', image: 'Image', img: 'Image', script: 'Script', track: 'TextTrack', video: 'Media' }
const KINDS = { __proto__: null, audio: 'Media', font: 'Font', image: 'Image', video: 'Media' }
function kindOf({ contentType, initiatorType }) {
  if (contentType === 'text/css') return 'Stylesheet'
  if (/javascript/.test(contentType)) return 'Script'
  return KINDS[contentType.split('/')[0]] ?? ASKED_AS[initiatorType] ?? 'Other'
}
const isText = type => /^text\/|\b(json|xml|javascript)$/.test(type) && !type.startsWith('image/')

/** The way to an element from the outermost one of its tree. No mark is needed for it that the page could see. */
function pathTo(element) {
  const place = one => (one.parentNode ? Array.prototype.indexOf.call(one.parentNode.children, one) + 1 : 1)
  const steps = []
  for (let one = element; one; one = one.parentElement) steps.unshift(`:nth-child(${place(one)})`)
  return steps.join(' > ')
}
/** A style with which these are not on paper. */
function sheetWithout(elements) {
  const rule = `${elements.map(pathTo).join()} { visibility: hidden !important }`
  return `data:text/css,${encodeURIComponent(`@media print { ${rule} }`)}`
}

const readAll = (stream, how) => (stream.available() ? NetUtil.readInputStreamToString(stream, stream.available(), how) : '')

export default class Page {
  static hears = ['DOMWindowCreated', 'DOMDocElementInserted', 'DOMContentLoaded', 'load']

  /** The window, as long as something goes on here that has to stop when somebody leaves the page. */
  #view = null
  /** What hears of a field that asks for files, and the field that has asked last. */
  #hearAsking = null
  #field = null
  /** The document whose first element has come. False as long as a new one has none, and null when nobody was here at its beginning. */
  #begun = null
  /** The frames that shall not be printed. */
  #hiding = null

  constructor(actor) {
    this.actor = actor
  }

  end() {
    this.rest()
    this.followFiles(false)
    if (this.#hiding) this.shownOnPaper()
    this.#view?.removeEventListener('pagehide', this.#leave, { mozSystemGroup: true })
    this.#view = null
  }
  /** The engine also says this when the tab goes to another window, and there the page stays as it is (nsContentUtils.cpp). `persisted` can mean
   * nothing else here: a page that is used never goes into the memory of the engine. */
  #leave = ({ persisted }) => persisted || this.end()
  #goOn() {
    this.#view ??= this.#window
    this.#view.addEventListener('pagehide', this.#leave, { mozSystemGroup: true })
  }

  get #window() {
    return this.actor.contentWindow
  }

  /** For whoever only wants to know whether the page still answers. */
  answer() {
    return true
  }

  /* ---- What happens to it */

  handleEvent({ type: name }) {
    if (name === 'DOMWindowCreated') return void (this.#begun = false)
    if (name === 'DOMDocElementInserted') return this.#begin()
    this.#tell(name)
    if (name !== 'DOMContentLoaded') return
    const { files, life } = this.actor.notes
    if (life) this.#watch(Object.keys(QUIET))
    if (files) this.followFiles(true)
  }
  /** The first element is there. When the document has had one before, a script writes it anew (document.open), and that has taken away everybody
   * who listens. Its times say so too, but after an error page they are those of that page, so they only count when nobody was here before. */
  #begin() {
    const { doc } = this.actor
    const isAnew = this.#begun === null ? this.#window.performance.timing.domContentLoadedEventEnd > 0 : this.#begun === doc
    this.#begun = doc
    if (!isAnew) return
    this.rest()
    if (this.#view) this.#goOn()
    this.actor.sendAsyncMessage('frames.opened')
  }
  #tell = (name, ago = 0) => this.actor.sendAsyncMessage('frames.life', { name, ago })

  /** What has happened so far: [{ name, ago }]. From now on it also tells of the network. */
  past() {
    const { doc } = this.actor
    const { domContentLoadedEventEnd: readAt, loadEventEnd: loadedAt } = this.#window.performance.timing
    // An empty first page has no times.
    const [isRead, isLoaded] = [readAt, loadedAt].map(at => at > 0 || doc.isInitialDocument)
    const since = at => (at ? Date.now() - at : 0)
    const past = []
    if (isRead) past.push({ name: 'DOMContentLoaded', ago: since(readAt) })
    if (isLoaded) past.push({ name: 'load', ago: since(loadedAt) })
    // Nobody has looked at the network until now. If it is quiet long after the page was there, it has been so before.
    const isLongAgo = isLoaded && (!loadedAt || since(loadedAt) > LASTS)
    const wasQuiet = Object.keys(QUIET).filter(name => isLongAgo && this.#requests <= QUIET[name])
    if (isRead) this.#watch(Object.keys(QUIET).filter(name => !wasQuiet.includes(name)))
    return [...past, ...wasQuiet.map(name => ({ name, ago: Math.max(since(loadedAt) - LASTS, 0) }))]
  }

  /** What is under way for this document now, also from its scripts. */
  get #requests() {
    const group = this.actor.doc?.documentLoadGroup
    return group ? Array.from(group.requests).filter(one => one instanceof Ci.nsIChannel || one instanceof Ci.imgIRequest).length : 0
  }

  /** Says once for each of these names that the network has become quiet. */
  #watch(names) {
    this.#goOn()
    this.rest()
    const left = new Set(names)
    const since = {}
    const look = () => {
      const count = this.#requests
      for (const name of left) {
        if (count > QUIET[name]) delete since[name]
        else since[name] ??= Date.now()
        const lasted = Date.now() - since[name]
        if (!(lasted >= LASTS)) continue
        left.delete(name)
        this.#tell(name, lasted)
      }
      this.timer = left.size ? setTimeout(look, LOOKS_EVERY) : null
    }
    look()
  }
  rest() {
    clearTimeout(this.timer)
  }

  /* ---- Of what it is made */

  resources() {
    const { doc } = this.actor
    const { performance } = this.#window
    // The small picture of a website is asked for by our own window.
    const isIcon = ({ initiatorType, name }) => initiatorType === 'other' && /\/favicon\.ico$/.test(name)
    const requested = performance.getEntriesByType('resource').filter(one => !NOT_NAMED.includes(one.initiatorType) && !isIcon(one))
    const list = new Map()
    for (const one of requested) {
      const { contentType: mimeType, decodedBodySize: contentSize, name: url } = one
      list.set(url, { url, type: kindOf(one), mimeType, contentSize })
    }
    // The engine keeps only the first 250, and a page can empty that list.
    for (const { href: url } of doc.styleSheets) {
      if (url && list.get(url)?.type !== 'Stylesheet') list.set(url, { url, type: 'Stylesheet', mimeType: 'text/css' })
    }
    return [...list.values()]
  }

  /** The text of one of them, out of the memory of the browser. Others are not read: that would be a way around the rules of the web. */
  async resource(url) {
    const { doc } = this.actor
    const type = url === doc.documentURI.split('#')[0] ? 'Document' : this.resources().find(one => one.url === url)?.type
    if (!type) refuse('No resource with given URL found')
    const channel = NetUtil.newChannel({
      uri: url,
      loadingNode: doc,
      securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,
      contentPolicyType: type === 'Stylesheet' ? Ci.nsIContentPolicy.TYPE_INTERNAL_STYLESHEET : Ci.nsIContentPolicy.TYPE_OTHER,
    })
    channel.loadFlags |= Ci.nsIRequest.LOAD_FROM_CACHE
    const { stream, status } = await new Promise(resolve => NetUtil.asyncFetch(channel, (stream, status) => resolve({ stream, status })))
    if (!Components.isSuccessCode(status)) refuse('Content unavailable. Resource was not cached')
    if (type !== 'Stylesheet' && !isText(channel.contentType)) return { content: btoa(readAll(stream)), base64Encoded: true }
    const charset = channel.contentCharset || doc.characterSet
    return { content: readAll(stream, { charset, replacement: Ci.nsIConverterInputStream.DEFAULT_REPLACEMENT_CHARACTER }), base64Encoded: false }
  }

  /* ---- Its fields for files */

  followFiles(isWanted) {
    if (isWanted === Boolean(this.#hearAsking)) return
    if (!isWanted) Services.obs.removeObserver(this.#hearAsking, ASKING)
    this.#hearAsking = isWanted ? field => field.ownerDocument === this.actor.doc && (this.#field = Cu.getWeakReference(field)) : null
    if (!isWanted) return
    this.#goOn()
    Services.obs.addObserver(this.#hearAsking, ASKING)
  }
  /** The field that has asked last. */
  async asking() {
    const field = this.#field?.get()
    if (!field) return {}
    return { isSeveral: field.multiple, backendNodeId: await this.actor.part('document').numberFor(field) }
  }

  /* ---- For its picture */

  /** All in pixels of the page. How much the page is zoomed only the main process knows (BrowsingContext.fullZoom). */
  measures() {
    const { contentWindow: page, document } = this.actor
    // Whoever asks wants what is there now.
    page.windowUtils.flushLayoutWithoutThrottledAnimations?.()
    const { visualViewport: seen } = page
    const all = document.scrollingElement ?? document.documentElement
    return {
      left: page.scrollX,
      top: page.scrollY,
      seen: {
        offsetX: seen.offsetLeft, offsetY: seen.offsetTop, pageX: seen.pageLeft, pageY: seen.pageTop,
        width: seen.width, height: seen.height, scale: seen.scale,
      },
      width: all.scrollWidth,
      height: all.scrollHeight,
    }
  }

  /** The smallest box around a frame that stands in this document, in pixels from the corner of its window, and how far that is scrolled. With
   * `inside` it is the box around such a part of the frame. Nothing when nobody can see it. */
  frameAt({ id, inside }) {
    const { contentWindow: page, doc } = this.actor
    const element = BrowsingContext.get(id)?.embedderElement
    if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
    const box = inside ? 'content' : 'border'
    const [flat, seen] = [true, false].map(ignoreTransforms => element.getBoxQuads({ box, ignoreTransforms, relativeTo: doc })[0])
    const { height, width } = flat?.getBounds() ?? {}
    if (!width || !height) return null
    const { p1: corner, p2: right, p4: below } = seen
    const { bottom = height, left = 0, right: end = width, top = 0 } = inside ?? {}
    // A frame can be turned or drawn larger. What lies outside of it nobody sees.
    const points = [[left, top], [end, top], [left, bottom], [end, bottom]].map(([x, y]) => {
      const [across, down] = [Math.min(Math.max(x / width, 0), 1), Math.min(Math.max(y / height, 0), 1)]
      return ['x', 'y'].map(way => corner[way] + across * (right[way] - corner[way]) + down * (below[way] - corner[way]))
    })
    const [xs, ys] = [0, 1].map(way => points.map(point => point[way]))
    return {
      left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys),
      scrolled: [page.scrollX, page.scrollY],
    }
  }

  /* ---- On paper */

  /** The engine prints a copy of the document. It makes that right after it has told the page, and the copy takes this style with it. So these
   * frames are not on the paper, and the page itself never looks different. */
  hideOnPaper(ids) {
    this.#hiding = { ids, isDone: false }
    this.#window.addEventListener('beforeprint', this.#hide, { mozSystemGroup: true })
    this.#window.docShell.chromeEventHandler.addEventListener('afterprint', this.#show, true)
  }
  /** Afterwards: whether all of them were hidden. */
  shownOnPaper() {
    const isDone = Boolean(this.#hiding?.isDone)
    this.#hiding = null
    this.#window?.removeEventListener('beforeprint', this.#hide, { mozSystemGroup: true })
    this.#window?.docShell?.chromeEventHandler.removeEventListener('afterprint', this.#show, true)
    return isDone
  }
  /** After everybody in the page who hears of it, so that nobody changes anything afterwards. */
  #hide = () => {
    const frames = this.#hiding.ids.map(id => BrowsingContext.get(id)?.embedderElement).filter(Boolean)
    const sheet = sheetWithout(frames)
    this.#window.windowUtils.loadSheetUsingURIString(sheet, Ci.nsIDOMWindowUtils.AGENT_SHEET)
    Object.assign(this.#hiding, { frames, sheet })
  }
  /** Before everybody in the page. */
  #show = ({ target }) => {
    const { frames, ids, sheet } = this.#hiding
    if (target !== this.#window || !sheet) return
    this.#window.windowUtils.removeSheetUsingURIString(sheet, Ci.nsIDOMWindowUtils.AGENT_SHEET)
    // A page can still change something when it hears that it looks as on paper. Then it could be another frame that was hidden.
    this.#hiding.isDone = frames.length === ids.length && frames.every(one => one.isConnected) && sheetWithout(frames) === sheet
  }
}
