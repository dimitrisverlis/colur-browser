/* «Μόνο το κείμενο»: the text of a page without everything around it. Firefox makes one of these for every page at
 * about:reader (AboutReaderChild), where its own AboutReader used to be. */

import { ReaderMode } from 'moz-src:///toolkit/components/reader/ReaderMode.sys.mjs'
import { headingsOf, lengthOf, placePictures, showArticle, siteOf } from './reading-article.sys.mjs'
import { articleOf, download, findPlace, placeOn } from './reading-find.sys.mjs'
import { Look } from './reading-look.sys.mjs'
import { language, maker, text } from './reading-make.sys.mjs'
import { enlargePictures } from './reading-pictures.sys.mjs'
import { Voice } from './reading-voice.sys.mjs'

const { prefs } = Services

/** Most articles are there sooner than this. Only the others show that they are being prepared. */
const PATIENCE = 300
/** The wheel changes the size of the letters when somebody holds Ctrl, as it does on every page. */
const BIGGER_BY_WHEEL = 3
const WHEEL_PAUSE = 150

/** The paragraph where somebody stopped in each article, for when they open it again before the browser closes. */
const places = new Map()

export class AboutReader {
  #actor
  #window
  #document
  #root
  #tools
  #look
  #voice
  #article
  /** The address of the page that the text comes from. */
  #address
  /** What changes in the strip. */
  #aloud
  #contents
  #left
  #ended = new AbortController()

  constructor(actor, promised, contentType = 'document', title = '') {
    this.#actor = actor
    this.#window = actor.contentWindow
    this.#document = this.#window.document
    this.#root = this.#document.documentElement
    this.#address = ReaderMode.getOriginalUrl(this.#window.location.href) || this.#window.location.href
    if (!/^(https?|file):\/\//.test(this.#address)) {
      this.#window.addEventListener('load', () => this.#window.location.replace('about:blank'), { once: true })
      return
    }

    this.#root.lang = language
    // Until the article has said its own name.
    this.#document.title = title || siteOf(this.#address)
    this.#tools = maker(this.#document)
    this.#look = new Look(this.#document)
    this.#buildStrip()
    this.#mark()
    prefs.addObserver('custom.', this)
    this.#listen()
    this.#load(promised, contentType, title)
  }

  /* ---- What Firefox asks for */

  /** Before a page turns into its text. */
  static articleOf = articleOf

  receiveMessage({ name }) {
    if (name === 'Reader:ZoomIn') this.#look?.changeSize(1)
    if (name === 'Reader:ZoomOut') this.#look?.changeSize(-1)
    if (name === 'Reader:ResetZoom') this.#look?.usualSize()
  }

  clearActor() {
    this.#actor = null
  }

  /* ---- What the window asks for, through PageChild */

  words() {
    return this.#voice?.words() ?? { parts: [] }
  }

  mark(said) {
    this.#voice?.mark(said ?? undefined)
    this.#aloud.ariaPressed = String(Boolean(said))
    this.#aloud.title = this.#aloud.ariaLabel = said ? text.silent : text.aloud
  }

  /* ---- The strip above the text. While somebody reads only its lower edge is left, which shows how far they are. */

