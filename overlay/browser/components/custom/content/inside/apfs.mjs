/* APFS, the file system of newer Macs, as far as it takes to find a program: what lies in a folder, and the bytes of a file.
 * It never writes over anything that is still in use. So most things have a number instead of a place, and a tree says in
 * which block each of them stands now. */

import { bytesAt, must, openInside, viewOf, wide } from './limits.mjs'
import { IS_PACKED, PACKING, unpackFile } from './packed-file.mjs'

/* The letters NXSB and APSB, which stand at this place in the head of a container and of a volume. */
const CONTAINER = 0x4e585342
const VOLUME = 0x41505342
const MARK = 32
/** When a block was written, as a number that grows with every change. */
const TIME = 16

/** So many places a container may have for its own head. Those of disk images have eight or a few more. */
const MOST_HEADS = 512
const MOST_VOLUMES = 100
const DEEPEST = 12

/* What a node of a tree says about itself. */
const IS_TOP = 1
const IS_LEAF = 2
const HAS_FIXED_SIZES = 4
const NODE_HEAD = 56
/** So many bytes about the whole tree stand at the end of its topmost node. */
const TREE_FOOT = 40

/* What a line in the tree of a volume is about. */
const FILE = 3
const ATTRIBUTE = 4
const PIECE = 8
const ENTRY = 9

/* What an entry of a folder leads to. */
const TO_FOLDER = 4
const TO_FILE = 8

/** The folder in which everything else lies. */
const TOP = 2

/* Marks on a volume, on a line about a place, and on an attribute. */
const HAS_HASHED_NAMES = 1 | 8
const IS_READABLE = 1
const IS_GONE = 1
const IS_ELSEWHERE = 1

/** The number of the field in which the size of a file stands. */
const SIZE_FIELD = 8

/** All volumes of the container that begins at this place. Mostly there is one, and none if this is something else. */
export async function openApfs(disk, start, allowance) {
  const first = viewOf(await bytesAt(disk, start, 4096))
  if (first.getUint32(MARK) !== CONTAINER) return []
  const blockSize = first.getUint32(36, true)
  must(blockSize >= 4096 && blockSize <= 65536)
  const container = { disk, start, blockSize, allowance }

  const head = await newestHead(container, first)
  const time = bigAt(head, TIME)
  const placeOf = await openMap(container, wide(head, 160, true), time)
  const volumes = []
  for (let i = 0; i < MOST_VOLUMES; i++) {
    const number = wide(head, 184 + i * 8, true)
    // One that cannot be opened says nothing about the others.
    if (number) volumes.push(await openVolume(container, await placeOf(number), time).catch(() => null))
  }
  return volumes.filter(Boolean)
}

async function blockAt({ disk, start, blockSize, allowance }, number) {
  allowance.take('nodes')
  return viewOf(await bytesAt(disk, start + number * blockSize, blockSize))
}

/** The container writes its head anew after every change, always at another place. The newest one that is whole counts. */
async function newestHead(container, first) {
  const count = first.getUint32(104, true)
  const base = wide(first, 112, true)
  const heads = [await blockAt(container, 0)]
  if (count <= MOST_HEADS) for (let i = 0; i < count; i++) heads.push(await blockAt(container, base + i))
  const newest = heads
    .filter(view => view.getUint32(MARK) === CONTAINER)
    .sort((a, b) => bigAt(b, TIME) - bigAt(a, TIME))
    .find(isWhole)
  must(newest)
  return newest
}

/** Whether the sum over a block is the one that stands at its beginning. */
function isWhole(view) {
  const most = 2 ** 32 - 1
  let low = 0
  let high = 0
  for (let at = 8; at < view.byteLength; at += 4) {
    low = (low + view.getUint32(at, true)) % most
    high = (high + low) % most
  }
  const check = most - ((low + high) % most)
  return view.getUint32(0, true) === check && view.getUint32(4, true) === most - ((low + check) % most)
}

/** A number of 64 bits that is only compared, so it need not be exact when it is huge. */
const bigAt = (view, at) => view.getUint32(at + 4, true) * 2 ** 32 + view.getUint32(at, true)

/* ---- Trees */

/** A table at the beginning of the node says for each line where its key stands, counted from the front, and what belongs to
 * the key, counted from the end. */
function linesIn(view, allowance) {
  const count = view.getUint32(36, true)
  allowance.take('lines', count)
  const flags = view.getUint16(32, true)
  const isFixed = (flags & HAS_FIXED_SIZES) !== 0
  const table = NODE_HEAD + view.getUint16(40, true)
  const keys = table + view.getUint16(42, true)
  const end = view.byteLength - (flags & IS_TOP ? TREE_FOOT : 0)
  return Array.from({ length: count }, (_, i) => {
    const line = table + i * (isFixed ? 4 : 8)
    return { view, key: keys + view.getUint16(line, true), data: end - view.getUint16(line + (isFixed ? 2 : 4), true) }
  })
}

/** The lines of a tree that belong to the wanted place. orderOf() says of a key whether it comes before that place (below 0),
 * belongs to it (0), or comes after it. A node only knows the ones below it, so the way back is kept in a list. */
