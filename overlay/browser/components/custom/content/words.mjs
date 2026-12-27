/* Comparing words the way people really type them: without accents, and also when the keyboard was
 * left in the other language. «φαψεβοοκ» is "facebook" and "xartes" is «χαρτες». */

const LATIN = 'abcdefghijklmnoprstuvwxyzq'
const GREEK = 'αβψδεφγηιξκλμνοπρστθωςχυζ;'

const swap = (from, to) => new Map([...from].map((letter, index) => [letter, to[index]]))
const toLatin = swap(GREEK, LATIN).set('σ', 's')
const toGreek = swap(LATIN, GREEK).set('s', 'σ')

/** Small letters without accents, so that «Ρυθμίσεις» and «ρυθμισεις» are the same. */
export const plain = words =>
  words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ς', 'σ').trim()

/** The same keys, pressed with the keyboard in the other language. */
export function otherKeyboard(words) {
  const isGreek = /\p{Script=Greek}/u.test(words)
  const letters = words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return [...letters].map(letter => (isGreek ? toLatin : toGreek).get(letter) ?? letter).join('')
}

/** Whether every word of `search` appears somewhere in `where`. */
export function matches(search, where) {
  const inside = plain(where)
  const all = words => plain(words).split(/\s+/).every(word => inside.includes(word))
  return all(search) || all(otherKeyboard(search))
}

/** Whether every word of `search` begins one of these words. «καθ» begins «καθαρισμός», but is only inside «αποκαθιστώ». */
export function begins(search, where) {
  const inside = plain(where).split(/[^\p{L}\p{N}]+/u)
  const all = words => plain(words).split(/\s+/).every(word => inside.some(one => one.startsWith(word)))
  return all(search) || all(otherKeyboard(search))
}

/** Greek words end in another letter than the one inside them. Some search engines forget that. */
export const wellWritten = words => words.replace(/(?<=\p{Script=Greek})σ(?!\p{L})/gu, 'ς')

/** Signs that nobody sees, among them those that turn the letters around them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu

/** A name that a stranger has given, for a sentence of ours: one line that cannot push the rest out of sight. */
export function tidy(name, longest = 64) {
  const letters = [...name.slice(0, 8 * longest).replace(/\s+/g, ' ').replace(UNSEEN, '').trim()]
  return letters.length > longest ? `${letters.slice(0, longest).join('')}…` : letters.join('')
}

/** The text in pieces, each with whether its letters were typed: [['Χρώ', true], ['ματα', false]]. */
export function marks(where, search) {
  const letters = [...where]
  // One small letter for each letter, so that the places stay the same.
  const line = letters.map(letter => plain(letter)[0] ?? ' ').join('')
  const typed = letters.map(() => false)
  for (const word of plain(search).split(/\s+/)) {
    if (word.length < 2) continue
    for (let at = line.indexOf(word); at >= 0; at = line.indexOf(word, at + word.length)) typed.fill(true, at, at + word.length)
  }
  const pieces = []
  letters.forEach((letter, index) => {
    const last = pieces.at(-1)
    if (last && last[1] === typed[index]) last[0] += letter
    else pieces.push([letter, typed[index]])
  })
  return pieces
}
