/* Goes through a very large file with JSON piece by piece: an object that holds a few lists, and in them hundreds of thousands of
 * small things. Each of these is taken out as soon as it is there, and nothing else is kept. */

import { must } from './limits.mjs'

const [QUOTE, BACKSLASH] = ['"', '\\'].map(letter => letter.charCodeAt(0))
const [OPEN, CLOSE] = ['{[', '}]'].map(letters => [...letters].map(letter => letter.charCodeAt(0)))

/** Nothing in there is as long as this. */
const LONGEST = 32 * 2 ** 20

/** Gives back what takes one piece of words after the other. `each` hears the name of the list and the next thing in it. */
export function listReader(each) {
  /** What belongs to a name or a thing that is not finished yet. */
  let kept = ''
  let isKept = false
  let depth = 0
  let isInWords = false
  let isMeantSo = false
  let name = ''

  return piece => {
    const all = kept + piece
    let from = isKept ? 0 : -1
    for (let at = kept.length; at < all.length; at++) {
      const letter = all.charCodeAt(at)
      if (isInWords) {
        if (isMeantSo) isMeantSo = false
        else if (letter === BACKSLASH) isMeantSo = true
        else if (letter === QUOTE) {
          isInWords = false
          if (depth !== 1) continue
          name = JSON.parse(all.slice(from, at + 1))
          from = -1
        }
      } else if (letter === QUOTE) {
        isInWords = true
        if (depth === 1) from = at
      } else if (OPEN.includes(letter)) {
        if (depth === 2) from = at
        depth++
      } else if (CLOSE.includes(letter)) {
        depth--
        must(depth >= 0)
        if (depth !== 2 || from < 0) continue
        each(name, JSON.parse(all.slice(from, at + 1)))
        from = -1
      }
    }
    isKept = from >= 0
    kept = isKept ? all.slice(from) : ''
    must(kept.length < LONGEST)
  }
}
