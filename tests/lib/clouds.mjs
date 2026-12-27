// A Google Drive, a OneDrive and a Dropbox of our own on this computer: the pages that ask for the permission, the keys, and one place for files at
// each. They answer as the three describe it (developers.google.com/workspace/drive/api, learn.microsoft.com/graph, dropbox.com/developers), and
// note what they were asked.
import { createHash } from 'node:crypto'
import http from 'node:http'

/** The packed program believes only the real ones, so there these tests would ask them. */
export const skip = (process.env.BUILD ?? 'release') !== 'quick' && 'only the quick build believes a cloud of our own'

const PLACES = ['google', 'microsoft', 'dropbox']
const base64 = bytes => Buffer.from(bytes).toString('base64url')

function onePlace(name) {
  const place = {
    /** The files by their names, each as a list of all of its states: { mark, bytes }. */
    files: new Map(),
    asked: [],
    /** What was right for the page: the challenge, and where it leads. */
    challenge: '',
    /** The key that the person has now. Microsoft gives another one each time. */
    refresh: `${name} refresh 1`,
    keys: new Set(),
    /** Nobody has a permission any more. */
    isEnded: false,
    isFull: false,
    /** Called once right before the next new state is taken, as if a phone had been a moment faster. */
    before: null,
    /** What was begun and has not arrived yet: by its number, what is to be done with all of it. */
    begun: new Map(),
    /** Called with what was asked, before anything is answered. It can keep the asker waiting, or answer in its own way. */
    instead: null,
    count: 0,
  }
  place.put = (file, bytes) => {
    const all = place.files.get(file) ?? place.files.set(file, []).get(file)
    all.push({ mark: `${name}${++place.count}`, bytes: Buffer.from(bytes) })
    return all.at(-1).mark
  }
  place.last = file => place.files.get(file)?.at(-1)
  place.faster = file => {
    const work = place.before
    place.before = null
    work?.(file)
  }
  return place
}

