// The logo of the program inside of a disk image for macOS, as content/inside/disk-image.mjs finds it for the list of downloads.
// It needs neither the browser nor the internet: the disk images are made here (lib/disk-image.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync, inflateSync } from 'node:zlib'
import { unpackAdc } from '../overlay/browser/components/custom/content/inside/adc.mjs'
import { unpackBzip2 } from '../overlay/browser/components/custom/content/inside/bzip2.mjs'
import { logoOfDiskImage } from '../overlay/browser/components/custom/content/inside/disk-image.mjs'
import { inflate } from '../overlay/browser/components/custom/content/inside/inflate.mjs'
import { unpackLzfse } from '../overlay/browser/components/custom/content/inside/lzfse.mjs'
import { unpackXz } from '../overlay/browser/components/custom/content/inside/lzma.mjs'
import { inList, readList } from '../overlay/browser/components/custom/content/inside/plist.mjs'
import { PACKERS, apfs, hfsPlus, icns, oldChannel, packedFile, packedList, png, sourceOf, udif, xmlList } from './lib/disk-image.mjs'
import { withAppleMap, withNewMap, withOldMap, withoutMap, wrappedHfs } from './lib/disk-image.mjs'

/* One block of a disk with a logo in it, and the 120 000 bytes of tiles() below. They were packed by 7-Zip (bzip2 and xz) and by a
 * small packer of our own whose work 7-Zip can read (lzfse and lzvn). */
