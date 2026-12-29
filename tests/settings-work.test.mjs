// What the settings promise is what happens: each of the newer ones is changed as a person does it, and then the page, the box, the website or
// the memory of the browser is looked at. That every setting can be pressed and taken back stands in settings.test.mjs.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { identity } from './lib/identity.mjs'
import { complaints, trial } from './lib/window.mjs'

const isMac = process.platform === 'darwin'
/** The same keys as a Mac writes them. There Chrome has another one for downloads. */
const ON_MAC = { 'Ctrl T': '⌘T', 'Ctrl Alt Y': '⌥⌘Y', 'Ctrl J': '⌥⌘L', 'Ctrl F': '⌘F' }
const here = keys => (isMac ? ON_MAC[keys] : keys)
const DOWNLOADS = isMac ? "'l', { accelKey: true, altKey: true }" : "'j', { accelKey: true }"

const HELP = `
  const { SETTINGS, change, changedSettings } = await import('chrome://custom/content/setting-list.mjs')
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs')
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const set = (id, value) => change(SETTINGS[id], value)
  const reset = async (...ids) => { for (const id of ids) await SETTINGS[id].reset() }
  const isReady = tab => !tab.hasAttribute('busy') && tab.linkedBrowser.currentURI.spec !== 'about:blank'
  const load = async address => { const { selectedBrowser: page, selectedTab: tab } = gBrowser; page.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => isReady(tab) && page.currentURI.spec === new URL(address).href) }
  const add = async address => { const tab = gBrowser.addTrustedTab(address); await until(() => isReady(tab)); return tab }
  const onPage = (x, y) => { const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect(); return [left + x, top + y] }
  const button = (words, from) => [...from.querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && one.textContent === words)
  const push = async (words, from) => { const one = await until(() => button(words, from)); if (!one) throw new Error('No button: ' + words); one.scrollIntoView({ block: 'center' }); await press(one) }
  const section = async id => { openPreferences(); const place = await until(() => $('.set-nav [data-section="' + id + '"]')); await press(place); const more = $('.set-pane > .set-rarer'); if (more?.ariaExpanded === 'false') { more.scrollIntoView({ block: 'center' }); await press(more) } }
  const shut = async () => { $('#settings .glass-close')?.click(); await wait(200) }
  const search = async words => { await key('k', { accelKey: true }); gURLBar.value = ''; await type(words); await wait(400) }
`

const begin = async (t, options) => {
  const { hands, ...rest } = await trial(t, options)
  const run = (code, ...args) => hands(HELP + code, ...args)
  return { ...rest, run, sound: async () => assert.deepEqual(await complaints(rest), []) }
}

const LOOKS = `<!doctype html><title>Looks</title><style>body { margin: 0; height: 4000px } #small { font-size: 7px } #plain, #feet { font-size: 20px } #plain { font-family: Arial } #feet { font-family: "Times New Roman" } a { text-decoration: none }</style>
  <p><span id="small">Very small letters stand here</span></p><p><span id="plain">Wide letters mmmmm iiiii</span></p><p><span id="feet">Wide letters mmmmm iiiii</span></p>
  <img id="picture" width="100" height="50" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"> <a id="link" href="/two">A link</a>`

test('how pages look', { timeout: 60_000 }, async t => {
  const { page, run, sound, web } = await begin(t, { pages: { '/looks': LOOKS } })
  await run(`await load(args[0] + 'looks')`, web.url)
  const seen = () =>
    page(`await new Promise(resolve => setTimeout(resolve, 250)); const wide = id => Math.round(document.getElementById(id).getBoundingClientRect().width)
      return { small: wide('small'), plain: wide('plain'), feet: wide('feet'), picture: wide('picture'), dense: devicePixelRatio, line: getComputedStyle(document.getElementById('link')).textDecorationLine, forced: matchMedia('(forced-colors: active)').matches, bar: innerWidth - document.documentElement.clientWidth }`)
  const first = await seen()

  await t.test('no letters are smaller than somebody wants', async () => {
    await run(`await set('leastLetters', 20)`)
    assert.ok((await seen()).small > first.small * 2)
    await run(`await reset('leastLetters')`)
  })

  await t.test('all pages in the same letters', async () => {
    assert.notEqual(first.plain, first.feet)
    await run(`await set('letters', 'Verdana')`)
    const now = await seen()
    assert.equal(now.plain, now.feet)
    assert.ok(now.plain > first.plain)
    await run(`await reset('letters')`)
    assert.deepEqual(await seen(), first)
  })

  await t.test('zoom that leaves the pictures alone', async () => {
    await run(`await set('onlyLetters', true); ZoomManager.zoom = 1.5; await wait(300)`)
    const now = await seen()
    assert.deepEqual([now.picture, now.dense], [first.picture, first.dense])
    assert.ok(now.plain > first.plain * 1.3)
    await run(`ZoomManager.zoom = 1; await reset('onlyLetters'); await wait(300)`)
  })

  await t.test('a line under links, a few strong colours, and a scroll bar that stays', async () => {
    assert.deepEqual([first.line, first.forced], ['none', false])
    await run(`for (const id of ['underline', 'contrast', 'scrollBars']) await set(id, true); await wait(400)`)
    const now = await seen()
    assert.deepEqual([now.line, now.forced, now.bar > 8], ['underline', true, true])
    await run(`await reset('underline', 'contrast', 'scrollBars')`)
  })

  await t.test('the narrow list', async () => {
    assert.deepEqual(await run(`const is = () => document.documentElement.hasAttribute('narrow'); const before = is(); await set('narrowList', true); await wait(200); const after = is(); await reset('narrowList'); return [before, after]`), [false, true])
  })
  await sound()
})

