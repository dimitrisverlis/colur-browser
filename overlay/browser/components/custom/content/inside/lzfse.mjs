/* Unpacks a chunk that is packed with LZFSE, Apple's own packing. It is a row of blocks. The larger ones hold new bytes in one
 * part and in another part how many of them to take, how many to copy from before, and from how far. Both are written in
 * codes that lead from one state to the next, and they are read from their end to their beginning. */

import { must, viewOf, withSpare } from './limits.mjs'
import { unpackLzvn } from './lzvn.mjs'

/* The first four bytes of a block: "bvx" and one more. */
const END = 0x24787662
const PLAIN = 0x2d787662
const LZVN = 0x6e787662
const CODED = 0x32787662

/* A number is a symbol and as many plain bits as belong to that symbol. How many bytes to take, to copy, and from how far: */
const newKind = (states, extra) => {
  let next = 0
  return { states, extra: Uint8Array.from(extra), starts: Uint32Array.from(extra, bits => (next += 2 ** bits) - 2 ** bits) }
}
const TAKE = newKind(64, [...Array(16).fill(0), 2, 3, 5, 8])
const COPY = newKind(64, [...Array(16).fill(0), 3, 5, 8, 11])
const DISTANCE = newKind(256, Array.from({ length: 64 }, (_, symbol) => symbol >> 2))
const BYTE = { states: 1024, extra: Array(256).fill(0) }

/** The new bytes were written by four states in turn. */
const TURNS = 4
const HEADER = 32

/** Fills `out` and says after each block how far it is. */
export function* unpackLzfse(packed, out) {
  const bytes = withSpare(packed)
  const view = viewOf(bytes)
  let filled = 0
  for (let at = 0; ; ) {
    must(at + 4 <= packed.length)
    const kind = view.getUint32(at, true)
    if (kind === END) return
    const end = filled + view.getUint32(at + 4, true)
    // A block without anything in it costs as much as a full one.
    must(end > filled && end <= out.length)
    if (kind === CODED) at = unpackCoded(view, bytes, at, packed.length, out, filled, end)
    else {
      must(kind === PLAIN || kind === LZVN)
      const from = at + (kind === PLAIN ? 8 : 12)
      at = from + (kind === PLAIN ? end - filled : view.getUint32(at + 8, true))
      must(at <= packed.length)
      if (kind === PLAIN) out.set(bytes.subarray(from, at), filled)
      else unpackLzvn(bytes.subarray(from, at), out, filled, end)
    }
    filled = end
    yield filled
  }
}

/** Unpacks one block and says where the next one begins. */
function unpackCoded(view, bytes, start, limit, out, filled, end) {
  const head = readHead(view, start)
  const byteEnd = start + head.size + head.byteLength
  const orderEnd = byteEnd + head.orderLength
  must(head.size >= HEADER && orderEnd <= limit)
  // A symbol can cost no bits at all. So what the numbers ask for is measured by what comes out of them.
  must(head.byteCount < end - filled + TURNS && head.orderCount <= end - filled)
  const [take, copy, distance, byte] = readTables(view, start + HEADER, start + head.size)
  const fresh = readBytes(new Backwards(view, start + head.size, byteEnd, head.byteBits), byte, head.byteStates, head.byteCount)

  const bits = new Backwards(view, byteEnd, orderEnd, head.orderBits)
  take.state = head.takeState
  copy.state = head.copyState
  distance.state = head.distanceState
  let used = 0
  let from = 0
  for (let i = 0; i < head.orderCount; i++) {
    let taken = numberFrom(take, bits)
    let copied = numberFrom(copy, bits)
    // Zero means: as far as the last time.
    from = numberFrom(distance, bits) || from
    must(used + taken <= fresh.length && filled + taken + copied <= end)
    for (; taken > 0; taken--) out[filled++] = fresh[used++]
    must(!copied || (from > 0 && from <= filled))
    for (; copied > 0; copied--, filled++) out[filled] = out[filled - from]
  }
  must(filled === end)
  return orderEnd
}

/** The numbers at the beginning of a block stand one after the other in 24 bytes, each with as many bits as it needs. */
function readHead(view, start) {
  let at = (start + 8) * 8
  const next = count => {
    let value = 0
    for (let i = 0; i < count; i++, at++) value += ((view.getUint8(at >>> 3) >> (at & 7)) & 1) * 2 ** i
    return value
  }
  const byteCount = next(20)
  const byteLength = next(20)
  const orderCount = next(20)
  const byteBits = next(3) - 7
  at++
  const byteStates = Array.from({ length: TURNS }, () => next(10))
  const orderLength = next(20)
  const orderBits = next(3) - 7
  at++
  return { byteCount, byteLength, orderCount, byteBits, byteStates, orderLength, orderBits, size: next(32), takeState: next(10), copyState: next(10), distanceState: next(10) }
}

/** How often each symbol appears stands behind the head, short for what is rare. The four tables follow from that. */
function readTables(view, start, end) {
  let at = start * 8
  const next = () => {
    if (at >= end * 8) return 0
    const bits = view.getUint32(at >>> 3, true) >>> (at & 7)
    const take = (count, value) => {
      at += count
      return value
    }
    if ((bits & 1) === 0) return take(2, (bits >> 1) & 1)
    if ((bits & 2) === 0) return take(3, 2 + ((bits >> 2) & 1))
    if ((bits & 4) === 0) return take(5, 4 + ((bits >> 3) & 3))
    if ((bits & 8) === 0) return take(8, 8 + ((bits >> 4) & 15))
    return take(14, 24 + ((bits >> 4) & 1023))
  }
  return [TAKE, COPY, DISTANCE, BYTE].map(kind => newTable(kind, kind.extra.length, next))
}

/** Each symbol has as many states as it is frequent. A state says which symbol is meant, and how many bits and which start
 * lead to the next state. */
function newTable(kind, symbolCount, next) {
  const { states } = kind
  const table = { ...kind, symbols: new Uint8Array(states), bits: new Uint8Array(states), nexts: new Int16Array(states), state: 0 }
  let state = 0
  for (let symbol = 0; symbol < symbolCount; symbol++) {
    const count = next()
    must(state + count <= states)
    if (!count) continue
    const bits = Math.clz32(count) - Math.clz32(states)
    // The first ones need all of these bits, the others one less.
    const long = ((2 * states) >> bits) - count
    for (let i = 0; i < count; i++, state++) {
      table.symbols[state] = symbol
      table.bits[state] = i < long ? bits : bits - 1
      table.nexts[state] = i < long ? ((count + i) << bits) - states : (i - long) << (bits - 1)
    }
  }
  return table
}

/** Takes bits from the end of its bytes to their beginning. */
class Backwards {
  constructor(view, start, end, unused) {
    this.view = view
    this.start = start * 8
    this.at = end * 8 + unused
    must(this.at >= this.start)
  }

  take(count) {
    this.at -= count
    must(this.at >= this.start)
    return (this.view.getUint32(this.at >>> 3, true) >>> (this.at & 7)) & ((1 << count) - 1)
  }
}

function numberFrom(table, bits) {
  const { state } = table
  const symbol = table.symbols[state]
  table.state = table.nexts[state] + bits.take(table.bits[state])
  return table.starts[symbol] + bits.take(table.extra[symbol])
}

function readBytes(bits, { symbols, bits: counts, nexts }, states, count) {
  const bytes = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const state = states[i % TURNS]
    bytes[i] = symbols[state]
    states[i % TURNS] = nexts[state] + bits.take(counts[state])
  }
  return bytes
}
