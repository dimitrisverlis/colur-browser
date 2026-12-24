/* Unpacks a chunk that is packed with ADC, the first packing that disk images had. It is a row of new bytes and of copies of
 * what came before, from up to 64 kilobytes back. */

import { must } from './limits.mjs'

/** Fills `out` and says how far it is. */
export function* unpackAdc(packed, out) {
  let at = 0
  let filled = 0
  while (at < packed.length) {
    const order = packed[at++]
    if (order & 0x80) {
      const count = (order & 0x7f) + 1
      must(at + count <= packed.length && filled + count <= out.length)
      out.set(packed.subarray(at, at + count), filled)
      at += count
      filled += count
      continue
    }
    const isLong = (order & 0x40) !== 0
    const count = isLong ? (order & 0x3f) + 4 : (order >> 2) + 3
    const distance = (isLong ? (packed[at++] << 8) | packed[at++] : ((order & 3) << 8) | packed[at++]) + 1
    must(at <= packed.length && distance <= filled && filled + count <= out.length)
    for (const end = filled + count; filled < end; filled++) out[filled] = out[filled - distance]
  }
  yield filled
}