test('how it begins, and what the box does', { timeout: 60_000 }, async t => {
  const { page, run, sound, web } = await begin(t, { pages: { '/own': '<!doctype html><title>My own start</title>', '/find': '<!doctype html><title>Found</title>' } })

  await t.test('a start page of one’s own opens with the keys for home, and at the beginning', async () => {
    const seen = await run(
      `await section('start'); const row = $('[data-setting="startPage"]'), field = row.querySelector('input'); row.scrollIntoView({ block: 'center' }); await press(field); await type('only words'); await key('KEY_Enter'); await wait(200)
       const wrong = row.querySelector('.set-wrong').textContent; field.value = ''; await type(args[0].slice(7) + 'own'); await key('KEY_Enter'); await wait(300); await shut()
       const { HomePage } = ChromeUtils.importESModule('resource:///modules/HomePage.sys.mjs'); gBrowser.selectedBrowser.focus(); await key(${isMac ? "'H', { accelKey: true, shiftKey: true }" : "'KEY_Home', { altKey: true }"}); await until(() => gBrowser.selectedTab.label === 'My own start')
       const label = gBrowser.selectedTab.label; gBrowser.removeCurrentTab(); const start = HomePage.get(); await reset('startPage'); return { wrong, start, label, after: HomePage.get() }`,
      web.url,
    )
    assert.deepEqual(seen, { wrong: 'That is not the address of a page', start: `${web.url}own`, label: 'My own start', after: 'about:home' })
  })

  await t.test('the home page shows what somebody wants to see there', async () => {
    await run(`gBrowser.selectedTab = tabs()[0]; await load('about:home'); await wait(300)`)
    const look = () => page(`await new Promise(resolve => setTimeout(resolve, 500)); return [document.querySelector('main > header').checkVisibility(), [...document.querySelectorAll('h2')].some(one => one.textContent === 'Your places')]`)
    assert.deepEqual(await look(), [true, true])
    await run(`await set('homeShows', 'last')`)
    assert.deepEqual(await look(), [false, false])
    await run(`await reset('homeShows')`)
  })

  await t.test('the box suggests only what somebody wants', async () => {
    const seen = await run(`
      await PlacesUtils.history.insert({ url: 'https://seen.test/', title: 'Seabirds of the north', visits: [{}] })
      const found = async () => { await search('seabirds'); const { queryContext } = gURLBar.controller._lastQueryContextWrapper ?? {}; const is = Boolean(queryContext?.results.some(({ payload }) => payload.url === 'https://seen.test/')); await key('KEY_Escape'); await key('KEY_Escape'); return is }
      const before = await found(); await set('boxShows', 'favourites open sums'); const after = await found(); await reset('boxShows'); return [before, after]`)
    assert.deepEqual(seen, [true, false])
  })

  await t.test('an engine of one’s own, with a word for it, and in another place', async () => {
    const seen = await run(
      `const names = async () => (await SearchService.getVisibleEngines()).map(({ name }) => name), mine = 'Our library'
       await section('start'); const part = $('.set-engines'), [name, address] = part.querySelectorAll('.set-field input'); name.value = mine; address.value = args[0] + 'find?q='; await push('Add', part); const without = part.querySelector('.set-wrong').textContent
       address.value = args[0] + 'find?q=%s'; await push('Add', part); await until(async () => (await names()).includes(mine)); const at = (await names()).indexOf(mine)
       const rowOf = () => part.querySelector('[data-engine="' + mine + '"]'); const word = (await until(rowOf)).querySelector('input'); rowOf().scrollIntoView({ block: 'center' }); await press(word); await type('lib'); await key('KEY_Tab'); await wait(200)
       await press(rowOf().querySelector('[title^="Further up"]')); await until(async () => (await names()).indexOf(mine) === at - 1); const higher = at - (await names()).indexOf(mine); await shut()
       await search('lib grey seal'); await key('KEY_Enter'); await until(() => gBrowser.selectedTab.label === 'Found'); return { without, higher, address: gBrowser.currentURI.spec }`,
      web.url,
    )
    assert.deepEqual(seen, { without: 'The address needs https:// at the beginning, and %s where the words go that you look for', higher: 1, address: `${web.url}find?q=grey+seal` })
  })

  await t.test('another engine in private windows', async () => {
    const seen = await run(`const now = async () => [(await SearchService.getDefault()).name, (await SearchService.getDefaultPrivate()).name]
      const [first, same] = await now(); await set('privateEngine', 'Our library'); const [still, other] = await now(); await reset('privateEngine'); return [first === same, still === first, other, (await now())[1] === same]`)
    assert.deepEqual(seen, [true, true, 'Our library', true])
  })

  await t.test('one that came with the browser goes, and comes back', async () => {
    const seen = await run(`const names = async () => (await SearchService.getVisibleEngines()).map(({ name }) => name).sort(); const before = await names(); const { name: usual } = await SearchService.getDefault()
      await section('start'); const row = await until(() => $('.set-engines [data-engine="' + usual + '"]')); const bin = row.querySelector('[title^="Remove"]'); bin.scrollIntoView({ block: 'center' }); await press(bin); await until(async () => !(await names()).includes(usual))
      const gone = await names(), other = (await SearchService.getDefault()).name; await push('Bring back those that you removed', $('.set-engines')); await until(async () => (await names()).length === before.length)
      await reset('searchEngine'); return [gone.length - before.length, other !== usual, String(await names()) === String(before), (await SearchService.getDefault()).name === usual]`)
    assert.deepEqual(seen, [-1, true, true, true])
  })
  await sound()
})

