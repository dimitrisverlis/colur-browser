// Moving in: the extensions that somebody had in Chrome. The store is a small one on this computer (lib/store-page.mjs), and
// Mozilla's cannot be reached.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { crx, maker, nameOfExtension, nameOfStore, skip, store as storeKeys, zip } from './lib/crx.mjs'
import { beside } from './lib/moving.mjs'
import { oldBrowser, PICTURE } from './lib/old-browser.mjs'
import { noInternet, storePage } from './lib/store-page.mjs'
import { complaints } from './lib/window.mjs'

const shop = storeKeys()
/** One of the store. `more` goes into its manifest, `files` lie beside it, and `set` is what Chrome's settings say about it. */
function extension(name, more = {}, { answer, files, set, id } = {}) {
  const made = maker()
  const manifest = { manifest_version: 3, name, version: '1.4', ...more }
  return { id: id ?? nameOfExtension(made), name, manifest, files, set, answer: answer ?? crx({ 'manifest.json': JSON.stringify(manifest) }, { maker: made, store: shop }) }
}

/** What it is for does not work here. */
const vpn = extension('Tunnel', { permissions: ['proxy'] })
/** Chrome has turned this one off by itself, because it is made in the old way. */
const old = extension('Old maker', { manifest_version: 2 }, { set: { disable_reasons: [1 << 23] } })
const plain = extension('Plain')
/** The store answers after a while that it gives nothing now. */
const nothing = response => setTimeout(() => response.writeHead(429).end(), 900)
const [busy, busier] = ['Busy', 'Busy too'].map(name => extension(name, {}, { answer: nothing }))
/** These two are in the list of those with a twin for Firefox (webstore-twins.sys.mjs). It is the one of the first, and the
 * second is another extension. */
