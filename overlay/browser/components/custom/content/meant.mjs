/* What somebody meant who typed an address that does not exist: the names it was probably meant to be, and the words in it
 * for a search. Whether a name really exists has to be asked elsewhere (actors/ErrorParent.sys.mjs). */

import { otherKeyboard } from './words.mjs'

/** How many slips of the fingers lie between two words: a letter too many, one too few, a wrong one, or two that
 * changed places. */
export function slips(typed, meant) {
  let before
  let last = Array.from({ length: meant.length + 1 }, (_, at) => at)
  for (let row = 1; row <= typed.length; row++) {
    const now = [row]
    for (let at = 1; at <= meant.length; at++) {
      const same = typed[row - 1] === meant[at - 1]
      now[at] = Math.min(last[at] + 1, now[at - 1] + 1, last[at - 1] + (same ? 0 : 1))
      if (row > 1 && at > 1 && typed[row - 1] === meant[at - 2] && typed[row - 2] === meant[at - 1]) now[at] = Math.min(now[at], before[at - 2] + 1)
    }
    before = last
    last = now
  }
  return last.at(-1)
}

const ENDINGS = ['gr', 'com', 'eu', 'org', 'net']
const TWO_PARTS = /\.(?:com|gov|edu|org|net|co|ac|mil)\.[a-z]{2}$/

/** «el.wikipedia.org» is { before: 'el', name: 'wikipedia', ending: 'org' }. */
function parts(host) {
  const at = TWO_PARTS.exec(host)?.index ?? host.lastIndexOf('.')
  if (at < 1) return { before: '', name: host, ending: '' }
  const start = host.lastIndexOf('.', at - 1)
  return { before: host.slice(0, Math.max(0, start)), name: host.slice(start + 1, at), ending: host.slice(at + 1) }
}

const bare = host => host.replace(/^www\./, '')
const letters = host => bare(host).replace(/[^\p{L}\p{N}]/gu, '')

/** «www» without its dot, or with a letter too many or too few. */
const withoutWww = host => host.replace(/^w{2,4}[.,-]?(?=[^.]+\.)/, '')

/** «efka.gr.com» without the ending that is too many. */
const withoutEnd = host => host.replace(/(\.(?:gr|com|eu|org|net))\.[^.]+$/, '$1')

/** «amazon.con» is a slip, but not of the shop at «amazon.de»: that one is another site with the same name. */
const ANOTHER = 8

/** How far a known site is from what was typed. The nearest is 0, and nothing means that it cannot be this one. */
function distance(typed, known) {
  if (letters(typed) === letters(known)) return 0
  const [a, b] = [parts(typed), parts(known)]
  // Short names are all alike, so in these no letter may be wrong.
  const allowed = b.name.length >= 8 ? 2 : b.name.length >= 5 ? 1 : 0
  const wrong = slips(a.name, b.name)
  if (wrong > allowed || a.name.length < 3) return null
  const places = a.before === b.before ? 0 : slips(a.before, b.before) === 1 && b.before.length > 2 ? 1 : 2
  // «.gt» is a slip as well, and «efka.gr» only lacks a part of «efka.gov.gr».
  const isLike = slips(a.ending, b.ending) < 2 || b.ending.endsWith(`.${a.ending}`)
  return wrong * 2 + places + (a.ending === b.ending ? 0 : isLike ? 1 : wrong ? 2 : ANOTHER)
}

/** The names that were probably meant, the best guess first. `known` are the sites of this person and those that everybody
 * knows, in the order in which they are used most. They come before names that nobody knows, because there are people who
 * live from the slips of others: whoever writes «facebok.con» does not want the site at «facebok.com». */
export function guesses(typed, known) {
  const host = typed.toLowerCase()
  const ways = [...new Set([host, withoutWww(host), withoutEnd(host), otherKeyboard(host)].map(bare))].filter(way => way.length > 2)
  const all = known
    .map(site => ({ site, far: Math.min(...ways.map(way => distance(way, bare(site)) ?? Infinity)) }))
    .filter(({ far }) => far < Infinity)
    .sort((a, b) => a.far - b.far)
    .slice(0, 3)
  const [nearest, ...near] = all.filter(({ far }) => far < ANOTHER).map(({ site }) => site)
  const { before, name, ending } = parts(bare(withoutWww(host)))
  const samePart = site => before && before !== parts(site).name && !parts(bare(site)).before && `${before}.${bare(site)}`

  const found = [
    host.startsWith('www.') ? bare(host) : !before && `www.${host}`,
    // The same part of it, or its front part. Some of these can only be found with «www».
    ...(nearest ? [samePart(nearest), nearest, `www.${bare(nearest)}`] : []),
    ...near,
    // The same name with an ending that has one slip less, or without the one that is too many.
    ...(ENDINGS.includes(ending) ? [] : ENDINGS.filter(one => slips(ending, one) === 1).map(one => [before, name, one].filter(Boolean).join('.'))),
    withoutEnd(host),
    ...all.filter(({ far }) => far >= ANOTHER).map(({ site }) => site),
    // Typed while the keyboard was still in Greek.
    /\p{Script=Greek}/u.test(host) && otherKeyboard(host),
    // The part of the site is wrong, but the site is there.
    ...(before && name.length > 2 ? [`${name}.${ending}`, `www.${name}.${ending}`] : []),
  ]
  return [...new Set(found)].filter(one => one && one !== host && one.includes('.') && /^[\p{L}\d.-]+$/u.test(one))
}

/* ---- Words */

const NO_WORDS = /^(?:www|html?|php\d?|aspx?|jsp|index|default|amp|\p{L})$/iu
const MOST = 8

const wordsIn = piece => piece.split(/[^\p{L}\p{N}]+/u).filter(word => word && !NO_WORDS.test(word))

/** An address as words that somebody could search for: «my-shop.gr/blue-shoes.html» is «my shop blue shoes». Numbers after
 * the name stay away. They mean nothing to a search engine, and could be about the person. */
export function wordsOf(host, path = '') {
  // Numbers instead of a name: a device, or a computer that nobody has written about.
  if (/^[\d.]+$|^\[|:/.test(host)) return ''
  const { name, before } = parts(bare(host))
  const called = wordsIn(`${name} ${before}`)
  let line = ''
  try {
    line = decodeURIComponent(path)
  } catch {
    // Not every address is well written.
  }
  const said = wordsIn(line).filter(word => /^\p{L}+$/u.test(word))
  // «in» or «xe» alone would find anything.
  return [...new Set([...(name.length < 4 ? [bare(host)] : called), ...said])].slice(0, MOST).join(' ')
}
