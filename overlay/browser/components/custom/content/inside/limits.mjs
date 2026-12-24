/* What keeps the reading of a disk image within bounds. A file from the internet may say anything about itself. So every
 * place in it is checked before it is read, and whatever is done because the file says so is counted. */

const MEGABYTE = 2 ** 20

/** How much one image may cause, whatever stands in it: bytes from the file, room for its chunks and how much of it is filled,
 * looks into the file, nodes of trees with the lines in them, names in folders, and pieces of files. Real images need less than
 * a quarter of any of these, and one that was made to use up everything is done after a few seconds. */
const MOST = { read: 64 * MEGABYTE, room: 64 * MEGABYTE, unpacked: 32 * MEGABYTE, looks: 2000, nodes: 4000, lines: 1_000_000, names: 50_000, pieces: 200_000 }

/** Ends the reading as soon as something is not as it has to be. disk-image.mjs makes "no logo" of it. */
export function must(isRight) {
  if (!isRight) throw new Error('This cannot be read')
}

/** Counts down what an image may still cause. Once something is used up, everything that needs it ends at once. */
export function newAllowance() {
  const left = { ...MOST }
  return {
    take(what, amount = 1) {
      left[what] -= amount
      must(left[what] >= 0)
    },
  }
}

export const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** A number of 64 bits. One that is too large to be exact is larger than every file too, and is refused for that. */
export function wide(view, at, isLittle = false) {
  const value = view.getUint32(isLittle ? at + 4 : at, isLittle) * 2 ** 32 + view.getUint32(isLittle ? at : at + 4, isLittle)
  must(Number.isSafeInteger(value))
  return value
}

/** Bytes in the memory, to be read like a file. What is taken out is a copy, so that nothing holds on to the rest. */
export const openInside = bytes => ({ size: bytes.length, read: async (offset, length) => bytes.slice(offset, offset + length) })

/** Exactly these bytes of a file or a disk, or nothing at all. */
export async function bytesAt(source, offset, length) {
  must(Number.isSafeInteger(offset + length) && offset >= 0 && length >= 0 && offset + length <= source.size)
  const bytes = await source.read(offset, length)
  must(bytes.length === length)
  return bytes
}

/** Signatures are written in letters that take one byte each. */
export const letters = (bytes, from, length) => String.fromCharCode(...bytes.subarray(from, from + length))

/** The same bytes with a few more behind them, for whoever reads four at once and would look past the end. */
export function withSpare(bytes) {
  const longer = new Uint8Array(bytes.length + 8)
  longer.set(bytes)
  return longer
}