const LONG = `<!doctype html><title>Long</title><body style="height: 9000px"><a href="/two" target="_blank" style="position: fixed; top: 0; left: 0; width: 200px; height: 80px; background: tan">new</a><textarea style="position: fixed; top: 100px; left: 0; width: 200px; height: 80px"></textarea>`

test('open pages', { timeout: 90_000 }, async t => {
  const { run, sound, web } = await begin(t, { pages: { '/long': LONG } })

  await t.test('a new one beside the one in front, or at the end', async () => {
    const seen = await run(
      `gBrowser.selectedTab = tabs()[0]
       const at = async () => { const before = new Set(tabs()); await key('t', { accelKey: true }); gURLBar.value = ''; await type(args[0].slice(7) + 'two'); await key('KEY_Enter'); const made = await until(() => tabs().find(one => !before.has(one))); const place = tabs().indexOf(made); gBrowser.removeTab(made); gBrowser.selectedTab = tabs()[0]; await wait(150); return place }
       const end = await at(); await set('newPlace', 'beside'); const beside = await at(); await reset('newPlace'); return [end, beside]`,
      web.url,
    )
    assert.deepEqual(seen, [3, 1])
  })

  await t.test('a link that opens behind, or in front', async () => {
    const seen = await run(
      `const mine = gBrowser.selectedTab; await load(args[0] + 'long')
       const link = async () => { const before = new Set(tabs()); await press(onPage(60, 40), { accelKey: true }); const made = await until(() => tabs().find(one => !before.has(one))); await wait(300); const isFront = made.selected; gBrowser.selectedTab = mine; gBrowser.removeTab(made); return isFront }
       const behind = await link(); await set('goToNew', true); const front = await link(); await reset('goToNew'); return [behind, front]`,
      web.url,
    )
    assert.deepEqual(seen, [false, true])
  })

  await t.test('a link that wants a window of its own opens here, or gets one', async () => {
    const seen = await run(`
      const windows = () => [...Services.wm.getEnumerator('navigator:browser')], mine = gBrowser.selectedTab
      const link = async () => { const [pages, all] = [tabs().length, windows()]; await press(onPage(60, 40)); await until(() => tabs().length > pages || windows().length > all.length); await wait(500); const other = windows().find(one => !all.includes(one)); if (other) other.close(); else { const made = gBrowser.selectedTab; gBrowser.selectedTab = mine; gBrowser.removeTab(made) } await wait(300); return other ? 'window' : 'page' }
      const usual = await link(); await set('linksAsPages', false); const own = await link(); await reset('linksAsPages'); return [usual, own]`)
    assert.deepEqual(seen, ['page', 'window'])
  })

  await t.test('the last page takes its window with it, or not', async () => {
    const seen = await run(`
      const last = async () => { const next = OpenBrowserWindow(); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; next.gBrowser.removeCurrentTab({ animate: false }); await wait(700); const pages = next.closed ? 0 : next.gBrowser.tabs.length; if (pages) next.close(); return pages }
      const usual = await last(); await set('lastCloses', false); const stays = await last(); await reset('lastCloses'); return [usual, stays]`)
    assert.deepEqual(seen, [0, 1])
  })

  await t.test('Backspace goes back only for whoever wants that', async () => {
    const seen = await run(
      `window.focus(); gBrowser.selectedTab = tabs()[2]; await load(args[0] + 'two'); const go = async () => { gBrowser.selectedBrowser.focus(); await key('KEY_Backspace'); await wait(500); return gBrowser.currentURI.filePath }
       const usual = await go(); await set('backspace', true); const back = await go(); await reset('backspace'); return [usual, back]`,
      web.url,
    )
    assert.deepEqual(seen, ['/two', '/three'])
  })

  await t.test('pages that nobody looks at sleep, but none in which something could be lost', async () => {
    const seen = await run(
      `const { letSleep } = ChromeUtils.importESModule('resource://custom/page-sleep.sys.mjs')
       const [plain, pinned, written, front] = [await add(args[0] + 'long'), await add(args[0] + 'two'), await add(args[0] + 'long'), await add(args[0] + 'three')]; gBrowser.pinTab(pinned)
       gBrowser.selectedTab = written; await wait(400); await press(onPage(60, 130)); await type('Dear Eleni'); gBrowser.selectedTab = front; await wait(300)
       const asleep = () => [plain, pinned, written, front].map(one => !one.linkedPanel); await letSleep(Date.now() - 60_000); const early = asleep(); await letSleep(Date.now() + 1000); const later = asleep()
       gBrowser.selectedTab = plain; await until(() => isReady(plain) && plain.label === 'Long'); const awake = plain.linkedBrowser.currentURI.filePath; for (const one of [plain, pinned, written, front]) gBrowser.removeTab(one); return { early, later, awake }`,
      web.url,
    )
    assert.deepEqual(seen, { early: [false, false, false, false], later: [true, false, false, false], awake: '/long' })
  })
  await sound()
})

