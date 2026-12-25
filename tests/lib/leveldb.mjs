// Writes a LevelDB as Chrome's own library does, so that a test can have one without Chrome: a list of its files, a table with
// what is older, and a log with what is newer. Google's library opens what comes out of here.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const TABLE = Array.from({ length: 256 }, (_, one) => {
  for (let bit = 0; bit < 8; bit++) one = one & 1 ? (one >>> 1) ^ 0x82f63b78 : one >>> 1
  return one >>> 0
})
/** The sum by which the library sees whether something is whole. It is written down a little changed. */
function sumOf(bytes) {
  let sum = 0xffffffff
  for (const byte of bytes) sum = TABLE[(sum ^ byte) & 255] ^ (sum >>> 8)
  sum = (sum ^ 0xffffffff) >>> 0
  return fixed((((sum >>> 15) | (sum << 17)) + 0xa282ead8) >>> 0, 4)
}

const fixed = (number, length) => Buffer.from(Array.from({ length }, (_, at) => Number((BigInt(number) >> BigInt(8 * at)) & 255n)))

/** A number with seven bits in each byte. */
export function number(value) {
  const bytes = []
  let left = BigInt(value)
  for (; left > 127n; left >>= 7n) bytes.push(Number(left & 127n) | 128)
  return Buffer.from([...bytes, Number(left)])
}

const part = bytes => Buffer.concat([number(bytes.length), bytes])

/** Snappy: where four letters were there before, only how far back they are, and how many are the same. */
function packed(bytes) {
  const out = [number(bytes.length)]
  const seen = new Map()
  let from = 0
  const letters = end => {
    for (; from < end; from += 60) {
      const some = bytes.subarray(from, Math.min(end, from + 60))
      out.push(Buffer.from([(some.length - 1) << 2]), some)
    }
    from = end
  }
  for (let at = 0; at + 4 <= bytes.length; ) {
    const key = bytes.readUInt32LE(at)
    const before = seen.get(key)
    seen.set(key, at)
    if (before === undefined || at - before > 65535) {
      at++
      continue
    }
    letters(at)
    let length = 4
    while (length < 64 && at + length < bytes.length && bytes[before + length] === bytes[at + length]) length++
    const back = at - before
    out.push(length < 12 && back < 2048 ? Buffer.from([1 | ((length - 4) << 2) | ((back >> 8) << 5), back & 255]) : Buffer.from([2 | ((length - 1) << 2), back & 255, back >> 8]))
    at += length
    from = at
  }
  letters(bytes.length)
  return Buffer.concat(out)
}

/** Entries in their order. Every sixteenth name is written out as a whole. */
function block(entries) {
  const out = []
  const starts = []
  let size = 0
  let last = Buffer.alloc(0)
  for (const [at, [name, value]] of entries.entries()) {
    let same = 0
    if (at % 16) while (same < last.length && last[same] === name[same]) same++
    else starts.push(size)
    const one = Buffer.concat([number(same), number(name.length - same), number(value.length), name.subarray(same), value])
    out.push(one)
    size += one.length
    last = name
  }
  if (!starts.length) starts.push(0)
  return Buffer.concat([...out, ...starts.map(start => fixed(start, 4)), fixed(starts.length, 4)])
}

function table(entries) {
  const out = []
  let size = 0
  const add = bytes => {
    const small = packed(bytes)
    const isSmaller = small.length < bytes.length * 0.875
    const body = Buffer.concat([isSmaller ? small : bytes, Buffer.from([isSmaller ? 1 : 0])])
    const place = Buffer.concat([number(size), number(body.length - 1)])
    out.push(body, sumOf(body))
    size += body.length + 4
    return place
  }
  const blocks = []
  for (let from = 0; from < entries.length; ) {
    let to = from
    for (let bytes = 0; to < entries.length && bytes < 4096; to++) bytes += entries[to][0].length + entries[to][1].length
    const some = entries.slice(from, to)
    blocks.push([some.at(-1)[0], add(block(some))])
    from = to
  }
  const about = add(block([]))
  const list = add(block(blocks))
  const places = Buffer.concat([about, list])
  return Buffer.concat([...out, places, Buffer.alloc(40 - places.length), Buffer.from('57fb808b247547db', 'hex')])
}

/** Records in stretches of 32 KB. */
export function log(records) {
  const out = []
  let used = 0
  const add = bytes => {
    out.push(bytes)
    used = (used + bytes.length) % 32768
  }
  for (const record of records) {
    let from = 0
    do {
      if (32768 - used < 7) add(Buffer.alloc(32768 - used))
      const some = record.subarray(from, from + 32768 - used - 7)
      const isEnd = from + some.length === record.length
      const kind = Buffer.from([from ? (isEnd ? 4 : 3) : isEnd ? 1 : 2])
      add(Buffer.concat([sumOf(Buffer.concat([kind, some])), fixed(some.length, 2), kind, some]))
      from += some.length
    } while (from < record.length)
  }
  return Buffer.concat(out)
}

/** `older` and `newer` hold [name, value], both as bytes, and no value for what was deleted. */
export function writeLevelDb(folder, { older = [], newer = [] }) {
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const write = (name, bytes) => writeFileSync(path.join(folder, name), bytes)
  const lines = older.map(([name, value], at) => [Buffer.concat([name, fixed((BigInt(at + 1) << 8n) | (value ? 1n : 0n), 8)]), value ?? Buffer.alloc(0)]).sort(([a], [b]) => Buffer.compare(a.subarray(0, -8), b.subarray(0, -8)))
  const changes = newer.map(([name, value]) => (value ? Buffer.concat([Buffer.from([1]), part(name), part(value)]) : Buffer.concat([Buffer.from([0]), part(name)])))
  const edits = [Buffer.concat([number(1), part(Buffer.from('leveldb.BytewiseComparator')), number(2), number(6), number(3), number(7), number(4), number(older.length)])]
  if (lines.length) {
    const bytes = table(lines)
    write('000005.ldb', bytes)
    edits.push(Buffer.concat([number(7), number(0), number(5), number(bytes.length), part(lines[0][0]), part(lines.at(-1)[0])]))
  }
  // One that was merged into another long ago. Whatever stands in it does not count.
  write('000003.ldb', table([[Buffer.concat([Buffer.from('sessions-dt-old'), fixed(257, 8)]), Buffer.from('nothing')]]))
  write('000006.log', log(changes.map((change, at) => Buffer.concat([fixed(older.length + 1 + at, 8), fixed(1, 4), change]))))
  write('MANIFEST-000004', log(edits))
  write('CURRENT', 'MANIFEST-000004\n')
}
