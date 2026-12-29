// The page itself, for an extension that uses it: where it goes and what is told of that, its frames, its messages, files and new windows, and a
// page that goes on behind another one. What Chrome answers and in which order was recorded from a real Chromium.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { driver, skip } from './lib/driver.mjs'
import { nobody } from './lib/site.mjs'
import { stranger } from './lib/stranger.mjs'
import { complaints } from './lib/window.mjs'

const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R>>`
const DOT = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'
const STRICT = "script-src 'none'"
const RAN = '<script>window.ran = 1</script>'

/** It draws all the time, counts with a clock, and writes down what it hears of the keyboard and of whether somebody looks at it. */
const MOVES = `<p id="count"></p><form><input id="one"><input id="two"></form><div id="box"></div><script>
  first = [document.visibilityState, document.hasFocus()]
  drawn = ticks = 0
  const draw = () => { count.textContent = ++drawn; requestAnimationFrame(draw) }
  draw()
  setInterval(() => ticks++, 20)
  told = []
  const tell = ({ target, type }) => told.push(type + ' ' + (target === window ? 'window' : target === document ? 'document' : target.id))
  for (const type of ['focus', 'focusin', 'blur', 'focusout', 'visibilitychange']) addEventListener(type, tell, true)
</script>`

/** Files are asked for with these, and it writes down what it hears of them. */
const FIELDS = `<input type="file" id="one"><input type="file" id="several" multiple><script>
  heard = []
  for (const type of ['input', 'change', 'cancel']) addEventListener(type, ({ target }) => heard.push(type + ' ' + target.id), true)
</script>`

/** Pages that a website of its own is needed for: slow ones, others that send somebody on, and some that never arrive. `far` is the same website
 * by another name, so for the engine it is another one. */
async function website(t) {
  const html = (title, body = '') => ({ body: `<!doctype html><title>${title}</title>${body}` })
  const pages = {
    '/a': html('A', '<a id="low" href="#low">Low</a><p style="height: 3000px">'),
    '/b': html('B', '<p>B</p>'),
    '/moved': { status: 302, headers: { location: '/b' } },
    '/slow': { ...html('Slow'), ms: 500 },
    '/none': { status: 204 },
    '/bare': { status: 500 },
    '/missing': { ...html('Missing', 'There is a text'), status: 404 },
    '/pdf': { headers: { 'content-type': 'application/pdf' }, body: PDF },
    '/file': { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="kept.bin"' }, body: 'data' },
    '/frames': html('Frames', '<iframe name="near" src="/b"></iframe><iframe name="far" src="//localhost:PORT/b"></iframe>'),
    '/inner': html('Inner', '<p>inner secret</p><iframe src="/b"></iframe>'),
    '/busy': html('Busy', '<script>for (const n of [1, 2, 3]) fetch("/late?" + n)</script>'),
    '/late': { ms: 700, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' }, body: 'late' },
    '/whole': html('Whole', '<link rel="stylesheet" href="/style.css"><script src="/one.js"></script><img src="/dot.svg"><img src="/odd"><script>fetch("/late?4")</script>'),
    '/style.css': { headers: { 'content-type': 'text/css' }, body: '@import "/more.css"; p { color: green } /* ß */' },
    '/more.css': { headers: { 'content-type': 'text/css' }, body: 'p { margin: 0 }' },
    '/one.js': { headers: { 'content-type': 'text/javascript' }, body: 'window.one = 1' },
    // A website can call its types as it wants, also like something that every object has.
    '/odd': { headers: { 'content-type': 'constructor/of' }, body: 'odd' },
    '/json': { headers: { 'content-type': 'application/json' }, body: '{"hello":"world"}' },
    '/dot.svg': { headers: { 'content-type': 'image/svg+xml' }, body: DOT },
    '/strict': { ...html('Strict', RAN), headers: { 'cache-control': 'max-age=600', 'content-security-policy': STRICT } },
    '/asks': html('Asks', '<script>answers = []; ask = work => { onmessage = () => answers.push(work()); postMessage(0) }</script><iframe src="/b"></iframe>'),
    '/leave': html('Leave', '<script>addEventListener("beforeunload", event => window.isFree || event.preventDefault())</script>'),
    '/files': html('Files', FIELDS),
    '/form': html('Form', '<form method="post" action="/sent"><button>Order</button></form>'),
    '/sent': html('Sent', '<p>Thank you</p>'),
    '/moves': html('Moves', MOVES),
    '/around': html('Around', `${MOVES}<iframe src="//localhost:PORT/moves"></iframe>`),
  }
  const asked = []
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    const page = pages[new URL(request.url, 'http://x').pathname] ?? { status: 404 }
    const { body = '', headers = {}, ms = 0, status = 200 } = page
    const port = server.address().port
    setTimeout(() => response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(body.replace('PORT', port)), ms)
  })
  await new Promise(resolve => server.listen(0, resolve))
  t.after(() => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  const { port } = server.address()
  return { asked, url: `http://127.0.0.1:${port}`, far: `http://localhost:${port}` }
}

/** For code in the window of the browser: `inside` runs something in a document with all rights, and the person goes to an address with `load`. */
const HELP = `
  const inside = (context, code, how) => {
    const actor = context.currentWindowGlobal.getActor('MarionetteCommands')
    return actor.executeScript(code, [], { sandboxName: 'system', newSandbox: true, timeout: 10_000, filename: 'test', line: 0, ...how })
  }
  const load = (tab, address) =>
    tab.linkedBrowser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
`

const refusal = (message, code = -32000) => ({ error: JSON.stringify({ code, message }) })

/** The browser with that website, and what the steps have in common. They use the page at this place in the list of tabs. */
async function start(t, { at = 0, ...options } = {}) {
  const web = await website(t)
  const browser = await driver(t, options)
  const { ask, heard, tabs } = browser
  const run = (code, ...how) => browser.run(HELP + code, ...how)
  const tabId = tabs[at]
  const send = (method, params, which = at) => browser.send(method, params, which)
  const names = address => address?.replace(web.url, '').replace(web.far, 'far:')
  /** What has been heard, one line for each: its name and the place of which it speaks. */
  const inShort = list =>
    list
      .filter(({ method }) => /^(Page|Inspector)\./.test(method))
      .map(({ method, params: { frame, name, navigationType, reason, url } }) => [method.split('.')[1], name, names(frame?.url ?? url), navigationType ?? reason].filter(Boolean).join(' '))
  return {
    ...browser,
    run,
    web,
    names,
    inShort,
    attach: (which = at) => browser.attach(which),
    detach: (which = at) => browser.detach(which),
    send,
    /** The same without failing when it is refused. */
    say: (method, params) => ask('send', { tabId }, method, params),
    /** The same without waiting for the answer. It gives back a function that does. */
    begin: async (method, params) => {
      const answer = await browser.start('send', { tabId }, method, params)
      return async () => (await answer()).value
    },
    /** Whether a command still has no answer after a moment. */
    waits: async (method, params) => {
      // From here on the page of the extension is the one that is asked.
      await ask('names')
      const code = `
        const sent = window.ask('worker', 'send', ...args).then(() => false)
        return Promise.race([sent, new Promise(done => setTimeout(done, 300, true))])`
      return browser.page(code, { tabId }, method, params ?? null)
    },
    go: address => send('Page.navigate', { url: address.startsWith('/') ? web.url + address : address }),
    /** All until a page has stopped loading. */
    until: async (name = 'Page.frameStoppedLoading') => inShort(await heard(name)),
    /** Until everything in the page is there. Our page for errors never says so, but then it has a name. */
    whole: () =>
      run(
        `const isWhole = 'return document.readyState === "complete" || document.documentURI.startsWith("about:neterror") && Boolean(document.title)'
         await until(() => inside(tabs()[args[1]].linkedBrowser.browsingContext, isWhole))`,
        at,
      ),
    /** Code in a page or in one of its frames, also in one that is behind others. `page` is its window. */
    within: (code, { frame, which = at } = {}) =>
      run(
        `const { linkedBrowser: { browsingContext: top } } = tabs()[args[2]]
         const context = args[3] === null ? top : top.children[args[3]]
         const given = 'const done = arguments[0]; const page = window.wrappedJSObject;'
         const answer = await inside(context, given + 'Promise.resolve((() => {' + args[1] + '})()).then(value => done(JSON.stringify({ value })))', { async: true })
         return JSON.parse(answer?.data ?? answer).value`,
        code,
        which,
        frame ?? null,
      ),
  }
}