test('what is remembered, and what websites hear', { timeout: 90_000 }, async t => {
  const { page, run, sound, web } = await begin(t)
  const HOUR = 60 * 60 * 1000

  await t.test('only what somebody chose is cleared, and only since then', async () => {
    const seen = await run(
      `const { FormHistory } = ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs')
       const visit = (name, ago) => ({ url: 'https://' + name + '.test/', title: name, visits: [{ date: new Date(Date.now() - ago) }] }); const { history } = PlacesUtils
       await history.insertMany([visit('now', 1000), visit('before', 3 * args[0]), visit('long-ago', 60 * 24 * args[0])]); await FormHistory.update({ op: 'add', fieldname: 'name', value: 'Maria' })
       const cookie = () => [...Services.cookies.cookies].some(({ name }) => name === 'signed'); Services.cookies.add('shop.test', '/', 'signed', 'in', true, false, false, Date.now() + 9e8, {}, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTPS)
       const left = async () => ({ pages: (await Promise.all(['now', 'before', 'long-ago'].map(async name => (await history.hasVisits('https://' + name + '.test/')) && name))).filter(Boolean), cookie: cookie(), forms: (await FormHistory.search(['value'], { fieldname: 'name' })).length })
       const clear = async (time, ...parts) => { await key('${isMac ? 'KEY_Backspace' : 'KEY_Delete'}', { accelKey: true, shiftKey: true }); const card = await until(() => $('#clear')); const rows = [...card.querySelectorAll('[role="switch"]')], names = ['Pages that you saw', 'Sign-ins and cookies', 'Temporary files', 'What you wrote into fields', 'The list of downloads', 'What you have allowed pages']
         for (const [at, row] of rows.entries()) if ((row.ariaChecked === 'true') !== parts.includes(names[at])) { row.scrollIntoView({ block: 'center' }); await press(row) }
         await push(time, card); await push('Clear', card); await wait(700); await push('Yes, clear it', card); await until(() => card.textContent.includes('Done')); card.querySelector('.glass-close').click(); await until(() => !$('#clear')); return left() }
       return [await clear('Last hour', 'Pages that you saw'), await clear('7 days', 'Pages that you saw', 'What you wrote into fields'), await clear('Everything', 'Sign-ins and cookies'), await clear('Everything', 'Pages that you saw')]`,
      HOUR,
    )
    assert.deepEqual(seen, [
      { pages: ['before', 'long-ago'], cookie: true, forms: 1 },
      { pages: ['long-ago'], cookie: true, forms: 0 },
      { pages: ['long-ago'], cookie: false, forms: 0 },
      { pages: [], cookie: false, forms: 0 },
    ])
  })

  await t.test('without a history no page is remembered', async () => {
    const seen = await run(`const { history } = PlacesUtils; await set('keepHistory', false); await load(args[0] + 'two?off'); await wait(500); const off = await history.hasVisits(args[0] + 'two?off'); await reset('keepHistory'); await load(args[0] + 'two?on'); const on = Boolean(await until(() => history.hasVisits(args[0] + 'two?on'))); return [off, on]`, web.url)
    assert.deepEqual(seen, [false, true])
  })

  await t.test('websites hear that nobody wants their data sold, and in which languages they shall answer', async () => {
    const headers = async name => {
      await run(`await load(args[0])`, `${web.url}two?${name}`)
      const { headers: all } = web.asked.find(({ path: one }) => one === `/two?${name}`)
      return [all['sec-gpc'], all['accept-language']]
    }
    const before = await headers('before')
    await run(`await set('noSelling', true); await set('pageLanguages', 'el de en')`)
    const after = await headers('after')
    const languages = await page(`return navigator.languages`)
    await run(`await reset('noSelling', 'pageLanguages')`)
    assert.deepEqual([before[0], after[0], languages], [undefined, '1', ['el', 'de', 'en']])
    assert.match(after[1], /^el,de;q=0\.\d,en;q=0\.\d$/)
    assert.equal((await headers('again'))[1], before[1])
  })

  await t.test('the service that finds addresses is used, or nobody but it', async () => {
    const seen = await run(`const now = () => [Services.dns.currentTrrMode, Services.dns.currentTrrURI]; const usual = now()[0]; await set('dns', SETTINGS.dns.options()[1].value); await wait(200); const first = now(); await set('dnsOnly', true); await wait(200); const only = now()[0]; await reset('dnsOnly'); await reset('dns'); await wait(200); return { usual, first, only, after: now()[0] }`)
    assert.deepEqual(seen, { usual: 0, first: [2, 'https://dns.quad9.net/dns-query'], only: 3, after: 0 })
  })

  await t.test('what each site keeps here can be seen and deleted, and some stay when the others go', async () => {
    const seen = await run(`
      const cookie = host => Services.cookies.add(host, '/', 'signed', 'in', true, false, false, Date.now() + 9e8, {}, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTPS), who = () => [...new Set([...Services.cookies.cookies].map(({ host }) => host))].filter(host => host.endsWith('.test')).sort()
      for (const host of ['mail.test', 'shop.test', 'news.test']) cookie(host)
      await section('safety'); await push('Look at it', $('[data-setting="siteData"]')); const card = await until(() => $('#site-data')); const rowOf = name => [...card.querySelectorAll('.glass-row')].find(one => one.querySelector('.glass-title').textContent === name)
      await until(() => rowOf('news.test')); const [says] = rowOf('news.test').querySelector('.glass-note').textContent.split('  ·  '); await press(rowOf('news.test').querySelector('[title^="Delete"]')); await until(() => !rowOf('news.test')); const less = who()
      await press(rowOf('mail.test').querySelector('[title^="Stays"]')); const pinned = rowOf('mail.test').querySelector('[title^="Stays"]').ariaPressed; card.querySelector('.glass-close').click(); await shut()
      await set('forgetOnClose', true); await ChromeUtils.importESModule('resource:///modules/Sanitizer.sys.mjs').Sanitizer.runSanitizeOnShutdown(); const left = who(); await reset('forgetOnClose'); return { says, less, pinned, left }`)
    assert.deepEqual(seen, { says: '1 cookie', less: ['mail.test', 'shop.test'], pinned: 'true', left: ['mail.test'] })
  })
  await sound()
})

