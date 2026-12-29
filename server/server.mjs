// The server side of the browser: it takes crash reports and what people write, shows both on one private page, and
// tells installed browsers whether there is a new version. It needs Node 24 and nothing else. See README.md.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { readCrash } from './lib/crash.mjs'
import { sendFile } from './lib/file.mjs'
import { privatePage } from './lib/page.mjs'
import { openStore } from './lib/store.mjs'
import { noteOf, systemOf } from './lib/systems.mjs'

const MB = 2 ** 20
const LARGEST = { crash: 2 * MB, report: 12 * MB, form: 10_000 }
/** So many parcels one computer may send in an hour. */
const MOST = 30
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const KINDS = ['page', 'browser', 'lost', 'idea']

class Refused extends Error {
  constructor(status, why) {
    super(why)
    this.status = status
  }
}

async function bodyOf(request, largest) {
  const parts = []
  let size = 0
  for await (const part of request.iterator({ destroyOnReturn: false })) {
    size += part.length
    if (size > largest) throw new Refused(413, 'too large')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

async function parcelOf(request, largest) {
  const type = request.headers['content-type'] ?? ''
  if (!/^multipart\/form-data|^application\/x-www-form-urlencoded/.test(type)) throw new Refused(415, 'not a form')
  const body = await bodyOf(request, largest)
  try {
    return await new Response(body, { headers: { 'content-type': type } }).formData()
  } catch {
    throw new Refused(400, 'cannot be read')
  }
}

function read(json) {
  try {
    const found = JSON.parse(json)
    if (found && typeof found === 'object' && !Array.isArray(found)) return found
  } catch {
    // Said below.
  }
  throw new Refused(400, 'cannot be read')
}

/** What a picture really is says its beginning, not its name. */
function pictureOf(bytes) {
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return { kind: 'webp', bytes }
  if (bytes.toString('latin1', 1, 4) === 'PNG') return { kind: 'png', bytes }
  throw new Refused(400, 'not a picture')
}

const words = (value, longest) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, longest) : null)

