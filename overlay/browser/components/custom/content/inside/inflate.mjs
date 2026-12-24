/* Unpacks a chunk that is packed with zlib, as most disk images are. The engine does the work. */

/** So many packed bytes are handed over at once. The engine unpacks all of them before anybody can stop it, and one byte can
 * become a thousand. */
const SIP = 8192

/** Fills `out` and says after each part how far it is. */
export async function* inflate(packed, out) {
  let at = 0
  const sips = new ReadableStream({
    pull(stream) {
      if (at >= packed.length) return stream.close()
      stream.enqueue(packed.slice(at, at + SIP))
      at += SIP
    },
  })
  const parts = sips.pipeThrough(new DecompressionStream('deflate')).getReader()
  let filled = 0
  while (filled < out.length) {
    const { done, value } = await parts.read()
    if (done) return
    const part = value.subarray(0, out.length - filled)
    out.set(part, filled)
    filled += part.length
    yield filled
  }
  // Whatever may still come has no place here.
  parts.cancel().catch(() => {})
}