test('what pages may do, files, and writing', { timeout: 60_000 }, async t => {
  const { page, run, sound, web } = await begin(t, { pages: { '/pop': `<!doctype html><title>Pop</title><script>setTimeout(() => { document.title = open('/two') ? 'It opened' : 'It was stopped' }, 100)</script>` } })

  await t.test('windows that open by themselves are stopped, unless somebody wants them', async () => {
    const seen = await run(
      `const mine = gBrowser.selectedTab; const pop = async () => { const count = tabs().length; await load(args[0] + 'pop?' + Math.random()); await until(() => mine.label.startsWith('It ')); await wait(300); gBrowser.selectedTab = mine; for (const one of tabs().slice(count)) gBrowser.removeTab(one); return mine.label }
       const usual = await pop(); await set('noPopups', false); const free = await pop(); await reset('noPopups'); return [usual, free]`,
      web.url,
    )
    assert.deepEqual(seen, ['It was stopped', 'It opened'])
  })

  await t.test('locked films play only while somebody wants them', async () => {
    // When a page wants to open such a lock and may not, the browser says so above that page.
    const isRefused = async () => {
      await page(`navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]).catch(() => {})`)
      return run(`return Boolean(await until(() => gBrowser.getNotificationBox().getNotificationWithValue('drmContentDisabled'), 1500))`)
    }
    const usual = await isRefused()
    await run(`await set('lockedFilms', false); await load(args[0] + 'two')`, web.url)
    assert.deepEqual([usual, await isRefused()], [false, true])
    await run(`await reset('lockedFilms')`)
  })

  await t.test('PDF files open here, or with the program of the computer', async () => {
    // To open one would start that program on the screen of whoever works here. So only the engine's own list is asked.
    const seen = await run(`const inList = () => { const { alwaysAskBeforeHandling: asks, preferredAction: what } = Cc['@mozilla.org/mime;1'].getService(Ci.nsIMIMEService).getFromTypeAndExtension('application/pdf', 'pdf'); return [asks, what === Ci.nsIHandlerInfo.handleInternally, what === Ci.nsIHandlerInfo.useSystemDefault] }
      const usual = inList(); await set('pdfHere', false); const other = inList(); await reset('pdfHere'); return [usual, other, inList()]`)
    assert.deepEqual(seen, [[false, true, false], [false, false, true], [false, true, false]])
  })

  await t.test('Greek and English are checked together', async () => {
    const seen = await run(`const speller = Cc['@mozilla.org/spellchecker/engine;1'].getService(Ci.mozISpellCheckingEngine); const both = speller.getDictionaryList().sort(); await set('spellIn', 'el en-US'); const pref = Services.prefs.getStringPref('spellchecker.dictionary')
      speller.dictionaries = ['el', 'en-US']; const right = ['καλημέρα', 'θάλασσα', 'house', 'καλιμέρα', 'houze'].map(word => speller.check(word)); await reset('spellIn'); return { both, pref, right }`)
    assert.deepEqual(seen, { both: ['el', 'en-US'], pref: 'el,en-US', right: [true, true, true, false, false] })
  })
  await sound()
})

