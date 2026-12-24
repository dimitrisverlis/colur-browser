// The cover inside a file of sound (inside/cover.mjs). The files are put together here as other programs write them, also
// wrongly. Needs no browser. TURNS=100000 node --test tests/cover.test.mjs breaks more of them than usual.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { coverOfSound } from '../overlay/browser/components/custom/content/inside/cover.mjs'

const KB = 1024
const MB = 1024 * KB
const GB = 1024 * MB

/* ---- Bytes */

/** Words, lists of numbers and other bytes, one behind the other. */
const bytes = (...parts) => Buffer.concat(parts.map(part => Buffer.from(part, 'latin1')))
const big = (value, length = 4) => Buffer.from(Array.from({ length }, (_, at) => Math.floor(value / 256 ** (length - 1 - at)) % 256))
const little = (value, length = 4) => big(value, length).reverse()
const seven = value => [21, 14, 7, 0].map(bits => (value >> bits) & 127)
const wide = words => Buffer.from(words, 'utf16le')
const many = (times, content) => Buffer.alloc(times * content.length, content)

/** The same numbers in each run, so that what went wrong can be looked at again. */
function dice(seed) {
  let state = seed
  return below => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * below)
  }
}

/** Only the beginnings of pictures. Behind them stands what makes trouble: many 255, and often a 0 or an E0 after them. */
function picture(start, length = 3000) {
  const roll = dice(length)
  return bytes(start, Array.from({ length }, () => [255, 0, 0xe0, roll(256)][roll(4)]))
}
const JPEG = picture('\xff\xd8\xff\xe0\0\x10JFIF\0')
const PNG = picture('\x89PNG\r\n\x1a\n')
const GIF = picture('GIF89a')
const WEBP = picture('RIFF\x10\x20\0\0WEBPVP8 ')
const KINDS = { 'image/jpeg': JPEG, 'image/png': PNG, 'image/gif': GIF, 'image/webp': WEBP }
const SOUND = bytes('\xff\xfb\x90\x64', Buffer.alloc(2500, 'la la la '))

/** A file of any size that is mostly nothing. `pieces` says what stands where, and `reads` what was read of it. */
function sparse(size, pieces) {
  const reads = []
  return {
    size,
    reads,
    async read(at, length) {
      reads.push([at, length])
      if (!(at >= 0 && length > 0 && at + length <= size)) reads.outside = true
      const found = new Uint8Array(Math.max(0, Math.min(length, size - at)))
      for (const [start, content] of pieces) {
        const from = Math.max(at, start)
        const to = Math.min(at + found.length, start + content.length)
        if (from < to) found.set(content.subarray(from - start, to - start), from - at)
      }
      return found
    },
  }
}
const file = (...parts) => {
  const content = bytes(...parts)
  return sparse(content.length, [[0, content]])
}

/** Which of the known pictures came out, or what else did. */
async function cover(source) {
  const found = await coverOfSound(source)
  assert.ok(!source.reads.outside, 'it never asks for what is not in the file')
  if (!found) return found
  assert.equal(found.bytes.buffer.byteLength, found.bytes.length, 'it can be handed over as it is')
  const [type] = Object.entries(KINDS).find(([, picture]) => !Buffer.compare(picture, found.bytes)) ?? [`${found.bytes.length} other bytes`]
  assert.equal(found.type, type)
  return type
}
const coverOf = (...parts) => cover(file(...parts))

/* ---- ID3 */

/** A 0 behind each 255 that could be taken for sound, and behind each that had one already. */
const stuffed = content => Buffer.from(Array.from(content).flatMap((byte, at) => (byte === 255 && !(content[at + 1] > 0 && content[at + 1] < 0xe0) ? [255, 0] : [byte])))

const frame = (name, content, { marks = 0, length = big(content.length, name.length) } = {}) => bytes(name, length, name.length === 3 ? [] : [0, marks], content)
const frame4 = (name, content, { marks = 0, length = seven(content.length) } = {}) => frame(name, content, { marks, length })

/** What stands in a frame with a picture. `words` are the description, with their end. */
const shown = (picture, { role = 3, writing = 0, kind = 'image/png\0', words = 'A cover\0' } = {}) => bytes([writing], kind, [role], words, picture)
const old = (picture, more) => shown(picture, { kind: 'PNG', ...more })

const id3 = (version, frames, { marks = 0, rest = Buffer.alloc(200) } = {}) => {
  const inside = bytes(...frames, rest)
  return bytes('ID3', [version, 0, marks], seven(inside.length), inside)
}

const TITLE = { 2: frame('TT2', '\0A song'), 3: frame('TIT2', '\0A song'), 4: frame4('TIT2', '\x03A song') }

