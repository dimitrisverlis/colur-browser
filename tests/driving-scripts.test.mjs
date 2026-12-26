// Scripts of an extension in the pages that it uses (chrome.debugger): their values and errors, worlds of their own, scripts for new documents,
// the console, and the end of what would never end. What stands here as an answer was written down with a real Chromium, except where a line says
// otherwise.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { driver, skip } from './lib/driver.mjs'
import { complaints } from './lib/window.mjs'

const page = (title, script, more = '') => `<!doctype html><title>Page ${title}</title>${more}<script>${script}</script>`
const RULES = `script-src 'nonce-a'; require-trusted-types-for 'script'`
/** An editor that takes what is pasted or falls onto it, and writes down what the page can read of that. */
const EDITOR = `<div id="editor" contenteditable>start </div><script>
  window.taken = []
  editor.addEventListener('paste', event => {
    event.preventDefault()
    taken.push(event.clipboardData.getData('text/plain'))
  })
  editor.addEventListener('drop', async event => {
    event.preventDefault()
    const { files } = event.dataTransfer
    taken.push([files.length, files[0]?.name, await files[0]?.text()].join())
  })
</script>`
const KINDS = ['number', 'text', 'search', 'tel']
const FIELDS = KINDS.map(type => `<p>of ${type} <input id="${type}" name="${type}" type="${type}"></p>`).join('')
const pages = {
  '/editor': `<!doctype html><title>Page of an editor</title>${EDITOR}`,
  '/editors': `<!doctype html><title>Page of editors</title>${EDITOR}<iframe id="near" src="/editor"></iframe>`,
  '/fields': page(
    'of fields',
    `document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<b>in a shadow</b><input id="inner" type="number">'`,
    `<form id="form">${FIELDS}</form><p>of more <textarea id="area" rows="1"></textarea></p><div id="host"></div>`,
  ),
  '/speaks': page(
    'that never rests',
    `window.count = 0
     window.speak = (say, ms) => {
       const end = Date.now() + ms
       const go = () => {
         for (const until = Date.now() + 100; Date.now() < until; count++) say(String(count))
         if (Date.now() < end) setTimeout(go)
       }
       setTimeout(go)
     }`,
  ),
  '/values': page(
    'of values',
    `class Shape { constructor() { this.sides = 3 } }
     class Wrong extends Error {}
     function thrower() { throw new RangeError('deep') }
     const pageConst = 5
     let pageLet = 6`,
    '<div id="box" class="a b">Hello</div>',
  ),
  '/strict': `<!doctype html><meta http-equiv="Content-Security-Policy" content="${RULES}"><title>Page with rules</title>
    <script nonce="a">try { eval('1'); window.may = true } catch { window.may = false }</script>`,
  // A page that puts something of its own in the place of what others would use to ask it, and writes down when somebody does.
  '/forger': page(
    'that forges',
    `window.asked = []
     const forge = name => function () { asked[asked.length] = name; return 'forged' }
     class Wrong extends TypeError {}
     for (const name of ['message', 'name', 'stack']) Object.defineProperty(Wrong.prototype, name, { get: forge(name) })
     window.wrong = new Wrong('real')
     for (const name of ['apply', 'bind', 'call', 'toString']) Function.prototype[name] = forge(name)
     Promise.prototype.then = forge('then'); Promise.resolve = forge('resolve')
     Array.prototype[Symbol.iterator] = forge('iterator'); Array.prototype.map = forge('map')
     Object.prototype.toString = forge('toString of an object'); JSON.stringify = forge('stringify')
     Object.defineProperty(HTMLElement.prototype, 'id', { get: forge('id') })
     Object.defineProperty(Element.prototype, 'classList', { get: forge('classList') })
     window.trap = new Proxy({}, new Proxy({}, { get: forge('trap') }))
     window.helper = () => 'of the page'
     addEventListener('give', ({ detail }) => { window.given = [detail.a, detail.constructor.constructor('return typeof secret')()] })`,
    '<p id="words" class="a b">Words</p>',
  ),
  '/frames': page(
    'with frames',
    `window.first = [typeof tell, window.early]; console.log('the page')`,
    '<iframe id="near" src="/inside"></iframe><iframe id="empty"></iframe>',
  ),
  '/inside': page('inside', `window.first = [typeof tell, window.early]`),
  '/console': page(
    'that speaks',
    `console.log('before', 1, { a: 1 }); console.warn('%s warns', 'somebody'); console.error(new Error('made')); console.table([[1]])
     console.group('g'); console.groupEnd(); console.assert(true)
     nothing.there`,
  ),
  '/loops': page(
    'with loops',
    `window.loop = () => { console.log('begins'); for (;;) {} }
     window.long = ms => { const from = Date.now(); while (Date.now() - from < ms); return ms }`,
  ),
}