const LOGO = {
  zlib: `
    eNrt1r9Kw3AQB/BvFVGqEcVNEO4BpGQQ6x/8U23RgLQiXQQHQxubaJoMiX/aqYjFCn2EDj6AFUotWqq0+AAXuzq7dnFQ3DTP4KT8vnDD3S0fbjojZTmANJtMrBOAMSMlh2VZlg3rwAaG3yJk2hmbdN
    WhrGrlyDHymjNNqpUmV9fIyaqmqTku2ZZGrq66ZDjkuIZp0qmR1kiz7OOM7g9d9UizQsQlfuIacYvbXPfK3oVX9ArcJq56l9zgJvkdt7jFN8SP3OA6V/mB70MkJEIiJEIiJEIiJEIiJEIiJL+R+L8+
    EFi42o5vSMHJIABJ2YzuACj4NdQHYGvvowLgS4lGkmeVXjcigUY6ndzzxOF4sbyUVwZmmvOfRm13pTSI1UXgNYCXURROgLt+XE8BPUD/u6vldzs2102EGz8XgRKLR2/X9s8hIvIv8g0Z+B4/
  `,
  bzip2: `
    QlpoOTFBWSZTWcOvF20AAoB///rfaBJABUX7/uXUJG//j/BW5AAEQAcu7tAB4BAEAhGgoAIoUAISkiQAaDIB6gAAAAAGA0AAAAANApVJpNTyKP1Q8o9RoGIaA9Jppo0AB6mIDQaBsieUPQG1JqmhnL
    cNsjsZXjqGHTtcLyIofgK4gGAFgNZyAshy8HmjbGSNsYUd0YcneHR/bdryvT05+Tz/exdwYdTi5X9Dpa25JuKdNTlqY/kpsqaVOYpip+qnIUxKYKdVT8VM6n/qdlTeU4VM6nAp11Obe11nR9HK+3p6
    /r7o7PQhMAXb3IghArZ3VBh8K6yqLWa5U4jN49Zuzzb8iR0CIUBENUpgpzinYuapgpuKYqYqbymZTbU5ymXfU85Ty631OQp4pTDrd3tKZVM2sU56mrr9pTSU2lMimZTMpgp0lMVNKmtip0Mqn+eOpx
    66mhTaqZlNBTQplKYKYKYqbCmRBgpsKboxU5mdTa39dTZTjKcOCnYwKcHGpwcWVTVxaBmQezgpsYFMR9GRUuHAKY+Nw9TyVPAp31MimpT/lPuU1KeBTUpqU1lNCmZTOU/tTlKZVMFPMUyqdVTUpoU0
    qbIP76wF9QFvC002TELuSKcKEhh14u2g
  `,
  xz: `
    /Td6WFoAAAFpIt42AgAhAQAAAAA3J5fW4A//AS5dADSYyiI2Z01LJB0z9ta9COmJbAvZoFWnOT019bqlZCEWW1RZHbTYC/6+vAdSL/+W2n3edqaJVMA3fCJMleWGqADChAtN1NzWRm8Psd1Fv+ISR5
    T95RuRAj7l4RwoVlzMTfngqyVCZLHltH1Am0AGM81fl79hYAvaCbGfxp95j7OzkZ8m40aG+cj9R21Q63YKn+opeOp7Mzms4Fmug1BFd+WFiJex24nrgin0QhKl4UjlVHrYhq6Iqk8XelQeWU2jjBrq
    BiQTSW5THajCECGh4dwsSaei0rM1BLQpfjG2On3Wo1kN30AKZ819OnxROVwFjAhT8ujdyjVByiUcHdx4Y4H25t0eAYsB+u+l6f+ow6EGP0EV0/jckAvNkX9nPBFXuPuzjmPaBLcoxEjpZs4AAAAAS1
    6P5gABxgKAIAAAz4owqz4wDYsCAAAAAAFZWg==
  `,
  lzfse: `
    YnZ4MgAQAAAcARANAAkAUFEeGCmwGwAwsgAAADIYUArnAAAAANf7DOAZAAAAYF8/AfAEPAHAk8AT8AQAADwBAAAAAE8AAAAAAAAAfCu7pbTs9qy0FAAKhZ8BAAAom1OgdLctbXvSnmzaMyh7l7IBCg
    V6zd4fQPfpE9Ce7g/gGngCrtt2bwBOKN10FzYAAACwgQIAAN2Fze4J7eakZW8KAAA8C6fdAAAFAKAAABugQEsBAAAAsLNzcH944OXrlLp6r8TzxWZD5sTXx8BDO0kyh+F9N0ZvkCESyapBogMh4R98
    vUmH9RRFQuSb/4RB/5K1QneOu1MtePAfWtp6rPyhZwJRt7g746UptXvQzW773JSMdQVqmRfSviiPb/BJTNdSffM1p7K5Jp5rZwdsGK4EBMEiGLD+Jp8cS8unsQwsDS9xSuJmrZDUKQ9jACTImML2cN
    MtPlBCYWMDhFJ++gjbNmZKvLV8aNg/J/L+kdknNquKE2C2TlQeywQPvpO9AoNYFMImAAAAAAAAAABwDCCG4B/EDP4i48jt/6dkblMAYnZ4JA==
  `,
  lzvn: `
    4FVpY25zAAANNlRPQyAAAAAQaWMwNzAwMDBpbmZvAAAL5EEgbG9nbyBoYXMgbWFueSBzaXplcywgYW5kIHRoZSBzbWFsbGVzdCBvbmUgdGhhdCBpcyBzdGlsbCB3aWRlIGVub3VnaAgV4Bh0YWtlbi
    4gzojOvc6xIM67zr/Os8+Mz4TPhc+Azr8gzq3Ph861zrkgCA7gBc67zrvOrCDOvM61zrPOrc64zrcuIKcrAvD/8P/w//D/8P/w//D/8P/w//D/8IoP7AvgCAAAATqJUE5HDQoaCgAAAA1JSERSAAAA
    gAgE4DsIAgAAAExc9pwAAAD5SURBVHic7dFBDQAgDMDAecITahGFjD16SQU0uTn3abFZP4gHAEA7AADaAQDQDgCAdgAAtAMAoB0AAO0AAGinbwDwiOAFPvJvRTjRTze1AAAAAElFTkSuQmCCCAynDw
    Dw//D/8HYGAAAAAAAAAA==
  `,
}
const TILES = {
  bzip2: `
    QlpoMTFBWSZTWVbE9icAIoj//91d3/dV///m02vn9aLv2g8izEk7OCa/7vs78bTuH/Lr0ASeAGIANSADKqNPUND1AAA0AA0AAAAAaAAADQADQAAAHpABkyA9TQQpMmIY1PTVAAAAAAAAAAAAAAAAAA
    AAAAAAAgAAAAAAAAAAAAAMAAAAAAAAAAAAAAIAAAAAAAAAAAAADAAAAAAAAAAAAAAAUqKKelPBCTJ4U2RGgaA0eoaD1NADJo9MmoPRhIaeUyeoA0A9ED0gaABkaeo9NJvScKrg9sTHbp2XrVLRnuCs
    8f2YjT3NVe2UO04iD3IjsOH2ed111fAx42P2/Q7cmjBPfVGHYYo3kaYtGOli7nH48V52F5Xe5P84/RsKlsYJdlaVebicHC6WB5PkakjvBJiRwFuleT0Mp+LDo462F4nY5OprwGT3eB0sQ+vgun/j+P
    nabx/giXKVYcLCL639tS9jy83xkvVYlzAXOoth4ZS5JfRisV41JBjBWMSixIkYJCY+2SE+X3XyvifI8DuO9afAdPW1uPusZ1a2xxux13F7/bm0VbKDSRrlRwythKcgLkqLZUt7Uq3qcarjgLiAiBgA
    BMIiImAAEVxERExSNCImKgcCLVMhWjMpGaRDHmOBixaLKGVQRXYHJFTMmxKmiugwBZNJdYxT1jKMlSEOVUTPIeyYAzMseVBU9UqIHGapIItoCucICA0YiFkAhaiIiPMqPf0XMTmqXfqHIEnOKWqrUV
    roNdVrxWomoRriNcFrkDYVfUIHap5ScDxeVKfFq0dHHglXeEz3ePBVerTPuiQmN8pYp6ZBkpbaloTQIxRSsVGKuzKyJMkyK2ispoVYUsAu14nBEadNFgrIRtiM6ClioMRXp6qyoZIGVVbVVaOUiWyo
    Z+1z+28JQt2g7rwhS2xHz5K2qjfe84wqrdiTd92lNlVn+WtxQRsgtLixRs0XsM8HikJtFLV5nl9Xy+p0elwOH6/8mzz+t95h1IAAv7FH6DBAEk8jTJx0nZtABK6531AIBsu3YglWdtxjly/s+ntIH9
    +TlK5ux+vl9fc1FW8+r09AXiebrdVwt0ImmqUVAIIFipkLtkvi/6fR9mNqiSQQU4VZ5/iACSpalrIEln6tZJC5NfW0bPeTTUgECKoGTRsJICvwkllt6ZFxmqQQCrVrer5m+62tFdTh7zZ/r6Hh61S6
    H6aSc+K0aPulBd8QNHQxwLr5ziSE/6SE/eSE6pIT5xIT/xITdSQm7JCZJCZJCa3oZ88kJ4uckhMPabf7iQmkkJpT6WOhg1sd9j1nj5bnWyasLkbW4IjRvcZIXn4IGcEDAbm5k9rht83jaBQnqfRy5e
    NzD+mOdjcxcTC3+J1/I7TRpxOBvYYC0Qb+Rvym9TV6Qu5IpwoSCtiexOA=
  `,
  xz: `
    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
  `,
  lzfse: `
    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
  `,
}
const packed = text => Buffer.from(text, 'base64')

