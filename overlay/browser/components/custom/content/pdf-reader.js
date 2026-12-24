'use strict'

/* What the window asks of the reader for PDF files (actors/PageChild.sys.mjs): every place of a word, for the card that
 * finds words, and what is written in the file, for the voice that reads aloud. Only the pages in sight are really there,
 * so nobody else can answer.
 *
 * It leans on the inside of PDF.js, on the fields of its PDFFindController that begin with a line. Look here first when
 * the places are missing after a new version. */

{
  /** So much is shown of what stands before and after a word. */
  const AROUND = 70
  /** So many pages are read aloud in one go. That is more than an hour. */
  const FAR = 50

  const reader = () => window.PDFViewerApplication
  const lit = () => document.querySelector('.textLayer .highlight.selected')

  window.pdfReader = {
    /** Every place of the word that was searched: [before, the word, after, its page]. */
    list(most) {
      const { findController: search, pdfViewer } = reader()
      const found = []
      for (let page = 0; page < pdfViewer.pagesCount && found.length < most; page++) {
        if (!search.pageMatches?.[page]?.length) continue
        const text = search._pageContents[page]
        for (const { index, length } of search.match(search._normalizedQuery, text, page)) {
          const before = text.slice(Math.max(0, index - AROUND), index).replace(index > AROUND ? /^\S*\s+/ : '', '')
          const after = text.slice(index + length, index + length + AROUND).replace(text.length > index + length + AROUND ? /\s\S*$/ : '', '')
          // PDF.js takes the accents off the letters to compare them.
          found.push([...[before, text.slice(index, index + length), after].map(piece => piece.normalize('NFC').replace(/\s+/g, ' ')), `${PDF_WORDS.own.page} ${page + 1}`])
        }
      }
      return JSON.stringify(found.slice(0, most))
    },

    /** Puts the start of the next search right before this place. */
    goTo(index) {
      const { findController: search, pdfViewer, page: seen, eventBus } = reader()
      const matchesOn = page => search.pageMatches[page]?.length ?? 0
      let page = 0
      while (page < pdfViewer.pagesCount && index >= matchesOn(page)) index -= matchesOn(page++)
      Object.assign(search._offset, { pageIdx: page, matchIdx: index - 1, wrapped: false })
      // Otherwise it would begin again at the page that is in sight.
      Object.assign(search._selected, { pageIdx: seen - 1, matchIdx: -1 })
      eventBus.dispatch('updatetextlayermatches', { source: search, pageIndex: -1 })
    },

    /** Where the place that is lit now lies on this page. It is lit only once its page is drawn. */
    async chosen() {
      for (let tries = 0; !lit() && tries < 20; tries++) await new Promise(resolve => setTimeout(resolve, 100))
      return JSON.stringify(lit()?.getBoundingClientRect() ?? null)
    },

    /** What is written from the page in sight on, in pieces that belong together. */
    async words() {
      const { page, pdfViewer, pdfDocument, documentInfo } = reader()
      const parts = []
      for (let number = page; number <= Math.min(pdfViewer.pagesCount, page + FAR); number++) {
        const { items } = await (await pdfDocument.getPage(number)).getTextContent()
        let part = ''
        let last
        for (const { str, hasEOL, height, transform } of items) {
          // Something new begins where the step is larger than from one line to the next, unless a sentence goes on there.
          const step = height && last ? Math.abs(last.bottom - transform[5]) / Math.min(height, last.height) : 0
          if (step > 1.8 && (step > 3 || /[.:;!?]\s*$/.test(part) || !/^\p{Ll}/u.test(str))) {
            parts.push(part)
            part = ''
          }
          if (height) last = { bottom: transform[5], height }
          // A word that was cut at the end of a line is one word again.
          part += hasEOL ? str.replace(/([-‐])?$/, (_, hyphen) => (hyphen ? '' : ' ')) : str
        }
        parts.push(part)
      }
      return JSON.stringify({ parts: parts.map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean), lang: documentInfo?.Language ?? '' })
    },
  }
}
