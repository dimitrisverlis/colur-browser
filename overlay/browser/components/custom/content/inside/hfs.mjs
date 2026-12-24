/* HFS+, the file system of most disk images, and HFSX, the same with names that tell capital letters from small ones. Only as
 * much of it as it takes to find a program: what lies in a folder, and the bytes of a file. */

import { bytesAt, must, openInside, viewOf, wide } from './limits.mjs'
import { IS_PACKED, PACKING, unpackFile } from './packed-file.mjs'

/* The letters at the beginning of a volume: BD, H+ and HX. */
const OLD_HFS = 0x4244
const HFS_PLUS = 0x482b
const HFSX = 0x4858

/* Files of the file system itself, and the two parts that every file has. */
const EXTENTS = 3
const CATALOG = 4
const ATTRIBUTES = 8
const DATA = 0
const RESOURCES = 255

/** The folder in which everything else lies, and the one in which that folder itself has its name. */
const TOP = 2
const ABOVE = 1

/* What a line of the catalog is about. */
const FOLDER = 1
const FILE = 2

/* Nodes of a tree. */
const LEAF = -1
const INDEX = 0
const NODE_HEAD = 14
const DEEPEST = 12

/** The volume that begins at this place, or nothing if there is none. */
export async function openHfs(disk, start, allowance) {
  const headAt = async place => viewOf(await bytesAt(disk, place + 1024, 512))
  let place = start
  let head = await headAt(place)
  if (head.getUint16(0) === OLD_HFS && head.getUint16(124) === HFS_PLUS) {
    // Until about 2002 a volume lay inside of an older one, for Macs that only knew that.
    place += head.getUint16(28) * 512 + head.getUint16(126) * head.getUint32(20)
    head = await headAt(place)
  }
  const mark = head.getUint16(0)
  return mark === HFS_PLUS || mark === HFSX ? newVolume(disk, place, head, allowance) : null
}

/** Where a part of a file lies: its size in bytes, and the first eight pieces, counted in blocks of the volume. */
const forkAt = (view, at, id, kind = DATA) => ({ id, kind, size: wide(view, at), pieces: piecesAt(view, at + 16) })

const piecesAt = (view, at) =>
  Array.from({ length: 8 }, (_, i) => ({ first: view.getUint32(at + i * 8), count: view.getUint32(at + i * 8 + 4) })).filter(piece => piece.count)

