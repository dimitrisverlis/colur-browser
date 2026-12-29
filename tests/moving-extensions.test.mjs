// Extensions from another browser: what the window says of each, one question for all of them, and nothing is added before the answer. The
// stores are small ones on this computer (lib/store-page.mjs), and the real ones cannot be reached.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { crx, maker, nameOfExtension, nameOfStore, skip, store as storeKeys, zip } from './lib/crx.mjs'
import { writeLevelDb } from './lib/leveldb.mjs'
import { beside } from './lib/moving.mjs'
import { oldBrowser, oldFirefox, PICTURE, placeOf } from './lib/old-browser.mjs'
import { mozillaStore, noInternet, storePage } from './lib/store-page.mjs'
import { complaints } from './lib/window.mjs'

const shop = storeKeys()
/** One of the store. `more` goes into its manifest, `files` lie beside it, and `set` is what Chrome's settings say about it. */
function extension(name, more = {}, { answer, files, set, id } = {}) {
  const made = maker()
  const manifest = { manifest_version: 3, name, version: '1.4', ...more }
  return { id: id ?? nameOfExtension(made), name, manifest, files, set, answer: answer ?? crx({ 'manifest.json': JSON.stringify(manifest), 'welcome.html': '<!doctype html><title>Welcome</title>', 'work.js': more.background ? WELCOME : '' }, { maker: made, store: shop }) }
}
const WELCOME = `chrome.runtime.onInstalled.addListener(() => chrome.tabs.create({ url: 'welcome.html' }))`

/** One for Firefox, as its maker offers it at Mozilla. */
const forFirefox = (id, name, version, more = {}, script = '') =>
  zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name, version, permissions: ['storage'], background: { scripts: ['work.js'] }, browser_specific_settings: { gecko: { id } }, ...more }), 'work.js': script })

const HELP = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
  const board = () => $('#extensions')
  const is = async words => { if (!(await until(() => board()?.querySelector('h3')?.textContent === words, 14000))) throw new Error('Not there: ' + words + ', but ' + board()?.querySelector('h3')?.textContent) }
  const [WHO, WHICH, MAY, DONE] = ['Where shall they come from?', 'Which ones shall come?', 'What they will be able to do', 'The extensions are here']
  const rows = () => [...board().querySelectorAll('.moving .set-row')]
  const nameOf = one => one.querySelector('strong').textContent
  const rowOf = name => rows().find(one => nameOf(one) === name)
  const isOn = one => one.ariaChecked === 'true'
  /** Its name, what stands below it, and how its switch is or what stands on its button. */
  const about = one => [nameOf(one), one.querySelector('.set-hint')?.textContent ?? '', one.ariaChecked === null ? (one.querySelector('button')?.textContent ?? null) : isOn(one)]
  const switches = () => rows().filter(one => one.ariaChecked !== null)
  // The question comes by itself, so for a moment nothing in it can be pressed.
  const turn = async one => { await until(() => !one.closest('[inert]')); one.scrollIntoView({ block: 'center' }); await press(one) }
  const only = async (...names) => { for (const one of switches()) if (isOn(one) !== names.includes(nameOf(one))) await turn(one) }
  const go = words => push(words, board())
  const main = () => board().querySelector('.moving-go').textContent
  const openBoard = async () => { await fromSettings('Extensions from another browser', 'addons'); await is(WHO) }
  /** The window with those of the only person elsewhere. */
  const look = async () => { await openBoard(); await press(rows()[0]); await is(WHICH) }
  const quiet = async () => { $('#toast:not([hidden]) > .glass-control')?.click(); await wait(100) }
  const inStore = id => id + '@webstore.invalid'
  const here = async id => { const one = await AddonManager.getAddonByID(id); return Boolean(one && !(one.pendingOperations & AddonManager.PENDING_UNINSTALL)) }
  /** What one of them will be able to do, as it stands in the question. */
  const may = name => [...rowOf(name).parentElement.querySelectorAll('li')].map(one => one.textContent)
