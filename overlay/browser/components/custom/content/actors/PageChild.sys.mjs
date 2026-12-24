/* The part of ours that stands next to a web page and can read it. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ContentDOMReference: 'resource://gre/modules/ContentDOMReference.sys.mjs',
  ReaderMode: 'moz-src:///toolkit/components/reader/ReaderMode.sys.mjs',
})

const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, figcaption, dt, dd'

/** So much of what is written before and after a word is shown with it. */
const AROUND = 70
const tidy = words => String(words).replace(/\s+/g, ' ')

const wordsOf = root =>
  [...root.querySelectorAll(BLOCKS)]
    // A paragraph inside a list item would be read twice.
    .filter(block => !block.querySelector(BLOCKS))
    .map(block => block.textContent.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

/** Firefox's reading view knows which part is the article. For some pages it answers nothing at all. */
const articleOf = async document => lazy.ReaderMode.parseDocument(document)

/** A piece of a page with what stands around it: [before, the piece, after]. */
function around(range) {
  const { startContainer: first, startOffset, endContainer: last, endOffset } = range
  const element = range.commonAncestorContainer.parentElement ?? range.commonAncestorContainer
  const block = element.closest?.(BLOCKS)
  // Outside of a paragraph the next words can be anything, so only the same piece of text counts.
  const before = range.cloneRange()
  before.setStart(block ?? first, 0)
  before.setEnd(first, startOffset)
  const after = range.cloneRange()
  after.setEnd(block ?? last, (block ?? last).childNodes.length || last.length || 0)
  after.setStart(last, endOffset)
  return [tidy(before).slice(-AROUND), tidy(range), tidy(after).slice(0, AROUND)]
}

export class CustomPageChild extends JSWindowActorChild {
  /** Where the word stands that somebody is looking for. */
  #found = []

  async receiveMessage({ name, data }) {
    if (name === 'read') return this.#read()
    if (name === 'mark') return this.#reading?.mark(data)
    if (name === 'where') return this.#where(data)
    if (name === 'places') return this.#places(data)
    if (name === 'goTo') return this.#goTo(data)
    return name === 'chosen' ? this.#chosen() : undefined
  }

  /** The reader for PDF files answers for itself, because only the pages in sight are really there (pdf-reader.js). */
  get #reader() {
    return this.document.nodePrincipal.originNoSuffix === 'resource://pdf.js' ? this.contentWindow.wrappedJSObject.pdfReader : null
  }

  /** Every place where Firefox just found the word, with what is written around it. */
  async #places(limit) {
    if (this.#reader) return JSON.parse(this.#reader.list(limit))
    const { finder } = this.manager.getActor('Finder')
    const { iterator } = finder
    if (!iterator.params) return []
    // Whoever types fast starts the next search before this one is over. Each keeps its own places.
    const found = (this.#found = [])
    const nothing = () => {}
    await iterator.start({
      ...iterator.params,
      finder,
      limit,
      useCache: true,
      listener: { onIteratorRangeFound: range => found.push(range), onIteratorStart: nothing, onIteratorRestart: nothing, onIteratorReset: nothing },
    })
    return found.map(around)
  }

  /** Puts the start of the next search right before this place. */
  #goTo(index) {
    if (this.#reader) return this.#reader.goTo(index)
    const { startContainer, startOffset } = this.#found[index]
    this.contentWindow.getSelection().collapse(startContainer, startOffset)
  }

  /** Where on the screen the words lie that are selected now. */
  async #chosen() {
    const { contentWindow } = this
    const selection = contentWindow.getSelection()
    const place = this.#reader ? JSON.parse(await this.#reader.chosen()) : selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null
    return place && contentWindow.windowUtils.toScreenRect(place.left, place.top, place.width, place.height)
  }

  /** Where the part that can be seen of a picture or a video lies on the page, and how large it really is. */
  #where(identifier) {
    const element = lazy.ContentDOMReference.resolve(identifier)
    if (!element) return null
    const { innerWidth, innerHeight, scrollX, scrollY } = this.contentWindow
    const { left, top, right, bottom } = element.getBoundingClientRect()
    const from = { left: Math.max(0, left), top: Math.max(0, top) }
    const size = element.naturalWidth ? [element.naturalWidth, element.naturalHeight] : null
    return { left: from.left + scrollX, top: from.top + scrollY, width: Math.min(innerWidth, right) - from.left, height: Math.min(innerHeight, bottom) - from.top, size }
  }

  /** Our reading view, when the page is one. It can mark the words that are being read (reading.sys.mjs). */
  get #reading() {
    return this.document.documentURI.startsWith('about:reader') ? this.manager.getActor('AboutReader')._reader : null
  }

  /** The words of the page as a person reads them: what is selected, or its article, or all of it. */
  async #read() {
    const { document, contentWindow } = this
    const { lang } = document.documentElement
    const selected = contentWindow.getSelection().toString().trim()
    if (selected) return { parts: selected.split(/\n+/), lang }
    if (this.#reading) return { ...this.#reading.words(), marks: true }
    if (this.#reader) return JSON.parse(await this.#reader.words())

    const article = await articleOf(document).catch(() => null)
    if (article?.content) {
      const parts = wordsOf(new contentWindow.DOMParser().parseFromString(article.content, 'text/html'))
      if (parts.length) return { parts: [article.title, ...parts], lang: article.lang || article.language || lang }
    }
    return { parts: wordsOf(document), lang }
  }
}
