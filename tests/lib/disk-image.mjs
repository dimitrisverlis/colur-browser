// Makes small disk images for macOS in the memory, so that no foreign file has to lie in the project: files with logos, the
// file systems HFS+ and APFS, the maps of a disk, and the packed shell around all of it. 7-Zip can open what comes out.
import { crc32, deflateSync } from 'node:zlib'

const SECTOR = 512
const BLOCK = 4096

/* ---- Bytes. bytesWith(8, { 0: be16(1), 4: be32(2) }) are eight of them, all empty but for two numbers. */

const u8 = value => ['UInt8', value]
const be16 = value => ['UInt16BE', value]
const be32 = value => ['UInt32BE', value]
const le16 = value => ['UInt16LE', value]
const le32 = value => ['UInt32LE', value]
const le64 = value => ['BigUInt64LE', BigInt(value)]

function put(bytes, numbers) {
  for (const [place, [kind, value]] of Object.entries(numbers)) bytes[`write${kind}`](value, Number(place))
  return bytes
}
const bytesWith = (size, numbers) => put(Buffer.alloc(size), numbers)
const row = (...values) => Buffer.concat(values.map(value => bytesWith(8, { 0: le64(value) })))

const roundUp = (size, step) => Math.ceil(size / step) * step
/** Filled up with zeros to a multiple of a step. */
const padded = (bytes, step) => Buffer.concat([bytes, Buffer.alloc(roundUp(bytes.length, step) - bytes.length)])

/** What the reader gets instead of a file. It counts what is asked for. */
export function sourceOf(bytes) {
  const source = {
    size: bytes.length,
    reads: 0,
    bytes: 0,
    async read(offset, length) {
      source.reads++
      source.bytes += length
      return new Uint8Array(bytes.subarray(offset, offset + length))
    },
  }
  return source
}

/* ---- Logos */

/** A real PNG of one colour. */
export function png(width, colour = 0x3366cc, height = width) {
  const part = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data])
    return Buffer.concat([bytesWith(4, { 0: be32(data.length) }), body, bytesWith(4, { 0: be32(crc32(body)) })])
  }
  const head = bytesWith(13, { 0: be32(width), 4: be32(height), 8: u8(8), 9: u8(2) })
  const points = Buffer.alloc(width * 3, bytesWith(3, { 0: be16(colour >> 8), 2: u8(colour & 255) }))
  const lines = deflateSync(Buffer.concat(Array(height).fill(Buffer.concat([Buffer.alloc(1), points]))))
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', lines), part('IEND', Buffer.alloc(0))])
}

/** icns({ ic07: png(128), … }) */
export function icns(pictures) {
  const entry = (kind, data) => Buffer.concat([Buffer.from(kind, 'latin1'), bytesWith(4, { 0: be32(data.length + 8) }), data])
  return entry('icns', Buffer.concat(Object.entries(pictures).map(([kind, data]) => entry(kind, data))))
}

/** One channel of a picture as very old programs have it: equal bytes in a row are written once. */
export function oldChannel(values) {
  const out = []
  const sameFrom = at => {
    let count = 1
    while (count < 130 && values[at + count] === values[at]) count++
    return count
  }
  for (let at = 0; at < values.length; ) {
    const same = sameFrom(at)
    if (same > 2) {
      out.push(same + 125, values[at])
      at += same
      continue
    }
    const start = at
    while (at < values.length && at - start < 128 && sameFrom(at) < 3) at++
    out.push(at - start - 1, ...values.slice(start, at))
  }
  return Buffer.from(out)
}

/* ---- Property lists */

const inXml = value => {
  if (Buffer.isBuffer(value)) return `<data>\n${value.toString('base64').replace(/.{60}/g, '$&\n')}\n</data>`
  if (Array.isArray(value)) return `<array>${value.map(inXml).join('')}</array>`
  if (typeof value === 'object') return `<dict>${Object.entries(value).map(([key, one]) => `<key>${key}</key>${inXml(one)}`).join('\n')}</dict>`
  return `<string>${String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</string>`
}

const XML_HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">`

export const xmlList = value => Buffer.from(`${XML_HEAD}\n${inXml(value)}\n</plist>\n`)

