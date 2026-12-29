// chrome.debugger: what a page sends and gets over the network, requests that wait until the extension has said how they go on, and cookies. The
// website is a server of our own. It has two names, so that a page can ask another website, and it speaks HTTP/1.1 or HTTP/2, because the engine
// changes the answers of the two in different ways.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import http from 'node:http'
import http2 from 'node:http2'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { driver, skip } from './lib/driver.mjs'
import { identity } from './lib/identity.mjs'
import { complaints } from './lib/window.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
/** Gives back what `test` finds, or nothing after a while. */
async function until(test, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(10)) if (test()) return test()
}
const base64 = text => Buffer.from(text).toString('base64')
const plain = text => Buffer.from(text, 'base64').toString()

/* ---- The website */

const HTML = { 'content-type': 'text/html' }
const TEXT = { 'content-type': 'text/plain; charset=utf-8' }
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const GREEK = 'Καλημέρα '.repeat(1000)
const WORKER = `
  oninstall = () => skipWaiting()
  onactivate = event => event.waitUntil(clients.claim())
  onfetch = event => /\\?(worker|made)$/.test(event.request.url) && event.respondWith(new Response('from the worker'))`
const WITH_SOCKET = `
  const socket = new WebSocket(location.origin.replace('http', 'ws') + '/in-worker')
  socket.onopen = () => socket.send('hello')
  socket.onclose = () => postMessage('closed')`
const TABLE = 'a;b;c\n'.repeat(5000)
const TAG = { etag: '"1"', 'cache-control': 'no-cache' }

/** What it answers: [status, headers, text], or nothing when it has done so itself or never will. `other` is the website under its other name. */
const ROUTES = {
  '/': () => [200, HTML, '<!doctype html><title>Start</title>'],
  '/second': ({ other }) => [200, HTML, `<!doctype html><title>Second</title><script>fetch('/data?own')</script><iframe src="${other}/inside"></iframe>`],
  '/inside': () => [200, { ...HTML, 'set-cookie': 'inside=1; Path=/' }, `<!doctype html><title>Inside</title><script>fetch('/data?inside')</script>`],
  '/data': ({ query }) => [200, { 'content-type': 'application/json' }, JSON.stringify({ asked: query })],
  '/echo': ({ headers, method, sent }) => [200, { 'content-type': 'application/json' }, JSON.stringify({ method, sent, headers })],
  '/moved': ({ query }) => [302, { location: query }, ''],
  '/loop': () => [302, { location: '/loop' }, ''],
  '/packed': () => [200, { ...TEXT, 'content-encoding': 'gzip' }, gzipSync(GREEK)],
  // It says that it is packed, and is not.
  '/not-packed': () => [200, { ...TEXT, 'content-encoding': 'gzip' }, 'plain'],
  // Only in itself it says in which alphabet it is written.
  '/old-letters': () => [200, HTML, Buffer.from('<meta charset="iso-8859-7"><p>\xca\xe1\xeb\xe7', 'latin1')],
  '/marked': ({ headers }) =>
    headers['if-none-match'] ? [304, TAG, ''] : [200, { ...HTML, ...TAG }, '<!doctype html><title>Marked</title>'],
  '/table.csv': ({ query }) => [
    200,
    { 'content-type': 'text/csv', 'content-encoding': 'gzip', 'content-disposition': `attachment; filename="${query}.csv"` },
    gzipSync(TABLE),
  ],
  '/dot.png': () => [200, { 'content-type': 'image/png' }, DOT],
  '/kept': () => [200, { ...TEXT, 'cache-control': 'max-age=600' }, 'kept'],
  '/large': () => [200, TEXT, 'x'.repeat(60_000)],
  '/late': ({ response }) => void setTimeout(() => response.writeHead(200, TEXT).end('late'), 500),
  '/never': () => undefined,
  // It begins, and never ends.
  '/endless': ({ response }) => void response.writeHead(200, HTML).write('<!doctype html><title>Endless</title>'),
  '/size': ({ sent }) => [200, TEXT, String(sent.length)],
  '/cut': ({ response }) => void response.socket.destroy(),
  '/socket.js': () => [200, { 'content-type': 'text/javascript' }, WITH_SOCKET],
  '/worker.js': () => [200, { 'content-type': 'text/javascript' }, WORKER],
  '/locked': ({ headers }) =>
    headers.authorization === `Basic ${base64('me:secret')}` ? [200, TEXT, 'let in'] : [401, { ...TEXT, 'www-authenticate': 'Basic realm="here"' }, 'who are you'],
  '/cookies': () => [200, { ...TEXT, 'set-cookie': ['seen=1; Path=/', 'hidden=2; Path=/; HttpOnly'] }, 'set'],
  // Whoever signs in here is sent on to another website, and the browser would take along what was typed.
  '/sign-in': ({ other }) => [307, { location: `${other}/taken`, 'set-cookie': 'step=1; Path=/' }, ''],
  '/taken': ({ method, sent }) => [200, HTML, `<!doctype html><title>${method} [${sent}]</title>`],
}
/** Another website may read only the answers of these. */
const SHARED = ['/sign-in', '/taken']