test('ID3: every version, with every kind of picture', async () => {
  for (const [type, picture] of Object.entries(KINDS)) {
    assert.equal(await coverOf(id3(2, [TITLE[2], frame('PIC', old(picture))]), SOUND), type)
    assert.equal(await coverOf(id3(3, [TITLE[3], frame('APIC', shown(picture))]), SOUND), type)
    assert.equal(await coverOf(id3(4, [TITLE[4], frame4('APIC', shown(picture))]), SOUND), type)
  }
  assert.equal(await coverOf(id3(3, [TITLE[3]]), SOUND), null)
  assert.equal(await coverOf(id3(3, [frame('APIC', shown('https://example.org/cover.jpg', { kind: '-->\0' }))]), SOUND), null)
  assert.equal(await coverOf(id3(5, [frame('APIC', shown(JPEG))]), SOUND), null)
  assert.equal(await coverOf(id3(2, [frame('PIC', old(JPEG))], { marks: 0x40 }), SOUND), null)
  assert.equal(await coverOf(SOUND), null)
})

test('ID3: descriptions in every way of writing, also when they do not end as they should', async () => {
  const ways = {
    latin: { writing: 0, words: 'The c\xf4ver\0' },
    'nothing at all': { writing: 0, words: '\0' },
    'UTF-8': { writing: 3, words: '\xce\x95\xce\xbe\xcf\x8e\0' },
    'UTF-16 with its mark': { writing: 1, words: bytes('\xff\xfe', wide('Εξώφυλλο\0')) },
    'UTF-16 with its mark, turned around': { writing: 1, words: bytes('\xfe\xff', wide('Εξώφυλλο\0').swap16()) },
    'UTF-16 without a mark': { writing: 2, words: wide('Εξώφυλλο\0').swap16() },
    'letters of which one half is 0': { writing: 1, words: bytes('\xff\xfe', wide('ĀȀĀ\0')) },
    'UTF-16 with nothing in it': { writing: 1, words: '\0\0' },
    'UTF-16 with only one 0 at the end': { writing: 1, words: '\0' },
    'UTF-16 that says it is latin': { writing: 0, words: '\xff\xfe\0\0' },
    'a 0 too many': { writing: 0, words: 'A cover\0\0' },
  }
  for (const [way, how] of Object.entries(ways)) {
    assert.equal(await coverOf(id3(3, [frame('APIC', shown(JPEG, how))]), SOUND), 'image/jpeg', way)
    assert.equal(await coverOf(id3(2, [frame('PIC', old(PNG, how))]), SOUND), 'image/png', way)
  }
})

test('the front of the cover comes before all others, and of those the first', async () => {
  const [back, front, artist] = [shown(PNG, { role: 4 }), shown(JPEG, { role: 3 }), shown(GIF, { role: 8 })]
  const mp3 = (...pictures) => coverOf(id3(3, pictures.map(one => frame('APIC', one))), SOUND)
  assert.equal(await mp3(back, front, artist), 'image/jpeg')
  assert.equal(await mp3(artist, back), 'image/gif')
  assert.equal(await mp3(back, shown('no picture', { role: 3 })), 'image/png')
  assert.equal(await mp3(shown('no picture', { role: 3 }), back), 'image/png')
})

test('ID3: lengths in the way of another version', async () => {
  const long = shown(JPEG)
  assert.equal(await coverOf(id3(4, [TITLE[4], frame4('PRIV', Buffer.alloc(700, 'x')), frame4('APIC', long)]), SOUND), 'image/jpeg')
  // As iTunes wrote version 4 for years.
  const wrong = [frame('TIT2', '\x03A song'), frame('PRIV', Buffer.alloc(700, 'x')), frame('APIC', long)]
  assert.equal(await coverOf(id3(4, wrong), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, wrong, { rest: '' }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [frame('APIC', shown(JPEG, { role: 0 })), frame('APIC', shown(PNG))]), SOUND), 'image/png')
  assert.equal(await coverOf(id3(3, [frame4('PRIV', Buffer.alloc(700, 'x')), frame4('APIC', long)]), SOUND), 'image/jpeg')
  // This length can be read in both ways. The wrong one leads into the middle of the picture, where only zeros stand.
  const empty = bytes(JPEG.subarray(0, 20), Buffer.alloc(3065))
  assert.equal(shown(empty).length, 0x0c21)
  const found = await coverOfSound(file(id3(4, [frame('APIC', shown(empty)), frame('PRIV', Buffer.alloc(300, 'x'))])))
  assert.equal(found.bytes.length, empty.length)
  // A name of version 2 in version 3, also by iTunes.
  assert.equal(await coverOf(id3(3, [frame('TS2\0', '\0Song, A'), frame('APIC', long)]), SOUND), 'image/jpeg')
})