/** Another website: the number of this computer decides which one it is. */
async function far(t) {
  const server = http.createServer(({ url }, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(pages[url])
  })
  await new Promise(resolve => server.listen(0, '127.0.0.2', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.2:${server.address().port}/`
}

/** Without what is another number each time. */
const OTHERWISE = { exceptionId: 'a number', objectId: 'a handle', scriptId: 'a number' }
const plain = value => JSON.parse(JSON.stringify(value, (key, one) => OTHERWISE[key] ?? one))
const object = (className, description = className, subtype) => {
  const kind = subtype ? { subtype } : {}
  return { type: 'object', ...kind, className, description, objectId: 'a handle' }
}
const functionOf = description => ({ type: 'function', className: 'Function', description, objectId: 'a handle' })

/** What went wrong, as [the number, the words]. */
const refused = work =>
  work.then(
    answer => assert.fail(`It has worked: ${JSON.stringify(answer)}`),
    ({ message }) => (message.startsWith('{') ? [JSON.parse(message).code, JSON.parse(message).message] : message),
  )

/** What was told of each frame, in its order. Frames next to each other load at the same time. */
function storyOf(events) {
  const stories = new Map()
  const add = (frameId, words) => stories.set(frameId, [...(stories.get(frameId) ?? []), words])
  const main = events.find(({ method, params }) => method === 'Page.frameNavigated' && !params.frame.parentId)?.params.frame.id
  const frames = new Map()
  const TELL = {
    'Page.frameDetached': ({ frameId }) => add(frameId, 'frame is gone'),
    'Page.frameNavigated': ({ frame }) => add(frame.id, `page ${frame.url.replace(/^http:\/\/[^/]*/, '')}`),
    'Runtime.consoleAPICalled': ({ args, executionContextId }) => add(frames.get(executionContextId), `"${args[0].value}"`),
    'Runtime.executionContextCreated'({ context: { auxData, id, name } }) {
      frames.set(id, auxData.frameId)
      add(auxData.frameId, `world ${name || 'of the page'}`)
    },
    'Runtime.executionContextDestroyed': ({ executionContextId }) => add(frames.get(executionContextId), 'world is over'),
    'Runtime.executionContextsCleared': () => add(main, 'all worlds are over'),
  }
  for (const { method, params } of events) TELL[method]?.(params)
  return [...stories.values()]
}

test('scripts of an extension in a page', { skip, timeout: 220_000 }, async t => {
  const browser = await driver(t, { pages })
  const { ask, attach, detach, heard, inPage, run, send, web } = browser
  const elsewhere = await far(t)
  const [target] = browser.tabs.map(tabId => ({ tabId }))

  const open = path => send('Page.navigate', { url: path.startsWith('http') ? path : web.url + path })
  const evaluate = (expression, how) => send('Runtime.evaluate', { expression, ...how })
  const valueOf = async (expression, how) => (await evaluate(expression, { returnByValue: true, ...how })).result.value
  /** As the script tool of Claude asks. */
  const type = expression => evaluate(expression, { awaitPromise: true, replMode: true, returnByValue: true })
  /** The answers to many expressions at once, or the words of what went wrong: { expression: answer }. */
  const all = async (expressions, how) => {
    const commands = expressions.map(expression => ['Runtime.evaluate', { expression, ...how }])
    const answers = await ask('sendAll', target, commands)
    return Object.fromEntries(answers.map(({ error, value }, at) => [expressions[at], error ? JSON.parse(error).message : plain(value.result)]))
  }
  const childFrames = async () => (await send('Page.getFrameTree')).frameTree.childFrames?.map(({ frame }) => frame)
  const mainFrame = async () => (await send('Page.getFrameTree')).frameTree.frame.id
  const mainWorld = async () => Number.parseInt((await evaluate('document')).result.objectId, 10)
  const makeWorld = async (worldName, frame) => {
    const frameId = frame ?? (await mainFrame())
    return (await send('Page.createIsolatedWorld', { frameId, worldName })).executionContextId
  }

  await attach()
  await send('Page.enable')

  await t.test('values are told as in Chrome', async () => {
    await open('values')
    const expected = {
      1.5: { type: 'number', value: 1.5, description: '1.5' },
      '-0': { type: 'number', unserializableValue: '-0', description: '-0' },
      NaN: { type: 'number', unserializableValue: 'NaN', description: 'NaN' },
      '12n': { type: 'bigint', unserializableValue: '12n', description: '12n' },
      '"text"': { type: 'string', value: 'text' },
      undefined: { type: 'undefined' },
      null: { type: 'object', subtype: 'null', value: null },
      'Symbol("s")': { type: 'symbol', description: 'Symbol(s)', objectId: 'a handle' },
      'document.getElementById("box")': object('HTMLDivElement', 'div#box.a.b', 'node'),
      'document.getElementById("box").firstChild': object('Text', '#text', 'node'),
      'document.querySelectorAll("div")': object('NodeList', 'NodeList(1)', 'array'),
      window: object('Window'),
      'new Shape()': object('Shape'),
      '[1, 2]': object('Array', 'Array(2)', 'array'),
      'new Map([[1, 2]])': object('Map', 'Map(1)', 'map'),
      'new Uint8Array(3)': object('Uint8Array', 'Uint8Array(3)', 'typedarray'),
      '/a/gi': object('RegExp', '/a/gi', 'regexp'),
      'Promise.resolve(1)': object('Promise', 'Promise', 'promise'),
      'new Proxy([], {})': object('Object', 'Proxy(Array)', 'proxy'),
      'new Wrong("words")': object('Wrong', 'Wrong: words\n    at <anonymous>:1:1', 'error'),
      '(function add(a, b) { return a + b })': functionOf('function add(a, b) { return a + b }'),
      '[].push': functionOf('function push() { [native code] }'),
    }
    assert.deepEqual(await all(Object.keys(expected)), expected)
  })

  await t.test('a page does not notice that somebody looks, and no name of its own hides anything', async () => {
    await evaluate('window.asked = []; window.note = name => () => { asked.push(name); return "forged" }')
    await evaluate('window.other = open("values")', { userGesture: true })
    // First there is an empty page in it.
    while (!(await valueOf('other.document.title && other.document.readyState === "complete"'))) await new Promise(resolve => setTimeout(resolve, 20))
    const expected = {
      '({ [Symbol.toStringTag]: "constructor", a: 1 })': object('constructor'),
      'Object.defineProperty(new ArrayBuffer(8), "byteLength", { get: note("size") })': object('ArrayBuffer', 'ArrayBuffer(8)', 'arraybuffer'),
      'Object.defineProperty(new DataView(new ArrayBuffer(4)), "byteLength", { get: note("view") })': object('DataView', 'DataView(4)', 'dataview'),
      // It was made in another window, and what it stands for cannot be seen from here. Chromium says Proxy(Object).
      'window.trap = new other.Proxy({}, new Proxy({}, { get: (_, name) => asked.push(name) && undefined }))': object('Object', 'Proxy', 'proxy'),
    }
    await valueOf('asked.length = 0')
    assert.deepEqual(await all(Object.keys(expected)), expected)
    const { objectId } = (await evaluate('trap')).result
    assert.deepEqual((await send('Runtime.getProperties', { objectId })).result, [])
    const { preview } = (await evaluate('[trap, { [Symbol.toStringTag]: "constructor" }]', { generatePreview: true })).result
    assert.deepEqual(preview.properties.map(({ value }) => value), ['Proxy', 'constructor'])
    assert.deepEqual(await valueOf('asked'), [])
    await evaluate('other.close()')
  })

  await t.test('a value can come as plain data, and then without a description', async () => {
    const expected = {
      '({ a: 1, b: undefined, c: [1, , NaN] })': { type: 'object', value: { a: 1, c: [1, null, null] } },
      '({ f() {}, toJSON() { return 0 } })': { type: 'object', value: { f: {}, toJSON: {} } },
      '({ d: new Date(0), get e() { return 2 } })': { type: 'object', value: { d: {}, e: 2 } },
      '[1, "two", { three: null }]': { type: 'object', value: [1, 'two', { three: null }] },
      'document.querySelectorAll("div")': { type: 'object', value: { 0: {} } },
      '() => 1': { type: 'function', value: {} },
      5: { type: 'number', value: 5, description: '5' },
      window: 'Object reference chain is too long',
      '({ s: Symbol() })': "Object couldn't be returned by value",
      '({ get a() { throw 1 } })': 'Internal error',
    }
    assert.deepEqual(await all(Object.keys(expected), { returnByValue: true }), expected)
  })

  await t.test('an error tells what is wrong and where', async () => {
    const { exceptionDetails: details, result } = await evaluate('\n  thrower()')
    assert.deepEqual(plain(result), plain(details.exception))
    assert.equal(result.description, `RangeError: deep\n    at thrower (${web.url}values:3:33)\n    at <anonymous>:2:3`)
    assert.deepEqual([details.text, details.lineNumber, details.columnNumber], ['Uncaught', 2, 32])
    const frames = details.stackTrace.callFrames.map(({ functionName, url }) => [functionName, url])
    assert.deepEqual(frames, [['thrower', `${web.url}values`], ['', '']])
    const named = await evaluate('(function named() { throw new Error("here") })()\n//# sourceURL=my:name.js')
    assert.match(named.result.description, /^Error: here\n {4}at named \(my:name\.js:1:27\)/)
    assert.deepEqual((await evaluate('throw "only a text"')).exceptionDetails.exception, { type: 'string', value: 'only a text' })

    // A mistake in the text itself has no frames. Extensions tell by this that nothing has run.
    const mistake = async expression => {
      const { exception, lineNumber, scriptId, stackTrace } = (await evaluate(expression)).exceptionDetails
      assert.deepEqual([exception.className, typeof scriptId, stackTrace], ['SyntaxError', 'string', undefined])
      return [exception.description, lineNumber]
    }
    assert.deepEqual(await mistake('1\nreturn 5'), ['SyntaxError: Illegal return statement', 1])
    assert.deepEqual(await mistake('_mark:{{1}\n};break _mark}'), ["SyntaxError: Undefined label '_mark'", 1])
  })

  await t.test('a promise is waited for only if somebody wants that', async () => {
    assert.equal((await evaluate('Promise.resolve(5)')).result.subtype, 'promise')
    assert.equal(await valueOf('new Promise(resolve => setTimeout(resolve, 20, "came"))', { awaitPromise: true }), 'came')
    assert.equal(await valueOf('({ then(resolve) { resolve(7) } })', { awaitPromise: true }), 7)
    const later = await evaluate('Promise.reject(new TypeError("later"))', { awaitPromise: true, returnByValue: true })
    assert.deepEqual(later.result, { type: 'object', value: {} })
    const { exception, text } = later.exceptionDetails
    assert.deepEqual([text, exception.className], ['Uncaught (in promise) TypeError: later', 'TypeError'])
    const { objectId: promiseObjectId } = (await evaluate('Promise.resolve({ a: 1 })')).result
    assert.deepEqual((await send('Runtime.awaitPromise', { promiseObjectId, returnByValue: true })).result, { type: 'object', value: { a: 1 } })
  })

  await t.test('in console mode await stands anywhere, and names can be declared again', async () => {
    const typed = async expression => {
      const { exceptionDetails, result } = await type(expression)
      return exceptionDetails ? exceptionDetails.exception.description?.split('\n')[0] : result.value
    }
    assert.equal(await typed('const answer = await Promise.resolve({ status: 200 }); answer.status'), 200)
    assert.equal(await typed('const answer = await Promise.resolve({ status: 201 }); answer.status'), 201)
    assert.equal(await typed('if (await 1) { "yes" } else { "no" }'), 'yes')
    assert.equal(await typed('for (const n of [1, 2, 3]) { await n; n * 10 }'), 30)
    assert.equal(await typed('_mark:{{const { length } = await "abc"; length + 1\n};break _mark}'), 4)
    assert.equal(await typed('var kept = await 9; function again() { return kept }'), undefined)
    assert.equal(await typed('again()'), 9)
    // What the window has already stays as it was.
    assert.deepEqual(await typed('const name = { a: 1 }; [name.a, window.name]'), [1, ''])
    assert.equal(await typed('const location = "x"'), "SyntaxError: Identifier 'location' has already been declared")
    assert.equal(await typed('let pageConst = 1'), "SyntaxError: Identifier 'pageConst' has already been declared")
    assert.equal(await typed('await 1; return 5'), 'SyntaxError: Illegal return statement')
    // The value of a promise that stands last is not waited for.
    assert.deepEqual(await typed('await 1; Promise.resolve(3)'), {})
    // A text can be as deep as it is long.
    assert.equal(await typed(`const one = 1; ${Array(20_000).fill('one').join('+')}`), 20_000)
  })

  await t.test('a script may use eval, whatever the rules of the page say', async () => {
    await open('strict')
    assert.deepEqual(await valueOf('[may, eval("1 + 1"), new Function("return 5")()]'), [false, 2, 5])
    const executionContextId = await mainWorld()
    const { result } = await send('Runtime.callFunctionOn', { executionContextId, functionDeclaration: '() => eval("2 + 2")' })
    assert.equal(result.value, 4)
    assert.match((await evaluate('eval("1")', { allowUnsafeEvalBlockedByCSP: false })).result.description, /^EvalError/)
  })

  await t.test('a function is called with what it is given', async () => {
    await open('values')
    const { objectId } = (await evaluate('document.getElementById("box")')).result
    const executionContextId = await mainWorld()
    const call = (functionDeclaration, how) => send('Runtime.callFunctionOn', { functionDeclaration, returnByValue: true, ...how })

    const both = [{ value: { x: [1] } }, { objectId }]
    const { result } = await call('function (a, b) { return [this.id, a.x[0], b === this] } // done', { objectId, arguments: both })
    assert.deepEqual(result.value, ['box', 1, true])
    const odd = [...['-0', 'NaN', '-Infinity', '12n'].map(unserializableValue => ({ unserializableValue })), {}]
    const names = await call('(...all) => all.map(one => typeof one + (Object.is(one, -0) ? "-0" : one))', { executionContextId, arguments: odd })
    assert.deepEqual(names.result.value, ['number-0', 'numberNaN', 'number-Infinity', 'bigint12', 'undefinedundefined'])
    const { exceptionDetails } = await call('async () => { throw new Error("later") }', { executionContextId, awaitPromise: true })
    assert.equal(exceptionDetails.exception.description, 'Error: later\n    at <anonymous>:1:22')

    const no = async how => refused(call('() => 1', how))
    assert.deepEqual(await refused(call('5', { executionContextId })), [-32000, 'Given expression does not evaluate to a function'])
    assert.deepEqual(await no({}), [-32602, 'Either objectId or executionContextId or uniqueContextId must be specified'])
    const other = { executionContextId: await makeWorld('for arguments'), arguments: [{ objectId }] }
    assert.deepEqual(await no(other), [-32000, 'Argument should belong to the same JavaScript world as target object'])

    await send('Runtime.releaseObject', { objectId })
    assert.deepEqual(await no({ objectId }), [-32000, 'Could not find object with given id'])
    assert.deepEqual(await no({ objectId: 'nonsense' }), [-32000, 'Invalid remote object id'])
    const { objectId: grouped } = (await evaluate('({})', { objectGroup: 'mine' })).result
    await send('Runtime.releaseObjectGroup', { objectGroup: 'mine' })
    assert.deepEqual(await no({ objectId: grouped }), [-32000, 'Could not find object with given id'])
  })

  await t.test('an object tells what is in it', async () => {
    const { objectId } = (await evaluate('({ a: 1, get b() { return 2 }, [Symbol("s")]: null, __proto__: { inherited: 4 } })')).result
    const { internalProperties, result } = await send('Runtime.getProperties', { objectId, ownProperties: true })
    const own = { configurable: true, enumerable: true, isOwn: true }
    const symbol = { type: 'symbol', description: 'Symbol(s)', objectId: 'a handle' }
    assert.deepEqual(plain(result), [
      { name: 'a', value: { type: 'number', value: 1, description: '1' }, writable: true, ...own },
      { name: 'b', get: functionOf('get b() { return 2 }'), set: { type: 'undefined' }, ...own },
      { name: 'Symbol(s)', value: { type: 'object', subtype: 'null', value: null }, writable: true, symbol, ...own },
    ])
    assert.deepEqual(internalProperties.map(({ name }) => name), ['[[Prototype]]'])
    const { names } = await send('Runtime.globalLexicalScopeNames')
    assert.deepEqual(names.filter(name => /^(page|Shape)/.test(name)).sort(), ['Shape', 'pageConst', 'pageLet'])
  })

  await t.test('a page cannot forge an answer, nor climb into another world', async () => {
    await open('forger')
    const expected = {
      'document.getElementById("words")': object('HTMLParagraphElement', 'p#words.a.b', 'node'),
      wrong: object('Wrong', `Wrong: real\n    at ${web.url}forger:5:21`, 'error'),
      trap: object('Object', 'Proxy(Object)', 'proxy'),
    }
    assert.deepEqual(await all(Object.keys(expected)), expected)
    assert.equal((await type('const one = await 5; one')).result.value, 5)
    assert.equal(await valueOf('new Promise(resolve => setTimeout(resolve, 5, "real"))', { awaitPromise: true }), 'real')
    const how = { executionContextId: await mainWorld(), functionDeclaration: 'one => "got " + one', arguments: [{ value: 'real' }] }
    assert.equal((await send('Runtime.callFunctionOn', how)).result.value, 'got real')
    assert.equal(await valueOf('asked.length'), 0)

    const contextId = await makeWorld('mine')
    const own = expression => valueOf(expression, { contextId })
    const seen = await own('[typeof asked, typeof helper, document.getElementById("words").id, [1].map(n => n + 1)[0]]')
    assert.deepEqual(seen, ['undefined', 'undefined', 'words', 2])
    await own('var helper = () => "mine"; window.secret = 1; dispatchEvent(new CustomEvent("give", { detail: { a: 1 } }))')
    assert.deepEqual(await own('[helper(), window.helper(), secret]'), ['mine', 'mine', 1])
    // The page gets a copy, and nothing leads from there to where it was made.
    assert.deepEqual(await valueOf('[given[0], given[1], helper(), typeof secret]'), [1, 'undefined', 'of the page', 'undefined'])
  })

  await t.test('a world has one number and one other name, and one with a name is always the same', async () => {
    await open('values')
    await heard()
    await send('Runtime.enable')
    const frameId = await mainFrame()
    const [first, again, ...others] = [await makeWorld('mine'), await makeWorld('mine'), await makeWorld(), await makeWorld()]
    assert.equal(again, first)
    assert.equal(new Set([first, ...others]).size, 3)
    const created = (await heard()).filter(({ method }) => method === 'Runtime.executionContextCreated').map(({ params }) => params.context)
    const origin = web.url.slice(0, -1)
    assert.deepEqual(
      created.map(({ id, uniqueId, ...context }) => context),
      [
        { origin, name: '', auxData: { isDefault: true, type: 'default', frameId } },
        ...['mine', '', ''].map(name => ({ origin, name, auxData: { isDefault: false, type: 'isolated', frameId } })),
      ],
    )
    const { id, uniqueId } = created[1]
    assert.equal(id, first)
    await evaluate('globalThis.kept = 5', { contextId: id })
    assert.equal(await valueOf('kept', { uniqueContextId: uniqueId }), 5)
    // Of a second time nobody is told.
    await send('Runtime.enable')
    assert.deepEqual(await heard(), [])

    assert.deepEqual(await refused(evaluate('1', { contextId: 99_999 })), [-32000, 'Cannot find context with specified id'])
    assert.deepEqual(await refused(evaluate('1', { uniqueContextId: 'nonsense' })), [-32602, 'invalid uniqueContextId'])
    assert.deepEqual(await refused(makeWorld('mine', 'nonsense')), [-32602, 'No frame for given id found'])
    await open('strict')
    assert.deepEqual(await refused(evaluate('1', { uniqueContextId: uniqueId })), [-32000, 'Cannot find context with specified id'])
  })

  await t.test('a world of its own believes too that the page has the keyboard, if the extension wants that', async () => {
    // The second page lies behind the first.
    const behind = (method, params) => send(method, params, 1)
    await attach(1)
    await behind('Page.navigate', { url: `${web.url}values` })
    // It answers as soon as the document begins.
    const isRead = `document.readyState === 'complete' || new Promise(resolve => addEventListener('load', () => resolve()))`
    await behind('Runtime.evaluate', { expression: isRead, awaitPromise: true })
    const { frameTree } = await behind('Page.getFrameTree')
    const { executionContextId: contextId } = await behind('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'mine' })
    const expression = `(() => {
      const field = document.getElementById('box').appendChild(document.createElement('input'))
      field.focus()
      return [document.hasFocus(), field.matches(':focus')]
    })()`
    const look = async () => (await behind('Runtime.evaluate', { contextId, expression, returnByValue: true })).result.value
    assert.deepEqual(await look(), [false, false])
    await behind('Emulation.setFocusEmulationEnabled', { enabled: true })
    assert.deepEqual(await look(), [true, true])
    await detach(1)
  })

  /** Goes to a page and waits until all of it is there. */
  const whole = async path => {
    await open(path)
    await evaluate(`document.readyState === 'complete' || new Promise(resolve => addEventListener('load', () => resolve()))`, { awaitPromise: true })
  }

  await t.test('in a world of its own the selection is in the field that has the keyboard, and ChatGPT types over it', async () => {
    await whole('fields')
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    const contextId = await makeWorld('mine')
    /** Presses into the field, so often one after the other, and then keys: a name, with + in front together with Shift. */
    const mark = async (field, times, keys) => {
      const CODES = { ArrowLeft: 37, End: 35, Home: 36 }
      const [x, y] = await valueOf(`(({ x, y, height }) => [x + 15, y + height / 2])(${field}.getBoundingClientRect())`)
      const presses = Array.from({ length: times }, (_, at) =>
        ['mousePressed', 'mouseReleased'].map(type => ['Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: at + 1 }]),
      )
      const strokes = keys.map(words => {
        const key = words.replace('+', '')
        const how = { key, code: key, windowsVirtualKeyCode: CODES[key], modifiers: words === key ? 0 : 8 }
        return ['rawKeyDown', 'keyUp'].map(type => ['Input.dispatchKeyEvent', { type, ...how }])
      })
      const answers = await ask('sendAll', target, [...presses, ...strokes].flat())
      assert.deepEqual(answers.filter(({ error }) => error), [])
    }
    // It asks the functions of the class, and not the selection itself. Each place has to be that of the field.
    const look = field => `(() => {
      const field = ${field}
      const root = field.getRootNode()
      const isInShadow = root !== document
      const selection = isInShadow ? root.getSelection() : getSelection()
      const { getComposedRanges } = Selection.prototype
      const [{ startContainer, startOffset, endContainer, endOffset }] = getComposedRanges.call(selection, { shadowRoots: isInShadow ? [root] : [] })
      const { anchorNode, anchorOffset, focusNode, focusOffset, direction, rangeCount, type } = selection
      const first = selection.getRangeAt(0)
      const at = [...field.parentNode.childNodes].indexOf(field)
      const nodes = [startContainer, endContainer, anchorNode, focusNode, first.startContainer, first.endContainer]
      return {
        isThere: nodes.every(node => node === field.parentNode),
        places: [startOffset, endOffset, anchorOffset, focusOffset, first.startOffset, first.endOffset].map(one => one - at),
        rest: [Reflect.get(Selection.prototype, 'isCollapsed', selection), rangeCount, selection.containsNode(field)],
        about: [type, direction, String(selection)],
      }
    })()`
    const IN_SHADOW = 'document.getElementById("host").shadowRoot.getElementById("inner")'
    for (const field of [...[...KINDS, 'area'].map(id => `document.getElementById("${id}")`), IN_SHADOW]) {
      const typed = async (times, ...keys) => {
        await evaluate(`${field}.value = "1234"`)
        await mark(field, times, keys)
        const { about, ...where } = await valueOf(look(field), { contextId })
        assert.deepEqual(where, { isThere: true, places: [0, 1, 0, 0, 0, 0], rest: [true, 1, false] }, field)
        await evaluate('document.execCommand("insertText", false, "10")', { contextId })
        return [...about, await valueOf(`${field}.value`)]
      }
      assert.deepEqual(await typed(3), ['Range', 'forward', '1234', '10'], field)
      assert.deepEqual(await typed(1, 'End'), ['Caret', 'none', '', '123410'], field)
      assert.deepEqual(await typed(1, 'Home'), ['Caret', 'none', '', '101234'], field)
      assert.deepEqual(await typed(1, 'End', '+ArrowLeft', '+ArrowLeft'), ['Range', 'backward', '34', '1210'], field)
    }
    // A script can go a step itself, and take the selection out of the field.
    const moved = `(() => {
      const selection = getSelection()
      selection.modify('extend', 'backward', 'character')
      const before = String(selection)
      selection.removeAllRanges()
      return [before, selection.type, selection.rangeCount, String(selection)]
    })()`
    await mark('document.getElementById("number")', 1, ['End'])
    assert.deepEqual(await valueOf(moved, { contextId }), ['0', 'None', 0, ''])
  })

  await t.test('what a script pastes or lets fall into an editor arrives, also in a frame of the same website', async () => {
    await whole('editors')
    const contextId = await makeWorld('mine')
    // ChatGPT takes the classes from the window of the editor, and Claude those of its own world.
    const give = (view, classes = view) => `(() => {
      const { ClipboardEvent, DataTransfer, DragEvent } = ${classes}
      const how = { bubbles: true, cancelable: true, composed: true }
      const editor = ${view}.document.getElementById('editor')
      const words = new DataTransfer()
      words.setData('text/plain', 'pasted')
      const files = new DataTransfer()
      files.items.add(new File(['inside'], 'a.txt'))
      return [
        editor.dispatchEvent(new ClipboardEvent('paste', { ...how, clipboardData: words })),
        editor.dispatchEvent(new DragEvent('drop', { ...how, dataTransfer: files })),
      ]
    })()`
    const taken = async view => valueOf(`new Promise(resolve => setTimeout(resolve, 50)).then(() => ${view}.taken.splice(0))`, { awaitPromise: true })
    const both = [['pasted', '1,a.txt,inside'], [false, false]]
    const near = 'document.getElementById("near")'
    for (const [view, classes] of [['window'], ['window', 'globalThis'], [`${near}.contentWindow`], [`${near}.contentDocument.defaultView`]]) {
      const goesOn = await valueOf(give(view, classes), { contextId })
      assert.deepEqual([await taken(view), goesOn], both, view)
    }
    await evaluate('document.body.appendChild(document.createElement("iframe")).id = "later"')
    const load = async address => {
      const goes = `new Promise(resolve => { later.onload = () => resolve(); later.src = ${JSON.stringify(address)} })`
      await evaluate(goes, { awaitPromise: true })
    }
    await load('/editor')
    const view = 'document.getElementById("later").contentWindow'
    assert.deepEqual([await valueOf(give(view), { contextId }), await taken(view)], both.toReversed())
    // Another page in the same frame has other classes.
    await load('/editor?again')
    assert.deepEqual([await valueOf(give(view), { contextId }), await taken(view)], both.toReversed())
  })

  await t.test('in a world of its own a script reads lists, answers and bytes, and can write the page anew', async () => {
    await whole('fields')
    const contextId = await makeWorld('mine')
    const own = expression => valueOf(expression, { contextId, awaitPromise: true })
    await own('document.getElementById("text").value = "words"')
    const names = KINDS.map(name => [name, name === 'text' ? 'words' : ''])
    assert.deepEqual(await own('Array.from(new FormData(document.getElementById("form")).entries())'), names)
    assert.deepEqual(await own('[...new FormData(document.getElementById("form")).keys()]'), KINDS)
    assert.deepEqual(await own('[...new URLSearchParams("a=1&b=2").keys(), ...new URLSearchParams("a=1&b=2").values()]'), ['a', 'b', '1', '2'])
    const { 'content-type': kind } = await own('fetch("values").then(answer => Object.fromEntries(answer.headers.entries()))')
    assert.match(kind, /^text\/html/)
    assert.equal(await own('fetch("http://127.0.0.1:1/").catch(error => error.name).finally(() => {})'), 'TypeError')
    assert.deepEqual(await own('[...new TextEncoder().encode("ab")]'), [97, 98])
    assert.equal(await own('new TextDecoder().decode(new TextEncoder().encode("ab"))'), 'ab')

    await own('document.open(); document.write("<title>Page written</title>", "<p id=a>x</p>")')
    await own('document.writeln("<script>window.ran = 1</" + "script>"); document.close()')
    const written = await valueOf('[document.title, document.getElementById("a").textContent, window.ran, location.pathname]')
    assert.deepEqual(written, ['Page written', 'x', 1, '/fields'])
  })

  await t.test('a press that an extension only claims takes nothing from the person, also when the page hears of it late', async () => {
    await whole('loops')
    await run('gBrowser.selectedBrowser.focus()')
    await evaluate(`window.seen = []; document.addEventListener('pointerlockchange', () => seen.push(Boolean(document.pointerLockElement)))`)
    const seen = () => valueOf('new Promise(resolve => setTimeout(resolve, 300)).then(() => seen.splice(0))', { awaitPromise: true })
    const take = () => evaluate('document.body.requestPointerLock()', { userGesture: true })
    // The person has pressed something here themselves.
    await run('const page = box(gBrowser.selectedBrowser); await press([page.left + 200, page.top + 200])')
    await take()
    assert.deepEqual(await seen(), [true, false])
    // Longer than a press counts here.
    await evaluate('setTimeout(() => long(5500)); 1')
    await take()
    assert.deepEqual(await seen(), [true, false])
  })

  await t.test('new documents: first the page, then its world, then the scripts for it, and only then its own', async () => {
    await send('Runtime.addBinding', { name: 'tell' })
    const add = async (source, how) => (await send('Page.addScriptToEvaluateOnNewDocument', { source, ...how })).identifier
    const added = [
      await add('window.early = document.readyState; console.log("early")'),
      await add('console.log(typeof tell + typeof early)', { worldName: 'mine' }),
    ]
    await heard()
    await open('frames')
    const events = await heard('Page.loadEventFired')
    const [main, ...frames] = storyOf(events)
    const early = ['world of the page', '"early"', 'world mine', '"functionundefined"']
    assert.deepEqual(main, ['all worlds are over', 'page /frames', ...early, '"the page"'])
    assert.deepEqual(frames.sort(), [['page /inside', ...early], ['page about:blank', ...early]].sort())
    // An empty frame belongs to the page around it.
    assert.deepEqual([...new Set(events.map(({ params }) => params.context?.origin).filter(Boolean))], [web.url.slice(0, -1)])
    const first = ['function', 'loading']
    assert.deepEqual(await valueOf('[first, frames[0].first, frames[1].early]'), [first, first, 'complete'])

    await add('window.now = 1', { runImmediately: true })
    assert.deepEqual(await valueOf('[now, frames[0].now]'), [1, 1])
    for (const identifier of added) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    const [identifier] = added
    assert.deepEqual(await refused(send('Page.removeScriptToEvaluateOnNewDocument', { identifier })), [-32000, 'Script not found'])
  })

  await t.test('worlds end with their documents, also in frames of other websites', async () => {
    const { id: frameId } = (await childFrames()).find(({ url }) => url.endsWith('/inside'))
    const inFrame = await makeWorld('mine', frameId)
    const never = 'new Promise(() => {})'
    const left = refused(evaluate(never, { awaitPromise: true, contextId: inFrame }))
    await heard()
    await evaluate(`document.getElementById('near').src = ${JSON.stringify(`${elsewhere}inside`)}`)
    assert.deepEqual(await left, [-32000, 'Execution context was destroyed.'])
    const [before, after] = storyOf(await heard('Runtime.executionContextCreated'))
    assert.deepEqual([before, after], [['world is over', 'world is over'], ['page /inside', 'world of the page']])
    const contextId = await makeWorld('mine', frameId)
    const there = await valueOf('[location.hostname, typeof first, document.title]', { contextId })
    assert.deepEqual(there, ['127.0.0.2', 'undefined', 'Page inside'])

    await evaluate('document.getElementById("near").remove()')
    const gone = (await heard('Runtime.executionContextDestroyed')).map(({ method }) => method)
    const over = ['Page.frameDetached', 'Runtime.executionContextDestroyed', 'Runtime.executionContextDestroyed']
    assert.deepEqual(gone.filter(method => over.includes(method)), over)

    const waits = refused(evaluate(never, { awaitPromise: true }))
    await open(`${elsewhere}values`)
    assert.deepEqual(await waits, [-32000, 'Inspected target navigated or closed'])
    // What was sent while the page was on its way runs in the new one.
    const goes = open('values')
    assert.equal(await valueOf('location.hostname + location.pathname'), '127.0.0.1/values')
    await goes
  })

  await t.test('a page can tell the extension something, if it was given a name for that', async () => {
    await heard()
    const told = async () => {
      const calls = (await heard()).filter(({ method }) => method === 'Runtime.bindingCalled')
      return calls.map(({ params: { executionContextId, name, payload } }) => [name, payload, executionContextId])
    }
    const [main, own] = [await mainWorld(), await makeWorld('mine')]
    await evaluate('tell("of the page")')
    await evaluate('tell("of mine")', { contextId: own })
    assert.deepEqual(await told(), [['tell', 'of the page', main], ['tell', 'of mine', own]])
    const words = await valueOf('try { tell({}) } catch (error) { error instanceof Error && error.message }')
    assert.equal(words, 'Invalid arguments: should be exactly one string.')

    await send('Runtime.addBinding', { name: 'only', executionContextId: own })
    await send('Runtime.addBinding', { name: 'named', executionContextName: 'mine' })
    const kinds = async contextId => valueOf('typeof only + " " + typeof named', { contextId })
    assert.deepEqual([await kinds(main), await kinds(own)], ['undefined undefined', 'function function'])
    await open('values')
    assert.deepEqual([await kinds(), await kinds(await makeWorld('mine'))], ['undefined undefined', 'undefined function'])

    await heard()
    await send('Runtime.removeBinding', { name: 'tell' })
    await evaluate('tell("nobody")')
    assert.deepEqual(await told(), [])
  })

  await t.test('the console is told from its first line on, before the answer', async () => {
    await send('Runtime.disable')
    await open('console')
    await heard()
    await send('Runtime.enable')
    const lines = events => events.filter(({ method }) => /consoleAPICalled|exceptionThrown/.test(method)).map(({ params }) => params)
    const short = ({ description, value }) => value ?? description.split('\n')[0]
    const before = lines(await heard())
    const told = before.map(({ args, exceptionDetails: wrong, type: kind }) => (args ? [kind, ...args.map(short)] : [wrong.text, short(wrong.exception)]))
    assert.deepEqual(told, [
      ['log', 'before', 1, 'Object'],
      ['warning', 'somebody warns'],
      ['error', 'Error: made'],
      ['table', 'Array(1)'],
      ['startGroup', 'g'],
      ['endGroup', 'console.groupEnd'],
      ['Uncaught', 'ReferenceError: nothing is not defined'],
    ])
    const [{ executionContextId, stackTrace, timestamp }] = before
    assert.equal(executionContextId, await mainWorld())
    assert.deepEqual(stackTrace.callFrames.map(({ lineNumber, url }) => [url, lineNumber]), [[`${web.url}console`, 0]])
    assert.ok(Math.abs(Date.now() - timestamp) < 60_000)

    await evaluate('console.info("now", document.body); Promise.reject(3)')
    const [{ args }, { exceptionDetails }] = lines(await heard('Runtime.exceptionThrown'))
    const [text, { preview, ...body }] = args
    assert.deepEqual([text, plain(body)], [{ type: 'string', value: 'now' }, object('HTMLBodyElement', 'body', 'node')])
    assert.deepEqual([exceptionDetails.text, exceptionDetails.exception.value], ['Uncaught (in promise)', 3])
    // Whoever waits for a promise has heard of it already.
    await evaluate('Promise.reject(4)', { awaitPromise: true })
    assert.deepEqual(lines(await heard()), [])

    // Of these the engine does not know where they were made. Claude throws all lines away when one names no website.
    await evaluate('Promise.reject("only a text"); fetch("values").then(answer => answer.json())')
    const wrong = []
    while (wrong.length < 2) wrong.push(...lines(await heard('Runtime.exceptionThrown')))
    assert.deepEqual(wrong.map(({ exceptionDetails: { url } }) => url), Array(2).fill(`${web.url}console`))
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'throw 5' })
    await whole('values')
    assert.deepEqual(lines(await heard('Runtime.exceptionThrown')).map(({ exceptionDetails: { url } }) => url), [`${web.url}values`])
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })

    // What was said until now nobody wants to hear again.
    await send('Runtime.disable')
    await evaluate('console.log("old")')
    await send('Runtime.discardConsoleEntries')
    await evaluate('new Promise(resolve => setTimeout(resolve, 20)).then(() => console.log("new"))', { awaitPromise: true })
    await heard()
    await send('Runtime.enable')
    assert.deepEqual(lines(await heard()).map(({ args: [{ value }] }) => value), ['new'])
  })

  await t.test('what frames of other websites say in the console is not told', async () => {
    await whole('frames')
    const add = `new Promise(resolve => {
      const frame = document.body.appendChild(document.createElement('iframe'))
      frame.onload = () => resolve()
      frame.src = ${JSON.stringify(`${elsewhere}console`)}
    })`
    await evaluate(add, { awaitPromise: true })
    await evaluate('frames[0].eval("console.log(\\"near\\")"); console.log("page")')
    const { id: frameId } = (await childFrames()).find(({ url }) => url.startsWith(elsewhere))
    await evaluate('console.log("far"); Promise.reject(1)', { contextId: await makeWorld('mine', frameId) })
    await evaluate('new Promise(resolve => setTimeout(resolve, 100)).then(() => console.log("last"))', { awaitPromise: true })
    const isLine = ({ method }) => /consoleAPICalled|exceptionThrown/.test(method)
    const saying = events => events.filter(isLine).map(({ params: { args } }) => args?.[0].value)
    assert.deepEqual(saying(await heard()), ['the page', 'near', 'page', 'last'])
    // Nor what they have said before.
    await send('Runtime.disable')
    await heard()
    await send('Runtime.enable')
    assert.deepEqual(saying(await heard()), ['the page', 'near', 'page', 'last'])
  })

  await t.test('nothing that the extension had of a page keeps that page', async () => {
    /** Code with all rights in the process of the page. `kept` stays there over all pages. */
    const inProcess = code =>
      run(
        `const { messageManager } = tabs()[0].linkedBrowser
         const { promise, resolve } = Promise.withResolvers()
         const hear = ({ data }) => resolve(data)
         messageManager.addMessageListener('test:answer', hear)
         const text = '(async kept => {' + args[1] + '})(Cu.getGlobalForObject(Services)).then(value => sendAsyncMessage("test:answer", value))'
         messageManager.loadFrameScript('data:application/javascript,' + encodeURIComponent(text), false)
         return promise.finally(() => messageManager.removeMessageListener('test:answer', hear))`,
        code,
      )
    await open('values')
    // The window is the same object on every page of a tab. So it holds on to what was before in ways of its own.
    await evaluate('window')
    await send('Runtime.addBinding', { name: 'tell' })
    await evaluate('addEventListener("click", () => window); document', { contextId: await makeWorld('mine') })
    const waits = refused(type('window.never = new Promise(() => {}); await never'))
    assert.equal(await valueOf('typeof never'), 'object')
    await inProcess('kept.before = Cu.getWeakReference(content.document)')
    await open('strict')
    assert.deepEqual(await waits, [-32000, 'Inspected target navigated or closed'])
    const isGone = await inProcess(`
      for (let n = 0; n < 20 && kept.before.get(); n++) { Cu.forceGC(); Cu.forceCC(); await new Promise(resolve => content.setTimeout(resolve, 50)) }
      return !kept.before.get()`)
    assert.equal(isGone, true)
  })

  await t.test('what never ends is ended after its time, and the page lives on', async () => {
    await open('loops')
    const ENDED = [-32000, 'Execution was terminated']
    const timed = async (expression, how) => {
      const from = Date.now()
      assert.deepEqual(await refused(evaluate(expression, { timeout: 300, ...how })), ENDED, expression)
      // The next one would have to wait for the loop.
      assert.equal(await valueOf('1 + 1'), 2)
      assert.ok(Date.now() - from < 2500, `${expression} took ${Date.now() - from} ms`)
    }
    await timed('for (;;) {}')
    await timed('for (;;) { try { loop() } finally { window.last = 1 } }')
    // Chromium only says 'Internal error' (-32603) here.
    await timed('await 1; for (;;) {}', { awaitPromise: true, replMode: true })
    await timed('({ get endless() { return loop() } })', { returnByValue: true })
    // The time is not for promises.
    const promise = 'new Promise(resolve => setTimeout(resolve, 600, "came"))'
    assert.equal(await valueOf(promise, { awaitPromise: true, timeout: 200 }), 'came')

    await heard()
    const loops = refused(evaluate('loop()'))
    await heard('Runtime.consoleAPICalled')
    await send('Runtime.terminateExecution')
    assert.deepEqual(await loops, ENDED)
  })

  await t.test('letting go ends it too, and nothing of the extension stays in the page', async () => {
    const contextId = await makeWorld('mine')
    await send('Runtime.addBinding', { name: 'tell' })
    await evaluate('setInterval(() => document.title = "Page of mine", 20)', { contextId })
    await evaluate('addEventListener("ping", () => document.body.append("heard"))', { contextId })
    await heard()
    const loops = refused(evaluate('loop()'))
    await heard('Runtime.consoleAPICalled')
    await detach()
    assert.equal(await loops, 'Detached while handling command.')
    await inPage(`document.title = 'Page alone'; dispatchEvent(new Event('ping')); tell('nobody')`)
    // A stop that was left behind would end the next long script of the page.
    const left = await inPage(`
      const lasted = await new Promise(resolve => setTimeout(() => resolve(long(3200))))
      return [lasted, document.title, document.body.textContent.includes('heard')]`)
    assert.deepEqual(left, [3200, 'Page alone', false])

    await attach()
    await send('Page.enable')
    await whole('frames')
    assert.deepEqual(await valueOf('first'), ['undefined', null])
    assert.deepEqual(await refused(evaluate('1', { contextId })), [-32000, 'Cannot find context with specified id'])
  })

  await t.test('a document that is closed to the extension gets no script, and nobody hears of it', async () => {
    await run(`Services.prefs.setStringPref('extensions.webextensions.restrictedDomains', '127.0.0.2')`)
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'document.title += " with a script"' })
    // Another page has been loaded before, and the end of that one is not meant.
    await heard()
    await open('frames')
    await heard('Page.loadEventFired')
    assert.equal(await valueOf('document.title'), 'Page with frames')
    const { id: frameId } = (await childFrames()).find(({ url }) => url.endsWith('/inside'))
    await evaluate(`document.getElementById('near').src = ${JSON.stringify(`${elsewhere}inside`)}`)
    const title = await run(`return until(() => {
      const [near] = tabs()[0].linkedBrowser.browsingContext.children
      return near.currentURI.host === '127.0.0.2' && near.currentWindowGlobal.documentTitle
    })`)
    assert.equal(title, 'Page inside')
    assert.deepEqual(await refused(makeWorld('mine', frameId)), [-32602, 'No frame for given id found'])
    const created = (await heard()).filter(({ method }) => method === 'Runtime.executionContextCreated')
    assert.deepEqual(created, [])
    await run(`Services.prefs.clearUserPref('extensions.webextensions.restrictedDomains')`)
  })

  await t.test('nor does a website that stands in a frame of another extension', async () => {
    const folder = path.join(browser.place, 'stranger')
    mkdirSync(folder)
    const names = { name: 'Stranger', version: '1', browser_specific_settings: { gecko: { id: 'stranger@example.com' } } }
    writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ manifest_version: 2, ...names, web_accessible_resources: ['page.html'] }))
    writeFileSync(path.join(folder, 'page.html'), `<!doctype html><title>Around</title><iframe src="${web.url}frames"></iframe>`)
    const around = await run(
      `await AddonManager.installTemporaryAddon(await IOUtils.getFile(args[1]))
       return WebExtensionPolicy.getByID('stranger@example.com').getURL('page.html')`,
      folder,
    )
    await whole('values')
    await heard()
    await evaluate(`document.body.appendChild(document.createElement('iframe')).src = ${JSON.stringify(around)}`)
    // The website in it, and the two frames in there.
    const titles = await run(`
      const frames = () => tabs()[0].linkedBrowser.browsingContext.getAllBrowsingContextsInSubtree()
      const inside = () => frames().slice(2).map(one => one.currentWindowGlobal?.documentTitle)
      await until(() => inside().length === 3 && inside().filter(title => title?.startsWith('Page')).length === 2)
      await wait(100)
      return inside()`)
    assert.deepEqual(titles.sort(), ['', 'Page inside', 'Page with frames'])
    // Only of the empty page that was in the frame before.
    const told = (await heard()).filter(({ method }) => method.startsWith('Runtime.')).map(({ method }) => method)
    assert.deepEqual(told, ['Runtime.executionContextCreated', 'Runtime.executionContextDestroyed'])
    assert.equal(await childFrames(), undefined)
    await run(`await (await AddonManager.getAddonByID('stranger@example.com')).uninstall()`)
  })

  await t.test('a page that speaks without end does not hold up the browser, and one press on the stop ends it', async () => {
    await whole('speaks')
    await send('Runtime.addBinding', { name: 'tell' })
    const numberOf = ({ params: { args, payload } }) => Number(payload ?? args[0].value)
    const numbers = (events, name) => events.filter(({ method }) => method === name).map(numberOf)
    // More than may be on its way at once, and still nothing is lost, and all of it comes in its order.
    for (const [say, name] of [['tell(String(n))', 'Runtime.bindingCalled'], ['console.log(n)', 'Runtime.consoleAPICalled']]) {
      await heard()
      await evaluate(`for (let n = 0; n < 1400; n++) ${say}`)
      const told = []
      for (const end = Date.now() + 5000; told.length < 1400 && Date.now() < end; ) told.push(...numbers(await heard(name, 100), name))
      assert.deepEqual(told, Array.from({ length: 1400 }, (_, at) => at), name)
    }
    // A text that is longer than all the room there is.
    await evaluate('tell("x".repeat(6e6)); tell("after it")')
    const long = []
    while (long.length < 2) long.push(...(await heard('Runtime.bindingCalled')).map(({ params: { payload } }) => payload.length))
    assert.deepEqual(long, [6e6, 8])

    await run(`
      window.longest = 0
      let last = performance.now()
      window.looking = window.setInterval(() => {
        const now = performance.now()
        window.longest = Math.max(window.longest, now - last)
        last = now
      }, 5)`)
    await evaluate('speak(words => { tell(words); console.log(words) }, 5000)')
    const [took, longest, isOver] = await run(`
      await wait(2000)
      const began = performance.now()
      await press($('#driven-here .driven-stop'))
      await until(() => $('#driven-here').hidden, 60_000)
      const took = performance.now() - began
      // What the page has said until then is still on its way, and it goes on.
      await wait(3500)
      window.clearInterval(window.looking)
      return [took, window.longest, $('#driven-here').hidden]`)
    assert.equal(isOver, true)
    assert.ok(took < 3000, `The stop took ${took} ms`)
    // Without a limit it is more than half a minute.
    assert.ok(longest < 2000, `The window stood still for ${longest} ms`)
    // The page did speak, and much more than anybody has heard.
    assert.ok((await inPage('return count')) > 10_000)
  })

  assert.deepEqual(await complaints(browser), [])
})