/** 120 000 bytes that a packer can make small: tiles that come again near and far, long runs, and a few single bytes. */
function tiles() {
  const parts = []
  let number = 7
  const next = most => {
    number = (Math.imul(number, 1103515245) + 12345) >>> 0
    return (number >>> 12) % most
  }
  for (let size = 0; size < 120_000; ) {
    const tile = next(26)
    const part = tile < 20 ? Buffer.from(`Tile ${tile} ${'αβγδ'[tile % 4]}${String.fromCharCode(33 + tile * 3).repeat(tile * 2)} is here again. `.repeat(1 + tile)) : Buffer.alloc(next(3000), tile)
    parts.push(part, Buffer.from([next(256)]))
    size += part.length + 1
  }
  return Buffer.concat(parts).subarray(0, 120_000)
}

/* ---- Programs whose logos have colours of their own, so that one can be told from the other. */

const BLUE = 0x3366cc
const RED = 0xcc3333
const GREEN = 0x339933

const logo = colour => icns({ ic07: png(128, colour) })
const within = (folder, files) => Object.fromEntries(Object.entries(files).map(([path, bytes]) => [`${folder}/${path}`, bytes]))
const program = (name, colour, list = xmlList({ CFBundleIconFile: 'logo' })) =>
  within(`${name}.app/Contents`, { 'Info.plist': list, 'Resources/logo.icns': logo(colour), [`MacOS/${name}`]: Buffer.from('program') })

/** The program Tiles with something else as its logo. */
const LOGO_PLACE = 'Tiles.app/Contents/Resources/logo.icns'
const tilesWith = file => ({ ...program('Tiles', RED), [LOGO_PLACE]: file })
/** The same with 1500 other files beside the logo, so that a folder takes many nodes of a tree. */
const tilesAmongMany = () => ({
  ...Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`Tiles.app/Contents/Resources/picture ${i}.png`, Buffer.from(String(i))])),
  ...program('Tiles', BLUE),
})
const inManyPieces = () => ({ bytes: icns({ info: Buffer.alloc(90_000, 'words '), ic07: png(128, BLUE) }), isScattered: true })

const find = (bytes, options) => logoOfDiskImage(sourceOf(bytes), options)
/** The usual kind of image around these files. */
const image = (files, options) => udif(withNewMap(hfsPlus(files, options)))
const apple = volume => udif(withNewMap(apfs([volume]), 'Apple_APFS'))

function isLogo(found, colour, width = 128) {
  assert.ok(found, 'there is a logo')
  assert.equal(found.type, 'image/png')
  assert.deepEqual(Buffer.from(found.bytes), png(width, colour))
}

/* ---- Tests */

test('each packing of a disk image', async t => {
  const block = inflateSync(packed(LOGO.zlib))
  const disk = withNewMap(hfsPlus(tilesWith(block)))
  for (const [name, kind] of Object.entries({ bzip2: 0x80000006, lzfse: 0x80000007, xz: 0x80000008 })) {
    const sample = { kind, pack: () => packed(LOGO[name]) }
    const packerOf = part => (part.equals(block) ? sample : PACKERS.zlib)
    await t.test(name, async () => isLogo(await find(udif(disk, { chunkSize: 4096, packerOf })), BLUE))
  }
  for (const [name, packer] of Object.entries(PACKERS)) {
    await t.test(name, async () => isLogo(await find(udif(disk, { packerOf: () => packer })), BLUE))
  }
  await t.test('nothing packed, and no list either', async () => isLogo(await find(disk.bytes), BLUE))
  await t.test('a list in another order', async () => isLogo(await find(udif({ ...disk, parts: [...disk.parts].reverse() })), BLUE))
  await t.test('it goes straight to the largest part', async () => {
    const source = sourceOf(udif(disk, { chunkSize: disk.bytes.length }))
    isLogo(await logoOfDiskImage(source), BLUE)
    assert.equal(source.reads, 3, 'the end, the list, and one chunk')
  })
  await t.test('an old one, where each table counts from a place of its own', async () => isLogo(await find(udif(disk, { base: 777 })), BLUE))
})

