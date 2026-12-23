/* What the voice needs from the article: its words, where one is right now, and a gentle mark on what is being said.
 * The voice itself and its buttons belong to the window (player.mjs). */

const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, figcaption, dt, dd, div, section, td'
/** Code, tables with numbers and the small [1] of a note only disturb whoever listens. */
const SILENT = 'pre, table:has(th), sup:has(> a[href*="#"]), annotation, .video, .icon'

/** So much of the page is hidden behind the strip above and the player below. */
const ABOVE = 72
const BELOW = 128

/** One paragraph, with the pieces of text in it. Spaces and new lines of the source count as one space, as on the page. */
class Passage {
  nodes = []
  #places

  constructor(block) {
    this.block = block
  }

  get words() {
    return this.nodes
      .map(({ data }) => data)
      .join('')
      .replace(/\s+/g, ' ')
      .trimStart()
  }

  /** Where its last words stand on the screen. The block around them may hold the whole article. */
  get bottom() {
    const range = this.block.ownerDocument.createRange()
    range.selectNodeContents(this.nodes.findLast(({ data }) => data.trim()))
    return range.getBoundingClientRect().bottom
  }

  /** For each letter of the words the piece of text and the place in it. Only for paragraphs that are being read. */
  get places() {
    if (this.#places) return this.#places
    this.#places = []
    let isAfterGap = true
    for (const node of this.nodes) {
      for (let at = 0, { data } = node; at < data.length; at++) {
        const isGap = /\s/.test(data[at])
        if (!isGap || !isAfterGap) this.#places.push([node, at])
        isAfterGap = isGap
      }
    }
    return this.#places
  }

  range(from, to) {
    const { block, places } = this
    const range = block.ownerDocument.createRange()
    const [first, at] = places[Math.min(from, places.length - 1)]
    const [last, end] = places[Math.min(to, places.length) - 1]
    range.setStart(first, at)
    range.setEnd(last, end + 1)
    return range
  }
}

function passagesOf(container) {
  const { NodeFilter } = container.documentGlobal
  const { FILTER_ACCEPT, FILTER_REJECT, FILTER_SKIP, SHOW_ELEMENT, SHOW_TEXT } = NodeFilter
  const walker = container.ownerDocument.createTreeWalker(container, SHOW_ELEMENT | SHOW_TEXT, node =>
    node.nodeType === node.TEXT_NODE ? FILTER_ACCEPT : node.matches(SILENT) ? FILTER_REJECT : FILTER_SKIP,
  )
  const passages = []
  while (walker.nextNode()) {
    const { currentNode: node } = walker
    const block = node.parentElement.closest(BLOCKS) ?? container
    if (passages.at(-1)?.block !== block) passages.push(new Passage(block))
    passages.at(-1).nodes.push(node)
  }
  // What cannot be seen is not read, or the page would jump about looking for it.
  return passages.filter(({ words, block }) => words.trim() && block.checkVisibility())
}

export class Voice {
  #window
  /** What is read, one part after the other, and its language. */
  #parts
  #lang
  #passages = []
  #said = null
  /** Whoever scrolls away looks at something else, and is left alone until they come back. */
  #isFollowed = true
  #isMoving = false

  /** `from(part, at)` is called when somebody presses a word while the voice speaks. */
  constructor(window, { container, content, lang }, from) {
    this.#window = window
    this.#parts = [...container.querySelectorAll('.reader-title, .summary'), content]
    this.#lang = lang
    content.addEventListener('click', event => this.#pressed(event, from))
    window.document.addEventListener('scrollend', () => {
      if (!this.#isMoving) this.#isFollowed = this.#isSeen()
      this.#isMoving = false
    })
  }

  get isSpeaking() {
    return Boolean(this.#said)
  }

  /** The words of the article, and the paragraph that stands at the top of the page now. */
  words() {
    this.#passages = this.#parts.flatMap(passagesOf)
    const isAtTop = this.#window.scrollY < 80
    const first = isAtTop ? 0 : this.#passages.findIndex(({ bottom }) => bottom > ABOVE + 20)
    this.#isFollowed = true
    return { parts: this.#passages.map(({ words }) => words), lang: this.#lang, first: Math.max(0, first) }
  }

  /** Marks what is being said: a sentence, and the word in it. Nothing takes the mark away. */
  mark({ part, from, to, word, isPressed } = {}) {
    const { CSS, Highlight } = this.#window
    const passage = this.#passages[part]
    CSS.highlights.delete('word')
    if (!passage) {
      CSS.highlights.delete('sentence')
      this.#said = null
      return
    }
    if (isPressed) this.#isFollowed = true
    const isNew = this.#said?.part !== part || this.#said.from !== from
    if (isNew) {
      const range = passage.range(from, to)
      this.#said = { part, from, range }
      CSS.highlights.set('sentence', new Highlight(range))
    }
    if ((isNew || isPressed) && this.#isFollowed) this.#bringBack()
    if (word) CSS.highlights.set('word', new Highlight(passage.range(from + word.at, from + word.at + word.length)))
  }

  #isSeen() {
    if (!this.#said) return true
    const { top, bottom } = this.#said.range.getBoundingClientRect()
    return bottom > ABOVE && top < this.#window.innerHeight - BELOW
  }

  /** Moves the page when the sentence does not stand in its quiet middle any more. */
  #bringBack() {
    const { innerHeight, scrollY } = this.#window
    const { top, bottom } = this.#said.range.getBoundingClientRect()
    if (top >= ABOVE && bottom <= innerHeight - BELOW) return
    this.#isMoving = true
    this.#window.scrollTo({ top: scrollY + top - Math.max(ABOVE + 24, innerHeight * 0.24) })
  }

  #pressed({ target, clientX, clientY, button }, from) {
    if (!this.#said || button || target.closest('a, summary, img, video, audio')) return
    if (!this.#window.getSelection().isCollapsed) return
    const found = this.#window.document.caretPositionFromPoint(clientX, clientY)
    const part = this.#passages.findIndex(({ nodes }) => nodes.includes(found?.offsetNode))
    if (part < 0) return
    const at = this.#passages[part].places.findLastIndex(([node, offset]) => node === found.offsetNode && offset <= found.offset)
    this.#isFollowed = true
    from(part, Math.max(0, at))
  }
}