test('other keys', { timeout: 60_000 }, async t => {
  const { run, sound } = await begin(t)
  const ROW = `const row = id => $('.set-pane [data-key="' + id + '"]'), note = id => row(id).querySelector('.set-hint').textContent.trim(), field = id => row(id).querySelector('.set-keys')
    const give = async (id, name, how) => { field(id).scrollIntoView({ block: 'center' }); await press(field(id)); await key(name, how); await wait(200) }`

  await t.test('new keys work at once, in every window, and the old ones no more', async () => {
    const seen = await run(`${ROW}
      await section('keys'); const before = field('key_newNavigatorTab').textContent; await give('key_newNavigatorTab', 'y', { accelKey: true, altKey: true }); const after = field('key_newNavigatorTab').textContent; await shut()
      const next = OpenBrowserWindow(); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(500); const { ShortcutUtils } = ChromeUtils.importESModule('resource://gre/modules/ShortcutUtils.sys.mjs'); const there = ShortcutUtils.prettifyShortcut(next.document.getElementById('key_newNavigatorTab')); next.close(); await wait(300); window.focus()
      gBrowser.selectedBrowser.focus(); const opens = async how => { await key(how.name, how); await wait(400); const is = document.documentElement.hasAttribute('box'); if (is) await key('KEY_Escape'); await wait(200); return is }
      const works = await opens({ name: 'y', accelKey: true, altKey: true }), old = await opens({ name: 't', accelKey: true })
      all('.rail-brand').find(one => one.checkVisibility()).click(); const shown = (await until(() => $('#menu .tile'))).title; await key('KEY_Escape'); return { before, after, there, works, old, shown }`)
    assert.deepEqual(seen, { before: here('Ctrl T'), after: here('Ctrl Alt Y'), there: isMac ? '⌥⌘Y' : 'Ctrl+Alt+Y', works: true, old: false, shown: here('Ctrl Alt Y') })
  })

  await t.test('keys that something else has are refused, and it says what', async () => {
    const seen = await run(`${ROW}
      await section('keys'); await give('key_find', ${DOWNLOADS}); const taken = note('key_find'); await give('key_find', 'q', {}); const alone = note('key_find'); await give('key_find', 'c', { accelKey: true }); const own = note('key_find'); return { taken, alone, own, still: field('key_find').textContent }`)
    assert.deepEqual(seen, { taken: 'These keys already do this: Downloads. Take them away from there first.', alone: isMac ? 'Press ⌘ or ⌥ together with a letter' : 'Press Ctrl or Alt together with a letter', own: 'These keys already do something else in the browser', still: 'Press the new keys…' })
  })

  await t.test('they can be taken away, given to something else, and all go back', async () => {
    const seen = await run(`${ROW}
      await section('keys'); const without = row('key_openDownloads').querySelector('[title^="Without"]'); without.scrollIntoView({ block: 'center' }); await press(without); const none = field('key_openDownloads').textContent; await give('key_find', ${DOWNLOADS}); const given = field('key_find').textContent
      const back = row('key_find').querySelector('[title^="As at first"]'); const canGoBack = !back.hidden; await push('All keys as at first', $('.set-pane')); return { none, given, canGoBack, end: ['key_newNavigatorTab', 'key_openDownloads', 'key_find'].map(id => field(id).textContent) }`)
    assert.deepEqual(seen, { none: 'None', given: here('Ctrl J'), canGoBack: true, end: ['Ctrl T', 'Ctrl J', 'Ctrl F'].map(here) })
  })

  await t.test('a word finds the keys for it', async () => {
    const seen = await run(`await section('keys'); const words = $('.set-pane .glass-search input'); words.value = 'print'; words.dispatchEvent(new Event('input')); return all('.set-pane [data-key]').filter(one => one.checkVisibility()).map(({ dataset }) => dataset.key)`)
    assert.deepEqual(seen, ['printKb', 'key_printBySystem'])
  })
  await sound()
})

