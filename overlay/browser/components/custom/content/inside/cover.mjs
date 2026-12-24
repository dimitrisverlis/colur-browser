/* Takes the cover out of a file of sound: MP3 and whatever else begins with ID3, FLAC, MP4, Ogg, WAV, AIFF and WMA. The
 * files come from the internet and can be made to do harm, so nothing that stands in them is believed. Each part of a
 * file knows its end, all parts together count what they cost, and whatever is wrong ends the search. */

const MB = 1024 ** 2

/** Nobody needs a larger one for a line in a list. */
const MOST_OF_A_PICTURE = 8 * MB
const MOST_OF_A_TAG = 16 * MB

/** What one file may cost altogether. No loop in here goes round without a look at something, so this ends all of them. */
const MOST = { looks: 5000, reads: 1000, bytes: 32 * MB, unpacked: 16 * MB }

/** A tag is fetched in pieces of this size. The longest page of Ogg fits into one. */
const AHEAD = 64 * 1024

/** Packed bytes are handed over in sips: the engine unpacks a whole sip at once, and each byte can become a thousand. */
const SIP = 4096

/** What ID3, FLAC and WMA all call the front of the cover. */
const FRONT = 3

/* ---- Bytes */

const letters = bytes => String.fromCharCode(...bytes)

/* Numbers of any length. One that is too large to be exact is larger than every file too, and is refused for that. */
const big = bytes => bytes.reduce((sum, byte) => sum * 256 + byte, 0)
const little = bytes => bytes.reduceRight((sum, byte) => sum * 256 + byte, 0)

const total = numbers => numbers.reduce((sum, one) => sum + one, 0)