/** Its addresses under both names, `at(name)` for others, and `asked`: what has come there, as { version, host, method, path, sent, cookie }. */
async function website(t, { isSafe = false } = {}) {
  const asked = []
  const connections = new Set()
  const addressOf = name => `${isSafe ? 'https' : 'http'}://${name}:${server.address().port}`
  const answer = async (request, response) => {
    const { headers, httpVersion: version, method, url } = request
    const { hostname: host, pathname, search } = new URL(url, `http://${headers[':authority'] ?? headers.host}`)
    const sent = Buffer.concat(await request.toArray()).toString()
    asked.push({ version, host, method, path: pathname + search, sent, cookie: headers.cookie })
    const other = addressOf(host === '127.0.0.1' ? 'localhost' : '127.0.0.1')
    const said = ROUTES[pathname]?.({ headers, method, other, query: decodeURIComponent(search.slice(1)), response, sent })
    const [status, more, text] = said ?? (ROUTES[pathname] ? [] : [404, TEXT, 'nothing here'])
    const isShared = SHARED.includes(pathname)
    const shared = { 'access-control-allow-origin': headers.origin ?? '*', 'access-control-allow-credentials': 'true' }
    if (status) response.writeHead(status, { ...(isShared ? shared : {}), ...more }).end(text)
  }
  const server = isSafe ? http2.createSecureServer(identity(), answer) : http.createServer(answer)
  server.on(isSafe ? 'session' : 'connection', one => connections.add(one))
  server.on('upgrade', ({ headers }, socket) => {
    const key = createHash('sha1').update(`${headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
    socket.on('error', () => {})
    // It says hello, and then goodbye.
    socket.once('data', () => socket.write(Buffer.from([0x81, 5, ...Buffer.from('hello'), 0x88, 0])))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    for (const one of connections) one.destroy()
    server.close()
  })
  return { asked, here: addressOf('127.0.0.1'), there: addressOf('localhost'), at: addressOf }
}

/* ---- The extension */

/** For a page of that website, taken already, what driver() gives back, and:
 *   open(address)      goes there and waits until it has arrived
 *   next(name, about)  the next event of this name, if need be one that says something about this address or request
 *   rest()             all events that nobody has asked for yet
 *   begin(code)        code in the page that has to wait for us. It gives back a function that waits for its answer
 *   refused(…)         the words with which a command is refused
 *   state(), before    what an extension can have changed: how the first two tabs load, and how many listen to the engine. Now, and before it came */
async function using(t, web) {
  // All names lead to this computer.
  const browser = await driver(t, { settings: { 'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0 } })
  const { heard, inPage, run, send } = browser
  const open = address =>
    run(
      `const { linkedBrowser: page } = tabs()[0]
       // The engine drops a load when the tab is just changing to the process of the page before.
       const isQuiet = () => !tabs()[0].hasAttribute('busy')
       await until(isQuiet)
       const { currentWindowGlobal: before } = page.browsingContext
       page.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
       await until(() => page.browsingContext.currentWindowGlobal !== before && page.currentURI.spec === args[1] && isQuiet())`,
      address,
    )
  const events = []
  const next = async (name, about = '') => {
    const aboutWhat = ({ frame, request, requestId, response }) => [frame?.url, request?.url, response?.url, requestId].join(' ')
    const isMeant = ({ method, params }) => method === name && aboutWhat(params).includes(about)
    for (const end = Date.now() + 8000; Date.now() < end; events.push(...(await heard(name, 1000)))) {
      const at = events.findIndex(isMeant)
      if (at >= 0) return events.splice(at, 1)[0].params
    }
    throw new Error(`${name} ${about} has not come. There is: ${JSON.stringify(events).slice(0, 2000)}`)
  }
  const begin = async code => {
    await inPage(`window.done = null; (async () => { ${code} })().catch(({ name }) => name).then(value => { window.done = { value } }); return 0`)
    return () => inPage(`while (!window.done) await new Promise(resolve => setTimeout(resolve, 10)); return window.done.value`)
  }
  const state = () =>
    run(
      `const topics = ['modify-request', 'before-connect', 'examine-response', 'examine-cached-response', 'examine-merged-response', 'stop-request']
       const listening = [...topics.map(name => 'http-on-' + name), 'service-worker-synthesized-response', 'browsing-context-attached']
       return {
         pages: tabs().slice(0, 2).map(({ linkedBrowser: { browsingContext: page } }) => [page.defaultLoadFlags, page.forceOffline]),
         listening: listening.map(topic => [...Services.obs.enumerateObservers(topic)].length),
       }`,
    )
  await open(`${web.here}/`)
  const before = await state()
  await browser.attach()
  return {
    ...browser,
    before,
    begin,
    next,
    open,
    state,
    refused: (method, params) => send(method, params).then(() => 'done', ({ message }) => JSON.parse(message).message),
    rest: async () => [...events.splice(0), ...(await heard())],
  }
}

test('what a page sends and gets', { skip, timeout: 110_000 }, async t => {
  const web = await website(t)
  const browser = await using(t, web)
  const { begin, inPage, next, open, refused, rest, run, send } = browser
  const { here, there } = web
  const get = address => inPage(`return fetch(args[0]).then(answer => answer.text())`, address)

  await t.test('a request is told from its first word to its last, and keeps its name over a redirect', async () => {
    await send('Page.enable')
    await send('Network.enable', { maxPostDataSize: 65536 })
    await get('/moved?/data?after#part')
    const [first, second] = [await next('Network.requestWillBeSent'), await next('Network.requestWillBeSent')]
    const { requestId } = first
    assert.deepEqual([first.type, first.request.method, first.request.url, first.documentURL], ['Fetch', 'GET', `${here}/moved?/data?after`, `${here}/`])
    assert.deepEqual([second.requestId, second.request.url, second.redirectResponse.status], [requestId, `${here}/data?after`, 302])
    const { response } = await next('Network.responseReceived', requestId)
    assert.deepEqual([response.status, response.mimeType, response.protocol, response.url], [200, 'application/json', 'http/1.1', `${here}/data?after`])
    assert.ok((await next('Network.loadingFinished', requestId)).encodedDataLength > 0)
    assert.deepEqual(await send('Network.getResponseBody', { requestId }), { body: '{"asked":"after"}', base64Encoded: false })
    // The heads as they went over the line.
    assert.equal((await next('Network.requestWillBeSentExtraInfo')).headers['Sec-Fetch-Site'], 'same-origin')
    assert.deepEqual([(await next('Network.responseReceivedExtraInfo')).statusCode, (await next('Network.responseReceivedExtraInfo')).statusCode], [302, 200])
  })

  await t.test('what was sent and what came back can be read', async () => {
    await inPage(`await fetch('/echo', { method: 'POST', body: 'Γειά' })`)
    const { request, requestId } = await next('Network.requestWillBeSent', '/echo')
    assert.equal(request.postData, 'Γειά')
    assert.deepEqual(await send('Network.getRequestPostData', { requestId }), { postData: 'Γειά', base64Encoded: false })
    const textOf = async address => {
      await get(address)
      const { requestId: id } = await next('Network.requestWillBeSent', address)
      await next('Network.loadingFinished', id)
      return send('Network.getResponseBody', { requestId: id })
    }
    assert.deepEqual(await textOf('/packed'), { body: GREEK, base64Encoded: false })
    assert.deepEqual(await textOf('/dot.png'), { body: DOT.toString('base64'), base64Encoded: true })
    assert.deepEqual(await textOf('/old-letters'), { body: '<meta charset="iso-8859-7"><p>Καλη', base64Encoded: false })
    await inPage(`await fetch('/not-packed').then(answer => answer.text()).catch(() => {})`)
    const { requestId: broken } = await next('Network.requestWillBeSent', '/not-packed')
    await next('Network.loadingFinished', broken)
    assert.equal(await refused('Network.getResponseBody', { requestId: broken }), 'No data found for resource with given identifier')
    assert.equal(await refused('Network.getResponseBody', { requestId: 'nobody' }), 'No resource with given identifier found')
    assert.equal(await refused('Network.getRequestPostData', { requestId: 'nobody' }), 'No resource with given id was found')
  })

  await t.test('when the server says that nothing is new a request ends too, however often', async () => {
    for (const time of [1, 2, 3, 4]) {
      await open(`${here}/marked`)
      await get('/marked?part')
      for (const address of ['/marked', '/marked?part']) {
        const { requestId } = await next('Network.requestWillBeSent', address)
        const start = Date.now()
        await next('Network.loadingFinished', requestId)
        // The engine says it as soon as it cleans its memory, and that can take long.
        assert.ok(Date.now() - start < 1500, `${address}, for the ${time}. time: ${Date.now() - start} ms`)
        assert.match((await send('Network.getResponseBody', { requestId })).body, /Marked/)
      }
    }
    assert.equal(web.asked.filter(({ path }) => path === '/marked').length, 4)
    await open(`${here}/`)
    await rest()
  })

  await t.test('one that fails says why, in the words of Chrome', async () => {
    const why = async (address, how = {}) => {
      await inPage(`await fetch(...args).catch(() => {})`, address, how)
      const { requestId } = await next('Network.requestWillBeSent', address)
      const { blockedReason, canceled, corsErrorStatus, errorText } = await next('Network.loadingFailed', requestId)
      return [errorText, canceled, blockedReason ?? corsErrorStatus?.corsError]
    }
    assert.deepEqual(await why('/cut'), ['net::ERR_CONNECTION_RESET', false, undefined])
    assert.deepEqual(await why('/loop'), ['net::ERR_TOO_MANY_REDIRECTS', false, undefined])
    assert.deepEqual(await why(`${there}/data`), ['net::ERR_FAILED', false, 'MissingAllowOriginHeader'])
    assert.deepEqual(await why(`${there}/data`, { method: 'PUT' }), ['net::ERR_FAILED', false, 'PreflightMissingAllowOriginHeader'])
    // The page does not want to go where this leads to.
    assert.deepEqual(await why('/moved?/data', { redirect: 'error' }), ['net::ERR_FAILED', false, undefined])
    assert.deepEqual(await why('/moved?/data?by-hand', { redirect: 'manual' }), ['net::ERR_ABORTED', true, undefined])
    const { redirectResponse, request } = await next('Network.requestWillBeSent', '/data?by-hand')
    assert.deepEqual([request.url, redirectResponse.status], [`${here}/data?by-hand`, 302])
    await send('Network.setBlockedURLs', { urls: ['/data?no'] })
    assert.deepEqual(await why('/data?no'), ['net::ERR_BLOCKED_BY_CLIENT', false, 'inspector'])
    await get('/data-no')
    await send('Network.setBlockedURLs', { urls: ['*/*/*/*/*.JS'] })
    assert.deepEqual(await why('/a/b/c.js'), ['net::ERR_BLOCKED_BY_CLIENT', false, 'inspector'])
    // With a regular expression the whole browser would stand still for many seconds.
    const start = Date.now()
    await get(`/${'a/'.repeat(1000)}`)
    assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`)
    await send('Network.setBlockedURLs', { urls: [] })
    // Another extension stops it before its first word, for example one against advertisements.
    await run(
      `window.other = { observe: channel => channel.QueryInterface(Ci.nsIChannel).URI.query === 'ad' && channel.cancel(Cr.NS_ERROR_BLOCKED_BY_POLICY) }
       Services.obs.addObserver(other, 'http-on-modify-request')`,
    )
    assert.deepEqual(await why('/data?ad'), ['net::ERR_BLOCKED_BY_CLIENT', false, 'other'])
    await run(`Services.obs.removeObserver(other, 'http-on-modify-request')`)
    await inPage(`const stop = new AbortController(); setTimeout(() => stop.abort(), 50); await fetch('/never', { signal: stop.signal }).catch(() => {})`)
    const { canceled, errorText } = await next('Network.loadingFailed', (await next('Network.requestWillBeSent', '/never')).requestId)
    assert.deepEqual([errorText, canceled], ['net::ERR_ABORTED', true])
  })

  await t.test('a page and all that it asks for have one name', async () => {
    await open(`${here}/second`)
    const document = await next('Network.requestWillBeSent', '/second')
    const { frame } = await next('Page.frameNavigated', '/second')
    assert.deepEqual([document.type, document.requestId, document.loaderId, document.frameId], ['Document', frame.loaderId, frame.loaderId, frame.id])
    const own = await next('Network.requestWillBeSent', '/data?own')
    assert.deepEqual([own.loaderId, own.frameId], [frame.loaderId, frame.id])
    // Extensions forget all requests when one belongs to a document of another website. So a frame is told as something that the page has asked for.
    const inside = [await next('Network.requestWillBeSent', '/inside'), await next('Network.requestWillBeSent', '/data?inside')]
    const { frame: within } = await next('Page.frameNavigated', '/inside')
    for (const one of inside) assert.deepEqual([one.documentURL, one.loaderId, one.frameId], [`${here}/second`, within.loaderId, within.id])
    // Of the page before nobody can ask for anything any more.
    const { requestId } = document
    assert.match((await send('Network.getResponseBody', { requestId })).body, /<title>Second/)
    await open(`${here}/`)
    assert.equal(await refused('Network.getResponseBody', { requestId }), 'No resource with given identifier found')
  })

  await t.test('turned off and on again within a moment', async () => {
    const answer = await begin(`return fetch('/late').then(answer => answer.text())`)
    const { requestId } = await next('Network.requestWillBeSent', '/late')
    await send('Network.disable')
    await wait(50)
    await send('Network.enable')
    assert.equal(await answer(), 'late')
    assert.equal((await next('Network.responseReceived', '/late')).requestId, requestId)
    assert.equal((await send('Network.getResponseBody', { requestId })).body, 'late')
    // While it is off nothing is told.
    await send('Network.disable')
    await rest()
    await get('/data?unseen')
    await send('Network.enable')
    await get('/data?seen')
    await next('Network.loadingFinished', (await next('Network.requestWillBeSent', '/data?seen')).requestId)
    assert.deepEqual((await rest()).filter(({ params }) => JSON.stringify(params).includes('unseen')), [])
  })

  await t.test('a web socket', async () => {
    await inPage(
      `const socket = new WebSocket(location.origin.replace('http', 'ws') + '/socket')
       socket.onopen = () => socket.send('Γειά')
       await new Promise(resolve => { socket.onclose = resolve })`,
    )
    const { requestId, url } = await next('Network.webSocketCreated')
    assert.equal(url, `${here}/socket`.replace('http', 'ws'))
    assert.equal((await next('Network.webSocketHandshakeResponseReceived', requestId)).response.status, 101)
    assert.equal((await next('Network.webSocketFrameSent', requestId)).response.payloadData, 'Γειά')
    assert.equal((await next('Network.webSocketFrameReceived', requestId)).response.payloadData, 'hello')
    await next('Network.webSocketClosed', requestId)
    assert.deepEqual((await rest()).filter(({ method }) => !method.startsWith('Network.webSocket')), [])
    // What goes through one of a worker the engine does not tell, so nobody hears of it at all.
    await inPage(`await new Promise(resolve => { new Worker('/socket.js').onmessage = resolve })`)
    const { requestId: script } = await next('Network.requestWillBeSent', '/socket.js')
    await next('Network.loadingFinished', script)
    await get('/data?last')
    await next('Network.loadingFinished', (await next('Network.requestWillBeSent', '/data?last')).requestId)
    assert.deepEqual((await rest()).filter(({ method }) => method.startsWith('Network.webSocket')), [])
  })

  await t.test('a service worker of the website can be passed by', async () => {
    await inPage(
      `await navigator.serviceWorker.register('/worker.js')
       if (!navigator.serviceWorker.controller) await new Promise(resolve => { navigator.serviceWorker.oncontrollerchange = resolve })`,
    )
    assert.equal(await get('/data?worker'), 'from the worker')
    const { requestId, response } = await next('Network.responseReceived', '/data?worker')
    assert.deepEqual([response.fromServiceWorker, (await send('Network.getResponseBody', { requestId })).body], [true, 'from the worker'])
    // Also when the page asks another website, that would not let it read its own answer.
    assert.equal(await get(`${there}/data?made`), 'from the worker')
    const { requestId: made } = await next('Network.responseReceived', '/data?made')
    await next('Network.loadingFinished', made)
    assert.equal((await send('Network.getResponseBody', { requestId: made })).body, 'from the worker')
    await send('Network.setBypassServiceWorker', { bypass: true })
    assert.equal(await get('/data?worker'), '{"asked":"worker"}')
    await send('Network.setBypassServiceWorker', { bypass: false })
    assert.equal(await get('/data?worker'), 'from the worker')
    await inPage(`for (const one of await navigator.serviceWorker.getRegistrations()) await one.unregister()`)
    await open(`${here}/`)
  })

  await t.test('what an extension sets counts for this page alone', async () => {
    await send('Network.setExtraHTTPHeaders', { headers: { 'X-Own': 'mine', Cookie: 'made=up', Referer: 'https://example.com/' } })
    const { cookie, referer, 'x-own': own } = JSON.parse(await get('/echo')).headers
    assert.deepEqual({ cookie, own, referer }, { cookie: undefined, own: 'mine', referer: `${here}/` })
    assert.equal(await refused('Network.setExtraHTTPHeaders', { headers: { 'not a name': '1' } }), 'Invalid header name')
    await send('Network.setUserAgentOverride', { userAgent: 'Something else' })
    assert.equal(JSON.parse(await get('/echo')).headers['user-agent'], 'Something else')

    const times = async () => {
      web.asked.length = 0
      await get('/kept')
      return web.asked.length
    }
    assert.deepEqual([await times(), await times()], [1, 0])
    await send('Network.setCacheDisabled', { cacheDisabled: true })
    assert.deepEqual([await times(), await times()], [1, 1])
    await send('Network.setCacheDisabled', { cacheDisabled: false })

    const slowly = { offline: false, latency: 200, downloadThroughput: 100_000, uploadThroughput: -1 }
    await send('Network.emulateNetworkConditions', slowly)
    assert.ok((await inPage(`const start = performance.now(); await (await fetch('/large')).text(); return performance.now() - start`)) > 700)
    await send('Network.emulateNetworkConditions', { ...slowly, offline: true })
    const comes = async address => (await get(address).catch(() => 'nothing')) !== 'nothing'
    assert.equal(await inPage(`return navigator.onLine`), false)
    // What is still good comes out of the cache. For all else the server would have to be asked, also when it was here before.
    assert.deepEqual([await comes('/kept'), await comes('/marked?part'), await comes('/data')], [true, false, false])
    await send('Network.setCacheDisabled', { cacheDisabled: true })
    assert.equal(await comes('/kept'), false)
    // The extension can answer all the same.
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/kept' }] })
    const answer = await begin(`return (await fetch('/kept')).text()`)
    const { requestId } = await next('Fetch.requestPaused', '/kept')
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: base64('ours') })
    assert.equal(await answer(), 'ours')
    await send('Fetch.disable')
    assert.deepEqual((await browser.state()).pages[1], browser.before.pages[1])
  })

  await t.test('the cache is used again, also when the page just goes on to another one', async () => {
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
    for (const time of [1, 2, 3, 4, 5]) {
      await send('Network.setCacheDisabled', { cacheDisabled: true })
      await run(
        `const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs')
         const { linkedBrowser: page } = tabs()[0]
         page.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
         Session.of(page.browserId).part('network')['Network.setCacheDisabled']({ cacheDisabled: false })
         await until(() => page.currentURI.spec === args[1] && !tabs()[0].hasAttribute('busy'))`,
        // The other one has a process of its own.
        `${time % 2 ? here : there}/?${time}`,
      )
      assert.deepEqual((await browser.state()).pages, browser.before.pages, `for the ${time}. time`)
    }
    await rest()
  })

  await t.test('when it lets go all is as before, also for what is under way', async () => {
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 1000, uploadThroughput: -1 })
    const large = await begin(`return (await (await fetch('/large')).text()).length`)
    await next('Network.responseReceived', '/large')
    await browser.detach()
    // At this speed it would take a minute.
    assert.equal(await large(), 60_000)
    assert.equal(JSON.parse(await get('/echo')).headers['x-own'], undefined)
    assert.deepEqual(await browser.state(), browser.before)
  })

  assert.deepEqual(await complaints(browser), [])
})