export function createServer({ data, password, now = Date.now }) {
  if (!password || password.length < 12) throw new Error('PASSWORD must have at least 12 letters')
  const store = openStore(data, now)
  const updates = path.join(data, 'updates')

  /** The web server in front of this one writes the real address at the end of the line. */
  const addressOf = request => String(request.headers['x-forwarded-for'] ?? request.socket.remoteAddress).split(',').at(-1).trim()

  /* ---- Who sends too much waits. Of an address only a mark is kept, in memory, and it changes every day. */
  let salt = randomBytes(16)
  let sent = new Map()
  const slowDown = request => {
    const who = createHash('sha256').update(salt).update(addressOf(request)).digest('hex')
    const recent = (sent.get(who) ?? []).filter(at => at > now() - HOUR)
    if (recent.length >= MOST) throw new Refused(429, 'too many')
    sent.set(who, [...recent, now()])
  }
  const everyDay = setInterval(() => {
    salt = randomBytes(16)
    sent = new Map()
    store.forgetOld()
  }, DAY)
  everyDay.unref()
  store.forgetOld()

  /* ---- The private page */
  const secret = createHash('sha256').update(password).digest()
  const isOwner = request => {
    const [, given = ''] = /^Basic (.+)$/.exec(request.headers.authorization ?? '') ?? []
    const typed = Buffer.from(given, 'base64').toString('utf8').replace(/^[^:]*:/, '')
    return timingSafeEqual(createHash('sha256').update(typed).digest(), secret)
  }
  /** Another site could send a form with the owner's browser. Such a form says that it comes from elsewhere. */
  const isFromHere = request => request.headers['sec-fetch-site'] === 'same-origin'

  const routes = {
    async 'POST /submit'(request) {
      slowDown(request)
      const parcel = await parcelOf(request, LARGEST.crash)
      const extra = parcel.get('extra')
      const id = store.addCrash(readCrash(read(typeof extra === 'string' ? extra : await extra?.text())))
      // The browser expects an answer in this form.
      return { type: 'text/plain', body: `CrashID=bp-${id}\n` }
    },

    async 'POST /report'(request) {
      slowDown(request)
      const parcel = await parcelOf(request, LARGEST.report)
      const report = read(parcel.get('report'))
      const text = words(report.words, 5000)
      if (!text || !KINDS.includes(report.kind)) throw new Refused(400, 'nothing in it')
      const facts = Object.fromEntries(Object.entries(read(JSON.stringify(report.facts ?? {}))).slice(0, 12).map(([name, value]) => [name.slice(0, 60), String(value).slice(0, 300)]))
      const picture = parcel.get('picture')
      store.addReport(
        { kind: report.kind, words: text, email: words(report.email, 200), address: words(report.address, 2000), facts },
        picture && typeof picture !== 'string' ? pictureOf(Buffer.from(await picture.arrayBuffer())) : null,
      )
      return { status: 204 }
    },

    async 'POST /fixed'(request) {
      const parcel = await parcelOf(request, LARGEST.form)
      const version = String(parcel.get('version') ?? '').trim()
      if (version && !/^\d+(\.\d+){1,3}$/.test(version)) throw new Refused(400, 'not a version')
      store.markFixed(String(parcel.get('key')), version)
      return { status: 303, headers: { location: '/' } }
    },

    async 'POST /done'(request) {
      const parcel = await parcelOf(request, LARGEST.form)
      store.markDone(String(parcel.get('id')), Boolean(parcel.get('done')))
      return { status: 303, headers: { location: '/' } }
    },

    'GET /': () => ({ type: 'text/html; charset=utf-8', body: privatePage({ crashes: store.crashes(), reports: store.reports() }) }),
  }
  const PRIVATE = ['GET /', 'POST /fixed', 'POST /done']

  /** /update/6/<name>/<version>/<build>/<system>/…/update.xml, asked by every browser once a day. */
  function update(build, target) {
    const nothing = '<?xml version="1.0" encoding="UTF-8"?>\n<updates/>\n'
    const system = systemOf(target)
    const file = system && path.join(updates, noteOf(system))
    if (!file || !existsSync(file)) return nothing
    const note = readFileSync(file, 'utf8')
    const [, newest] = /buildID="(\d{14})"/.exec(note) ?? []
    return newest > build ? note : nothing
  }

  async function answer(request, response) {
    const { pathname } = new URL(request.url, 'http://server')
    const name = `${request.method} ${pathname}`

    const [, build, target] = /^GET \/update\/6\/[^/]+\/[^/]+\/(\d{14})\/([^/]+)\/.*update\.xml$/.exec(name) ?? []
    if (build) return { type: 'text/xml; charset=utf-8', body: update(build, target) }

    const [, file] = /^(?:GET|HEAD) \/files\/([\w.-]+\.mar)$/.exec(name) ?? []
    if (file && existsSync(path.join(updates, file))) {
      await sendFile(path.join(updates, file), request, response)
      return null
    }

    const [, picture] = /^GET \/picture\/([\w-]+)$/.exec(name) ?? []
    if (picture || PRIVATE.includes(name)) {
      if (!isOwner(request)) return { status: 401, headers: { 'www-authenticate': 'Basic realm="browser"' } }
      if (request.method === 'POST' && !isFromHere(request)) throw new Refused(403, 'not from here')
    }
    if (picture) {
      const found = store.picture(picture)
      if (found) return { type: `image/${found.kind}`, body: found.bytes }
    }
    if (!Object.hasOwn(routes, name)) throw new Refused(404, 'not here')
    return routes[name](request)
  }

  const server = http.createServer(async (request, response) => {
    let result
    try {
      result = await answer(request, response)
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error)
      // Whoever sends too much gets an answer as well. The rest of what they send is thrown away.
      request.resume()
      result = { status: error.status ?? 500, type: 'text/plain', body: error instanceof Refused ? error.message : 'something went wrong here' }
    }
    if (!result) return
    const { status = 200, type, body = '', headers = {} } = result
    response.writeHead(status, {
      ...(type ? { 'content-type': type } : {}),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    })
    response.end(body)
  })
  server.requestTimeout = 60_000
  server.on('close', () => {
    clearInterval(everyDay)
    store.close()
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PORT = '8787', HOST = '127.0.0.1', DATA = path.join(import.meta.dirname, 'data'), PASSWORD } = process.env
  createServer({ data: DATA, password: PASSWORD }).listen(Number(PORT), HOST, () => console.log(`Listening on http://${HOST}:${PORT}`))
}