/** The packed kind, with nothing but one dictionary of words in it. */
export function packedList(words) {
  const things = [...Object.keys(words), ...Object.values(words)]
  // The dictionary is the first value. It names the others by their numbers.
  const values = [Buffer.from([0xd0 | (things.length / 2), ...things.map((_, i) => i + 1)])]
  for (const word of things) {
    const isPlain = /^[ -~]*$/.test(word)
    const kind = isPlain ? 0x50 : 0x60
    values.push(Buffer.from(word.length < 15 ? [kind | word.length] : [kind | 15, 0x10, word.length]))
    values[values.length - 1] = Buffer.concat([values.at(-1), isPlain ? Buffer.from(word) : inUtf16(word)])
  }
  let at = 8
  const table = Buffer.concat(values.map(value => bytesWith(2, { 0: be16((at += value.length) - value.length) })))
  return Buffer.concat([Buffer.from('bplist00'), ...values, table, bytesWith(32, { 6: u8(2), 7: u8(1), 12: be32(values.length), 28: be32(at) })])
}

/* ---- Files and folders. { 'App.app/Contents/Info.plist': bytes } becomes a list of everything with numbers. A file can also
 * be { bytes, attributes, resources, isPacked, isScattered }, and a link to another place is { isLink, bytes }. */

const FIRST_NUMBER = 16
const TOP = 2

function numbered(files) {
  const all = new Map([['', { id: TOP, isFolder: true, parent: 1, count: 0 }]])
  const add = (path, one) => {
    const cut = path.lastIndexOf('/')
    const above = cut < 0 ? '' : path.slice(0, cut)
    if (!all.has(above)) add(above, { isFolder: true, count: 0 })
    all.get(above).count++
    all.set(path, { ...one, id: FIRST_NUMBER + all.size, parent: all.get(above).id, name: path.slice(cut + 1) })
  }
  for (const [path, file] of Object.entries(files)) add(path, Buffer.isBuffer(file) ? { bytes: file } : file)
  return [...all.values()]
}

/** Adds bytes to a row of blocks and says where they lie. Between any two blocks of a scattered file is one of something else. */
function putInBlocks(blocks, bytes, isScattered = false) {
  const first = blocks.length
  const all = padded(bytes, BLOCK)
  for (let at = 0; at < all.length; at += BLOCK) {
    blocks.push(all.subarray(at, at + BLOCK))
    if (isScattered) blocks.push(Buffer.alloc(BLOCK, 0xee))
  }
  const count = all.length / BLOCK
  if (isScattered) return Array.from({ length: count }, (_, i) => ({ first: first + i * 2, count: 1 }))
  return count ? [{ first, count }] : []
}

