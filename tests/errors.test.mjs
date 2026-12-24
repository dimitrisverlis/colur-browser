// The pages that appear when a page cannot be shown: that every failure has words and a way on, that they do by themselves
// what they promise, and that nobody gets past a warning by accident.
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** The names for failures in nsDocShell.cpp. */
const NAMES = `basicHttpAuthDisabled blockedByCOEP blockedByCOOP blockedByPolicy connectionFailure contentEncodingError corruptedContentErrorv2
  cspBlocked deniedPortAccess dnsNotFound fileAccessDenied fileNotFound httpErrorPage inadequateSecurityError invalidHeaderValue isprinting malformedURI netInterrupt
  netOffline netReset netTimeout networkProtocolError notCached nssFailure2 proxyConnectFailure proxyResolveFailure redirectLoop serverError sslv3Used
  unknownProtocolFound unsafeContentType weakCryptoUsed xfoBlocked`.split(/\s+/)

/** Made for this test. It belongs to nobody and protects nothing. */
const IDENTITY = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgb1SSeirb4+2aOcYG
p0MOSIozn6Jx92NqluXyk5yZozuhRANCAAQCvC58kjC2/sFx/LcIXWb36bDtfJ8K
frUV9Gr8kWkvBKPpUqUNmQY4o5AD0Xo58i7G+qatpDHi+R/virSb0j4w
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBsTCCAVagAwIBAgIUdRTTRCSoUaSDbUO4UrIFSqimr/wwCgYIKoZIzj0EAwIw
HTEbMBkGA1UEAwwSc29tZWJvZHktZWxzZS50ZXN0MCAXDTI2MTIyMzE5MDkwOFoY
DzIxMjYxMTI5MTkwOTA4WjAdMRswGQYDVQQDDBJzb21lYm9keS1lbHNlLnRlc3Qw
WTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQCvC58kjC2/sFx/LcIXWb36bDtfJ8K
frUV9Gr8kWkvBKPpUqUNmQY4o5AD0Xo58i7G+qatpDHi+R/virSb0j4wo3IwcDAd
BgNVHQ4EFgQUlwvDL/Ou0zj85zh4Cj1uF453ZpAwHwYDVR0jBBgwFoAUlwvDL/Ou
0zj85zh4Cj1uF453ZpAwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHREEFjAUghJzb21l
Ym9keS1lbHNlLnRlc3QwCgYIKoZIzj0EAwIDSQAwRgIhAJEZUaXWLqpmvU2moWnK
OE/6f/A2M6IMCz+/L8niDDxWAiEAr0se4q8R26XJzrKjibIrY5gf1+v9Ulxbyrbg
5BCO7b4=
-----END CERTIFICATE-----`,
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const at = (page, name, address, more = '') => `about:${page}?e=${name}&u=${encodeURIComponent(address)}&c=UTF-8&d=x${more}`

/** A server that remembers what it was asked for. What is alone wants to be in no other page, and what is slow takes its time. */
async function listen(server, port = 0) {
  const asked = []
  server.on('request', async (request, response) => {
    asked.push(`${request.method} ${request.url}`)
    if (request.url === '/slow') await wait(3500)
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(request.url === '/alone' ? { 'x-frame-options': 'DENY' } : {}) })
    response.end(`<!doctype html><title>Page behind ${request.url}</title>`)
  })
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  return { asked, port: server.address().port, close: () => (server.closeAllConnections(), new Promise(resolve => server.close(resolve))) }
}

/** A port on which nobody listens. */
async function silentPort() {
  const { port, close } = await listen(http.createServer())
  await close()
  return port
}

/** A port on which somebody hangs up on everyone. That is noticed at once, and that nobody is there only after seconds. */
async function rudePort() {
  const server = net.createServer(socket => socket.destroy())
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) }
}

/** The page of the tab in front, and what a person can do with it. */
function reader(browser) {
  const { page, send } = browser
  const look = code => page(code).catch(() => null)
  const until = async (code, time = 20_000) => {
    for (const end = Date.now() + time; Date.now() < end; await wait(80)) {
      const found = await look(code)
      if (found) return found
    }
    throw new Error(`It never came: ${code}\n${await look(`return document.documentURI + ' ' + document.body.innerText`)}`)
  }
  const act = async actions => {
    await send('Marionette:SetContext', { value: 'content' })
    await send('WebDriver:PerformActions', { actions: [actions] })
  }
  return {
    until,
    /** Opens an address whose page cannot be shown, and tells the case, the title and the large button. */
    async fail(address) {
      await look(`document.documentElement.dataset.before = ''`)
      await browser.chrome(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, address)
      return until(
        `const { dataset } = document.documentElement
         return dataset.case && dataset.before === undefined && document.querySelector('details') && [dataset.case, document.querySelector('h1').innerText, document.querySelector('.primary')?.innerText]`,
      )
    },
    async press(selector) {
      const [x, y] = await until(`const e = document.querySelector(${JSON.stringify(selector)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`)
      await act({ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x, y, origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] })
    },
    key: value => act({ type: 'key', id: 'keyboard', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }),
    opened: title => until(`return document.documentURI.startsWith('http') && document.title.startsWith(${JSON.stringify(title)})`),
  }
}

test('when a page cannot be shown', { timeout: 180_000 }, async t => {
  const web = await listen(http.createServer())
  const safe = await listen(https.createServer(IDENTITY))
  t.after(() => Promise.all([web.close(), safe.close()]))
  const browser = await trial(t, {
    settings: {
      // These names lead to this computer. Every other name with this ending leads nowhere, everywhere.
      'network.dns.localDomains': 'www.shop.test, bakery.test, strict.test, open.test',
      'network.disable-localhost-when-offline': true,
      // Here the engine asks whether the network wants a sign-in, and our pages whether the internet is there.
      'captivedetect.canonicalURL': `http://127.0.0.1:${web.port}/there`,
      'captivedetect.canonicalContent': '<!doctype html><title>Page behind /there</title>',
      'dom.security.https_only_mode.upgrade_local': true,
      // While something is built on this computer, pages behind the front one would get no time at all.
      'dom.ipc.processPriorityManager.enabled': false,
    },
  })
  const { page, chrome } = browser
  const { fail, press, key, until, opened } = reader(browser)

  await t.test('no failure is without words and pictures', async () => {
    const missing = await chrome(
      `const of = name => ChromeUtils.importESModule('resource://custom/' + name + '.mjs')
       const { ADVICE, CASES, caseOf } = of('error-cases'), { WORDS } = of('error-words')
       const missing = []
       for (const [id, { words = id, ifSent = words, rows, main, second = [], list = 'more' }] of Object.entries(CASES)) {
         for (const [language, { cases, actions, advice, lists }] of Object.entries(WORDS)) {
           if (cases[words]?.length !== 2 || cases[ifSent]?.length !== 2 || !lists[list]) missing.push(language + ' has no words for ' + id)
           for (const one of [...second, ...main.filter(one => one !== 'meant')]) if (!actions[one]) missing.push(language + ' has no words for ' + one)
           for (const one of rows) if (!(actions[one] ?? advice[one])?.[1]) missing.push(language + ' has no note for ' + one)
         }
       }
       for (const picture of [...Object.values(CASES).map(one => one.picture), ...Object.values(ADVICE)]) await fetch('chrome://custom/content/icons/' + picture + '.svg').catch(() => missing.push('no picture ' + picture))
       for (const one of Object.keys(WORDS.en.advice)) if (!ADVICE[one]) missing.push('no picture for ' + one)
       const shape = value => typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, inside]) => [name, shape(inside)])) : (String(value).match(/\\{\\w+\\}/g) ?? []).sort().join()
       if (JSON.stringify(shape(WORDS.el)) !== JSON.stringify(shape(WORDS.en))) missing.push('the languages do not say the same')
       for (const name of args[0]) if (!CASES[caseOf({ page: 'neterror', name })] || caseOf({ page: 'neterror', name }) === 'other') missing.push('no case for ' + name)
       return [...missing, caseOf({ page: 'neterror', name: 'neverHeardOf' })]`,
      NAMES,
    )
    assert.deepEqual(missing, ['other'])
  })

  await t.test('what was meant by an address with a slip in it', async () => {
    const found = await chrome(
      `const { guesses, wordsOf } = ChromeUtils.importESModule('resource://custom/meant.mjs')
       const known = ['bakery.gr', 'facebook.com', 'skroutz.gr', 'google.com', 'mail.google.com', 'efka.gov.gr', 'gov.gr', 'in.gr', 'amazon.de']
       return [Object.fromEntries(args[0].map(typed => [typed, guesses(typed, known).filter(one => one !== 'www.' + typed)[0] ?? null])), guesses('facebok.con', known), wordsOf('www.my-shop.gr', '/2024/blue-shoes.html'), wordsOf('192.168.1.1', '/setup')]`,
      ['facebok.com', 'wwwfacebook.com', 'skrutz.gr', 'mial.google.com', 'mail.google.con', 'efka.gr', 'efka.gr.com', 'gov.gt', 'amazon.con', 'φαψεβοοκ.ψομ', 'σκρουτζ.γρ', 'ix.gr', 'something-else.gr'],
    )
    assert.deepEqual(found, [
      {
        'facebok.com': 'facebook.com',
        'wwwfacebook.com': 'facebook.com',
        'skrutz.gr': 'skroutz.gr',
        'mial.google.com': 'mail.google.com',
        'mail.google.con': 'mail.google.com',
        'efka.gr': 'efka.gov.gr',
        'efka.gr.com': 'efka.gov.gr',
        'gov.gt': 'gov.gr',
        // The same name comes before the shop in another country.
        'amazon.con': 'amazon.com',
        'φαψεβοοκ.ψομ': 'facebook.com',
        'σκρουτζ.γρ': 'skroutz.gr',
        'ix.gr': null,
        'something-else.gr': null,
      },
      // Whoever waits at «facebok.com» for people who slip comes last.
      ['www.facebok.con', 'facebook.com', 'www.facebook.com', 'facebok.com'],
      'my shop blue shoes',
      '',
    ])
  })

  await t.test('an address that does not exist, with the right one next to it', async () => {
    assert.deepEqual(await fail(`http://shop.test:${web.port}/blue`), ['notFound', 'This address was not found', 'Open'])
    assert.match(await page(`return document.title`), /^shop\.test/)
    assert.equal(await until(`return document.querySelector('#internet[data-link="works"] .state')?.textContent`), 'fine')
    await key('\uE007')
    await opened('Page behind /blue')
    assert.match(await page(`return location.host`), /^www\.shop\.test/)
  })

  await t.test('a slip in the name of a site that somebody has been to', async () => {
    await browser.goto(`http://bakery.test:${web.port}/`)
    await until(`return document.title`)
    await fail(`http://bakrey.test:${web.port}/bread`)
    assert.equal(await page(`return document.querySelector('.meant a').href`), `http://bakery.test:${web.port}/bread`)
  })

  await t.test('correcting an address begins behind the name of the site, and nothing in it gets lost', async () => {
    await fail('http://nowhere-to-go.test/blue')
    await press('[data-action="edit"]')
    await wait(300)
    const [value, ...cursor] = await chrome(`const { value, selectionStart, selectionEnd } = gURLBar.inputField; return [value, selectionStart, selectionEnd]`)
    assert.match(value, /nowhere-to-go\.test\/blue$/)
    assert.deepEqual(cursor, Array(2).fill(value.indexOf('/blue')))
    // The keyboard goes back to the page.
    await chrome(`gBrowser.selectedBrowser.focus()`)
  })

  /** Makes a search engine at this port the one of the person. */
  const searchWith = (name, port) =>
    chrome(
      `const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs')
       await SearchService.init()
       if (!SearchService.getEngineByName(args[0])) await SearchService.addUserEngine({ name: args[0], url: args[1] })
       await SearchService.setDefault(SearchService.getEngineByName(args[0]), SearchService.CHANGE_REASON.USER)`,
      name,
      `http://127.0.0.1:${port}/find?q={searchTerms}`,
    )

  await t.test('searching for it with the own search engine', async () => {
    await searchWith('Mine', web.port)
    assert.deepEqual(await fail('http://nowhere-to-go.test/blue-shoes'), ['notFound', 'This address was not found', 'Search on Mine'])
    await press('.primary')
    await opened('Page behind /find?q=nowhere+to+go+blue+shoes')
  })

  await t.test('what the browser finds out late still helps, and nobody loses their place', async () => {
    const slow = isSlow =>
      chrome(
        `const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs')
         if (args[0]) SearchService.getDefault = () => new Promise(resolve => setTimeout(resolve, 2500)).then(() => Object.getPrototypeOf(SearchService).getDefault.call(SearchService))
         else delete SearchService.getDefault`,
        isSlow,
      )
    try {
      await slow(true)
      assert.deepEqual(await fail('http://nowhere-to-go.test/red-shoes'), ['notFound', 'This address was not found', 'Correct the address'])
      await key('\uE004')
      assert.equal(await page(`return document.activeElement.dataset.action`), 'retry')
      assert.equal(await until(`return document.querySelector('.aside')?.textContent`), 'for “nowhere to go red shoes”')
      assert.deepEqual(await page(`return [document.querySelector('.primary').innerText, document.activeElement.dataset.action]`), ['Search on Mine', 'retry'])
    } finally {
      await slow(false)
    }
  })

  await t.test('without internet it waits, and opens by itself', async () => {
    // The engine may still have a connection to the others.
    const fresh = await listen(http.createServer())
    try {
      await chrome(`Services.io.offline = true`)
      assert.deepEqual(await fail(`http://bakery.test:${fresh.port}/later`), ['offline', 'There is no internet connection', 'Try again'])
      assert.equal(await page(`return document.querySelector('.status').textContent`), 'Waiting for the connection…')
    } finally {
      await chrome(`Services.io.offline = false`)
    }
    await opened('Page behind /later')
    await fresh.close()
  })

  await t.test('when the internet is back and the site still is not there, the page says so', async () => {
    try {
      await chrome(`Services.io.offline = true`)
      assert.equal((await fail('http://nowhere-to-go.test/'))[0], 'offline')
    } finally {
      await chrome(`Services.io.offline = false`)
    }
    assert.equal(await until(`return document.documentElement.dataset.case === 'notFound' && document.querySelector('h1').innerText`), 'This address was not found')
  })

  await t.test('whoever went on to another page is not taken back', async () => {
    const fresh = await listen(http.createServer())
    try {
      await chrome(`Services.io.offline = true`)
      await fail(`http://bakery.test:${fresh.port}/first`)
    } finally {
      await chrome(
        `Services.io.offline = false
         gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`,
        `http://bakery.test:${fresh.port}/slow`,
      )
    }
    await opened('Page behind /slow')
    assert.equal(fresh.asked.includes('GET /first'), false)
    await fresh.close()
  })

  await t.test('when nothing on the internet answers, the site is not to blame', async () => {
    const { port, close } = await rudePort()
    const askAt = address => chrome(`Services.prefs.setStringPref('captivedetect.canonicalURL', args[0])`, address)
    try {
      await askAt(`http://127.0.0.1:${port}/there`)
      // Some networks only keep the engine from the place where it looks. Then searches still get through.
      await fail(`http://bakery.test:${port}/`)
      assert.equal(await until(`return document.querySelector('#internet[data-link="works"] .state')?.textContent`), 'fine')
      assert.equal(await page(`return document.documentElement.dataset.case`), 'broken')
      await searchWith('Rude', port)
      await fail(`http://bakery.test:${port}/`)
      assert.equal(await until(`return document.documentElement.dataset.case === 'cutOff' && document.querySelector('h1').innerText`), 'There is no internet connection')
    } finally {
      await searchWith('Mine', web.port)
      await askAt(`http://127.0.0.1:${web.port}/there`)
      await close()
    }
  })

  await t.test('a site that sleeps is asked until it wakes up, and only that', async () => {
    const port = await silentPort()
    assert.equal((await fail(`http://bakery.test:${port}/early`))[0], 'silent')
    const late = await listen(http.createServer(), port)
    await opened('Page behind /early')
    assert.deepEqual(late.asked.slice(0, 2), ['HEAD /early', 'GET /early'])
    await late.close()
  })

  await t.test('what was sent is not sent a second time by itself', async () => {
    const port = await silentPort()
    await page(`document.body.innerHTML = '<form method=post action="' + args[0] + '"><button>Pay</button></form>'`, `http://bakery.test:${port}/pay`)
    await press('button')
    assert.match(await until(`return document.querySelector('.status')?.textContent`), /we will tell you here/)
    const late = await listen(http.createServer(), port)
    assert.equal(await until(`return document.documentElement.dataset.case === 'canSend' && document.querySelector('h1').innerText`), 'Now you can send it again')
    await wait(1500)
    assert.deepEqual(late.asked, ['HEAD /pay'])
    await late.close()
  })

  await t.test('past a wrong certificate only through the details, and not at once', async () => {
    assert.deepEqual(await fail(`https://127.0.0.1:${safe.port}/device`), ['ownProgram', 'This program has no known identity', 'Leave this page'])
    const button = `document.querySelector('#exceptionDialogButton')`
    assert.equal(await page(`return ${button}.checkVisibility()`), false)
    await press('summary')
    assert.deepEqual(await page(`return [${button}.checkVisibility(), ${button}.disabled]`), [true, true])
    await press('#exceptionDialogButton')
    await opened('Page behind /device')
  })

  await t.test('what is at home is trusted for good, a site only until the browser closes', async () => {
    assert.deepEqual(await fail(`https://open.test:${safe.port}/site`), ['selfMade', 'Nobody else vouches for this site', 'Leave this page'])
    await press('summary')
    await press('#exceptionDialogButton')
    await opened('Page behind /site')
    const kept = await chrome(
      `const { browsingContext, securityUI } = gBrowser.selectedBrowser
       const service = Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService)
       return ['127.0.0.1', 'open.test'].map(host => {
         const forNow = {}
         return [service.hasMatchingOverride(host, args[0], browsingContext.originAttributes, securityUI.secInfo.serverCert, forNow), forNow.value]
       })`,
      safe.port,
    )
    assert.deepEqual(kept, [[true, false], [true, true]])
  })

  await t.test('and never where the site forbids it', async () => {
    // The engine remembers such a wish for each site on its own.
    await chrome(`Cc['@mozilla.org/ssservice;1'].getService(Ci.nsISiteSecurityService).processHeader(Services.io.newURI('https://strict.test'), 'max-age=5000', { partitionKey: '(http,strict.test,' + args[0] + ')' })`, safe.port)
    await fail(`https://strict.test:${safe.port}/`)
    assert.deepEqual(await page(`return [Boolean(document.querySelector('#exceptionDialogButton')), document.querySelector('.go-on').textContent.includes('no way to go on')]`), [false, true])
  })

  await t.test('only safe connections, unless somebody says otherwise', async () => {
    await chrome(`Services.prefs.setBoolPref('dom.security.https_only_mode', true)`)
    assert.deepEqual(await fail(`http://open.test:${web.port}/old`), ['notSafe', 'This site has no safe connection', 'Leave this page'])
    await press('[data-action="openUnsafe"]')
    await opened('Page behind /old')
    await chrome(`Services.prefs.setBoolPref('dom.security.https_only_mode', false)`)
  })

  await t.test('danger: away with one press or one key, and further on only behind the details', async () => {
    const danger = more => at('blocked', 'deceptiveBlocked', 'https://bank.test/', more)
    assert.deepEqual(await fail(danger('&a=')), ['scam', 'This site is probably a scam', 'Leave this page'])
    assert.equal(await page(`return Boolean(document.querySelector('#ignore_warning_link'))`), false)
    // Firefox only hears a press on the button itself. Here it falls on the letters in it.
    await press('.primary')
    await until(`return document.documentURI === 'about:home'`)
    await fail(danger('&o=1&a='))
    assert.equal(await page(`return document.querySelector('#ignore_warning_link').checkVisibility()`), false)
    await key('\uE007')
    await until(`return document.documentURI === 'about:home'`)
  })

  await t.test('an address can neither turn our words around nor give away a password', async () => {
    await fail(at('neterror', 'malformedURI', `http://elpmaxe\u202Emoc.test/${'long'.repeat(200)}`))
    const says = await page(`return document.querySelector('#why').innerText`)
    assert.match(says, /%E2%80%AE/)
    assert.equal(says.includes('\u202E') || says.length > 250, false)
    await fail(`http://maria:secret@bakery.test:${await silentPort()}/letters`)
    assert.match(await until(`return document.querySelector('[data-action="oldCopy"]')?.href`), /archive\.org.*bakery\.test/)
    assert.equal(await page(`return /secret/.test(document.documentElement.outerHTML)`), false)
  })

  await t.test('everything can be reached with the keyboard, and shows where one is', async () => {
    await fail('http://nowhere-to-go.test/')
    const stops = []
    for (let n = 0; n < 4; n++) {
      stops.push(await page(`const e = document.activeElement; return [e.dataset.action ?? e.localName, getComputedStyle(e).outlineStyle]`))
      await key('\uE004')
    }
    assert.deepEqual(stops, [['search', 'none'], ['edit', 'solid'], ['retry', 'solid'], ['oldCopy', 'solid']])
    await key('\uE007')
    assert.equal(await until(`return document.querySelector('details').open`), true)
  })

  await t.test('a site that does not open inside another page opens on its own', async () => {
    await browser.goto(browser.web.url)
    await page(`document.body.innerHTML = '<iframe style="width:600px;height:460px" src="' + args[0] + '"></iframe>'`, `http://127.0.0.1:${web.port}/alone`)
    await until(`return document.querySelector('iframe').getBoundingClientRect().width`)
    await wait(600)
    await browser.send('Marionette:SetContext', { value: 'content' })
    await browser.send('WebDriver:SwitchToFrame', { id: 0 })
    assert.equal(await until(`return document.querySelector('.primary')?.innerText`), 'Open in a new page')
    assert.equal(await page(`return document.activeElement === document.body`), true)
    const before = await chrome(`return gBrowser.tabs.length`)
    await press('.primary')
    await browser.send('WebDriver:SwitchToFrame', { id: null })
    const found = await chrome(
      `const opened = () => gBrowser.tabs.find(tab => tab.label === 'Page behind /alone')
       for (let n = 0; n < 80 && !opened(); n++) await new Promise(resolve => setTimeout(resolve, 80))
       const found = [gBrowser.tabs.length, Boolean(opened())]
       gBrowser.removeTab(opened(), { animate: false })
       return found`,
    )
    assert.deepEqual(found, [before + 1, true])
  })

  await t.test('in a private window they are dark', async () => {
    const handle = await browser.send('WebDriver:GetWindowHandle')
    // The engine's own way to open one for a test only knows programs that are called Firefox.
    const handles = async () => { const all = await browser.send('WebDriver:GetWindowHandles'); return all.value ?? all }
    const before = await handles()
    await browser.chrome('const other = OpenBrowserWindow({ private: true }); await new Promise(resolve => other.addEventListener("load", resolve, { once: true })); await other.delayedStartupPromise')
    const [other] = (await handles()).filter(one => !before.includes(one))
    await browser.send('WebDriver:SwitchToWindow', { handle: other })
    await fail('http://nowhere-to-go.test/')
    assert.equal(await page(`return getComputedStyle(document.body).colorScheme`), 'dark')
    await browser.send('WebDriver:CloseWindow')
    await browser.send('WebDriver:SwitchToWindow', { handle: handle.value ?? handle })
    assert.notEqual(await page(`return getComputedStyle(document.body).colorScheme`), 'dark')
  })

  await t.test('nothing of Firefox is left in them', async () => {
    const seen = []
    for (const address of [at('neterror', 'netTimeout', 'https://bank.test/'), at('blocked', 'malwareBlocked', 'https://bank.test/', '&o=1&a='), at('restricted', 'restrictedcontent', 'https://bank.test/'), at('httpsonlyerror', 'x', 'https://bank.test/')]) {
      await fail(address)
      seen.push(...(await page(`return [...document.documentElement.outerHTML.matchAll(/firefox|mozilla|chrome:\\/\\/(?!custom)\\S+/gi)].map(([found]) => found)`)))
    }
    assert.deepEqual(seen, [])
  })

  await t.test('nothing went wrong on the way', async () => {
    // Whoever leaves a page while it is still being drawn stops its script (ProcessHangMonitor.cpp). Nothing is wrong then.
    const all = await complaints(browser)
    assert.deepEqual(all.filter(one => !one.includes('Script terminated')), [])
  })
})
