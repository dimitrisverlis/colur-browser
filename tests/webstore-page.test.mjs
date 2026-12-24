// The way from a page of the Chrome Web Store into the browser: our button there, the question, what is said when it does
// not work out, and what the list and the settings show. The store is a small one on this computer (lib/store-page.mjs).
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { crx, maker, nameOfExtension, nameOfStore, skip, store as storeKeys, zip } from './lib/crx.mjs'
import { site } from './lib/site.mjs'
import { storePage } from './lib/store-page.mjs'
import { complaints, trial } from './lib/window.mjs'

/** What our button says while the extension is not here, on its way, and here, and when another one does its work. */
const { name: brand } = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))
const [ADD, COMING, REMOVE, COVERED] = [`Add to ${brand}`, 'Coming…', `Remove from ${brand}`, 'You already have uBlock Origin']

const shop = storeKeys()
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#0d9488"/></svg>'

/** An extension of the store. `more` goes into its manifest. */
function extension(name, more = {}, { by = shop, others = {} } = {}) {
  const made = maker()
  const files = {
    'manifest.json': JSON.stringify({ manifest_version: 3, name, version: '1.4', description: `What ${name} does`, icons: { 48: 'picture.svg' }, ...more }),
    'picture.svg': PICTURE,
    'panel.html': '<!doctype html><title>Panel</title><p>Hello',
    'work.js': '',
    ...others,
  }
  return { id: nameOfExtension(made), name, answer: crx(files, { maker: made, store: by }) }
}

