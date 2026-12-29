// chrome.debugger: pictures of a page and its measures, a page as a PDF, and pages that believe in another size, language, time or place. The
// answers were compared with those of a real Chromium.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { driver, skip } from './lib/driver.mjs'
import { stranger } from './lib/stranger.mjs'
import { complaints } from './lib/window.mjs'

/** What a page can find out about where it is. `early` is what its very first script has found. */
const FIND = `<script>
  window.find = () => ({
    size: [innerWidth, innerHeight], sharpness: devicePixelRatio,
    screen: [screen.width, screen.height, screen.orientation.type, screen.orientation.angle],
    agent: navigator.userAgent, platform: navigator.platform, language: navigator.language, number: (1234.5).toLocaleString(),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone, hours: new Date(2026, 0, 1).getTimezoneOffset() / -60,
    isDark: matchMedia('(prefers-color-scheme: dark)').matches, isCalm: matchMedia('(prefers-reduced-motion: reduce)').matches,
    isPaper: matchMedia('print').matches, isPlain: matchMedia('(forced-colors: active)').matches,
    isForFingers: matchMedia('(pointer: coarse)').matches,
  })
  window.early = find()
  onhashchange = () => alert('Hello')
</script>`
/** Squares of 100 pixels. Red says the column and green the row. Blue always stands at the lower right of what one sees. */
const SQUARES = `<!doctype html><title>Squares</title><style>
  body { margin: 0; width: 3000px; height: 4000px; position: relative }
  i { position: absolute; width: 100px; height: 100px }
  b { position: fixed; z-index: 1; right: 0; bottom: 0; width: 20px; height: 20px; background: #00f }
</style><b></b><script>
  for (let row = 0; row < 40; row++) for (let column = 0; column < 30; column++) {
    const one = document.body.appendChild(document.createElement('i'))
    one.style = 'left: ' + column * 100 + 'px; top: ' + row * 100 + 'px; background: rgb(' + column * 8 + ', ' + row * 6 + ', 0)'
  }
</script>`
const PAGES = {
  '/squares': SQUARES,
  '/find': `<!doctype html><meta name="viewport" content="width=device-width"><title>Find</title>${FIND}<p>Hello</p>`,
  '/colour': '<!doctype html><title>Colour</title><body style="background: rgb(80, 60, 0)">',
  '/still': '<!doctype html><title>Still</title><body style="margin: 0; overflow: hidden">',
  '/long': '<!doctype html><title>Long</title><style>body { margin: 0; height: 60000px; background: rgb(80, 60, 0) }</style>',
  '/around': '<!doctype html><title>Around</title><style>body { margin: 0 } iframe { border: 0; width: 200px; height: 200px }</style><iframe></iframe>',
  '/covered': `<!doctype html><title>Covered</title><style>
    body { margin: 0; height: 3000px } iframe { position: absolute; border: 0; width: 200px; height: 100px }
  </style><p>Open</p>`,
  '/holds': `<!doctype html><title>Holds</title><style>body { margin: 0 } iframe { border: 0; width: 100px; height: 300px }</style><p>Far</p>
    <script>document.body.appendChild(document.createElement('iframe')).src = location.hash.slice(1)</script>`,
  '/paper': `<!doctype html><title>Fish &amp; chips</title>${[1, 2, 3].map(part => `<p style="break-after: page">Part ${part}</p>`).join('')}`,
}

/** What the small website of the tests cannot do: it says which headers came, and it has a page that wants to be apart from all others. For such
 * a page the engine gives the tab another BrowsingContext. */
async function others(t) {
  const apart = { 'content-type': 'text/html', 'cross-origin-opener-policy': 'same-origin' }
  const server = http.createServer(({ headers, url }, response) => {
    if (url !== '/headers') return response.writeHead(200, apart).end(PAGES['/find'])
    response.writeHead(200, { 'access-control-allow-origin': '*' }).end(JSON.stringify([headers['user-agent'], headers['accept-language']]))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => (server.closeAllConnections(), new Promise(resolve => server.close(resolve))))
  return `http://127.0.0.1:${server.address().port}/`
}

/** A picture as { size, kind, places }: what colour it has there. Negative numbers count from its end. */
const LOOK = `
  const bytes = Uint8Array.fromBase64(args[1])
  const picture = await createImageBitmap(new Blob([bytes]))
  const { width, height } = picture
  const pen = new OffscreenCanvas(width, height).getContext('2d')
  pen.drawImage(picture, 0, 0)
  const name = ([red, green, blue, there]) => {
    if (!there) return 'nothing'
    if (blue > 200) return red > 200 ? 'white' : 'blue'
    return blue < 20 ? Math.round(red / 8) + '/' + Math.round(green / 6) : [red, green, blue].join()
  }
  return {
    size: [width, height],
    kind: { 137: 'png', 255: 'jpeg', 82: 'webp' }[bytes[0]],
    places: args[2].map(([x, y]) => name(pen.getImageData(x < 0 ? width + x : x, y < 0 ? height + y : y, 1, 1).data)),
  }`

/** What stands on the paper of a PDF, how large it is, and how many of them there are. */
function paper(base64) {
  const all = Buffer.from(base64, 'base64')
  const text = all.toString('latin1')
  const parts = [...text.matchAll(/(?<!end)stream\r?\n/g)].map(({ 0: { length }, index }) => {
    try {
      return inflateSync(all.subarray(index + length, text.indexOf('endstream', index))).toString('latin1')
    } catch {
      return ''
    }
  })
  const whole = [text, ...parts].join('\n')
  // The letters stand in brackets, now and then with the distance between two of them.
  const lettersOf = part => [...part.matchAll(/\[((?:\([^)]*\)|[-\d.])+)\]TJ|\(([^)]*)\)Tj/g)]
  const words = parts.flatMap(part => lettersOf(part).map(([, many, one]) => one ?? many.replace(/\)[-\d.]+\(|[()]/g, '')))
  const [, wide, tall] = /MediaBox\s*\[\s*0 0 (\d+) (\d+)/.exec(whole) ?? []
  return { size: [Number(wide), Number(tall)], sheets: whole.match(/\/Type\s*\/Page\b/g)?.length, words: words.join(' ') }
}