  #buildStrip() {
    const { make, icon, button } = this.#tools
    const back = make('button', { type: 'button', className: 'back', title: text.wholeHint, on: { click: () => this.#leave() } }, icon('arrow-left'), make('span', {}, text.whole))
    const look = button('a-large-small', text.look, () => {}, { word: text.short.look })
    // Many people press everything twice. That would begin and end it in one go.
    this.#aloud = button('volume-2', text.aloud, ({ detail }) => detail < 2 && this.#tell(this.#voice?.isSpeaking ? 'end' : 'begin'), { word: text.short.aloud })
    this.#contents = button('list', text.contents, () => {}, { word: text.short.contents, hidden: true })
    const print = button('printer', text.print, () => this.#window.print(), { word: text.short.print })
    this.#left = make('span', { className: 'left' })
    this.#document.querySelector('.strip').append(
      make('div', { className: 'row' }, back, this.#left, make('div', { className: 'tools' }, this.#aloud, look, this.#contents, print)),
    )
    this.#opens(look, this.#look.card)
  }

  /** A button and the card that opens under it. The browser closes it again when somebody presses elsewhere. */
  #opens(button, card) {
    this.#document.body.append(card)
    button.popoverTargetElement = card
    button.ariaExpanded = 'false'
    // The second press of two would close it again at once.
    button.addEventListener('click', event => event.detail > 1 && event.preventDefault())
    card.addEventListener('toggle', ({ newState }) => (button.ariaExpanded = String(newState === 'open')))
  }

  #mark() {
    this.#root.toggleAttribute('easy', prefs.getBoolPref('custom.easy', false))
    this.#root.toggleAttribute('solid', !prefs.getBoolPref('custom.glass', true))
  }

  observe() {
    this.#mark()
  }

  #tell(what, more) {
    this.#actor?.sendAsyncMessage('Reading:Aloud', { what, ...more })
  }