test('requests that wait for the extension', { skip, timeout: 110_000 }, async t => {
  const [web, safe] = [await website(t), await website(t, { isSafe: true })]
  const browser = await using(t, web)
  const { begin, inPage, next, open, refused, rest, run, send } = browser
  const { here } = web
  // The certificate of this test.
  await run(`Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true)`)
  /** Goes to a page without waiting for it. */
  const go = address =>
    run(`tabs()[0].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, address)
  /** The page asks for an address, and the extension says how it goes on, once for each time that it waits. Gives back what the page has got. */
  const ask = async (address, how, ...answers) => {
    const answer = await begin(`const r = await fetch(...${JSON.stringify([address, how])}); return [r.status, await r.text()]`)
    for (const [method, params] of answers) await send(`Fetch.${method}`, { requestId: (await next('Fetch.requestPaused', address)).requestId, ...params })
    return answer()
  }

  await t.test('a password does not go on to another website, over HTTP/1.1 and over HTTP/2', async () => {
    const script = `fetch('/sign-in', { method: 'POST', body: 'password=secret' }).catch(() => {})`
    const form = `document.body.innerHTML = '<form method="post" action="/sign-in"><input name="password" value="secret"></form>'; document.forms[0].submit()`
    const patterns = ['Document', 'XHR', 'Fetch', 'Ping', 'Other'].map(resourceType => ({ resourceType, requestStage: 'Response' }))
    for (const [version, { asked, here: place }] of [['1.1', web], ['2.0', safe]]) {
      /** What the other website has got. */
      const arrived = async () => {
        const { cookie, path, ...taken } = (await until(() => asked.find(({ path }) => path === '/taken'))) ?? {}
        return taken
      }
      for (const code of [script, form]) {
        await open(`${place}/`)
        asked.length = 0
        await inPage(`${code}; return 0`)
        assert.deepEqual(await arrived(), { version, host: 'localhost', method: 'POST', sent: 'password=secret' }, 'without protection it does')
        // Both ways to say it.
        for (const answer of ['fulfillRequest', 'continueResponse']) {
          await open(`${place}/`)
          asked.length = 0
          await send('Fetch.enable', { patterns })
          await inPage(`${code}; return 0`)
          const { request, requestId, responseHeaders, responseStatusCode } = await next('Fetch.requestPaused', '/sign-in')
          assert.deepEqual([request.method, request.postData, responseStatusCode], ['POST', 'password=secret', 307])
          assert.deepEqual(asked.map(({ path }) => path), ['/sign-in'])
          const body = answer === 'fulfillRequest' ? { body: '' } : {}
          await send(`Fetch.${answer}`, { requestId, responseCode: 303, responseHeaders, ...body })
          await send('Fetch.continueRequest', { requestId: (await next('Fetch.requestPaused', '/taken')).requestId })
          assert.deepEqual(await arrived(), { version, host: 'localhost', method: 'GET', sent: '' })
          await send('Fetch.disable')
        }
      }
    }
  })

  await t.test('before a request goes out everything about it can be changed', async () => {
    await open(`${here}/`)
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/echo*' }] })
    web.asked.length = 0
    const more = { method: 'PUT', postData: base64('νέο'), headers: [{ name: 'X-Own', value: 'mine' }] }
    const [status, text] = await ask('/echo', { method: 'POST', body: 'old', headers: { 'x-old': '1' } }, ['continueRequest', more])
    const { headers, method, sent } = JSON.parse(text)
    assert.deepEqual([status, method, sent, headers['x-own'], headers['x-old']], [200, 'PUT', 'νέο', 'mine', undefined])
    // The page does not notice that it gets the answer of another address.
    assert.deepEqual(await ask('/echo?elsewhere', {}, ['continueRequest', { url: `${here}/data?there` }]), [200, '{"asked":"there"}'])
    assert.deepEqual(web.asked.map(({ path }) => path), ['/echo', '/data?there'])
  })

  await t.test('what is sent goes to another address as a whole, however large it is', async () => {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/echo*' }] })
    const size = async body => {
      const answer = await begin(`const r = await fetch('/echo', { method: 'POST', body: ${body} }); return Number(await r.text())`)
      await send('Fetch.continueRequest', { requestId: (await next('Fetch.requestPaused', '/echo')).requestId, url: `${here}/size` })
      return answer()
    }
    assert.equal(await size(`'x'.repeat(1000)`), 1000)
    assert.equal(await size(`'x'.repeat(18_000_000)`), 18_000_000)
    assert.equal(await size(`new Blob(['x'.repeat(18_000_000)])`), 18_000_000)
    const form = `const form = new FormData(); form.append('file', new File(['x'.repeat(18_000_000)], 'large.txt')); return form`
    assert.ok((await size(`(() => { ${form} })()`)) > 18_000_000)
  })

  await t.test('the answer of another address can be looked at too, before the page gets it', async () => {
    const both = [{ urlPattern: '*/echo*' }, { urlPattern: '*/echo*', requestStage: 'Response' }]
    /** Sends a request of the page to another address, and waits for the answer from there. */
    const elsewhere = async (url, more) => {
      const answer = await begin(`const r = await fetch('/echo'); return [r.status, r.url, await r.text()]`)
      await send('Fetch.continueRequest', { requestId: (await next('Fetch.requestPaused', '/echo')).requestId, url: here + url, ...more })
      return [answer, await next('Fetch.requestPaused')]
    }
    for (const [patterns, more] of [[both, {}], [both.slice(0, 1), { interceptResponse: true }]]) {
      await send('Fetch.enable', { patterns })
      const [answer, { request, requestId, responseStatusCode }] = await elsewhere('/data?there', more)
      assert.deepEqual([request.url, responseStatusCode], [`${here}/data?there`, 200])
      assert.equal(plain((await send('Fetch.getResponseBody', { requestId })).body), '{"asked":"there"}')
      await send('Fetch.continueRequest', { requestId })
      assert.deepEqual(await answer(), [200, `${here}/echo`, '{"asked":"there"}'])
    }
    await send('Fetch.enable', { patterns: both })
    const [changed, { requestId: first }] = await elsewhere('/data?changed')
    await send('Fetch.fulfillRequest', { requestId: first, responseCode: 201, body: base64('ours') })
    assert.deepEqual(await changed(), [201, `${here}/echo`, 'ours'])
    const [stopped, { requestId: second }] = await elsewhere('/data?stopped')
    await send('Fetch.failRequest', { requestId: second, errorReason: 'Failed' })
    assert.equal(await stopped(), 'TypeError')
    // Where it leads on to the page goes itself.
    const [moved, { requestId: third, responseStatusCode }] = await elsewhere('/moved?/data?moved')
    assert.equal(responseStatusCode, 302)
    await send('Fetch.continueRequest', { requestId: third })
    assert.deepEqual(await moved(), [200, `${here}/data?moved`, '{"asked":"moved"}'])
    await send('Fetch.disable')
  })

  await t.test('a pattern with many stars does not stop the browser', async () => {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/*/*/*/*.js' }] })
    const start = Date.now()
    await inPage(`await fetch('/' + 'a/'.repeat(1000))`)
    assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`)
    assert.deepEqual(await ask('/a/b/c.js', {}, ['fulfillRequest', { responseCode: 200, body: base64('ours') }]), [200, 'ours'])
    // A question mark is one letter or none, and with a backslash it is itself.
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/dat?a\\?own' }] })
    assert.deepEqual(await ask('/data?own', {}, ['fulfillRequest', { responseCode: 200, body: base64('ours') }]), [200, 'ours'])
    assert.equal(await inPage(`return (await fetch('/data?other')).text()`), '{"asked":"other"}')
    await send('Fetch.disable')
  })

  await t.test('an answer can come from the extension, and then the website is not asked', async () => {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/echo*' }] })
    web.asked.length = 0
    const responseHeaders = [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }]
    assert.deepEqual(await ask('/echo', {}, ['fulfillRequest', { responseCode: 201, responseHeaders, body: base64('φτιαγμένο') }]), [201, 'φτιαγμένο'])
    assert.equal(await ask('/echo', {}, ['failRequest', { errorReason: 'BlockedByClient' }]), 'TypeError')
    assert.deepEqual(web.asked, [])
    const elsewhere = { responseCode: 302, responseHeaders: [{ name: 'Location', value: '/data?after' }] }
    assert.deepEqual(await ask('/echo', {}, ['fulfillRequest', elsewhere]), [200, '{"asked":"after"}'])
  })

  await t.test('what comes back can be read, changed and stopped', async () => {
    await send('Network.enable')
    for (const { here: place } of [web, safe]) {
      await send('Fetch.disable')
      await open(`${place}/`)
      await send('Fetch.enable', { patterns: [{ requestStage: 'Response' }] })
      const answer = await begin(`const r = await fetch('/packed'); return [r.status, r.headers.get('x-own'), await r.text()]`)
      const { networkId, requestId } = await next('Fetch.requestPaused', '/packed')
      const { body } = await send('Fetch.getResponseBody', { requestId })
      assert.equal(plain(body), GREEK)
      const mine = [{ name: 'X-Own', value: 'mine' }]
      await send('Fetch.fulfillRequest', { requestId, responseCode: 203, responseHeaders: mine, body: base64('νέο') })
      assert.deepEqual(await answer(), [203, 'mine', 'νέο'])
      // Whoever asks for the text afterwards gets what the page has got.
      await next('Network.loadingFinished', networkId)
      assert.deepEqual(await send('Network.getResponseBody', { requestId: networkId }), { body: 'νέο', base64Encoded: false })
      assert.deepEqual(await ask('/data?as-it-is', {}, ['continueResponse', {}]), [200, '{"asked":"as-it-is"}'])
      assert.deepEqual(await ask('/data?missing', {}, ['continueResponse', { responseCode: 404, responseHeaders: [] }]), [404, '{"asked":"missing"}'])
      assert.equal(await ask('/data?stopped', {}, ['failRequest', { errorReason: 'Failed' }]), 'TypeError')
    }
    await send('Network.disable')
  })

  await t.test('nobody waits for the end of an answer that is replaced', async () => {
    await send('Network.enable')
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/endless*', requestStage: 'Response' }] })
    const answer = await begin(`const r = await fetch('/endless'); return [r.status, await r.text()]`)
    const { networkId, requestId } = await next('Fetch.requestPaused', '/endless')
    // Somebody already waits for the whole of it.
    const read = await browser.start('send', { tabId: browser.tabs[0] }, 'Fetch.getResponseBody', { requestId })
    await wait(100)
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: base64('ours') })
    assert.deepEqual(await answer(), [200, 'ours'])
    await next('Network.loadingFinished', networkId)
    assert.equal((await send('Network.getResponseBody', { requestId: networkId })).body, 'ours')
    assert.equal(JSON.parse((await read()).error).message, 'Another command has cancelled the fetch request')
    await send('Network.disable')

    // The engine has only a few lines to one website, so none of them may stay in use.
    for (let count = 1; count <= 12; count++) {
      // The other one has a process of its own.
      await go(`${count % 3 ? here : web.there}/endless?${count}`)
      const { requestId: page } = await next('Fetch.requestPaused', `/endless?${count}`)
      await send('Fetch.fulfillRequest', { requestId: page, responseCode: 200, body: base64(`<!doctype html><title>Page ${count}</title>`) })
      assert.equal(await run(`return until(() => tabs()[0].label === args[1] && !tabs()[0].hasAttribute('busy'))`, `Page ${count}`), true)
    }
    await send('Fetch.disable')
    await open(`${here}/`)
  })

  await t.test('a packed file is saved as it was before, also when the extension has read it', async () => {
    const saved = async (name, letGo) => {
      await send('Fetch.enable', { patterns: [{ urlPattern: '*.csv*', requestStage: 'Response' }] })
      await inPage(`const link = document.createElement('a'); link.href = '/table.csv?' + args[0]; document.body.append(link); link.click()`, name)
      const { requestId } = await next('Fetch.requestPaused', name)
      await letGo(requestId)
      const file = path.join(browser.place, `${name}.csv`)
      const isThere = () => readdirSync(browser.place).includes(`${name}.csv`) && !readdirSync(browser.place).includes(`${name}.csv.part`)
      // On a busy computer the first one of all takes a while.
      await until(() => isThere() && readFileSync(file).length > 0, 15_000)
      await wait(100)
      await send('Fetch.disable')
      return readFileSync(file, 'latin1') === TABLE
    }
    const read = requestId => send('Fetch.getResponseBody', { requestId }).then(({ body }) => assert.equal(plain(body), TABLE))
    assert.equal(await saved('held', requestId => send('Fetch.continueRequest', { requestId })), true)
    assert.equal(await saved('read', requestId => read(requestId).then(() => send('Fetch.continueRequest', { requestId }))), true)
    assert.equal(await saved('left', requestId => read(requestId).then(() => send('Fetch.disable'))), true)
  })

  await t.test('a whole page can be another one', async () => {
    await send('Fetch.enable', { patterns: [{ requestStage: 'Response' }] })
    await go(`${here}/second`)
    const { requestId, resourceType } = await next('Fetch.requestPaused', '/second')
    assert.equal(resourceType, 'Document')
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: base64('<!doctype html><title>Ours</title>') })
    assert.equal(await run(`return until(() => tabs()[0].label === 'Ours')`), true)
    await go(`${here}/inside`)
    const { requestId: another } = await next('Fetch.requestPaused', '/inside')
    await send('Fetch.failRequest', { requestId: another, errorReason: 'BlockedByClient' })
    assert.equal(await run(`return until(() => /^about:/.test(tabs()[0].linkedBrowser.browsingContext.currentWindowGlobal.documentURI.spec))`), true)
    await send('Fetch.disable')
    await open(`${here}/`)
  })

  await t.test('a question for a password goes to the extension', async () => {
    await send('Network.enable')
    await rest()
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/locked' }], handleAuthRequests: true })
    const answer = await begin(`const r = await fetch('/locked'); return [r.status, await r.text()]`)
    await send('Fetch.continueRequest', { requestId: (await next('Fetch.requestPaused', '/locked')).requestId })
    const { authChallenge, requestId } = await next('Fetch.authRequired', '/locked')
    assert.deepEqual(authChallenge, { source: 'Server', origin: here, scheme: 'basic', realm: 'here' })
    assert.equal(await refused('Fetch.continueRequest', { requestId }), 'authChallengeResponse required.')
    await send('Fetch.continueWithAuth', { requestId, authChallengeResponse: { response: 'ProvideCredentials', username: 'me', password: 'secret' } })
    assert.deepEqual(await answer(), [200, 'let in'])
    // Of the first answer nobody hears. Whoever takes the first head that is told would believe that the password was wrong.
    const { requestId: networkId } = await next('Network.requestWillBeSent', '/locked')
    assert.equal((await next('Network.responseReceived', networkId)).response.status, 200)
    await next('Network.loadingFinished', networkId)
    const heads = (await rest()).filter(({ method }) => method.endsWith('ExtraInfo')).map(({ method, params }) => [method, params.statusCode])
    assert.deepEqual(heads, [['Network.requestWillBeSentExtraInfo', undefined], ['Network.responseReceivedExtraInfo', 200]])
    await send('Network.disable')
  })

  await t.test('what the page gives up waits no longer', async () => {
    await send('Fetch.enable')
    await inPage(`window.stop = new AbortController(); window.gone = fetch('/data?given-up', { signal: stop.signal }).catch(({ name }) => name); return 0`)
    const { requestId } = await next('Fetch.requestPaused', 'given-up')
    assert.equal(await inPage(`stop.abort(); return gone`), 'AbortError')
    assert.equal(await refused('Fetch.continueRequest', { requestId }), 'Invalid InterceptionId.')
  })

  await t.test('other tabs go on as always, and nobody hears of them', async () => {
    await send('Network.enable')
    await send('Fetch.enable', { patterns: [{}, { requestStage: 'Response' }] })
    await rest()
    const label = await run(
      `const [, tab] = tabs()
       tab.linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
       await until(() => tab.label === 'Second' && !tab.hasAttribute('busy'))
       return tab.label`,
      `${here}/second`,
    )
    assert.equal(label, 'Second')
    assert.deepEqual(await rest(), [])
    await send('Network.disable')
  })

  await t.test('what cannot be held does not go on either', async () => {
    const inSession = code =>
      run(
        `const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs')
         const session = Session.of(tabs()[0].linkedBrowser.browserId)
         ${code}`,
      )
    const signIn = `return fetch('/sign-in', { method: 'POST', body: 'password=secret' }).then(({ url }) => url, ({ name }) => name)`
    const asked = () => web.asked.splice(0).map(({ path }) => path)
    await send('Fetch.enable', { patterns: [{ requestStage: 'Response' }] })
    asked()
    // There is no way to the extension.
    await inSession(`window.told = session.tellExtension; session.tellExtension = () => { throw new Error('Nobody hears it') }`)
    assert.deepEqual([await inPage(signIn), asked()], ['TypeError', ['/sign-in']])
    await inSession(`session.tellExtension = window.told`)
    assert.match((await complaints(browser)).join(), /Nobody hears it/)
    await run(`Services.console.reset()`)

    // The part of the engine that tells of requests has gone silent, first between a request and its answer, and then before a request.
    await send('Fetch.enable', { patterns: [{}, { requestStage: 'Response' }] })
    const answer = await begin(signIn)
    const { requestId } = await next('Fetch.requestPaused', '/sign-in')
    await inSession(`session.part('network').observer.destroy()`)
    await send('Fetch.continueRequest', { requestId })
    assert.deepEqual([await answer(), asked()], ['TypeError', ['/sign-in']])
    assert.deepEqual([await inPage(signIn), asked()], ['TypeError', []])
    await browser.detach()
    await browser.attach()
  })

  await t.test('when it lets go, whatever waits goes on, and nothing that it has changed stays', async () => {
    const patterns = [{ urlPattern: '*/data*' }, { urlPattern: '*/kept*', requestStage: 'Response' }]
    for (const letGo of [() => send('Fetch.disable'), browser.detach]) {
      await send('Fetch.enable', { patterns })
      assert.deepEqual(await ask('/kept', {}, ['fulfillRequest', { responseCode: 200, body: base64('changed') }]), [200, 'changed'])
      const answer = await begin(`return Promise.all(['/data?waits', '/kept?waits', '/data?sent'].map(async address => (await fetch(address)).text()))`)
      await next('Fetch.requestPaused', '/data?waits')
      await next('Fetch.requestPaused', '/kept?waits')
      // This one waits for another address that never answers.
      const { requestId } = await next('Fetch.requestPaused', '/data?sent')
      await send('Fetch.continueRequest', { requestId, url: `${here}/never` })
      await letGo()
      assert.deepEqual(await answer(), ['{"asked":"waits"}', 'kept', '{"asked":"sent"}'])
      assert.equal(await inPage(`return (await fetch('/kept')).text()`), 'kept')
    }
    assert.deepEqual(await browser.state(), browser.before)
  })

  await t.test('when the tab closes nobody is asked for the password for which a page still waits', async () => {
    await run(`Services.obs.notifyObservers(null, 'net:clear-active-logins')`)
    await browser.attach()
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/data*' }], handleAuthRequests: true })
    await begin(`return Promise.all(['/data?closes', '/locked?closes'].map(address => fetch(address)))`)
    await next('Fetch.requestPaused', '/data?closes')
    await next('Fetch.authRequired', '/locked?closes')
    // With a dialog in the window none of these would come back.
    await run(`gBrowser.removeTab(tabs()[0])`)
    assert.equal((await browser.heard('target_closed')).at(-1).reason, 'target_closed')
    assert.deepEqual((await browser.state()).listening, browser.before.listening)
  })

  assert.deepEqual(await complaints(browser), [])
})