// Three of these come to the same for whoever reads it, and the engine does not know the icons of websites.
const painter = extension('Painter', {
  permissions: ['tabs', 'topSites', 'webNavigation', 'favicon', 'debugger', 'tabCapture', 'sidePanel'],
  host_permissions: ['<all_urls>'],
  action: { default_title: 'Open it' },
  side_panel: { default_path: 'panel.html' },
  background: { service_worker: 'work.js' },
})
const plain = extension('Plain')
const theme = { ...extension('Blue sky', { theme: { colors: { frame: [0, 80, 200] } } }), kind: 'Theme' }
const app = extension('Old app', { app: { launch: { web_url: 'https://example.com/' } } })
const strange = extension('Strange', { manifest_version: 1 })
const other = extension('Other')
/** Another store has signed it. */
const forged = extension('Forged', {}, { by: storeKeys() })
/** In the list of those that have a twin for Firefox (webstore-twins.sys.mjs). Its page is ours, with nothing of it. */
const twin = { id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', name: 'Shield', answer: 204 }
/** There this one is a small one for Chrome, and in Firefox the same maker has only the large one. */
const small = { id: 'ddkjiahejlhfcafbddmgiahcphecmpfh', name: 'Small shield', answer: 204 }
/** The store answers, but gives nothing. */
const busy = { ...extension('Busy'), answer: 429 }
/** What it is for does not work here. */
const vpn = extension('Tunnel', { permissions: ['proxy'], host_permissions: ['<all_urls>'] })
/** Nor would it later. */
const laterVpn = extension('Later', { optional_permissions: ['proxy'] })
/** Three rules are too many for the setting LIMIT. Only what is switched on counts. */
const LIMIT = { 'extensions.dnr.guaranteed_minimum_static_rules': 2 }
const rules = [1, 2, 3].map(id => ({ id, action: { type: 'block' }, condition: { urlFilter: `advert${id}` } }))
const lists = (...on) => ({ permissions: ['declarativeNetRequest'], declarative_net_request: { rule_resources: on.map((enabled, at) => ({ id: `list${at}`, enabled, path: '/rules.json' })) } })
const crowded = extension('Crowded', { ...lists(true), host_permissions: ['<all_urls>'] }, { others: { 'rules.json': JSON.stringify(rules) } })
const modest = extension('Modest', lists(false, false), { others: { 'rules.json': JSON.stringify(rules) } })
/** It names some websites, one of them twice, and wants all of them too. */
const traveller = extension('Traveller', {
  host_permissions: ['https://*/*', 'https://*.beta.example/*', 'http://beta.example/*'],
  content_scripts: [{ matches: ['https://alpha.example/some/page*'], js: ['work.js'] }],
  options_ui: { page: 'panel.html' },
})
const gone = { ...extension('Gone'), answer: 204 }
/** The package is right, but it is another one. */
const swapped = { ...extension('Swapped'), answer: other.answer }
const bare = { ...extension('Bare'), bare: true }
/** The connection breaks the first time. */
const cut = extension('Cut off')
const whole = cut.answer
let times = 0
cut.answer = response => {
  if (times++) return response.end(whole)
  response.writeHead(200, { 'content-length': whole.length })
  response.write(whole.subarray(0, 300))
  return setTimeout(() => response.destroy(), 100)
}

const slow = extension('Slow')
const late = slow.answer
slow.answer = response => setTimeout(() => response.end(late), 700)

const ALL = [painter, plain, theme, app, strange, forged, twin, small, gone, busy, swapped, bare, cut, slow, vpn, laterVpn, crowded, modest, traveller]

/** Stands where the internet would be and says no at once, so that nothing leaves this computer. */
async function noInternet(t) {
  const asked = []
  const no = (request, socket) => {
    asked.push(request.url)
    socket.end('HTTP/1.1 502 No\r\n\r\n')
  }
  const server = http.createServer((request, response) => no(request, response.socket)).on('connect', no)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { port } = server.address()
  return { asked, settings: { 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': port, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': port } }
}

const HELP = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const question = () => ($('#notification-popup').state === 'open' ? $('#notification-popup popupnotification') : null)
  const answer = async yes => { await until(question); await wait(150); question()[yes ? 'button' : 'secondaryButton'].click(); await until(() => !question()) }
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const quiet = async () => { $('#toast:not([hidden]) > .glass-control')?.click(); await wait(100) }
  const note = () => $('notification-message[value="webstore-twin"]')
  const here = id => AddonManager.getAddonByID(id + '@webstore.invalid')
  const popup = () => $('#addons')
  const openPopup = async () => { if (!popup()) await press('#unified-extensions-button'); await until(popup); await wait(150) }
  const closePopup = async () => { if (popup()) await key('VK_ESCAPE'); await wait(100) }
  /** What the settings show about one of them when it is unfolded. */
  const inSettings = async id => {
    await BrowserAddonUI.openAddonsMgr('addons://shortcuts/' + encodeURIComponent(id + '@webstore.invalid'))
    return until(() => $('#settings [data-addon="' + id + '@webstore.invalid"] footer')?.parentElement)
  }
`

/** What stands on the page now, as a person sees it. */
const LOOK = `
  const seen = [...document.querySelectorAll('button')].filter(one => one.checkVisibility())
  const words = one => one.textContent.trim()
  const ours = seen.find(one => ${JSON.stringify([ADD, COMING, REMOVE, COVERED])}.includes(words(one)))
  return {
    ours: ours ? words(ours) : null,
    locked: ours ? ours.ariaDisabled === 'true' : null,
    theirs: seen.some(one => words(one) === 'Add to Chrome'),
    line: document.body.innerText.includes('Switch to Chrome'),
    send: seen.some(one => words(one) === 'Send' && one.disabled),
    share: seen.some(one => words(one) === 'Share'),
  }`

async function begin(t, settings = {}) {
  const store = await storePage(Object.fromEntries(ALL.map(({ id, ...item }) => [id, item])))
  t.after(() => store.close())
  const internet = await noInternet(t)
  const browser = await trial(t, { settings: { ...store.settings, ...internet.settings, 'custom.webstore.test.key': nameOfStore(shop), 'security.notification_enable_delay': 0, ...settings } })
  const run = (code, ...args) => browser.hands(HELP + `const [${args.map((_, at) => `arg${at}`)}] = args\n` + code, ...args)
  /** Waits until the page shows all of this, and gives back what it shows in the end. */
  const shows = async wanted => {
    for (let n = 0; ; n++) {
      const seen = await browser.page(LOOK)
      if (n > 80 || Object.entries(wanted).every(([part, value]) => seen[part] === value)) return seen
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  /** What our button says in the end. */
  const says = async words => (await shows({ ours: words })).ours
  return {
    ...browser,
    store,
    internet,
    run,
    shows,
    says,
    async go({ id, bare }, wanted = bare ? BARE : FRESH) {
      await browser.goto(`${store.url}/detail/x/${id}`)
      // The line comes a moment later and moves everything under it.
      await browser.page(`while (!document.querySelector('.line')) await new Promise(r => setTimeout(r, 20))`)
      return shows(wanted)
    },
    /** Goes on to another page of the store without loading one, as the real one does. */
    goOn: path => browser.page(`window.go(${JSON.stringify(path)})`),
    /** Presses a button of the page with the mouse. */
    async pressIn(words) {
      const spot = await browser.page(`const r = [...document.querySelectorAll('button')].find(one => one.checkVisibility() && one.textContent.trim().startsWith(${JSON.stringify(words)})).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`)
      await run('const page = box(gBrowser.selectedBrowser); await press([page.left + arg0[0], page.top + arg0[1]])', spot)
    },
  }
}

/** A page of the store as it should be: for an extension that is not here, and when the locked button cannot be found. */
const FRESH = { ours: ADD, locked: false, theirs: false, line: false, send: true, share: true }
const BARE = { ...FRESH, ours: null, locked: null, line: true }

test('the button in the store', { skip, timeout: 120_000 }, async t => {
  const browser = await begin(t, LIMIT)
  const { go, goOn, pressIn, run, says, shows, store } = browser

  await t.test('it stands where the locked one was, and the line about Chrome is gone', async () => {
    assert.deepEqual(await go(painter), FRESH)
    assert.deepEqual(store.asked(), [], 'nothing was fetched before somebody asked for it')
  })

  await t.test('it follows when the page goes on by itself', async () => {
    const empty = { ours: null, locked: null, theirs: false, line: false, send: false, share: false }
    await goOn('/')
    assert.deepEqual(await shows(empty), empty)
    await goOn(`/detail/x/${plain.id}`)
    assert.deepEqual(await shows(FRESH), FRESH)
    await browser.page(`history.go(-2); while (!document.title.startsWith('Painter')) await new Promise(r => setTimeout(r, 20)); await new Promise(r => setTimeout(r, 200))`)
    assert.deepEqual(await shows(FRESH), FRESH)
  })

  await t.test('when the page builds its own button again, ours comes back', async () => {
    await browser.page(`const theirs = [...document.querySelectorAll('button')].find(one => one.textContent === 'Add to Chrome'); const fresh = theirs.cloneNode(true); fresh.style.display = ''; theirs.replaceWith(fresh)`)
    assert.deepEqual(await shows(FRESH), FRESH)
  })

  await t.test('a script of the page cannot press it', async () => {
    await browser.page(`[...document.querySelectorAll('button')].find(one => one.textContent === '${ADD}').click()`)
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.deepEqual(store.asked(), [])
  })

  await t.test('no is a good answer too', async () => {
    await pressIn(ADD)
    const asking = await shows({ ours: COMING })
    await run('await answer(false)')
    assert.deepEqual([asking.ours, asking.locked, await says(ADD), await run('return said()')], [COMING, true, ADD, null])
    assert.deepEqual(store.asked(), [{ id: painter.id, response: 'redirect', agent: 'Mozilla/5.0' }])
  })

  const FROM = [
    'It comes from Google’s Chrome Web Store. Mozilla has not checked it.',
    'It is made for Chrome, so some of it may not work here.',
    'Its new versions come by themselves. For that the browser asks Google’s store every day, so Google can know that you have it.',
  ]
  const words = () =>
    run(`
      await until(question)
      return [...question().querySelectorAll('p, h2, li, strong, .addon-webext-perm-text')].filter(one => one.checkVisibility()).map(one => one.textContent || one.querySelector('moz-checkbox').label)`)

  for (const [name, item, wanted] of [
    ['one that asks for nothing says so', plain, ['It asks for no special permission.']],
    [
      'what it could only ask for later does not work either',
      laterVpn,
      ['What it cannot do here', 'Change your connection, as a VPN does', 'If that is what you want it for, it will not do its work here.', 'It asks for no special permission.'],
    ],
    ['lists that are switched off do not count', modest, ['What it asks for', 'Block parts of a page, such as adverts']],
    [
      'when its lists are too long for the engine, that is said too',
      crowded,
      [
        'What it cannot do here',
        'Stop adverts and whatever else is in its lists, which are too large for this browser',
        'If that is what you want it for, it will not do its work here.',
        'What it asks for',
        'See and change everything on every page',
        'Block parts of a page, such as adverts',
      ],
    ],
  ]) {
    await t.test(`the question: ${name}`, async () => {
      await go(item)
      await pressIn(ADD)
      const seen = await words()
      await run('await answer(false)')
      assert.deepEqual(seen, [...FROM, ...wanted, 'Let it work in private windows too'])
    })
  }

  await t.test('the question says where it comes from, what it cannot do here, and nothing twice', async () => {
    await go(painter)
    await pressIn(ADD)
    assert.deepEqual(await words(), [
      ...FROM,
      'What it cannot do here',
      'Use pages in your place',
      'Capture the sound or the picture of a page',
      'If that is what you want it for, it will not do its work here.',
      'What it asks for',
      'See and change everything on every page',
      'See from the icons which sites you have visited',
      'See which pages you open',
      'Let it work in private windows too',
    ])
  })

  await t.test('yes brings it in, and the button takes it away', async () => {
    await run('await answer(true); await until(said)')
    const added = await shows({ ours: REMOVE })
    const message = await run('const words = said(); await quiet(); return [words, (await here(arg0)).isActive]', painter.id)
    assert.deepEqual([added.locked, message], [false, ['Added: Painter', true]])
    await pressIn(REMOVE)
    assert.equal(await says(ADD), ADD)
    assert.equal(await run('return said()'), 'Removed: Painter')
  })

  await t.test('whoever adds it again right away gets it back as it was, and it stays', async () => {
    store.asked()
    await pressIn(ADD)
    const ours = await says(REMOVE)
    const stays = await run('const words = said(); await quiet(); await wait(400); return [words, Boolean(await here(arg0))]', painter.id)
    assert.deepEqual([ours, stays, store.asked()], [REMOVE, ['Added: Painter', true], []])
  })

  await t.test('whoever comes back to the page finds it as it is now', async () => {
    await browser.page('window.isKept = true')
    await browser.goto(browser.web.url)
    await run('await (await here(arg0)).uninstall()', painter.id)
    await browser.page('history.back()')
    await run('await until(() => gBrowser.selectedTab.label.startsWith("Painter")); await wait(200)')
    assert.deepEqual([await browser.page('return window.isKept'), await says(ADD)], [true, ADD])
  })

  await t.test('with the keyboard alone', async () => {
    await run('gBrowser.selectedBrowser.focus(); await wait(100)')
    const at = () => browser.page('return document.activeElement.textContent.trim()')
    for (let n = 0; n < 12 && (await at()) !== ADD; n++) await run('await key("VK_TAB")')
    const reached = await at()
    await run('await key("KEY_Enter"); await until(question); await wait(200)')
    const waiting = await at()
    const [stops, moved] = await run(`
      const long = question().querySelector('.addon-webext-perm-notification-content')
      long.style.maxHeight = '150px'
      await key('KEY_PageDown')
      const moved = long.scrollTop > 100
      const stops = []
      for (let n = 0; n < 3; n++) { await key('VK_TAB'); const { host } = Services.focus.focusedElement.getRootNode(); stops.push(host.label) }
      long.style.maxHeight = ''
      await key('KEY_Enter')
      await until(said)
      await quiet()
      return [stops, moved]`)
    await says(REMOVE)
    assert.deepEqual([reached, waiting, moved, stops, await at()], [ADD, COMING, true, ['Let it work in private windows too', 'Cancel', 'Add'], REMOVE])
  })

  await t.test('it follows what happens elsewhere, also in a second window', async () => {
    const { value: first } = await browser.send('WebDriver:GetWindowHandle')
    const { handle: second } = await browser.send('WebDriver:NewWindow', { type: 'window', focus: true })
    const to = handle => browser.send('WebDriver:SwitchToWindow', { handle, focus: true })
    await to(second)
    const { ours: before } = await go(painter, { ...FRESH, ours: REMOVE })
    await run('await (await here(arg0)).uninstall()', painter.id)
    const removed = await says(ADD)
    await pressIn(ADD)
    await run('await until(question)')
    await to(first)
    const coming = await says(COMING)
    await to(second)
    await run('await answer(true)')
    await to(first)
    const added = await says(REMOVE)
    assert.deepEqual([before, removed, coming, added], [REMOVE, ADD, COMING, REMOVE])

    // The question goes with its window.
    await run('await (await here(arg0)).uninstall()', painter.id)
    await to(second)
    await says(ADD)
    await pressIn(ADD)
    await run('await until(question)')
    await browser.send('WebDriver:CloseWindow')
    await to(first)
    assert.equal(await says(ADD), ADD)
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('when it does not work out', { skip, timeout: 120_000 }, async t => {
  const browser = await begin(t)
  const { go, goOn, internet, pressIn, run, says, store } = browser

  /** Presses the button, and gives back what the browser says and what the button says after that. */
  const press = async () => {
    await run('await quiet()')
    await pressIn(ADD)
    const said = await run('await until(said); const button = $("#toast .glass-button")?.textContent ?? null; return [said(), button]')
    return [...said, await says(ADD)]
  }
  const LATER = ['The extension did not come this time. Try again in a while.', 'Try again', ADD]

  for (const [name, item, words, button = null] of [
    ['one that is not offered any more', gone, 'The Chrome Web Store does not offer this extension at the moment.'],
    ['a store that gives nothing at the moment', busy, ...LATER],
    ['one that the store has not signed', forged, 'We did not add the extension, because the file that came is not the one that the Chrome Web Store gave out.'],
    ['a package that is another one', swapped, 'We did not add the extension, because the file that came is not the one that the Chrome Web Store gave out.'],
    ['one that the engine refuses', strange, 'This extension cannot work in this browser.'],
    ['an app', app, 'This is an app that works only inside Chrome.'],
    ['a theme', theme, 'This one only changes the look of Chrome. Here the colours are changed in the settings.', 'Colours'],
  ]) {
    await t.test(name, async () => {
      await go(item)
      assert.deepEqual(await press(), [words, button, ADD])
    })
  }

  await t.test('from there the colours are one press away', async () => {
    const section = await run('$("#toast .glass-button").click(); await until(() => $("#settings")); const name = $("#settings .set-title").textContent; $("#settings .glass-close").click(); return name')
    assert.equal(section, 'Appearance')
  })

  await t.test('a full disk is not a broken connection, and it is said until somebody closes it', async () => {
    await go(plain)
    const disk = work => run(`const { IOUtils: disk } = Cu.getGlobalForObject(ChromeUtils.importESModule('resource://custom/webstore.sys.mjs')); ${work}`)
    await disk("disk.usual = [disk.write, disk.getFile]; disk.write = () => Promise.reject(new DOMException('It did not work', 'OperationError'))")
    assert.deepEqual(await press(), LATER)
    const closed = await run('$("#toast .glass-button").focus(); await key("VK_ESCAPE"); return [said(), document.activeElement === gBrowser.selectedBrowser]')
    assert.deepEqual(closed, [null, true], 'Escape closes it, and the keyboard is in the page again')
    await disk('disk.getFile = async () => ({ diskSpaceAvailable: 1000 })')
    const full = 'There is no room on the disk for the extension. Delete something that you do not need and try again.'
    assert.deepEqual(await press(), [full, 'Try again', ADD])
    await disk(';[disk.write, disk.getFile] = disk.usual')
    assert.equal(await run('await wait(6500); return said()'), full)
    // With the next try it does not matter any more.
    await pressIn(ADD)
    assert.equal(await run('await until(question); const words = said(); await answer(false); return words'), null)
  })

  await t.test('a broken connection, and trying once more', async () => {
    await go(cut)
    assert.deepEqual(await press(), ['The extension could not be fetched. See whether you are connected to the internet.', 'Try again', ADD])
    const name = await run('$("#toast .glass-button").click(); await until(question); const name = question().querySelector("b").textContent; await answer(false); return name')
    assert.equal(name, 'Cut off')
  })

  await t.test('whoever closes the page meanwhile has said no', async () => {
    await go(plain)
    // The same page once more, over the first one.
    await run('const first = gBrowser.selectedTab; gBrowser.selectedTab = gBrowser.addTrustedTab(gBrowser.currentURI.spec, { ownerTab: first }); await until(() => gBrowser.selectedTab.label.startsWith("Plain")); await wait(400)')
    await pressIn(ADD)
    const coming = await says(COMING)
    await run('await until(question); gBrowser.removeCurrentTab(); await wait(100)')
    assert.deepEqual([coming, await says(ADD), await run('return said()')], [COMING, ADD, null])

    // And also before anybody could be asked.
    await go(slow)
    await run('const first = gBrowser.selectedTab; gBrowser.selectedTab = gBrowser.addTrustedTab(gBrowser.currentURI.spec, { ownerTab: first }); await until(() => gBrowser.selectedTab.label.startsWith("Slow")); await wait(400)')
    await pressIn(ADD)
    const fetching = await says(COMING)
    await run('gBrowser.removeCurrentTab()')
    assert.deepEqual([fetching, await says(ADD), await run('await wait(300); return [said(), Boolean(question())]')], [COMING, ADD, [null, false]])
  })

  await t.test('one from elsewhere that nobody has checked, in our words and not in those of the engine', async () => {
    const seen = await run(`
      await quiet()
      const install = await AddonManager.getInstallForURL(arg0)
      AddonManager.installAddonFromAOM(gBrowser.selectedBrowser, Services.io.newURI(arg0), install)
      const words = await until(said)
      await wait(300)
      await quiet()
      return [words, $('#notification-popup').state]`, `${store.url}/unsigned.xpi`)
    assert.deepEqual(seen, ['We did not add the extension, because it comes neither from Mozilla nor from the Chrome Web Store.', 'closed'])
  })

  await t.test('the same extension for this browser is named first', async () => {
    await go(twin)
    await pressIn(ADD)
    const card = await run('await until(note); await wait(200); return [note().querySelector(".note-words").textContent, ...[...note().querySelectorAll(".glass-button")].map(one => one.textContent)]')
    assert.deepEqual(card, ['There is a uBlock Origin for this browser too, in Mozilla’s store. It works better here.', 'Add it', 'I want the one for Chrome'])
    assert.deepEqual(store.asked().filter(({ id }) => id === twin.id), [])
    // Nothing leaves this computer in a test, so neither of the two can come.
    internet.asked.length = 0
    const first = await run('note().querySelectorAll(".glass-button")[0].click(); await until(said); return said()')
    assert.deepEqual([first, internet.asked.includes('addons.mozilla.org:443'), await says(ADD)], ['The extension could not be fetched. See whether you are connected to the internet.', true, ADD])
    assert.equal(await run('return $("#notification-popup").state'), 'closed', 'the engine does not say it a second time')
    await run('await quiet()')
    await pressIn(ADD)
    const second = await run('await until(note); await wait(200); note().querySelectorAll(".glass-button")[1].click(); await until(said); return said()')
    assert.equal(second, 'The Chrome Web Store does not offer this extension at the moment.')
  })

  await t.test('whoever calls the card with the keyboard is in it, and Escape leads back', async () => {
    await run('await quiet(); gBrowser.selectedBrowser.focus(); await wait(100)')
    await browser.page(`[...document.querySelectorAll('button')].find(one => one.checkVisibility() && one.textContent.trim() === '${ADD}').focus()`)
    const inCard = await run('await key("KEY_Enter"); await until(note); await until(() => note().contains(document.activeElement)); return document.activeElement.textContent')
    const back = await run('await key("VK_ESCAPE"); await until(() => !note()); return [Boolean(note()), document.activeElement === gBrowser.selectedBrowser]')
    assert.deepEqual([inCard, back, await browser.page('return document.activeElement.textContent.trim()')], ['Add it', [false, true], ADD])
  })

  await t.test('on the page of the small one the large one is not taken away', async () => {
    const large = path.join(browser.profile, 'large.xpi')
    writeFileSync(large, zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'Large shield', version: '1.0', browser_specific_settings: { gecko: { id: 'uBlock0@raymondhill.net' } } }) }))
    await go(small)
    await run('await AddonManager.installTemporaryAddon(await IOUtils.getFile(arg0))', large)
    const seen = await browser.shows({ ours: COVERED, locked: true })
    await pressIn(COVERED)
    const after = await run(`
      await wait(300)
      await openPopup(); const offered = [...popup().querySelectorAll('li .glass-title')].map(one => one.textContent); await closePopup()
      const large = await AddonManager.getAddonByID('uBlock0@raymondhill.net'), stays = [said(), large?.isActive, large?.pendingOperations]
      await large.uninstall()
      return { stays, offered: offered.includes('Small shield') }`)
    assert.deepEqual([seen.ours, seen.locked, after, await says(ADD)], [COVERED, true, { stays: [null, true, 0], offered: false }, ADD])
  })

  await t.test('the card goes when the page goes on', async () => {
    await pressIn(ADD)
    await run('await until(note)')
    await goOn(`/detail/x/${plain.id}`)
    assert.equal(await run('await until(() => !note(), 2000); return Boolean(note())'), false)
  })

  await t.test('without a locked button nothing on the page is touched, and the list offers the extension', async () => {
    const page = await go(bare)
    const row = await run(`
      await openPopup()
      const [row] = popup().querySelectorAll('li')
      const button = row.querySelector('.glass-button'), words = [row.querySelector('.glass-title').textContent, row.querySelector('.glass-note').textContent, button.ariaLabel]
      await press(button)
      await until(question)
      const name = question().querySelector('b').textContent
      await answer(true)
      await until(() => said()?.startsWith('Added'))
      await openPopup()
      const after = [...popup().querySelectorAll('li .glass-title')].map(one => one.textContent)
      await closePopup()
      return { words, name, added: said(), after: after.slice(0, 1), places: after.slice(-2) }`)
    assert.deepEqual(page, BARE)
    assert.deepEqual(row, { words: ['Bare', 'From the Chrome Web Store', 'Add: Bare'], name: 'Bare', added: 'Added: Bare', after: ['Bare'], places: ['Mozilla', 'Chrome Web Store'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('once it is here', { skip, timeout: 120_000 }, async t => {
  // What Mozilla would say about two of its extensions.
  const icons = { 32: 'https://mozilla.invalid/32.png', 64: 'https://mozilla.invalid/64.png' }
  const mozilla = await site({ '/names': { type: 'application/json', body: JSON.stringify({ results: [{ guid: 'uBlock0@raymondhill.net', name: 'Another name', type: 'extension', icons, previews: [], ratings: {} }] }) } })
  t.after(() => mozilla.close())
  const browser = await begin(t, { ...LIMIT, 'extensions.getAddons.get.url': `${mozilla.url}names?guid=%IDS%` })
  const { go, internet, pressIn, run, says, store } = browser
  await go(painter)
  await pressIn(ADD)
  await run('await answer(true); await until(said); await quiet()')
  await says(REMOVE)

  await t.test('the panel at the side has the name of the extension, and the keyboard goes there and back', async () => {
    const seen = await run(`
      const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
      const side = ExtensionParent.apiManager.global.sidebarActionFor(WebExtensionPolicy.getByID(arg0 + '@webstore.invalid').extension)
      // The engine knows it only a moment after the extension has come.
      await until(() => SidebarController.sidebars.has(side.id))
      // As after a press in our list, which is gone then.
      document.activeElement.blur()
      side.triggerAction(window)
      const head = $('#sidebar-box > .glass-bar'), title = head.querySelector('h2')
      await until(() => title.textContent)
      const name = [title.textContent, title.title, head.querySelector('img').src.endsWith('/picture.svg')]
      const inPanel = Boolean(await until(() => document.activeElement === SidebarController.browser))
      head.querySelector('button').focus()
      await key('VK_ESCAPE')
      return { name, inPanel, open: SidebarController.isOpen, inPage: document.activeElement === gBrowser.selectedBrowser }`, painter.id)
    assert.deepEqual(seen, { name: ['Painter', 'Painter', true], inPanel: true, open: false, inPage: true })
  })

  await t.test('the list never says that something works which nobody can rely on here', async () => {
    const seen = await run(`
      const { addFromStore } = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs')
      for (const id of args.slice(1)) {
        const added = addFromStore(id, gBrowser.selectedBrowser)
        await answer(true); await added; await until(said); await quiet()
      }
      await openPopup()
      const rows = Object.fromEntries([...popup().querySelectorAll('[data-state]')].map(one => [one.querySelector('.glass-title').textContent, [one.querySelector('.glass-note').textContent, one.dataset.state]]))
      const puzzle = $('#unified-extensions-button'), { label, tooltipText } = puzzle
      await closePopup()
      const { extension, mozExtensionHostname: host } = WebExtensionPolicy.getByID(args[1] + '@webstore.invalid')
      return { rows, puzzle: [label, tooltipText, puzzle.hasAttribute('data-l10n-id')], proxy: extension.hasPermission('proxy'), host }`, painter.id, vpn.id, crowded.id)
    const { host, ...rest } = seen
    const less = ['Here it does not do all that it does in Chrome', 'less']
    assert.deepEqual(rest, {
      rows: { Painter: less, Crowded: less, Tunnel: ['Here it does not change your connection', 'proxy'] },
      // The engine's name would be another one in other languages.
      puzzle: ['Extensions', 'Extensions', false],
      proxy: false,
    })
    await browser.goto(`moz-extension://${host}/panel.html`)
    assert.deepEqual(await browser.page('return [typeof chrome.proxy.settings.set, typeof chrome.proxy.onRequest]'), ['function', 'undefined'], 'the engine has a way of its own to do it, and that is not there')
  })

  await t.test('the settings tell it apart, and say what it cannot do', async () => {
    const seen = await run(`
      await openPopup(); await press('#addons .popup-head button')
      const row = await until(() => $('#settings [data-addon="' + arg0 + '@webstore.invalid"]'))
      const title = row.closest('section').querySelector('h4').textContent
      await press(row.querySelector('.addon'))
      const more = await until(() => row.querySelector('.addon-more footer') && row.querySelector('.addon-more'))
      const lacks = [...more.querySelectorAll('.addon-lacks li')].map(one => one.textContent)
      const updates = [...more.querySelectorAll('[role="switch"]')].at(-1)
      const on = updates.ariaChecked
      await press(updates)
      const addon = await here(arg0)
      const off = [updates.ariaChecked, AddonManager.shouldAutoUpdate(addon)]
      await press(updates)
      const again = AddonManager.shouldAutoUpdate(addon)
      const places = [...document.querySelectorAll('#settings .set-group:last-child strong')].map(one => one.textContent)
      return { title, lacks, words: updates.querySelector('strong').textContent, on, off, again, places }`, painter.id)
    assert.deepEqual(seen, {
      title: 'From the Chrome Web Store',
      lacks: ['Use pages in your place', 'Capture the sound or the picture of a page'],
      words: 'New versions come by themselves',
      on: 'true',
      off: ['false', false],
      again: true,
      places: ['Mozilla', 'Chrome Web Store'],
    })
  })

  await t.test('its page there is one press away', async () => {
    const address = await run(`
      await press([...$('#settings .addon-more footer').querySelectorAll('button')][0])
      const tab = await until(() => tabs().find(one => one !== gBrowser.tabs[0] && !one.label.startsWith('Page')))
      await until(() => tab.linkedBrowser.currentURI.spec !== 'about:blank' && !tab.hasAttribute('busy'))
      const { displaySpec } = gBrowser.currentURI
      gBrowser.removeTab(tab)
      $('#settings .glass-close').click()
      return displaySpec`)
    assert.equal(address, `https://chromewebstore.google.com/detail/${painter.id}`)
  })

  await t.test('single sites stand there once each, and only while it may not work on all of them', async () => {
    const seen = await run(`
      const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
      const id = arg0 + '@webstore.invalid'
      const added = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs').addFromStore(arg0, gBrowser.selectedBrowser)
      await answer(true); await added; await until(said); await quiet()
      const more = await inSettings(arg0)
      const parts = () => [...more.children].filter(one => one.checkVisibility()).map(one => one.localName).join()
      const beta = async () => (await ExtensionPermissions.get(id)).origins.filter(origin => origin.includes('beta')).length
      const everywhere = parts()
      await press(more.querySelector('[data-sites="all"]'))
      const single = parts()
      const sites = more.querySelector('details')
      await press(sites.querySelector('summary'))
      const rows = [...sites.querySelectorAll('[role="switch"]')], names = rows.map(one => one.textContent)
      const before = await beta()
      rows[1].click()
      await until(async () => !(await beta()))
      return { everywhere, single, names, before, after: await beta(), still: rows[0].ariaChecked }`, traveller.id)
    assert.deepEqual(seen, { everywhere: 'h5,div,footer', single: 'h5,div,footer,details', names: ['alpha.example', 'beta.example'], before: 2, after: 0, still: 'true' })
  })

  await t.test('in a narrow window and in easy mode its buttons keep their words in one line and inside', async () => {
    const wrong = await run(`
      const wrong = []
      for (const [width, easy] of [[480, false], [480, true], [1010, true]]) {
        $('#settings .glass-close')?.click()
        Services.prefs.setBoolPref('custom.easy', easy)
        window.resizeTo(width, 860); await wait(500)
        const more = await inSettings(arg0), buttons = [...more.querySelectorAll('footer button')], words = document.createRange()
        for (const one of buttons) {
          words.selectNodeContents(one)
          if (words.getClientRects().length > 1 || box(one).right > box(more).right) wrong.push([width, easy, one.textContent])
        }
        if (buttons.length !== 3) wrong.push(buttons.length)
      }
      $('#settings .glass-close').click()
      Services.prefs.clearUserPref('custom.easy')
      window.resizeTo(1320, 860); await wait(300)
      return wrong`, traveller.id)
    assert.deepEqual(wrong, [])
  })

  await t.test('whoever comes from Chrome is told what we can offer, and nothing is fetched before that', async () => {
    store.asked()
    internet.asked.length = 0
    const seen = await run(`
      const { offersFor } = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs')
      const offers = await offersFor(args)
      const facts = offers.map(({ add, ...more }) => ({ ...more, add: typeof add }))
      Services.prefs.setStringPref('extensions.getAddons.get.url', 'http://127.0.0.1:1/%IDS%')
      const [without] = await offersFor([args[1]])
      return { facts, without: [without.name, without.image] }`, painter.id, twin.id, plain.id, 'something else')
    assert.deepEqual(seen, {
      facts: [
        { id: painter.id, from: 'chrome', here: true, name: null, image: null, add: 'function' },
        { id: twin.id, from: 'firefox', here: false, name: 'uBlock Origin', image: icons[64], add: 'function' },
        { id: plain.id, from: 'chrome', here: false, name: null, image: null, add: 'function' },
        { id: 'something else', from: null, here: false, name: null, image: null, add: 'function' },
      ],
      without: ['uBlock Origin', null],
    })
    assert.deepEqual([store.asked(), internet.asked.filter(address => /google|addons/.test(address))], [[], []])
  })

  await t.test('what is offered there can be added, and says why it cannot', async () => {
    const seen = await run(`
      const { offersFor } = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs')
      const [good, bad] = await offersFor(args)
      const yes = good.add(gBrowser.selectedBrowser)
      await answer(true)
      const no = await bad.add(gBrowser.selectedBrowser).catch(({ reason }) => reason)
      return [await yes, no, Boolean(await here(args[0]))]`, plain.id, gone.id)
    assert.deepEqual(seen, [true, 'gone', true])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
