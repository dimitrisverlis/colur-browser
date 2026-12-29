// chrome.debugger: the document of a page. Its nodes and their places, searches, listeners, the tree for screen readers and all of it at once.
// What is expected here was asked of a real Chromium with the same pages, wherever nothing else is said.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driver, skip } from './lib/driver.mjs'
import { complaints } from './lib/window.mjs'

const SEA = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='60' height='30'/>`
const PAGE = `<!doctype html><html lang=en><head><title>Page one</title><style>
  body { margin: 0 }
  #box { position: absolute; left: 10px; top: 20px; width: 100px; height: 50px; padding: 5px; border: 2px solid; margin: 3px }
  #turned { position: absolute; left: 300px; top: 100px; width: 40px; height: 40px; transform: rotate(45deg) }
  #frame { position: absolute; left: 200px; top: 300px; width: 300px; height: 100px; border: 4px solid; padding: 3px }
  #tilted { position: absolute; left: 600px; top: 100px; width: 200px; height: 100px; border: 0; transform: rotate(90deg) }
  #host { position: absolute; left: 10px; top: 200px; width: 100px; height: 40px }
  #picture { position: absolute; left: 10px; top: 260px }
  #roll { position: absolute; left: 600px; top: 300px; width: 100px; height: 100px; overflow: auto }
  #deep { margin-top: 400px; width: 30px; height: 30px }
  #far { position: absolute; left: 0; top: 3000px; width: 50px; height: 50px }
  #free:focus { color: rgb(1, 2, 3) }
</style></head><body><div id=box class="a b" data-x=1>Text <b>bold</b></div>
<div id=turned></div><div id=hidden style="display:none">h</div><input id=field value=v><button id=free>Free</button><form id=form toolname=t1></form>
<div id=host><i>given</i></div><template id=form-of-one><u>t</u></template><a id=link href="#there"><img id=picture width=60 height=30 alt=Sea src="${SEA}"></a>
<div id=roll><div id=deep></div></div><svg id=drawing width=20 height=20><rect width=10 height=10 /></svg><!-- a note --><div id=far></div><iframe id=frame src="/inner"></iframe><iframe id=tilted src="/inner"></iframe><script>
document.getElementById('host').attachShadow({ mode: 'closed' }).innerHTML = '<p id=within style="margin:0;height:20px">closed <slot></slot></p>'
document.getElementById('box').addEventListener('click', function clicked() {}, true)
document.getElementById('box').addEventListener('keydown', { handleEvent() {} })
document.addEventListener('click', () => {})
window.addEventListener('resize', () => {})
</script></body></html>`
const INNER = '<!doctype html><title>Inner</title><body style="margin:0"><button id=in style="position:absolute;left:20px;top:30px;width:50px;height:20px">In</button>'
const SPOKEN = [
  '<!doctype html><html lang=en><title>Page spoken</title><body><header><h1>Title</h1>',
  '<nav aria-label=Main><ul><li><a href="/two">Link <b>one</b></a><li>no link<ul><li>below</ul></ul></nav></header>',
  '<main><p id=p>Some <em>text</em> here</p><label>Name <input value=typed required></label><input type=checkbox checked aria-label=Check>',
  '<input type=password value=secret aria-label=Secret><button disabled>Go</button><button aria-expanded=true aria-describedby=p>More</button>',
  `<select aria-label=Pick><option>One<option selected>Two</select><img alt="A picture" src="${SEA}">`,
  '<div role=dialog aria-modal=true aria-labelledby=p>In a box</div><div aria-hidden=true>hidden words</div><div style="display:none">none</div>',
  '<table><tr><th>H<td>C</table><div role=button tabindex=0 aria-pressed=mixed>Div button</div><progress value=3 max=10></progress>',
  '<input type=range min=0 max=10 value=4 aria-label=How><div role=status>Saved</div><iframe title="A frame" srcdoc="<p>inside"></iframe></main>',
  '<footer>End</footer></body></html>',
].join('')
/** A frame of the same website, one of another with one of this website in it, a PDF, and a page of an extension. */
const AROUND = (here, elsewhere, extension) => `<!doctype html><title>Page around</title><body style="margin:0">
<iframe id=near src="/inner" style="position:absolute;left:10px;top:20px;width:200px;height:100px;border:0"></iframe>
<iframe id=far src="${elsewhere}around?${here}" style="position:absolute;left:300px;top:20px;width:400px;height:200px;border:4px solid;padding:3px"></iframe>
<iframe id=paper src="/paper.pdf" style="position:absolute;left:10px;top:320px;width:300px;height:200px"></iframe>
<iframe id=foreign src="${extension}" style="position:absolute;left:400px;top:320px;width:300px;height:100px"></iframe>`
const ELSEWHERE = `<!doctype html><title>Elsewhere</title><body style="margin:0">
<button id=in style="position:absolute;left:20px;top:30px;width:50px;height:20px">Far</button>
<iframe id=back style="position:absolute;left:100px;top:50px;width:200px;height:100px;border:0;transform:rotate(90deg)"></iframe>
<script>document.getElementById('back').src = location.search.slice(1) + 'inner'</script>`
/** The person does not notice that this one hangs, because it has a process of its own. */
const STUCK = `<!doctype html><title>Stuck</title><script>
  const hang = () => { for (const end = Date.now() + 4000; Date.now() < end; ); }
  addEventListener('load', () => setTimeout(hang, 100))
</script>`
const PAPER = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 18 Tf 20 100 Td (Written words) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R/Size 6>>
%%EOF`
/** It has more nodes than a document gets numbers at first. */
const LARGE = `<!doctype html><title>Page large</title><body><script>for (let i = 0; i < 1000; i++) {
  const line = document.createElement('p')
  line.innerHTML = 'a <b>b</b> c'
  document.body.append(line)
}</script>`

/** Every ordinary object knows the first of these names too, and a form answers to the other one as if it were a frame. */
const NAMES = `<!doctype html><title>Page names</title><body><constructor tabindex="0">One</constructor><button constructor="form">Two</button>
<form id="form"><input name="browsingContext"></form>`

const nameOf = ({ attributes = [], nodeName }) => (attributes.includes('id') ? `${nodeName}#${attributes[attributes.indexOf('id') + 1]}` : nodeName)
/** A node in short: its name or what it says, and then what is in it. */
function short(node) {
  const { children = [], contentDocument, nodeType, nodeValue, shadowRoots = [], templateContent } = node
  const own = nodeType === 3 ? nodeValue.trim().slice(0, 12) : nameOf(node)
  const inside = [
    ...shadowRoots.map(root => [`(${root.shadowRootType})`, ...(root.children ?? []).map(short)]),
    ...(contentDocument ? [['(document)', ...(contentDocument.children ?? []).map(short)]] : []),
    ...(templateContent ? [`(${templateContent.childNodeCount})`] : []),
    ...children.map(short),
  ]
  return inside.length ? [own, ...inside] : own
}
/** Every node of a tree, also in shadows and frames. */
function everyOne(node) {
  const { children = [], contentDocument, shadowRoots = [], templateContent } = node
  return [node, ...[...children, ...shadowRoots, contentDocument, templateContent].filter(Boolean).flatMap(everyOne)]
}