export async function clouds() {
  const all = Object.fromEntries(PLACES.map(name => [name, onePlace(name)]))
  /** None of them can be reached. */
  all.isAway = false

  const keysFrom = (name, body) => {
    const place = all[name]
    const what = Object.fromEntries(new URLSearchParams(body))
    if (what.client_id !== 'the program' || (what.client_secret ?? '') !== (name === 'google' ? 'its key' : '')) return [401, { error: 'invalid_client' }]
    if (what.grant_type === 'authorization_code') {
      if (what.code !== `${name} code` || base64(createHash('sha256').update(what.code_verifier).digest()) !== place.challenge || what.redirect_uri !== place.back) return [400, { error: 'invalid_grant' }]
      place.isEnded = false
    } else if (place.isEnded || what.refresh_token !== place.refresh) return [400, { error: 'invalid_grant' }]
    if (name === 'microsoft') place.refresh = `microsoft refresh ${place.keys.size + 2}`
    const key = `${name} key ${place.keys.size + 1}`
    place.keys.add(`Bearer ${key}`)
    return [200, { access_token: key, expires_in: 3599, token_type: 'Bearer', scope: place.scope, ...(what.grant_type === 'authorization_code' || name === 'microsoft' ? { refresh_token: place.refresh } : {}) }]
  }

  const permission = (name, query) => {
    const place = all[name]
    place.challenge = query.get('code_challenge')
    place.back = query.get('redirect_uri')
    place.scope = query.get('scope') ?? ''
    const to = more => `${place.back}/?${new URLSearchParams({ state: query.get('state'), ...more })}`.replaceAll('&', '&amp;')
    return [200, `<!doctype html><title>Permission at ${name}</title><a id="yes" href="${to({ code: `${name} code` })}">Allow</a> <a id="no" href="${to({ error: 'access_denied' })}">Cancel</a>`]
  }

  /** Google: a file has a number, and any new state is taken. Several can have the same name, the oldest one first. */
  const google = { ids: new Map(), folders: [], trashed: [] }
  const byId = id => [...google.ids].find(([, one]) => one === id)?.[0]
  all.google.ids = google.ids
  all.google.trashed = google.trashed
  /** First what it is, then in a second question all of it. */
  const later = (name, address, work) => {
    const number = `${++all[name].count}`
    all[name].begun.set(number, work)
    return `${address}later/${number}`
  }
  const GOOGLE = {
    'GET files'({ query }) {
      const [, wanted] = /name = '([^']+)'/.exec(query.get('q'))
      if (query.get('q').includes('google-apps.folder')) return [200, { files: google.folders.filter(one => one.name === wanted).map(({ id }) => ({ id })) }]
      return [200, { files: google.ids.has(wanted) ? [{ id: google.ids.get(wanted) }] : [] }]
    },
    'POST files'({ body }) {
      const id = `folder${google.folders.length + 1}`
      google.folders.push({ id, name: JSON.parse(body).name })
      return [200, { id }]
    },
    'PATCH files/:id'({ id, body }) {
      if (JSON.parse(body).trashed) google.trashed.push(id)
      return [200, {}]
    },
    'GET files/:id': ({ id }) => (byId(id) ? [200, { id, trashed: false }] : [404, {}]),
    'GET files/:id/revisions': ({ id }) => [200, { revisions: (all.google.files.get(byId(id)) ?? []).map(({ mark, bytes, size = bytes.length }) => ({ id: mark, size: `${size}` })) }],
    'GET files/:id/revisions/:mark': ({ id, mark }) => [200, all.google.files.get(byId(id)).find(one => one.mark === mark).bytes],
    'POST upload'({ query, body, address }) {
      const { name, parents } = JSON.parse(body)
      if (query.get('uploadType') !== 'resumable') return [400, {}]
      const work = bytes => {
        all.google.faster(name)
        const id = `id${google.ids.size + 1}`
        // Another computer was a moment faster, and theirs is the older one.
        if (google.ids.has(name)) return [200, { id: `${id} too`, headRevisionId: 'another' }]
        google.ids.set(name, id)
        all.google.parents = parents
        return [200, { id, headRevisionId: all.google.put(name, bytes) }]
      }
      return [200, '', { location: later('google', address, work) }]
    },
    'PATCH upload/:id'({ id, address, query }) {
      if (query.get('uploadType') !== 'resumable') return [400, {}]
      if (all.google.isFull) return [403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } }]
      const work = bytes => {
        all.google.faster(byId(id))
        return [200, { id, headRevisionId: all.google.put(byId(id), bytes) }]
      }
      return [200, '', { location: later('google', address, work) }]
    },
  }

  /** Microsoft: whoever writes says which state they know, and hears when it is another one. */
  const microsoft = ({ way, method, headers, body, address }) => {
    const [, name, begins] = /^files\/([^/:]+)(:\/createUploadSession)?$/.exec(way) ?? []
    const place = all.microsoft
    const file = name && decodeURIComponent(name)
    const about = ({ mark, bytes }) => ({ cTag: mark, eTag: `${mark} ${Date.now()}`, size: bytes.length })
    if (method === 'GET') return place.last(file) ? [200, { ...about(place.last(file)), '@microsoft.graph.downloadUrl': `${address}open/${file}` }] : [404, {}]
    if (!begins) return [404, {}]
    if (place.isFull) return [507, {}]
    place.faster(file)
    const now = place.last(file)?.mark
    const isNew = JSON.parse(body).item['@microsoft.graph.conflictBehavior'] === 'fail'
    if (headers['if-match'] ? headers['if-match'] !== now : now && isNew) return [now && !headers['if-match'] ? 409 : 412, {}]
    const work = bytes => {
      place.put(file, bytes)
      return [200, about(place.last(file))]
    }
    return [200, { uploadUrl: later('microsoft', address, work) }]
  }

  const DROPBOX = {
    'POST about'({ body }) {
      const states = all.dropbox.files.get(JSON.parse(body).path.slice(1))
      return states ? [200, { is_deleted: false, entries: states.map(({ mark, bytes }) => ({ rev: mark, size: bytes.length })).reverse() }] : [409, { error_summary: 'path/not_found/' }]
    },
    'POST download'({ headers }) {
      const mark = JSON.parse(headers['dropbox-api-arg']).path.slice('rev:'.length)
      return [200, [...all.dropbox.files.values()].flat().find(one => one.mark === mark).bytes]
    },
    'POST upload'({ headers, bytes }) {
      const { path, mode } = JSON.parse(headers['dropbox-api-arg'])
      const place = all.dropbox
      if (place.isFull) return [409, { error_summary: 'path/insufficient_space/' }]
      place.faster(path.slice(1))
      const now = place.last(path.slice(1))?.mark
      if (mode === 'add' ? now : mode.update !== now) return [409, { error_summary: 'path/conflict/file/' }]
      return [200, { rev: place.put(path.slice(1), bytes) }]
    },
  }

  const answer = asked => {
    const { name, way, method, query, body, headers } = asked
    const place = all[name]
    if (way === 'permission') return permission(name, query)
    if (way === 'keys') return keysFrom(name, body)
    // This address was given to whoever had a key, and needs none.
    if (name === 'microsoft' && way.startsWith('open/')) return headers.authorization ? [400, {}] : [200, place.last(way.slice(5)).bytes]
    if (way === 'end') {
      place.isEnded = true
      return [200, {}]
    }
    const [, number] = /^later\/(\d+)$/.exec(way) ?? []
    // Somebody does not want to go on with it.
    if (number && method === 'DELETE') return place.begun.delete(number) ? [204, ''] : [404, {}]
    if (number) {
      // At Google the key goes along once more, at Microsoft it may not.
      if (Boolean(headers.authorization) !== (name === 'google')) return [401, {}]
      const [, first, last, size] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers['content-range'] ?? `bytes 0-${asked.bytes.length - 1}/${asked.bytes.length}`).map(Number)
      const parts = place.begun.get(number)
      place.half = Buffer.concat([first ? place.half : Buffer.alloc(0), asked.bytes])
      return last + 1 < size ? [202, {}] : parts(place.half)
    }
    if (place.isEnded || !place.keys.has(headers.authorization)) return [401, {}]
    if (name === 'microsoft') return microsoft(asked)
    if (name === 'dropbox') return DROPBOX[`${method} ${way}`]?.(asked) ?? [404, {}]
    const parts = way.split('/')
    const shape = parts[0] === 'upload' ? ['upload', ':id'].slice(0, parts.length).join('/') : ['files', ':id', 'revisions', ':mark'].slice(0, parts.length).join('/')
    return GOOGLE[`${method} ${shape}`]?.({ ...asked, id: parts[1], mark: parts[3] }) ?? [404, {}]
  }

  const server = http.createServer(async (request, response) => {
    const parts = []
    for await (const part of request) parts.push(part)
    if (all.isAway) return response.destroy()
    const bytes = Buffer.concat(parts)
    const { pathname, searchParams: query } = new URL(request.url, 'http://localhost')
    const [, name, way] = /^\/(\w+)\/(.+)$/.exec(pathname) ?? []
    if (!all[name]) return response.writeHead(404).end()
    const asked = { name, way, method: request.method, query, headers: request.headers, bytes, body: bytes.toString(), address: `${all.url}${name}/` }
    all[name].asked.push({ way: `${request.method} ${way}`, query, body: asked.body.slice(0, 2000), cookie: request.headers.cookie ?? '' })
    if (await all[name].instead?.(asked, response)) return
    const [status, what, more] = answer(asked)
    const kind = Buffer.isBuffer(what) ? 'application/octet-stream' : typeof what === 'string' ? 'text/html' : 'application/json'
    response.writeHead(status, { 'content-type': kind, 'set-cookie': 'account=person; Path=/', ...more })
    return response.end(kind === 'application/json' ? JSON.stringify(what) : what)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  all.url = `http://127.0.0.1:${server.address().port}/`
  all.close = () => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  }
  /** A new key is needed from now on. */
  all.age = name => all[name].keys.clear()
  return all
}
