/* Finds the article of a page. That is Firefox's work (ReaderMode, Readability), and it is good at it. This helps a
 * little before and after: it takes away what is no text, and brings back what gets lost.
 *
 * Firefox weighs all parts of a page against each other. Without some of them it may choose half an article. So what is no
 * text only gets a mark beforehand, and is taken out of what Firefox has chosen. */

import { ReaderMode } from 'moz-src:///toolkit/components/reader/ReaderMode.sys.mjs'
import { plain, tidy } from './reading-make.sys.mjs'

/* ---- Before: what stands on a page and is not its text */

const MARK = 'data-no-text'

/** The way through the site, and in an encyclopedia «not to be confused with» and the place on the map. */
const NOT_TEXT = 'nav, .breadcrumb, .noprint, .hatnote, #coordinates'

/** Newspapers ask to be preferred by Google, often as the very first line, and to send something by email. */
const WISH = 'a[href*="google.com/preferences/source"], a[href*="news.google.com/publications"], input[type="email"]'

/** Something with the few words around it. */
function withItsWords(part) {
  while (part.parentElement && tidy(part.parentElement.textContent).length < 200) part = part.parentElement
  return part
}

/** Two things have to go before Firefox looks. With its links for changing each chapter, an encyclopedia loses all its
 * headings, because they look like a menu. And what asks for permission to follow people is often longer than the article
 * under it, and was taken for it. */
const EDIT = '.mw-editsection'
const QUESTION = 'dialog, [role="dialog"], [role="alertdialog"]'
const isAboutCookies = ({ textContent }) => /cookie|consent|συγκατάθεσ|συναίνεσ/i.test(textContent)

/** How much is said in a part of a page outside of its links. */
function besidesLinks(part) {
  const links = part.localName === 'a' ? [part] : [...part.querySelectorAll('a')]
  return links.reduce((rest, link) => rest - tidy(link.textContent).length, tidy(part.textContent).length)
}

/** A date and a number for each picture are no text. */
const isOnlyLinks = part =>
  besidesLinks(part) < 60 * part.querySelectorAll('img').length && !part.querySelector('h1') && ![...part.querySelectorAll('p')].some(line => besidesLinks(line) > 140)

/** Invitations to other pages: a picture and a headline that lead to the same place of the site, with hardly a word
 * besides, and the whole list that they stand in. Many an article has twenty of them under it, and Firefox takes
 * their pictures for those of the article. */
function invitations(page) {
  const addressOf = link => URL.parse(link.getAttribute('href'), page.baseURI)?.href.split('#')[0]
  const here = URL.parse(page.documentURI)
  const isElsewhere = address => address && address !== here?.href.split('#')[0] && URL.parse(address).host === here?.host
  // Many cards stand in the same large parts of the page, and weighing those takes time.
  const weighed = new Map()
  const isList = part => {
    if (!weighed.has(part)) weighed.set(part, isOnlyLinks(part))
    return weighed.get(part)
  }
  const found = new Set()
  for (const [address, links] of Map.groupBy(page.querySelectorAll('a[href]'), addressOf)) {
    const headlines = links.filter(link => tidy(link.textContent).length > 20)
    if (!headlines.length || !isElsewhere(address)) continue
    for (const picture of links.filter(link => link.querySelector('img'))) {
      let card = picture
      while (!headlines.some(headline => card.contains(headline))) card = card.parentElement
      if (!isList(card)) continue
      while (card.parentElement && isList(card.parentElement)) card = card.parentElement
      found.add(card)
    }
  }
  return found
}

/** Some pages put buttons of their own around a video, and «Speed 0.5 0.75 1» would stand in the text. */
function bareVideos(page) {
  for (const video of page.querySelectorAll('video')) {
    const player = withItsWords(video)
    if (player.querySelector('button, [role="button"], [role="slider"]')) player.replaceWith(video)
  }
}

/** Formulas often stand on a page twice: drawn by a script, some only once somebody has scrolled there, and hidden beside
 * the drawing as what they are. The hidden one is better in here: it grows with the letters and has their colour. */
function realFormulas(page) {
  for (const math of page.querySelectorAll('mjx-container math, :is([style*="display: none"], [style*="display:none"]) > math')) {
    const { parentElement: around } = math
    const drawing = math.closest('mjx-container') ?? around.nextElementSibling
    around.replaceWith(math)
    if (drawing?.contains(math)) drawing.replaceWith(math)
    else if (drawing?.matches('mjx-container, img')) drawing.remove()
  }
}

/** Some pages keep their examples of code in parts of their own (shadow roots), where Firefox does not look. */
const codeIn = element =>
  (element.localName.includes('-') && element.openOrClosedShadowRoot?.querySelector('pre')) ||
  (element.matches('template[shadowrootmode]') && element.content.querySelector('pre'))