const blocker = extension('uBlock Origin', { manifest_version: 2 }, { id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', answer: 204 })
const lite = extension('uBlock Origin Lite', {}, { id: 'ddkjiahejlhfcafbddmgiahcphecmpfh', answer: 204 })
/** These two have the same twin. */
const pair = ['gjgfobnenmnljakmhboildkafdkicala', 'ljglajjnnkapghbckkcmodicjhacbfhk'].map((id, at) => extension(`Automate ${at}`, {}, { id, answer: 204 }))

const HELP = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const question = () => ($('#notification-popup').state === 'open' ? $('#notification-popup popupnotification') : null)
  const answer = async yes => { await until(question); await wait(150); question()[yes ? 'button' : 'secondaryButton'].click(); await until(() => !question()) }
  const quiet = async () => { $('#toast:not([hidden]) > .glass-control')?.click(); await wait(100) }
  const inList = () => [...panelOf('Extensions').querySelectorAll('.set-row')].slice(1)
  const rowOf = name => inList().find(one => one.querySelector('strong').textContent === name)
  const about = one => [one.querySelector('strong').textContent, one.querySelector('.set-hint').textContent, one.querySelector('button')?.textContent ?? null]
  const look = async () => { await openAgain(); await until(() => panelOf('Extensions')); await push('Look at them', panelOf('Extensions')) }
  const add = name => push('Add', rowOf(name))
  const here = id => AddonManager.getAddonByID(id + '@webstore.invalid')
`

/** Our window beside a Chrome in which Maria has these extensions. */
async function begin(t, all) {
  const store = await storePage(Object.fromEntries(all.map(({ id, name, answer }) => [id, { name, answer }])))
  t.after(() => store.close())
  const internet = await noInternet(t)
  const had = (maria, some) => maria.choices({}, { extensions: { settings: Object.fromEntries(some.map(({ id, manifest, files, set }) => [id, { ...maria.extension(id, '1.4_0', { 'manifest.json': manifest, ...files }), ...set }])) } })
  const { old, run, ...rest } = await beside(
    t,
    data => {
      const chrome = oldBrowser(data, { Default: { name: 'Maria', active_time: Date.now() / 1000 } })
      chrome.people.Default.favourites({ bar: [{ title: 'One', address: 'https://one.test/', added: 1.7e12 }] })
      had(chrome.people.Default, all)
      return chrome
    },
    { settings: { ...store.settings, ...internet.settings, 'custom.webstore.test.key': nameOfStore(shop), 'security.notification_enable_delay': 0 } },
  )
  return { ...rest, store, run: (code, ...args) => run(HELP + code, ...args), has: some => had(old.people.Default, some) }
}

test('the extensions of whoever comes from Chrome', { skip, timeout: 60_000 }, async t => {
  const { browser, store, run } = await begin(t, [vpn, old, plain, busy, busier, blocker, lite, ...pair])
  const SAME = 'The same one, from Chrome’s store'

  await t.test('the list says of each what is true, and promises nothing that nobody has looked up', async () => {
    const seen = await run(`
      await open(); await push('Bring them', win()); await came(win()); const { textContent: hint } = (await until(() => panelOf('Extensions'))).querySelector('.set-hint')
      await push('Look at them', panelOf('Extensions')); return { hint, lines: inList().map(about) }`)
    assert.deepEqual(seen, {
      // Of two that lead to the same one only one stands there.
      hint: 'There are 7 that you can ask for here too.',
      lines: [
        ['Busy', SAME, 'Add'],
        ['Busy too', SAME, 'Add'],
        ['Microsoft Power Automate', 'Its version for Firefox', 'Add'],
        ['Old maker', `${SAME}  ·  it was turned off there`, 'Add'],
        ['Plain', SAME, 'Add'],
        ['Tunnel', 'Here it cannot change your connection', 'Add'],
        ['uBlock Origin', 'Its version for Firefox', 'Add'],
      ],
    })
    assert.deepEqual(store.asked(), [])
  })

  await t.test('one that somebody removes and adds again right away stays', async () => {
    const seen = await run(
      `await add('Plain'); await answer(true); await until(() => rowOf('Plain').textContent.includes('Done')); const first = rowOf('Plain').textContent, { textContent: left } = panelOf('Extensions').querySelector('.set-hint')
       // As the settings remove it. What it has stored goes only with the message.
       await BrowserAddonUI.removeAddon(args[0] + '@webstore.invalid'); await until(() => said()?.startsWith('Removed')); await look(); const [, , offered] = about(rowOf('Plain'))
       await add('Plain'); await answer(true); await until(() => said()?.startsWith('Added')); await wait(1200); const one = await here(args[0])
       return { first, left, offered, stays: Boolean(one), pending: one?.pendingOperations }`,
      plain.id,
    )
    assert.deepEqual(seen, { first: 'PlainYou have it alreadyDone', left: 'There are 6 that you can ask for here too.', offered: 'Add', stays: true, pending: 0 })
  })

  await t.test('one that somebody removes and leaves alone goes', async () => {
    const seen = await run(`await quiet(); await BrowserAddonUI.removeAddon(args[0] + '@webstore.invalid'); await until(() => said()?.startsWith('Removed')); const isLeaving = Boolean(await here(args[0])); await quiet(); return { isLeaving, isGone: await until(async () => !(await here(args[0]))) }`, plain.id)
    assert.deepEqual(seen, { isLeaving: true, isGone: true })
  })

  await t.test('why the one for Firefox did not come is said once, where it was asked for', async () => {
    const seen = await run(`await quiet(); await look(); await add('uBlock Origin'); await until(() => about(rowOf('uBlock Origin'))[1].includes('fetched')); await wait(700); return { line: about(rowOf('uBlock Origin')), said: said() }`)
    assert.deepEqual(seen, { line: ['uBlock Origin', 'The extension could not be fetched. See whether you are connected to the internet.', 'Add'], said: null })
  })

  await t.test('whoever has closed the window hears all the same that it did not come, and can try again', async () => {
    const seen = await run(`await quiet(); await look(); await add('Busy'); $('#moving .glass-close').click(); const isClosed = !win(); await until(said); const words = said(), { textContent: way } = $('#toast .glass-button'); $('#toast .glass-button').click(); await wait(300); const isQuiet = !said(); await until(said); const again = said(); await quiet(); return { isClosed, words, way, isQuiet, again }`)
    const words = 'The extension did not come this time. Try again in a while.'
    assert.deepEqual(seen, { isClosed: true, words, way: 'Try again', isQuiet: true, again: words })
  })

  await t.test('when two did not come it says so of both, and both are asked for again', async () => {
    store.asked()
    const seen = await run(`
      await look(); await add('Busy'); await add('Busy too'); $('#moving .glass-close').click(); await until(() => said()?.startsWith('2')); const words = said()
      $('#toast .glass-button').click(); await wait(300); await until(() => said()?.startsWith('2')); const again = said(); await quiet(); return { words, again }`)
    assert.deepEqual(seen, { words: '2 extensions did not come', again: '2 extensions did not come' })
    assert.deepEqual(store.asked().map(({ id }) => id), [busy.id, busier.id, busy.id, busier.id])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !/WebstoreError|could not|uBlock/.test(one)), []))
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
    const seen = await run(`${ASK}; await open(); await push('Bring them', win()); await came(win()); await until(() => panelOf('Extensions')); await push('Look at it', panelOf('Extensions')); return { all: found.length, hint: panelOf('Extensions').querySelector('.set-hint').textContent, lines: inList().map(about) }`)
    assert.deepEqual(seen, { all: 1, hint: 'There is one that you can ask for here too.', lines: [['uBlock Origin Lite', 'Here there is uBlock Origin instead', 'Add']] })
  })

  await t.test('when that one is here already it says so, and does not speak of the other', async () => {
    const file = path.join(data, 'blocker.xpi')
    writeFileSync(file, zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'uBlock Origin', version: '1', browser_specific_settings: { gecko: { id: 'uBlock0@raymondhill.net' } } }) }))
    const seen = await run(`await AddonManager.installTemporaryAddon(await IOUtils.getFile(args[0])); await openAgain(); await until(() => panelOf('Extensions')); await push('Look at it', panelOf('Extensions')); return { hint: panelOf('Extensions').querySelector('.set-hint').textContent, lines: inList().map(about) }`, file)
    assert.deepEqual(seen, { hint: 'There is nothing left to ask for here.', lines: [['uBlock Origin Lite', 'You already have uBlock Origin', null]] })
  })
})