async function* linesFor(container, top, placeOf, orderOf) {
  const ways = []
  let node = await blockAt(container, await placeOf(top))
  for (;;) {
    const lines = linesIn(node, container.allowance)
    if (node.getUint16(32, true) & IS_LEAF) {
      for (const line of lines) {
        const order = orderOf(node, line.key)
        if (order > 0) return
        if (order === 0) yield line
      }
    } else {
      must(ways.length < DEEPEST)
      // What belongs to the place can begin in the middle of the node before.
      const after = lines.findIndex(({ key }, i) => i > 0 && orderOf(node, key) >= 0)
      ways.push(lines.slice((after < 0 ? lines.length : after) - 1))
    }
    while (ways.length && !ways.at(-1).length) ways.pop()
    if (!ways.length) return
    const { view, data } = ways.at(-1).shift()
    node = await blockAt(container, await placeOf(wide(view, data, true)))
  }
}

/** Says for a number in which block the thing stands now. There may be lines about older times too. */
async function openMap(container, place, time) {
  const top = wide(await blockAt(container, place), 48, true)
  return async number => {
    let found = null
    for await (const { view, key, data } of linesFor(container, top, block => block, (node, at) => bigAt(node, at) - number)) {
      if (bigAt(view, key + 8) > time) break
      found = view.getUint32(data, true) & IS_GONE ? null : wide(view, data + 8, true)
    }
    must(found)
    return found
  }
}

/* ---- Volumes */

async function openVolume(container, place, time) {
  const { allowance, blockSize } = container
  const head = await blockAt(container, place)
  must(head.getUint32(MARK) === VOLUME && head.getUint32(264, true) & IS_READABLE)
  const hasHashedNames = (head.getUint32(56, true) & HAS_HASHED_NAMES) !== 0
  const placeOf = await openMap(container, wide(head, 128, true), time)
  const top = wide(head, 136, true)

  /** The lines about one thing. Its number stands in the lower 60 bits of a key, and what the line is about in the other four. */
  const linesAbout = (id, kind) =>
    linesFor(container, top, placeOf, (view, key) => (view.getUint32(key + 4, true) & 0xfffffff) * 2 ** 32 + view.getUint32(key, true) - id || (view.getUint8(key + 7) >> 4) - kind)

  /** Everything that lies in a folder. */
  async function list({ id }) {
    const found = []
    for await (const { view, key, data } of linesAbout(id, ENTRY)) {
      allowance.take('names')
      const kind = view.getUint16(data + 16, true) & 15
      if (kind !== TO_FOLDER && kind !== TO_FILE) continue
      const name = hasHashedNames ? nameAt(view, key + 12, view.getUint32(key + 8, true) & 1023) : nameAt(view, key + 10, view.getUint16(key + 8, true))
      found.push({ name, id: wide(view, data, true), isFolder: kind === TO_FOLDER })
    }
    return found
  }

  async function open({ id }) {
    for await (const { view, data } of linesAbout(id, FILE)) {
      if (!(view.getUint32(data + 68, true) & IS_PACKED)) return openBytes(wide(view, data + 8, true), sizeAt(view, data + 92))
      return unpackFile(await attributeOf(id, PACKING), () => attributeOf(id, 'com.apple.ResourceFork'), allowance)
    }
    return must(false)
  }

  async function attributeOf(id, name) {
    for await (const { view, key, data } of linesAbout(id, ATTRIBUTE)) {
      if (nameAt(view, key + 10, view.getUint16(key + 8, true)) !== name) continue
      // A long one has a number and pieces of its own, like a file.
      if (view.getUint16(data, true) & IS_ELSEWHERE) return openBytes(wide(view, data + 4, true), wide(view, data + 12, true))
      return openInside(new Uint8Array(view.buffer, view.byteOffset + data + 4, view.getUint16(data + 2, true)))
    }
    return must(false)
  }

  /** The bytes with this number, wherever their pieces lie. Between them there may be nothing at all, which means zeros. */
  async function openBytes(id, size) {
    const pieces = []
    for await (const { view, key, data } of linesAbout(id, PIECE)) {
      allowance.take('pieces')
      const at = wide(view, key + 8, true)
      const length = (view.getUint32(data + 4, true) & 0xffffff) * 2 ** 32 + view.getUint32(data, true)
      pieces.push({ at, end: at + length, first: wide(view, data + 8, true) })
    }
    async function read(offset, length) {
      const out = new Uint8Array(length)
      for (const { at, end, first } of pieces) {
        const from = Math.max(offset, at)
        const to = Math.min(offset + length, end)
        if (from < to && first) out.set(await bytesAt(container.disk, container.start + first * blockSize + from - at, to - from), from - offset)
      }
      return out
    }
    return { size, read }
  }

  return { name: nameAt(head, 704, 256), top: { id: TOP, isFolder: true }, list, open }
}

/** Names end with a zero. */
const nameAt = (view, at, length) => new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + at, length)).split('\0', 1)[0]

/** The size of a file is one of its further fields. First stands a table of all of them, then what is in them, each filled up
 * to a multiple of 8 bytes. */
function sizeAt(view, start) {
  const count = view.getUint16(start, true)
  let at = start + 4 + count * 4
  for (let i = 0; i < count; i++) {
    const line = start + 4 + i * 4
    if (view.getUint8(line) === SIZE_FIELD) return wide(view, at, true)
    at += (view.getUint16(line + 2, true) + 7) & ~7
  }
  return 0
}