/* A recipe has «2 κ.σ.» and «ελαιόλαδο» in parts of their own, which the styles of the page put side by side. They belong
 * on one line in here too. */

const PARTS = 'p, div, h2, h3, h4, h5, h6'
const isShort = element => {
  const { children, textContent } = element
  return children.length > 1 && children.length < 9 && textContent.length < 400 && textContent.trim() && tidy(textContent).length < 90 && Boolean(element.querySelector(`:scope > :is(${PARTS})`))
}

function isRow({ children }) {
  const boxes = [...children].map(child => child.getBoundingClientRect()).filter(({ width, height }) => width && height)
  return boxes.length > 1 && boxes.every(({ top, left }, at) => !at || (Math.abs(top - boxes[0].top) < 16 && left > boxes[at - 1].right - 2))
}

/** Some pages have the same list once more for small screens. It cannot be seen now, but its parts have the same names. */
function rowsAmong(elements) {
  const nameOf = element => element.getAttribute('class') || element
  const short = elements.filter(isShort)
  const names = new Set(short.filter(isRow).map(nameOf))
  return short.filter(element => names.has(nameOf(element)))
}

function joinRow(row) {
  for (const part of row.querySelectorAll(`:scope > :is(${PARTS})`)) {
    const words = row.ownerDocument.createElement('span')
    words.append(' ', ...part.childNodes, ' ')
    part.replaceWith(words)
  }
}

/** The page as Firefox should see it. One that is open stays as it is; one that was only fetched belongs to nobody. */
function prepared(page) {
  const copy = page.defaultView ? page.cloneNode(true) : page
  const all = [...page.querySelectorAll('*')]
  const same = [...copy.querySelectorAll('*')]
  const copyOf = new Map(all.map((element, at) => [element, same[at]]))
  for (const row of rowsAmong(all)) joinRow(copyOf.get(row))
  for (const element of all) {
    const code = codeIn(element)
    if (code) copyOf.get(element).replaceWith(code.cloneNode(true))
  }
  for (const part of [...copy.querySelectorAll(EDIT), ...[...copy.querySelectorAll(QUESTION)].filter(isAboutCookies)]) part.remove()
  bareVideos(copy)
  realFormulas(copy)
  // Firefox takes some parts apart, so everything in them has the mark too.
  const mark = (parts, kind) => {
    for (const part of parts) for (const one of [part, ...part.querySelectorAll('*')]) one.setAttribute(MARK, kind)
  }
  mark(invitations(copy), 'invites')
  mark([...copy.querySelectorAll(NOT_TEXT), ...[...copy.querySelectorAll(WISH)].map(withItsWords)], 'never')
  return copy
}

/** So many letters make an article. With fewer of them beside the pictures and headlines, those are what the page is
 * about, as in a collection of recipes, and stay. */
const SHORTEST = 500

/** Takes the marked parts out of what Firefox has chosen. */
function dropMarked(article) {
  const { body } = new DOMParser().parseFromString(article.content, 'text/html')
  for (const part of body.querySelectorAll(`[${MARK}="never"]`)) part.remove()
  const invites = [...body.querySelectorAll(`[${MARK}]`)].filter(({ parentElement }) => !parentElement.closest(`[${MARK}]`))
  const inThem = invites.reduce((sum, { textContent }) => sum + tidy(textContent).length, 0)
  const rest = tidy(body.textContent).length - inThem
  if (rest >= SHORTEST || rest > inThem) for (const part of invites) part.remove()
  article.content = body.innerHTML
  article.textContent = body.textContent
}

/* ---- After: names, and what stands around the text and belongs to it */

const BETWEEN = '[-|–—·•:»«]'

/** The headline that people see. The title of a page may be longer, «Closures - JavaScript | MDN», or cut off where
 * search machines have no more room, «Τρακτέρ στο κέντρο της πόλης μετά τις…». */
function headlineOn(page, title) {
  const start = title.replace(/\s*(?:…|\.{3})$/, '')
  const isCut = start !== title
  const ends = new RegExp(`^\\s*${BETWEEN}`)
  const fits = words => words && (isCut ? words.startsWith(start) : title.startsWith(words) && ends.test(title.slice(words.length)))
  return [...page.querySelectorAll('h1')].map(({ textContent }) => tidy(textContent)).find(fits) ?? title
}

/** «Ακρόπολη Αθηνών - Βικιπαίδεια»: what is left of the title of a page is how the site calls itself. */
function nameIn(title, headline) {
  const at = title.indexOf(headline)
  if (at < 0) return null
  const parts = words => words.split(new RegExp(`\\s+${BETWEEN}\\s+|^\\s*${BETWEEN}\\s*|\\s*${BETWEEN}\\s*$`)).map(part => part.trim()).filter(Boolean)
  const [before, after] = [parts(title.slice(0, at)), parts(title.slice(at + headline.length))]
  return after.at(-1) ?? before[0]
}