/** Divides lines among nodes, as many as there is room for in each. */
function inNodes(lines, room, sizeOf) {
  const nodes = []
  let left = 0
  for (const line of lines) {
    if (!nodes.length || sizeOf(line) > left) {
      nodes.push([])
      left = room
    }
    nodes.at(-1).push(line)
    left -= sizeOf(line)
  }
  return nodes
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const modeOf = ({ isFolder, isLink }) => (isFolder ? 0o40755 : isLink ? 0o120755 : 0o100644)

/* ---- HFS+ */

const inUtf16 = name => Buffer.from(name, 'utf16le').swap16()
const nameWithLength = name => Buffer.concat([bytesWith(2, { 0: be16(name.length) }), inUtf16(name)])
const keyWithLength = key => Buffer.concat([bytesWith(2, { 0: be16(key.length) }), key])

/** A tree of lines { key, data } that are in their order already. Each node leads to the next one, and those above to those below. */
function hfsTree(lines, { nodeSize = BLOCK, longestKey, hasShortKeys = true }) {
  const HEAD = 14
  const nodes = [null]
  const nodeOf = (kind, height, few) => {
    const node = bytesWith(nodeSize, { 8: u8(kind & 255), 9: u8(height), 10: be16(few.length) })
    let at = HEAD
    ;[...few, Buffer.alloc(0)].forEach((line, i) => {
      line.copy(node, at)
      put(node, { [nodeSize - 2 * (i + 1)]: be16(at) })
      at += line.length
    })
    return node
  }

  let height = 0
  let lastLeaf = 0
  let level = lines.map(({ key, data }) => ({ key, line: padded(Buffer.concat([keyWithLength(key), data]), 2) }))
  while (level.length && (height === 0 || level.length > 1)) {
    height++
    const start = nodes.length
    const groups = inNodes(level, nodeSize - HEAD - 2, ({ line }) => line.length + 2)
    for (const group of groups) nodes.push(nodeOf(height === 1 ? -1 : 0, height, group.map(one => one.line)))
    const end = nodes.length
    for (let i = start; i < end; i++) put(nodes[i], { 0: be32(i + 1 < end ? i + 1 : 0), 4: be32(i > start ? i - 1 : 0) })
    if (height === 1) lastLeaf = end - 1
    level = groups.map(([{ key }], i) => ({ key, line: Buffer.concat([keyWithLength(key), bytesWith(4, { 0: be32(start + i) })]) }))
  }
  const about = {
    0: be16(height),
    2: be32(height ? nodes.length - 1 : 0),
    6: be32(lines.length),
    10: be32(height ? 1 : 0),
    14: be32(lastLeaf),
    18: be16(nodeSize),
    20: be16(longestKey),
    22: be32(nodes.length),
    37: u8(0xcf),
    38: be32(hasShortKeys ? 6 : 2),
  }
  nodes[0] = nodeOf(1, 0, [bytesWith(106, about), Buffer.alloc(128), Buffer.alloc(nodeSize - 256)])
  return Buffer.concat(nodes)
}

/** A whole volume. `isSensitive` makes HFSX of it, which tells capital letters from small ones. */
export function hfsPlus(files, { name = 'Disk', isSensitive = false, nodeSize = BLOCK } = {}) {
  const blocks = [Buffer.alloc(BLOCK)]
  const items = numbered(files)
  items[0].name = name
  const catalog = []
  const attributes = []
  const furtherPieces = []

  /** Puts a part of a file somewhere. Its size and eight pieces stand together, all others go to a tree of their own. */
  const putPart = (bytes = Buffer.alloc(0), id, kind = 0, isScattered = false) => {
    const pieces = putInBlocks(blocks, bytes, isScattered)
    const eight = from => {
      const few = pieces.slice(from, from + 8).map(({ first, count }) => bytesWith(8, { 0: be32(first), 4: be32(count) }))
      return Buffer.concat([...few, Buffer.alloc((8 - few.length) * 8)])
    }
    for (let before = 8; before < pieces.length; before += 8) furtherPieces.push({ id, kind, before, data: eight(before) })
    return Buffer.concat([bytesWith(16, { 4: be32(bytes.length), 12: be32(roundUp(bytes.length, BLOCK) / BLOCK) }), eight(0)])
  }

  for (const item of items) {
    const { id, parent, name: title, isFolder } = item
    const line = isFolder
      ? bytesWith(88, { 0: be16(1), 4: be32(item.count), 8: be32(id), 42: be16(modeOf(item)) })
      : Buffer.concat([
          bytesWith(88, { 0: be16(2), 8: be32(id), 41: u8(item.isPacked ? 0x20 : 0), 42: be16(modeOf(item)) }),
          putPart(item.bytes, id, 0, item.isScattered),
          putPart(item.resources, id, 255, item.isScattered),
        ])
    if (item.isLink) line.write('slnkrhap', 48)
    const wayBack = Buffer.concat([bytesWith(8, { 0: be16(isFolder ? 3 : 4), 4: be32(parent) }), nameWithLength(title)])
    catalog.push({ parent, title, data: line }, { parent: id, title: '', data: wayBack })
    for (const [attribute, data] of Object.entries(item.attributes ?? {})) {
      attributes.push({ id, title: attribute, data: Buffer.concat([bytesWith(16, { 0: be32(0x10), 12: be32(data.length) }), data]) })
    }
  }

  const order = title => (isSensitive ? title : title.toLowerCase())
  catalog.sort((a, b) => a.parent - b.parent || compare(order(a.title), order(b.title)))
  attributes.sort((a, b) => a.id - b.id || compare(a.title, b.title))
  const catalogLines = catalog.map(({ parent, title, data }) => ({ key: Buffer.concat([bytesWith(4, { 0: be32(parent) }), nameWithLength(title)]), data }))
  const attributeLines = attributes.map(({ id, title, data }) => ({ key: Buffer.concat([bytesWith(10, { 2: be32(id) }), nameWithLength(title)]), data }))
  const catalogPart = putPart(hfsTree(catalogLines, { nodeSize, longestKey: 516 }), 4)
  const attributesPart = putPart(hfsTree(attributeLines, { longestKey: 266 }), 8)
  furtherPieces.sort((a, b) => a.id - b.id || a.kind - b.kind || a.before - b.before)
  const pieceLines = furtherPieces.map(({ id, kind, before, data }) => ({ key: bytesWith(10, { 0: u8(kind), 2: be32(id), 6: be32(before) }), data }))
  const piecesPart = putPart(hfsTree(pieceLines, { longestKey: 10, hasShortKeys: false }), 3)

  blocks.push(Buffer.alloc(BLOCK))
  const folderCount = items.filter(item => item.isFolder).length
  const head = bytesWith(SECTOR, {
    0: be16(isSensitive ? 0x4858 : 0x482b),
    2: be16(isSensitive ? 5 : 4),
    4: be32(0x100),
    32: be32(items.length - folderCount),
    36: be32(folderCount - 1),
    40: be32(BLOCK),
    44: be32(blocks.length),
    64: be32(FIRST_NUMBER + items.length),
  })
  piecesPart.copy(head, 192)
  catalogPart.copy(head, 272)
  attributesPart.copy(head, 352)
  const volume = Buffer.concat(blocks)
  head.copy(volume, 1024)
  head.copy(volume, volume.length - 1024)
  return volume
}

/** The same volume inside of an older one, as on the first Macs with HFS+. */
export function wrappedHfs(volume) {
  const head = bytesWith(BLOCK, { 1024: be16(0x4244), 1044: be32(BLOCK), 1052: be16(8), 1148: be16(0x482b), 1150: be16(2) })
  return Buffer.concat([head, Buffer.alloc(2 * BLOCK), volume])
}

/* ---- APFS */

/** The time of the last change. Everything in a container has one. */
const NOW = 7

/** Gives a block its number, its time, its kind, and the sum over all of it that stands at its beginning. */
function sealed(block, id, kind, subkind = 0, time = NOW) {
  put(block, { 8: le64(id), 16: le64(time), 24: le32(kind), 28: le32(subkind) })
  const most = 2 ** 32 - 1
  let low = 0
  let high = 0
  for (let at = 8; at < block.length; at += 4) {
    low = (low + block.readUInt32LE(at)) % most
    high = (high + low) % most
  }
  const check = most - ((low + high) % most)
  return put(block, { 0: le32(check), 4: le32(most - ((low + check) % most)) })
}

/** A tree of lines [key, data] that are in their order already. putNode() gives each node a number, by which the one above
 * finds it. */
function apfsTree(lines, { isFixed = false, subkind, putNode }) {
  const HEAD = 56
  const FOOT = 40
  /** The table of a real node has room for more lines, so the keys do not begin right behind the last one. */
  const SPARE = 64
  const lineSize = isFixed ? 4 : 8
  const sizeOf = ([key, data]) => lineSize + key.length + data.length
  const longest = part => Math.max(...lines.map(line => line[part].length))
  let count = 0

  const nodeOf = (few, level, isTop) => {
    count++
    const table = roundUp(few.length * lineSize + 1, SPARE)
    const end = BLOCK - (isTop ? FOOT : 0)
    const node = Buffer.alloc(BLOCK)
    let keys = 0
    let datas = 0
    few.forEach(([key, data], i) => {
      datas += data.length
      key.copy(node, HEAD + table + keys)
      data.copy(node, end - datas)
      const at = HEAD + i * lineSize
      put(node, isFixed ? { [at]: le16(keys), [at + 2]: le16(datas) } : { [at]: le16(keys), [at + 2]: le16(key.length), [at + 4]: le16(datas), [at + 6]: le16(data.length) })
      keys += key.length
    })
    const flags = (isTop ? 1 : 0) | (level ? 0 : 2) | (isFixed ? 4 : 0)
    put(node, { 32: le16(flags), 34: le16(level), 36: le32(few.length), 42: le16(table), 44: le16(keys), 46: le16(end - datas - keys - table - HEAD), 48: le16(0xffff), 52: le16(0xffff) })
    if (isTop) {
      const size = isFixed ? 16 : 0
      const about = { 0: le32(isFixed ? 0x12 : 0x42), 4: le32(BLOCK), 8: le32(size), 12: le32(size), 16: le32(longest(0)), 20: le32(longest(1)), 24: le64(lines.length), 32: le64(count) }
      bytesWith(FOOT, about).copy(node, end)
    }
    return putNode(node, isTop ? 2 : 3, subkind)
  }

  let few = lines
  for (let level = 0; ; level++) {
    const size = few.reduce((sum, line) => sum + sizeOf(line), HEAD + SPARE + FOOT)
    if (size <= BLOCK) return nodeOf(few, level, true)
    few = inNodes(few, BLOCK - HEAD - SPARE, sizeOf).map(group => [group[0][0], row(nodeOf(group, level, false))])
  }
}

/* What a volume does with names: it takes A for a, it does not, or, as the very first ones, it does not and has no hashes. */
const FOLDED = 1
const EXACT = 8
const PLAIN_NAMES = 0

/** A whole container with one volume for each of `volumes`: { name, files, isSensitive, isOld }. An older copy of its head lies
 * there too and leads nowhere. When a computer lost its power while it wrote (`wasInterrupted`), the first block still has that
 * older one, and there is a newer one that is broken. A container can also say where things lay at other times
 * (`hasOtherTimes`). 7-Zip opens neither of these two. */
export function apfs(volumes, { wasInterrupted = false, hasOtherTimes = false } = {}) {
  const HEADS = 6
  const TREE = 0x40000002
  const blocks = Array.from({ length: 1 + 2 * HEADS }, () => Buffer.alloc(BLOCK))
  const putBlock = (block, kind, subkind) => blocks.push(sealed(block, blocks.length, 0x40000000 | kind, subkind)) - 1

  /** Says where the things with these numbers lie. */
  const mapOf = places => {
    const lineAt = (id, time, place) => [row(id, time), Buffer.concat([bytesWith(8, { 4: le32(BLOCK) }), row(place)])]
    const lines = [...places].flatMap(([id, place]) => (hasOtherTimes ? [lineAt(id, NOW - 2, 1), lineAt(id, NOW, place), lineAt(id, NOW + 1, 1)] : [lineAt(id, NOW, place)]))
    const top = apfsTree(lines, { isFixed: true, subkind: 11, putNode: putBlock })
    return putBlock(bytesWith(BLOCK, { 40: le32(TREE), 44: le32(TREE), 48: le64(top) }), 11)
  }

  const numbers = volumes.map((_, i) => 1026 + i)
  const map = mapOf(new Map(volumes.map((volume, i) => [numbers[i], putVolume(volume, i, numbers[i], { blocks, mapOf })])))
  const headAt = (time, mapPlace) => {
    const head = bytesWith(BLOCK, {
      32: be32(0x4e585342),
      36: le32(BLOCK),
      40: le64(blocks.length),
      64: le64(2),
      88: le64(5000),
      96: le64(time + 1),
      104: le32(HEADS),
      108: le32(HEADS),
      112: le64(1),
      120: le64(1 + HEADS),
      152: le64(1024),
      160: le64(mapPlace),
      168: le64(1025),
      180: le32(1),
    })
    row(...numbers).copy(head, 184)
    return sealed(head, 1, 0x80000001, 0, time)
  }
  const older = headAt(NOW - 3, 1)
  const broken = headAt(NOW + 5, 1)
  broken[2000] ^= 1
  const now = headAt(NOW, map)
  Object.assign(blocks, { 0: wasInterrupted ? older : now, 2: older, 4: now }, wasInterrupted && { 6: broken })
  return Buffer.concat(blocks)
}

/** The key of a line in the tree of a volume: the number of a thing, and what the line says about it. */
const keyOf = (id, kind, ...more) => Buffer.concat([row((BigInt(kind) << 60n) | BigInt(id)), ...more])
const FILE = 3
const ATTRIBUTE = 4
const PIECE = 8
const ENTRY = 9

function putVolume({ name, files, isSensitive = false, isOld = false }, index, number, { blocks, mapOf }) {
  const items = numbered(files)
  items[0].name = 'root'
  items.push({ id: 3, parent: 1, name: 'private-dir', isFolder: true, count: 0 })
  const lines = []
  let nextNumber = FIRST_NUMBER + items.length

  const putBytes = (id, bytes, isScattered) => {
    let at = 0
    for (const { first, count } of putInBlocks(blocks, bytes, isScattered)) {
      lines.push([keyOf(id, PIECE, row(at)), row(count * BLOCK, first, 0)])
      at += count * BLOCK
    }
  }
  const sizesOf = bytes => row(bytes.length, roundUp(bytes.length, BLOCK), 0, 0, 0)

  const putAttribute = (id, title, data, isScattered) => {
    const key = keyOf(id, ATTRIBUTE, bytesWith(2, { 0: le16(title.length + 1) }), Buffer.from(`${title}\0`))
    if (data.length < 3000) return lines.push([key, Buffer.concat([bytesWith(4, { 0: le16(2), 2: le16(data.length) }), data])])
    // A long one has a number of its own, like a file.
    const own = nextNumber++
    lines.push([key, Buffer.concat([bytesWith(4, { 0: le16(1), 2: le16(48) }), row(own), sizesOf(data)])])
    return putBytes(own, data, isScattered)
  }

  for (const item of items) {
    const { id, parent, name: title, isFolder, isLink, isPacked, isScattered, resources } = item
    const bytes = (!isLink && item.bytes) || Buffer.alloc(0)
    const attributes = isLink ? { 'com.apple.fs.symlink': Buffer.concat([item.bytes, Buffer.alloc(1)]) } : (item.attributes ?? {})
    const named = Buffer.from(`${title}\0`)
    const about = bytesWith(92, { 0: le64(parent), 8: le64(id), 56: le32(isFolder ? item.count : 1), 80: le16(modeOf(item)) })
    if (isPacked) put(about, { 48: le32(0x40000), 68: le32(0x20), 84: le64(attributes['com.apple.decmpfs'].readBigUInt64LE(8)) })
    // The name is one of the further fields, and the size of a file another one behind it.
    const fields = [padded(named, 8), ...(isFolder ? [] : [sizesOf(bytes)])]
    const table = bytesWith(4 + fields.length * 4, { 0: le16(fields.length), 2: le16(Buffer.concat(fields).length), 4: u8(4), 5: u8(2), 6: le16(named.length) })
    if (!isFolder) put(table, { 8: u8(8), 9: u8(32), 10: le16(40) })
    lines.push([keyOf(id, FILE), Buffer.concat([about, table, ...fields])])

    const hash = bytesWith(4, { 0: le32(((crc32(named) << 10) | named.length) >>> 0) })
    const entry = keyOf(parent, ENTRY, isOld ? bytesWith(2, { 0: le16(named.length) }) : hash, named)
    lines.push([entry, Buffer.concat([row(id, 0), bytesWith(2, { 0: le16(isFolder ? 4 : isLink ? 10 : 8) })])])
    putBytes(id, bytes, isScattered)
    for (const [attribute, data] of Object.entries(attributes)) putAttribute(id, attribute, data)
    if (resources) putAttribute(id, 'com.apple.ResourceFork', resources, isScattered)
  }

  // Sorted by number, then by what a line says, then by the rest of the key: a hash or a place as a number, a name by its letters.
  const orderOf = key => {
    const start = key.readBigUInt64LE(0)
    const kind = Number(start >> 60n)
    const rest = kind === PIECE ? key.readBigUInt64LE(8) : kind === ENTRY && !isOld ? BigInt(key.readUInt32LE(8)) : 0n
    return ((((start & 0x0fffffffffffffffn) << 4n) | BigInt(kind)) << 64n) | rest
  }
  const orders = new Map(lines.map(([key]) => [key, orderOf(key)]))
  lines.sort(([a], [b]) => compare(orders.get(a), orders.get(b)) || Buffer.compare(a.subarray(10), b.subarray(10)))

  const places = new Map()
  const putNode = (node, kind, subkind) => {
    const id = 1200 + places.size
    places.set(id, blocks.push(sealed(node, id, kind, subkind)) - 1)
    return id
  }
  const top = apfsTree(lines, { subkind: 14, putNode })
  const map = mapOf(places)
  const folderCount = items.filter(item => item.isFolder).length
  const head = bytesWith(BLOCK, {
    32: be32(0x41505342),
    36: le32(index),
    40: le64(2),
    56: le64(isOld ? PLAIN_NAMES : isSensitive ? EXACT : FOLDED),
    116: le32(2),
    120: le32(0x40000002),
    124: le32(0x40000002),
    128: le64(map),
    136: le64(top),
    176: le64(nextNumber),
    184: le64(items.length - folderCount),
    192: le64(folderCount - 2),
    264: le64(1),
  })
  head.write(name, 704)
  return blocks.push(sealed(head, number, 13)) - 1
}

/* ---- A file as the file system itself packs it: how stands in an attribute, and what is long in the resources. */

const PART = 65536
const ZLIB_OUTSIDE = 4

export function packedFile(bytes, kind, pack) {
  const about = Buffer.concat([Buffer.from('fpmc'), bytesWith(12, { 0: le32(kind), 4: le64(bytes.length) })])
  const parts = Array.from({ length: Math.ceil(bytes.length / PART) }, (_, i) => pack(bytes.subarray(i * PART, (i + 1) * PART)))
  if (kind % 2) return { isPacked: true, attributes: { 'com.apple.decmpfs': Buffer.concat([about, ...parts]) } }

  const attributes = { 'com.apple.decmpfs': about }
  const all = Buffer.concat(parts)
  const startsFrom = size => parts.map((_, i) => size + parts.slice(0, i).reduce((sum, part) => sum + part.length, 0))
  if (kind !== ZLIB_OUTSIDE) {
    const size = (parts.length + 1) * 4
    const table = [...startsFrom(size), size + all.length].map(start => bytesWith(4, { 0: le32(start) }))
    return { isPacked: true, attributes, resources: Buffer.concat([...table, all]) }
  }
  // With zlib it is a real resource, with a head before it and a list of resources behind it.
  const table = [bytesWith(4, { 0: le32(parts.length) }), ...startsFrom(4 + parts.length * 8).map((start, i) => bytesWith(8, { 0: le32(start), 4: le32(parts[i].length) }))]
  const resource = Buffer.concat([...table, all])
  const head = bytesWith(260, { 0: be32(256), 4: be32(260 + resource.length), 8: be32(4 + resource.length), 12: be32(50), 256: be32(resource.length) })
  const list = bytesWith(50, { 24: be16(28), 26: be16(50), 30: be32(0x636d7066), 36: be16(10), 38: be16(1), 40: be16(0xffff) })
  return { isPacked: true, attributes, resources: Buffer.concat([head, resource, list]) }
}

/* ---- A disk with a map and one volume on it, as { bytes, parts }. */

const partOf = (name, first, count) => ({ name, first, count })
const sectorsIn = bytes => bytes.length / SECTOR

export function withNewMap(volume, kind = 'Apple_HFS') {
  const START = 40
  const count = sectorsIn(volume)
  const last = START + count + 33
  const lines = Buffer.alloc(128 * 128, 0)
  Buffer.from(kind === 'Apple_HFS' ? '005346480000aa11aa1100306543ecac' : 'ef57347c0000aa11aa1100306543ecac', 'hex').copy(lines)
  lines.fill(0x11, 16, 32)
  row(START, START + count - 1).copy(lines, 32)
  Buffer.from('disk image', 'utf16le').copy(lines, 56)
  const head = bytesWith(SECTOR, { 8: le32(0x10000), 12: le32(92), 24: le64(1), 32: le64(last), 40: le64(34), 48: le64(last - 34), 72: le64(2), 80: le32(128), 84: le32(128), 88: le32(crc32(lines)) })
  head.write('EFI PART')
  put(head, { 16: le32(crc32(head.subarray(0, 92))) })
  const oldMap = bytesWith(SECTOR, { 450: u8(0xee), 454: le32(1), 458: le32(last), 510: be16(0x55aa) })
  return {
    bytes: Buffer.concat([oldMap, head, lines, Buffer.alloc(6 * SECTOR), volume, Buffer.alloc(34 * SECTOR)]),
    parts: [
      partOf('Protective Master Boot Record (MBR : 0)', 0, 1),
      partOf('GPT Header (Primary GPT Header : 1)', 1, 1),
      partOf('GPT Partition Data (Primary GPT Table : 2)', 2, 32),
      partOf(' (Apple_Free : 3)', 34, 6),
      partOf(`disk image (${kind} : 4)`, START, count),
      partOf(' (Apple_Free : 5)', START + count, 34),
    ],
  }
}

export function withAppleMap(volume) {
  const START = 64
  const count = sectorsIn(volume)
  const line = (name, kind, first, size) => {
    const bytes = bytesWith(SECTOR, { 0: be16(0x504d), 4: be32(2), 8: be32(first), 12: be32(size) })
    bytes.write(name, 16)
    bytes.write(kind, 48)
    return bytes
  }
  const driver = bytesWith(SECTOR, { 0: be16(0x4552), 2: be16(SECTOR), 4: be32(START + count) })
  const map = Buffer.concat([line('Apple', 'Apple_partition_map', 1, 63), line('disk image', 'Apple_HFS', START, count), Buffer.alloc(61 * SECTOR)])
  return {
    bytes: Buffer.concat([driver, map, volume]),
    parts: [partOf('Driver Descriptor Map (DDM : 0)', 0, 1), partOf('Apple (Apple_partition_map : 1)', 1, 63), partOf('disk image (Apple_HFS : 2)', START, count)],
  }
}

export function withOldMap(volume) {
  const START = 8
  const map = bytesWith(SECTOR, { 450: u8(0xaf), 454: le32(START), 458: le32(sectorsIn(volume)), 510: be16(0x55aa) })
  return { bytes: Buffer.concat([map, Buffer.alloc((START - 1) * SECTOR), volume]), parts: [] }
}

export const withoutMap = volume => ({ bytes: volume, parts: [partOf('whole disk (Apple_HFS : 0)', 0, sectorsIn(volume))] })

/* ---- The shell: chunks one after the other, then a list of them, then 512 bytes about everything. */

export const PACKERS = {
  plain: { kind: 1, pack: bytes => bytes },
  zlib: { kind: 0x80000005, pack: bytes => deflateSync(bytes) },
  adc: { kind: 0x80000004, pack: packAdc },
}
/* Chunks without anything in them. Both mean the same to whoever reads them, but only the first kind is part of the checksum. */
const EMPTY = 0
const FREE = 2
const NOTE = 0x7ffffffe
const LAST = 0xffffffff

/** `packerOf` says for a chunk how it is packed: { kind, pack } as in PACKERS. `base` is a place of its own that a table counts
 * from, as on old images. */
export function udif({ bytes, parts }, { packerOf = () => PACKERS.zlib, chunkSize = 65536, base = 0 } = {}) {
  const chunks = [Buffer.alloc(base)]
  let end = 0
  const tableOf = ({ first, count }, number) => {
    const lineOf = (kind, sector, sectors, length) => bytesWith(40, { 0: be32(kind), 12: be32(sector), 20: be32(sectors), 28: be32(end), 36: be32(length) })
    const lines = [lineOf(NOTE, 0, 0, 0)]
    let sum = 0
    for (let sector = 0; sector < count; sector += chunkSize / SECTOR) {
      const sectors = Math.min(chunkSize / SECTOR, count - sector)
      const chunk = bytes.subarray((first + sector) * SECTOR, (first + sector + sectors) * SECTOR)
      const isEmpty = chunk.every(byte => !byte)
      const { kind, pack } = isEmpty ? { kind: sector % 3 ? EMPTY : FREE, pack: () => Buffer.alloc(0) } : packerOf(chunk)
      const packed = pack(chunk)
      if (kind !== FREE) sum = crc32(chunk, sum)
      lines.push(lineOf(kind, sector, sectors, packed.length))
      chunks.push(packed)
      end += packed.length
    }
    lines.push(lineOf(LAST, count, 0, 0))
    const head = { 4: be32(1), 12: be32(first), 20: be32(count), 28: be32(base), 32: be32(2056), 36: be32(number), 64: be32(2), 68: be32(32), 72: be32(sum), 200: be32(lines.length) }
    const table = Buffer.concat([bytesWith(204, head), ...lines])
    table.write('mish')
    return table
  }
  const blkx = parts.map((part, i) => ({ Attributes: '0x0050', CFName: part.name, Data: tableOf(part, i), ID: String(i - 1), Name: part.name }))
  const list = xmlList({ 'resource-fork': { blkx, plst: [{ Attributes: '0x0050', Data: Buffer.alloc(32), ID: '0', Name: '' }] } })
  const size = base + end
  const about = { 4: be32(4), 8: be32(SECTOR), 12: be32(1), 36: be32(size), 56: be32(1), 60: be32(1), 220: be32(size), 228: be32(list.length), 488: be32(1), 496: be32(sectorsIn(bytes)) }
  const foot = bytesWith(SECTOR, about)
  foot.write('koly')
  return Buffer.concat([...chunks, list, foot])
}

/** The first packing that disk images had: new bytes, or copies of what came before in the short and in the long way. */
function packAdc(bytes) {
  const out = []
  const seen = new Map()
  let fresh = []
  const writeFresh = () => {
    for (; fresh.length; fresh = fresh.slice(128)) out.push(0x80 | (Math.min(128, fresh.length) - 1), ...fresh.slice(0, 128))
  }
  for (let at = 0; at < bytes.length; ) {
    const next = bytes.toString('latin1', at, at + 4)
    const from = seen.get(next) ?? -Infinity
    seen.set(next, at)
    let count = 0
    if (at - from <= 65536) while (count < 67 && at + count < bytes.length && bytes[from + count] === bytes[at + count]) count++
    if (count < 4) {
      fresh.push(bytes[at++])
      continue
    }
    writeFresh()
    const distance = at - from - 1
    if (count <= 18 && distance < 1024) out.push(((count - 3) << 2) | (distance >> 8), distance & 255)
    else out.push(0x40 | (count - 4), distance >> 8, distance & 255)
    at += count
  }
  writeFresh()
  return Buffer.from(out)
}
