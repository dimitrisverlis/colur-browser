// A Google of our own on this computer: the page that asks for the permission, the keys, and what it writes down about somebody's
// Chrome. It answers as Google describes it at developers.google.com/data-portability, and notes what it was asked.
import { createHash } from 'node:crypto'
import http from 'node:http'
import { zipOf } from './google-archive.mjs'

/** The packed program believes only Google itself, so there these tests would ask the real one. */
export const skip = (process.env.BUILD ?? 'release') !== 'quick' && 'only the quick build believes a Google of our own'

const HOUR = 60 * 60 * 1000
const base64 = bytes => Buffer.from(bytes).toString('base64url')

/** `files` gives the zip file for each part of the data, by its name without `chrome.`, at the moment in which it is asked for. */
export async function google(files) {
  const all = {
    asked: [],
    /** What the person says on the page: which parts, and for how many days. */
    says: { parts: null, days: 180, isOnce: false },
    /** How often it is still being written when somebody asks, and how often that fails first. */
    waits: 1,
    fails: 0,
    /** Every key is refused from now on. */
    isEnded: false,
    /** What is not done yet in the project, in Google's word for it. */
    isClosed: '',
    /** Why the page gives no permission at all, or `rejected` when it does not believe the browser. */
    why: '',
    /** It cannot be reached. */
    isAway: false,
    /** Whether there is a permission, and since when. As long as there is one, Google gives no other. */
    isGiven: false,
    since: 0,
    /** Jobs that have been begun: their number → { part, waits }. */
    jobs: new Map(),
    /** When each part was asked for last. */
    last: new Map(),
  }
  let challenge
  let scope = ''
  const keys = new Set()

  const fail = (code, status, reason, metadata) => [code, { error: { code, status, message: 'x', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'dataportability.googleapis.com', metadata }] } }]
  const WAYS = {
    'GET /permission'({ query }) {
      const why = all.why || (all.isGiven && !all.isEnded ? 'invalid_request' : '')
      if (why === 'rejected') return [302, '', { location: '/v3/signin/rejected?x=1' }]
      if (why) return [302, '', { location: `/signin/oauth/error?authError=${base64(`\n\u0014${why}\u0012\u0004text`)}` }]
      challenge = query.get('code_challenge')
      scope = all.says.parts?.map(part => `https://www.googleapis.com/auth/dataportability.chrome.${part}`).join(' ') ?? query.get('scope')
      const back = new URL(query.get('redirect_uri'))
      const to = more => `${back.origin}/?${new URLSearchParams({ state: query.get('state'), ...more })}`
      return [200, `<!doctype html><title>Google</title><a id="yes" href="${to({ code: 'the code', scope }).replaceAll('&', '&amp;')}">Allow</a> <a id="no" href="${to({ error: 'access_denied' }).replaceAll('&', '&amp;')}">Cancel</a> <a id="strange" href="${back.origin}/?state=wrong&amp;code=x">Somebody else</a>`]
    },
    'POST /keys'({ body }) {
      const what = Object.fromEntries(new URLSearchParams(body))
      if (what.client_secret !== 'program secret') return [401, { error: 'invalid_client' }]
      if (what.grant_type === 'authorization_code' && (what.code !== 'the code' || base64(createHash('sha256').update(what.code_verifier).digest()) !== challenge)) return [400, { error: 'invalid_grant' }]
      if (what.grant_type === 'refresh_token' && (all.isEnded || what.refresh_token !== 'person secret')) return [400, { error: 'invalid_grant' }]
      if (what.grant_type === 'authorization_code') Object.assign(all, { isGiven: true, isEnded: false, since: all.now() })
      const seconds = all.says.days * 24 * 3600 - 1 - Math.floor((all.now() - all.since) / 1000)
      keys.add(`Bearer key ${keys.size + 1}`)
      return [200, { access_token: `key ${keys.size}`, expires_in: 3599, token_type: 'Bearer', scope, refresh_token_expires_in: seconds, ...(what.grant_type === 'authorization_code' ? { refresh_token: 'person secret' } : {}) }]
    },
    'GET /v3/signin/rejected': () => [200, '<!doctype html><title>Sign in</title>This browser may not be secure'],
    'GET /signin/oauth/error': () => [200, '<!doctype html><title>Error</title>Access blocked'],
    'POST /end'() {
      all.isGiven = false
      return [200, {}]
    },
    'POST /data/authorization:reset'() {
      all.last.clear()
      all.jobs.clear()
      all.isGiven = false
      return [200, {}]
    },
    'POST /data/portabilityArchive:initiate'({ body }) {
      const { resources: [resource], startTime } = JSON.parse(body)
      const part = resource.replace('chrome.', '')
      if (all.isClosed) return fail(403, 'PERMISSION_DENIED', all.isClosed, { service: 'dataportability.googleapis.com' })
      if (!scope.includes(resource)) return [403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'The requested resources are not authorized by the OAuth token.' } }]
      const before = all.last.get(part)
      if (before && all.now() - before < 24 * HOUR) {
        return all.says.isOnce
          ? fail(429, 'RESOURCE_EXHAUSTED', 'RESOURCE_EXHAUSTED_ONE_TIME', { previous_job_ids: '[1]' })
          : fail(429, 'RESOURCE_EXHAUSTED', 'RESOURCE_EXHAUSTED_TIME_BASED', { previous_job_ids: '[1]', timestamp_after_24hrs: new Date(before + 24 * HOUR).toISOString() })
      }
      const running = [...all.jobs].find(([, job]) => job.part === part && !job.isDone)
      if (running) return fail(409, 'ALREADY_EXISTS', 'ALREADY_EXISTS_TIME_BASED', { job_id: running[0] })
      const id = `job-${all.jobs.size + 1}`
      all.jobs.set(id, { part, waits: all.waits, fails: all.fails, startTime })
      all.last.set(part, all.now())
      return [200, { archiveJobId: id, accessType: all.says.isOnce ? 'ACCESS_TYPE_ONE_TIME' : 'ACCESS_TYPE_TIME_BASED' }]
    },
  }
  const aboutJob = ({ way, port }) => {
    const [, id, what] = /^\/data\/archiveJobs\/([\w-]+)(.*)$/.exec(way) ?? []
    const job = all.jobs.get(id)
    if (!job) return id ? fail(404, 'NOT_FOUND', undefined, undefined) : null
    if (what === ':retry') {
      job.isDone = true
      const again = `job-${all.jobs.size + 1}`
      all.jobs.set(again, { ...job, isDone: false, fails: job.fails - 1 })
      return [200, { archiveJobId: again }]
    }
    if (job.waits-- > 0) return [200, { state: 'IN_PROGRESS' }]
    if (job.fails > 0) return [200, { state: 'FAILED' }]
    job.isDone = true
    return [200, { state: 'COMPLETE', exportTime: new Date(all.now()).toISOString(), urls: files[job.part] ? [job.part, 'index'].map(name => `http://127.0.0.1:${port}/files/${name}?signed=1`) : [] }]
  }

  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    const { pathname: way, searchParams: query } = new URL(request.url, 'http://localhost')
    const { port } = server.address()
    if (all.isAway) return response.destroy()
    all.asked.push({ way: `${request.method} ${way}`, query, body, cookie: request.headers.cookie ?? '', key: request.headers.authorization ?? '' })
    const file = /^\/files\/(\w+)$/.exec(way)?.[1]
    if (file) {
      response.writeHead(200, { 'content-type': 'application/zip' })
      // One of its files only says what is in the others.
      if (!files[file] && file !== 'index') return response.destroy()
      response.end(file === 'index' ? zipOf([{ name: 'Portability/archive_browser.json', contents: '{"serviceStatus":[]}' }]) : files[file](all.jobs))
      return
    }
    const isAllowed = !way.startsWith('/data/') || (!all.isEnded && keys.has(request.headers.authorization))
    const answer = isAllowed ? (WAYS[`${request.method} ${way}`]?.({ query, body }) ?? aboutJob({ way, port }) ?? [404, {}]) : [401, { error: { code: 401, status: 'UNAUTHENTICATED' } }]
    // Whoever asks in our name must not bring along what the person has open.
    response.writeHead(answer[0], { 'content-type': typeof answer[1] === 'string' ? 'text/html' : 'application/json', 'set-cookie': 'account=person; Path=/', ...answer[2] })
    response.end(typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  /** How much later it is here than in the world outside. */
  all.ahead = 0
  all.now = () => Date.now() + all.ahead
  all.url = `http://127.0.0.1:${server.address().port}/`
  all.close = () => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  }
  return all
}

/** The file with the key of a program, as Google gives it to whoever has made one there. */
export const keyFile = (kind = 'installed') =>
  JSON.stringify({ [kind]: { client_id: '123456789-abc_def.apps.googleusercontent.com', project_id: 'mine', auth_uri: 'https://accounts.google.com/o/oauth2/auth', token_uri: 'https://oauth2.googleapis.com/token', client_secret: 'program secret', redirect_uris: ['http://localhost'] } })
