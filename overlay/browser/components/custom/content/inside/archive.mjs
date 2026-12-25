/* Looks into what Google has written about somebody's Chrome (google-archive.sys.mjs): a zip file with their favourites as a web
 * page, and with their history and their open pages as very long lists. The files in it have other names in every language, so only
 * what stands in them counts. It works beside the browser, and hands over a part at a time. */

import { must } from './limits.mjs'
import { listReader } from './lists.mjs'
import { filesInZip } from './zip.mjs'

const MEGABYTE = 2 ** 20
/** Nobody's favourites are as large as that, and nothing that we read out of one file, all of it together. */
const MOST_WORDS = 32 * MEGABYTE
const MOST_AT_ALL = 4096 * MEGABYTE
/** Nobody has so many devices. */
const MOST_DEVICES = 500
const AT_ONCE = 1000
const LONGEST_TITLE = 1000
const LONGEST_ADDRESS = 2000

const FAVOURITES = /^\s*<!doctype netscape-bookmark-file-1>/i
/** The names of the lists stay the same in every language. */
const HISTORY = 'Browser History'
const PAGES = 'Session'
const LISTS = [HISTORY, PAGES, 'Typed Url']
/** What stands in the place of everything when somebody has locked it with a phrase of their own. */
const LOCKED = 'Your data is encrypted and cannot be exported'

/** How a visit came about, in the words of moving-in.sys.mjs. Parts of pages and pages that were only loaded anew are no visits. */
const WAYS = { TYPED: 'TYPED', KEYWORD: 'TYPED', AUTO_BOOKMARK: 'BOOKMARK' }
const NO_VISIT = ['RELOAD', 'AUTO_SUBFRAME', 'MANUAL_SUBFRAME']

const isPage = address => typeof address === 'string' && /^https?:/.test(address) && address.length <= LONGEST_ADDRESS
const wordsOf = (value, longest) => (typeof value === 'string' ? value.slice(0, longest) : '')

/* ---- One part after the other. The next one comes only when the last one is in its place. */

let goOn
const send = part =>
  new Promise(resolve => {
    goOn = resolve
    postMessage(part)
  })

/* ---- What is in it */

/** Google is changing the name under which it says how a visit came about. */
function visitIn({ url, title, time_usec: time, client_id: device, page_transition: way, page_transition_qualifier: newerWay }) {
  if (!isPage(url) || !(time > 0) || NO_VISIT.includes(way ?? newerWay)) return null
  return { address: url, title: wordsOf(title, LONGEST_TITLE), time: Math.floor(time / 1000), way: WAYS[way ?? newerWay] ?? 'LINK', device: wordsOf(device, 100) }
}

/** What a device is called, and the words for what it is. Until a few versions ago each session was called like its device with a word
 * before it. */
function deviceIn({ session_tag: tag, header }) {
  if (typeof tag !== 'string' || !header) return null
  return { id: wordsOf(tag, 100).replace(/^session_sync/, ''), name: wordsOf(header.client_name, 100), shape: `${wordsOf(header.device_form_factor, 40)} ${wordsOf(header.device_type, 40)}` }
}

/** How much has been read of all files together. A small one can become very large, and be in the list many times. */
let readAtAll = 0

/** Reads one file and says how much of it has been read. */
async function* piecesOf(file, most) {
  let read = 0
  const decoder = new TextDecoder()
  for await (const bytes of await file.open()) {
    read += bytes.length
    readAtAll += bytes.length
    must(read <= most && readAtAll <= MOST_AT_ALL)
    yield { words: decoder.decode(bytes, { stream: true }), read }
  }
}

async function readFavourites(pieces, first) {
  const all = [first]
  for await (const { words } of pieces) all.push(words)
  await send({ kind: 'favourites', words: all.join('') })
}

/** How many visits were too old. */
let old = 0

/** Everything in the lists that is not older than `since`. */
async function readLists(pieces, first, { size }, since) {
  let visits = []
  const devices = new Map()
  const take = listReader((name, one) => {
    if (name === HISTORY) {
      const visit = visitIn(one)
      if (visit && visit.time >= since) visits.push(visit)
      else if (visit) old++
    } else if (name === PAGES) {
      // What is open on them was so when Google wrote this down, and nobody needs that here. The last word about a device counts.
      const device = deviceIn(one)
      if (device && (devices.size < MOST_DEVICES || devices.has(device.id))) devices.set(device.id, device)
    }
  })
  take(first)
  for await (const { words, read } of pieces) {
    take(words)
    while (visits.length >= AT_ONCE) await send({ kind: 'visits', visits: visits.splice(0, AT_ONCE), done: read, all: size })
  }
  if (visits.length) await send({ kind: 'visits', visits, done: size, all: size })
  if (devices.size) await send({ kind: 'devices', devices: [...devices.values()] })
}

async function readFile(file, since) {
  const isPlain = /\.html?$/i.test(file.name)
  const pieces = piecesOf(file, isPlain ? MOST_WORDS : MOST_AT_ALL)
  const { value } = await pieces.next()
  if (!value) return
  const { words } = value
  if (words.includes(LOCKED)) await send({ kind: 'locked' })
  else if (isPlain && FAVOURITES.test(words)) await readFavourites(pieces, words)
  else if (LISTS.includes(/^\s*\{\s*"([^"]{1,40})"\s*:/.exec(words)?.[1])) await readLists(pieces, words, file, since)
  else await pieces.return()
}

async function filesOf(path) {
  const { size } = await IOUtils.stat(path)
  return filesInZip({ size, read: (offset, maxBytes) => IOUtils.read(path, { offset, maxBytes }) }, name => /\.(html?|json)$/i.test(name))
}

/** Google puts what is Chrome's into a folder of that name, in every language. Only the names in the list are read for this. */
const isOfChrome = async path => (await filesOf(path)).some(({ name }) => /(^|\/)Chrome\//.test(name))

async function read(path, since) {
  const files = await filesOf(path)
  // Whoever made this file can have put the same one into the list again and again.
  const seen = new Set()
  for (const file of files.filter(({ place }) => !seen.has(place) && seen.add(place))) await readFile(file, since)
}

onmessage = ({ data }) => {
  if (data === 'next') goOn()
  else if (data.isLook) isOfChrome(data.path).then(is => postMessage({ kind: 'end', is }), () => postMessage({ kind: 'end', is: false }))
  else read(data.path, data.since).then(() => postMessage({ kind: 'end', old }), error => postMessage({ kind: 'failed', why: String(error) }))
}