test('larger pieces of each packing', async t => {
  const wanted = tiles()
  const half = wanted.length / 2
  const size = Buffer.from([(half - 1) >> 8, (half - 1) & 255])
  const xzHead = Buffer.from('fd377a585a000000ff12d9410200210116000000742fe5a3', 'hex')
  // Two pieces that say of themselves that they are not packed: 1 is the first one, 2 one that follows another.
  const notPacked = [xzHead, Buffer.from([1]), size, wanted.subarray(0, half), Buffer.from([2]), size, wanted.subarray(half), Buffer.alloc(16)]
  await t.test('two in a row with bzip2', () => {
    const out = new Uint8Array(8192)
    assert.deepEqual([...unpackBzip2(new Uint8Array(Buffer.concat([packed(LOGO.bzip2), packed(LOGO.bzip2)])), out)], [4096, 8192])
    assert.deepEqual(out.subarray(4096), out.subarray(0, 4096))
  })
  const ways = {
    bzip2: [unpackBzip2, packed(TILES.bzip2)],
    xz: [unpackXz, packed(TILES.xz)],
    'xz, but it did not help': [unpackXz, Buffer.concat(notPacked)],
    lzfse: [unpackLzfse, packed(TILES.lzfse)],
    adc: [unpackAdc, PACKERS.adc.pack(wanted)],
    zlib: [inflate, deflateSync(wanted)],
  }
  for (const [name, [unpack, bytes]] of Object.entries(ways)) {
    await t.test(name, async () => {
      const out = new Uint8Array(wanted.length)
      const steps = []
      for await (const filled of unpack(new Uint8Array(bytes), out)) steps.push(filled)
      assert.equal(steps.at(-1), wanted.length)
      assert.ok(steps.every((filled, i) => !i || filled > steps[i - 1]), 'it says how far it is')
      assert.ok(wanted.equals(out))
    })
    await t.test(`${name}, but the end is missing`, async () => {
      const cut = new Uint8Array(bytes.subarray(0, bytes.length / 2))
      let last = 0
      try {
        for await (const filled of unpack(cut, new Uint8Array(wanted.length))) last = filled
      } catch {
        // It may complain or just end. It must not say that everything is there.
      }
      assert.ok(last < wanted.length)
    })
  }
})

test('HFS+', async t => {
  await t.test('a folder with 1500 files', async () => {
    const source = sourceOf(udif(withNewMap(hfsPlus(tilesAmongMany())), { packerOf: () => PACKERS.plain }))
    isLogo(await logoOfDiskImage(source), BLUE)
    assert.ok(source.bytes < source.size / 4, `it reads only what it needs: ${source.bytes} of ${source.size}`)
  })
  const volumes = {
    'names that tell capital letters from small ones': () => hfsPlus(tilesAmongMany(), { isSensitive: true }),
    'small nodes, so the tree is higher': () => hfsPlus(tilesAmongMany(), { nodeSize: 1024 }),
    'a logo in many pieces': () => hfsPlus(tilesWith(inManyPieces())),
    'inside of an older volume': () => wrappedHfs(hfsPlus(program('Tiles', BLUE))),
  }
  for (const [name, volume] of Object.entries(volumes)) await t.test(name, async () => isLogo(await find(udif(withAppleMap(volume()))), BLUE))
})

test('APFS', async t => {
  const few = { name: 'Tiles', files: program('Tiles', BLUE) }
  const many = { name: 'Tiles', files: tilesAmongMany() }
  const cases = {
    'names that take A for a': () => apple(many),
    'names that tell capital letters from small ones': () => apple({ ...many, isSensitive: true }),
    'names without a hash, as at the beginning': () => apple({ ...many, isOld: true }),
    'a volume that knows how it was at other times': () => apfs([few], { hasOtherTimes: true }),
    'the computer lost its power while it wrote': () => apfs([few], { wasInterrupted: true }),
    'the program is on the second volume': () => apfs([{ name: 'Empty', files: {} }, few]),
    'a logo in many pieces': () => apfs([{ name: 'Tiles', files: tilesWith(inManyPieces()) }]),
  }
  for (const [name, make] of Object.entries(cases)) await t.test(name, async () => isLogo(await find(make()), BLUE))
})