test('where a page goes', { skip, timeout: 110_000 }, async t => {
  const browser = await start(t)
  const { ask, attach, begin, detach, go, heard, inShort, names, run, say, send, until, web, whole, within } = browser
  await attach()
  await send('Page.enable')

  await t.test('to an address', async () => {
    const { frameTree } = await send('Page.getFrameTree')
    const [target] = await ask('targets')
    assert.equal(frameTree.frame.id, target.id)
    const { loaderId, ...answer } = await go('/a')
    assert.deepEqual(answer, { frameId: target.id, isDownload: false })
    const events = await heard('Page.frameStoppedLoading')
    assert.deepEqual(inShort(events), ['frameStartedNavigating /a differentDocument', 'frameStartedLoading', 'frameNavigated /a', 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading'])
    const { frame, type } = events.find(({ method }) => method === 'Page.frameNavigated').params
    assert.equal(type, 'Navigation')
    assert.deepEqual(
      { id: frame.id, loaderId: frame.loaderId, url: names(frame.url), origin: names(frame.securityOrigin), hasParent: 'parentId' in frame, kind: frame.mimeType },
      { id: target.id, loaderId, url: '/a', origin: '', hasParent: false, kind: 'text/html' },
    )
    assert.equal(events[0].params.loaderId, loaderId)
    assert.equal((await send('Page.getFrameTree')).frameTree.frame.loaderId, loaderId)
  })

  await t.test('to another place on it', async () => {
    const { frameId, isDownload, ...more } = await go('/a#low')
    assert.deepEqual([typeof frameId, isDownload, more], ['string', false, {}])
    const moved = ['frameStartedNavigating /a#low sameDocument', 'frameStartedLoading', 'navigatedWithinDocument /a#low fragment', 'frameStoppedLoading']
    assert.deepEqual(await until(), moved)
    // It is there already, and still there has to be an answer.
    await go('/a#low')
    assert.deepEqual(await until(), moved)
    const { frame } = (await send('Page.getFrameTree')).frameTree
    assert.deepEqual([names(frame.url), frame.urlFragment], ['/a', '#low'])
    await within(`page.history.pushState(null, '', '/pushed')`)
    assert.deepEqual(await until(), ['frameStartedLoading', 'navigatedWithinDocument /pushed historyApi', 'frameStoppedLoading'])
  })

  await t.test('the page goes by itself, and is sent on', async () => {
    await within(`page.location.href = '/moved'`)
    assert.deepEqual(await until(), [
      'frameRequestedNavigation /moved scriptInitiated',
      'frameStartedNavigating /moved differentDocument',
      'frameStartedLoading',
      'frameNavigated /b',
      'domContentEventFired',
      'loadEventFired',
      'frameStoppedLoading',
    ])
  })

  await t.test('commands for the page wait until the next one is there', async () => {
    const going = await begin('Page.navigate', { url: `${web.url}/slow` })
    assert.equal(names((await send('Page.getFrameTree')).frameTree.frame.url), '/slow')
    assert.equal((await going()).errorText, undefined)
    await until('Page.loadEventFired')
  })

  await t.test('to where it does not arrive', async () => {
    const outcome = async address => {
      const { errorText, isDownload } = await go(address)
      const events = await until()
      // A page of ours that somebody leaves before all of it is there complains.
      await whole()
      return { errorText, isDownload, events: events.slice(2) }
    }
    const nowhere = ['frameNavigated chrome-error://chromewebdata/', 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading']
    assert.deepEqual(await outcome('/none'), { errorText: 'net::ERR_ABORTED', isDownload: false, events: ['frameStoppedLoading'] })
    assert.deepEqual(await outcome('/bare'), { errorText: 'net::ERR_HTTP_RESPONSE_CODE_FAILURE', isDownload: false, events: nowhere })
    // This port is closed to all pages, and the engine does not even begin.
    assert.deepEqual(await outcome('http://127.0.0.1:9/'), { errorText: 'net::ERR_UNSAFE_PORT', isDownload: false, events: nowhere })
    const address = await nobody()
    assert.deepEqual(await outcome(address), { errorText: 'net::ERR_CONNECTION_REFUSED', isDownload: false, events: nowhere })
    const { frame } = (await send('Page.getFrameTree')).frameTree
    assert.deepEqual([frame.url, frame.unreachableUrl, frame.securityOrigin], ['chrome-error://chromewebdata/', address, '://'])
    // A mistake with a text of its own is a page like others.
    assert.deepEqual(await outcome('/missing'), { errorText: undefined, isDownload: false, events: ['frameNavigated /missing', 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading'] })
  })

  await t.test('to a file for reading, and to pages without a website', async () => {
    for (const [address, kind] of [[`${web.url}/pdf`, 'application/pdf'], ['data:text/html,<title>Own</title>own', 'text/html'], ['about:blank', 'text/html']]) {
      assert.equal((await go(address)).errorText, undefined)
      const events = await heard('Page.frameStoppedLoading')
      assert.deepEqual(inShort(events).slice(2), [`frameNavigated ${names(address)}`, 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading'])
      assert.equal(events.find(({ method }) => method === 'Page.frameNavigated').params.frame.mimeType, kind)
    }
    // Something can be done in such a page.
    const isOpen = await run(
      `const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs')
       const { browserId, browsingContext } = tabs()[0].linkedBrowser
       return Boolean(Session.of(browserId).inside(browsingContext))`,
    )
    assert.equal(isOpen, true)
  })

  await t.test('an answer that is only data is a page like others', async () => {
    await go('/json')
    const events = await heard('Page.frameStoppedLoading')
    assert.deepEqual(inShort(events).slice(2), ['frameNavigated /json', 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading'])
    const { result } = await send('Runtime.evaluate', { expression: 'document.body.innerText' })
    assert.equal(result.value, '{"hello":"world"}')
  })

  await t.test('a script writes the page anew', async () => {
    const writes = () => within(`page.eval("document.open(); document.write('<title>Anew</title><p>New</p>'); document.close()")`)
    const begins = ['documentOpened /a', 'lifecycleEvent init', 'domContentEventFired', 'lifecycleEvent DOMContentLoaded', 'loadEventFired', 'lifecycleEvent load']
    await go('/a')
    await whole()
    await send('Page.setLifecycleEventsEnabled', { enabled: true })
    await heard()
    const { loaderId } = (await send('Page.getFrameTree')).frameTree.frame
    const again = async () => {
      await writes()
      const events = []
      while (!events.some(({ params }) => params.name === 'load')) events.push(...(await heard('Page.lifecycleEvent')))
      const life = events.filter(({ params }) => params.loaderId && params.name !== 'networkIdle' && params.name !== 'networkAlmostIdle')
      assert.deepEqual([...new Set(life.map(({ params }) => params.loaderId))], [loaderId])
      return inShort(events).filter(one => !one.includes('network'))
    }
    assert.deepEqual(await again(), begins)
    assert.deepEqual(await again(), begins)
    // The network of the new one is looked at too.
    while (!(await heard('Page.lifecycleEvent')).some(({ params }) => params.name === 'networkIdle'));
    await send('Page.setLifecycleEventsEnabled', { enabled: false })
    // The same address without anything new is still another place in the history.
    await within(`page.history.pushState(null, '', page.location.href)`)
    assert.deepEqual(await until(), ['frameStartedLoading', 'navigatedWithinDocument /a historyApi', 'frameStoppedLoading'])
    // Somebody who comes later was not there when the page began.
    await detach()
    await attach()
    await send('Page.enable')
    await writes()
    assert.deepEqual(await until('Page.loadEventFired'), ['documentOpened /a', 'domContentEventFired', 'loadEventFired'])
    await heard()
  })

  await t.test('where an extension may not go', async () => {
    const no = refusal('Not allowed')
    const other = await run(`return WebExtensionPolicy.getActiveExtensions().find(({ id, mozExtensionHostname: host }) => host && id !== args[0]).getURL('manifest.json')`)
    const closed = ['about:config', 'chrome://browser/content/browser.xhtml', 'https://chromewebstore.google.com/', 'javascript:void 0', `view-source:${web.url}/a`, other]
    for (const url of closed) assert.deepEqual(await say('Page.navigate', { url }), no, url)
    assert.deepEqual(await say('Page.navigate', { url: 'file:///C:/' }), refusal('Navigating to local URL is not allowed'))
    assert.deepEqual(await say('Page.navigate', { url: 'nonsense' }), refusal('Cannot navigate to invalid URL'))
    assert.deepEqual(await say('Page.navigate', { url: web.url, frameId: 'nobody' }), refusal('No frame with given id found'))
    assert.deepEqual(await say('Page.navigate', { url: web.url, referrerPolicy: 'wrong' }), refusal('Invalid referrerPolicy', -32602))
    assert.match((await say('Page.navigate', {})).error, /"code":-32602,"data":"Failed to deserialize params\.url/)
    assert.deepEqual(await heard(), [])
  })

  await t.test('back, on, again, and not at all', async () => {
    await go('/a')
    await go('/b')
    await whole()
    await heard()
    const list = async () => {
      const { currentIndex, entries } = await send('Page.getNavigationHistory')
      return { now: names(entries[currentIndex].url), last: entries.slice(-2).map(({ title, url }) => [names(url), title]), entries, currentIndex }
    }
    const { currentIndex, entries, last, now } = await list()
    assert.deepEqual([now, last], ['/b', [['/a', 'A'], ['/b', 'B']]])
    assert.deepEqual(await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }), {})
    // The next command finds the page of which it speaks.
    assert.equal(names((await send('Page.getFrameTree')).frameTree.frame.url), '/a')
    const loaded = ['frameStartedLoading', 'frameNavigated /a', 'domContentEventFired', 'loadEventFired', 'frameStoppedLoading']
    assert.deepEqual(await until(), ['frameStartedNavigating /a historyDifferentDocument', ...loaded])
    assert.equal((await list()).now, '/a')
    assert.deepEqual(await say('Page.navigateToHistoryEntry', { entryId: 98765 }), refusal('No entry with passed id', -32602))

    const { loaderId } = (await send('Page.getFrameTree')).frameTree.frame
    assert.deepEqual(await send('Page.reload'), {})
    assert.deepEqual(await until(), ['frameStartedNavigating /a reload', ...loaded])
    assert.deepEqual(await say('Page.reload', { loaderId }), refusal('Reload was discarded because the page already navigated', -32602))

    const going = await begin('Page.navigate', { url: `${web.url}/slow` })
    assert.deepEqual(await send('Page.stopLoading'), {})
    assert.equal((await going()).errorText, 'net::ERR_ABORTED')

    assert.deepEqual(await send('Page.resetNavigationHistory'), {})
    const after = await list()
    assert.deepEqual([after.currentIndex, after.entries.map(({ url }) => names(url))], [0, ['/a']])
    await heard()
  })

  await t.test('a page that came out of a form is not loaded again', async () => {
    await go('/form')
    await whole()
    await heard()
    await within(`page.document.querySelector('button').click()`)
    await until('Page.loadEventFired')
    await whole()
    await heard()
    const windows = () => run('return [...Services.wm.getEnumerator(null)].length')
    const before = await windows()
    const no = refusal('This page came out of a form that was sent. Loading it again would send the form once more.')
    for (const params of [{}, { ignoreCache: true }]) assert.deepEqual(await say('Page.reload', params), no)
    // Nothing has begun, nobody was asked, and it was sent only once.
    assert.deepEqual([await heard(), await windows(), web.asked.filter(one => one === 'POST /sent').length], [[], before, 1])
  })

  await t.test('frames of all websites belong to the page', async () => {
    await go('/frames')
    await whole()
    const { childFrames, frame } = (await send('Page.getFrameTree')).frameTree
    assert.deepEqual(childFrames.map(({ frame: one }) => [one.name, names(one.url), one.parentId === frame.id]), [['near', '/b', true], ['far', 'far:/b', true]])
    const events = await heard()
    const of = ({ id }) => inShort(events.filter(({ params }) => (params?.frameId ?? params?.frame?.id) === id))
    for (const { frame: one } of childFrames) {
      const url = names(one.url)
      const begins = ['frameAttached', `frameRequestedNavigation ${url} initialFrameNavigation`, `frameStartedNavigating ${url} differentDocument`]
      assert.deepEqual(of(one), [...begins, 'frameStartedLoading', `frameNavigated ${url}`, 'frameStoppedLoading'])
    }
    const [near, far] = childFrames.map(({ frame: { id } }) => id)
    // One goes to another website and keeps its name.
    const { frameId, loaderId } = await send('Page.navigate', { frameId: near, url: `${web.far}/a` })
    assert.equal(frameId, near)
    const now = (await send('Page.getFrameTree')).frameTree.childFrames.find(({ frame: { id } }) => id === near).frame
    assert.deepEqual([names(now.url), now.loaderId], ['far:/a', loaderId])
    await heard()
    await within(`page.document.querySelector('[name=far]').remove()`)
    const [gone] = await heard('Page.frameDetached')
    assert.deepEqual(gone.params, { frameId: far, reason: 'remove' })
  })

  await t.test('nobody hears of a frame of another extension', async () => {
    // A website stands in it too, and a page of that website in there.
    const { address: secret, remove } = await stranger(browser, `<!doctype html><title>Secret</title>secret<iframe src="${web.far}/inner"></iframe>`)
    await go('/b')
    await until('Page.loadEventFired')
    await heard()
    await within(`const frame = page.document.createElement('iframe'); frame.src = '${secret}'; page.document.body.append(frame)`)
    const inside = await run(
      `const { browserId, browsingContext: top } = tabs()[0].linkedBrowser
       const frames = () => top.getAllBrowsingContextsInSubtree()
       await until(() => frames().filter(one => one.currentWindowGlobal?.isInitialDocument === false).length === 4)
       const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs')
       const { closed } = Session.of(browserId).notes
       return frames().map(one => [one.currentWindowGlobal.documentURI.spec, closed?.includes(one.id) ?? null])`,
    )
    // Our half in the page learns which frames these are, because it cannot see whose frame is around them.
    assert.deepEqual(inside, [[`${web.url}/b`, false], [secret, false], [`${web.far}/inner`, true], [`${web.far}/b`, true]])
    const events = await heard('Page.frameDetached')
    assert.equal(/moz-extension|inner/.test(JSON.stringify(events)), false)
    assert.equal(events.filter(({ method }) => method === 'Page.frameAttached').length, 1)
    assert.equal('childFrames' in (await send('Page.getFrameTree')).frameTree, false)
    // When it goes back to a page of the website it is there again.
    await within(`page.document.querySelector('iframe').src = '/a'`)
    assert.ok((await until('Page.frameNavigated')).includes('frameNavigated /a'))
    assert.equal(names((await send('Page.getFrameTree')).frameTree.childFrames[0].frame.url), '/a')
    await remove()
  })

  await t.test('the life of a document, up to a quiet network', async () => {
    await go('/a')
    await run('await wait(700)')
    await heard()
    await send('Page.setLifecycleEventsEnabled', { enabled: true })
    // First what has happened before.
    const past = ['commit', 'DOMContentLoaded', 'load', 'networkAlmostIdle', 'networkIdle']
    assert.deepEqual(inShort(await heard()), past.map(name => `lifecycleEvent ${name}`))
    const { loaderId } = await go('/busy')
    const events = []
    while (!events.some(({ params }) => params.name === 'networkIdle')) events.push(...(await heard('Page.lifecycleEvent')))
    const life = events.filter(({ method, params }) => method === 'Page.lifecycleEvent' && params.loaderId === loaderId).map(({ params }) => params)
    assert.deepEqual(life.map(({ name }) => name), ['init', 'DOMContentLoaded', 'load', 'networkAlmostIdle', 'networkIdle'])
    const at = Object.fromEntries(life.map(({ name, timestamp }) => [name, timestamp]))
    assert.ok(at.networkIdle - at.load > 0.4, 'the network was not quiet before the last request')
    await send('Page.setLifecycleEventsEnabled', { enabled: false })
    await go('/a')
    assert.equal((await until('Page.loadEventFired')).some(one => one.startsWith('lifecycleEvent')), false)
  })

  await t.test('of what a page is made', async () => {
    await go('/whole')
    await until('Page.loadEventFired')
    const { frame, resources } = (await send('Page.getResourceTree')).frameTree
    assert.deepEqual(
      resources.map(({ mimeType, type, url }) => [names(url), type, mimeType]).sort(),
      [['/dot.svg', 'Image', 'image/svg+xml'], ['/more.css', 'Stylesheet', 'text/css'], ['/odd', 'Image', 'constructor/of'], ['/one.js', 'Script', 'text/javascript'], ['/style.css', 'Stylesheet', 'text/css']],
    )
    const read = name => say('Page.getResourceContent', { frameId: frame.id, url: web.url + name })
    assert.deepEqual(await read('/style.css'), { value: { content: '@import "/more.css"; p { color: green } /* ß */', base64Encoded: false } })
    assert.deepEqual(await read('/dot.svg'), { value: { content: Buffer.from(DOT).toString('base64'), base64Encoded: true } })
    assert.match((await read('/whole')).value.content, /^<!doctype html><title>Whole/)
    assert.deepEqual(await read('/b'), refusal('No resource with given URL found'))
    assert.deepEqual(await say('Page.getResourceContent', { frameId: 'nobody', url: web.url }), refusal('No frame for given id found'))
  })

  await t.test('without the rules of the page against foreign scripts, as long as somebody wants it', async () => {
    const ran = async () => {
      // It comes out of the cache when it can, and must not lie there without its rules.
      await go('/b')
      await go('/strict')
      return within('return page.ran ?? null')
    }
    assert.equal(await ran(), null)
    await send('Page.setBypassCSP', { enabled: true })
    assert.equal(await ran(), 1)
    await send('Page.disable')
    assert.equal(await ran(), null)
    await heard()
    // Whoever has turned it off hears nothing more of it.
    await go('/b')
    assert.deepEqual(await heard(), [])
    await send('Page.enable')
  })

  await t.test('a frame that is closed to the extension keeps its rules, and nobody hears its address', async () => {
    const CLOSED = 'extensions.webextensions.restrictedDomains'
    await run('Services.prefs.setStringPref(args[1], "localhost")', CLOSED)
    await send('Page.setBypassCSP', { enabled: true })
    await go('/b')
    await heard()
    const add = where =>
      within(`const frame = page.document.createElement('iframe')
              frame.src = '${where}/strict?private'
              page.document.body.append(frame)
              return new Promise(resolve => (frame.onload = () => resolve()))`)
    await add(web.url)
    await add(web.far)
    assert.deepEqual([await within('return page.ran ?? null', { frame: 0 }), await within('return page.ran ?? null', { frame: 1 })], [1, null])
    const { childFrames } = (await send('Page.getFrameTree')).frameTree
    assert.deepEqual(childFrames.map(({ frame: { url } }) => names(url)), ['/strict?private', ''])
    const events = (await heard()).filter(({ params }) => [params.frameId, params.frame?.id].includes(childFrames[1].frame.id))
    assert.ok(events.some(({ method }) => method === 'Page.frameNavigated'))
    assert.equal(/localhost|private/.test(JSON.stringify(events)), false)
    await send('Page.setBypassCSP', { enabled: false })
    await run('Services.prefs.clearUserPref(args[1])', CLOSED)
  })

  await t.test('whoever begins in the middle of a load hears of it', async () => {
    await detach()
    await run('load(tabs()[0], args[1]); await until(() => tabs()[0].linkedBrowser.webProgress.isLoadingDocument)', `${web.url}/slow`)
    await attach()
    await send('Page.enable')
    assert.equal(names((await send('Page.getFrameTree')).frameTree.frame.url), '/slow')
    await until('Page.loadEventFired')
  })

  await t.test('the process of the page ends, and it is loaded again', async () => {
    await go('/a')
    await whole()
    await heard()
    await run(`const { osPid } = tabs()[0].linkedBrowser.frameLoader.remoteTab; Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(osPid)`)
    assert.deepEqual(await until('Inspector.targetCrashed'), ['targetCrashed'])
    // Our own page stands there now.
    await run(`await until(() => tabs()[0].linkedBrowser.browsingContext.currentWindowGlobal?.documentURI.spec.startsWith('about:tabcrashed'))`)
    assert.equal(names((await send('Page.getNavigationHistory')).entries.at(-1).url), '/a')
    assert.deepEqual(await say('Page.getFrameTree'), refusal('Target crashed'))
    await send('Page.reload')
    assert.deepEqual(await until('Page.loadEventFired').then(list => list.slice(0, 4)), ['frameStartedNavigating /a reload', 'frameStartedLoading', 'frameNavigated /a', 'targetReloadedAfterCrash'])
    assert.equal(names((await send('Page.getFrameTree')).frameTree.frame.url), '/a')
  })

  assert.deepEqual(await complaints(browser), [])
})

/** An extension that answers a message in the moment in which it hears of it, as Claude does. What it answers stands in the message itself, or
 * behind the question mark of an address when the page only asks whether somebody wants to leave it. */
const QUICK = {
  'page.html': `${readFileSync(new URL('lib/worker/page.html', import.meta.url), 'utf8')}<script src="quick.js"></script>`,
  'quick.js': `
    const ANSWERS = { Yes: { accept: true }, No: { accept: false }, Name: { accept: true, promptText: 'Eve' } }
    chrome.debugger.onEvent.addListener((source, method, { message, url } = {}) => {
      const answer = method === 'Page.javascriptDialogOpening' && ANSWERS[message || url.split('?')[1]]
      if (answer) chrome.debugger.sendCommand(source, 'Page.handleJavaScriptDialog', answer)
    })`,
}

test('what a page says and asks', { skip, timeout: 110_000 }, async t => {
  const browser = await start(t, { at: 1, files: QUICK, settings: { 'dom.require_user_interaction_for_beforeunload': false } })
  const { ask, attach, begin, detach, go, heard, inShort, names, run, say, send, tabs, web, whole, within } = browser
  /** It goes on only when it has an answer, and writes that down. */
  const asks = (code, how) => within(`page.eval(${JSON.stringify(`ask(() => ${code})`)})`, how)
  const answers = how => within('return page.answers.splice(0)', how)
  const messages = list => list.filter(({ method }) => method.startsWith('Page.javascriptDialog')).map(({ method, params }) => ({ is: method.slice(21), ...params }))
  /** Of all messages until one is closed. */
  const said = async () => messages(await heard('Page.javascriptDialogClosed'))
  // Every window for a message that opens in front of a page, however short it is there.
  const OPENS = `const { openPromptWithTabDialogBox: opens } = ChromeUtils.importESModule('resource:///actors/PromptParent.sys.mjs').PromptParent.prototype;`
  await run(`${OPENS} window.before = opens; window.opened = 0; addEventListener('dialogopen', () => window.opened++)`)
  const DIALOGS = `
    const manager = gBrowser.getTabDialogBox(tabs()[args[1]].linkedBrowser).getContentDialogManager()
    const dialogs = () => manager.dialogs.map(({ frameContentWindow: view }) => view?.Dialog?.ui).filter(Boolean);`
  /** What the person sees of it: the words that stand in front of a page now, how many windows have opened since the last time, and which page is in front. */
  const seen = (which = 1) =>
    run(
      `${DIALOGS} const { opened } = window; window.opened = 0
       return { words: dialogs().map(({ infoBody }) => infoBody.textContent), opened, front: tabs().indexOf(gBrowser.selectedTab) }`,
      which,
    )
  const NOTHING = { words: [], opened: 0, front: 0 }
  /** The person answers. */
  const press = (button, { which = 1, words = null } = {}) =>
    run(
      `${DIALOGS} await until(() => dialogs().length)
       const [ui] = dialogs()
       if (args[3] !== null) ui.loginTextbox.value = args[3]
       ui[args[2]].click()
       await until(() => !dialogs().length)`,
      which,
      button,
      words,
    )
  const isThere = (which = 1) => run(`${DIALOGS} return Boolean(await until(() => dialogs().length))`, which)

  await attach()
  await send('Page.enable')
  await go('/asks')
  await whole()
  await heard()
  const { childFrames, frame } = (await send('Page.getFrameTree')).frameTree
  const { id: frameId } = frame
  const opening = { is: 'Opening', url: frame.url, frameId, defaultPrompt: '', hasBrowserHandler: true }
  const closed = (result, userInput = '') => ({ is: 'Closed', frameId, result, userInput })

  await t.test('what the extension answers at once is seen by nobody', async () => {
    const talk = async code => {
      await asks(code)
      return said()
    }
    assert.deepEqual(await talk(`confirm('Yes')`), [{ ...opening, type: 'confirm', message: 'Yes' }, closed(true)])
    assert.deepEqual(await talk(`confirm('No')`), [{ ...opening, type: 'confirm', message: 'No' }, closed(false)])
    assert.deepEqual(await talk(`prompt('Name', 'Bob')`), [{ ...opening, type: 'prompt', message: 'Name', defaultPrompt: 'Bob' }, closed(true, 'Eve')])
    assert.deepEqual(await talk(`prompt('Yes', 'Bob')`), [{ ...opening, type: 'prompt', message: 'Yes', defaultPrompt: 'Bob' }, closed(true)])
    // This one has only one button.
    assert.deepEqual(await talk(`alert('No')`), [{ ...opening, type: 'alert', message: 'No' }, closed(true)])
    const [{ frame: inner }] = childFrames
    assert.deepEqual(await talk(`frames[0].confirm('Yes')`), [{ ...opening, url: inner.url, frameId: inner.id, type: 'confirm', message: 'Yes' }, { ...closed(true), frameId: inner.id }])
    assert.deepEqual(await answers(), [true, false, 'Eve', '', null, true])
    assert.deepEqual(await seen(), NOTHING)
    assert.deepEqual(await say('Page.handleJavaScriptDialog', { accept: true }), refusal('No dialog is showing', -32602))
  })

  await t.test('what it answers later the person sees too, and commands for the page wait', async () => {
    await asks(`confirm('Later')`)
    await heard('Page.javascriptDialogOpening')
    const waiting = [await begin('Page.getFrameTree'), await begin('Page.enable')]
    assert.equal(await isThere(), true)
    assert.deepEqual(await seen(), { words: ['Later'], opened: 1, front: 0 })
    // The browser itself answers as always.
    assert.equal(names((await send('Page.getNavigationHistory')).entries.at(-1).url), '/asks')
    assert.equal(await browser.waits('Page.getFrameTree'), true)
    // Only one answer counts.
    const both = [{ accept: true }, { accept: false }].map(how => ['Page.handleJavaScriptDialog', how])
    assert.deepEqual(await ask('sendAll', { tabId: tabs[1] }, both), [{ value: {} }, refusal('No dialog is showing', -32602)])
    for (const answer of waiting) assert.ok(await answer())
    assert.deepEqual(await said(), [closed(true)])
    await asks(`prompt('Later', 'Bob')`)
    await heard('Page.javascriptDialogOpening')
    await isThere()
    await send('Page.handleJavaScriptDialog', { accept: true, promptText: 'Eve' })
    assert.deepEqual(await said(), [closed(true, 'Eve')])
    assert.deepEqual(await answers(), [true, 'Eve'])
    assert.deepEqual(await seen(), { ...NOTHING, opened: 1 })
  })

  await t.test('the person can answer first', async () => {
    await asks(`prompt('Later', 'Bob')`)
    await press('button0', { words: 'Ann' })
    assert.deepEqual((await said()).at(-1), closed(true, 'Ann'))
    await asks(`confirm('Later')`)
    await press('button1')
    assert.deepEqual((await said()).at(-1), closed(false))
    assert.deepEqual(await answers(), ['Ann', false])
  })

  await t.test('whoever waits too long for the page hears why', async () => {
    await asks(`confirm('Later')`)
    await heard('Page.javascriptDialogOpening')
    const enabled = await begin('Page.enable')
    const why = 'The page shows a message (confirm) and does nothing until somebody has answered it (Page.handleJavaScriptDialog).'
    assert.deepEqual(await say('Page.getFrameTree'), refusal(why))
    await send('Page.handleJavaScriptDialog', { accept: true })
    // This one is the sign that the message is gone, so it waits for as long as it takes.
    await enabled()
    assert.ok((await send('Page.getFrameTree')).frameTree)
    assert.deepEqual(await answers(), [true])
    await heard()
    await seen()
  })

  await t.test('without Page.enable the extension hears of no message, and the person answers', async () => {
    await send('Page.disable')
    await asks(`confirm('Later')`)
    assert.equal(await isThere(), true)
    assert.deepEqual(await say('Page.handleJavaScriptDialog', { accept: true }), refusal('No dialog is showing', -32602))
    assert.deepEqual(await heard(), [])
    // Whoever turns it on now hears of the message that is open, and is answered when the page goes on.
    const enabled = await begin('Page.enable')
    assert.deepEqual(messages(await heard('Page.javascriptDialogOpening')), [{ ...opening, type: 'confirm', message: 'Later' }])
    await press('button1')
    await enabled()
    assert.deepEqual(await answers(), [false])
    assert.deepEqual(messages(await heard()), [closed(false)])
  })

  await t.test('a message that was open before the extension came', async () => {
    for (const [question, how, answer, result, userInput] of [[`confirm('Later')`, { accept: true }, true, true], [`prompt('Later', 'Bob')`, { accept: true, promptText: 'Eve' }, 'Eve', true, 'Eve'], [`confirm('Later')`, { accept: false }, false, false]]) {
      await detach()
      await heard()
      await asks(question)
      assert.equal(await isThere(), true)
      await attach()
      const enabled = await begin('Page.enable')
      const [type] = question.split('(')
      assert.deepEqual(messages(await heard('Page.javascriptDialogOpening')), [{ ...opening, type, message: 'Later', defaultPrompt: type === 'prompt' ? 'Bob' : '' }])
      await send('Page.handleJavaScriptDialog', how)
      await enabled()
      assert.deepEqual(await answers(), [answer])
      assert.deepEqual(messages(await heard('Page.javascriptDialogClosed')), [closed(result, userInput)])
    }
    // The person can answer it too.
    await detach()
    await asks(`confirm('Later')`)
    await isThere()
    await attach()
    const enabled = await begin('Page.enable')
    await press('button0')
    await enabled()
    assert.deepEqual(await answers(), [true])
    assert.deepEqual(messages(await heard('Page.javascriptDialogClosed')).at(-1), closed(true))
    await seen()
  })

  await t.test('the messages of another page are not told', async () => {
    await run(`load(tabs()[2], args[1]); await until(() => tabs()[2].label === 'Asks')`, `${web.url}/asks`)
    await asks(`confirm('Yes')`, { which: 2 })
    assert.equal(await isThere(2), true)
    await press('button1', { which: 2 })
    assert.deepEqual(await answers({ which: 2 }), [false])
    assert.deepEqual(await heard(), [])
  })

  await t.test('what is asked in a frame of another extension only the person hears', async () => {
    const { address, remove } = await stranger(browser, `<!doctype html><title>Other</title><iframe src="${web.url}/asks"></iframe>`)
    await within(`const frame = page.document.createElement('iframe'); frame.id = 'other'; frame.src = '${address}'; page.document.body.append(frame)`)
    await run(`
      const { browsingContext: top } = tabs()[1].linkedBrowser
      const inner = () => top.getAllBrowsingContextsInSubtree().find(one => one.parent?.parent && one.currentWindowGlobal?.documentURI.spec.endsWith('/asks'))
      await until(inner); await wait(200)
      await inside(inner(), args[1])`, `window.wrappedJSObject.eval("ask(() => confirm('Yes'))")`)
    assert.equal(await isThere(), true)
    await press('button1')
    assert.deepEqual(messages(await heard()), [])
    await within(`page.document.getElementById('other').remove()`)
    await remove()
    await heard()
    await seen()
  })

  await t.test('what has waited begins only when the page has its answer', async () => {
    await answers()
    await asks(`confirm('Later')`)
    await heard('Page.javascriptDialogOpening')
    const counted = await begin('Runtime.evaluate', { expression: 'answers.length' })
    await send('Page.handleJavaScriptDialog', { accept: true })
    assert.equal((await counted()).result.value, 1)
    await answers()
    await heard()
    await seen()
  })

  await t.test('the question before a page is left', async () => {
    await go('/leave?No')
    await whole()
    await heard()
    await seen()
    const question = answer => ({ ...opening, url: `${web.url}/leave${answer}`, type: 'beforeunload', message: '' })
    assert.equal((await go('/b')).errorText, 'net::ERR_ABORTED')
    const events = await heard('Page.frameStoppedLoading')
    assert.deepEqual(messages(events), [question('?No'), closed(false)])
    assert.deepEqual(inShort(events).slice(0, 2), ['frameStartedNavigating /b differentDocument', 'frameStartedLoading'])
    assert.equal(names((await send('Page.getFrameTree')).frameTree.frame.url), '/leave?No')
    // It stays, and so does the session.
    await send('Page.close')
    assert.deepEqual(await said(), [question('?No'), closed(false)])
    await within('page.isFree = true')
    await go('/leave?Yes')
    await whole()
    await heard()
    assert.equal((await go('/b')).errorText, undefined)
    assert.deepEqual(messages(await heard('Page.frameStoppedLoading')), [question('?Yes'), closed(true)])
    assert.deepEqual(await seen(), NOTHING)
  })

  await t.test('nobody is taken to that page because of it, except whoever closes it', async () => {
    await go('/leave')
    await whole()
    await heard()
    const going = await begin('Page.navigate', { url: `${web.url}/b` })
    assert.equal(await isThere(), true)
    const { front, opened } = await seen()
    assert.deepEqual({ front, opened, hasSign: await run(`return tabs()[1].hasAttribute('attention')`) }, { front: 0, opened: 1, hasSign: true })
    await press('button1')
    assert.equal((await going()).errorText, 'net::ERR_ABORTED')
    // The engine waits for the answer in the middle of it.
    await run('setTimeout(() => gBrowser.removeTab(tabs()[1]), 0); await until(() => gBrowser.selectedTab === tabs()[1])')
    assert.equal((await seen()).front, 1)
    await press('button1')
    await run(`gBrowser.selectedTab = tabs()[0]`)
    await within('page.isFree = true')
  })

  await t.test('nobody can keep the person from closing a page', async () => {
    await go('/leave?No')
    await whole()
    await heard()
    await seen()
    await run('gBrowser.selectedTab = tabs()[1]; gBrowser.selectedBrowser.focus(); await wait(200)')
    const count = await run('return tabs().length')
    await run(`setTimeout(() => key('w', { accelKey: true }))`)
    assert.equal(await isThere(), true)
    assert.equal(messages(await heard('Page.javascriptDialogOpening')).length, 1)
    // The extension has said no by now, and the question is still there.
    assert.equal(await isThere(), true)
    await press('button1')
    assert.equal(await run('return tabs().length'), count)
    await run('setTimeout(() => BrowserCommands.tryToCloseWindow())')
    assert.equal(await isThere(), true)
    await press('button1')
    // The same for somebody who goes elsewhere with the field for addresses.
    await run(`gURLBar.focus(); gURLBar.value = args[1]; key('KEY_Enter')`, `${web.url}/b`)
    assert.equal(await isThere(), true)
    await press('button1')
    await run('gBrowser.selectedTab = tabs()[0]')
    await within('page.isFree = true')
    await heard()
    await seen()
  })

  await t.test('when the extension lets go, the person has the message alone, and the engine is as it was', async () => {
    await go('/asks')
    await whole()
    await asks(`confirm('Later')`)
    await heard('Page.javascriptDialogOpening')
    await detach()
    await press('button0')
    await asks(`confirm('Yes')`)
    await press('button1')
    assert.deepEqual(await answers(), [true, false])
    assert.deepEqual(await heard(), [])
    assert.equal(await run(`${OPENS} return opens === window.before`), true)
  })

  assert.deepEqual(await complaints(browser), [])
})

test('what a page opens, saves and wants to have', { skip, timeout: 110_000 }, async t => {
  const browser = await start(t, { at: 1 })
  const { ask, attach, go, heard, names, place, run, say, send, tabs, web, whole, within } = browser
  /** Something that a page may only do because somebody has pressed something in it. */
  const pressed = code => within(`document.notifyUserGestureActivation(); page.eval(${JSON.stringify(code)})`)
  const front = () => run('return tabs().indexOf(gBrowser.selectedTab)')
  const PICKER = `Components.manager.QueryInterface(Ci.nsIComponentRegistrar).contractIDToCID('@mozilla.org/filepicker;1').toString()`
  const picker = await run(`return ${PICKER}`)
  await attach()
  await send('Page.enable')
  await go('/a')
  await whole()
  await heard()

  await t.test('a new window', async () => {
    await pressed(`open('/b', 'other')`)
    const [{ params }] = (await heard('Page.windowOpen')).filter(({ method }) => method === 'Page.windowOpen')
    assert.deepEqual(params, { url: `${web.url}/b`, windowName: 'other', windowFeatures: [], userGesture: true })
    await run(`await until(() => tabs().some(tab => tab.label === 'B')); gBrowser.removeTab(tabs().find(tab => tab.label === 'B')); gBrowser.selectedTab = tabs()[0]`)
    await heard()
    // For a PDF the engine makes a hidden copy of the page, and that is none.
    await send('Page.printToPDF')
    assert.deepEqual(await heard(), [])
  })

  await t.test('a file that is saved', async () => {
    const { errorText, isDownload } = await go('/file')
    assert.deepEqual({ errorText, isDownload }, { errorText: 'net::ERR_ABORTED', isDownload: true })
    const events = []
    while (!events.some(({ params }) => params.state === 'completed')) events.push(...(await heard('Page.downloadProgress')))
    const [begins] = events.filter(({ method }) => method === 'Page.downloadWillBegin').map(({ params }) => params)
    const { frame } = (await send('Page.getFrameTree')).frameTree
    assert.deepEqual({ ...begins, guid: typeof begins.guid }, { frameId: frame.id, guid: 'string', url: `${web.url}/file`, suggestedFilename: 'kept.bin' })
    // The end of the load can come after it.
    assert.deepEqual(events.findLast(({ method }) => method === 'Page.downloadProgress').params, { guid: begins.guid, totalBytes: 4, receivedBytes: 4, state: 'completed' })
    assert.equal(readFileSync(path.join(place, 'kept.bin'), 'utf8'), 'data')
    // Another page saves one too. Nobody hears of it.
    await within(`page.eval("const link = document.createElement('a'); link.href = '${web.url}/file'; link.download = 'other.bin'; document.body.append(link); link.click()")`, { which: 2 })
    await run(`await until(async () => (await IOUtils.getChildren(args[1])).filter(one => one.endsWith('.bin')).length > 1)`, place)
    assert.deepEqual(await heard(), [])
    assert.deepEqual(await say('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: 'C:\\' }), refusal('Cannot not access browser-level commands'))
  })

  await t.test('a page that asks for files gets none, and no window opens', async () => {
    await go('/files')
    await whole()
    await heard()
    const chosen = () => within('return page.heard.splice(0)')
    const soon = async () => {
      for (const end = Date.now() + 5000; Date.now() < end; ) {
        const list = await chosen()
        if (list.length) return list
      }
      return []
    }
    const press = async id => {
      await pressed(`document.getElementById('${id}').click()`)
      const [{ params }] = await heard('Page.fileChooserOpened')
      return params
    }
    await send('Page.setInterceptFileChooserDialog', { enabled: true })
    const { frame } = (await send('Page.getFrameTree')).frameTree
    const one = await press('one')
    assert.deepEqual({ ...one, backendNodeId: typeof one.backendNodeId }, { frameId: frame.id, mode: 'selectSingle', backendNodeId: 'number' })
    assert.equal((await press('several')).mode, 'selectMultiple')
    // It can be pressed again.
    assert.equal((await press('one')).backendNodeId, one.backendNodeId)
    assert.deepEqual(await chosen(), [])
    // In the next page too. There somebody wants it to hear that nothing was chosen.
    await send('Page.setInterceptFileChooserDialog', { enabled: true, cancel: true })
    await send('Page.reload')
    await heard('Page.loadEventFired')
    await press('one')
    assert.deepEqual(await soon(), ['cancel one'])
    for (const [method, params] of [
      ['DOM.setFileInputFiles', { files: ['C:\\Windows\\win.ini'], backendNodeId: one.backendNodeId }],
      ['DOM.getFileInfo', { objectId: '1.1' }],
      ['Page.handleFileChooser', { requestId: 'one', action: 'accept', paths: [] }],
      ['Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' }],
    ]) assert.deepEqual(await say(method, params), refusal('Not allowed'), method)
    assert.deepEqual(await say('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'cancel', cancel: true }), refusal("Cannot specify both 'cancel' and 'mode'", -32602))
    await send('Page.setInterceptFileChooserDialog', { enabled: false })
    assert.equal(await run(`return ${PICKER}`), picker)
  })

  await t.test('the tab as a target, and what an extension may not know of others', async () => {
    await go('/a')
    await whole()
    const [other, own] = await ask('targets')
    const { targetInfo } = await send('Target.getTargetInfo')
    const { browserContextId, ...about } = targetInfo
    assert.deepEqual(about, { targetId: own.id, type: 'page', title: 'A', url: `${web.url}/a`, attached: true, canAccessOpener: false })
    // Without this one Playwright gives up.
    assert.match(browserContextId, /^[0-9A-F]{32}$/)
    assert.deepEqual(await send('Target.getTargetInfo', { targetId: own.id }), { targetInfo })
    assert.deepEqual(await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }), {})
    for (const [method, params] of [
      ['getTargetInfo', { targetId: other.id }],
      ['getTargets'],
      ['attachToTarget', { targetId: other.id, flatten: true }],
      ['activateTarget', { targetId: other.id }],
      ['closeTarget', { targetId: other.id }],
      ['setDiscoverTargets', { discover: true }],
      ['createBrowserContext'],
    ]) assert.deepEqual(await say(`Target.${method}`, params), refusal('Not allowed'), method)
    assert.deepEqual(await say('Target.closeTarget', { targetId: 'nobody' }), refusal('No target with given id found', -32602))
    assert.match((await say('Target.attachToTarget', {})).error, /"code":-32602,"data":"Failed to deserialize params\.targetId/)
    assert.deepEqual((await say('Browser.getVersion')).error, JSON.stringify({ code: -32601, message: "'Browser.getVersion' wasn't found" }))
    assert.deepEqual((await heard()).filter(({ method }) => method.startsWith('Target.')), [])
  })

  await t.test('a new tab beside this one stays behind the page of the person', async () => {
    const { targetId } = await send('Target.createTarget', { url: `${web.url}/b` })
    await run(`await until(() => tabs()[2].label === 'B')`)
    const [, , made] = await ask('targets')
    assert.deepEqual([made.id, names(made.url), await front()], [targetId, '/b', 0])
    await run('gBrowser.removeTab(tabs()[2]); gBrowser.selectedTab = tabs()[1]')
    // When the person looks at this one it comes to the front, unless the extension says otherwise.
    await send('Target.createTarget', { url: 'about:blank', background: true })
    assert.equal(await front(), 1)
    await send('Target.createTarget', { url: `${web.url}/b` })
    assert.equal(await front(), 2)
    assert.deepEqual(await say('Target.createTarget', { url: 'file:///C:/' }), refusal('Creating a target with a local URL is not allowed'))
    assert.deepEqual(await say('Target.createTarget', { url: 'about:config' }), refusal('Not allowed'))
    await run('for (const n of [3, 2]) gBrowser.removeTab(tabs()[n]); gBrowser.selectedTab = tabs()[0]')
  })

  await t.test('it comes to the front only when the extension asks for that', async () => {
    assert.equal(await front(), 0)
    assert.deepEqual(await send('Page.bringToFront'), {})
    assert.equal(await front(), 1)
    await run('gBrowser.selectedTab = tabs()[0]')
  })

  await t.test('it closes the tab', async () => {
    const [, tabId, third] = tabs
    assert.deepEqual(await send('Page.close'), {})
    assert.deepEqual((await heard('target_closed')).at(-1), { source: { tabId }, reason: 'target_closed' })
    assert.deepEqual(await ask('tabs', web.url).then(list => list.includes(tabId)), false)
    // This way it is not even asked whether it wants to be left.
    await attach(2)
    await send('Page.navigate', { url: `${web.url}/leave` }, 2)
    const { targetInfo } = await send('Target.getTargetInfo', {}, 2)
    assert.deepEqual(await send('Target.closeTarget', { targetId: targetInfo.targetId }, 2), { success: true })
    assert.deepEqual(await heard('target_closed'), [{ source: { tabId: third }, reason: 'target_closed' }])
  })

  assert.equal(await run(`return ${PICKER}`), picker)
  assert.deepEqual(await complaints(browser), [])
})

test('a page that goes on behind another one', { skip, timeout: 110_000 }, async t => {
  const browser = await start(t, { at: 1 })
  const { ask, attach, detach, go, heard, run, send, tabs, web, whole, within } = browser
  /** Whether it draws, and whether its clocks run at full speed. One that rests does neither. */
  const goesOn = async (ms = 5000, which) => {
    const count = () => within('return [page.drawn, page.ticks]', { which })
    const before = await count()
    for (const end = Date.now() + ms; Date.now() < end; ) if ((await count()).every((now, n) => now - before[n] > 15)) return true
    return false
  }
  const rests = async which => !(await goesOn(700, which))
  const state = which => within('return [page.document.visibilityState, page.document.hasFocus()]', { which })
  /** What a page has heard, as soon as there is so much of it. */
  const told = (least, how) =>
    within(`return new Promise(done => { const look = () => (page.told.length < ${least} ? page.setTimeout(look, 20) : done(page.told.splice(0))); look() })`, how)
  const gets = ['focus document', 'focus window', 'focus one', 'focusin one']
  const loses = ['blur one', 'focusout one', 'blur document', 'blur window']
  /** The person goes to another page and sees it. */
  const change = to =>
    run(
      `const tab = tabs()[args[1]]
       gBrowser.selectedTab = tab
       return Boolean(await until(() => !gBrowser._switcher && tab.linkedBrowser.hasLayers && tab.linkedBrowser.docShellIsActive))`,
      to,
    )
  const changesWork = async () => {
    for (const to of [2, 0, 2, 0]) assert.equal(await change(to), true)
  }
  /** What the engine still keeps for such a page. */
  const left = () => run('return { list: gBrowser._printPreviewBrowsers.size, isForced: window.browsingContext.forceAppWindowActive }')
  const NOTHING = { list: 0, isForced: false }
  const wake = (enabled = true, which = 1) => send('Emulation.setFocusEmulationEnabled', { enabled }, which)
  await attach()
  await go('/moves')
  await whole()

  await t.test('it draws, its clocks run, and it believes that it is in front', async () => {
    assert.deepEqual([await rests(), await state()], [true, ['hidden', false]])
    await wake()
    assert.deepEqual([await goesOn(), await state()], [true, ['visible', true]])
    // In the next page this is so before its first script.
    await go('/moves')
    assert.deepEqual([await within('return page.first'), await goesOn(), await state()], [['visible', true], true, ['visible', true]])
    assert.equal(await run('return tabs().indexOf(gBrowser.selectedTab)'), 0)
  })

  await t.test('it is told where the keyboard is, although the person has it', async () => {
    await within('page.told.length = 0')
    await within(`page.eval("one.focus(); two.focus()")`)
    assert.deepEqual(await within('return page.told.splice(0)'), ['focus one', 'focusin one', 'blur one', 'focusout one', 'focus two', 'focusin two'])
    assert.deepEqual(await within(`return [page.document.activeElement.id, page.document.querySelector(':focus').id, page.document.querySelector('form:focus-within') !== null]`), ['two', 'two', true])
    // What hides its inside looks as if it had the keyboard itself.
    await within(`page.eval("const inside = box.attachShadow({ mode: 'closed' }).appendChild(document.createElement('input')); inside.id = 'inside'; inside.focus()")`)
    assert.deepEqual(await within('return page.told.splice(0)'), ['blur two', 'focusout two', 'focus box', 'focusin box'])
    assert.deepEqual(await within(`return [page.document.activeElement.id, page.document.querySelector(':focus').id, page.document.querySelector('form:focus-within')]`), ['box', 'box', null])
    await within(`page.eval("two.focus()"); page.told.length = 0`)
    // The person comes and goes. For the page nothing has happened.
    assert.equal(await change(1), true)
    await run('tabs()[1].linkedBrowser.focus(); await until(() => Services.focus.focusedElement === tabs()[1].linkedBrowser)')
    assert.equal(await change(0), true)
    await run('tabs()[0].linkedBrowser.focus()')
    assert.deepEqual([await within('return page.told.splice(0)'), await goesOn(), await state()], [[], true, ['visible', true]])
  })

  await t.test('it rests when the extension does not want it any more, or lets go', async () => {
    await wake(false)
    assert.deepEqual([await rests(), await state(), await left()], [true, ['hidden', false], NOTHING])
    assert.deepEqual(await within('return page.told.splice(0)'), ['visibilitychange document', 'blur two', 'focusout two', 'blur document', 'blur window'])
    assert.equal(await within(`return page.document.querySelector(':focus')`), null)
    await wake()
    assert.equal(await goesOn(), true)
    assert.deepEqual(await within('return page.told.splice(0)'), ['visibilitychange document', 'focus document', 'focus window', 'focus two', 'focusin two'])
    // It lets go and comes back at once, as Claude does for each step.
    for (let n = 0; n < 5; n++) {
      await detach()
      await attach()
      await wake()
    }
    assert.deepEqual([await goesOn(), await state()], [true, ['visible', true]])
    assert.deepEqual((await within('return page.told.splice(0)')).slice(-4), ['focus document', 'focus window', 'focus two', 'focusin two'])
    await detach()
    assert.deepEqual([await rests(), await state(), await left()], [true, ['hidden', false], NOTHING])
    await changesWork()
  })

  await t.test('what a page has changed there itself stays as it wants it', async () => {
    await attach()
    await go('/moves')
    await whole()
    await wake()
    await told(3)
    await within(
      `page.eval("const { focus } = HTMLElement.prototype; HTMLElement.prototype.focus = function (...how) { asked++; return focus.apply(this, how) }")
       page.eval("Object.freeze(Document.prototype); asked = 0")`,
    )
    const focus = () => within(`page.eval("one.focus()"); return [page.asked, page.document.activeElement.id, page.document.hasFocus(), page.told.splice(0).length]`)
    assert.deepEqual(await focus(), [1, 'one', true, 2])
    await detach()
    assert.deepEqual(await told(5), ['visibilitychange document', ...loses])
    await within(`page.eval("one.blur()")`)
    assert.deepEqual(await focus(), [2, 'one', false, 0])
  })

  await t.test('a page that has taken away the names of the engine is told all the same', async () => {
    await attach()
    await go('/moves')
    await whole()
    await within('page.eval("delete window.SVGElement; window.HTMLElement = undefined")')
    await wake()
    await told(3)
    await within('page.eval("one.focus()")')
    assert.deepEqual(await told(2), ['focus one', 'focusin one'])
    // The engine says nothing of what disappears.
    await within('page.eval("one.hidden = true")')
    assert.deepEqual(await told(2), ['blur one', 'focusout one'])
    // It can count how many names each function has for what it is given. Those of the engine have none.
    assert.deepEqual(await within('return [page.document.hasFocus, page.two.focus, page.two.blur].map(({ length }) => length)'), [0, 0, 0])
    await detach()
  })

  await t.test('a page that writes itself anew leaves nothing behind for the next one', async () => {
    await attach()
    await go('/b')
    await wake()
    await within(`page.eval("document.open(); document.write('<p>New</p>'); document.close()")`)
    await go('/moves')
    await whole()
    await detach()
    assert.deepEqual([await rests(), (await state())[0]], [true, 'hidden'])
    // The person comes to it and goes away again.
    await within('page.told.length = 0')
    assert.equal(await change(1), true)
    await run('tabs()[1].linkedBrowser.focus()')
    assert.deepEqual(await told(3), ['visibilitychange document', 'focus document', 'focus window'])
    assert.equal(await change(0), true)
    await run('tabs()[0].linkedBrowser.focus()')
    assert.deepEqual((await told(3)).sort(), ['blur document', 'blur window', 'visibilitychange document'])
  })

  await t.test('after a press it stays awake until the extension lets go', async () => {
    await attach()
    await go('/moves')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
    assert.deepEqual([await goesOn(), await state()], [true, ['visible', true]])
    await wake(false)
    assert.equal(await goesOn(), true)
    await detach()
    assert.deepEqual([await rests(), await left()], [true, NOTHING])
  })

  await t.test('the keyboard goes from a field into a frame of another website, and back', async () => {
    await attach()
    await wake()
    await go('/around')
    await whole()
    const place = how => within(`const { left, top } = page.document.querySelector('#one').getBoundingClientRect(); return [left + 5, top + 5]`, how)
    const [own, inner] = [await place(), await place({ frame: 0 })]
    const around = await within(`const { left, top } = page.document.querySelector('iframe').getBoundingClientRect(); return [left, top]`)
    const press = async ([x, y]) => {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    }
    const bothTold = () => Promise.all([null, 0].map(frame => told(4, { frame })))
    const has = () => Promise.all([null, 0].map(frame => within('return [page.document.hasFocus(), page.document.activeElement.localName]', { frame })))
    await press(own)
    await within('page.told.length = 0')
    await press(inner.map((at, n) => at + around[n]))
    assert.deepEqual([await bothTold(), await has()], [[loses, gets], [[true, 'iframe'], [true, 'input']]])
    await press(own)
    assert.deepEqual([await bothTold(), await has()], [[gets, loses], [[true, 'input'], [false, 'body']]])
    // A script in the frame takes it too.
    await within(`page.eval('one.focus()')`, { frame: 0 })
    assert.deepEqual([await bothTold(), await has()], [[loses, gets], [[true, 'iframe'], [true, 'input']]])
    await go('/moves')
    await detach()
  })

  await t.test('in a minimised window it goes on alone', async () => {
    await attach()
    await wake()
    await run(`load(tabs()[0], args[1]); await until(() => tabs()[0].label === 'Moves')`, `${web.url}/moves`)
    assert.equal(await goesOn(5000, 0), true)
    const MINIMISE = 'window.minimize(); await until(() => window.windowState === window.STATE_MINIMIZED && !tabs()[0].linkedBrowser.docShellIsActive)'
    const RESTORE = 'window.restore(); await until(() => tabs()[0].linkedBrowser.docShellIsActive)'
    const inFront = async () => (await state(0))[0]
    await run(MINIMISE)
    assert.deepEqual([await goesOn(), await state(), await rests(0), await inFront()], [true, ['visible', true], true, 'hidden'])
    await run(RESTORE)
    assert.deepEqual([await goesOn(), await goesOn(5000, 0), await inFront()], [true, true, 'visible'])
    await changesWork()
    // It lets go while nobody can see the window.
    await run(MINIMISE)
    await detach()
    assert.deepEqual([await rests(), await left()], [true, NOTHING])
    await run(RESTORE)
    assert.deepEqual([await rests(), await goesOn(5000, 0), await inFront()], [true, true, 'visible'])
    await attach()
    await wake()
  })

  await t.test('it goes into a window of its own', async () => {
    await send('Page.enable')
    await send('Page.setInterceptFileChooserDialog', { enabled: true })
    await within('page.told.length = 0')
    await run(`window.other = gBrowser.replaceTabWithWindow(tabs()[1]); await until(() => window.other.gBrowserInit?.delayedStartupFinished)`)
    // Behind another one there.
    await run(`const { gBrowser: there } = window.other; there.selectedTab = there.addTrustedTab(args[1]); await until(() => !there._switcher && there.selectedTab.label === 'B')`, `${web.url}/b`)
    assert.ok(await send('Page.getFrameTree'))
    // It has heard nothing of all this, and still believes that it has the keyboard.
    const inThere = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value
    assert.deepEqual(await inThere('[document.hasFocus(), ...told.splice(0)]'), [true])
    assert.deepEqual(await inThere('one.focus(); two.focus(); told.splice(0)'), ['focus one', 'focusin one', 'blur one', 'focusout one', 'focus two', 'focusin two'])
    // A field that asks for files is still heard too.
    await heard()
    await send('Runtime.evaluate', { expression: `Object.assign(document.createElement('input'), { type: 'file' }).click()`, userGesture: true })
    const { params: asks } = (await heard('Page.fileChooserOpened')).find(({ method }) => method === 'Page.fileChooserOpened')
    assert.equal(typeof asks.backendNodeId, 'number')
    const goesOnThere = await run(
      `const { browsingContext } = window.other.gBrowser.tabs[0].linkedBrowser
       const count = async () => JSON.parse(await inside(browsingContext, 'const { drawn, ticks } = window.wrappedJSObject; return JSON.stringify([drawn, ticks])'))
       const before = await count()
       return Boolean(await until(async () => (await count()).every((now, n) => now - before[n] > 15)))`,
    )
    assert.equal(goesOnThere, true)
    assert.deepEqual(await left(), NOTHING)
    await run('window.other.close()')
    assert.deepEqual((await heard('target_closed')).at(-1), { source: { tabId: tabs[1] }, reason: 'target_closed' })
    await run('window.focus()')
    await changesWork()
  })

  await t.test('it goes away, and the person changes pages as before', async () => {
    const make = async () => {
      await run(`const tab = gBrowser.addTrustedTab(args[1], { tabIndex: 1 }); await until(() => tab.label === 'Moves')`, `${web.url}/moves`)
      const [, { tabId }] = await ask('targets')
      assert.equal((await ask('attach', { tabId })).error, undefined)
      await ask('send', { tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true })
      assert.deepEqual(await left(), { list: 1, isForced: true })
      return tabId
    }
    const ways = {
      'closed behind another one': `gBrowser.removeTab(tabs()[1])`,
      'closed in front': `gBrowser.selectedTab = tabs()[1]; await until(() => !gBrowser._switcher); gBrowser.removeTab(tabs()[1]); gBrowser.selectedTab = tabs()[0]`,
      'put to sleep': `await gBrowser.explicitUnloadTabs([tabs()[1]])`,
    }
    for (const [name, code] of Object.entries(ways)) {
      const tabId = await make()
      await run(code)
      assert.deepEqual((await heard('target_closed')).at(-1), { source: { tabId }, reason: 'target_closed' }, name)
      assert.deepEqual(await left(), NOTHING, name)
      await changesWork()
    }
  })

  assert.deepEqual(await complaints(browser), [])
})