test('ID3: zeros that were stuffed in', async () => {
  assert.ok(stuffed(shown(JPEG)).length > shown(JPEG).length + 500)
  const whole = (version, ...frames) => {
    const inside = stuffed(bytes(...frames, Buffer.alloc(200)))
    return bytes('ID3', [version, 0, 0x80], seven(inside.length), inside)
  }
  assert.equal(await coverOf(whole(2, TITLE[2], frame('PIC', old(JPEG))), SOUND), 'image/jpeg')
  assert.equal(await coverOf(whole(3, TITLE[3], frame('APIC', shown(JPEG))), SOUND), 'image/jpeg')
  assert.equal(await coverOf(whole(3, frame('TIT2', bytes('\x01\xff\xfe', wide('A song\0'))), frame('APIC', shown(JPEG))), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [TITLE[4], frame4('APIC', stuffed(shown(JPEG)), { marks: 0x02 })]), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [TITLE[4], frame4('APIC', stuffed(shown(JPEG)))], { marks: 0x80 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [frame4('APIC', bytes(seven(shown(JPEG).length), stuffed(shown(JPEG))), { marks: 0x03 })]), SOUND), 'image/jpeg')
  // Some only say so.
  assert.equal(await coverOf(id3(3, [TITLE[3], frame('APIC', shown(JPEG))], { marks: 0x80 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [TITLE[4], frame4('APIC', shown(JPEG), { marks: 0x02 })], { marks: 0x80 }), SOUND), 'image/jpeg')
})