test('files that the file system itself has packed', async t => {
  const short = logo(BLUE)
  const long = icns({ info: Buffer.from('Words that nobody reads. '.repeat(6000)), ic07: png(128, BLUE) })
  const block = inflateSync(packed(LOGO.zlib))
  const stored = mark => part => Buffer.concat([Buffer.from([mark]), part])
  const ways = {
    'zlib, inside': packedFile(short, 3, deflateSync),
    'zlib, in blocks': packedFile(long, 4, part => deflateSync(part)),
    'zlib, but it did not help': packedFile(long, 4, stored(0xff)),
    'lzvn, inside': packedFile(block, 7, () => packed(LOGO.lzvn)),
    'lzvn, in blocks': packedFile(block, 8, () => packed(LOGO.lzvn)),
    'lzvn, but it did not help': packedFile(long, 8, stored(6)),
    'lzfse, inside': packedFile(block, 11, () => packed(LOGO.lzfse)),
    'lzfse, in blocks': packedFile(block, 12, () => packed(LOGO.lzfse)),
    // What stands in the file itself does not count then.
    'in many pieces': { ...packedFile(long, 8, stored(6)), bytes: Buffer.alloc(90_000, 'no logo '), isScattered: true },
  }
  for (const [name, file] of Object.entries(ways)) {
    await t.test(`${name}, on HFS+`, async () => isLogo(await find(hfsPlus(tilesWith(file))), BLUE))
    await t.test(`${name}, on APFS`, async () => isLogo(await find(apfs([{ name: 'Tiles', files: tilesWith(file) }])), BLUE))
  }
})

test('where the volume begins', async t => {
  const volume = hfsPlus(program('Tiles', BLUE))
  const maps = { 'a new map': withNewMap, 'the map of Apple': withAppleMap, 'an old map': withOldMap, 'no map': withoutMap }
  for (const [name, map] of Object.entries(maps)) await t.test(name, async () => isLogo(await find(map(volume).bytes), BLUE))
  await t.test('a list that speaks of the whole disk, and a map on the disk', async () => {
    const { bytes } = withNewMap(volume)
    isLogo(await find(udif({ bytes, parts: [{ name: 'whole disk', first: 0, count: bytes.length / 512 }] })), BLUE)
  })
})

test('the right program', async t => {
  const own = { '.VolumeIcon.icns': logo(GREEN) }
  const installer = { 'Tiles.pkg': Buffer.from('xar!') }
  const links = Object.fromEntries(['Applications', 'Extras', 'Zebra'].map(name => [name, { isLink: true, bytes: Buffer.from('/Applications') }]))
  const cases = {
    'one called like the volume': [{ ...program('Another', RED), ...program('Tiles', BLUE) }, BLUE],
    'one that begins like the volume': [{ ...program('A Reader', RED), ...program('Tiles', BLUE) }, BLUE, 'Tiles 4.2'],
    'not the one that takes it away': [{ ...program('Uninstall Tiles', RED), ...program('Game', BLUE) }, BLUE],
    'nor in another language': [{ ...program('Désinstaller Tiles'.normalize('NFD'), RED), ...within('Tiles 4', program('Game', BLUE)) }, BLUE],
    'nor beside an installer': [{ ...installer, ...program('Tiles Uninstaller', RED), ...own }, GREEN],
    'but when there is nothing else': [{ ...program('App Cleaner & Uninstaller', BLUE), ...own }, BLUE],
    'not a hidden one': [{ ...program('.Tiles', RED), ...own }, GREEN],
    'one folder deeper': [{ 'Read me.txt': Buffer.from('hello'), ...within('Tiles 4', program('Tiles', BLUE)), ...own }, BLUE],
    'at the top rather than deeper': [{ ...within('Extras', program('Tiles', RED)), ...program('Game', BLUE) }, BLUE],
    'beside links to other places': [{ ...links, ...program('Tiles', BLUE) }, BLUE],
    'no program, but the volume has a logo': [{ ...links, ...installer, ...own }, GREEN],
    'a program without a logo': [{ 'Tiles.app/Contents/Info.plist': xmlList({ CFBundleName: 'Tiles' }), ...own }, GREEN],
    'a program that is only a file': [{ 'Tiles.app': Buffer.from('no folder'), ...own }, GREEN],
    'no program and no logo': [installer, null],
    'nothing at all': [{}, null],
  }
  for (const [name, [files, colour, title = 'Tiles']] of Object.entries(cases)) {
    await t.test(name, async () => {
      for (const bytes of [image(files, { name: title }), apple({ name: title, files })]) {
        const found = await find(bytes)
        if (colour) isLogo(found, colour)
        else assert.equal(found, null)
      }
    })
  }
})