test('through another computer, and with authorities of one’s own', { timeout: 60_000 }, async t => {
  const { run, sound } = await begin(t)
  const asked = []
  const server = http.createServer((request, response) => {
    asked.push(request.url)
    response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Through the proxy</title>')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.closeAllConnections() ?? server.close())

  await t.test('a proxy that somebody writes down is used, and none after it is gone', async () => {
    const seen = await run(
      `await section('advanced'); const field = $('[data-setting="proxyServer"] input'); field.scrollIntoView({ block: 'center' }); await press(field); await type('nonsense'); await key('KEY_Enter'); const wrong = $('[data-setting="proxyServer"] .set-wrong').textContent; field.value = ''; await type('127.0.0.1:' + args[0]); await key('KEY_Enter'); await wait(300)
       const now = SETTINGS.proxy.read(); await shut(); await load('http://nowhere.test/page'); const label = gBrowser.selectedTab.label; await SETTINGS.proxyServer.write(''); return { wrong, now, label, after: SETTINGS.proxy.read() }`,
      server.address().port,
    )
    assert.deepEqual(seen, { wrong: 'It needs a name and a number, for example server:8080', now: 'own', label: 'Through the proxy', after: 'system' })
    assert.ok(asked.includes('http://nowhere.test/page'))
  })

  await t.test('an authority is added only after a clear question, and goes again', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'authority-'))
    t.after(() => rmSync(folder, { recursive: true, force: true }))
    const file = path.join(folder, 'ours.pem')
    writeFileSync(file, identity('Our school').cert)
    const seen = await run(
      `const picker = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilter() {}, appendFilters() {}, file: await IOUtils.getFile(args[0]), open: heard => Services.tm.dispatchToMainThread(() => heard.done(Ci.nsIFilePicker.returnOK)) }
       const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar), factory = { createInstance: iid => picker.QueryInterface(iid) }, id = Components.ID('{5d0a1b6e-3a0e-4a53-9c1d-7a6f0b7a5c11}'), name = '@mozilla.org/filepicker;1', was = registrar.contractIDToCID(name); registrar.registerFactory(id, '', name, factory)
       try {
         await section('advanced'); await push('Look at them', $('[data-setting="certificates"]')); const card = await until(() => $('#certificates')), words = () => card.textContent; const first = [...card.querySelectorAll('.set-row')].find(one => one.textContent.startsWith('Add an authority')).querySelector('button'); first.scrollIntoView(); await press(first)
         await until(() => words().includes('Shall the browser trust')); const before = words().includes('Our schoolFrom'); await push('Add', card); await wait(700); await push('Yes, I trust it', card); await until(() => words().includes('Our schoolFrom')); const added = words().includes('Our schoolFrom')
         const row = [...card.querySelectorAll('.set-row')].find(one => one.textContent.startsWith('Our school')); await press(row.querySelector('button')); await wait(700); await push('Yes, delete it', row); await until(() => !words().includes('Our schoolFrom')); return { before, added, after: words().includes('Our schoolFrom') }
       } finally { registrar.unregisterFactory(id, factory); registrar.registerFactory(was, '', name, null) }`,
      file,
    )
    assert.deepEqual(seen, { before: false, added: true, after: false })
  })
  await sound()
})