test('ID3: something more before the frames, and at the end', async () => {
  const [three, four] = [frame('APIC', shown(JPEG)), frame4('APIC', shown(JPEG))]
  assert.equal(await coverOf(id3(3, [big(6), [0, 0], big(200), three], { marks: 0x40 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(3, [big(10), [128, 0], big(200), 'crc!', three], { marks: 0x40 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [seven(6), [1, 0], four], { marks: 0x40 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [seven(12), [1, 0x20, 5, 1, 2, 3, 4, 5], four], { marks: 0x40 }), SOUND), 'image/jpeg')
  // It says so and is not there.
  assert.equal(await coverOf(id3(3, [three], { marks: 0x40 }), SOUND), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [four], { marks: 0x40 }), SOUND), 'image/jpeg')
  // Two tags, the first with a footer.
  const footer = bytes('3DI', [4, 0, 0x10], seven(TITLE[4].length))
  assert.equal(await coverOf(id3(4, [TITLE[4]], { marks: 0x10, rest: '' }), footer, id3(3, [three]), SOUND), 'image/jpeg')
})

test('ID3: frames that are packed, grouped, measured or locked', async () => {
  const content = shown(JPEG)
  const three = (marks, ...parts) => coverOf(id3(3, [TITLE[3], frame('APIC', bytes(...parts), { marks })]), SOUND)
  const four = (marks, ...parts) => coverOf(id3(4, [TITLE[4], frame4('APIC', bytes(...parts), { marks })]), SOUND)
  assert.equal(await three(0x80, big(content.length), deflateSync(content)), 'image/jpeg')
  assert.equal(await three(0x20, 'G', content), 'image/jpeg')
  assert.equal(await three(0xa0, big(content.length), 'G', deflateSync(content)), 'image/jpeg')
  assert.equal(await three(0x40, 'K', content), null)
  assert.equal(await four(0x09, seven(content.length), deflateSync(content)), 'image/jpeg')
  assert.equal(await four(0x0b, seven(content.length), stuffed(deflateSync(content))), 'image/jpeg')
  assert.equal(await four(0x01, seven(content.length), content), 'image/jpeg')
  assert.equal(await four(0x41, 'G', seven(content.length), content), 'image/jpeg')
  assert.equal(await four(0x04, 'K', content), null)
  // Broken in the middle, and too early at the end.
  assert.equal(await three(0x80, big(content.length), deflateSync(content).fill(7, 100, 200)), null)
  assert.equal(await three(0x80, big(content.length), deflateSync(content).subarray(0, 500)), null)
})

/* ---- FLAC */

const block = (kind, content, isLast = false) => bytes([kind + (isLast ? 128 : 0)], big(content.length, 3), content)
const flacPicture = (picture, { role = 3, words = 'A cover' } = {}) => bytes(big(role), big(9), 'image/png', big(words.length), words, big(500), big(500), big(24), big(0), big(picture.length), picture)
const comments = (...lines) => bytes(little(7), 'a maker', little(lines.length), ...lines.flatMap(line => [little(line.length), line]))
const pictureLine = (picture, more) => `METADATA_BLOCK_PICTURE=${flacPicture(picture, more).toString('base64')}`
const flac = (...blocks) => bytes('fLaC', block(0, Buffer.alloc(34, 1)), ...blocks, block(1, Buffer.alloc(300), true), SOUND)

test('FLAC: its own pictures, and those of a tag in front of it', async () => {
  const [front, back] = [block(6, flacPicture(JPEG)), block(6, flacPicture(PNG, { role: 4 }))]
  const words = block(4, comments('TITLE=A song', 'ARTIST=Somebody'))
  assert.equal(await coverOf(flac(words, back, front)), 'image/jpeg')
  assert.equal(await coverOf(flac(words, back)), 'image/png')
  assert.equal(await coverOf(flac(words)), null)
  assert.equal(await coverOf(flac(block(6, flacPicture(JPEG).fill(255, 4, 8)), back)), 'image/png')
  assert.equal(await coverOf(flac(block(4, comments('TITLE=A song', pictureLine(JPEG))))), 'image/jpeg')
  assert.equal(await coverOf(id3(3, [TITLE[3]]), flac(front)), 'image/jpeg')
  assert.equal(await coverOf(id3(4, [frame4('APIC', shown(GIF))]), flac(front)), 'image/gif')
  assert.equal(await coverOf(id3(4, [frame4('APIC', shown(GIF, { role: 0 }))]), flac(back, front)), 'image/jpeg')
})

/* ---- MP4 */

const box = (name, ...content) => bytes(big(8 + bytes(...content).length), name, ...content)
const longBox = (name, ...content) => bytes(big(1), name, big(16 + bytes(...content).length, 8), ...content)
const data = picture => box('data', big(13), big(0), picture)
const covers = (...pictures) => box('covr', ...pictures.map(data))
const list = (...items) => box('ilst', box('\xa9nam', box('data', big(1), big(0), 'A song')), ...items, box('free', Buffer.alloc(20)))
const moov = (...items) => box('moov', box('mvhd', Buffer.alloc(100)), box('trak', box('udta', 'nothing')), box('udta', box('meta', big(0), box('hdlr', Buffer.alloc(25)), list(...items)), big(0)))
const ftyp = box('ftyp', 'M4A ', big(0), 'M4A mp42isom')

test('MP4: from box to box, wherever they stand', async () => {
  const sound = box('mdat', SOUND)
  assert.equal(await coverOf(ftyp, moov(covers(JPEG)), box('free', Buffer.alloc(50)), sound), 'image/jpeg')
  assert.equal(await coverOf(ftyp, sound, moov(covers(PNG))), 'image/png')
  assert.equal(await coverOf(ftyp, longBox('mdat', SOUND), moov(covers(PNG))), 'image/png')
  assert.equal(await coverOf(ftyp, longBox('free', SOUND), longBox('moov', longBox('udta', longBox('meta', big(0), longBox('ilst', longBox('covr', longBox('data', big(13), big(0), JPEG))))))), 'image/jpeg')
  assert.equal(await coverOf(moov(covers(JPEG)), sound), 'image/jpeg')
  assert.equal(await coverOf(ftyp, sound, moov()), null)
  assert.equal(await coverOf(ftyp, sound), null)
  // The last box can go on to the end, and QuickTime writes «meta» without the four bytes.
  const open = moov(covers(JPEG)).fill(0, 0, 4)
  assert.equal(await coverOf(ftyp, sound, open), 'image/jpeg')
  assert.equal(await coverOf(ftyp, box('moov', box('udta', box('meta', box('hdlr', Buffer.alloc(25)), list(covers(GIF)))))), 'image/gif')
})

test('MP4: of several pictures the first that is one', async () => {
  assert.equal(await coverOf(ftyp, moov(covers(PNG, JPEG))), 'image/png')
  assert.equal(await coverOf(ftyp, moov(covers('', 'BM no such picture', JPEG))), 'image/jpeg')
  assert.equal(await coverOf(ftyp, moov(covers(), covers(GIF))), 'image/gif')
})

test('MP4: nobody looks into the sound, and only a little is read of 10 GB', async () => {
  const start = bytes(ftyp, big(1), 'mdat', big(10 * GB, 8))
  const end = moov(covers(JPEG))
  const place = ftyp.length + 10 * GB
  const film = sparse(place + end.length, [[0, start], [place, end]])
  assert.equal(await cover(film), 'image/jpeg')
  assert.deepEqual(film.reads.filter(([at, length]) => at + length > start.length && at < place), [])
  assert.ok(film.reads.length < 20, `${film.reads.length} times`)
  assert.ok(film.reads.reduce((sum, [, length]) => sum + length, 0) < 3 * end.length)
})

/* ---- Ogg */

const lacesOf = ({ length }) => [...Array(Math.floor(length / 255)).fill(255), length % 255]
const page = (stream, laces, content, marks = 0) => bytes('OggS', [0, marks], big(0, 8), little(stream), little(0), 'crc!', [laces.length], laces, content)

/** The pages of one stream. The first packet has one for itself, and `most` is how many laces the others may have. */
function pages(stream, [first, ...others], most = 255) {
  const laces = others.flatMap(lacesOf)
  const content = bytes(...others)
  const all = [page(stream, lacesOf(first), first, 2)]
  let place = 0
  for (let at = 0; at < laces.length; at += most) {
    const some = laces.slice(at, at + most)
    const length = some.reduce((sum, lace) => sum + lace, 0)
    all.push(page(stream, some, content.subarray(place, place + length)))
    place += length
  }
  return all
}
const vorbis = (...lines) => [bytes('\x01vorbis', Buffer.alloc(23)), bytes('\x03vorbis', comments(...lines), [1]), bytes('\x05vorbis', Buffer.alloc(900, 'setup')), SOUND]
const opus = (...lines) => [bytes('OpusHead', Buffer.alloc(11)), bytes('OpusTags', comments(...lines)), SOUND]

test('Ogg: a picture in letters, over as many pages as it needs', async () => {
  for (const sound of [vorbis, opus]) {
    for (const most of [1, 3, 16, 255]) assert.equal(await coverOf(...pages(7, sound('TITLE=A song', pictureLine(JPEG)), most)), 'image/jpeg')
    assert.equal(await coverOf(...pages(7, sound(pictureLine(PNG, { role: 0 }), 'TITLE=A song', pictureLine(GIF, { role: 3 })))), 'image/gif')
    assert.equal(await coverOf(...pages(7, sound('TITLE=A song'))), null)
    assert.equal(await coverOf(...pages(7, sound())), null)
  }
  const line = pictureLine(JPEG)
  assert.equal(await coverOf(...pages(7, opus(line.replace(/^[A-Z_]+/, name => name.toLowerCase())))), 'image/jpeg')
  assert.equal(await coverOf(...pages(7, opus(line.replace(/=+$/, '')))), 'image/jpeg')
  assert.equal(await coverOf(...pages(7, opus(line.replace(/(?<==.*)(.{76})/g, '$1\r\n')))), 'image/jpeg')
  assert.equal(await coverOf(...pages(7, opus('METADATA_BLOCK_PICTURE=', 'METADATA_BLOCK_PICTURE=?', pictureLine(PNG)))), 'image/png')
})

test('Ogg: a film, where pages of the pictures stand between those of the sound', async () => {
  const [filmStart, ...film] = pages(1, [bytes('\x80theora', Buffer.alloc(35)), Buffer.alloc(9000, 'film')], 5)
  const [soundStart, ...sound] = pages(2, vorbis(pictureLine(JPEG)), 5)
  const mixed = sound.flatMap((one, at) => [film[at] ?? '', one])
  assert.equal(await coverOf(filmStart, soundStart, ...mixed), 'image/jpeg')
  assert.equal(await coverOf(filmStart, ...film), null)
})

/* ---- WAV and AIFF */

const chunk = (number, name, content, padding = [0]) => bytes(name, number(content.length), content, content.length % 2 ? padding : [])
const wav = (...chunks) => bytes('RIFF', little(4 + bytes(...chunks).length), 'WAVE', ...chunks)
const aiff = (...chunks) => bytes('FORM', big(4 + bytes(...chunks).length), 'AIFF', ...chunks)
const tag = id3(3, [TITLE[3], frame('APIC', shown(JPEG))])

test('WAV and AIFF: a whole tag in a chunk', async () => {
  const format = chunk(little, 'fmt ', Buffer.alloc(16))
  for (const name of ['id3 ', 'ID3 ']) {
    assert.equal(await coverOf(wav(format, chunk(little, 'data', SOUND), chunk(little, name, tag))), 'image/jpeg')
    assert.equal(await coverOf(wav(format, chunk(little, name, tag), chunk(little, 'data', SOUND))), 'image/jpeg')
    assert.equal(await coverOf(aiff(chunk(big, 'COMM', Buffer.alloc(18)), chunk(big, 'SSND', SOUND), chunk(big, name, tag))), 'image/jpeg')
  }
  assert.equal(await coverOf(wav(format, chunk(little, 'data', SOUND))), null)
  assert.equal(await coverOf(wav(format, chunk(little, 'id3 ', 'ID3'), chunk(little, 'id3 ', tag))), 'image/jpeg')
  const odd = bytes(SOUND, '!')
  assert.equal(odd.length % 2, 1)
  for (const padding of [[0], [7], []]) assert.equal(await coverOf(wav(format, chunk(little, 'data', odd, padding), chunk(little, 'id3 ', tag))), 'image/jpeg', `padding ${padding}`)
})

test('WAV: with more than 4 GB its length stands elsewhere', async () => {
  const sizes = chunk(little, 'ds64', bytes(little(6 * GB, 8), little(5 * GB, 8), little(0, 8), little(0)))
  const start = bytes('RF64', little(0xffffffff), 'WAVE', sizes, chunk(little, 'fmt ', Buffer.alloc(16)), 'data', little(0xffffffff))
  const end = chunk(little, 'id3 ', tag)
  const place = start.length + 5 * GB
  assert.equal(await cover(sparse(place + end.length, [[0, start], [place, end]])), 'image/jpeg')
})

/* ---- WMA */

/** The first three numbers of such a name are turned around in the file. */
const guid = name => {
  const [one, two, three, ...rest] = name.split('-').map(part => Buffer.from(part, 'hex'))
  return bytes(one.reverse(), two.reverse(), three.reverse(), ...rest)
}
const object = (name, ...content) => bytes(guid(name), little(24 + bytes(...content).length, 8), ...content)
const value = (picture, role = 3) => bytes([role], little(picture.length), wide('image/png\0'), wide('A cover\0'), picture)
const shortLines = (...lines) =>
  object('D2D0A440-E307-11D2-97F0-00A0C95EA850', little(lines.length, 2), ...lines.flatMap(([name, value]) => [little(wide(name).length, 2), wide(name), little(1, 2), little(value.length, 2), value]))
const library = (...lines) =>
  object(
    '44231C94-9498-49D1-A141-1D134E457054',
    little(lines.length, 2),
    ...lines.flatMap(([name, value]) => [little(0, 2), little(0, 2), little(wide(name).length, 2), little(1, 2), little(value.length), wide(name), value]),
  )
const wma = (...objects) => {
  const more = object('5FBF03B5-A92E-11CF-8EE3-00C00C205365', guid('ABD3D211-A9BA-11CF-8EE6-00C00C205365'), little(6, 2), little(bytes(...objects.slice(1)).length), ...objects.slice(1))
  const properties = object('8CABDCA1-A947-11CF-8EE4-00C00C205365', Buffer.alloc(80))
  return bytes(object('75B22630-668E-11CF-A6D9-00AA0062CE6C', little(3), [1, 2], properties, more, objects[0]), object('75B22636-668E-11CF-A6D9-00AA0062CE6C', SOUND))
}

test('WMA: small pictures stand in the list, others in the library', async () => {
  const title = ['WM/AlbumTitle\0', wide('An album\0')]
  assert.equal(await coverOf(wma(shortLines(title, ['WM/Picture\0', value(JPEG)]))), 'image/jpeg')
  assert.equal(await coverOf(wma(shortLines(title), library(title, ['WM/Picture\0', value(PNG)]))), 'image/png')
  assert.equal(await coverOf(wma(shortLines(['WM/Picture\0', value(GIF, 4)]), library(['WM/Picture', value(PNG, 0)], ['WM/Picture', value(JPEG)]))), 'image/jpeg')
  assert.equal(await coverOf(wma(shortLines(title, ['ID3\0', tag]))), 'image/jpeg')
  assert.equal(await coverOf(wma(shortLines(title), library(title))), null)
})

/* ---- What is too much, and what is nothing */

test('a picture may have 8 MB and not more', async () => {
  const [fits, tooLarge] = [8 * MB, 8 * MB + 1].map(size => Buffer.alloc(size, JPEG.subarray(0, 20)))
  const ways = {
    ID3: picture => bytes(id3(4, [frame4('APIC', shown(picture))]), SOUND),
    FLAC: picture => flac(block(6, flacPicture(picture))),
    MP4: picture => bytes(ftyp, moov(covers(picture))),
    Ogg: picture => bytes(...pages(1, opus(pictureLine(picture)), 16)),
    WAV: picture => wav(chunk(little, 'id3 ', id3(3, [frame('APIC', shown(picture))]))),
    WMA: picture => wma(shortLines(), library(['WM/Picture\0', value(picture)])),
    packed: picture => id3(3, [frame('APIC', bytes(big(0), deflateSync(shown(picture))), { marks: 0x80 })]),
  }
  for (const [way, make] of Object.entries(ways)) {
    assert.equal((await coverOfSound(file(make(fits))))?.bytes.length, fits.length, way)
    assert.equal(await coverOfSound(file(make(tooLarge))), null, way)
  }
  // Another one that is smaller will do.
  assert.equal(await coverOf(flac(block(6, flacPicture(tooLarge)), block(6, flacPicture(PNG, { role: 0 })))), 'image/png')
})

test('a tag is not read further than 16 MB', async () => {
  const picture = frame('APIC', shown(JPEG))
  const lyrics = `LYRICS=${'la '.repeat(6 * MB)}`
  // Behind a tag another one can follow, so there somebody looks again.
  const long = marks => bytes('ID3', [3, 0, marks], seven(250 * MB))
  const isInside = ([at]) => at < 250 * MB
  const ways = {
    'behind a long frame': [null, long(0), frame('PRIV', Buffer.alloc(17 * MB)), picture],
    'in front of it': ['image/jpeg', long(0), picture, frame('PRIV', Buffer.alloc(17 * MB)), picture],
    'when it is read as a whole': ['image/jpeg', long(0x80), picture],
    'on pages, in front of the rest': ['image/jpeg', ...pages(1, opus(pictureLine(JPEG), lyrics))],
    'on pages, behind the rest': [null, ...pages(1, opus(lyrics, pictureLine(JPEG)))],
    'in FLAC': [null, 'fLaC', block(1, Buffer.alloc(9 * MB)), block(1, Buffer.alloc(9 * MB)), block(6, flacPicture(JPEG), true)],
  }
  for (const [way, [wanted, ...parts]] of Object.entries(ways)) {
    const source = sparse(300 * MB, [[0, bytes(...parts)]])
    assert.equal(await cover(source), wanted, way)
    assert.deepEqual(source.reads.filter(isInside).filter(([at, length]) => at + length > 16 * MB + 10), [], way)
  }
})

/** How often and how much was read, and how long it took. */
async function cost(source) {
  const start = performance.now()
  const found = await coverOfSound(source)
  const ms = performance.now() - start
  return { found, ms, times: source.reads.length, bytes: source.reads.reduce((sum, [, length]) => sum + length, 0), isInside: !source.reads.outside }
}
const isGood = ({ times, bytes, ms, isInside }) => times <= 1000 && bytes <= 32 * MB && ms < 5000 && isInside

test('files that were made to keep somebody busy end soon', async () => {
  // 256 MB of nothing take a quarter of a MB when they are packed.
  const bomb = frame('APIC', bytes(big(1), deflateSync(Buffer.alloc(256 * MB))), { marks: 0x80 })
  const small = bytes(TITLE[3], frame('APIC', shown('no picture')))
  const evil = {
    'packed nothing': file(id3(3, [many(40, bomb)])),
    'a million frames': file(id3(3, [many(1_000_000, frame('TIT2', '\0'))])),
    'many pictures that are none': file(id3(3, [many(100_000, small)])),
    'many tags': file(many(100_000, id3(3, [small], { rest: '' }))),
    'boxes without an end': sparse(10 * GB, [[0, ftyp], ...Array.from({ length: 3000 }, (_, at) => [ftyp.length + at * MB, bytes(big(MB), 'free')])]),
    'many covers that are none': file(ftyp, moov(many(100_000, covers('no')))),
    'comments by the million': file(...pages(1, [opus()[0], bytes('OpusTags', little(0), little(2_000_000), Buffer.alloc(8_000_000))])),
    'pages with nothing on them': file(page(1, [19], opus()[0], 2), many(500_000, page(1, [], ''))),
    'chunks with nothing in them': file(wav(many(500_000, chunk(little, 'LIST', '')))),
    'blocks with nothing in them': file('fLaC', many(1_000_000, block(1, ''))),
    'lines by the thousand': file(wma(object('D2D0A440-E307-11D2-97F0-00A0C95EA850', little(60_000, 2), Buffer.alloc(6 * 60_000)))),
  }
  for (const [name, source] of Object.entries(evil)) {
    const spent = await cost(source)
    assert.ok(isGood(spent), `${name}: ${JSON.stringify({ ...spent, found: Boolean(spent.found) })}`)
    assert.equal(spent.found, null, name)
  }
  // What stands before it is still found, and what stands behind it too, as long as there are not thousands.
  assert.equal(await coverOf(id3(3, [frame('APIC', shown(PNG, { role: 0 })), many(100_000, small)])), 'image/png')
  assert.equal(await coverOf(id3(3, [many(40, bomb), frame('APIC', shown(JPEG))])), 'image/jpeg')
})

test('nothing, too little, something else, and a file that cannot be read', async () => {
  for (const content of ['', 'I', 'ID3', 'ID3\x03\0\0\0\0\0\0', 'fLaC', 'OggS', 'RIFF\0\0\0\0WAVE', 'just a few words that somebody wrote', '\0'.repeat(500)]) assert.equal(await coverOf(content), null)
  assert.equal(await coverOfSound({ size: 5000, read: async () => Promise.reject(new Error('The disk is gone')) }), null)
  assert.equal(await coverOfSound({ size: 5000, read: async () => new Uint8Array() }), null)
  // It became shorter while somebody looked.
  const whole = bytes(id3(3, [frame('APIC', shown(JPEG))]), SOUND)
  const shorter = sparse(1000, [[0, whole]])
  assert.equal(await coverOfSound({ size: whole.length, read: shorter.read }), null)
})

/* ---- */

/** Changes a file somewhere: single bytes, a length, a piece that is gone, stands twice or comes from another file. */
function broken(content, others, roll) {
  const changed = Buffer.from(content)
  const at = roll(changed.length)
  const some = roll(40)
  const lengths = [0, 1, 2, 7, 8, 16, 127, 128, 255, 256, 0x7fff, 0xffff, 0x7f7f7f7f, 0x7fffffff, 0x80000000, 0xfffffff0, 0xffffffff]
  const ways = [
    () => changed.fill(roll(256), at, at + 1),
    () => (changed[at] ^= 1 << roll(8), changed),
    () => bytes(changed.subarray(0, at), [big, little][roll(2)](lengths[roll(lengths.length)]), changed.subarray(at + 4)),
    () => bytes(changed.subarray(0, at), big(lengths[roll(lengths.length)] * 2 ** roll(32), 8), changed.subarray(at + 8)),
    () => changed.subarray(0, at),
    () => bytes(changed.subarray(0, at), changed.subarray(at + some)),
    () => bytes(changed.subarray(0, at + some), changed.subarray(at)),
    () => bytes(changed.subarray(0, at), Buffer.alloc(some, roll(256)), changed.subarray(at)),
    () => bytes(changed.subarray(0, at), others[roll(others.length)].subarray(at)),
  ]
  return ways[roll(ways.length)]()
}

test('thousands of broken files give a picture or nothing, and soon', { timeout: 600_000 }, async t => {
  // With small pictures most of what breaks is not the picture.
  const [jpeg, png] = [picture('\xff\xd8\xff\xe0\0\x10JFIF\0', 60), picture('\x89PNG\r\n\x1a\n', 60)]
  const [front, back] = [shown(jpeg), shown(png, { role: 4, writing: 1, words: bytes('\xff\xfe', wide('back\0')) })]
  const three = id3(3, [TITLE[3], frame('APIC', back), frame('APIC', front)], { rest: Buffer.alloc(20) })
  const samples = [
    bytes(id3(2, [TITLE[2], frame('PIC', old(png, { role: 4 })), frame('PIC', old(jpeg))]), 'sound'),
    bytes(three, 'sound'),
    bytes(id3(3, [big(6), [0, 0], big(0), stuffed(bytes(TITLE[3], frame('APIC', front)))], { marks: 0xc0 }), 'sound'),
    bytes(id3(3, [frame('APIC', bytes(big(front.length), deflateSync(front)), { marks: 0x80 }), frame('APIC', back)]), 'sound'),
    bytes(id3(4, [seven(6), [1, 0], TITLE[4], frame4('APIC', stuffed(back)), frame4('APIC', bytes(seven(front.length), stuffed(deflateSync(front))), { marks: 0x0b })], { marks: 0xc0 }), 'sound'),
    bytes(id3(4, [frame('PRIV', Buffer.alloc(200, 'x')), frame('APIC', front)]), flac(block(6, flacPicture(jpeg)))),
    flac(block(4, comments('TITLE=A song', pictureLine(png, { role: 4 }))), block(6, flacPicture(png, { role: 8 })), block(6, flacPicture(jpeg))),
    bytes(ftyp, moov(covers(jpeg, png)), box('mdat', 'sound')),
    bytes(ftyp, longBox('mdat', 'sound'), longBox('moov', box('udta', box('meta', box('hdlr', Buffer.alloc(25)), list(covers(png, jpeg)))))),
    bytes(...pages(3, vorbis('TITLE=A song', pictureLine(png, { role: 0 }), pictureLine(jpeg)), 1)),
    bytes(...pages(3, opus(pictureLine(png, { role: 0 }), 'TITLE=A song'), 255)),
    wav(chunk(little, 'fmt ', Buffer.alloc(16)), chunk(little, 'data', 'sound'), chunk(little, 'id3 ', three)),
    aiff(chunk(big, 'COMM', Buffer.alloc(18)), chunk(big, 'SSND', 'sound!'), chunk(big, 'ID3 ', three)),
    wma(shortLines(['WM/Picture\0', value(png, 4)]), library(['WM/Picture\0', value(jpeg)])),
  ]
  for (const sample of samples) assert.ok(await coverOfSound(file(sample)), 'each of them has one before it is broken')

  const turns = Number(process.env.TURNS ?? 6000)
  const roll = dice(2026)
  const seen = { nothing: 0, picture: 0, slowest: 0 }
  for (let turn = 0; turn < turns; turn++) {
    let content = samples[turn % samples.length]
    for (let times = roll(4); times >= 0; times--) content = broken(content.length ? content : samples[0], samples, roll)
    const spent = await cost(file(content)).catch(error => assert.fail(`turn ${turn}: ${error.stack}\n${content.toString('base64')}`))
    const { found, ms } = spent
    assert.ok(isGood(spent), `turn ${turn}: ${JSON.stringify({ ...spent, found: null })}\n${content.toString('base64')}`)
    if (found) assert.match(`${found.type} ${Buffer.from(found.bytes).toString('latin1', 0, 12)}`, /^image\/(?:jpeg \xff\xd8\xff|png \x89PNG\r\n\x1a\n)/)
    seen[found ? 'picture' : 'nothing']++
    seen.slowest = Math.max(seen.slowest, ms)
  }
  t.diagnostic(`${turns} files: ${seen.picture} times a picture, ${seen.nothing} times nothing, at most ${seen.slowest.toFixed(0)} ms`)
  assert.ok(seen.picture > turns / 20 && seen.nothing > turns / 20, 'both of them happen')
})