test('the right file', async t => {
  // Each program has a larger picture for its documents, which is not the one.
  const large = colour => icns({ info: Buffer.alloc(9000, 1), ic07: png(128, colour) })
  const place = name => `Tiles.app/Contents/Resources/${name}`
  const named = (name, list) => ({ [place('document.icns')]: large(RED), 'Tiles.app/Contents/Info.plist': list, [place(name)]: logo(BLUE) })
  const cases = {
    'named with its ending': named('Λογότυπο.icns', xmlList({ CFBundleIconFile: 'Λογότυπο.icns' })),
    'named without its ending': named('logo & more.icns', xmlList({ CFBundleIconFile: 'logo & more' })),
    'named in other letters': named('Logo.icns', xmlList({ CFBundleIconFile: 'LOGO' })),
    'with accents of their own, as HFS+ writes them': named('Λογότυπο.icns'.normalize('NFD'), xmlList({ CFBundleIconFile: 'Λογότυπο' })),
    'named in a packed list': named('Tile.icns', packedList({ CFBundleName: 'Tiles', CFBundleIconFile: 'Tile' })),
    'named in a packed list, in Greek': named('Λογότυπο.icns', packedList({ CFBundleIconFile: 'Λογότυπο' })),
    'named as a part of its catalog': named('Mark.icns', xmlList({ CFBundleIconName: 'Mark' })),
    'the name leads nowhere': named('AppIcon.icns', xmlList({ CFBundleIconFile: 'gone' })),
    'the name leads out of the folder': named('app.icns', xmlList({ CFBundleIconFile: '../../../../secret' })),
    'the list is broken': named('electron.icns', Buffer.from('<plist><dict><key>CFBundleIconFile</key>')),
    'the largest one': { [place('a.icns')]: logo(RED), [place('b.icns')]: large(BLUE) },
    'the largest one that is whole': { [place('a.icns')]: logo(BLUE), [place('b.icns')]: Buffer.alloc(9000, 'broken') },
    'the named one is packed in a way that nobody knows': { ...named('app.icns', xmlList({ CFBundleIconFile: 'odd' })), [place('odd.icns')]: packedFile(logo(RED), 99, bytes => bytes) },
    'the named one is broken': { ...named('icon.icns', xmlList({ CFBundleIconFile: 'document' })), [place('document.icns')]: Buffer.from('icns and nothing else') },
  }
  for (const [name, files] of Object.entries(cases)) await t.test(name, async () => isLogo(await find(image(files)), BLUE))
})

test('the right picture', async t => {
  const withLogo = pictures => image(tilesWith(icns(pictures)))
  const all = { icp4: png(16, BLUE), ic11: png(32, BLUE), ic07: png(128, BLUE), ic08: png(256, BLUE), ic10: png(1024, BLUE) }
  for (const [size, width] of [[16, 16], [17, 32], [96, 128], [128, 128], [200, 256], [500, 1024], [5000, 1024]]) {
    await t.test(`${size} points wide`, async () => isLogo(await find(withLogo(all), { size }), BLUE, width))
  }
  await t.test('no JPEG 2000', async () => {
    const other = Buffer.from('\0\0\0\x0cjP  \r\n\x87\n and more of it than that', 'latin1')
    isLogo(await find(withLogo({ ic07: other, ic09: png(512, BLUE) })), BLUE, 512)
  })
  await t.test('none that says it is enormous', async () => isLogo(await find(withLogo({ ic07: png(128, RED, 5000), ic08: png(256, BLUE) })), BLUE, 256))

  // Very old programs: four stripes, or four colours in turn, and the upper half of the points cannot be seen.
  const points = (width, valueOf) => Array.from({ length: width * width }, (_, i) => valueOf(i % width, i))
  const channels = (width, stripe = width / 4) =>
    [[1, 200, 3, 4], [5, 6, 200, 8], [9, 10, 11, 200]].map(values => oldChannel(points(width, x => values[Math.floor(x / stripe) % 4])))
  const colours = width => Buffer.concat(channels(width))
  const seen = width => Buffer.from(points(width, (_, i) => (i < (width * width) / 2 ? 0 : 255)))
  const large = { it32: Buffer.concat([Buffer.alloc(4), colours(128)]), t8mk: seen(128) }
  const allInOne = Buffer.concat([Buffer.from('ARGB'), oldChannel(seen(32)), ...channels(32, 1)])
  const isDrawn = (found, width) => {
    assert.deepEqual([found.width, found.height, found.rgba.length], [width, width, width * width * 4])
    assert.deepEqual([...found.rgba.subarray(0, 4)], [1, 5, 9, 0])
    assert.deepEqual([...found.rgba.subarray(-4)], [4, 8, 200, 255])
  }
  const old = {
    'colours of a very old program': [{ is32: colours(16), s8mk: seen(16), ...large }, 128],
    'smaller ones': [{ il32: colours(32), l8mk: seen(32), ih32: colours(48), h8mk: seen(48) }, 48],
    'all four in one': [{ ic04: Buffer.from('nothing'), ic05: allInOne }, 32],
    'colours that are wide enough rather than a small PNG': [{ icp4: png(16, RED), ...large }, 128],
  }
  for (const [name, [pictures, width]] of Object.entries(old)) await t.test(name, async () => isDrawn(await find(withLogo(pictures)), width))
  await t.test('a PNG that is wide enough rather than colours', async () => isLogo(await find(withLogo({ ...large, ic08: png(256, BLUE) })), BLUE, 256))
})