test('everything that was changed stands in one list, and all of it can go back', { timeout: 60_000 }, async t => {
  const { run, sound } = await begin(t)
  // Nothing moves in a test, so that counts as changed too.
  const seen = await run(`
    for (const [id, value] of [['underline', true], ['sleep', '60'], ['letters', 'Verdana'], ['easy', true], ['askWhere', true], ['noSelling', true]]) await set(id, value)
    openPreferences(); const mine = await until(() => all('.set-pane .set-group').find(one => one.querySelector('h4')?.textContent === 'What you have changed' && one.checkVisibility())); const names = () => [...mine.querySelectorAll('.set-row strong')].map(one => one.textContent); const few = names().length
    await push('Everything that you have changed (7)', mine); const whole = await until(() => names().length === 7 && names()); await press([...mine.querySelectorAll('.set-row')].find(one => one.textContent.startsWith('Easy mode')).querySelector('.glass-button')); await until(() => names().length === 6); const isEasy = SETTINGS.easy.read()
    await section('help'); await push('Put them back', $('[data-setting="startOver"]')); await wait(700); await push('Yes, all as at first', $('[data-setting="startOver"]')); await until(async () => !(await changedSettings()).length); return { few, whole: whole.sort(), isEasy, left: (await changedSettings()).map(({ id }) => id) }`)
  assert.deepEqual(seen, { few: 5, whole: ['A line under links', 'Ask for every file', 'Easy mode', 'Let pages sleep that you do not look at', 'Letters on pages', 'Motion', '“Do not sell my data”'].sort(), isEasy: false, left: [] })
  await sound()
})

test('kinds of files, and all that one site may do', { timeout: 60_000 }, async t => {
  const { run, sound } = await begin(t)

  await t.test('a kind of file gets what happens with it, and that can be changed', async () => {
    const seen = await run(`
      const kind = () => { const { alwaysAskBeforeHandling: asks, preferredAction: what } = Cc['@mozilla.org/mime;1'].getService(Ci.nsIMIMEService).getFromTypeAndExtension('application/pdf', 'pdf'); return [asks, what] }
      await section('downloads'); const part = all('.set-pane .set-group').find(one => one.querySelector('h4')?.textContent === 'Files and links that open without a question'), field = part.querySelector('input'), rows = () => [...part.querySelectorAll('.glass-row')].map(one => [one.querySelector('.glass-title').textContent, one.querySelector('.glass-note').textContent])
      field.value = 'two words'; await push('Add', part); const wrong = part.querySelector('.set-wrong').textContent; field.value = '.pdf'; await push('Add', part); const added = rows(), saves = kind()
      const other = part.querySelector('.glass-row [aria-haspopup]'); other.scrollIntoView({ block: 'center' }); await press(other); const open = await until(() => list()); const names = [...open.querySelectorAll('menuitem')].map(one => one.getAttribute('label'))
      open.activateItem([...open.querySelectorAll('menuitem')].find(one => one.getAttribute('label') === 'Open it here, in the browser')); await wait(300); return { wrong, added, saves: saves[0] === false && saves[1] === Ci.nsIHandlerInfo.saveToDisk, first: names.slice(0, 2), last: names.at(-1), left: rows(), isHere: kind()[1] === Ci.nsIHandlerInfo.handleInternally }`)
    assert.deepEqual(seen, { wrong: 'Letters and numbers only, such as zip', added: [['Files .pdf', 'They are saved']], saves: true, first: ['Save it', 'Open it here, in the browser'], last: 'Another program…', left: [], isHere: true })
  })

  await t.test('all that one site may do stands together, and goes one by one or at once', async () => {
    const seen = await run(`
      const { perms, scriptSecurityManager: made } = Services, page = name => made.createContentPrincipalFromOrigin('https://' + name)
      for (const [name, type, action] of [['meet.test', 'camera', 'ALLOW'], ['meet.test', 'microphone', 'ALLOW'], ['meet.test', 'geo', 'DENY'], ['news.test', 'desktop-notification', 'DENY']]) perms.addFromPrincipal(page(name), type, perms[action + '_ACTION'])
      await section('sites'); const rows = () => all('.set-pane .glass-row').map(one => [one.querySelector('.glass-title').textContent, ...[...one.querySelectorAll('.glass-note')].map(note => note.textContent)].join(' | ')); const before = rows()
      const one = $('.set-pane .glass-row [title="Ask me again: Location"]'); one.scrollIntoView({ block: 'center' }); await press(one); const less = rows()[0]; await press($('.set-pane .glass-row .glass-actions button')); const after = rows(); perms.removeAll(); return { before, less, after }`)
    assert.deepEqual(seen, {
      before: ['meet.test | Camera: allowed | Location: not allowed | Microphone: allowed', 'news.test | Notifications: not allowed'],
      less: 'meet.test | Camera: allowed | Microphone: allowed',
      after: ['news.test | Notifications: not allowed'],
    })
  })
  await sound()
})