`

/** Our window beside a Chrome in which Maria has these extensions, and beside whatever else \`make\` puts there. */
async function begin(t, all, { make = () => {}, settings } = {}) {
  const store = await storePage(Object.fromEntries(all.map(({ id, name, answer }) => [id, { name, answer }])))
  t.after(() => store.close())
  const internet = await noInternet(t)
  const had = (maria, some) => maria.choices({}, { extensions: { settings: Object.fromEntries(some.map(({ id, manifest, files, set }) => [id, { ...maria.extension(id, '1.4_0', { 'manifest.json': manifest, ...files }), ...set }])) } })
  const { old, run, ...rest } = await beside(
    t,
    data => {
      make(data)
      if (!all.length) return null
      const chrome = oldBrowser(data, { Default: { name: 'Maria', active_time: Date.now() / 1000 } })
      chrome.people.Default.favourites({ bar: [{ title: 'One', address: 'https://one.test/', added: 1.7e12 }] })
      had(chrome.people.Default, all)
      return chrome
    },
    { settings: { ...store.settings, ...internet.settings, 'custom.webstore.test.key': nameOfStore(shop), 'security.notification_enable_delay': 0, 'security.dialog_enable_delay': 300, ...settings } },
  )
  return { ...rest, store, internet, maria: old?.people.Default, run: (code, ...args) => run(HELP + code, ...args), has: some => had(old.people.Default, some) }
}

const SAME = 'The same one, from Chrome’s store'
const plain = extension('Plain')
/** Chrome has turned this one off by itself, because it is made in the old way. */
const old = extension('Old maker', { manifest_version: 2 }, { set: { disable_reasons: [1 << 23] } })
/** These two are in the list of those with a twin for Firefox (webstore-twins.sys.mjs). It is the one of the first, and the second is another
 * extension. */
const blocker = extension('uBlock Origin', { manifest_version: 2 }, { id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', answer: 204 })
const lite = extension('uBlock Origin Lite', {}, { id: 'ddkjiahejlhfcafbddmgiahcphecmpfh', answer: 204 })

test('the list says of each what is true, and neither store hears of it before somebody asks', { skip, timeout: 60_000 }, async t => {
  const vpn = extension('Tunnel', { permissions: ['proxy'] })
  /** These two have the same twin. */
  const pair = ['gjgfobnenmnljakmhboildkafdkicala', 'ljglajjnnkapghbckkcmodicjhacbfhk'].map((id, at) => extension(`Automate ${at}`, {}, { id, answer: 204 }))
  const { browser, internet, store, run } = await begin(t, [vpn, old, plain, blocker, lite, ...pair])

  const seen = await run(`
    await open(); await push('Bring them', win()); await came(win()); const part = await until(() => panelOf('Extensions')); const { textContent: hint } = part.querySelector('.set-hint')
    await push('Look at them', part); await is(WHICH); return { hint, lines: rows().map(about), main: main(), front: board().contains(document.activeElement) }`)
  assert.deepEqual(seen, {
    // Of two that lead to the same one only one stands there.
    hint: 'There are 5 that can come here too.',
    lines: [
      ['Microsoft Power Automate', 'Its version for Firefox', true],
      ['Old maker', `${SAME}  ·  it was turned off there`, false],
      ['Plain', SAME, true],
      ['Tunnel', 'Here it cannot change your connection', false],
      ['uBlock Origin', 'Its version for Firefox', true],
    ],
    main: 'Bring these 3',
    front: true,
  })

  const chosen = await run(`const states = []; const say = () => states.push([main(), board().querySelector('.moving-go').disabled, switches().filter(isOn).length]); await go('All'); say(); await go('None'); say(); await turn(rowOf('Plain')); say(); return states`)
  assert.deepEqual(chosen, [['Bring these 5', false, 5], ['Bring these 0', true, 0], ['Bring it', false, 1]])
  assert.deepEqual([store.asked(), internet.asked.filter(address => /addons\.mozilla|chromewebstore/.test(address))], [[], []])
  assert.deepEqual(await complaints(browser), [])
})

test('one question for all of them, and nothing is added before the answer', { skip, timeout: 60_000 }, async t => {
  const films = extension('Films', { permissions: ['tabs', 'tabCapture'], host_permissions: ['https://*.films.test/*', 'https://songs.test/*'], background: { service_worker: 'work.js' } })
  const busy = extension('Busy', {}, { answer: 429 })
  const helper = extension('Helper', { permissions: ['debugger', 'storage'] })
  const { browser, store, run } = await begin(t, [plain, old, films, busy, helper])

  await t.test('it says what each will be able to do, and where', async () => {
    const seen = await run(
      `await look(); await only('Plain', 'Old maker', 'Films', 'Busy'); await go('Bring these 4'); await is(MAY)
       return { may: rows().map(one => [nameOf(one), isOn(one), ...may(nameOf(one))].join(' | ')), main: main(), isHere: await Promise.all(args.map(id => here(inStore(id)))), store: board().querySelector('.moving').textContent.includes('Mozilla has not checked') }`,
      ...[plain, old, films].map(({ id }) => id),
    )
    assert.deepEqual(seen, {
      may: [
        'Films | true | See and change everything on these 2 sitesfilms.test, songs.test | See which pages you open | What it cannot do here: Capture the sound or the picture of a page',
        'Old maker | true | It asks for no special permission.',
        'Plain | true | It asks for no special permission.',
      ],
      main: 'Add these 3',
      isHere: [false, false, false],
      store: true,
    })
    assert.deepEqual(store.asked().map(({ id }) => id).sort(), [plain, old, films, busy].map(({ id }) => id).sort())
  })

  await t.test('only those that are wanted come, and whoever is reading stays where they are', async () => {
    const seen = await run(
      `const before = used(); await turn(rowOf('Old maker')); await go('Add these 2'); await is(DONE); const result = rows().map(about)
       const welcomes = await until(() => gBrowser.tabs.filter(({ linkedBrowser }) => linkedBrowser.currentURI.spec.endsWith('/welcome.html')).length); await wait(600)
       return { lines: result, isHere: await Promise.all(args.map(id => here(inStore(id)))), welcomes, stays: used() === before }`,
      ...[plain, old, films].map(({ id }) => id),
    )
    assert.deepEqual(seen, {
      lines: [
        ['Busy', 'The extension did not come this time. Try again in a while.', null],
        ['Films', 'Added', null],
        ['Old maker', 'Not added', null],
        ['Plain', 'Added', null],
      ],
      isHere: [true, false, true],
      welcomes: 1,
      stays: true,
    })
  })

  await t.test('only what did not come is asked for again', async () => {
    const seen = await run(`await go('Try again'); await is('None of them was added'); return rows().map(about)`)
    assert.deepEqual(seen, [['Busy', 'The extension did not come this time. Try again in a while.', null]])
    assert.deepEqual(store.asked().map(({ id }) => id), [busy.id])
  })

  await t.test('those that are here already are named apart', async () => {
    const seen = await run(`await go('Close'); await look(); return [switches().map(nameOf), rows().filter(one => one.ariaChecked === null).map(about)]`)
    assert.deepEqual(seen, [['Busy', 'Helper', 'Old maker'], [['Films', 'You have it already', null], ['Plain', 'You have it already', null]]])
  })

  await t.test('one that uses pages in the place of the person asks on its own', async () => {
    const seen = await run(
      `const question = () => ($('#notification-popup').state === 'open' ? $('#notification-popup popupnotification') : null)
       const right = async () => (await ExtensionPermissions.get(inStore(args[0]))).permissions.includes('debugger')
       await only('Helper'); await go('Bring it'); await is('None of them was added'); const line = about(rowOf('Helper')); const before = [await here(inStore(args[0])), await right()]
       await go('See what it asks for'); await until(question); await wait(300); const words = question().textContent.includes('Helper'); question().button.click()
       await is(DONE); return { line, before, words, after: [about(rowOf('Helper'))[1], await here(inStore(args[0])), await right()] }`,
      helper.id,
    )
    assert.deepEqual(seen, { line: ['Helper', 'It can use pages in your place, so it asks on its own.', 'See what it asks for'], before: [false, false], words: true, after: ['Added', true, true] })
  })

  await t.test('one that somebody removes and brings again right away stays', async () => {
    const seen = await run(
      // As the settings remove it. What it has stored goes only with the message.
      `await go('Close'); await BrowserAddonUI.removeAddon(inStore(args[0])); await until(() => said()?.startsWith('Removed'))
       await look(); await only('Plain'); await go('Bring it'); await is(MAY); await go('Add it'); await is(DONE); await quiet(); await wait(1200)
       const one = await AddonManager.getAddonByID(inStore(args[0])); return [Boolean(one), one?.pendingOperations]`,
      plain.id,
    )
    assert.deepEqual(seen, [true, 0])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !/WebstoreError/.test(one)), []))
})

test('whoever closes the window, says no, or does something else meanwhile', { skip, timeout: 60_000 }, async t => {
  // The store takes its time with this one, until the test lets it go on.
  const slow = extension('Slow')
  const { answer: pack } = slow
  const waiting = []
  slow.answer = response => waiting.push(response)
  const arrives = async time => {
    while (waiting.length < time) await new Promise(resolve => setTimeout(resolve, 50))
    waiting.at(-1).writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(pack)
  }
  const { browser, run } = await begin(t, [plain, slow])

  await t.test('closed while they come: nothing is added, and it can be asked for again', async () => {
    const seen = await run(
      `const far = () => board().querySelector('.several-progress .set-hint').textContent
       await look(); await go('Bring these 2'); await is('They are coming…'); await until(() => far() === '1 of 2'); const how = far()
       await go('Cancel'); await until(() => !board()); await wait(300); return { how, none: [await here(inStore(args[0])), await here(inStore(args[1]))], left: (await AddonManager.getAllInstalls()).map(({ name }) => name) }`,
      plain.id,
      slow.id,
    )
    assert.deepEqual(seen, { how: '1 of 2', none: [false, false], left: [] })
    // The store sees that nobody waits for it any more.
    assert.ok(waiting.every(({ destroyed, closed }) => destroyed || closed))
    // This time it comes.
    const again = run(`await look(); await go('Bring these 2'); await is(MAY); await go('Add these 2'); await is(DONE); return rows().map(about)`)
    await arrives(2)
    assert.deepEqual(await again, [['Plain', 'Added', null], ['Slow', 'Added', null]])
    await run(`for (const id of args) await (await AddonManager.getAddonByID(inStore(id))).uninstall()`, plain.id, slow.id)
  })

  await t.test('no is no, and the question waits for whoever has put the window away', async () => {
    await run(`await look(); await only('Slow'); await go('Bring it'); board().querySelector('.glass-minimise').click(); await until(() => board().hasAttribute('away'))`)
    await arrives(3)
    const seen = await run(
      `const words = await until(() => said()); const isAway = board().hasAttribute('away'); await push('Open', $('#toast')); await until(() => !board().hasAttribute('away')); await is(MAY)
       await go('No'); await until(() => !board()); await wait(500); return { words, isAway, isHere: await here(inStore(args[0])) }`,
      slow.id,
    )
    assert.deepEqual(seen, { words: 'The extensions wait for your answer', isAway: true, isHere: false })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !/WebstoreError/.test(one)), []))
})

test('one strange extension does not take the others away', { skip, timeout: 60_000 }, async t => {
  const odd = (name, more, how) => extension(name, more, { answer: 204, ...how })
  const nameless = odd('__MSG_appName__', { default_locale: 'en' }, { files: { '_locales/en/messages.json': { appname: null } } })
  const strange = [
    odd('Back slash', { icons: { 48: 'icons\\a.png' } }, { files: { 'icons/a.png': PICTURE } }),
    odd('No pictures', { icons: null }),
    odd('Odd picture', { icons: { 48: 5 } }),
    odd('Way out', { icons: { 48: '../../../../Preferences.png' } }),
    odd('l'.repeat(300)),
    odd('No folder', {}, { set: { path: 5 } }),
    nameless,
  ]
  const { data, has, run } = await begin(t, [plain, ...strange])
  const ASK = `const { extensionsFor } = ChromeUtils.importESModule('resource://custom/old-extensions.sys.mjs'); const found = await extensionsFor(await person('Default'))`

  await t.test('each stands there with what can be read of it', async () => {
    const seen = await run(`${ASK}; return found.map(({ name, image }) => [name, Boolean(image)])`)
    const expected = [['Back slash', true], ['No pictures', false], ['Odd picture', false], ['Way out', false], ['l'.repeat(100), false], ['Plain', false], [nameless.id, false]]
    const byName = ([a], [b]) => (a < b ? -1 : 1)
    assert.deepEqual(seen.sort(byName), expected.sort(byName))
  })

  await t.test('another extension that does the same work is called by its own name', async () => {
    has([lite])
    assert.deepEqual(await run(`await look(); return rows().map(about)`), [['uBlock Origin Lite', 'Here there is uBlock Origin instead', true]])
  })

  await t.test('when that one is here already it says so, and does not speak of the other', async () => {
    const file = path.join(data, 'blocker.xpi')
    writeFileSync(file, forFirefox('uBlock0@raymondhill.net', 'uBlock Origin', '1'))
    const seen = await run(`await AddonManager.installTemporaryAddon(await IOUtils.getFile(args[0])); await look(); return [rows().map(about), board().querySelectorAll('.moving-go').length]`, file)
    assert.deepEqual(seen, [[['uBlock Origin Lite', 'You already have uBlock Origin', null]], 0])
  })
})

/** What Firefox and its relatives write down of their extensions, and the package of each. */
function hadInFirefox(folder, all) {
  mkdirSync(path.join(folder, 'extensions'), { recursive: true })
  writeFileSync(path.join(folder, 'places.sqlite'), '')
  const addons = all.map(({ id, name, isOn = true, ...more }) => ({ id, type: 'extension', location: 'app-profile', defaultLocale: { name }, active: isOn, userDisabled: !isOn, icons: { 48: 'a.png' }, ...more }))
  writeFileSync(path.join(folder, 'extensions.json'), JSON.stringify({ schemaVersion: 37, addons }))
  for (const { id, name, version = '1.0' } of all) if (/^[\w@.{}-]+$/.test(id)) writeFileSync(path.join(folder, 'extensions', `${id}.xpi`), forFirefox(id, name, version))
}

test('from a Firefox and from browsers that were built from it', { skip, timeout: 60_000 }, async t => {
  const mozilla = await mozillaStore(t, { 'notes@test.invalid': forFirefox('notes@test.invalid', 'Notes', '2.0') })
  const { browser, run, store } = await begin(t, [plain], {
    settings: mozilla.settings,
    make(data) {
      hadInFirefox(oldFirefox(data), [
        { id: 'notes@test.invalid', name: 'Notes' },
        { id: 'gone@test.invalid', name: 'No longer offered' },
        { id: 'off@test.invalid', name: 'Turned off', isOn: false },
        { id: `${plain.id}@webstore.invalid`, name: 'Plain' },
        { id: '..\\..\\elsewhere@test.invalid', name: 'Way out' },
        { id: 'own@mozilla.test', name: 'A part of the browser', location: 'app-builtin' },
        { id: 'colours@test.invalid', name: 'Colours', type: 'theme' },
      ])
      const zen = placeOf(data, 'Zen')
      hadInFirefox(path.join(zen, 'Profiles', 'one'), [{ id: 'calm@test.invalid', name: 'Calm' }])
      writeFileSync(path.join(zen, 'profiles.ini'), '[Profile0]\r\nName=one\r\nIsRelative=1\r\nPath=Profiles/one\r\n')
    },
  })

  await t.test('all of these browsers stand there, and only what somebody has added', async () => {
    const seen = await run(`await openBoard(); const people = rows().map(nameOf).sort(); await press(rowOf('Firefox')); await is(WHICH); return { people, lines: rows().map(about) }`)
    assert.deepEqual(seen, {
      people: ['Firefox', 'Maria', 'Zen'],
      lines: [
        ['No longer offered', 'The same one, from Mozilla’s store', true],
        ['Notes', 'The same one, from Mozilla’s store', true],
        ['Plain', SAME, true],
        ['Turned off', 'The same one, from Mozilla’s store  ·  it was turned off there', false],
      ],
    })
    assert.deepEqual(mozilla.asked(), [])
  })

  await t.test('the newest version comes, and without one the file that lies there', async () => {
    const seen = await run(`await go('Bring these 3'); await is(MAY); await go('Add these 3'); await is(DONE); return [rows().map(about), await Promise.all(['notes@test.invalid', 'gone@test.invalid', inStore(args[0])].map(async id => (await AddonManager.getAddonByID(id))?.version))]`, plain.id)
    assert.deepEqual(seen, [[['No longer offered', 'Added', null], ['Notes', 'Added', null], ['Plain', 'Added', null]], ['2.0', '1.0', '1.4']])
    assert.deepEqual([mozilla.asked().sort(), store.asked().map(({ id }) => id)], [['gone@test.invalid', 'notes@test.invalid'], [plain.id]])
  })

  await t.test('somebody can go back and take another one', async () => {
    const seen = await run(`await openBoard(); await press(rowOf('Firefox')); await is(WHICH); await go('Back'); await is(WHO); await press(rowOf('Zen')); await is(WHICH); await go('Bring it'); await is(MAY); await go('Add it'); await is(DONE); return (await AddonManager.getAddonByID('calm@test.invalid'))?.version`)
    assert.equal(seen, '1.0')
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !/The engine refused it/.test(one)), []))
})

test('the settings of those that are known come along, and nothing else of theirs', { skip, timeout: 60_000 }, async t => {
  const [DARK, SKIP, NOTES] = ['addon@darkreader.org', 'sponsorBlocker@ajay.app', 'notes@test.invalid']
  // They have begun with settings of their own before those from there come.
  const own = `browser.runtime.onInstalled.addListener(() => browser.storage.sync.set({ enabled: true, theme: { mode: 1 }, minDuration: 0 }))`
  const mozilla = await mozillaStore(t, { darkreader: forFirefox(DARK, 'Dark Reader', '5', {}, own), [SKIP]: forFirefox(SKIP, 'SponsorBlock', '6', {}, own), [NOTES]: forFirefox(NOTES, 'Notes', '1') })
  const reader = extension('Dark Reader', {}, { id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', answer: 204 })
  const { maria, run } = await begin(t, [reader], {
    settings: mozilla.settings,
    make(data) {
      const folder = oldFirefox(data)
      hadInFirefox(folder, [{ id: SKIP, name: 'SponsorBlock' }, { id: NOTES, name: 'Notes' }])
      const database = new DatabaseSync(path.join(folder, 'storage-sync-v2.sqlite'))
      database.exec('CREATE TABLE storage_sync_data (ext_id TEXT NOT NULL PRIMARY KEY, data TEXT, sync_change_counter INTEGER NOT NULL DEFAULT 1)')
      const put = database.prepare('INSERT INTO storage_sync_data (ext_id, data) VALUES (?, ?)')
      put.run(SKIP, JSON.stringify({ minDuration: 7, userID: 'known by this', payments: { licenseKey: 'paid' } }))
      put.run(NOTES, JSON.stringify({ token: 'signed in' }))
      database.close()
    },
  })
  const words = value => Buffer.from(JSON.stringify(value))
  const dark = [['theme', { mode: 0, brightness: 90 }], ['enabledFor', ['news.test']], ['location', { latitude: 37.98 }], ['somethingNew', 1]]
  writeLevelDb(path.join(maria.folder, 'Sync Extension Settings', reader.id), { newer: dark.map(([name, value]) => [Buffer.from(name), words(value)]) })

  const LOOK = `const { extensionStorageSync } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageSync.sys.mjs'); const stored = async id => { const policy = await until(() => WebExtensionPolicy.getByID(id)?.extension && WebExtensionPolicy.getByID(id)); await policy.readyPromise; return extensionStorageSync.get(policy.extension, null) }`
  const seen = await run(
    `${LOOK}; await openBoard(); await press(rowOf('Maria')); await is(WHICH); await go('Bring it'); await is(MAY); await go('Add it'); await is(DONE); const first = rows().map(about)
     await openBoard(); await press(rowOf('Firefox')); await is(WHICH); await go('Bring these 2'); await is(MAY); await go('Add these 2'); await is(DONE); await wait(500)
     return { first, second: rows().map(about), kept: await Promise.all(args.map(stored)) }`,
    DARK,
    SKIP,
    NOTES,
  )
  const WITH = 'Added, with the settings that it had there'
  assert.deepEqual([...seen.first, ...seen.second], [['Dark Reader', WITH, null], ['Notes', 'Added', null], ['SponsorBlock', WITH, null]])
  const [darkReader, sponsorBlock, notes] = seen.kept
  assert.deepEqual(darkReader, { enabled: true, theme: { mode: 0, brightness: 90 }, enabledFor: ['news.test'], minDuration: 0 })
  assert.deepEqual(sponsorBlock, { enabled: true, theme: { mode: 1 }, minDuration: 7 })
  assert.deepEqual(notes, {})
})
