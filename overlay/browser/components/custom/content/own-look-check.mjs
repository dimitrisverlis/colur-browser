/* Whether somebody's own styles may be used. They belong to the window alone, and may not ask for anything on the internet: whoever answers there
 * would hear each time when this browser opens. Only sums and words here, so that it can be tried without a window (tests/own-look.test.mjs). */

/** What stands behind a backslash in a style, as the engine reads it: \75 is a u. */
const readable = css => css.replace(/\\(?:([\da-f]{1,6})\s?|([^\n]))/gi, (_, code, sign) => (code ? String.fromCodePoint(Math.min(parseInt(code, 16) || 0xfffd, 0x10ffff)) : sign))

/** So long all of them together can be. */
export const MOST = 100_000

/** Pictures that are in the text itself, and ours. */
const isHere = address => /^(data:(image|font)\/|#|chrome:\/\/custom\/content\/icons\/[\w-]+\.svg$)/i.test(address.trim())

/** Nothing when it can be used, or what is wrong and where: { kind, what }. */
export function whatIsWrong(css) {
  if (css.length > MOST) return { kind: 'long' }
  // What stands in a comment does nothing. An open one takes all that follows.
  const plain = readable(css.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ')).replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ')
  const asks = /@import\b[^;]*/i.exec(plain)
  if (asks) return { kind: 'asks', what: asks[0].slice(0, 80) }
  for (const [whole, , address] of plain.matchAll(/\burl\s*\(\s*(["']?)((?:(?!\1\s*\)).)*)\1\s*\)?/gis)) if (!isHere(address)) return { kind: 'asks', what: whole.slice(0, 80) }
  // These take an address as a plain word between quotation marks.
  const other = /\b(?:-webkit-)?image-set\s*\(|\bsrc\s*\(|\bcross-fade\s*\(|\bimage\s*\(/i.exec(plain)
  if (other) return { kind: 'asks', what: other[0] }
  if (plain.trim() && !/\{[^}]*\}/.test(plain)) return { kind: 'nothing' }
  return null
}
