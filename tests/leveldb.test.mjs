// Our reader for LevelDB (leveldb.sys.mjs), without any browser. The files are written by tests/lib/leveldb.mjs, which was compared with
// Google's own library.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { entriesIn, recordsIn, unpacked } from '../overlay/browser/components/custom/content/leveldb.sys.mjs'
import { log, writeLevelDb } from './lib/leveldb.mjs'

globalThis.PathUtils = path
globalThis.IOUtils = {
  stat: async file => ({ size: (await stat(file)).size }),
  readUTF8: file => readFile(file, 'utf8'),
  getChildren: async folder => (await readdir(folder)).map(name => path.join(folder, name)),
  async read(file, { offset = 0, maxBytes } = {}) {
    const handle = await open(file)
    try {
      const bytes = new Uint8Array(maxBytes ?? (await handle.stat()).size - offset)
      return bytes.subarray(0, (await handle.read(bytes, 0, bytes.length, offset)).bytesRead)
    } finally {
      await handle.close()
    }
  },
}

const STRETCH = 32 * 1024
const words = record => Buffer.from(record).toString('latin1')
/** Something of this length that is not the same as any other. */
const long = (letter, length) => Buffer.from(letter.repeat(length))

test('records of every length come back, also those that go on over several stretches', () => {
  const lengths = [0, 1, 100, STRETCH - 7, STRETCH - 6, STRETCH, 3 * STRETCH, 5, STRETCH - 40, 20]
  const all = lengths.map((length, at) => long(String.fromCharCode(97 + at), length))
  assert.deepEqual(recordsIn(log(all)).map(words), all.map(words))
})

test('what somebody left behind who broke down while writing does no harm', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(letter => long(letter, 1000))
  const whole = log([a, b])
  // The end is being written at this moment.
  assert.deepEqual(recordsIn(whole.subarray(0, whole.length - 3)).map(words), [words(a)])
  // Half a piece, and then somebody went on right behind it. In that stretch nothing can be believed any more.
  const half = log([a, b, c]).subarray(0, 2 * 1007 + 300)
  const after = Buffer.concat([half, long('x', STRETCH - half.length), log([d])])
  assert.deepEqual(recordsIn(after).map(words), [a, b, d].map(words))
  // Room that was only kept free, one that begins and never ends, and one of which only the end is there.
  assert.deepEqual(recordsIn(Buffer.concat([log([a]), Buffer.alloc(STRETCH - 1007), log([b])])).map(words), [a, b].map(words))
  const large = log([long('e', STRETCH + 500)])
  assert.deepEqual(recordsIn(Buffer.concat([large.subarray(0, STRETCH), log([a])])).map(words), [words(a)])
  assert.deepEqual(recordsIn(Buffer.concat([large.subarray(STRETCH), log([a])])).map(words), [words(a)])
  // One wrong byte.
  const wrong = Buffer.from(whole)
  wrong[20] ^= 1
  assert.deepEqual(recordsIn(wrong), [])
})

test('packed letters come back, and what is broken is refused', () => {
  // "ababababab": two letters as they are, and eight that repeat them.
  assert.equal(words(unpacked(Uint8Array.from([10, 1 << 2, 97, 98, ((8 - 4) << 2) | 1, 2]))), 'ababababab')
  for (const [why, bytes] of [
    ['cut off', [10, 1 << 2, 97, 98]],
    ['from before the beginning', [10, 1 << 2, 97, 98, ((8 - 4) << 2) | 1, 3]],
    ['longer than it says', [3, 1 << 2, 97, 98, ((8 - 4) << 2) | 1, 2]],
    ['far too large', [255, 255, 255, 255, 15, 0]],
  ])
    assert.throws(() => unpacked(Uint8Array.from(bytes)), Error, why)
})

test('everything that begins with a word is found, the newest of it, and nothing that was deleted', async t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'leveldb-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  // Always the same numbers, so that a fault can be found again.
  let seed = 7
  const chance = most => (seed = (seed * 48271) % 2147483647) % most
  const kinds = ['bookmarks-dt-', 'device_info-dt-', 'sessions-', 'sessions-dt-', 'sessions.', 'zebra-']
  for (let round = 0; round < 20; round++) {
    const wanted = new Map()
    const entry = (isLater, name = `${kinds[chance(kinds.length)]}${String.fromCharCode(chance(256))}${chance(400)}`) => {
      const value = isLater && !chance(4) ? null : Buffer.from(Array.from({ length: chance(9) * chance(60) + 1 }, () => chance(5) + 65))
      wanted.set(name, value)
      return [Buffer.from(name, 'latin1'), value]
    }
    const older = [...new Map(Array.from({ length: chance(700) }, () => entry(false)).map(one => [words(one[0]), one])).values()]
    const newer = Array.from({ length: chance(200) }, () => entry(true, older.length && chance(2) ? words(older[chance(older.length)][0]) : undefined))
    writeLevelDb(folder, { older, newer })
    const found = await entriesIn(folder, ['device_info-dt-', 'sessions-dt-'], () => {})
    const letters = new TextDecoder('latin1')
    const right = [...wanted].filter(([name, value]) => value && /^(device_info|sessions)-dt-/.test(name)).map(([name, value]) => [letters.decode(Buffer.from(name, 'latin1')), words(value)])
    assert.deepEqual(Object.fromEntries([...found].map(([name, value]) => [name, words(value)])), Object.fromEntries(right), `round ${round}`)
  }
})
