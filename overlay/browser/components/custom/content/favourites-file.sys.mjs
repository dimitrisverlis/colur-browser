/* Reads the file with all favourites that every browser can write by itself. It is a web page as they were in the nineties:
 * a list for each folder, one inside the other, with the time of every favourite in seconds.
 *
 * Any page can save a file that is called like this one, and it is read before anybody has agreed to it. So nothing in here
 * may take longer than its length asks for: the words are gone through once, from the beginning to the end. The engine's own
 * reader for web pages can be made to take minutes and gigabytes for a small file. */

/** Folders of such a file that stand for a place and not for a folder that somebody made. */
const PLACES = { personal_toolbar_folder: 'bar', unfiled_bookmarks_folder: 'other' }

/** Google writes the time as Chrome keeps it: in millionths of a second since 1601. */
const FROM_1601 = 11_644_473_600_000

/** Some programs write the time in thousandths or millionths of a second. */
function timeOf(written) {
  let time = Number(written)
  if (!(time > 0 && time < Infinity)) return 0
  // Such a number is too long to be exact here, so its last three digits go while it is still written out.
  if (time > FROM_1601 * 1000 && time < FROM_1601 * 2000) return Number(written.trim().slice(0, -3)) - FROM_1601
  if (time < 1e11) time *= 1000
  while (time > 1e14) time /= 1000
  return Math.floor(time)
}

const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Signs that mean something in such a file are written out in it. */
const decoded = written =>
  written.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, decimal, name) => {
    if (name) return SIGNS[name.toLowerCase()] ?? all
    const code = hex ? parseInt(hex, 16) : Number(decimal)
    return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })

/** Somebody with a hundred thousand favourites has about so many. */
const MOST_TAGS = 400_000

/** Calls `each` with everything between < and > that begins with a letter, and with the words after it, up to the next one. */
function eachTag(words, each) {
  let count = 0
  let at = words.indexOf('<')
  while (at >= 0) {
    let end = at + 1
    if (words.startsWith('!--', end)) end = words.indexOf('-->', end) + 2
    else {
      // A > inside of quotation marks does not end it.
      while (end > 0 && end < words.length && words[end] !== '>') {
        const mark = words[end]
        end = words[end - 1] === '=' && (mark === '"' || mark === "'") ? words.indexOf(mark, end + 1) + 1 : end + 1
      }
    }
    // It never ends, so nothing more can come.
    if (end < 2 || end >= words.length) return
    const next = words.indexOf('<', end)
    const tag = words.slice(at + 1, end)
    if (++count > MOST_TAGS) throw Object.assign(new Error('More favourites than anybody has'), { isTooLarge: true })
    const [name] = /^\/?[a-z]\w{0,20}/i.exec(tag) ?? []
    if (name) each(name.toLowerCase(), tag.slice(name.length), words.slice(end + 1, next < 0 ? undefined : next))
    at = next
  }
}

/** What is written in a tag beside its name: { name: value }. */
function signsOf(about) {
  const SIGN = /[\s=>"'/]*([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/y
  const signs = {}
  for (let found = SIGN.exec(about); found; found = SIGN.exec(about)) {
    const [, name, ...values] = found
    signs[name.toLowerCase()] ??= decoded(values.find(value => value !== undefined) ?? '')
  }
  return signs
}

/** With this line every browser begins such a file. */
const BEGINNING = /^\s*<!doctype netscape-bookmark-file-1>/i

/** Whether these words begin like such a file. For one that nobody has chosen that has to be so. */
export const beginsLikeFavourites = words => BEGINNING.test(words)

/** Nobody has folders that lie deeper than this. What does is put into the last of them. */
const DEEPEST = 100

/** The favourites in these words, in the same shape as those of Chrome, or null when it is some other file. One that is larger
 * than any that a browser writes throws (`isTooLarge`). */
export function favouritesInFile(words) {
  if (!/<dl\b/i.test(words)) return null
  const set = { id: 'file', bar: [], other: [], phone: [] }
  const lists = [set.other]
  /** The folder whose name was read last. Its list comes next. */
  let named = null
  /** The one whose name is being read. */
  let open = null

  eachTag(words, (name, about, text) => {
    if (name === '/a' || name === '/h3') {
      if (open) open.title = decoded(open.title).trim()
      open = null
    } else if (name === 'dl') {
      lists.push(lists.length < DEEPEST ? (named ?? lists.at(-1)) : lists.at(-1))
      named = null
    } else if (name === '/dl') {
      if (lists.length > 1) lists.pop()
      named = null
    } else if (name === 'a' || name === 'h3') {
      const signs = signsOf(about)
      open = { title: '', added: timeOf(signs.add_date) }
      if (name === 'a') lists.at(-1).push(Object.assign(open, { address: signs.href ?? '', picture: signs.icon ?? '' }))
      else {
        const place = Object.keys(PLACES).find(one => signs[one] === 'true')
        named = place ? set[PLACES[place]] : []
        if (!place) lists.at(-1).push(Object.assign(open, { children: named }))
      }
    }
    if (open) open.title += text
  })
  if (open) open.title = decoded(open.title).trim()
  return set.bar.length + set.other.length ? { sets: [set] } : null
}