function joined(pieces) {
  const whole = new Uint8Array(total(pieces.map(piece => piece.length)))
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

/** The file itself, a part of it, or bytes in memory. Whoever wants something from behind its end gets an error. */
class Part {
  #take
  #spend

  constructor(size, take, spend) {
    this.size = size
    this.#take = take
    this.#spend = spend
  }

  async look(at, length) {
    this.#spend('looks')
    this.#check(at, length)
    return this.#take(at, length)
  }

  async all() {
    return this.#take(0, this.size)
  }

  part(start, size = this.size - start) {
    this.#check(start, size)
    return new Part(size, (at, length, ahead) => this.#take(start + at, length, ahead), this.#spend)
  }

  /** A part with nothing but words and pictures in it, as much of it as allowed. The next question there is mostly for what
   * stands right behind, so more is fetched than was asked for. Everywhere else a jump over a lot of sound follows. */
  tag(start, size = Infinity) {
    const rest = this.part(start)
    const end = Math.min(size, rest.size, MOST_OF_A_TAG)
    return new Part(end, (at, length) => rest.#take(at, length, Math.max(length, Math.min(AHEAD, end - at))), this.#spend)
  }

  /** Bytes that were made out of this part. */
  kept(bytes) {
    return new Part(bytes.length, (at, length) => bytes.subarray(at, at + length), this.#spend)
  }

  /** The same without the packing of zlib. */
  async unpacked() {
    // After it was too much once, not even a sip of the next one.
    this.#spend('unpacked', 0)
    const packed = await this.all()
    let at = 0
    const sips = new ReadableStream({
      pull(stream) {
        if (at >= packed.length) return stream.close()
        stream.enqueue(packed.slice(at, at + SIP))
        at += SIP
      },
    })
    const pieces = []
    for await (const piece of sips.pipeThrough(new DecompressionStream('deflate'))) {
      this.#spend('unpacked', piece.length)
      pieces.push(piece)
    }
    return this.kept(joined(pieces))
  }

  #check(at, length) {
    if (!(at >= 0 && length >= 0 && at + length <= this.size)) throw new RangeError('This is not in the file')
  }
}

/** The whole file. Its parts all come through here to the real one. */
function guarded(source) {
  const left = { ...MOST }
  const spend = (what, amount = 1) => {
    left[what] -= amount
    if (left[what] < 0) throw new RangeError(`The file wants too much: ${what}`)
  }
  let last = { at: 0, bytes: new Uint8Array() }
  const take = async (at, length, ahead = length) => {
    if (length && (at < last.at || at + length > last.at + last.bytes.length)) {
      spend('reads')
      spend('bytes', ahead)
      last = { at, bytes: await source.read(at, ahead) }
      if (last.bytes.length < length) throw new RangeError('The file ended too early')
    }
    return last.bytes.subarray(at - last.at, at - last.at + length)
  }
  return new Part(source.size, take, spend)
}

/** What is broken ends only the search in the place where it stands. */
async function* untilBroken(search) {
  try {
    yield* search
  } catch {
    // Nobody could do anything about it.
  }
}

/* ---- Pictures. Every search below gives { isFront, picture } for each one that it finds. */

const STARTS = /(\xff\xd8\xff)|(\x89PNG\r\n\x1a\n)|(GIF8[79]a)|(RIFF[^]{4}WEBP)/
const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const LONGEST_START = 12

/** What the file says about its picture is often wrong, so its first bytes decide. */
function typeOf(bytes) {
  const found = STARTS.exec(letters(bytes.subarray(0, LONGEST_START)))
  return found?.index === 0 ? TYPES[found.slice(1).findIndex(Boolean)] : null
}

async function* goodOnes(search) {
  for await (const { isFront, picture } of search) {
    if (picture.size > MOST_OF_A_PICTURE) continue
    const type = typeOf(await picture.look(0, Math.min(LONGEST_START, picture.size)))
    if (type) yield { isFront, type, picture }
  }
}

/* ---- ID3: a row of frames, mostly in front of the sound */

/** Programs of Apple keep some names of version 2, which have three letters, and put a 0 behind them. */
const NAME = /^[A-Z][A-Z0-9]{2}[A-Z0-9 \0]?$/

/** The words in front of a picture are short. */
const LONGEST_WORDS = 4096

/** What the marks of a frame mean in version 3 and in version 4. Whatever is packed has its length in front too. */
const MARKS = {
  3: { grouped: 0x20, packed: 0x80, locked: 0x40, stuffed: 0, measured: 0x80 },
  4: { grouped: 0x40, packed: 0x08, locked: 0x04, stuffed: 0x02, measured: 0x09 },
}

/** Only seven bits of each byte are used («syncsafe»), so that no player takes a length for sound. Not every program knew. */
const seven = bytes => (bytes.some(byte => byte > 127) ? big(bytes) : bytes.reduce((sum, byte) => sum * 128 + byte, 0))

/** For the same reason a 0 is stuffed in behind each 255 («unsynchronisation»). Some programs only say that they did it. */
function unstuffed(bytes) {
  const whole = new Uint8Array(bytes.length)
  let length = 0
  for (let at = 0; at < bytes.length; at++) {
    whole[length++] = bytes[at]
    if (bytes[at] !== 255) continue
    if (bytes[at + 1] >= 0xe0) return bytes
    if (bytes[at + 1] === 0) at++
  }
  return whole.subarray(0, length)
}

/** The first of these places where another frame begins, or else where nothing but zeros follow. Some programs write lengths
 * in the way of another version, and this shows which way they meant. */
async function leadsOn(tag, places) {
  let empty = null
  for (const at of places) {
    if (at > tag.size) continue
    const next = letters(await tag.look(at, Math.min(4, tag.size - at)))
    if (NAME.test(next)) return at
    if (!next.replaceAll('\0', '')) empty ??= at
  }
  return empty ?? places[0]
}

/** What a frame holds, without everything that was done to it. */
async function contentOf({ body, version, marks, isStuffed }) {
  if (version === 2) return body
  const { grouped, packed, locked, stuffed, measured } = MARKS[version]
  if (marks & locked) throw new Error('Nobody here has the key')
  const whole = isStuffed || marks & stuffed ? body.kept(unstuffed(await body.all())) : body
  const content = whole.part((marks & grouped ? 1 : 0) + (marks & measured ? 4 : 0))
  return marks & packed ? content.unpacked() : content
}

/** First comes how the words are written, then what kind of picture it is (three letters in version 2, later words with a
 * 0 at their end), what it shows, a description, and the picture. */
async function* inFrame(frame) {
  const content = await contentOf(frame)
  const start = await content.look(0, Math.min(LONGEST_WORDS, content.size))
  const isWide = start[0] === 1 || start[0] === 2
  const role = frame.name.startsWith('PIC') ? 4 : start.indexOf(0, 1) + 1
  let at = role + 1
  while (start[at] || (isWide && start[at + 1])) at += isWide ? 2 : 1
  at += isWide ? 2 : 1
  // Not every program ends the description as it should. Then the picture begins a little before or behind this place.
  if (!typeOf(start.subarray(at))) {
    const found = STARTS.exec(letters(start.subarray(role + 1)))
    if (!found) return
    at = role + 1 + found.index
  }
  yield { isFront: start[role] === FRONT, picture: content.part(at) }
}

async function* inFrames(tag, version, marks) {
  const [nameLength, headLength] = version === 2 ? [3, 6] : [4, 10]
  let at = 0
  if (marks & 0x40) {
    // Something more should stand here before the frames, but some programs say so and write nothing.
    const extra = await tag.look(0, 4)
    at = await leadsOn(tag, version === 3 ? [4 + big(extra), 0] : [seven(extra), 4 + seven(extra), 0])
  }
  while (at + headLength < tag.size) {
    const head = await tag.look(at, headLength)
    const name = letters(head.subarray(0, nameLength))
    if (!NAME.test(name)) return
    const start = at + headLength
    const length = head.subarray(nameLength, version === 2 ? 6 : 8)
    if (version === 2) at = start + big(length)
    if (version === 3) at = await leadsOn(tag, [start + big(length), start + seven(length)])
    if (version === 4) at = await leadsOn(tag, [start + seven(length), start + big(length)])
    if (!/^A?PIC/.test(name)) continue
    yield* untilBroken(inFrame({ name, body: tag.part(start, at - start), version, marks: head[9], isStuffed: version === 4 && marks & 0x80 }))
  }
}

/** Gives back where the tag ends, because another one or a whole FLAC can follow. */
async function* inId3(file, at) {
  const head = await file.look(at, 10)
  const [version, , marks] = head.subarray(3)
  const size = seven(head.subarray(6))
  const isPacked = version === 2 && marks & 0x40
  if (version >= 2 && version <= 4 && !isPacked) {
    const tag = file.tag(at + 10, size)
    // Up to version 3 the zeros were stuffed in last, and no length inside counts them.
    const isStuffed = version < 4 && marks & 0x80
    yield* untilBroken(inFrames(isStuffed ? tag.kept(unstuffed(await tag.all())) : tag, version, marks))
  }
  return at + 10 + size + (version === 4 && marks & 0x10 ? 10 : 0)
}

/* ---- FLAC: blocks in front of the sound. Ogg uses its way of writing pictures too */

const COMMENT = 'METADATA_BLOCK_PICTURE='
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** What each letter stands for. Every other sign becomes 255. */
const SIX_BITS = Uint8Array.from({ length: 256 }, (_, code) => BASE64.indexOf(String.fromCharCode(code)))

function fromBase64(words) {
  const bytes = new Uint8Array(Math.floor((words.length * 3) / 4))
  let length = 0
  let held = 0
  let bits = 0
  for (let at = 0; at < words.length; at++) {
    const six = SIX_BITS[words[at]]
    if (six > 63) continue
    held = (held << 6) | six
    bits += 6
    if (bits < 8) continue
    bits -= 8
    bytes[length++] = held >> bits
  }
  return bytes.subarray(0, length)
}

/** What it shows, what kind it is in words, a description, four numbers about its points, and the picture. */
async function* inBlock(block) {
  const role = big(await block.look(0, 4))
  const description = 8 + big(await block.look(4, 4))
  const numbers = description + 4 + big(await block.look(description, 4))
  const size = big(await block.look(numbers + 16, 4))
  yield { isFront: role === FRONT, picture: block.part(numbers + 20, size) }
}

/** Each comment is NAME=value, and one of them can be such a block in letters. */
async function* inComments(tag) {
  let at = 4 + little(await tag.look(0, 4))
  const count = little(await tag.look(at, 4))
  at += 4
  for (let turn = 0; turn < count; turn++) {
    const size = little(await tag.look(at, 4))
    const comment = tag.part(at + 4, size)
    at += 4 + size
    if (size < COMMENT.length || letters(await comment.look(0, COMMENT.length)).toUpperCase() !== COMMENT) continue
    yield* untilBroken(inBlock(tag.kept(fromBase64(await comment.part(COMMENT.length).all()))))
  }
}

async function* inFlac(file) {
  const tag = file.tag(0)
  let at = 4
  let isLast = false
  while (!isLast) {
    const head = await tag.look(at, 4)
    isLast = head[0] > 127
    const kind = head[0] & 127
    const block = tag.part(at + 4, big(head.subarray(1)))
    if (kind === 6) yield* untilBroken(inBlock(block))
    if (kind === 4) yield* untilBroken(inComments(block))
    at += 4 + block.size
  }
}

/* ---- Ogg: pages, on which one or more streams take turns. Each packet is cut into laces of 255 bytes, over as many pages
 * as it needs, and a shorter one ends it */

/** The second packet of the first sound in here holds its comments. When it is too long, this is as much of it as allowed. */
async function commentsOf(tag) {
  const pieces = []
  let sound = null
  let at = 0
  while (at + 27 <= tag.size) {
    const head = await tag.look(at, Math.min(27 + 255, tag.size - at))
    const laces = head.subarray(27, 27 + head[26])
    const start = at + 27 + laces.length
    at = start + total(laces)
    if (letters(head.subarray(0, 4)) !== 'OggS' || at > tag.size) break
    const page = tag.part(start, at - start)
    const stream = little(head.subarray(14, 18))
    // Each stream has a page of its own at the beginning, which says what it is.
    if (head[5] & 2) {
      const isSound = /^(?:\x01vorbis|OpusHead)/.test(letters(await page.look(0, Math.min(8, page.size))))
      if (isSound) sound ??= stream
    } else if (stream === sound) {
      const end = laces.findIndex(lace => lace < 255)
      pieces.push(await page.part(0, total(end < 0 ? laces : laces.subarray(0, end + 1))).all())
      if (end >= 0) break
    }
  }
  return joined(pieces)
}

async function* inOgg(file) {
  const packet = await commentsOf(file.tag(0))
  const [start] = /^(?:\x03vorbis|OpusTags)/.exec(letters(packet.subarray(0, 8))) ?? []
  if (start) yield* inComments(file.kept(packet.subarray(start.length)))
}

/* ---- WAV and AIFF: a row of chunks. One of them can hold a whole ID3 tag, mostly behind the sound */

async function* inChunks(file, number) {
  let long = null
  let at = 12
  while (at + 8 <= file.size) {
    const head = await file.look(at, 8)
    const name = letters(head.subarray(0, 4))
    const short = number(head.subarray(4))
    // The sound of a WAV with more than 4 GB has its length in another chunk in front of it.
    if (name === 'ds64') long = number(await file.look(at + 16, 8))
    const size = name === 'data' && short === 0xffffffff ? (long ?? short) : short
    if (name.toLowerCase() === 'id3 ') yield* untilBroken(inId3(file.part(at + 8, size), 0))
    at += 8 + size
    // Behind an odd length stands one more byte, unless a program forgot it and the next name comes at once.
    if (size % 2 && !/^[ -~]{4}$/.test(letters(await file.look(at, 4)))) at++
  }
}

/* ---- MP4: boxes in boxes. One of them is the sound, and nobody here ever looks into that */

async function* boxesIn(part) {
  let at = 0
  while (at + 8 <= part.size) {
    const head = await part.look(at, 8)
    const short = big(head.subarray(0, 4))
    // 1 says that the real length follows, and 0 that the box goes on to the end.
    const isLong = short === 1
    const size = isLong ? big(await part.look(at + 8, 8)) : short || part.size - at
    const headLength = isLong ? 16 : 8
    yield { name: letters(head.subarray(4)), content: part.part(at + headLength, size - headLength) }
    at += size
  }
}

/** The boxes at the end of a way that leads from each box into the next. The way says how deep it goes, and not the file. */
async function* boxesAt(part, [next, ...way]) {
  for await (const { name, content } of boxesIn(part)) {
    if (name !== next) continue
    // iTunes puts four bytes in front of the boxes in this one, and QuickTime puts none.
    const skip = name === 'meta' && letters(await content.look(4, 4)) !== 'hdlr' ? 4 : 0
    if (way.length) yield* boxesAt(content.part(skip), way)
    else yield content
  }
}

async function* inMp4(file) {
  for await (const moov of boxesAt(file, ['moov'])) {
    for await (const udta of boxesAt(moov, ['udta'])) {
      // Nothing says what these pictures show. The first one is the cover.
      for await (const data of boxesAt(udta.tag(0), ['meta', 'ilst', 'covr', 'data'])) yield { isFront: true, picture: data.part(8) }
    }
    return
  }
}

/* ---- WMA: objects, which have long numbers instead of names */

const LIST = '40a4d0d207e3d21197f000a0c95ea850'
const MORE = 'b503bf5f2ea9cf118ee300c00c205365'
const LIBRARY = '941c23449894d149a1411d134e457054'

async function* objectsIn(part, at) {
  while (at + 24 <= part.size) {
    const head = await part.look(at, 24)
    const size = little(head.subarray(16))
    const name = Array.from(head.subarray(0, 16), byte => byte.toString(16).padStart(2, '0')).join('')
    yield { name, content: part.part(at + 24, size - 24) }
    at += size
  }
}

/** What it shows, its length, what kind it is in words, a description, and at the end the picture. */
async function* inValue(value) {
  const head = await value.look(0, 5)
  const size = little(head.subarray(1))
  yield { isFront: head[0] === FRONT, picture: value.part(value.size - size) }
}

/** Names with their values. A picture with more than 64 KB has no room in the list, so it stands in the library, where
 * each line begins with more numbers. */
async function* inLines(lines, isLibrary) {
  const count = little(await lines.look(0, 2))
  let at = 2
  for (let turn = 0; turn < count; turn++) {
    const name = at + (isLibrary ? 12 : 2)
    const nameEnd = name + little(await lines.look(isLibrary ? at + 4 : at, 2))
    const size = little(await (isLibrary ? lines.look(at + 8, 4) : lines.look(nameEnd + 2, 2)))
    const start = isLibrary ? nameEnd : nameEnd + 4
    at = start + size
    const called = letters(await lines.look(name, Math.min(24, nameEnd - name))).replaceAll('\0', '')
    if (called === 'WM/Picture') yield* untilBroken(inValue(lines.part(start, size)))
    // MusicMatch put a whole tag of an MP3 in here.
    if (called === 'ID3') yield* untilBroken(inId3(lines.part(start, size), 0))
  }
}

async function* inWma(file) {
  const tag = file.tag(0, little(await file.look(16, 8)))
  for await (const { name, content } of objectsIn(tag, 30)) {
    if (name === LIST) yield* untilBroken(inLines(content, false))
    if (name !== MORE) continue
    for await (const inner of objectsIn(content, 22)) if (inner.name === LIBRARY) yield* untilBroken(inLines(inner.content, true))
  }
}

/* ---- */

/** How each kind of file begins, and who knows it. */
const KINDS = [
  [/^fLaC/, inFlac],
  [/^OggS/, inOgg],
  [/^(?:RIFF|RF64|BW64)[^]{4}WAVE/, file => inChunks(file, little)],
  [/^FORM[^]{4}AIF[FC]/, file => inChunks(file, big)],
  [/^0&\xb2u\x8ef\xcf\x11/, inWma],
  [/^[^]{4}(?:ftyp|moov|mdat|free|skip|wide)/, inMp4],
]

async function* picturesIn(file) {
  let at = 0
  let start = letters(await file.look(0, 12))
  while (start.startsWith('ID3')) {
    at = yield* inId3(file, at)
    start = letters(await file.look(at, 12))
  }
  const [, search] = KINDS.find(([begins]) => begins.test(start)) ?? []
  if (search) yield* search(file.part(at))
}

/** The picture that a player would show for this file, as { type, bytes }, or null. The front of the cover comes before
 * all others, and of those the first. `source` is { size, read(offset, length) }. */
export async function coverOfSound(source) {
  let cover = null
  for await (const one of untilBroken(goodOnes(picturesIn(guarded(source))))) {
    if (one.isFront || !cover) cover = one
    if (one.isFront) break
  }
  // A copy with nothing around it, so that it can be handed over to another thread.
  return cover && cover.picture.all().then(bytes => ({ type: cover.type, bytes: new Uint8Array(bytes) }), () => null)
}
