/* Turns what was found on a page into our article: a quiet beginning, and pictures, tables and code that keep to the
 * width of the text. */

import { language, maker, plain, text, tidy } from './reading-make.sys.mjs'

/** Fewer headings than this can be seen without a list of them. */
const FEWEST_HEADINGS = 3

/** A number stays on one line with what it counts. */
const whole = words => words.replaceAll(' ', '\u00a0')
const unit = (value, name) => whole(new Intl.NumberFormat(language, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value))

/** «7 λεπτά», «1 ώρα και 20 λεπτά». */
export function lengthOf(minutes) {
  if (minutes < 60) return unit(minutes, 'minute')
  const all = Math.round(minutes / 10) * 10
  const parts = [unit(Math.floor(all / 60), 'hour'), all % 60 ? unit(all % 60, 'minute') : null].filter(Boolean)
  return new Intl.ListFormat(language).format(parts)
}

const uriOf = address => Services.io.newURI(address)

/** The part of an address that says whose it is. A file on the computer has none. */
export function siteOf(address) {
  try {
    return uriOf(address).displayHost.replace(/^(www|m|mobile)\./, '')
  } catch {
    return ''
  }
}

/** What to call a text without a title: a file by its name. */
function fileOf(address) {
  try {
    return decodeURIComponent(address.split(/[?#]/)[0].split('/').findLast(Boolean))
  } catch {
    return siteOf(address)
  }
}

function dayOf(published) {
  const day = new Date(published ?? NaN)
  return day <= Date.now() ? whole(new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(day)) : null
}

/* ---- Before Firefox's filter, which takes some of these things away. Nothing loads or runs in here. */

const VIDEO = /\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/(?!videoseries)([\w-]{6,})|player\.vimeo\.com\/video\/(\d+)|dailymotion\.com\/embed\/video\/(\w+))/
const videoPage = ([, youtube, vimeo, dailymotion]) =>
  youtube ? `https://www.youtube.com/watch?v=${youtube}` : vimeo ? `https://vimeo.com/${vimeo}` : `https://www.dailymotion.com/video/${dailymotion}`

const hasFile = media => [media, ...media.querySelectorAll('source')].some(one => /^https?:/.test(one.getAttribute('src')))

/** A video of another site cannot play in here, and neither can one that the page puts together by itself. Instead of
 * leaving a hole we say what is there and where it plays. */
function nameVideos(page, address) {
  const put = (part, href, words) => {
    const link = Object.assign(page.createElement('a'), { href, className: 'video', textContent: words })
    part.replaceWith(link)
  }
  for (const frame of page.querySelectorAll('iframe')) {
    const found = VIDEO.exec(frame.getAttribute('src'))
    if (found) put(frame, videoPage(found), frame.title || text.media.video)
  }
  for (const media of page.querySelectorAll('video, audio')) {
    if (!hasFile(media)) put(media, address, text.media[media.localName])
  }
}

/** So many dots are enough for a picture as wide as the text, on a sharp screen too. */
const ENOUGH = 1400
/** Below this it is a sign, such as a flag beside a name, and keeps its size. */
const SMALLEST = 100

/** Pages show small pictures and name larger ones of the same for sharp screens. On a sheet of their own these may be
 * as large as they are. */
function takeLargest(page) {
  for (const image of page.querySelectorAll('img')) {
    const named = image.getAttribute('srcset') ?? image.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset') ?? ''
    const all = [...named.matchAll(/(\S+)\s+([\d.]+)([xw])(?:,|$)/g)].map(([, address, size, unit]) => ({ address, size: Number(size), unit })).sort((a, b) => a.size - b.size)
    const best = all.find(({ size, unit }) => unit === 'w' && size >= ENOUGH) ?? all.at(-1)
    if (!best) continue
    image.setAttribute('src', best.address)
    if (best.unit !== 'x' || Number(image.getAttribute('width')) < SMALLEST) continue
    for (const side of ['width', 'height']) {
      const length = Number(image.getAttribute(side))
      if (length) image.setAttribute(side, Math.round(length * best.size))
    }
  }
}

/** A drawing has words in it, many parts, or a size of its own. All others are signs for buttons, and because the page
 * says elsewhere how small they are, they would become as wide as the text. */
const isDrawing = svg =>
  !svg.closest('[aria-hidden="true"], a, button') && (svg.hasAttribute('width') || svg.querySelector('text, image') || svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon').length > 5)

/** With these a page could take the keyboard, let its text be changed, play something by itself or wear our colours. */
const DISTURBS = /^(?:data-.*|accesskey|autofocus|autoplay|contenteditable|tabindex)$/

function prepared({ content, url }, { DOMParser }) {
  const page = new DOMParser().parseFromString(content, 'text/html')
  for (const element of page.body.querySelectorAll('*')) {
    for (const { name } of [...element.attributes]) if (DISTURBS.test(name)) element.removeAttribute(name)
  }
  for (const svg of page.querySelectorAll('svg')) if (!isDrawing(svg)) svg.remove()
  nameVideos(page, url)
  takeLargest(page)
  return page.body.innerHTML
}

/* ---- What a page has inside its article and nobody needs here */

/** «Διαβάζεται σε 3 λεπτά», «3 min read». We say that ourselves. */
const LENGTH = /διαβαζεται|αναγνωσ|minread|minuteread|readingtime/

/** Above the first real paragraph the title often stands once more, with who wrote it and when. (Firefox compares
 * titles by their Latin letters only.) */
function dropRepeated(content, { title, byline, publishedTime }) {
  const said = [title, byline].map(plain).filter(Boolean)
  const day = new Date(publishedTime ?? NaN)
  const isDay = words => words.length < 36 && [day.getDate(), day.getFullYear()].every(part => words.includes(part))
  const lines = [...content.querySelectorAll('h1, h2, h3, p, address, div, ul, li, time')]
  const end = lines.findIndex(line => line.localName === 'p' && plain(line.textContent).length > 140)
  // From the inside out: a line may hold only the name once «πριν από 3 ώρες» is gone from it.
  for (const line of lines.slice(0, end < 0 ? lines.length : end).reverse()) {
    const words = plain(line.textContent)
    const isWhen = day.getTime() && line.localName === 'time' && words === plain(line.parentElement.textContent)
    if (said.includes(words) || isDay(words) || isWhen || (words.length < 36 && LENGTH.test(words))) line.remove()
  }
}

/** Many handbooks put a link with only a sign behind each heading: «Numbers¶». */
function dropSigns(content) {
  for (const link of content.querySelectorAll(':is(h1, h2, h3, h4, h5, h6) a')) {
    if (!plain(link.textContent) && !link.querySelector('img')) link.remove()
  }
}

const NO_WORDS = 'img, video, audio, picture, svg, math, table'

/** Empty paragraphs hold places open for things that are not here. */
function dropEmpty(content) {
  for (const element of [...content.querySelectorAll('p, div, section, figure, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote')].reverse()) {
    if (!element.textContent.trim() && !element.querySelector(`${NO_WORDS}, hr`)) element.remove()
  }
}

/** A heading has nothing under it any more when that was no text: «Δείτε επίσης». */
function dropBareHeadings(content) {
  const range = content.ownerDocument.createRange()
  let next = null
  for (const heading of [...content.querySelectorAll('h1, h2, h3, h4, h5, h6')].reverse()) {
    range.setStartAfter(heading)
    if (next) range.setEndBefore(next)
    else range.setEnd(content, content.childNodes.length)
    const isBare = !range.toString().trim() && !range.cloneContents().querySelector(NO_WORDS)
    if (isBare && (!next || next.localName <= heading.localName)) heading.remove()
    else next = heading
  }
}

/* ---- Pictures and videos */

/** The first sentence of the article itself, after everything that newspapers put before it. */
const firstParagraph = content => [...content.querySelectorAll('p')].find(({ textContent }) => tidy(textContent).length > 140)

/** A picture stands in the middle on a line of its own, except for the small ones that belong to a sentence. */
function placePicture(image, isBeforeText, placed) {
  const { width, height } = image
  const isSmall = height <= 48
  const holder = image.closest('p, li, td, th, h1, h2, h3, h4, h5, h6, dd, figcaption')
  const isInSentence = isSmall && Boolean(holder?.matches('td, th') || holder?.textContent.trim())
  // A face or a sign above the first sentence says who wrote it, and that is written there already.
  const isSign = isBeforeText && Math.max(width, height) <= SMALLEST
  const isDot = width < 4 || height < 4 || isSign
  image.classList.toggle('dot', isDot)
  image.classList.toggle('in-line', isInSentence)
  const isPicture = !isDot && !isInSentence
  image.classList.toggle('picture', isPicture)
  if (isPicture) placed(image)
}

/** Calls `placed` for each picture that is large enough to be looked at. */
export function placePictures(content, placed) {
  const first = firstParagraph(content)
  for (const image of content.querySelectorAll('img')) {
    const isBeforeText = Boolean(first && image.compareDocumentPosition(first) & image.DOCUMENT_POSITION_FOLLOWING)
    const place = () => (image.naturalWidth ? placePicture(image, isBeforeText, placed) : image.classList.add('missing'))
    if (image.complete) place()
    for (const event of image.complete ? [] : ['load', 'error']) image.addEventListener(event, place, { once: true })
  }
}

const leadPicture = ({ address, alt, words }, { make }) =>
  make('figure', {}, make('img', { src: address, alt }), words ? make('figcaption', {}, words) : null)

/** What cannot play in here becomes one line, with the place where it does. */
function dressVideos(content, url, { make, icon }) {
  const dress = link => {
    link.classList.add('video')
    link.prepend(icon('play'))
    link.append(make('small', {}, link.href === url ? text.onPage : text.onSite(siteOf(link.href))))
    return link
  }
  for (const link of content.querySelectorAll('a.video')) dress(link)
  // Some files do not come, and others the engine cannot play.
  const failed = ({ target }) => {
    const media = target.closest('video, audio')
    if (!media || (target !== media && target.nextElementSibling)) return
    media.replaceWith(dress(make('a', { href: url }, text.media[media.localName])))
  }
  content.addEventListener('error', failed, true)
}

/* ---- Tables and formulas may be wider than the text. They move inside a frame of their own, and the page stays where
 * it is. */

function frameWide(content, { make }) {
  for (const math of content.querySelectorAll('math[display="block"]')) {
    const around = make('div', { className: 'formula' })
    math.replaceWith(around)
    around.append(math)
  }
  for (const table of content.querySelectorAll('table')) {
    if (table.parentElement.closest('table')) continue
    const columns = Math.max(...[...table.rows].slice(0, 6).map(({ cells }) => cells.length))
    const around = make('div', { className: 'wide' })
    // With many columns it may use the margins too.
    table.replaceWith(columns > 4 ? make('div', { className: 'room' }, around) : around)
    around.append(table)
  }
}

/** The edge of what can be moved sideways fades as long as something waits there. */
function showMore(content) {
  const look = part => part.toggleAttribute('more', part.scrollWidth - part.clientWidth - Math.abs(part.scrollLeft) > 2)
  const watcher = new content.documentGlobal.ResizeObserver(parts => parts.forEach(({ target }) => look(target)))
  for (const part of content.querySelectorAll('.wide, .formula, pre')) {
    part.addEventListener('scroll', () => look(part), { passive: true })
    watcher.observe(part)
  }
}

/** An encyclopedia begins with a long table of facts. Whoever reads wants the first sentence first. A table that comes
 * after a heading or a list belongs to it, and stays where it is. */
function textFirst(content) {
  const parts = [...content.querySelectorAll('p, h2, h3, h4, ul, ol, dl, pre, .wide')].filter(({ parentElement, textContent }) => textContent.trim() && !parentElement.closest('.wide, figure'))
  const at = parts.findIndex(part => part.matches('p') && part.textContent.trim().length > 80)
  const before = parts.slice(0, Math.max(0, at))
  if (before.every(part => part.matches('p, .wide'))) parts[at]?.after(...before.filter(part => part.matches('.wide')).map(part => part.closest('.room') ?? part))
}

/* ---- */

/** A headline of a newspaper needs smaller letters than the name of a chapter. */
const lengthClass = ({ length }) => (length > 110 ? ' longest' : length > 56 ? ' long' : '')

/** A dash between two parts stays with the first of them, so that no line begins with it. */
const setDashes = title => title.replace(/\s+[-–—]\s+/g, '\u00a0– ')

/** The beginning: whose page it is, the title, what it says in a sentence, who wrote it, when, and how long it takes. */
function beginning(article, minutes, { make }) {
  const site = siteOf(article.url)
  const name = tidy(article.siteName)
  const facts = [tidy(article.byline), dayOf(article.publishedTime), whole(text.about(lengthOf(minutes)))]
  return [
    make(
      'a',
      { className: 'site', href: article.url },
      make('img', { alt: '', hidden: true }),
      // The name is what the page says about itself. The address next to it is true.
      name && plain(name) !== plain(site) ? make('span', {}, name) : null,
      make('small', {}, site || text.ownFile),
    ),
    make('h1', { className: `reader-title${lengthClass(article.title)}` }, setDashes(tidy(article.title))),
    article.summary ? make('p', { className: 'summary' }, article.summary) : null,
    make('p', { className: 'facts' }, ...facts.filter(Boolean).flatMap(fact => [make('span', {}, fact), ' '])),
  ].filter(Boolean)
}

/** Puts the article on the page. What comes from the web passes Firefox's filter, which lets nothing through that runs
 * or sends anything. */
export function showArticle(document, article) {
  article.title ||= fileOf(article.url)
  const tools = maker(document)
  const container = document.querySelector('.container')
  const content = container.querySelector('.moz-reader-content')
  const minutes = Math.max(1, Math.round((article.readingTimeMinsSlow + article.readingTimeMinsFast) / 2))

  const parser = Cc['@mozilla.org/parserutils;1'].getService(Ci.nsIParserUtils)
  content.replaceChildren(parser.parseFragment(prepared(article, document.defaultView), Ci.nsIParserUtils.SanitizerDropForms, false, uriOf(article.url), content))
  content.classList.toggle('plain-text', Boolean(article.textPlainDoc))

  dropRepeated(content, article)
  dropSigns(content)
  dropEmpty(content)
  dropBareHeadings(content)
  if (article.lead) content.prepend(leadPicture(article.lead, tools))
  dressVideos(content, article.url, tools)
  frameWide(content, tools)
  showMore(content)
  textFirst(content)
  // Nothing of the text waits to be pressed first.
  for (const part of content.querySelectorAll('details')) part.open = true
  container.querySelector('.about').replaceChildren(...beginning(article, minutes, tools))

  container.dir = article.dir || 'ltr'
  const lang = article.lang ?? article.detectedLanguage
  if (lang) container.lang = lang
  return { container, content, minutes, title: article.title }
}

/** The headings of a long article, with how deep each of them lies. */
export function headingsOf(content) {
  const found = [...content.querySelectorAll('h1, h2, h3, h4')].filter(heading => heading.textContent.trim() && !heading.closest('table, blockquote'))
  if (found.length < FEWEST_HEADINGS) return []
  const levels = [...new Set(found.map(({ localName }) => localName))].sort()
  return found.map(heading => ({ heading, depth: levels.indexOf(heading.localName) }))
}