async function newVolume(disk, start, head, allowance) {
  const blockSize = head.getUint32(40)
  must(blockSize >= 512 && blockSize <= 2 ** 20)

  /* ---- The bytes of a file, wherever its pieces lie. */

  function openFork(fork) {
    const pieces = [...fork.pieces]
    async function read(offset, length) {
      const out = new Uint8Array(length)
      let filled = 0
      let pieceStart = 0
      let blocks = 0
      for (let i = 0; filled < length; i++) {
        if (i === pieces.length) pieces.push(...(await furtherPieces(fork, blocks)))
        allowance.take('pieces')
        const { first, count } = pieces[i]
        const pieceEnd = pieceStart + count * blockSize
        const from = offset + filled
        if (from < pieceEnd) {
          const part = Math.min(length - filled, pieceEnd - from)
          out.set(await bytesAt(disk, start + first * blockSize + from - pieceStart, part), filled)
          filled += part
        }
        pieceStart = pieceEnd
        blocks += count
      }
      return out
    }
    return { size: fork.size, read }
  }

  /** A file in more than eight pieces has the others in a tree, by the number of blocks that come before them. */
  async function furtherPieces({ id, kind }, blocks) {
    must(id !== EXTENTS)
    extents ??= await openTree(forkAt(head, 192, EXTENTS))
    const orderOf = (view, at) => view.getUint32(at + 4) - id || view.getUint8(at + 2) - kind || view.getUint32(at + 8) - blocks
    for await (const { view, data } of linesFor(extents, orderOf)) {
      const pieces = piecesAt(view, data)
      must(pieces.length)
      return pieces
    }
    return must(false)
  }

  /* ---- Trees: the catalog of all folders and files, and two smaller ones. */

  async function openTree(fork) {
    const file = openFork(fork)
    const view = viewOf(await bytesAt(file, 0, 512))
    const nodeSize = view.getUint16(NODE_HEAD + 18)
    must(nodeSize >= 512 && nodeSize <= 32768)
    const hasShortKeys = (view.getUint32(NODE_HEAD + 38) & 4) !== 0
    return {
      top: view.getUint32(NODE_HEAD + 2),
      longestKey: hasShortKeys ? 0 : view.getUint16(NODE_HEAD + 20),
      async node(number) {
        allowance.take('nodes')
        return viewOf(await bytesAt(file, number * nodeSize, nodeSize))
      },
    }
  }

  /** The lines of a tree that belong to the wanted place. orderOf() says of a key whether it comes before that place (below 0),
   * belongs to it (0), or comes after it. */
  async function* linesFor(tree, orderOf) {
    let node = await tree.node(tree.top)
    for (let depth = 0; node.getInt8(8) !== LEAF; depth++) {
      must(node.getInt8(8) === INDEX && depth < DEEPEST)
      let below = 0
      for (const { at, data } of linesIn(node)) {
        // What belongs to the place can begin in the middle of the node before.
        if (below && orderOf(node, at) >= 0) break
        below = node.getUint32(tree.longestKey ? at + 2 + tree.longestKey : data)
      }
      node = await tree.node(below)
    }
    for (;;) {
      for (const line of linesIn(node)) {
        const order = orderOf(node, line.at)
        if (order > 0) return
        if (order === 0) yield line
      }
      const next = node.getUint32(0)
      if (!next) return
      node = await tree.node(next)
      must(node.getInt8(8) === LEAF)
    }
  }

  /** Each line is a key and what belongs to it. Where the lines begin stands at the end of the node, from the back to the front. */
  function* linesIn(view) {
    const count = view.getUint16(10)
    allowance.take('lines', count)
    for (let i = 1; i <= count; i++) {
      const at = view.getUint16(view.byteLength - i * 2)
      const size = view.getUint16(at)
      yield { view, at, data: at + 2 + size + (size & 1) }
    }
  }

  let extents = null
  let attributes = null
  const catalog = await openTree(forkAt(head, 272, CATALOG))

  /* ---- Folders and files */

  /** Everything that lies in a folder. The catalog is sorted by folders, so all of it stands together. */
  async function list({ id }) {
    const found = []
    for await (const { view, at, data } of linesFor(catalog, (node, key) => node.getUint32(key + 2) - id)) {
      const kind = view.getUint16(data)
      if (kind !== FOLDER && kind !== FILE) continue
      allowance.take('names')
      const entry = { name: nameAt(view, at + 6), id: view.getUint32(data + 8), isFolder: kind === FOLDER }
      if (kind === FILE) {
        entry.isPacked = (view.getUint8(data + 41) & IS_PACKED) !== 0
        entry.data = forkAt(view, data + 88, entry.id)
        entry.resources = forkAt(view, data + 168, entry.id, RESOURCES)
      }
      found.push(entry)
    }
    return found
  }

  async function open(file) {
    if (!file.isPacked) return openFork(file.data)
    return unpackFile(await attributeOf(file.id, PACKING), () => openFork(file.resources), allowance)
  }

  /** A small attribute of a file lies in a tree of its own, by the number of the file. */
  async function attributeOf(id, name) {
    attributes ??= await openTree(forkAt(head, 352, ATTRIBUTES))
    for await (const { view, at, data } of linesFor(attributes, (node, key) => node.getUint32(key + 4) - id)) {
      if (nameAt(view, at + 12) !== name) continue
      must(view.getUint32(data) === 0x10)
      return openInside(new Uint8Array(view.buffer, view.byteOffset + data + 16, view.getUint32(data + 12)))
    }
    return must(false)
  }

  const [top] = await list({ id: ABOVE })
  return { name: top?.name ?? '', top: { id: TOP, isFolder: true }, list, open }
}

/** Names are written as a count and as many letters of 16 bits. */
function nameAt(view, at) {
  const length = view.getUint16(at)
  must(length < 256)
  return String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint16(at + 2 + i * 2)))
}
