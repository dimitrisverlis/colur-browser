/* A page as a PDF, for the extension that uses it (Page.printToPDF). The engine prints it into the memory, so it needs no printer and no file,
 * and nobody sees anything. Frames of other extensions are not on it. Both sides reckon in inches. Whoever does not want the whole PDF in one
 * answer gets it in pieces (IO.read). */

import { INVALID, check, refuse } from './errors.sys.mjs'

const { nsIPrintSettings: print } = Ci
const FAILED = 'Printing failed'

/** About a centimetre is left free around the page, as in Chrome. The words at the edges of the paper stand this far inside. */
const MARGIN = 1 / 2.54
const EDGES = { Left: 0.33, Right: 0.33, Top: 0.2, Bottom: 0.2 }
/** Behind every last page. */
const ALL = 0x7fffffff

/** What Chrome puts into elements with these classes, and the signs for which the engine writes the same (nsPageFrame.cpp). */
const WORDS = { date: '&D', pageNumber: '&P', title: '&T', totalPages: '&L', url: '&U' }
/** What Chrome writes there when nobody says anything else. */
const HEADER = { Left: '&D', Center: '&T' }
const FOOTER = { Left: '&U', Right: '&P/&L' }

/** A template is HTML, and the engine can only write its words. */
function wordsOf(template) {
  const { body } = new DOMParser().parseFromString(template, 'text/html')
  for (const one of body.querySelectorAll('script, style')) one.remove()
  // Otherwise "AT&T" would become "AT" and the title of the page. Nobody sees the sign between them.
  const walk = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) walk.currentNode.data = walk.currentNode.data.replaceAll('&', '&\u2060')
  for (const [name, sign] of Object.entries(WORDS)) {
    for (const one of body.getElementsByClassName(name)) one.textContent = sign
  }
  const side = /text-align:\s*(center|right)/.exec(template)?.[1] ?? 'left'
  return { [side[0].toUpperCase() + side.slice(1)]: body.textContent.replace(/\s+/g, ' ').trim() }
}

/** '1-3, 5, 8-' as [1, 3, 5, 5, 8, …]. */
function rangesOf(words) {
  const ranges = words.split(',').map(one => one.trim())
  return ranges.filter(Boolean).flatMap(range => {
    const [, single, first, last] = /^(?:(\d+)|(\d*)\s*-\s*(\d*))$/.exec(range) ?? refuse('Page range syntax error')
    const [from, to] = single ? [Number(single), Number(single)] : [Number(first || 1), Number(last || ALL)]
    if (from < 1 || from > to) refuse('Page range is invalid (start > end)')
    return [from, Math.min(to, ALL)]
  })
}

const WANTED = {
  boolean: ['displayHeaderFooter', 'generateDocumentOutline', 'generateTaggedPDF', 'landscape', 'preferCSSPageSize', 'printBackground'],
  number: ['marginBottom', 'marginLeft', 'marginRight', 'marginTop', 'paperHeight', 'paperWidth', 'scale'],
  string: ['footerTemplate', 'headerTemplate', 'pageRanges', 'transferMode'],
}

function sizesOf(params) {
  const { landscape = false, paperHeight = 11, paperWidth = 8.5, scale = 1 } = params
  if (!(scale >= 0.1 && scale <= 2)) refuse('scale is outside of [0.1 - 2] range', INVALID)
  const margins = Object.fromEntries(Object.keys(EDGES).map(side => [side, params[`margin${side}`] ?? MARGIN]))
  for (const [side, margin] of Object.entries(margins)) if (margin < 0) refuse(`${side.toLowerCase()} margin is negative`, INVALID)
  if (paperWidth <= 0) refuse('paper width is zero or negative', INVALID)
  if (paperHeight <= 0) refuse('paper height is zero or negative', INVALID)
  const [wide, tall] = landscape ? [paperHeight, paperWidth] : [paperWidth, paperHeight]
  const isEmpty = margins.Left + margins.Right >= wide || margins.Top + margins.Bottom >= tall
  if (isEmpty) refuse('invalid print parameters: content area is empty', INVALID)
  return { landscape, margins, paperHeight, paperWidth, scale }
}

/** A page that names a size of its own for paper gets it whether `preferCSSPageSize` is there or not: that is one switch for the whole engine
 * (print.save_as_pdf.use_page_rule_size_as_paper_size.enabled). */