test('property lists', async t => {
  const xml = text => readList(new Uint8Array(Buffer.from(text)))
  await t.test('words with signs in them', () => {
    assert.equal(inList(xml('<plist><dict><key>a</key><string>&lt;1 &amp; 2&gt; &#945;&#x3b2;</string></dict></plist>'), 'a'), '<1 & 2> αβ')
  })
  await t.test('notes do not count', () => {
    assert.equal(inList(xml('<dict><key>a</key><string>yes</string><!-- before: > <key>a</key><string>no</string> --></dict>'), 'a'), 'yes')
  })
  await t.test('empty things', () => {
    const list = xml('<plist><array><string/><dict/><array/><true/><false/><integer>7</integer><string></string></array></plist>')
    assert.deepEqual(list, ['', new Map(), [], true, false, 7, ''])
  })
  await t.test('lists in lists', () => {
    const list = xml('<dict><key>a</key><dict><key>b</key><string>c</string></dict><key>b</key><string>d</string></dict>')
    assert.deepEqual([inList(list, 'a', 'b'), inList(list, 'b'), inList(list, 'b', 'a'), inList(list, 'x', 'y')], ['c', 'd', undefined, undefined])
  })
  await t.test('names that mean something to the language', () => {
    const list = xml('<dict><key>__proto__</key><string>x</string><constructor>1</constructor></dict>')
    assert.deepEqual([inList(list, '__proto__'), inList(list, 'toString'), {}.x], ['x', undefined, undefined])
  })
  await t.test('far too deep', () => assert.throws(() => xml('<array>'.repeat(1000))))
  await t.test('far too long', () => assert.throws(() => xml(`<array>${'<true/>'.repeat(200_000)}</array>`)))
  await t.test('a packed list that contains itself', () => {
    // A list of two values, and both of them are that list again.
    const list = Buffer.concat([Buffer.from('bplist00'), Buffer.from([0xa2, 0, 0, 8]), Buffer.alloc(32)])
    list.set([1, 1], 12 + 6)
    list.set([1], 12 + 15)
    list.set([11], 12 + 31)
    assert.throws(() => readList(new Uint8Array(list)))
  })
})

test('what is no disk image, or not all of one', async t => {
  const whole = image(program('Tiles', BLUE))
  const cases = {
    nothing: Buffer.alloc(0),
    'one byte': Buffer.from('x'),
    zeros: Buffer.alloc(3_000_000),
    text: Buffer.from('This is no disk image. '.repeat(1000)),
    'another kind of file': Buffer.concat([png(128, BLUE), Buffer.alloc(5000)]),
    'an encrypted one': Buffer.concat([Buffer.from('encrcdsa'), Buffer.from([0, 0, 0, 2]), Buffer.alloc(20_000, 0x5a)]),
    'only the first half': whole.subarray(0, whole.length / 2),
    'without the first half': whole.subarray(whole.length / 2),
    'only the end': whole.subarray(-512),
  }
  for (const [name, bytes] of Object.entries(cases)) await t.test(name, async () => assert.equal(await find(bytes), null))
  await t.test('a file that cannot be read', async () => {
    assert.equal(await logoOfDiskImage({ size: 10_000, read: () => Promise.reject(new Error('gone')) }), null)
  })
})

