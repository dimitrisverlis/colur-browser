// A Mozilla of our own on this computer: the page on which somebody signs in, the accounts with their devices, and the place where the
// browsers of one person leave their things for each other. It answers as the engine expects it (services/fxaccounts, services/sync),
// so that no test ever talks with the real one. What the browsers leave here is locked, as it is there: it cannot be read.
import { createCipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const OLD_SYNC = 'https://identity.mozilla.com/apps/oldsync'
const url64 = bytes => Buffer.from(bytes).toString('base64url')
const sha256 = bytes => createHash('sha256').update(bytes).digest()
const hex = bytes => randomBytes(bytes).toString('hex')

/** Locks `words` for whoever has the other half of this key (ECDH-ES with A256GCM, as jwcrypto.sys.mjs opens it). */
function lockFor(theirs, words) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { crv, kty, x, y } = publicKey.export({ format: 'jwk' })
  const header = url64(JSON.stringify({ alg: 'ECDH-ES', enc: 'A256GCM', epk: { crv, kty, x, y } }))
  const secret = diffieHellman({ privateKey: createPrivateKey({ key: privateKey.export({ format: 'jwk' }), format: 'jwk' }), publicKey: createPublicKey({ key: theirs, format: 'jwk' }) })
  const number = value => {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32BE(value)
    return bytes
  }
  // One round of the usual way to make a key out of a shared secret (NIST 800-56A).
  const key = sha256(Buffer.concat([number(1), secret, number(7), Buffer.from('A256GCM'), number(0), number(0), number(256)]))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(header))
  const locked = Buffer.concat([cipher.update(words), cipher.final()])
  return [header, '', url64(iv), url64(locked), url64(cipher.getAuthTag())].join('.')
}

/** The browser signs what it asks with a name that it makes out of its key (hawkrequest.sys.mjs). */
const nameOf = token => Buffer.from(hkdfSync('sha256', Buffer.from(token, 'hex'), '', 'identity.mozilla.com/picl/v1/sessionToken', 96)).subarray(0, 32).toString('hex')

const PAGE = `<!doctype html><title>Sign in</title><p id="who"></p><button id="yes">Sign in</button> <button id="leave">Close the account</button>
<script>
  const say = (command, data) => new Promise(resolve => {
    const messageId = Math.random().toString(36)
    addEventListener('WebChannelMessageToContent', function hear({ detail }) {
      const { message } = typeof detail === 'string' ? JSON.parse(detail) : detail
      if (message?.messageId !== messageId) return
      removeEventListener('WebChannelMessageToContent', hear)
      resolve(message.data)
    })
    dispatchEvent(new CustomEvent('WebChannelMessageToChrome', { detail: JSON.stringify({ id: 'account_updates', message: { command, messageId, data } }) }))
  })
  const query = Object.fromEntries(new URLSearchParams(location.search))
  document.getElementById('yes').addEventListener('click', async () => {
    const status = await say('fxaccounts:fxa_status', { service: 'sync', context: query.context })
    const person = await (await fetch('/page/person')).json()
    const { ok } = await say('fxaccounts:can_link_account', person)
    if (!ok) return (document.title = 'Not signed in')
    const { sessionToken, code } = await (await fetch('/page/session', { method: 'POST', body: JSON.stringify({ query, status }) })).json()
    await say('fxaccounts:login', { ...person, sessionToken, verified: false, services: { sync: { offeredEngines: status.capabilities.engines, declinedEngines: [] } } })
    await say('fxaccounts:oauth_login', { action: 'signin', code, state: query.state, redirect: 'urn:ietf:wg:oauth:2.0:oob:oauth-redirect-webchannel' })
    document.title = 'Signed in'
  })
</script>`

/** Begins one, with somebody who has an account (`person`, which can be another one later). `asked` is everything that the browsers asked,
 * in their order. `isAway` lets it break off, `isShut` does that only where the things lie, and `isEnded` says to every browser that it has
 * to sign in again. */