function settingsOf(params) {
  check(params, Object.fromEntries(Object.entries(WANTED).flatMap(([type, names]) => names.map(name => [name, `${type}?`]))))
  const { landscape, margins, paperHeight, paperWidth, scale } = sizesOf(params)
  const { displayHeaderFooter, footerTemplate, headerTemplate, pageRanges = '', printBackground = false } = params
  const settings = Cc['@mozilla.org/gfx/printsettings-service;1'].getService(Ci.nsIPrintSettingsService).createNewPrintSettings()
  Object.assign(settings, {
    isInitializedFromPrinter: true,
    isInitializedFromPrefs: true,
    printSilent: true,
    outputFormat: print.kOutputFormatPDF,
    outputDestination: print.kOutputDestinationStream,
    // The engine waits so long after every page. It is meant for printers.
    printPageDelay: 0,
    paperSizeUnit: print.kPaperSizeInches,
    paperWidth,
    paperHeight,
    orientation: landscape ? print.kLandscapeOrientation : print.kPortraitOrientation,
    printBGColors: printBackground,
    printBGImages: printBackground,
    scaling: scale,
    // Otherwise the engine makes everything smaller until the widest thing fits. Chrome does not.
    shrinkToFit: false,
    pageRanges: rangesOf(pageRanges),
  })
  for (const [side, edge] of Object.entries(EDGES)) {
    settings[`edge${side}`] = edge
    settings[`margin${side}`] = margins[side]
    // Every printer has an edge that it cannot reach. This is none.
    settings[`unwriteableMargin${side}`] = 0
  }
  const header = headerTemplate ? wordsOf(headerTemplate) : HEADER
  const footer = footerTemplate ? wordsOf(footerTemplate) : FOOTER
  for (const part of ['Left', 'Center', 'Right']) {
    settings[`headerStr${part}`] = (displayHeaderFooter && header[part]) || ''
    settings[`footerStr${part}`] = (displayHeaderFooter && footer[part]) || ''
  }
  return settings
}

/** The bytes as a text, each of them as one sign. */
async function bytesOf(context, settings) {
  const store = Cc['@mozilla.org/storagestream;1'].createInstance(Ci.nsIStorageStream)
  store.init(4096, 0xffffffff)
  settings.outputStream = store.getOutputStream(0)
  await context.print(settings)
  const reader = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream)
  reader.setInputStream(store.newInputStream(0))
  return reader.readBytes(reader.available())
}

export default class Paper {
  /** Only one PDF is made at a time. */
  #before = Promise.resolve()
  /** What has not been read to its end yet: handle → { bytes, at }. */
  #streams = new Map()
  #last = 0

  constructor(session) {
    this.session = session
  }

  end() {
    this.#streams.clear()
  }

  async 'Page.printToPDF'(params) {
    const settings = settingsOf(params)
    const { promise: done, resolve } = Promise.withResolvers()
    const before = this.#before
    this.#before = done
    let bytes
    try {
      await before
      const { isOver, top } = this.session
      if (isOver || !top?.currentWindowGlobal) refuse('Not attached to an active page')
      bytes = await this.#withoutForeign(() => bytesOf(top, settings)).catch(() => refuse(FAILED))
    } finally {
      resolve()
    }
    return params.transferMode === 'ReturnAsStream' ? { data: '', stream: this.keep(bytes) } : { data: btoa(bytes) }
  }

  /** Does it while the documents around frames of other extensions keep these from the paper (in-page/page.sys.mjs). */
  async #withoutForeign(work) {
    const { session } = this
    const frames = session.part('frames')
    const { foreign } = frames
    if (!foreign.length) return work()
    if (foreign.includes(session.top)) refuse(FAILED)
    const around = Map.groupBy(foreign, ({ parent }) => parent)
    let answers = []
    let bytes
    try {
      await Promise.all([...around].map(([context, inside]) => session.ask(context, 'page.hideOnPaper', inside.map(({ id }) => id))))
      bytes = await work()
    } finally {
      answers = await Promise.all([...around.keys()].map(context => session.ask(context, 'page.shownOnPaper').catch(() => false)))
    }
    // Another one can have come meanwhile.
    return answers.every(Boolean) && frames.foreign.every(one => foreign.includes(one)) ? bytes : refuse(FAILED)
  }

  /* ---- In pieces */

  /** For everything that is too long for one answer. Gives back the name under which it can be read. */
  keep(bytes) {
    const handle = String(++this.#last)
    this.#streams.set(handle, { at: 0, bytes })
    return handle
  }

  'IO.read'(params) {
    check(params, { handle: 'string', offset: 'number?', size: 'number?' })
    const stream = this.#streams.get(params.handle) ?? refuse('Invalid stream handle', INVALID)
    const { offset = stream.at, size = 10 * 1024 * 1024 } = params
    if (offset < 0 || size < 0) refuse('Invalid parameters', INVALID)
    const part = stream.bytes.slice(offset, offset + size)
    stream.at = offset + part.length
    return { base64Encoded: true, data: btoa(part), eof: stream.at >= stream.bytes.length }
  }

  'IO.close'(params) {
    check(params, { handle: 'string' })
    if (!this.#streams.delete(params.handle)) refuse('Invalid stream handle', INVALID)
  }
}
