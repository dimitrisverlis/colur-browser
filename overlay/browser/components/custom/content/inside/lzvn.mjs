/* Unpacks LZVN, the simpler one of Apple's two packings. It is a row of orders, and each says how many new bytes stand here
 * and how many bytes to copy from before. */

import { must } from './limits.mjs'

const END = 0x06
const NOTHING = 0x0e
const NOTHING_EITHER = 0x16

/** Fills `out` from `filled` until exactly `end`. */
export function unpackLzvn(packed, out, filled, end) {
  let at = 0
  let distance = 0
  const next = () => {
    must(at < packed.length)
    return packed[at++]
  }

  for (let order = next(); order !== END; order = next()) {
    if (order === NOTHING || order === NOTHING_EITHER) continue
    let fresh = 0
    let copied = 0
    const kind = order >> 4
    const low = order & 7
    if (kind === 14) fresh = order & 15 || next() + 16
    else if (kind === 15) copied = order & 15 || next() + 16
    else {
      // Nobody has given these a meaning.
      must(kind !== 7 && kind !== 13)
      if (kind === 10 || kind === 11) {
        fresh = (order >> 3) & 3
        const more = next() | (next() << 8)
        copied = ((low << 2) | (more & 3)) + 3
        distance = more >> 2
      } else {
        fresh = order >> 6
        copied = ((order >> 3) & 7) + 3
        if (low === 7) distance = next() | (next() << 8)
        else if (low < 6) distance = (low << 8) | next()
        // The same distance again. Without new bytes that is one of the short orders above, and never this one.
        else must(fresh)
      }
    }
    must(at + fresh <= packed.length && filled + fresh + copied <= end)
    for (; fresh > 0; fresh--) out[filled++] = packed[at++]
    must(!copied || (distance > 0 && distance <= filled))
    for (; copied > 0; copied--, filled++) out[filled] = out[filled - distance]
  }
  must(filled === end)
}
