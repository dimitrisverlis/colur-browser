/* Reads a property list, the way in which macOS writes down what belongs to a program or to a disk image: as XML, or packed.
 * Dictionaries become maps and data becomes bytes. */

import { letters, must, viewOf, wide } from './limits.mjs'

const PACKED = 'bplist00'
/** As two to this power. The longest number has 16 bytes. */
const LONGEST_NUMBER = 4
const DEEPEST = 32
const MOST_MARKS = 100_000
/** Values, counted together with the bytes of their words. A packed list can name the same long word again and again. */
const MOST_PACKED = 2 ** 20

/** The outermost value of a list. */
export function readList(bytes) {
  return letters(bytes, 0, PACKED.length) === PACKED ? readPacked(bytes) : readXml(new TextDecoder().decode(bytes))
}

/** What stands under these names, one inside the other, if it is there. */
export const inList = (list, ...names) => names.reduce((value, name) => (value instanceof Map ? value.get(name) : undefined), list)

/* ---- As XML. It is read from the front to the back, and no document is made of it. */

const SIGNS = { __proto__: null, lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

const plainWords = words =>
  words.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,4}));/gi, (whole, number, hex, name) => {
    if (name) return SIGNS[name] ?? whole
    const code = number ? Number(number) : parseInt(hex, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })

function bytesOf(words) {
  const text = atob(words)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** What the words between two marks stand for. A date is not needed by anybody here. */
const MEANING = { __proto__: null, string: plainWords, data: bytesOf, integer: Number, real: Number, date: () => null, true: () => true, false: () => false }

function readXml(text) {
  let result
  let name = null
  const around = []
  const put = value => {
    const group = around.at(-1)
    if (!group) result ??= value
    else if (Array.isArray(group)) group.push(value)
    else if (name !== null) group.set(name, value)
    name = null
  }

  let end = 0
  let count = 0
  for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', end)) {
    must(++count < MOST_MARKS)
    const isNote = text.startsWith('<!--', at)
    end = text.indexOf(isNote ? '-->' : '>', at)
    if (end < 0) break
    if (isNote) continue
    const isClosing = text[at + 1] === '/'
    const isEmpty = text[end - 1] === '/'
    const [mark] = /^\w*/.exec(text.slice(at + (isClosing ? 2 : 1), Math.min(end, at + 20)))
    const isGroup = mark === 'dict' || mark === 'array'
    if (isClosing) {
      if (isGroup) around.pop()
    } else if (isGroup) {
      const group = mark === 'dict' ? new Map() : []
      put(group)
      must(around.length < DEEPEST)
      if (!isEmpty) around.push(group)
    } else if (mark === 'key' || MEANING[mark]) {
      const next = isEmpty ? end + 1 : text.indexOf('<', end)
      must(next > end)
      const words = text.slice(end + 1, next)
      end = next
      if (mark === 'key') name = plainWords(words)
      else put(MEANING[mark](words))
    }
  }
  return result
}

/* ---- Packed. A table says where each value lies, and everything names a value by its number in that table. */

function readPacked(bytes) {
  const view = viewOf(bytes)
  const number = (at, size) => {
    let value = 0
    for (let i = 0; i < size; i++) value = value * 256 + view.getUint8(at + i)
    return value
  }
  const words = (at, size, code) => {
    must(at + size <= bytes.length)
    return new TextDecoder(code).decode(bytes.subarray(at, at + size))
  }

  const end = bytes.length - 32
  const placeSize = view.getUint8(end + 6)
  const nameSize = view.getUint8(end + 7)
  const count = wide(view, end + 8)
  const table = wide(view, end + 24)
  let left = MOST_PACKED

  function valueOf(index, depth) {
    must(index < count && depth < DEEPEST)
    let at = number(table + index * placeSize, placeSize)
    const kind = view.getUint8(at) >> 4
    let size = view.getUint8(at++) & 15
    if (size === 15 && kind > 3) {
      // A larger size is a number of its own.
      const width = 2 ** (view.getUint8(at++) & 7)
      size = number(at, width)
      at += width
    }
    left -= 1 + size
    must(left > 0)
    const inside = i => valueOf(number(at + i * nameSize, nameSize), depth + 1)
    if (kind === 0) return size === 9
    if (kind === 1) return number(at, 2 ** Math.min(size, LONGEST_NUMBER))
    if (kind === 4) return bytes.subarray(at, at + size)
    if (kind === 5) return words(at, size, 'utf-8')
    if (kind === 6) return words(at, size * 2, 'utf-16be')
    if (kind === 10) return Array.from({ length: size }, (_, i) => inside(i))
    if (kind === 13) return new Map(Array.from({ length: size }, (_, i) => [inside(i), inside(size + i)]))
    return null
  }
  return valueOf(wide(view, end + 16), 0)
}