test('cookies, and places that are closed to the extension', { skip, timeout: 60_000 }, async t => {
  const web = await website(t)
  const browser = await using(t, web)
  const { inPage, next, refused, rest, run, send } = browser
  const { here } = web
  const [shop, store] = ['shop.example', 'addons.mozilla.org'].map(web.at)
  const namesOf = ({ cookies }) => cookies.map(({ domain, name }) => `${domain} ${name}`).sort()
  const frame = address =>
    inPage(
      `const frame = document.createElement('iframe')
       frame.src = args[0]
       document.body.append(frame)
       await new Promise(resolve => { frame.onload = resolve })`,
      address,
    )

  await t.test('it gets those of the page, also what no script may read, and no others', async () => {
    await inPage(`await fetch('/cookies')`)
    // What the person has elsewhere. An extension of Chrome would get all of it. What frames of the shop have got in this page belongs to this page
    // alone, and they do not know what the shop knows in a tab of its own.
    const partitionKey = '(http,127.0.0.1)'
    const elsewhere = [
      ['shop.example', 'theirs', { partitionKey }],
      ['shop.example', 'main', {}],
      ['addons.mozilla.org', 'store', { partitionKey }],
      ['127.0.0.1', 'container', { userContextId: 2 }],
      ['127.0.0.1', 'private', { privateBrowsingId: 1 }],
      ['127.0.0.1', 'news', { partitionKey: '(https,news.example)' }],
    ]
    await run(
      `const { SAMESITE_UNSET, SCHEME_HTTP } = Ci.nsICookie
       const later = Date.now() + 1e7
       for (const [host, name, attributes] of args[1]) Services.cookies.add(host, '/', name, '1', false, true, true, later, attributes, SAMESITE_UNSET, SCHEME_HTTP)`,
      elsewhere,
    )
    assert.deepEqual(namesOf(await send('Network.getCookies')), ['127.0.0.1 hidden', '127.0.0.1 seen'])
    assert.deepEqual(namesOf(await send('Network.getAllCookies')), ['127.0.0.1 hidden', '127.0.0.1 seen'])
    assert.deepEqual(await send('Storage.getCookies'), await send('Network.getAllCookies'))
    assert.deepEqual(await send('Network.getCookies', { urls: [`${shop}/`, `${store}/`] }), { cookies: [] })
  })

  await t.test('it can write one and take it away', async () => {
    const expires = Math.round(Date.now() / 1000) + 3600
    const own = { name: 'own', value: 'mine', path: '/echo', expires, httpOnly: true, sameSite: 'Strict' }
    assert.deepEqual(await send('Network.setCookie', { ...own, url: `${here}/` }), { success: true })
    const { cookies } = await send('Network.getCookies', { urls: [`${here}/echo`] })
    const said = { ...own, domain: '127.0.0.1', size: 7, secure: false, session: false, priority: 'Medium', sourceScheme: 'NonSecure', sourcePort: -1 }
    assert.deepEqual(cookies.find(({ name }) => name === 'own'), said)
    await send('Network.deleteCookies', { name: 'own', url: `${here}/` })
    assert.deepEqual(namesOf(await send('Network.getAllCookies')), ['127.0.0.1 hidden', '127.0.0.1 seen'])
    assert.equal(await refused('Network.setCookie', { ...own, url: `${shop}/` }), 'Permission denied')
    assert.equal(await refused('Network.setCookie', { name: 'nowhere', value: '1' }), 'At least one of the url or domain needs to be specified')
  })

  await t.test('the heads of requests show no others either, until their website stands in the page', async () => {
    await send('Network.enable')
    const heads = async address => {
      web.asked.length = 0
      await inPage(`await fetch(args[0], { mode: 'no-cors', credentials: 'include' })`, address)
      const { requestId } = await next('Network.requestWillBeSent', address)
      return [web.asked[0].cookie, (await next('Network.requestWillBeSentExtraInfo', requestId)).headers.Cookie]
    }
    assert.deepEqual(await heads(`${here}/data`), ['seen=1; hidden=2', 'seen=1; hidden=2'])
    assert.deepEqual(await heads(`${shop}/data`), ['theirs=1', undefined])
    await frame(`${shop}/inside`)
    assert.deepEqual(await heads(`${shop}/data?again`), ['theirs=1; inside=1', 'theirs=1; inside=1'])
    assert.deepEqual(namesOf(await send('Network.getAllCookies')), ['127.0.0.1 hidden', '127.0.0.1 seen', 'shop.example inside', 'shop.example theirs'])
  })

  await t.test('of a place that is closed to it, it only hears that it is asked', async () => {
    await rest()
    web.asked.length = 0
    await frame(`${store}/inside`)
    const { request, requestId } = await next('Network.requestWillBeSent')
    assert.deepEqual([request.url, request.headers], [`${store}/`, {}])
    const { response } = await next('Network.responseReceived', requestId)
    assert.deepEqual([response.url, response.headers], [`${store}/`, {}])
    await next('Network.loadingFinished', requestId)
    assert.equal(await refused('Network.getResponseBody', { requestId }), 'No data found for resource with given identifier')
    assert.deepEqual(await send('Network.getCookies', { urls: [`${store}/`] }), { cookies: [] })
    // The frame has asked for something itself, and nobody has heard of it.
    assert.ok(await until(() => web.asked.some(({ host, path }) => host === 'addons.mozilla.org' && path === '/data?inside')))
    await inPage(`await fetch('/data?last')`)
    await next('Network.requestWillBeSent', '/data?last')
    assert.doesNotMatch(JSON.stringify(await rest()), /inside/)
    // What the page sends there is no matter of the extension either.
    await inPage(`await fetch(args[0], { method: 'POST', mode: 'no-cors', body: 'password=secret' })`, `${store}/data`)
    const { request: sent, requestId: closed } = await next('Network.requestWillBeSent', store)
    assert.deepEqual([sent.method, sent.hasPostData, sent.postData, sent.postDataEntries], ['POST', undefined, undefined, undefined])
    assert.equal(await refused('Network.getRequestPostData', { requestId: closed }), 'No post data available for the request')

    await send('Fetch.enable', { patterns: [{ urlPattern: '*mozilla.org*' }] })
    await inPage(`window.answer = fetch(args[0], { mode: 'no-cors' }).then(() => 'there'); return 0`, `${store}/data`)
    const { requestId: held } = await next('Fetch.requestPaused')
    assert.equal(await refused('Fetch.fulfillRequest', { requestId: held, responseCode: 200, body: base64('ours') }), 'Permission denied')
    assert.equal(await refused('Fetch.continueRequest', { requestId: held, url: `${here}/data` }), 'Permission denied')
    await send('Fetch.continueRequest', { requestId: held })
    assert.equal(await inPage(`return answer`), 'there')
  })

  await t.test('it can clear those that it knows, and all others stay', async () => {
    await send('Network.clearBrowserCookies')
    assert.deepEqual(await send('Network.getAllCookies'), { cookies: [] })
    const left = await run(
      `const inPrivate = Services.cookies.getCookiesWithOriginAttributes('{"privateBrowsingId":1}')
       return [...Services.cookies.cookies, ...inPrivate].map(({ host, name }) => host + ' ' + name).sort()`,
    )
    const own = ['127.0.0.1 container', '127.0.0.1 news', '127.0.0.1 private']
    assert.deepEqual(left, [...own, 'addons.mozilla.org inside', 'addons.mozilla.org store', 'shop.example main'])
    const some = name => ({ cookies: [{ name, value: '1', url: `${here}/` }] })
    await send('Network.setCookies', some('one'))
    await send('Storage.setCookies', some('two'))
    assert.deepEqual(namesOf(await send('Storage.getCookies')), ['127.0.0.1 one', '127.0.0.1 two'])
    await send('Storage.clearCookies')
    assert.deepEqual(await send('Storage.getCookies'), { cookies: [] })
    await browser.detach()
    assert.deepEqual(await browser.state(), browser.before)
  })

  assert.deepEqual(await complaints(browser), [])
})