const no = (code, message) => ({ message: JSON.stringify({ code, message }) })

test('pictures, paper and other devices', { skip, timeout: 170_000 }, async t => {
  const elsewhere = await others(t)
  // The same screen and the same scroll bars on every computer.
  const settings = { 'layout.css.devPixelsPerPx': '1.5', 'widget.windows.overlay-scrollbars.enabled': true }
  const browser = await driver(t, { pages: PAGES, settings })
  const { ask, attach, detach, heard, inPage, run, send, start, tabs } = browser
  const { url } = browser.web
  const go = (where, which = 0) =>
    run(
      `const { linkedBrowser: page } = tabs()[args[2]]
       page.loadURI(Services.io.newURI(args[1]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
       await until(() => page.currentURI.spec === args[1] && !page.webProgress.isLoadingDocument)`,
      where.includes(':') ? where : url + where,
      which,
    )
  const look = ({ data }, ...places) => run(LOOK, data, places)
  const picture = async (params, ...places) => look(await send('Page.captureScreenshot', params), ...places)
  const find = () => inPage('return find()')
  /** How many points the page has in the window. */
  const place = (which = 0) =>
    run(
      `const { height, width } = getComputedStyle(tabs()[args[1]].linkedBrowser)
       return [width, height].map(one => Math.round(parseFloat(one) * devicePixelRatio))`,
      which,
    )
  const sharpness = await run('return devicePixelRatio')
  const until = test => inPage(`while (!(${test})) await new Promise(resolve => setTimeout(resolve, 10))`)
  /** As a person does it. The page hears of it a moment later, and has not quite this zoom, because the engine reckons in whole parts of a
   * pixel. Gives back the true one. */
  const zoomTo = async zoom => {
    await run('FullZoom.setZoom(args[1], gBrowser.selectedBrowser)', zoom)
    await until(`Math.abs(devicePixelRatio - ${zoom * sharpness}) < 0.05`)
    return (await inPage('return devicePixelRatio')) / sharpness
  }
  await attach()

  await t.test('a picture has all points of the window, and nothing of what is around the page', async () => {
    await go('squares')
    for (const wanted of [1, 1.25]) {
      const zoom = await zoomTo(wanted)
      const side = Math.floor(20 * zoom * sharpness)
      const seen = await picture({}, [0, 0], [-1, 0], [0, -1], [-1, -1], [1 - side, 1 - side], [-side - 2, -1])
      const [wide, tall] = await inPage('return [innerWidth, innerHeight].map(one => one * devicePixelRatio)')
      assert.deepEqual({ size: seen.size, kind: seen.kind }, { size: await place(), kind: 'png' })
      // Claude divides the size of the picture by the sharpness and takes that for the size of the page.
      assert.ok(Math.abs(seen.size[0] - wide) <= 1 && Math.abs(seen.size[1] - tall) <= 1)
      // The line around a page that is used, and whatever else lies over it, is not in the picture.
      const [column, row] = seen.size.map(one => Math.floor((one - 1) / (100 * zoom * sharpness)))
      assert.deepEqual(seen.places, ['0/0', `${column}/0`, `0/${row}`, 'blue', 'blue', `${column}/${row}`])
    }
  })

  await t.test('on a zoomed page a place counts in pixels of the window', async () => {
    const { zoom } = (await send('Page.getLayoutMetrics')).cssVisualViewport
    assert.ok(Math.abs(zoom - (await inPage('return devicePixelRatio')) / sharpness) < 0.0001)
    const side = Math.round(100 * zoom * sharpness)
    // It can begin and end in the middle of a point, so the outermost ones can belong to the next square.
    const clip = { x: 700 * zoom, y: 900 * zoom, width: 100 * zoom, height: 100 * zoom, scale: 1 }
    const square = await picture({ clip }, [1, 1], [-2, 1], [1, -2], [-2, -2])
    assert.deepEqual(square, { size: [side, side], kind: 'png', places: ['7/9', '7/9', '7/9', '7/9'] })
    await zoomTo(1)
  })

  await t.test('what is cut out has the size that extensions reckon with, and its place counts from the top of the page', async () => {
    await inPage('scrollTo(300, 400)')
    const { cssContentSize: all, cssVisualViewport: view } = await send('Page.getLayoutMetrics')
    // It can only scroll by whole points.
    const scrolled = await inPage('return [scrollX, scrollY]')
    assert.deepEqual([view.pageX, view.pageY, all], [...scrolled, { x: 0, y: 0, width: 3000, height: 4000 }])
    // ChatGPT wants one point for each pixel of the page.
    const clip = { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight, scale: 1 / sharpness }
    const seen = await picture({ format: 'jpeg', quality: 80, clip }, [5, 5], [105, 205], [-1, -1])
    assert.deepEqual(seen, { size: [view.clientWidth, view.clientHeight].map(Math.round), kind: 'jpeg', places: ['3/4', '4/6', 'blue'] })
    const whole = await picture({ captureBeyondViewport: true, clip: { ...all, scale: 1 / sharpness } }, [0, 0], [-1, -1], [1050, 2050])
    assert.deepEqual(whole, { size: [3000, 4000], kind: 'png', places: ['0/0', '29/39', '10/20'] })
    const without = await picture({ captureBeyondViewport: true }, [0, 0], [-1, -1])
    assert.deepEqual(without, { size: [3000, 4000].map(one => Math.round(one * sharpness)), kind: 'png', places: ['0/0', '29/39'] })
    // Nothing has moved for the person.
    assert.deepEqual(await inPage('return [scrollX, scrollY]'), scrolled)
  })

  await t.test('it is as good as somebody wants, and in the type that somebody wants', async () => {
    const kinds = [{ format: 'webp' }, { format: 'jpeg', quality: 100 }, { format: 'jpeg', quality: 1 }, { format: 'jpeg', quality: 500 }]
    const [webp, good, bad, wrong] = await Promise.all(kinds.map(params => send('Page.captureScreenshot', params)))
    assert.equal((await look(webp)).kind, 'webp')
    assert.ok(good.data.length > wrong.data.length && wrong.data.length > bad.data.length)
  })

  await t.test('what cannot be is said in the words of Chrome', async () => {
    const clip = { x: 0, y: 0, width: 10, height: 10, scale: 1 }
    for (const [params, code, words] of [
      [{ format: 'gif' }, -32602, 'Invalid image format'],
      [{ fromSurface: false }, -32000, 'Only screenshots from surface are allowed.'],
      [{ clip: { ...clip, width: 0 } }, -32000, 'Cannot take screenshot with 0 width.'],
      [{ clip: { ...clip, height: 0 } }, -32000, 'Cannot take screenshot with 0 height.'],
      [{ clip: { ...clip, height: -5 } }, -32602, 'Clip width, height, and scale must be positive'],
      [{ clip: { ...clip, width: 200_000 } }, -32602, 'Screenshot clip dimensions are too large'],
    ])
      await assert.rejects(send('Page.captureScreenshot', params), no(code, words))
    const { scale, ...without } = clip
    const data = 'Failed to deserialize params.clip.scale - BINDINGS: mandatory field missing at position 8'
    const message = JSON.stringify({ code: -32602, data, message: 'Invalid parameters' })
    await assert.rejects(send('Page.captureScreenshot', { clip: without }), { message })
  })

  await t.test('a page behind others and in a minimised window is seen as well, and nothing comes to the front', async () => {
    await attach(1)
    await go('squares', 1)
    const seen = async () => look(await send('Page.captureScreenshot', {}, 1), [0, 0], [-1, -1])
    const all = { size: await place(1), kind: 'png', places: ['0/0', 'blue'] }
    assert.deepEqual(await seen(), all)
    await run('window.minimize(); await until(() => windowState === STATE_MINIMIZED)')
    assert.deepEqual(await seen(), all)
    assert.deepEqual(await run('return [windowState === STATE_MINIMIZED, tabs().indexOf(gBrowser.selectedTab)]'), [true, 0])
    await run('window.restore(); await until(() => windowState !== STATE_MINIMIZED)')
    await detach(1)
  })

  await t.test('several at once, and the next page when this one leaves in the middle', async () => {
    const many = await ask('sendAll', { tabId: tabs[0] }, Array(6).fill(['Page.captureScreenshot', { format: 'jpeg' }]))
    assert.equal(new Set(many.map(({ value }) => value.data)).size, 1)
    await go('long')
    const all = { captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1000, height: 60_000, scale: 0.5 / sharpness } }
    const asked = await start('send', { tabId: tabs[0] }, 'Page.captureScreenshot', all)
    await go('squares')
    const { value } = await asked()
    const { places, size } = await look(value, [0, 0])
    assert.deepEqual(size, [500, 30_000])
    assert.ok(['10/10', '0/0'].includes(places[0]))
  })

  await t.test('a frame of another website is in it too', async () => {
    await go('around')
    await inPage(
      `const frame = document.querySelector('iframe')
       await new Promise(resolve => { frame.onload = resolve; frame.src = args[0] })`,
      `${url.replace('127.0.0.1', 'localhost')}colour`,
    )
    assert.deepEqual((await picture({}, [50, 50], [-1, -1])).places, ['10/10', 'white'])
  })

  await t.test('one plain colour lies over a frame of another extension, and on paper it is not there', async () => {
    const { address, remove } = await stranger(browser, '<!doctype html><title>Secret</title><body style="background: #00f">Secret')
    /** How much of it can be seen, and what lies at these places. */
    const seen = async (params, ...places) => {
      const { data } = await send('Page.captureScreenshot', params)
      const count = await run(
        `const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(args[1])]))
         const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')
         pen.drawImage(picture, 0, 0)
         const { data } = pen.getImageData(0, 0, picture.width, picture.height)
         let count = 0
         for (let at = 0; at < data.length; at += 4) if (data[at + 2] > data[at] + 40) count++
         return count`,
        data,
      )
      return [count, ...(await look({ data }, ...places.map(place => place.map(one => Math.round(one * sharpness))))).places]
    }
    const add = (style, src) =>
      inPage(
        `const frame = document.createElement('iframe')
         Object.assign(frame, { style: args[0], src: args[1] })
         const loaded = new Promise(done => (frame.onload = done))
         document.body.append(frame)
         await loaded`,
        style,
        src,
      )
    const addScript = text => inPage(`document.head.append(Object.assign(document.createElement('script'), { text: args[0] }))`, text)
    const grey = '128,128,128'
    await go('covered')
    await add('left: 100px; top: 100px', address)
    await add('left: 100px; top: 1000px; transform: rotate(30deg)', address)
    // One in a frame of another website, which shows only a part of it.
    await add('left: 400px; top: 100px', `${url.replace('127.0.0.1', 'localhost')}holds#${address}`)
    // Nobody sees this one, so nothing is covered because of it.
    await add('left: 0; top: 0; width: 100%; height: 100%; visibility: hidden', address)
    await run(`const { browsingContext: top } = gBrowser.selectedBrowser
      const isThere = ({ currentWindowGlobal: page }) => page?.documentURI.spec === args[1] && page.isInitialDocument === false
      await until(() => top.getAllBrowsingContextsInSubtree().filter(isThere).length === 4)`, address)
    assert.deepEqual(await seen({}, [200, 150], [50, 50], [450, 180], [450, 250]), [0, grey, 'white', grey, 'white'])
    await inPage('scrollTo(0, 70)')
    assert.deepEqual(await seen({}, [200, 80], [200, 180]), [0, grey, 'white'])
    const clip = { x: 100, y: 900, width: 300, height: 300, scale: 1 }
    assert.deepEqual(await seen({ captureBeyondViewport: true, clip }, [100, 150], [290, 290]), [0, grey, 'white'])
    assert.deepEqual(await seen({ captureBeyondViewport: true }, [200, 150], [200, 1050]), [0, grey, grey])

    const print = async () => paper((await send('Page.printToPDF', { printBackground: true })).data).words
    const PAGE = `
      window.noticed = []
      new MutationObserver(list => noticed.push(...list.map(({ type }) => type))).observe(document, { attributes: true, childList: true, subtree: true })
      for (const name of ['beforeprint', 'afterprint']) addEventListener(name, () => noticed.push(name, getComputedStyle(document.querySelector('iframe')).visibility))`
    await addScript(PAGE)
    await inPage('noticed.length = 0')
    const words = await print()
    assert.deepEqual(['Open', 'Far', 'Secret'].map(word => words.includes(word)), [true, true, false])
    // The page has heard that it is printed, and that is all.
    assert.deepEqual(await inPage('return noticed.splice(0)'), ['beforeprint', 'visible', 'afterprint', 'visible'])
    await send('Emulation.setEmulatedMedia', { media: 'print' })
    assert.equal(await inPage(`return getComputedStyle(document.querySelector('iframe')).visibility`), 'visible')
    await send('Emulation.setEmulatedMedia')
    // A page that changes for the paper could make somebody hide another frame in the place of this one. Then there is no paper at all.
    await addScript("matchMedia('print').onchange = () => document.body.prepend(document.createElement('p'))")
    await assert.rejects(send('Page.printToPDF'), no(-32000, 'Printing failed'))
    await remove()
  })

  await t.test('under a page without a colour lies white, or whatever somebody wants, or nothing', async () => {
    await go('still')
    const under = (...places) => picture({}, [100, 100], ...places).then(({ places: [one] }) => one)
    assert.equal(await under(), 'white')
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    assert.equal(await under(), 'nothing')
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 255 } })
    assert.equal(await under(), 'blue')
    await go('colour')
    assert.equal(await under(), '10/10')
    await send('Emulation.setDefaultBackgroundColorOverride')
    await go('still')
    assert.equal(await under(), 'white')
    assert.equal(await run(`return gBrowser.selectedBrowser.hasAttribute('transparent')`), false)
  })

  await t.test('what the process of a page says of its size is not simply believed', async () => {
    await go('colour')
    const says = seen =>
      run(
        `const { currentWindowGlobal: page } = gBrowser.selectedBrowser.browsingContext
         const how = { sandboxName: 'system', newSandbox: true, timeout: 5000, filename: 'test', line: 0 }
         await page.getActor('MarionetteCommands').executeScript(args[1], [args[2]], how)`,
        `const { prototype } = ChromeUtils.importESModule('resource://custom/driving/in-page/page.sys.mjs').default
         const honest = (prototype.honest ??= prototype.measures)
         const seen = JSON.parse(arguments[0])
         prototype.measures = seen ? function () { return { ...honest.call(this), seen } } : honest`,
        JSON.stringify(seen),
      )
    const seen = { pageX: 0, pageY: 0, offsetX: 0, offsetY: 0, width: 100, height: 1e12, scale: 2 }
    await says(seen)
    assert.deepEqual(await picture({}, [5, 5]), { size: await place(), kind: 'png', places: ['10/10'] })
    await says({ ...seen, scale: 20 })
    await assert.rejects(send('Page.captureScreenshot'), no(-32000, 'Unable to capture screenshot'))
    await says(null)
    assert.deepEqual((await picture()).size, await place())
  })

  await t.test('the measures of a page', async () => {
    await go('squares')
    await inPage('scrollTo(30, 40)')
    const { contentSize, cssContentSize, cssLayoutViewport, cssVisualViewport, layoutViewport, visualViewport } = await send('Page.getLayoutMetrics')
    const [wide, tall, left, top] = await inPage('const { height, pageLeft, pageTop, width } = visualViewport; return [width, height, pageLeft, pageTop]')
    assert.deepEqual(cssVisualViewport, { offsetX: 0, offsetY: 0, pageX: left, pageY: top, clientWidth: wide, clientHeight: tall, scale: 1, zoom: 1 })
    // Only the pixels that are seen entirely.
    const { clientHeight, clientWidth, pageX, pageY } = cssLayoutViewport
    assert.deepEqual([pageX, pageY], [left, top].map(one => Math.ceil(one - 0.001)))
    assert.deepEqual([pageX + clientWidth, pageY + clientHeight], [left + wide, top + tall].map(one => Math.floor(one + 0.001)))
    assert.deepEqual(cssContentSize, { x: 0, y: 0, width: 3000, height: 4000 })
    // The old ones count in points.
    assert.deepEqual(contentSize, { x: 0, y: 0, width: Math.floor(3000 * sharpness + 0.001), height: Math.floor(4000 * sharpness + 0.001) })
    const inPoints = [left, top, wide].map(one => Math.round(one * sharpness))
    assert.deepEqual([layoutViewport.pageX, layoutViewport.pageY, layoutViewport.clientWidth], inPoints)
    assert.equal(visualViewport.clientWidth, layoutViewport.clientWidth)
  })

  await t.test('one picture after the other: the first at once, the next only when something is different', async () => {
    await go('still')
    await heard()
    const begun = Date.now() / 1000
    await send('Page.startScreencast', { format: 'jpeg', maxWidth: 400, maxHeight: 4000 })
    const [visible, { method, params }] = await heard('Page.screencastFrame')
    assert.deepEqual([visible.method, visible.params, method], ['Page.screencastVisibilityChanged', { visible: true }, 'Page.screencastFrame'])
    assert.ok(params.metadata.timestamp >= begun)
    const [wide, tall] = await place()
    assert.deepEqual((await look(params)).size, [400, Math.round((400 / wide) * tall)])
    await assert.rejects(send('Page.startScreencast'), no(-32000, 'Screencast is already active'))
    // Nothing happens, so nothing comes. Then there are no more than three without an answer.
    const paint = colour => inPage('document.body.style.background = args[0]', colour)
    const numbers = async ms => (await heard('Page.screencastFrame', ms)).map(one => one.params.sessionId)
    const { sessionId } = params
    assert.deepEqual(await numbers(400), [])
    for (const [colour, comes] of [['red', [sessionId]], ['lime', [sessionId]], ['blue', []]]) {
      await paint(colour)
      assert.deepEqual(await numbers(comes.length ? 5000 : 400), comes)
    }
    await send('Page.screencastFrameAck', { sessionId })
    assert.deepEqual(await numbers(), [sessionId])
    // Behind another page it stops, and it goes on when the page comes back.
    await run('gBrowser.selectedTab = tabs()[1]')
    assert.deepEqual((await heard('Page.screencastVisibilityChanged')).map(one => one.params), [{ visible: false }])
    await send('Page.screencastFrameAck', { sessionId })
    await run('gBrowser.selectedTab = tabs()[0]')
    assert.deepEqual((await heard('Page.screencastFrame')).map(one => one.params.visible ?? one.params.sessionId), [true, sessionId])
    await send('Page.stopScreencast')
    await paint('red')
    assert.deepEqual(await numbers(300), [])
    await send('Page.startScreencast', { format: 'jpeg', maxWidth: 16, maxHeight: 16, quality: 1 })
    const small = (await heard('Page.screencastFrame')).at(-1).params
    assert.equal(small.sessionId, sessionId + 1)
    assert.ok(Math.max(...(await look(small)).size) === 16)
    await send('Page.stopScreencast')
  })

  await t.test('another size is there for the next page before its first script, and gone at the end', async () => {
    await go('find')
    const { early: _, ...before } = { ...(await find()) }
    await send('Emulation.setDeviceMetricsOverride', { width: 500, height: 400, deviceScaleFactor: 1, mobile: false })
    const { screen, sharpness: points, size } = await find()
    assert.deepEqual({ points, screen, size }, { points: 1, screen: before.screen, size: [500, 400] })
    await go('find?next')
    assert.deepEqual(await inPage('return [early.size, early.sharpness]'), [[500, 400], 1])
    assert.deepEqual((await picture()).size, [500, 400])
    assert.deepEqual((await picture({ clip: { x: 0, y: 0, width: 100, height: 50, scale: 2 } })).size, [200, 100])
    const large = { screenWidth: 1000, screenHeight: 900, screenOrientation: { type: 'landscapeSecondary', angle: 180 } }
    await send('Emulation.setDeviceMetricsOverride', { width: 0, height: 300, deviceScaleFactor: 0, mobile: false, ...large })
    const other = await find()
    assert.deepEqual([other.size, other.sharpness, other.screen], [[before.size[0], 300], sharpness, [1000, 900, 'landscape-secondary', 180]])
    await send('Emulation.clearDeviceMetricsOverride')
    assert.deepEqual(await find(), before)
    const wrong = send('Emulation.setDeviceMetricsOverride', { width: -1, height: 1, deviceScaleFactor: 1, mobile: false })
    await assert.rejects(wrong, no(-32602, 'Width and height values must be positive, not greater than 10000000'))
  })

  await t.test('it never lies over the panel beside it', async () => {
    const look = () =>
      run(`const side = $('#sidebar-box'), { left, top, width, height } = side.getBoundingClientRect()
           return [0.1, 0.5, 0.9].map(part => side.contains(document.elementFromPoint(left + width * part, top + height / 2)))`)
    const wide = await inPage('return innerWidth')
    await run(
      `Services.prefs.setBoolPref('sidebar.position_start', false)
       await SidebarController.show('viewBookmarksSidebar')
       await until(() => $('#sidebar-box').getBoundingClientRect().width > 50)`,
    )
    assert.deepEqual(await look(), [true, true, true])
    await send('Emulation.setDeviceMetricsOverride', { width: 3000, height: 700, deviceScaleFactor: 1, mobile: false })
    assert.deepEqual([(await find()).size[0], ...(await look())], [3000, true, true, true])
    await send('Emulation.clearDeviceMetricsOverride')
    await run(`SidebarController.hide(); Services.prefs.clearUserPref('sidebar.position_start')`)
    // The panel moves away, and on a slow computer the page would still be narrow in the next step.
    await until(`innerWidth === ${wide}`)
  })

  await t.test('a page can be on a phone, and the zoom of the person comes back afterwards', async () => {
    const zoom = await zoomTo(1.25)
    const before = await find()
    const phone = { width: 390, height: 700, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } }
    await send('Emulation.setDeviceMetricsOverride', phone)
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
    await go('find?phone')
    const { isForFingers, screen, sharpness: points, size } = await inPage('return early')
    assert.deepEqual([isForFingers, points, screen, size], [true, 2, [390, 700, 'portrait-primary', 0], [390, 700]])
    assert.deepEqual(await inPage(`return ['ontouchstart' in window, navigator.maxTouchPoints]`), [true, 3])
    // Without a word about its size a page is laid out as for a desktop and then made smaller.
    await go('still')
    assert.equal(await inPage('return innerWidth'), 980)
    assert.deepEqual((await picture()).size, [780, 1400])
    await go('find')
    await send('Emulation.setTouchEmulationEnabled', { enabled: false })
    // Nobody has to wait for the answer: what comes right behind it finds the page in its new size.
    const screenOrientation = { type: 'landscapeSecondary', angle: 180 }
    const [, { value: soon }] = await ask('sendAll', { tabId: tabs[0] }, [
      ['Emulation.setDeviceMetricsOverride', { ...phone, mobile: false, width: 800, height: 600, screenOrientation }],
      ['Runtime.evaluate', { expression: 'innerWidth + " " + innerHeight' }],
    ])
    const size800 = [800, 600].map(one => Math.round(one / zoom))
    assert.equal(soon.result.value, size800.join(' '))
    const desktop = await find()
    assert.deepEqual([desktop.size, desktop.screen.slice(2)], [size800, ['landscape-secondary', 180]])
    assert.ok(Math.abs(desktop.sharpness - 2 * zoom) < 0.0001)
    await send('Emulation.clearDeviceMetricsOverride')
    assert.deepEqual(await find(), before)
    await zoomTo(1)
  })

  await t.test('a large page stays in its small window, and its questions stand where one sees them', async () => {
    const [wide, tall] = await inPage('return [innerWidth, innerHeight]')
    await run(`tabs()[0].querySelector('.tab-window').click(); await until(() => shape(tabs()[0]) === 'window')`)
    const frame = () =>
      run(`const { height, left, top, width } = box(gBrowser.selectedBrowser.closest('.browserContainer'))
           return { height, left, top, width }`)
    const before = await frame()
    await send('Emulation.setDeviceMetricsOverride', { width: 2500, height: 2000, deviceScaleFactor: 0, mobile: false })
    assert.deepEqual(await frame(), before)
    // All of it at once, because Marionette closes such a window with its next step.
    const [x, y] = await run(
      `const page = gBrowser.selectedBrowser
       const address = Services.io.newURI(page.currentURI.specIgnoringRef + '#ask')
       page.browsingContext.loadURI(address, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
       const open = () => gBrowser.getTabDialogBox(page).getContentDialogManager().dialogs
       const ui = await until(() => open()[0]?.frameContentWindow?.Dialog?.ui)
       const at = await until(() => box(open()[0]._frame).height && middle(open()[0]._frame))
       ui.button0.click()
       await until(() => !open().length)
       return at`,
    )
    assert.ok(Math.abs(x - before.left - before.width / 2) < 2 && Math.abs(y - before.top - before.height / 2) < 2)
    await send('Emulation.clearDeviceMetricsOverride')
    await run(`tabs()[0].querySelector('.tab-window').click(); await until(() => shape(tabs()[0]) === 'full')`)
    // It grows for a moment.
    await until(`innerWidth === ${wide} && innerHeight === ${tall}`)
  })

  await t.test('who asks, in which language and at what time', async () => {
    const headers = () => inPage('return (await fetch(args[0])).json()', `${elsewhere}headers`)
    const [before, usual] = [await find(), await headers()]
    await send('Emulation.setUserAgentOverride', { userAgent: 'Thing/1', platform: 'Thing', acceptLanguage: 'de-DE,de;q=0.9' })
    await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' })
    await go('find?next')
    const { agent, hours, language, number, platform, zone } = await inPage('return early')
    assert.deepEqual([agent, platform, language, number, zone, hours], ['Thing/1', 'Thing', 'de-DE', '1.234,5', 'Asia/Tokyo', 9])
    assert.deepEqual(await headers(), ['Thing/1', 'de-DE'])
    await send('Emulation.setLocaleOverride', { locale: 'fr_FR' })
    assert.equal(await inPage('return new Date(2026, 11, 25).toLocaleDateString(undefined, { weekday: "long" })'), 'vendredi')
    await send('Emulation.setTimezoneOverride', { timezoneId: '+05:30' })
    assert.equal((await find()).hours, 5.5)
    await assert.rejects(send('Emulation.setTimezoneOverride', { timezoneId: 'Moon/Base' }), no(-32602, 'Invalid timezone id'))
    await assert.rejects(send('Emulation.setTimezoneOverride', { timezoneId: 'asia/tokyo' }), no(-32602, 'Invalid timezone id'))
    await assert.rejects(send('Emulation.setLocaleOverride', { locale: 'not a language' }), no(-32000, 'Invalid locale name'))
    await assert.rejects(send('Emulation.setUserAgentOverride', { userAgent: 'a\nb' }), no(-32602, 'Invalid characters found in userAgent'))
    await send('Emulation.setUserAgentOverride', { userAgent: '' })
    await send('Emulation.setLocaleOverride')
    await send('Emulation.setTimezoneOverride', { timezoneId: '' })
    assert.deepEqual([await find(), await headers()], [before, usual])
  })

  await t.test('where the computer is', async () => {
    // The person has said yes to the page, and nobody asks Windows where this computer really is.
    for (const name of ['geo.prompt.testing', 'geo.prompt.testing.allow']) await run('Services.prefs.setBoolPref(args[1], true)', name)
    const where = () =>
      inPage(
        `const { coords } = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject))
         return [coords.latitude, coords.longitude, coords.accuracy, coords.altitude]`,
      )
    await send('Emulation.setGeolocationOverride', { latitude: 48.86, longitude: 2.35, accuracy: 5 })
    assert.deepEqual(await where(), [48.86, 2.35, 5, null])
    await go('find?there')
    assert.deepEqual(await where(), [48.86, 2.35, 5, null])
    await send('Emulation.clearGeolocationOverride')
    await send('Emulation.setGeolocationOverride', { latitude: 1, longitude: 2, accuracy: 3, altitude: 4 })
    assert.deepEqual(await where(), [1, 2, 3, 4])
    await send('Emulation.clearGeolocationOverride')
  })

  await t.test('how a page looks for somebody else', async () => {
    const of = ({ isCalm, isDark, isPaper, isPlain }) => ({ isCalm, isDark, isPaper, isPlain })
    const before = of(await find())
    const features = (scheme, motion) => [
      { name: 'prefers-color-scheme', value: scheme },
      { name: 'prefers-reduced-motion', value: motion },
    ]
    await send('Emulation.setEmulatedMedia', { features: features('light', 'no-preference') })
    assert.deepEqual(of(await find()), { isCalm: false, isDark: false, isPaper: false, isPlain: false })
    await send('Emulation.setEmulatedMedia', { features: features('dark', 'reduce') })
    await go('find?dark')
    assert.deepEqual(of(await inPage('return early')), { isCalm: true, isDark: true, isPaper: false, isPlain: false })
    await send('Emulation.setEmulatedMedia', { media: 'print', features: [{ name: 'forced-colors', value: 'active' }] })
    const { isPaper, isPlain } = await find()
    assert.deepEqual({ isPaper, isPlain }, { isPaper: true, isPlain: true })
    // Playwright always names all of these, also the one that the engine cannot change.
    const rest = ['forced-colors none', 'prefers-contrast no-preference'].map(one => one.split(' ')).map(([name, value]) => ({ name, value }))
    await send('Emulation.setEmulatedMedia', { media: '', features: [...features('dark', 'no-preference'), ...rest] })
    assert.deepEqual(of(await find()), { isCalm: false, isDark: true, isPaper: false, isPlain: false })
    await send('Emulation.setEmulatedMedia')
    assert.deepEqual(of(await find()), before)
  })

  await t.test('a page that wants to be apart from all others gets all of it before its first script', async () => {
    const context = () => run('return gBrowser.selectedBrowser.browsingContext.id')
    const before = await context()
    const size = { width: 390, height: 700, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'portraitSecondary', angle: 180 } }
    await send('Emulation.setDeviceMetricsOverride', size)
    await send('Emulation.setTouchEmulationEnabled', { enabled: true })
    await send('Emulation.setUserAgentOverride', { userAgent: 'Apart/1', platform: 'Apart', acceptLanguage: 'nl' })
    await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
    await go(elsewhere)
    assert.notEqual(await context(), before)
    const { agent, hours, isDark, isForFingers, language, platform, screen, sharpness: points, size: found } = await inPage('return early')
    assert.deepEqual([agent, platform, language, hours, isDark], ['Apart/1', 'Apart', 'nl', 9, false])
    assert.deepEqual([found, points, screen, isForFingers], [[390, 700], 2, [390, 700, 'portrait-secondary', 180], true])
    await send('Emulation.clearDeviceMetricsOverride')
    await send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await send('Emulation.setUserAgentOverride', { userAgent: '' })
    await send('Emulation.setTimezoneOverride', { timezoneId: '' })
    await send('Emulation.setEmulatedMedia')
    await go('find')
  })

  await t.test('a page without its scripts', async () => {
    await send('Emulation.setScriptExecutionDisabled', { value: true })
    await go('squares')
    assert.deepEqual((await picture({}, [5, 5])).places, ['white'])
    await send('Emulation.setScriptExecutionDisabled', { value: false })
    await go('find')
    assert.equal(await inPage('return typeof early'), 'object')
    // A window that the page opens meanwhile belongs to the person, and they would never learn why nothing works there.
    await send('Emulation.setScriptExecutionDisabled', { value: true })
    const canRun = await run(
      `const { browsingContext } = gBrowser.selectedBrowser
       const how = { sandboxName: 'system', newSandbox: true, timeout: 5000, filename: 'test', line: 0 }
       await browsingContext.currentWindowGlobal.getActor('MarionetteCommands').executeScript(args[1], [], how)
       const tab = await until(() => tabs().find(one => one.linkedBrowser.currentURI.spec.endsWith('?opened')))
       const { allowJavascript } = tab.linkedBrowser.browsingContext
       gBrowser.removeTab(tab)
       gBrowser.selectedTab = tabs()[0]
       return allowJavascript`,
      `document.notifyUserGestureActivation()
       const link = Object.assign(document.createElement('a'), { target: '_blank', rel: 'opener', href: 'find?opened' })
       document.body.append(link)
       link.click()`,
    )
    assert.equal(canRun, true)
    await send('Emulation.setScriptExecutionDisabled', { value: false })
  })

  await t.test('what this engine cannot do it does not promise', async () => {
    for (const [method, params, words] of [
      ['Emulation.setCPUThrottlingRate', { rate: 4 }, 'CPU throttling cannot be emulated'],
      ['Emulation.setEmulatedVisionDeficiency', { type: 'achromatopsia' }, 'Vision deficiencies cannot be emulated'],
      ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] }, 'Unsupported media feature: prefers-contrast'],
      ['Emulation.setGeolocationOverride', {}, 'Position unavailable cannot be emulated'],
      ['Emulation.setGeolocationOverride', { latitude: 200, longitude: 0, accuracy: 1 }, 'Invalid geolocation'],
    ])
      await assert.rejects(send(method, params), no(-32000, words))
    for (const [method, params] of [
      ['Emulation.setCPUThrottlingRate', { rate: 1 }],
      ['Emulation.setEmulatedVisionDeficiency', { type: 'none' }],
      ['Emulation.setIdleOverride', { isUserActive: true, isScreenUnlocked: true }],
      ['Emulation.clearIdleOverride'],
      ['Audits.enable'],
      ['Audits.disable'],
    ])
      assert.deepEqual(await send(method, params), {})
  })

  await t.test('its speed, as far as it is known', async () => {
    assert.deepEqual(await send('Performance.getMetrics'), { metrics: [] })
    await send('Performance.enable')
    const { metrics } = await send('Performance.getMetrics')
    const { Documents, Frames, ProcessTime, Timestamp } = Object.fromEntries(metrics.map(({ name, value }) => [name, value]))
    assert.deepEqual([Documents, Frames, ProcessTime > 0, Timestamp > 0], [1, 1, true, true])
    await send('Performance.disable')
    assert.deepEqual(await send('Performance.getMetrics'), { metrics: [] })
  })

  await t.test('a page as a PDF', async () => {
    await go('paper')
    const print = async params => paper((await send('Page.printToPDF', params)).data)
    assert.deepEqual(await print({ pageRanges: '2' }), { size: [612, 792], sheets: 1, words: 'Part 2' })
    const footerTemplate = '<p style="text-align: center">AT&amp;T <span class="pageNumber"></span></p>'
    const across = { landscape: true, paperWidth: 5, paperHeight: 7 }
    const { size, sheets, words } = await print({ ...across, pageRanges: '1, 3-', displayHeaderFooter: true, footerTemplate })
    assert.deepEqual([size, sheets], [[504, 360], 2])
    // Above stand the time and the title, as nobody has said anything else.
    assert.match(words, /^Part 1 .*\d:\d\d.* Fish & chips AT&T 1 Part 3 .*\d:\d\d.* Fish & chips AT&T 3$/)
    for (const [params, code, message] of [
      [{ scale: 3 }, -32602, 'scale is outside of [0.1 - 2] range'],
      [{ paperWidth: 0 }, -32602, 'paper width is zero or negative'],
      [{ marginTop: -1 }, -32602, 'top margin is negative'],
      [{ marginLeft: 5, marginRight: 5 }, -32602, 'invalid print parameters: content area is empty'],
      [{ pageRanges: 'a-b' }, -32000, 'Page range syntax error'],
      [{ pageRanges: '5-2' }, -32000, 'Page range is invalid (start > end)'],
    ])
      await assert.rejects(send('Page.printToPDF', params), no(code, message))
  })

  await t.test('a PDF that is too long for one answer comes in pieces', async () => {
    await go('paper')
    const { data, stream } = await send('Page.printToPDF', { transferMode: 'ReturnAsStream' })
    assert.equal(data, '')
    const pieces = []
    for (let isLast = false; !isLast; ) {
      const piece = await send('IO.read', { handle: stream, size: 1000 })
      assert.equal(piece.base64Encoded, true)
      pieces.push(Buffer.from(piece.data, 'base64'))
      isLast = piece.eof
    }
    assert.ok(pieces.length > 1 && pieces.slice(0, -1).every(({ length }) => length === 1000))
    assert.equal(paper(Buffer.concat(pieces).toString('base64')).words, 'Part 1 Part 2 Part 3')
    // Somebody can also begin anywhere.
    const part = await send('IO.read', { handle: stream, offset: 1, size: 3 })
    assert.equal(Buffer.from(part.data, 'base64').toString(), 'PDF')
    assert.deepEqual(await send('IO.close', { handle: stream }), {})
    for (const method of ['IO.read', 'IO.close']) await assert.rejects(send(method, { handle: stream }), no(-32602, 'Invalid stream handle'))
  })

  await t.test('it can end in the middle', async () => {
    const printed = await start('send', { tabId: tabs[0] }, 'Page.printToPDF')
    const seen = await start('send', { tabId: tabs[0] }, 'Page.captureScreenshot')
    await seen()
    await detach()
    assert.deepEqual(await printed(), { error: 'Detached while handling command.' })
    await attach()
  })

  await t.test('a page that did not arrive can be looked at', async () => {
    await go('http://127.0.0.1:1/')
    assert.deepEqual((await picture()).size, await place())
    assert.deepEqual((await picture({ captureBeyondViewport: true })).size, await place())
    const side = Math.round(100 * sharpness)
    assert.deepEqual((await picture({ clip: { x: 0, y: 0, width: 100, height: 100, scale: 1 } })).size, [side, side])
    const { cssVisualViewport: view } = await send('Page.getLayoutMetrics')
    assert.deepEqual([view.pageX, view.pageY, view.scale], [0, 0, 1])
    await go('find')
  })

  await t.test('all of it goes with the page into another window, and at the end everything is as it was', async () => {
    const before = await find()
    await send('Emulation.setDeviceMetricsOverride', { width: 500, height: 400, deviceScaleFactor: 3, mobile: false })
    await send('Emulation.setUserAgentOverride', { userAgent: 'Moved/1' })
    await send('Emulation.setEmulatedMedia', { media: 'print' })
    await run(
      `const other = gBrowser.replaceTabWithWindow(tabs()[0])
       await until(() => other.gBrowserInit?.delayedStartupFinished && other.gBrowser.selectedTab?.label === 'Find', 9000)`,
    )
    const there = await find()
    assert.deepEqual([there.size, there.sharpness, there.agent, there.isPaper], [[500, 400], 3, 'Moved/1', true])
    assert.deepEqual((await picture()).size, [1500, 1200])
    await detach()
    const { size, ...rest } = await find()
    assert.notDeepEqual(size, [500, 400])
    const { size: _, ...usual } = before
    assert.deepEqual(rest, usual)
    const [style, ...others] = await run(
      `const { linkedBrowser: page } = [...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window).gBrowser.selectedTab
       const { browsingContext: top } = page
       return [page.getAttribute('style'), top.overrideDPPX, top.customUserAgent, top.mediumOverride]`,
    )
    assert.deepEqual([style, others], [null, [0, '', '']])
    await run(`for (const one of Services.wm.getEnumerator('navigator:browser')) if (one !== window) one.close()`)
  })

  assert.deepEqual(await complaints(browser), [])
})