export async function mozilla(person = { email: 'maria@example.test', uid: hex(16) }) {
  const asked = []
  /** Everybody with an account: { uid, key, devices, sessions, things, number }. */
  const accounts = new Map()
  const accountOf = uid => {
    if (!accounts.has(uid)) accounts.set(uid, { uid, key: { kty: 'oct', scope: OLD_SYNC, k: url64(randomBytes(64)), kid: `${Date.now()}-${url64(randomBytes(16))}` }, devices: [], things: new Map(), number: accounts.size + 1 })
    return accounts.get(uid)
  }
  /** What a browser may do with its keys: the name of a signed one, or the words of the others → { account, session }. */
  const sessions = new Map()
  const codes = new Map()
  const keys = new Map()

  /* ---- Where the things lie: collection → id → { id, payload, sortindex, modified } */

  let last = 0
  const now = () => (last = Math.max(last + 0.01, Math.round(Date.now() / 10) / 100))
  const written = time => time.toFixed(2)
  const lots = new Map()

  function storage({ method, headers }, { pathname, searchParams }, body) {
    const [, number, kind, name, id] = /^\/storage\/1\.5\/(\d+)(?:\/([^/]+)(?:\/([^/]+)(?:\/(.+))?)?)?$/.exec(pathname) ?? []
    const { things } = [...accounts.values()].find(one => one.number === Number(number)) ?? {}
    if (!things) return [401, {}]
    const all = things.get(name) ?? new Map()
    const newest = name => Math.max(0, ...[...(things.get(name) ?? new Map()).values()].map(({ modified }) => modified))
    const since = headers['x-if-unmodified-since']
    if (kind === 'info') {
      if (name === 'configuration') return [200, { max_request_bytes: 2_101_248, max_post_records: 100, max_post_bytes: 2_097_152, max_total_records: 10_000, max_total_bytes: 209_715_200, max_record_payload_bytes: 2_097_152 }]
      if (name === 'collections') return [200, Object.fromEntries([...things.keys()].filter(newest).map(one => [one, newest(one)]))]
      return [200, {}]
    }
    if (method === 'DELETE' && !name) {
      things.clear()
      return [200, { modified: now() }]
    }
    if (since && newest(name) > Number(since)) return [412, 0]
    if (id) {
      const one = all.get(id)
      if (method === 'GET') return one ? [200, one, { 'X-Last-Modified': written(one.modified) }] : [404, 0]
      if (method === 'DELETE') all.delete(id)
      else {
        const modified = now()
        all.set(id, { ...one, ...JSON.parse(body), id, modified })
        things.set(name, all)
        return [200, modified, { 'X-Last-Modified': written(modified) }]
      }
      return [200, { modified: now() }]
    }
    const ids = searchParams.get('ids')?.split(',')
    if (method === 'DELETE') {
      if (ids) for (const one of ids) all.delete(one)
      else things.delete(name)
      return [200, { modified: now() }]
    }
    if (method === 'GET') {
      const [newer, older, limit, offset] = ['newer', 'older', 'limit', 'offset'].map(one => searchParams.get(one))
      const sort = { newest: (a, b) => b.modified - a.modified, oldest: (a, b) => a.modified - b.modified, index: (a, b) => (b.sortindex ?? 0) - (a.sortindex ?? 0) }[searchParams.get('sort')]
      let found = [...all.values()].filter(one => (!ids || ids.includes(one.id)) && (!newer || one.modified > Number(newer)) && (!older || one.modified < Number(older)))
      if (sort) found.sort(sort)
      const from = Number(offset ?? 0)
      const more = limit && found.length > from + Number(limit) ? { 'X-Weave-Next-Offset': String(from + Number(limit)) } : {}
      found = found.slice(from, limit ? from + Number(limit) : undefined)
      return [200, searchParams.has('full') ? found : found.map(one => one.id), { 'X-Last-Modified': written(newest(name)), 'X-Weave-Records': String(found.length), ...more }]
    }
    // Many of them can come in parts, which count together at the end.
    const some = JSON.parse(body)
    const batch = searchParams.get('batch')
    const lot = batch && batch !== 'true' ? lots.get(batch) : []
    lot.push(...some)
    if (batch && !searchParams.has('commit')) {
      const key = batch === 'true' ? hex(4) : batch
      lots.set(key, lot)
      return [202, { batch: key, success: some.map(one => one.id), failed: {} }, { 'X-Last-Modified': written(newest(name)) }]
    }
    lots.delete(batch)
    const modified = now()
    for (const one of lot) all.set(one.id, { ...all.get(one.id), ...one, modified })
    things.set(name, all)
    return [200, { modified, success: some.map(one => one.id), failed: {} }, { 'X-Last-Modified': written(modified) }]
  }

  /* ---- The accounts */

  function accountsAnswer({ method, headers }, { pathname, searchParams }, body) {
    const way = pathname.replace(/^\/v1/, '')
    const what = body ? JSON.parse(body) : {}
    const signed = /id="([^"]+)"/.exec(headers.authorization ?? '')?.[1]
    const mine = sessions.get(signed)
    if (way === '/oauth/token') {
      const from = what.grant_type === 'authorization_code' ? codes.get(what.code) : mine
      if (!from || (server.isEnded && !what.code)) return [401, { code: 401, errno: 110, error: 'Unauthorized', message: 'The session is over' }]
      const words = hex(32)
      keys.set(words, from.account)
      const answer = { access_token: words, token_type: 'bearer', scope: what.scope ?? `${OLD_SYNC} profile`, expires_in: 3600, auth_at: Math.round(Date.now() / 1000) }
      if (!what.code) return [200, answer]
      if (url64(sha256(what.code_verifier)) !== from.query.code_challenge) return [400, { errno: 171 }]
      const { key } = from.account
      return [200, { ...answer, refresh_token: hex(32), keys_jwe: lockFor(JSON.parse(Buffer.from(from.query.keys_jwk, 'base64url')), JSON.stringify({ [OLD_SYNC]: key })) }]
    }
    if (way === '/oauth/destroy') return [200, {}]
    if (way === '/account/status') return [200, { exists: true }]
    if (!mine || server.isEnded) return [401, { code: 401, errno: 110, error: 'Unauthorized', message: 'The session is over' }]
    const { account, session } = mine
    if (way === '/account/device' && method === 'POST') {
      let one = account.devices.find(({ session: theirs }) => theirs === session)
      if (!one) account.devices.push((one = { id: hex(16), session, type: 'desktop', messages: [] }))
      Object.assign(one, what, { id: one.id, seen: Date.now() })
      const { session: _, messages: __, ...answer } = one
      return [200, answer]
    }
    if (way === '/account/devices') return [200, account.devices.map(({ session: theirs, messages: _, seen, ...one }) => ({ ...one, isCurrentDevice: theirs === session, lastAccessTime: seen, pushEndpointExpired: false, location: {} }))]
    if (way === '/account/devices/invoke_command') {
      const from = account.devices.find(({ session: theirs }) => theirs === session)
      const to = account.devices.find(({ id }) => id === what.target)
      to?.messages.push({ index: to.messages.length + 1, data: { command: what.command, payload: what.payload, sender: from?.id } })
      return to ? [200, {}] : [400, { errno: 123 }]
    }
    if (way === '/account/device/commands') {
      const { messages = [] } = account.devices.find(({ session: theirs }) => theirs === session) ?? {}
      const found = messages.filter(({ index }) => index >= Number(searchParams.get('index') ?? 0))
      return [200, { index: messages.length, last: true, messages: found }]
    }
    if (way === '/session/destroy') {
      sessions.delete(signed)
      account.devices = account.devices.filter(({ session: theirs }) => theirs !== session)
      return [200, {}]
    }
    if (way === '/session/status') return [200, { state: 'verified', uid: account.uid }]
    if (way === '/recovery_email/status') return [200, { email: server.person.email, verified: true, sessionVerified: true, emailVerified: true }]
    return [200, {}]
  }

  function answerTo(request, url, body) {
    const { pathname } = url
    if (pathname === '/page/person') return [200, server.person]
    if (pathname === '/page/session') {
      const { query, status } = JSON.parse(body)
      server.status = status
      server.isEnded = false
      const account = accountOf(server.person.uid)
      const [sessionToken, code] = [hex(32), hex(32)]
      sessions.set(nameOf(sessionToken), { account, session: sessionToken })
      codes.set(code, { account, query })
      return [200, { sessionToken, code }]
    }
    const words = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    if (pathname === '/v1/profile') return keys.has(words) ? [200, { uid: keys.get(words).uid, email: server.person.email, avatar: '', avatarDefault: true }] : [401, {}]
    if (pathname.startsWith('/token/')) {
      const account = keys.get(words)
      if (!account || server.isEnded) return [401, { status: 'invalid-credentials', errors: [{ location: 'body', name: '', description: 'Unauthorized' }] }]
      return [200, { id: hex(16), key: hex(16), uid: account.number, api_endpoint: `${server.url}storage/1.5/${account.number}`, duration: 3600, hashalg: 'sha256', hashed_fxa_uid: sha256(account.uid).toString('hex').slice(0, 32), node_type: 'spanner' }]
    }
    if (pathname.startsWith('/storage/')) return server.isEnded ? [401, 0] : storage(request, url, body)
    if (pathname.startsWith('/v1/')) return accountsAnswer(request, url, body)
    return null
  }

  const web = createServer((request, response) => {
    const url = new URL(request.url, server.url)
    const parts = []
    request.on('data', part => parts.push(part))
    request.on('end', () => {
      const body = Buffer.concat(parts).toString()
      asked.push({ way: `${request.method} ${url.pathname}`, query: url.searchParams, agent: request.headers['user-agent'], body })
      if (server.isAway || (server.isShut && url.pathname.startsWith('/storage/'))) return request.socket.destroy()
      const [status, answer, headers = {}] = answerTo(request, url, body) ?? [200, PAGE]
      const isPage = answer === PAGE
      response.writeHead(status, { 'Content-Type': isPage ? 'text/html; charset=utf-8' : 'application/json', 'X-Weave-Timestamp': written(Date.now() / 1000), Timestamp: String(Math.round(Date.now() / 1000)), 'Cache-Control': 'no-store', ...headers })
      response.end(isPage ? answer : JSON.stringify(answer))
    })
  })
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve))
  const server = {
    url: `http://127.0.0.1:${web.address().port}/`,
    person,
    asked,
    isAway: false,
    isShut: false,
    isEnded: false,
    /** What the browser said to the page about itself. */
    status: null,
    /** What lies here for this person: collection → how many. */
    get things() {
      return Object.fromEntries([...accountOf(server.person.uid).things].map(([name, all]) => [name, all.size]))
    },
    /** Which kinds of things the account knows. Only this lies there without a lock. */
    get kinds() {
      const one = accountOf(server.person.uid).things.get('meta')?.get('global')
      return one && JSON.parse(one.payload)
    },
    get devices() {
      return accountOf(server.person.uid).devices.map(({ name, type, availableCommands }) => ({ name, type, can: Object.keys(availableCommands ?? {}).map(one => one.replace(/^.*\/cmd\//, '')) }))
    },
    /** The settings with which a browser talks to this one. They have to be its first values: signing out clears all others. */
    get settings() {
      const { url } = server
      return {
        'identity.fxaccounts.allowHttp': true,
        'identity.fxaccounts.remote.root': url,
        'identity.fxaccounts.auth.uri': `${url}v1`,
        'identity.fxaccounts.remote.oauth.uri': `${url}v1`,
        'identity.fxaccounts.remote.profile.uri': `${url}v1`,
        'identity.sync.tokenserver.uri': `${url}token/1.0/sync/1.5`,
      }
    },
    close: () =>
      new Promise(resolve => {
        web.close(resolve)
        web.closeAllConnections()
      }),
  }
  return server
}