/** A longer one is no name but an advert, and would push the true address of the page out of sight. */
const LONGEST_NAME = 40

/** The name of a picture without its size and its place, because a page has the same one in many sizes. */
const fileOf = address => (/([^/?#]+)\.\w{3,4}(?:[?#]|$)/.exec(address ?? '')?.[1] ?? '').replace(/[-_](?:\d+x\d+|scaled)$/, '')

/** On news pages the main picture stands outside of the text, and gets lost. The page names it for others to show. It
 * counts only when it can be seen on the page too, or it would often be a logo. */
function leadOn(page) {
  const address = URL.parse(page.querySelector('meta[property="og:image"]')?.content, page.baseURI)?.href
  const file = fileOf(address)
  if (file.length < 4 || !/^https?:/.test(address)) return null
  const shown = [...page.images].find(({ src, srcset, dataset }) => [src, srcset, dataset.src, dataset.srcset].some(one => one?.includes(file)))
  const width = Number(shown?.getAttribute('width'))
  if (!shown || shown.closest('nav, aside, footer') || (width && width < 300)) return null
  return { address, alt: shown.alt, words: shown.closest('figure')?.querySelector('figcaption')?.textContent.trim() ?? '' }
}

/** The sentence under the headline of a newspaper gets lost too. The page tells it to others as its description, so it
 * can be found: it has to stand on the page, and not in the text already. */
function summaryOn(page, { textContent }) {
  const said = plain(page.querySelector('meta[property="og:description"], meta[name="description"]')?.content)
  if (said.length < 30 || plain(textContent).includes(said)) return null
  const shown = [...page.querySelectorAll(`:is(h2, h3, p, div):not([${MARK}])`)].find(({ children, textContent: words }) => !children.length && words.length < 600 && plain(words).startsWith(said))
  return shown ? tidy(shown.textContent) : null
}

async function find(page) {
  // The page may be gone when the article arrives.
  const { title } = page
  const copy = prepared(page)
  const lead = leadOn(page)
  const isByMany = page.querySelector('meta[name="generator"]')?.content.startsWith('MediaWiki')
  const article = await ReaderMode._readerParse(copy)
  if (!article) return null

  dropMarked(article)
  article.title = headlineOn(copy, article.title ?? '')
  article.siteName = [nameIn(title ?? '', article.title), article.siteName].find(name => name && name.length <= LONGEST_NAME)
  article.summary = summaryOn(copy, article)
  if (lead && !article.content.includes(fileOf(lead.address))) article.lead = lead
  // An encyclopedia is written by many, and names the day on which the first of them began, twenty years ago.
  if (isByMany) article.byline = article.publishedTime = null
  // Firefox counts the empty space between the lines of the source too, and three minutes became eleven.
  article.length = tidy(article.textContent).length
  ReaderMode._assignReadTime(article)
  // Everything that Firefox has chosen may have been invitations.
  return article.length ? article : null
}

/** Firefox's finder with this help. When there is no article, its answer holds only the address of the page. */
const finder = Object.create(ReaderMode, {
  _readerParse: {
    async value(page) {
      const { documentURI: url } = page
      const article = await find(page).catch(error => {
        // Should our help ever stumble over a strange page, Firefox is still good at this alone.
        console.error(error)
        return ReaderMode._readerParse(page)
      })
      return article ?? { url }
    },
  },
})

export const download = (address, attributes, type) => finder.downloadAndParseDocument(address, attributes, type)

/* ---- The paragraph that somebody has reached, and how far from the top it stands. By its words it can be found again
 * where everything has another size. */

const BLOCKS = 'h2, h3, h4, p, li, blockquote, dd'

export function placeOn(page) {
  const { scrollY, innerHeight } = page.defaultView
  if (scrollY < innerHeight / 2) return null
  for (const block of page.querySelectorAll(BLOCKS)) {
    const { top, height } = block.getBoundingClientRect()
    if (top <= 40 || !height) continue
    // A short line can be there more than once.
    const words = plain(block.textContent).slice(0, 120)
    if (words.length > 30) return { words, top }
  }
  return null
}

/** The same paragraph in the article. */
export const findPlace = (content, { words }) => [...content.querySelectorAll(BLOCKS)].find(block => plain(block.textContent).startsWith(words))

/** The article of an open page, and where in it somebody is. */
export async function articleOf(page) {
  const { documentURI: url } = page
  const place = placeOn(page)
  return { url, ...(await finder.parseDocument(page)), place }
}