test('what wants to do harm', { timeout: 30_000 }, async t => {
  const isQuick = (name, make, colour = null) =>
    t.test(name, async () => {
      const bytes = make()
      const start = performance.now()
      const found = await find(bytes)
      const ms = Math.round(performance.now() - start)
      if (colour) isLogo(found, colour)
      else assert.equal(found, null)
      assert.ok(ms < 3000, `it took ${ms} ms`)
    })
  const disk = withNewMap(hfsPlus(program('Tiles', BLUE)))
  const zlib = pack => ({ kind: PACKERS.zlib.kind, pack })
  await isQuick(
    'chunks that become a thousand times as large as they say',
    () => udif(disk, { packerOf: part => zlib(() => deflateSync(Buffer.concat([part, Buffer.alloc(30_000_000)]))), chunkSize: disk.bytes.length }),
    BLUE,
  )
  await isQuick('chunks that never become as large as they say', () => udif(disk, { packerOf: () => zlib(() => deflateSync(Buffer.alloc(100))) }))
  await isQuick('a chunk that says it is larger than any disk', () => {
    const bytes = udif(disk)
    // The size stands in the first table, in its second line. Its letters are written over by as many others.
    const from = bytes.indexOf('<data>\n') + 7
    const to = bytes.indexOf('\n</data>')
    const table = packed(bytes.toString('latin1', from, to))
    table.writeUInt32BE(0x7fffffff, 204 + 40 + 16)
    bytes.write(table.toString('base64').replace(/.{60}/g, '$&\n'), from)
    return bytes
  })
  await isQuick('a tree that goes in a circle, on HFS+', () => {
    const volume = hfsPlus(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`file ${i}`, Buffer.from('x')])))
    // Every leaf leads to the second node of the catalog.
    for (let at = 0; at < volume.length; at += 4096) if (volume.readInt8(at + 8) === -1 && volume.readUInt8(at + 9) === 1) volume.writeUInt32BE(2, at)
    return volume
  })
  await isQuick('a tree that goes in a circle, on APFS', () => {
    const container = apfs([{ name: 'Tiles', files: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`file ${i}`, Buffer.from('x')])) }])
    const isAboveLeaves = at => container.readUInt32LE(at + 28) === 14 && container.readUInt16LE(at + 34) > 0
    // All lines of these nodes lead to the same node.
    for (let at = 0; at < container.length; at += 4096) {
      if (!isAboveLeaves(at)) continue
      const first = container.readUInt16LE(at + 60)
      for (let i = 0; i < container.readUInt32LE(at + 36); i++) container.writeUInt16LE(first, at + 60 + i * 8)
    }
    return container
  })
  await isQuick('lists of numbers that are as long as books', () => {
    const count = 61_000
    const longest = Buffer.concat([Buffer.from([0x1f]), Buffer.alloc(2 ** 15, 7)])
    // One list that names the same number again and again.
    const names = Buffer.concat([Buffer.from([0xaf, 0x12, 0, 0, count >> 8, count & 255]), Buffer.alloc(count, 1)])
    const places = Buffer.alloc(8)
    places.writeUInt32BE(8, 0)
    places.writeUInt32BE(8 + names.length, 4)
    const foot = Buffer.alloc(32)
    foot.writeUInt16BE(0x0401, 6)
    foot.writeUInt32BE(2, 12)
    foot.writeUInt32BE(8 + names.length + longest.length, 28)
    const list = Buffer.concat([Buffer.from('bplist00'), names, longest, places, foot])
    return image(Object.fromEntries(['A', 'B', 'C', 'D'].map(name => [`${name}.app/Contents/Info.plist`, list])))
  })
  await t.test('blocks of LZFSE with nothing in them', () => {
    assert.throws(() => [...unpackLzfse(new Uint8Array(Buffer.from('bvx-\0\0\0\0bvx$', 'latin1')), new Uint8Array(9))])
  })
  await t.test('very many chunks of bzip2, none of them to its end', () => {
    const chunk = new Uint8Array(Buffer.concat([packed(LOGO.bzip2), packed(LOGO.bzip2)]))
    const before = process.memoryUsage().arrayBuffers
    const all = Array.from({ length: 400 }, () => {
      const out = new Uint8Array(8192)
      const steps = unpackBzip2(chunk, out)
      steps.next()
      return { out, steps }
    })
    const megabytes = (process.memoryUsage().arrayBuffers - before) / 2 ** 20
    assert.ok(megabytes < 50, `they take ${Math.round(megabytes)} MB`)
    // They share the place for their blocks, and none of them may disturb another one.
    for (const { steps } of all) steps.next()
    const block = inflateSync(packed(LOGO.zlib))
    assert.ok(all.every(({ out }) => Buffer.concat([block, block]).equals(out)))
  })
  await isQuick('a logo with endless empty pictures', () => image(tilesWith(Buffer.concat([Buffer.from('icns\0\x10\0\0'), Buffer.alloc(800_000, 'ic07\0\0\0\x08')]))))
})

test('changed bytes', { timeout: 60_000 }, async () => {
  const other = { 'Tiles.app/Contents/Resources/other.icns': packedFile(logo(GREEN), 4, part => deflateSync(part)) }
  const files = { ...program('Tiles', BLUE), ...program('Another', RED), ...other }
  const disks = [withNewMap(hfsPlus(files)), withNewMap(apfs([{ name: 'Tiles', files }]), 'Apple_APFS')]
  let number = 1
  const next = most => {
    number = (Math.imul(number, 1103515245) + 12345) >>> 0
    return (number >>> 8) % most
  }
  const change = bytes => {
    const changed = Buffer.from(bytes)
    for (let count = 1 + next(12); count > 0; count--) changed[next(changed.length)] = next(4) ? next(256) : next(2) * 255
    return changed
  }
  let slowest = 0
  for (let round = 0; round < 400; round++) {
    const disk = disks[round % 2]
    // Half of the time what is packed changes, half of the time what was packed.
    const bytes = round % 4 < 2 ? change(udif(disk)) : udif({ ...disk, bytes: change(disk.bytes) })
    const start = performance.now()
    const found = await find(bytes)
    slowest = Math.max(slowest, performance.now() - start)
    assert.ok(found === null || found.type === 'image/png' || found.rgba, `round ${round}`)
  }
  assert.ok(slowest < 3000, `the slowest one took ${Math.round(slowest)} ms`)
})