/** The tree for screen readers in lines. */
function spoken({ nodes }) {
  const all = new Map(nodes.map(one => [one.nodeId, one]))
  const lines = []
  const say = ({ childIds, name, properties, role, value }, depth) => {
    const more = properties.filter(one => !['labelledby', 'url', 'valuetext'].includes(one.name)).map(one => `${one.name}:${one.value.value}`)
    const words = [role.value, name.value.trim() && `"${name.value.trim()}"`, value && `= ${value.value}`, ...more.sort()]
    lines.push('  '.repeat(depth) + words.filter(Boolean).join(' '))
    // Chrome also names the parts of which a field is made.
    if (role.value !== 'textbox') childIds.forEach(id => say(all.get(id), depth + 1))
  }
  say(nodes[0], 0)
  return lines
}

const no = (message, code = -32000) => ({ code, message })
/** Places count as the same when they differ by less than a fiftieth of a point. */
const isNear = (one, other) => {
  if (Array.isArray(other)) return one.length === other.length && other.every((each, at) => isNear(one[at], each))
  return typeof other === 'number' ? Math.abs(one - other) <= 0.02 : one === other
}
const near = (given, expected) => isNear(given, expected) || assert.deepEqual(given, expected)

test('the document of a page', { skip, timeout: 170_000 }, async t => {
  const pages = { '/': PAGE, '/inner': INNER, '/spoken': SPOKEN, '/around': ELSEWHERE, '/stuck': STUCK, '/paper.pdf': { type: 'application/pdf', body: PAPER }, '/large': LARGE, '/names': NAMES }
  // The extension of this test also has a page that stands in a website. That one is closed, whoever has made it.
  const manifest = { web_accessible_resources: [{ resources: ['page.html'], matches: ['<all_urls>'] }] }
  // With other sizes of the screen the engine makes thin lines a little thinner. And all pages of one website share a process here.
  const browser = await driver(t, { pages, manifest, settings: { 'layout.css.devPixelsPerPx': '1', 'dom.ipc.processCount.webIsolated': 1 } })
  const { ask, attach, detach, heard, run, send, tabs } = browser
  const [tabId] = tabs
  /** What goes wrong, as the extension reads it. */
  const refused = async (method, params) => {
    const { error, value } = await ask('send', { tabId }, method, params)
    assert.ok(error, `${method} answered ${JSON.stringify(value)?.slice(0, 200)}`)
    const { code, message } = JSON.parse(error)
    return { code, message }
  }
  const evaluate = async (expression, more) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...more })).result.value
  /** A handle for something of the page. */
  const handle = async (expression, more) => (await send('Runtime.evaluate', { expression, ...more })).result.objectId
  const byId = id => handle(`document.getElementById("${id}")`)
  const nodeOf = async objectId => (await send('DOM.describeNode', { objectId })).node
  const numberOf = async id => (await nodeOf(await byId(id))).backendNodeId
  const go = async path => {
    await evaluate(`location.href = ${JSON.stringify(browser.web.url + path)}`)
    await evaluate(`new Promise(resolve => document.readyState === 'complete' ? resolve() : addEventListener('load', resolve))`)
  }
  await attach()

  await t.test('it needs nothing but these commands', async () => {
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#box' })
    const { objectId } = (await send('DOM.resolveNode', { nodeId })).object
    assert.deepEqual((await send('DOMDebugger.getEventListeners', { objectId })).listeners.map(({ backendNodeId }) => backendNodeId), [nodeId, nodeId])
  })

  await t.test('the tree is that of Chrome', async () => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const inner = ['(document)', 'html', ['HTML', ['HEAD', ['TITLE', 'Inner']], ['BODY', ['BUTTON#in', 'In']]]]
    assert.deepEqual(short(root), [
      '#document',
      'html',
      [
        'HTML',
        ['HEAD', ['TITLE', 'Page one'], ['STYLE', 'body { margi']],
        [
          'BODY',
          ['DIV#box', 'Text', ['B', 'bold']],
          'DIV#turned',
          ['DIV#hidden', 'h'],
          'INPUT#field',
          ['BUTTON#free', 'Free'],
          'FORM#form',
          ['DIV#host', ['(closed)', ['P#within', 'closed', 'SLOT']], ['I', 'given']],
          ['TEMPLATE#form-of-one', '(1)'],
          ['A#link', 'IMG#picture'],
          ['DIV#roll', 'DIV#deep'],
          ['svg#drawing', 'rect'],
          '#comment',
          'DIV#far',
          ['IFRAME#frame', inner],
          ['IFRAME#tilted', inner],
          ['SCRIPT', 'document.get'],
        ],
      ],
    ])
    const all = everyOne(root)
    const numbers = new Set(all.map(({ nodeId }) => nodeId))
    assert.equal(numbers.size, all.length)
    assert.ok(all.every(({ backendNodeId, nodeId }) => nodeId === backendNodeId && Number.isInteger(nodeId) && nodeId > 0 && nodeId < 2 ** 31))
    // Without a word about it two layers come.
    assert.deepEqual(short((await send('DOM.getDocument')).root), ['#document', 'html', ['HTML', 'HEAD', 'BODY']])
    const { nodes } = await send('DOM.getFlattenedDocument', { depth: 2 })
    assert.deepEqual(nodes.map(nameOf), ['html', 'HEAD', 'BODY', 'HTML', '#document'])
  })

  await t.test('a node is described, and leads to a handle and back', async () => {
    const box = await nodeOf(await byId('box'))
    const { backendNodeId, nodeId, ...about } = box
    assert.deepEqual(about, { nodeType: 1, nodeName: 'DIV', localName: 'div', nodeValue: '', childNodeCount: 2, attributes: ['id', 'box', 'class', 'a b', 'data-x', '1'] })
    const { frameTree } = await send('Page.getFrameTree')
    const { contentDocument, frameId } = await nodeOf(await byId('frame'))
    assert.deepEqual([frameTree.childFrames.map(({ frame }) => frame.id).includes(frameId), contentDocument.nodeName, contentDocument.children], [true, '#document', undefined])
    assert.equal((await nodeOf(await handle('document.documentElement'))).frameId, frameTree.frame.id)
    assert.equal((await nodeOf(await byId('drawing'))).isSVG, true)
    assert.equal((await nodeOf(await byId('roll'))).isScrollable, true)
    assert.deepEqual((await send('DOM.describeNode', { backendNodeId, depth: -1 })).node.children.map(short), ['Text', ['B', 'bold']])

    const { object } = await send('DOM.resolveNode', { backendNodeId, objectGroup: 'some' })
    assert.deepEqual([object.type, object.subtype, object.className, object.description], ['object', 'node', 'HTMLDivElement', 'div#box.a.b'])
    assert.deepEqual(await send('DOM.requestNode', { objectId: object.objectId }), { nodeId })
    const { executionContextId } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'beside' })
    const there = (await send('DOM.resolveNode', { nodeId, executionContextId })).object.objectId
    const { result } = await send('Runtime.callFunctionOn', { objectId: there, functionDeclaration: 'function () { return this.id }', returnByValue: true })
    assert.equal(result.value, 'box')
    // What stands in a shadow or in a frame of the same website can also be reached from outside.
    assert.equal((await nodeOf(await handle('document.getElementById("frame").contentDocument.getElementById("in")'))).nodeName, 'BUTTON')
  })

  await t.test('what cannot be done is said as in Chrome', async () => {
    const gone = 999_999
    const { backendNodeId, nodeId } = await nodeOf(await byId('box'))
    assert.deepEqual(await refused('DOM.describeNode', { nodeId: gone }), no('Could not find node with given id'))
    assert.deepEqual(await refused('DOM.describeNode', { backendNodeId: gone }), no('No node found for given backend id'))
    assert.deepEqual(await refused('DOM.describeNode', {}), no('Either nodeId, backendNodeId or objectId must be specified'))
    assert.deepEqual(await refused('DOM.describeNode', { objectId: await handle('({})') }), no("Object id doesn't reference a Node"))
    assert.deepEqual(await refused('DOM.describeNode', { objectId: 'x' }), no('Invalid remote object id'))
    assert.deepEqual(await refused('DOM.resolveNode', { backendNodeId: gone }), no('No node with given id found'))
    assert.deepEqual(await refused('DOM.resolveNode', { backendNodeId, nodeId }), no('Either nodeId or backendNodeId must be specified.'))
    assert.deepEqual(await refused('DOM.resolveNode', { backendNodeId, executionContextId: 77 }), no('Node with given id does not belong to the document'))
    assert.deepEqual(await refused('DOM.querySelector', { nodeId, selector: '[' }), no('DOM Error while querying'))
    assert.deepEqual(await refused('DOM.querySelector', { nodeId }), no('Invalid parameters', -32602))
    assert.deepEqual(await refused('DOM.getBoxModel', { objectId: await byId('hidden') }), no('Could not compute box model.'))
    assert.deepEqual(await refused('DOM.scrollIntoViewIfNeeded', { objectId: await byId('hidden') }), no('Node does not have a layout object'))
    assert.deepEqual(await refused('DOM.scrollIntoViewIfNeeded', { objectId: await handle('document.createElement("p")') }), no('Node is detached from document'))
    assert.deepEqual(await refused('DOM.focus', { objectId: await byId('box') }), no('Element is not focusable'))
    assert.deepEqual(await refused('DOM.getFrameOwner', { frameId: 'x' }), no('Frame with the given id was not found.'))
    assert.deepEqual(await refused('DOM.getFrameOwner', { frameId: (await send('Page.getFrameTree')).frameTree.frame.id }), no('Frame with the given id does not belong to the target.'))
    assert.deepEqual(await refused('DOM.getSearchResults', { searchId: 'x', fromIndex: 0, toIndex: 1 }), no('No search session with given id found'))
    assert.deepEqual(await refused('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }), no('CSS agent was not enabled'))
    assert.deepEqual(await refused('Accessibility.getRootAXNode'), no('Accessibility has not been enabled.'))
    assert.deepEqual(await refused('DOMSnapshot.disable'), no("DOM snapshot agent hasn't been enabled."))
  })

  await t.test('children come when somebody asks for them', async () => {
    await heard()
    const { root } = await send('DOM.getDocument', { depth: 1 })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#box' })
    assert.deepEqual(await send('DOM.requestChildNodes', { nodeId }), {})
    const [{ method, params }] = await heard('DOM.setChildNodes')
    assert.deepEqual([method, params.parentId, params.nodes.map(short)], ['DOM.setChildNodes', nodeId, ['Text', ['B', 'bold']]])
    assert.deepEqual(await refused('DOM.requestChildNodes', { nodeId, depth: 0 }), no('Please provide a positive integer as a depth or -1 for entire subtree'))
    assert.deepEqual(await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#nothing' }), { nodeId: 0 })
    const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '#box, #far' })
    assert.deepEqual(await send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds: [...nodeIds, 999_999] }), { nodeIds: [nodeId, nodeIds[1], 0] })
  })

  await t.test('places are those of Chrome, also of what is turned, and in frames', async () => {
    const model = async id => (await send('DOM.getBoxModel', { objectId: await byId(id) })).model
    const quads = async objectId => (await send('DOM.getContentQuads', { objectId })).quads
    const box = [[20, 30, 120, 30, 120, 80, 20, 80], [15, 25, 125, 25, 125, 85, 15, 85], [13, 23, 127, 23, 127, 87, 13, 87], [10, 20, 130, 20, 130, 90, 10, 90]]
    near(Object.values(await model('box')), [...box, 114, 64])
    const turned = [320, 91.7157, 348.2843, 120, 320, 148.2843, 291.7157, 120]
    near(Object.values(await model('turned')), [turned, turned, turned, turned, 40, 40])
    near(await quads(await byId('turned')), [turned])
    near((await model('frame')).content, [207, 307, 507, 307, 507, 407, 207, 407])
    const inFrame = id => handle(`document.getElementById("${id}").contentDocument.getElementById("in")`)
    near(await quads(await inFrame('frame')), [[227, 337, 277, 337, 277, 357, 227, 357]])
    near(await quads(await inFrame('tilted')), [[720, 70, 720, 120, 700, 120, 700, 70]])
    // A link around a picture is as large as the picture.
    near(await quads(await byId('link')), [[10, 260, 70, 260, 70, 290, 10, 290]])
    assert.deepEqual(await quads(await byId('hidden')), [])
  })

  await t.test('a point finds the innermost element, in frames and in a closed shadow too', async () => {
    const at = async (x, y) => {
      const { backendNodeId, frameId, nodeId } = await send('DOM.getNodeForLocation', { x, y })
      assert.equal(nodeId, backendNodeId)
      return [nameOf((await send('DOM.describeNode', { backendNodeId })).node), frameId]
    }
    const { frameTree } = await send('Page.getFrameTree')
    const here = frameTree.frame.id
    const [frame, tilted] = await Promise.all(['frame', 'tilted'].map(async id => (await nodeOf(await byId(id))).frameId))
    assert.deepEqual(await at(20, 40), ['DIV#box', here])
    assert.deepEqual(await at(30, 210), ['P#within', here])
    assert.deepEqual(await at(235, 345), ['BUTTON#in', frame])
    assert.deepEqual(await at(710, 90), ['BUTTON#in', tilted])
    assert.deepEqual(await refused('DOM.getNodeForLocation', { x: 9000, y: 9000 }), no('No node found at given location'))
    assert.deepEqual(await refused('DOM.getNodeForLocation', { x: -5, y: 5 }), no('No node found at given location'))
    // Points count from the corner of the page, places from that of what is seen of it.
    const seen = await evaluate('scrollTo(0, 2600); [scrollY, innerHeight]')
    assert.deepEqual(await at(20, 3010), ['DIV#far', here])
    assert.deepEqual(await refused('DOM.getNodeForLocation', { x: 20, y: 40 }), no('No node found at given location'))
    near((await send('DOM.getBoxModel', { objectId: await byId('far') })).model.content.slice(0, 2), [0, 3000 - seen[0]])
    await evaluate('scrollTo(0, 0)')
  })

  await t.test('it scrolls to a node only as far as it has to, and gives it the focus', async () => {
    const places = '[document.getElementById("roll").scrollTop, scrollY]'
    await send('DOM.scrollIntoViewIfNeeded', { objectId: await byId('box') })
    assert.deepEqual(await evaluate(places), [0, 0])
    await send('DOM.scrollIntoViewIfNeeded', { objectId: await byId('deep') })
    assert.deepEqual(await evaluate(places), [330, 0])
    await evaluate('document.getElementById("roll").scrollTop = 310')
    await send('DOM.scrollIntoViewIfNeeded', { objectId: await byId('deep') })
    assert.deepEqual(await evaluate(places), [330, 0])
    await send('DOM.scrollIntoViewIfNeeded', { objectId: await byId('far') })
    assert.equal(await evaluate('document.getElementById("far").getBoundingClientRect().bottom <= innerHeight'), true)
    await evaluate('scrollTo(0, 0)')
    await send('DOM.focus', { objectId: await byId('field') })
    assert.equal(await evaluate('document.activeElement.id'), 'field')
  })

  await t.test('searches find what Chrome finds', async () => {
    await send('DOM.enable')
    const counts = []
    for (const query of ['bold', '#box', '//b', 'form:is([toolname="t1"])', '<div', '</div>', '"a b"', 'within', '.nothing-here', 'div#']) {
      counts.push((await send('DOM.performSearch', { query })).resultCount)
    }
    assert.deepEqual(counts, [1, 2, 1, 1, 7, 7, 1, 2, 0, 0])
    const { resultCount, searchId } = await send('DOM.performSearch', { query: '<div' })
    const { nodeIds } = await send('DOM.getSearchResults', { searchId, fromIndex: 0, toIndex: resultCount })
    const found = await Promise.all(nodeIds.map(async nodeId => nameOf((await send('DOM.describeNode', { nodeId })).node)))
    assert.deepEqual(found, ['DIV#box', 'DIV#turned', 'DIV#hidden', 'DIV#host', 'DIV#roll', 'DIV#deep', 'DIV#far'])
    assert.deepEqual(await refused('DOM.getSearchResults', { searchId, fromIndex: 0, toIndex: 99 }), no('Invalid search result range'))
    assert.deepEqual(await send('DOM.discardSearchResults', { searchId }), {})
    assert.deepEqual(await refused('DOM.getSearchResults', { searchId, fromIndex: 0, toIndex: 1 }), no('No search session with given id found'))
  })

  await t.test('it hears what listens, with the place where it was written', async () => {
    const listeners = async (objectId, more) => (await send('DOMDebugger.getEventListeners', { objectId, ...more })).listeners
    const inShort = ({ type, useCapture, lineNumber, columnNumber }) => [type, useCapture, lineNumber, columnNumber]
    const box = await numberOf('box')
    assert.deepEqual((await listeners(await byId('box'))).map(inShort), [['click', true, 17, 73], ['keydown', false, 18, 72]])
    const all = await listeners(await handle('document'), { depth: -1, pierce: true })
    assert.deepEqual(all.map(inShort), [['click', true, 17, 73], ['click', false, 19, 35], ['keydown', false, 18, 72]])
    assert.deepEqual(all.map(({ backendNodeId }) => backendNodeId === box), [true, false, true])
    assert.deepEqual((await listeners(await handle('window'))).map(({ type }) => type), ['resize'])
    // A function can come from a class, or from a frame.
    await evaluate(`class Hearing {
      handleEvent() {}
    }
    document.getElementById('far').addEventListener('keyup', new Hearing())
    document.getElementById('far').addEventListener('keyup', document.getElementById('frame').contentWindow.eval('\\n  () => {}'))`)
    assert.deepEqual((await listeners(await byId('far'))).map(inShort), [['keyup', false, 1, 17], ['keyup', false, 1, 2]])
    // Nothing of the page runs for that, and what hears nothing does not count.
    await evaluate(`window.asked = []
      const nosy = new Proxy({}, { get: (_, name) => () => { asked.push(name); throw new Error(name) } })
      const listener = new Proxy({ handleEvent() {} }, nosy)
      for (const one of [listener, {}, { handleEvent: 5 }]) document.getElementById('turned').addEventListener('keyup', one)`)
    assert.deepEqual((await listeners(await byId('turned'))).map(inShort), [['keyup', false, 2, 46]])
    assert.deepEqual(await evaluate('asked'), [])
    // The scripts of the extension itself are no scripts of the page.
    const { frameTree } = await send('Page.getFrameTree')
    const { executionContextId: contextId } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'beside' })
    await evaluate('document.getElementById("far").addEventListener("click", () => {})', { contextId })
    const presses = async more => (await listeners(await byId('far'), more)).map(inShort).filter(([type]) => type === 'click')
    assert.deepEqual([await presses(), await presses({ pierce: true })], [[], [['click', false, 0, 57]]])
  })

  await t.test('attributes, texts and HTML change', async () => {
    const nodeId = await numberOf('far')
    const attributes = async () => (await send('DOM.getAttributes', { nodeId })).attributes
    await send('DOM.setAttributeValue', { nodeId, name: 'title', value: 'old' })
    await send('DOM.setAttributesAsText', { nodeId, text: 'title="new" class=a data-x', name: 'title' })
    assert.deepEqual(await attributes(), ['id', 'far', 'title', 'new', 'class', 'a', 'data-x', ''])
    // Those in the text take the place of the one that is named.
    await send('DOM.setAttributesAsText', { nodeId, text: 'dir=rtl', name: 'class' })
    await send('DOM.removeAttribute', { nodeId, name: 'data-x' })
    assert.deepEqual(await attributes(), ['id', 'far', 'title', 'new', 'dir', 'rtl'])
    assert.equal((await refused('DOM.setAttributeValue', { nodeId, name: '1 2', value: 'x' })).message.split(' ')[0], 'InvalidCharacterError')

    const html = async objectId => (await send('DOM.getOuterHTML', { objectId, includeShadowDOM: true })).outerHTML
    assert.equal(await html(await byId('host')), '<div id="host"><template shadowrootmode="closed"><p id="within" style="margin:0;height:20px">closed <slot></slot></p></template><i>given</i></div>')
    const { node: text } = await send('DOM.describeNode', { objectId: await handle('document.getElementById("free").firstChild') })
    await send('DOM.setNodeValue', { nodeId: text.nodeId, value: 'Press' })
    assert.equal(await html(await byId('free')), '<button id="free">Press</button>')
    assert.deepEqual(await refused('DOM.setNodeValue', { nodeId, value: 'x' }), no('Can only set value of text nodes or processing instructions'))
    await send('DOM.setOuterHTML', { nodeId, outerHTML: '<p id=far>One</p><p id=further onclick="this.id = 1">Two</p>' })
    assert.equal(await evaluate('[...document.querySelectorAll("#far, #further")].map(one => one.outerHTML).join()'), '<p id="far">One</p>,<p id="further" onclick="this.id = 1">Two</p>')
    // What can only stand in a table is not lost either.
    await send('DOM.setOuterHTML', { nodeId: await numberOf('further'), outerHTML: '<table id=table><tr><td id=cell>1</table>' })
    await send('DOM.setOuterHTML', { nodeId: await numberOf('cell'), outerHTML: '<td>2</td><td>3</td>' })
    assert.equal(await html(await byId('table')), '<table id="table"><tbody><tr><td>2</td><td>3</td></tr></tbody></table>')
    const table = await numberOf('table')
    await send('DOM.removeNode', { nodeId: table })
    assert.equal(await evaluate('document.getElementById("table")'), null)
    assert.deepEqual(await refused('DOM.removeNode', { nodeId: table }), no('Cannot remove detached node'))
  })

  await t.test('an element looks as if it had the focus', async () => {
    const nodeId = await numberOf('free')
    const look = `(free => [getComputedStyle(free).color, free.matches(':focus'), document.body.matches(':focus-within'), document.activeElement === free])(document.getElementById('free'))`
    const before = await evaluate(look)
    await send('CSS.enable')
    await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'hover'] })
    await evaluate('document.activeElement.blur()')
    assert.deepEqual(await evaluate(look), ['rgb(1, 2, 3)', true, true, false])
    const { computedStyle } = await send('CSS.getComputedStyleForNode', { nodeId })
    assert.deepEqual([computedStyle.length > 200, computedStyle.find(({ name }) => name === 'color')], [true, { name: 'color', value: 'rgb(1, 2, 3)' }])
    await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
    assert.deepEqual(await evaluate(look), [before[0], false, false, false])
  })

  await t.test('all of it comes at once', async () => {
    await run(`tabs()[0].linkedBrowser.fullZoom = 1.5`)
    const answer = await send('DOMSnapshot.captureSnapshot', { computedStyles: ['opacity', 'display', 'overlay'], includeDOMRects: true })
    const { documents, strings } = answer
    const textOf = at => (at < 0 ? '' : strings[at])
    const [page, ...inner] = documents.map(({ layout, nodes }) =>
      nodes.nodeName.map((name, at) => {
        const [first, id] = nodes.attributes[at]
        const drawn = layout.nodeIndex.indexOf(at)
        const shadow = nodes.shadowRootType.index.indexOf(at)
        const words = [
          nodes.parentIndex[at],
          textOf(name) + (textOf(first ?? -1) === 'id' ? `#${textOf(id)}` : ''),
          shadow >= 0 && `(${textOf(nodes.shadowRootType.value[shadow])})`,
          drawn >= 0 && layout.styles[drawn].map(textOf).join(),
        ]
        return words.filter(one => one !== false).join(' ').trim()
      }),
    )
    const PAGE_LIST = [
      '-1 #document', '0 html', '0 HTML 1,block,none', '2 HEAD', '3 TITLE', '4 #text', '3 STYLE', '6 #text', '2 BODY 1,block,none',
      '8 DIV#box 1,block,none', '9 #text 1,block,none', '9 B 1,inline,none', '11 #text 1,inline,none', '8 #text',
      '8 DIV#turned 1,block,none', '8 DIV#hidden', '15 #text', '8 INPUT#field 1,inline-block,none', '8 BUTTON#free 1,inline-block,none',
      '18 #text 1,inline-block,none', '8 FORM#form 1,block,none', '8 #text', '8 DIV#host 1,block,none',
      '22 P#within (closed) 1,block,none', '23 #text (closed) 1,block,none', '23 SLOT (closed)', '25 I 1,inline,none',
      '26 #text 1,inline,none', '8 TEMPLATE#form-of-one', '8 A#link 1,inline,none', '29 IMG#picture 1,block,none', '8 #text',
      '8 DIV#roll 1,block,none', '32 DIV#deep 1,block,none', '8 svg#drawing 1,inline,none', '34 rect 1,inline,none', '8 #comment',
      '8 P#far 1,block,none', '37 #text 1,block,none', '8 IFRAME#frame 1,block,none', '8 IFRAME#tilted 1,block,none', '8 SCRIPT',
      '41 #text',
    ]
    assert.deepEqual(page, PAGE_LIST)
    const INNER_LIST = [
      '-1 #document', '0 html', '0 HTML 1,block,none', '2 HEAD', '3 TITLE', '4 #text', '2 BODY 1,block,none', '6 BUTTON#in 1,block,none',
      '7 #text 1,block,none',
    ]
    assert.deepEqual(inner, [INNER_LIST, INNER_LIST])
    const [{ layout, nodes }] = documents
    assert.deepEqual(nodes.contentDocumentIndex, { index: [39, 40], value: [1, 2] })
    assert.deepEqual(nodes.inputValue, { index: [17], value: [strings.indexOf('v')] })
    assert.equal(nodes.backendNodeId[9], await numberOf('box'))
    // Places here are points of the screen, and this page is shown larger now.
    const boxAt = layout.nodeIndex.indexOf(9)
    near(layout.bounds[boxAt], [13, 23, 114, 64].map(one => one * 1.5))
    assert.deepEqual(layout.offsetRects[boxAt], [13, 23, 114, 64])
    near((await send('DOM.getContentQuads', { nodeId: await numberOf('box') })).quads, [[13, 23, 127, 23, 127, 87, 13, 87]])
    await run(`tabs()[0].linkedBrowser.fullZoom = 1`)
  })

  await t.test('screen readers hear the same as in Chrome', async () => {
    await go('spoken')
    const tree = await send('Accessibility.getFullAXTree')
    assert.deepEqual(spoken(tree), [
      'RootWebArea "Page spoken" focusable:true focused:true',
      '  banner',
      '    heading "Title" level:1',
      '      StaticText "Title"',
      '    navigation "Main"',
      '      list',
      '        listitem level:1',
      '          ListMarker "•"',
      '          link "Link one" focusable:true',
      '            StaticText "Link"',
      '            StaticText "one"',
      '        listitem level:1',
      '          ListMarker "•"',
      '          StaticText "no link"',
      '          list',
      '            listitem level:2',
      '              ListMarker "◦"',
      '              StaticText "below"',
      '  main',
      '    paragraph',
      '      StaticText "Some"',
      '      emphasis',
      '        StaticText "text"',
      '      StaticText "here"',
      '    LabelText',
      '      StaticText "Name"',
      '      textbox "Name" = typed editable:plaintext focusable:true invalid:false multiline:false readonly:false required:true settable:true',
      '    checkbox "Check" checked:true focusable:true invalid:false',
      '    textbox "Secret" = •••••• editable:plaintext focusable:true invalid:false multiline:false readonly:false required:false settable:true',
      '    button "Go" disabled:true invalid:false',
      '      StaticText "Go"',
      '    button "More" describedby:p expanded:true focusable:true invalid:false',
      '      StaticText "More"',
      '    combobox "Pick" = Two expanded:false focusable:true hasPopup:menu invalid:false',
      '      MenuListPopup',
      '        option "One" focusable:true selected:false',
      '        option "Two" focusable:true selected:true',
      '    image "A picture"',
      '    dialog "Some text here" modal:true',
      '      StaticText "In a box"',
      '    table',
      '      row',
      '        rowheader "H" readonly:false required:false',
      '          StaticText "H"',
      '        cell "C"',
      '          StaticText "C"',
      '    button "Div button" focusable:true pressed:mixed',
      '      StaticText "Div button"',
      '    progressbar = 3 valuemax:10 valuemin:0',
      '    slider "How" = 4 focusable:true invalid:false orientation:horizontal settable:true valuemax:10 valuemin:0',
      '    status atomic:true live:polite relevant:additions text',
      '      StaticText "Saved"',
      '    Iframe "A frame"',
      '  contentinfo',
      '    StaticText "End"',
    ])
    const { nodes } = tree
    assert.equal(new Set(nodes.map(({ nodeId }) => nodeId)).size, nodes.length)
    assert.ok(!JSON.stringify(nodes).includes('secret'))
    const link = nodes.find(({ role }) => role.value === 'link')
    assert.equal(link.properties.find(({ name }) => name === 'url').value.value, `${browser.web.url}two`)
    assert.equal(link.name.sources[0].type, 'contents')
    assert.equal((await send('DOM.describeNode', { backendNodeId: link.backendDOMNodeId })).node.nodeName, 'A')
  })

  await t.test('parts of that tree can be asked for alone', async () => {
    const inShort = ({ ignored, name, role }) => (ignored ? '(nothing)' : `${role.value} ${name.value}`.trim())
    const like = async (objectId, more) => (await send('Accessibility.queryAXTree', { objectId, ...more })).nodes.map(inShort)
    assert.deepEqual(await like(await handle('document'), { role: 'button' }), ['button Go', 'button More', 'button Div button'])
    assert.deepEqual(await like(await handle('document.body'), { accessibleName: 'More' }), ['button More', 'StaticText More'])
    assert.deepEqual(await like(await handle('document.querySelector("header")'), { role: 'listitem' }), ['listitem', 'listitem', 'listitem'])
    const part = async (expression, more) => (await send('Accessibility.getPartialAXTree', { objectId: await handle(expression), ...more })).nodes.map(inShort)
    assert.deepEqual(await part('document.querySelector("h1")'), ['heading Title', 'StaticText Title', 'banner', 'RootWebArea Page spoken'])
    assert.deepEqual(await part('document.querySelector("h1")', { fetchRelatives: false }), ['heading Title'])
    assert.deepEqual(await part('document.querySelector("title")', { fetchRelatives: false }), ['(nothing)'])
    await send('Accessibility.enable')
    assert.equal(inShort((await send('Accessibility.getRootAXNode')).node), 'RootWebArea Page spoken')
    assert.deepEqual(await refused('Accessibility.getFullAXTree', { frameId: 'x' }), no('Frame with the given frameId is not found.', -32602))
    const inFrame = (await nodeOf(await handle('document.querySelector("iframe")'))).frameId
    assert.deepEqual((await send('Accessibility.getFullAXTree', { frameId: inFrame })).nodes.map(inShort), ['RootWebArea', 'paragraph', 'StaticText inside'])
  })

  await t.test('no name in a page hides the rest of it', async () => {
    await go('names')
    const { root } = await send('DOM.getDocument', { depth: -1 })
    assert.deepEqual(short(root).at(-1).at(-1), ['BODY', ['CONSTRUCTOR', 'One'], ['BUTTON', 'Two'], ['FORM#form', 'INPUT']])
    assert.deepEqual(spoken(await send('Accessibility.getFullAXTree')), [
      'RootWebArea "Page names" focusable:true focused:true',
      '  generic focusable:true',
      '    StaticText "One"',
      '  button "Two" focusable:true invalid:false',
      '    StaticText "Two"',
      '  generic',
      '    textbox editable:plaintext focusable:true invalid:false multiline:false readonly:false required:false settable:true',
    ])
    const { documents: [{ nodes }], strings } = await send('DOMSnapshot.captureSnapshot', { computedStyles: [] })
    assert.deepEqual([strings.includes('CONSTRUCTOR'), nodes.contentDocumentIndex.index], [true, []])
    // In a drawing such a name is written as it is.
    const objectId = await handle('document.body.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "constructor"))')
    await send('DOM.setOuterHTML', { nodeId: (await nodeOf(objectId)).nodeId, outerHTML: '<i>Three</i>' })
    assert.equal(await evaluate('document.body.lastChild.outerHTML'), '<i>Three</i>')
  })

  await t.test('a new page says so, and its nodes are others', async () => {
    const old = (await nodeOf(await handle('document.body'))).backendNodeId
    await heard()
    await go('inner')
    const events = (await heard('Accessibility.loadComplete')).map(({ method, params }) => [method, params.root?.name.value].filter(Boolean).join(' '))
    assert.deepEqual(events, ['DOM.documentUpdated', 'DOM.documentUpdated', 'Accessibility.loadComplete Inner'])
    assert.deepEqual(await refused('DOM.describeNode', { backendNodeId: old }), no('No node found for given backend id'))
    assert.deepEqual(await refused('DOM.resolveNode', { backendNodeId: old }), no('Node with given id does not belong to the document'))
    assert.ok((await nodeOf(await handle('document.body'))).backendNodeId > old)
    await send('Accessibility.disable')
  })

  await t.test('whoever asks on the way to another page gets that one', async () => {
    const here = browser.web.url
    // The other one has another process, and a tab begins with an empty page there.
    const elsewhere = here.replace('127.0.0.1', 'localhost')
    for (const url of [`${elsewhere}large`, `${here}large`, `${elsewhere}large`, `${here}large`]) {
      const [{ documents, strings }, , { root }, { nodes }] = await Promise.all([
        send('DOMSnapshot.captureSnapshot', { computedStyles: [] }),
        send('Page.navigate', { url }),
        send('DOM.getDocument', { depth: 1 }),
        send('Accessibility.getFullAXTree', { depth: 0 }),
      ])
      assert.deepEqual([root.documentURL, nodes[0].name.value], [url, 'Page large'])
      assert.ok(['Inner', 'Page large'].includes(strings[documents[0].title]))
    }
  })

  await t.test('frames of other websites belong to the same tab', async () => {
    const here = browser.web.url
    const elsewhere = here.replace('127.0.0.1', 'localhost')
    await evaluate(`document.open(); document.write(${JSON.stringify(AROUND(here, elsewhere, `${browser.home}page.html`))}); document.close()`)
    const frames = async () => {
      const { frameTree } = await send('Page.getFrameTree')
      const all = ({ childFrames = [], frame }) => [frame, ...childFrames.flatMap(all)]
      return all(frameTree)
    }
    const areThere = async () => (await frames()).length === 6 && (await frames()).every(({ url }) => url !== 'about:blank')
    for (const end = Date.now() + 8000; Date.now() < end && !(await areThere()); ) await new Promise(resolve => setTimeout(resolve, 100))
    const [page, own, far, back, paper, foreign] = await frames()
    assert.deepEqual([far.url, back.url], [`${elsewhere}around?${here}`, `${here}inner`])
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const seen = everyOne(root)
    const frameNodes = seen.filter(({ nodeName }) => nodeName === 'IFRAME').map(one => [nameOf(one), Boolean(one.contentDocument)])
    // As in Chrome only what lives in the same process lies in this tree. The PDF and the page of an extension are closed.
    assert.deepEqual(frameNodes, [['IFRAME#near', true], ['IFRAME#far', false], ['IFRAME#paper', false], ['IFRAME#foreign', false]])

    const inWorldOf = async ({ id: frameId }) => {
      const { executionContextId: contextId } = await send('Page.createIsolatedWorld', { frameId, worldName: 'there' })
      const { result } = await send('Runtime.evaluate', { expression: 'document.getElementById("in")', contextId })
      return { contextId, node: await nodeOf(result.objectId) }
    }
    const [inFar, inBack] = [await inWorldOf(far), await inWorldOf(back)]
    const numbers = [...seen, inFar.node, inBack.node].map(({ backendNodeId }) => backendNodeId)
    assert.equal(new Set(numbers).size, numbers.length)
    // Every place counts from the corner of the page itself, through however many frames of however many websites.
    const quadOf = async ({ node: { backendNodeId } }) => (await send('DOM.getContentQuads', { backendNodeId })).quads[0]
    near(await quadOf(inFar), [327, 57, 377, 57, 377, 77, 327, 77])
    near(await quadOf(inBack), [527, 47, 527, 97, 507, 97, 507, 47])
    const { object } = await send('DOM.resolveNode', { backendNodeId: inFar.node.backendNodeId, executionContextId: inFar.contextId })
    assert.equal(object.description, 'button#in')
    assert.deepEqual(await refused('DOM.resolveNode', { backendNodeId: inFar.node.backendNodeId, executionContextId: inBack.contextId }), no('Node with given id does not belong to the document'))
    // A point there gives the frame, and the frame leads into it.
    const { backendNodeId, frameId } = await send('DOM.getNodeForLocation', { x: 340, y: 65 })
    const { node } = await send('DOM.describeNode', { backendNodeId })
    assert.deepEqual([nameOf(node), frameId, node.frameId], ['IFRAME#far', page.id, far.id])
    assert.equal((await send('DOM.getFrameOwner', { frameId: far.id })).backendNodeId, backendNodeId)
    const at = async (x, y) => {
      const { backendNodeId, frameId } = await send('DOM.getNodeForLocation', { x, y })
      return [nameOf((await send('DOM.describeNode', { backendNodeId })).node), frameId]
    }
    // The reader for the PDF lives in the process of this page, and is closed all the same.
    assert.deepEqual([await at(100, 400), await at(500, 360)], [['IFRAME#paper', page.id], ['IFRAME#foreign', page.id]])

    const { documents, strings } = await send('DOMSnapshot.captureSnapshot', { computedStyles: [] })
    assert.deepEqual(documents.map(one => strings[one.title]), ['Page around', 'Inner', 'Elsewhere', 'Inner'])
    assert.deepEqual(documents.map(one => one.nodes.contentDocumentIndex.value), [[1, 2], [], [3], []])
    const { nodes } = await send('Accessibility.getFullAXTree', { frameId: far.id })
    assert.deepEqual(nodes.map(({ name, role }) => `${role.value} ${name.value}`.trim()), ['RootWebArea Elsewhere', 'button Far', 'StaticText Far', 'Iframe'])
    for (const { id: frameId } of [paper, foreign]) assert.deepEqual(await refused('Accessibility.getFullAXTree', { frameId }), no('Not attached to an active page'))
    assert.ok(!JSON.stringify([root, documents, strings]).includes('Written words'))

    // Nobody waits for a frame that hangs. It has that process together with the other one of its website.
    await evaluate(`new Promise(resolve => {
      const frame = Object.assign(document.createElement('iframe'), { src: '${elsewhere}stuck', onload: () => setTimeout(resolve, 300) })
      document.body.append(frame)
    })`)
    const less = await send('DOMSnapshot.captureSnapshot', { computedStyles: [] })
    assert.deepEqual(less.documents.map(one => less.strings[one.title]), ['Page around', 'Inner', 'Inner'])
    assert.deepEqual(less.documents.map(one => one.nodes.contentDocumentIndex.value), [[1], [], []])
    // Where nothing is in a frame there is still its document.
    await evaluate('document.getElementById("near").contentDocument.documentElement.remove()')
    assert.deepEqual(await at(50, 50), ['#document', own.id])
  })

  await t.test('a page with many nodes gives each its own number', async () => {
    await go('large')
    const all = everyOne((await send('DOM.getDocument', { depth: -1 })).root)
    assert.ok(all.length > 5000)
    assert.equal(new Set(all.map(({ nodeId }) => nodeId)).size, all.length)
    // They stay the same, whoever asks.
    const { documents } = await send('DOMSnapshot.captureSnapshot', { computedStyles: [] })
    const known = new Set(all.map(({ nodeId }) => nodeId))
    assert.equal(documents[0].nodes.backendNodeId.filter(number => !known.has(number)).length, 0)
  })

  await t.test('it works in a page behind the others', async () => {
    await attach(1)
    const { nodes } = await send('Accessibility.getFullAXTree', {}, 1)
    const words = nodes.map(({ name, role }) => `${role.value} ${name.value}`.trim())
    assert.deepEqual(words, ['RootWebArea Page two', 'heading Hello', 'StaticText Hello', 'paragraph', 'StaticText Some words to find on this page two.'])
    const { root } = await send('DOM.getDocument', {}, 1)
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'h1' }, 1)
    const { quads } = await send('DOM.getContentQuads', { nodeId }, 1)
    assert.ok(quads[0][2] > quads[0][0] && quads[0][5] > quads[0][1])
    // The person has the keyboard all the time, but this page may believe that it has it too.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, 1)
    const said = `document.body.append(document.createElement('input'), document.createElement('button'))
      const said = []
      for (const type of ['focus', 'blur']) document.body.addEventListener(type, ({ target }) => said.push(\`\${type} \${target.localName}\`), true)
      said`
    const { objectId } = (await send('Runtime.evaluate', { expression: said }, 1)).result
    for (const selector of ['input', 'button']) await send('DOM.focus', await send('DOM.querySelector', { nodeId: root.nodeId, selector }, 1), 1)
    const { result } = await send('Runtime.callFunctionOn', { objectId, functionDeclaration: 'function () { return this.join() }' }, 1)
    assert.equal(result.value, 'focus input,blur input,focus button')
    await detach(1)
  })

  await t.test('a look that the extension holds and one of the keyboard do not take each other away', async () => {
    await attach(1)
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, 1)
    const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true }, 1)).result.value
    await evaluate('document.body.innerHTML = "<input id=one><input id=two>"')
    const { root } = await send('DOM.getDocument', {}, 1)
    await send('CSS.enable', {}, 1)
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#one' }, 1)
    const hold = forcedPseudoClasses => send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses }, 1)
    const looks = async () => evaluate('[...document.querySelectorAll(":focus")].map(({ id }) => id)')
    await hold(['focus'])
    // The page moves the keyboard over it.
    await evaluate('one.focus(); two.focus()')
    assert.deepEqual(await looks(), ['one', 'two'])
    await evaluate('one.focus()')
    await hold([])
    assert.deepEqual(await looks(), ['one'])
    await evaluate('two.focus()')
    assert.deepEqual(await looks(), ['two'])
    await detach(1)
  })

  await t.test('nothing is left when it ends', async () => {
    await go('')
    const free = await numberOf('free')
    await send('DOM.enable')
    await send('CSS.enable')
    await send('CSS.forcePseudoState', { nodeId: free, forcedPseudoClasses: ['focus'] })
    await send('Accessibility.getFullAXTree')
    /** Runs a function with all rights in the process of a page. */
    const inProcess = (look, at = 0) =>
      run(`const { messageManager: line } = tabs()[args[1]].linkedBrowser
        return new Promise(resolve => {
          const hear = ({ data }) => { line.removeMessageListener('left', hear); resolve(data) }
          line.addMessageListener('left', hear)
          line.loadFrameScript('data:,sendAsyncMessage("left", (' + encodeURIComponent(args[2]) + ')())', false)
        })`, at, String(look))
    const look = () => {
      const free = content.document.getElementById('free')
      let hasHalf = true
      try { content.windowGlobalChild.getActor('CustomDriven') } catch { hasHalf = false }
      return { isHeld: InspectorUtils.hasPseudoClassLock(free, ':focus'), hasHalf, isSpoken: Services.appinfo.accessibilityEnabled }
    }
    const isSpoken = () => Services.appinfo.accessibilityEnabled
    // The engine only cleans up when it has nothing else to do.
    const isQuiet = async at => {
      for (const end = Date.now() + 5000; Date.now() < end && (await inProcess(isSpoken, at)); ) await new Promise(resolve => setTimeout(resolve, 200))
      assert.equal(await inProcess(isSpoken, at), false)
    }
    assert.deepEqual(await inProcess(look), { isHeld: true, hasHalf: true, isSpoken: true })
    await detach()
    await isQuiet()
    assert.deepEqual(await inProcess(look), { isHeld: false, hasHalf: false, isSpoken: false })
    // The extension can also let go in the middle of an answer.
    await attach()
    const asked = ask('send', { tabId }, 'Accessibility.getFullAXTree')
    await detach()
    // Where the answer is quicker it was there before.
    assert.ok([undefined, 'Detached while handling command.'].includes((await asked).error))
    await isQuiet()
    // Or the tab goes to a page in another process. The page behind this one is still in the first.
    await attach()
    await send('Accessibility.getFullAXTree')
    assert.equal(await inProcess(isSpoken, 1), true)
    await send('Page.navigate', { url: browser.web.url.replace('127.0.0.1', 'localhost') })
    await isQuiet(1)
    await detach()
    // Whoever comes back with a number of before finds nothing, and not another node.
    await attach()
    assert.deepEqual(await refused('DOM.describeNode', { backendNodeId: free }), no('No node found for given backend id'))
    assert.ok((await send('DOM.getDocument')).root.nodeId > free)
    await detach()
  })

  // The last step, because the process goes on like that.
  await t.test('nobody gives a process numbers for ever', async () => {
    await attach()
    // As if somebody had taken it over: it always says that it has used up all of them.
    const lie = async () => {
      const { default: Document } = ChromeUtils.importESModule('resource://custom/driving/in-page/document.sys.mjs')
      Document.prototype.answer = async ({ open: [[page]] }) => ({ full: page })
    }
    await run(`Services.ppmm.loadProcessScript('data:application/javascript,' + encodeURIComponent(args[1]), false)`, `(${lie})()`)
    // From here on the page of the extension is the one that is asked.
    await ask('names')
    const code = `const late = new Promise(done => setTimeout(done, 5000, { error: '"nothing after five seconds"' }))
      return Promise.race([window.ask('worker', 'send', ...args), late])`
    const { error } = await browser.page(code, { tabId }, 'DOM.getDocument', {})
    assert.deepEqual(JSON.parse(error), no('Internal error', -32603))
    await detach()
  })

  assert.deepEqual(await complaints(browser), [])
})