  #leave() {
    this.#actor?.closeReaderMode()
  }

  /* ---- */

  #listen() {
    const { signal } = this.#ended
    const window = this.#window
    const document = this.#document
    let isDue = false
    const follow = () => {
      if (isDue) return
      isDue = true
      window.requestAnimationFrame(() => {
        isDue = false
        this.#follow()
      })
    }
    document.addEventListener('scroll', follow, { signal, passive: true })
    // In the history the place comes back with the window after a restart.
    document.addEventListener('scrollend', () => this.#article && window.history.replaceState(placeOn(document), ''), { signal })
    window.addEventListener('resize', follow, { signal })
    document.addEventListener('mousemove', ({ clientY }) => this.#root.toggleAttribute('pointed', clientY < 64), { signal })
    window.addEventListener('mouseout', ({ relatedTarget }) => relatedTarget || this.#root.removeAttribute('pointed'), { signal })
    document.addEventListener('keydown', event => this.#pressed(event), { signal })
    window.addEventListener('wheel', event => this.#wheeled(event), { signal, passive: false })
    window.addEventListener('pagehide', () => this.#end(), { signal })
  }

  #end() {
    if (this.#article) places.set(this.#window.location.href, placeOn(this.#document))
    this.#ended.abort()
    this.#look.end()
    prefs.removeObserver('custom.', this)
    this.#actor?.readerModeHidden()
    this.#actor = null
  }

  /** N begins and pauses the voice, and the arrows lead it from sentence to sentence. By their place on the keyboard,
   * because with Greek letters there is no N. */
  #pressed(event) {
    const { code, key, altKey, ctrlKey, metaKey, shiftKey, target } = event
    if (!event.isTrusted || altKey || ctrlKey || metaKey || shiftKey || target.closest?.('input, .card, .wide, pre')) return
    if (code === 'KeyN') this.#tell(this.#voice?.isSpeaking ? 'pause' : 'begin')
    else if (this.#voice?.isSpeaking && key === 'ArrowLeft') this.#tell('go', { by: -1 })
    else if (this.#voice?.isSpeaking && key === 'ArrowRight') this.#tell('go', { by: 1 })
  }

  #lastWheel = 0
  #wheeled(event) {
    const { ctrlKey, metaKey, deltaX, deltaY, timeStamp } = event
    const means = name => prefs.getIntPref(`mousewheel.with_${name}.action`) === BIGGER_BY_WHEEL
    if (!(ctrlKey && means('control')) && !(metaKey && means('meta'))) return
    event.preventDefault()
    const by = deltaY || deltaX
    if (!by || timeStamp - this.#lastWheel < WHEEL_PAUSE) return
    this.#lastWheel = timeStamp
    this.#look.changeSize(by < 0 ? 1 : -1)
  }

  #lastTop = 0
  #way = 0
  /** How far somebody is, and whether they need the strip: whoever turns back is looking for something. */
  #follow() {
    if (!this.#article) return
    const { scrollY: top, innerHeight } = this.#window
    const { container, minutes } = this.#article
    const longest = top + container.getBoundingClientRect().bottom - innerHeight
    // A text that can be seen whole needs no line.
    const share = longest > 0 ? Math.min(1, Math.max(0, top / longest)) : 0
    this.#root.style.setProperty('--share', share.toFixed(4))
    const rest = Math.ceil(minutes * (1 - share))
    this.#left.textContent = rest && top > 80 ? text.left(lengthOf(rest)) : ''
    this.#showWhere()

    const by = top - this.#lastTop
    this.#lastTop = top
    this.#way = Math.sign(by) === Math.sign(this.#way) ? this.#way + by : by
    if (top < 80 || share === 1 || this.#way < -30) this.#root.removeAttribute('reading')
    else if (this.#way > 12) this.#readOn()
  }

  /** The button that was pressed last would hold the strip in its place. */
  #readOn() {
    this.#root.setAttribute('reading', '')
    const { activeElement: used } = this.#document
    if (used?.closest('.strip') && used.ariaExpanded !== 'true') used.blur()
  }

  /* ---- From the page to its article */

  async #load(promised, contentType, title) {
    const waiting = this.#window.setTimeout(() => (this.#root.dataset.state = 'preparing'), PATIENCE)
    this.#document.querySelector('.waiting > p').textContent = text.preparing
    let article = await Promise.resolve(promised).catch(() => null)
    let isAway = false
    if (!article) {
      try {
        const { originAttributes } = this.#document.nodePrincipal
        article = await download(this.#address, { ...originAttributes }, contentType)
      } catch (error) {
        if (error?.newURL && this.#actor) {
          await this.#actor.sendQuery('RedirectTo', { newURL: error.newURL, article: error.article })
          this.#window.location.replace(`about:reader?url=${encodeURIComponent(error.newURL)}`)
          return
        }
        // When a page does not come, Firefox gives up with a sentence or with nothing at all.
        isAway = !error || typeof error === 'string'
        if (!isAway) console.error(error)
      }
    }
    // Somebody who did not want to wait is on another page by now.
    if (!this.#actor) return
    this.#window.clearTimeout(waiting)
    if (!article?.content) return this.#sayWhy(isAway)
    try {
      this.#show(article, title)
    } catch (error) {
      // Nobody should sit in front of an empty sheet because of one strange page.
      console.error(error)
      this.#sayWhy(false)
    }
  }

  #show(article, title) {
    const window = this.#window
    const document = this.#document
    this.#article = showArticle(document, article)
    this.#voice = new Voice(window, { ...this.#article, lang: article.lang || article.detectedLanguage }, (part, at) => this.#tell('from', { part, at }))
    document.title = title || this.#article.title
    const { content } = this.#article
    placePictures(content, enlargePictures(content, this.#tools))
    this.#buildContents()
    this.#buildEnd()
    this.#root.dataset.state = 'ready'
    this.#fetchIcon(article.url)
    this.#goToPlace(article)

    Services.obs.notifyObservers(window, 'AboutReader:Ready')
    document.dispatchEvent(new window.CustomEvent('AboutReaderContentReady', { bubbles: true }))
  }

  /** Where they are on the page that they come from, where they stopped in here, or the place that the address names.
   * This does not wait for the pictures: whoever reads already must not be carried away when the last one has come. */
  async #goToPlace({ url, place }) {
    const window = this.#window
    const document = this.#document
    const { ref } = Services.io.newURI(url)
    const reached = place ?? window.history.state ?? places.get(window.location.href)
    // Until the styles and the letters are there, everything still stands somewhere else.
    const styles = document.querySelector('link[rel="stylesheet"]')
    if (!styles.sheet) await new Promise(resolve => styles.addEventListener('load', resolve, { once: true }))
    await document.fonts.ready
    const paragraph = reached && findPlace(this.#article.content, reached)
    if (paragraph) {
      // As high as it stood before, so that the lines above it can still be read. Only the strip must not cover it.
      const height = Math.min(Math.max(reached.top, 80), window.innerHeight - 80)
      window.scrollBy({ top: paragraph.getBoundingClientRect().top - height, behavior: 'instant' })
    } else if (ref) document.getElementById(ref)?.scrollIntoView({ behavior: 'instant' })
    // Nobody has read on yet, so the strip with the way back stays.
    this.#lastTop = window.scrollY
    this.#follow()
  }

  async #fetchIcon(url) {
    const found = await this.#actor.sendQuery('Reader:FaviconRequest', { url, preferredWidth: 20 * this.#window.devicePixelRatio })
    if (!found || !this.#actor) return
    this.#document.head.append(this.#tools.make('link', { rel: 'icon', href: found.faviconUrl }))
    const image = this.#document.querySelector('.site > img')
    image.addEventListener('load', () => (image.hidden = false), { once: true })
    image.src = found.faviconUrl
  }

  /* ---- The headings of a long article */

  #headings = []
  #buildContents() {
    const { make } = this.#tools
    const found = headingsOf(this.#article.content)
    if (!found.length) return
    const card = make('nav', { className: 'card contents-card', popover: 'auto', 'aria-label': text.contents })
    this.#headings = found.map(({ heading, depth }) => {
      const go = () => {
        card.hidePopover()
        heading.scrollIntoView()
        // The keyboard goes on from there.
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
      return { heading, line: make('button', { type: 'button', className: 'line', 'data-depth': depth, on: { click: go } }, heading.textContent.trim()) }
    })
    card.append(...this.#headings.map(({ line }) => line))
    card.addEventListener('toggle', ({ newState }) => newState === 'open' && card.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }))
    this.#opens(this.#contents, card)
    this.#contents.hidden = false
  }

  /** Which part of the article one is in. */
  #showWhere() {
    const now = this.#headings.findLast(({ heading }) => heading.getBoundingClientRect().top < 140)
    for (const one of this.#headings) {
      if (one === now) one.line.setAttribute('aria-current', 'true')
      else one.line.removeAttribute('aria-current')
    }
  }

  #buildEnd() {
    const { make, icon } = this.#tools
    const word = (picture, label, click) => make('button', { type: 'button', className: 'back', on: { click } }, icon(picture), make('span', {}, label))
    this.#document.querySelector('.end').replaceChildren(
      word('arrow-left', text.whole, () => this.#leave()),
      word('arrow-up', text.toTop, () => this.#window.scrollTo({ top: 0 })),
    )
  }

  /* ---- When there is nothing to show */

  #sayWhy(isAway) {
    const { make, icon } = this.#tools
    const again = make('button', { type: 'button', className: 'back', on: { click: () => this.#window.location.reload() } }, icon('rotate-cw'), make('span', {}, text.again))
    const whole = make('button', { type: 'button', className: 'back', on: { click: () => this.#leave() } }, icon('arrow-left'), make('span', {}, text.whole))
    const [first, second] = isAway ? [again, whole] : [whole, null]
    first.classList.add('primary')
    this.#document.querySelector('main').prepend(
      make(
        'section',
        { className: 'failed' },
        make('span', { className: 'tile' }, icon(isAway ? 'wifi-off' : 'book-open')),
        make('h1', {}, isAway ? text.away : text.noText),
        make('p', {}, isAway ? text.awayHint : text.noTextHint),
        make('div', {}, first, second),
      ),
    )
    this.#root.dataset.state = 'failed'
    // AboutReaderChild asks for this when somebody goes back.
    this.#root.dataset.isError = 'true'
    this.#document.dispatchEvent(new this.#window.CustomEvent('AboutReaderContentError', { bubbles: true }))
  }
}
