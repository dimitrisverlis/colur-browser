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

  /** Google: a file has a number, and any new state is taken. */
  const google = { ids: new Map(), folders: [] }
  const byId = id => [...google.ids].find(([, one]) => one === id)?.[0]
  const GOOGLE = {
    'GET files'({ query }) {
      const [, wanted] = /name = '([^']+)'/.exec(query.get('q'))
      if (query.get('q').includes('google-apps.folder')) return [200, { files: google.folders.filter(one => one.name === wanted).map(({ id }) => ({ id })) }]
      return [200, { files: google.ids.has(wanted) ? [{ id: google.ids.get(wanted) }] : [] }]
    },
    'POST files'({ body }) {
      const { name, mimeType, parents } = JSON.parse(body)
      const id = `id${google.folders.length + google.ids.size + 1}`
      if (mimeType === 'application/vnd.google-apps.folder') google.folders.push({ id, name })
      else {
        google.ids.set(name, id)
        all.google.parents = parents
      }
      return [200, { id }]
    },
    'GET files/:id': ({ id }) => (byId(id) ? [200, { id, trashed: false }] : [404, {}]),
    'GET files/:id/revisions': ({ id }) => [200, { revisions: (all.google.files.get(byId(id)) ?? []).map(({ mark }) => ({ id: mark })) }],
    'GET files/:id/revisions/:mark': ({ id, mark }) => [200, all.google.files.get(byId(id)).find(one => one.mark === mark).bytes],
    'PATCH upload/:id'({ id, bytes }) {
      if (all.google.isFull) return [403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } }]
      all.google.faster(byId(id))
      return [200, { headRevisionId: all.google.put(byId(id), bytes) }]
    },
  }

  /** Microsoft: whoever writes says which state they know, and hears when it is another one. */
  const microsoft = ({ way, method, headers, query, bytes, address }) => {
    const [, name, content] = /^files\/([^/:]+)(:\/content)?$/.exec(way) ?? []
    const place = all.microsoft
    const file = name && decodeURIComponent(name)
    if (method === 'GET') return place.last(file) ? [200, { eTag: place.last(file).mark, '@microsoft.graph.downloadUrl': `${address}open/${file}` }] : [404, {}]
    if (!content) return [404, {}]
    if (place.isFull) return [507, {}]
    place.faster(file)
    const now = place.last(file)?.mark
    if (headers['if-match'] ? headers['if-match'] !== now : now && query.get('@microsoft.graph.conflictBehavior') === 'fail') return [now && !headers['if-match'] ? 409 : 412, {}]
    return [200, { eTag: place.put(file, bytes) }]
  }

  const DROPBOX = {
    'POST about'({ body }) {
      const states = all.dropbox.files.get(JSON.parse(body).path.slice(1))
      return states ? [200, { is_deleted: false, entries: states.map(({ mark }) => ({ rev: mark })).reverse() }] : [409, { error_summary: 'path/not_found/' }]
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
    if (place.isEnded || !place.keys.has(headers.authorization)) return [401, {}]
    if (name === 'microsoft') return microsoft(asked)
    if (name === 'dropbox') return DROPBOX[`${method} ${way}`]?.(asked) ?? [404, {}]
    const parts = way.split('/')
    const shape = parts[0] === 'upload' ? 'upload/:id' : ['files', ':id', 'revisions', ':mark'].slice(0, parts.length).join('/')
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
    const [status, what] = answer(asked)
    const kind = Buffer.isBuffer(what) ? 'application/octet-stream' : typeof what === 'string' ? 'text/html' : 'application/json'
    response.writeHead(status, { 'content-type': kind, 'set-cookie': 'account=person; Path=/' })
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
