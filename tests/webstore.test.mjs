// Extensions from the Chrome Web Store: which packages come in and which do not, how new versions follow, what the store says
// about bad ones, and who hears of all this. The makers, the store and its packages exist only while this runs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'
import { crx, maker, nameOfExtension, nameOfStore, store, zip } from './lib/crx.mjs'
import { complaints, trial } from './lib/window.mjs'

const sold = store()
const idOf = made => `${nameOfExtension(made)}@webstore.invalid`

/** The files of a small extension that writes down which version came first and which one runs now. */
const files = (version, more = {}, others = {}) => ({
  'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Kind helper', version, background: { service_worker: 'work.js' }, permissions: ['storage'], ...more }),
  'work.js': `chrome.storage.local.get('first').then(({ first = '${version}' }) => chrome.storage.local.set({ first, now: '${version}' }))`,
  ...others,
})
const pack = (made, ...what) => crx(files(...what), { maker: made, store: sold })

/** Answers what the store is asked, and keeps every question. `offers` is { 32 letters: { version, bytes, hash, marks } }. */
function smallStore(home = '') {
  const offers = {}
  const asked = []
  const answer = (request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://store')
    asked.push({ url: request.url, headers: request.headers })
    if (pathname === '/crx') {
      const id = new URLSearchParams(searchParams.get('x')).get('id')
      if (searchParams.get('response') === 'redirect') return response.writeHead(302, { location: `${home}/moved/${id}` }).end()
      const { version, bytes, hash = createHash('sha256').update(bytes ?? '').digest('hex'), marks = '' } = offers[id]
      const news = bytes ? `status="ok" version="${version}" codebase="${home || `http://${request.headers.host}`}/moved/${id}" hash_sha256="${hash}"` : 'status="noupdate"'
      return response.writeHead(200, { 'content-type': 'text/xml' }).end(`<?xml version="1.0"?><gupdate xmlns="http://www.google.com/update2/response" protocol="2.0"><app appid="${id}" status="ok"><updatecheck ${marks} ${news}/></app></gupdate>`)
    }
    const [, place, id] = pathname.split('/')
    // Files can lie on another computer than the answer says.
    if (place === 'moved') return response.writeHead(302, { location: `/file/${id}` }).end()
    return response.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(offers[id].bytes)
  }
  return {
    answer,
    /** What the store has now about this extension. Without a package it does not offer it. */
    offer: (made, version, bytes = version && pack(made, version), more = {}) => (offers[nameOfExtension(made)] = { version, bytes, ...more }),
    asked: () => asked.splice(0),
  }
}

async function listen(answer) {
  const server = http.createServer(answer)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    port: server.address().port,
    server,
    close: () => {
      server.closeAllConnections()
      return new Promise(resolve => server.close(resolve))
    },
  }
}

const believes = {
  'custom.guide.done': true,
  'custom.webstore.test.key': nameOfStore(sold),
  'intl.locale.requested': 'en-US',
  // The engine would look for new versions by itself half a minute after the start.
  'app.update.lastUpdateTime.addon-background-update-timer': Math.floor(Date.now() / 1000),
  // Together with them it would fetch the parts for films and calls.
  'media.gmp-provider.enabled': false,
}

const INSIDE = `
  const { AddonManager, AddonManagerPrivate } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
  const { ExtensionStorageIDB } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs')
  const { ExtensionsUI } = ChromeUtils.importESModule('resource:///modules/ExtensionsUI.sys.mjs')
  const { XPIExports } = ChromeUtils.importESModule('resource://gre/modules/addons/XPIExports.sys.mjs')
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (test, ms = 10_000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await pause(40) } }
  const bring = async (where, source = 'webstore') => {
    const install = await AddonManager.getInstallForFile(await IOUtils.getFile(where), null, { source })
    if (install.error) return { error: install.error }
    const { id, version, signedState, isActive } = await install.install()
    return { id, version, signedState, isActive }
  }
  /** What it has written down. */
  const written = async id => {
    await (await until(() => WebExtensionPolicy.getByID(id))).readyPromise
    const { extension } = WebExtensionPolicy.getByID(id)
    const storage = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension))
    return until(async () => { const all = await storage.get(null); return all.now === extension.version && all })
  }
  const about = async id => { const { version, signedState, isActive } = await AddonManager.getAddonByID(id); return [version, signedState, isActive] }
  /** Whatever the browser still knows about one: settings that name it, its permissions, its place in the list, and its files. */
  const tracesOf = async id => {
    const { prefs } = Services, name = id.slice(0, 32)
    const files = await IOUtils.getChildren(PathUtils.join(PathUtils.profileDir, 'extensions'), { ignoreAbsent: true })
    return [
      ...prefs.getChildList('').filter(one => prefs.prefHasUserValue(one) && (one.includes(name) || (prefs.getPrefType(one) === prefs.PREF_STRING && prefs.getStringPref(one).includes(name)))),
      ...Object.values(await ExtensionPermissions.get(id)).flat(),
      ...[...XPIExports.XPIInternal.XPIStates.locations()].filter(one => one.has(id)).map(one => one.name),
      ...files.filter(one => one.includes(name)),
      ...((await AddonManager.getAddonByID(id)) ? ['itself'] : []),
    ]
  }
  /** Only a build for tests can be told not to ask for a signature. */
  const unsigned = async work => { Services.prefs.setBoolPref('xpinstall.signatures.required', false); const seen = await work(); Services.prefs.clearUserPref('xpinstall.signatures.required'); return seen }
  /** The engine looks for new versions, as once a day, and brings in what there is or waits for an answer. */
  const day = async () => {
    const coming = new Set()
    const gone = install => void coming.delete(install)
    const listener = { onDownloadStarted: install => void coming.add(install), onDownloadFailed: gone, onInstallFailed: gone, onInstallPostponed: gone, onInstallEnded: gone }
    AddonManager.addInstallListener(listener)
    await AddonManagerPrivate.backgroundUpdateCheck()
    await until(() => coming.size === ExtensionsUI.updates.size)
    AddonManager.removeInstallListener(listener)
  }
`

const isRelease = (process.env.BUILD ?? 'release') !== 'quick'

// One after the other: they share one screen, and whichever opens takes the keyboard from the others. A small window of ours closes then.
describe('extensions from the Chrome Web Store', { concurrency: 1, skip: isRelease && 'only the quick build believes a store of our own' }, () => {
  test('which packages come in', { timeout: 90_000 }, async t => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'packages-'))
    const browser = await launch({ settings: believes })
    t.after(async () => {
      await browser.close()
      rmSync(folder, { recursive: true })
    })
    const run = (code, ...args) => browser.chrome(INSIDE + code, ...args)
    const bring = bytes => {
      const where = path.join(folder, 'package.crx')
      writeFileSync(where, bytes)
      return run('return bring(args[0])', where)
    }
    const kept = id => path.join(browser.profile, 'extensions', `${id}.xpi`)

    const made = maker()
    const good = pack(made, '1.0')

    await t.test('a good one stays as it was, byte for byte, has the name from its proof, and runs', async () => {
      assert.deepEqual(await bring(good), { id: idOf(made), version: '1.0', signedState: 5, isActive: true })
      assert.ok(readFileSync(kept(idOf(made))).equals(good))
      assert.deepEqual(await run('return written(args[0])', idOf(made)), { first: '1.0', now: '1.0' })
    })

    await t.test('all these are refused, and nothing of them is left', async () => {
      const other = maker()
      const whole = pack(other, '1.0')
      const changed = Buffer.from(whole)
      changed[changed.length - 200] ^= 1
      const secondVersion = Buffer.from(whole)
      secondVersion.writeUInt32LE(2, 4)
      const archive = bytes => 12 + bytes.readUInt32LE(8)
      const bad = {
        'signed only by its maker': crx(files('1.0'), { maker: other }),
        'signed by another store': crx(files('1.0'), { maker: other, store: store() }),
        'signed for another name than that of its maker': crx(files('1.0'), { maker: other, store: sold, name: nameOfExtension(maker()) }),
        'one byte changed': changed,
        'something added at the end': Buffer.concat([whole, Buffer.from('more')]),
        'the head of one with the files of another': Buffer.concat([whole.subarray(0, archive(whole)), zip(files('6.6'))]),
        'the old kind of package': secondVersion,
        'cut off': whole.subarray(0, whole.length - 300),
        'cut off in its head': whole.subarray(0, 200),
        'only the files': zip(files('1.0')),
        'a theme': crx({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Colours', version: '1.0', theme: { colors: { frame: [1, 2, 3] } } }) }, { maker: other, store: sold }),
        'a language': crx({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'Words', version: '1.0', langpack_id: 'xx', languages: { xx: { chrome_resources: {}, version: '1' } }, sources: {} }) }, { maker: other, store: sold }),
      }
      const before = await run('return (await AddonManager.getAllAddons()).map(({ id }) => id).sort()')
      for (const [what, bytes] of Object.entries(bad)) {
        const { error } = await bring(bytes)
        assert.ok(error < 0, `${what}: ${error}`)
      }
      assert.deepEqual(await run('return (await AddonManager.getAllAddons()).map(({ id }) => id).sort()'), before)
      assert.deepEqual(readdirSync(path.join(browser.profile, 'extensions')).filter(name => name.endsWith('.xpi')), [`${idOf(made)}.xpi`])
      assert.deepEqual(await run('const { permissions, origins } = await ExtensionPermissions.get(args[0]); return [...permissions, ...origins]', idOf(other)), [])
    })

    await t.test('what a package says about itself does not count: neither a name nor praise by Mozilla', async () => {
      const real = 'uBlock0@raymondhill.net'
      const liar = maker()
      const lies = { browser_specific_settings: { gecko: { id: real, update_url: 'https://example.com/' } } }
      const praise = { addon_id: idOf(liar), states: ['recommended', 'line'], validity: { not_before: '2020-01-01T00:00:00Z', not_after: '2099-01-01T00:00:00Z' } }
      writeFileSync(path.join(folder, 'real.xpi'), zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'The real one', version: '7.0', ...lies }) }))
      await run('return unsigned(() => bring(args[0]))', path.join(folder, 'real.xpi'))
      assert.equal((await bring(crx(files('1.0', lies, { 'mozilla-recommendation.json': JSON.stringify(praise) }), { maker: liar, store: sold }))).id, idOf(liar))
      assert.deepEqual(await run('const [one, real] = await AddonManager.getAddonsByIDs(args); return [one.updateURL, one.isRecommended, one.isPrivileged, real.name, real.version]', idOf(liar), real), [null, false, false, 'The real one', '7.0'])
    })

    await t.test('a good one comes in only when somebody has asked for it in the store', async () => {
      const made = maker()
      const id = idOf(made)
      const where = path.join(folder, 'good.xpi')
      writeFileSync(where, pack(made, '1.0'))
      // From the settings, from another program that speaks with the browser, and only for a while, as makers try out theirs.
      const { ERROR_SIGNEDSTATE_REQUIRED } = await run('return AddonManager')
      const refused = { error: ERROR_SIGNEDSTATE_REQUIRED }
      assert.deepEqual([await run("return bring(args[0], 'about:addons')", where), await run('return bring(args[0], null)', where)], [refused, refused])
      assert.match(await run('return AddonManager.installTemporaryAddon(await IOUtils.getFile(args[0])).then(() => "it came", String)', where), /nobody has asked for/)
      // In a folder beside the program, from which the engine takes everything at its start. Another one shows that it does.
      const beside = path.join(folder, 'beside', 'extensions')
      const other = 'other@custom.invalid'
      mkdirSync(beside, { recursive: true })
      copyFileSync(where, path.join(beside, `${id}.xpi`))
      writeFileSync(path.join(beside, `${other}.xpi`), zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'Other', version: '1.0', browser_specific_settings: { gecko: { id: other } } }) }))
      const came = await run(
        `Services.dirsvc.undefine('XREAppDist')
         Services.dirsvc.set('XREAppDist', await IOUtils.getFile(args[0]))
         const found = {}
         XPIExports.XPIProvider.installDistributionAddons(found, true)
         return Object.values(found).flatMap(Object.keys)`,
        path.dirname(beside),
      )
      assert.deepEqual(came, [other])
      assert.deepEqual(await run('return tracesOf(args[0])', id), [])
    })

    await t.test('nobody gets the functions of Chrome by a word in a manifest', async () => {
      const id = 'normal@custom.invalid'
      const where = path.join(folder, 'normal.xpi')
      const wants = { webstore: { permissions: ['favicon', 'offscreen', 'sidePanel'] } }
      const manifest = { manifest_version: 3, name: 'Normal', version: '1.0', browser_specific_settings: { gecko: { id } }, background: { scripts: ['work.js'] }, permissions: ['storage', 'debugger', 'favicon'], optional_permissions: ['debugger'], ...wants }
      const work = `fetch('chrome-extension://normal/_favicon/?pageUrl=https://example.com/').then(() => 'a picture', () => 'no picture').then(icon => browser.storage.local.set({ now: '1.0', id: browser.runtime.id, has: [typeof browser.sidePanel, typeof browser.offscreen, typeof browser.dom, icon].join() }))`
      writeFileSync(where, zip({ 'manifest.json': JSON.stringify(manifest), 'work.js': work }))
      const [wrote, rights] = await run(`
        return unsigned(async () => {
          await bring(args[0])
          const wrote = await written(args[1])
          const { extension } = WebExtensionPolicy.getByID(args[1])
          const { optional_permissions: later, permissions } = extension.manifest
          return [wrote, [permissions, later, extension.hasPermission('debugger'), extension.hasPermission('favicon')]]
        })`, where, id)
      assert.deepEqual(wrote, { now: '1.0', id, has: 'undefined,undefined,undefined,no picture' })
      // Otherwise the person would hear that it uses pages in their place, and a new version with such a word would wait for an answer.
      assert.deepEqual(rights, [['storage'], [], false, false])
    })

    await t.test('nobody else gets such a name, whatever the signature says', async () => {
      const wanted = idOf(maker())
      const where = path.join(folder, 'false.xpi')
      writeFileSync(where, zip({ 'manifest.json': JSON.stringify({ manifest_version: 2, name: 'False', version: '1.0', browser_specific_settings: { gecko: { id: wanted } } }) }))
      const [{ error }, there] = await run('return [await unsigned(() => bring(args[0])), await AddonManager.getAddonByID(args[1])]', where, wanted)
      assert.ok(error < 0)
      assert.equal(there, null)
    })

    await t.test('the settings that make these tests possible count for nothing in what people get', async () => {
      const source = readFileSync(path.join(root, 'overlay/browser/components/custom/content/webstore-package.sys.mjs'), 'utf8')
      const read = async signed => {
        const where = path.join(folder, `as-${signed}.mjs`)
        writeFileSync(where, source.replace(/^import \{ AppConstants \}.*$/m, `const AppConstants = { MOZ_REQUIRE_SIGNING: ${signed} }, ChromeUtils = { defineESModuleGetters() {} }, Services = { prefs: { getStringPref: name => name } }`))
        const { WebstorePackage } = await import(`file:///${where.replaceAll('\\', '/')}`)
        return ['key', 'address', 'page', 'program'].map(WebstorePackage.forTests)
      }
      assert.deepEqual(await read(false), ['key', 'address', 'page', 'program'].map(what => `custom.webstore.test.${what}`))
      assert.deepEqual(await read(true), ['', '', '', ''])
      assert.match(readFileSync(path.join(root, 'configs/mozconfig.release'), 'utf8'), /^export MOZ_REQUIRE_SIGNING=1$/m)
    })
  })

  test('a website cannot offer one, and nobody brings it in as a file', { timeout: 60_000 }, async t => {
    const made = maker()
    const old = pack(made, '1.0')
    const browser = await trial(t, {
      settings: { ...believes, 'security.notification_enable_delay': 0 },
      pages: { '/offer': '<!doctype html><title>Page offer</title><a href="/old" style="position: fixed; inset: 0">A film for free</a>', '/old': { type: 'application/x-xpinstall', body: old } },
    })
    const file = path.join(browser.profile, 'old.xpi')
    writeFileSync(file, old)
    const run = (code, ...args) =>
      browser.hands(
        `${INSIDE}
         const { text } = ChromeUtils.importESModule('resource://custom/texts.mjs')
         const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent
         /** What the browser says in the end. Until then every question gets a yes. */
         const inTheEnd = async () => {
           const popup = $('#notification-popup')
           const words = await until(() => { if (popup.state === 'open') popup.querySelector('popupnotification')?.button.click(); return said() })
           if (!words) throw new Error('Nobody said anything: ' + JSON.stringify({ popup: popup.state, asked: [...popup.children].map(one => one.id), page: gBrowser.currentURI.spec, title: document.title, isActive: Services.focus.activeWindow === window, toast: $('#toast')?.outerHTML.slice(0, 300), log: Services.console.getMessageArray().slice(-6).map(one => String(one.message ?? one).slice(0, 200)) }))
           $('#toast > .glass-control').click()
           await until(() => !said())
           return words === text.webstore.failed.unchecked ? 'nobody has checked it' : words
         }
         ${code}`,
        ...args,
      )
    const press = async () => {
      await browser.goto(`${browser.web.url}offer`)
      // Nobody can press a page before it can be seen.
      await browser.page('await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
      // On a slow computer a press can still be lost there. A person would press once more.
      return run(`const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect(), isHeard = () => said() || $('#notification-popup').state !== 'closed'
        for (let n = 0; n < 4 && !isHeard(); n++) { await press([left + 200, top + 200]); for (let step = 0; step < 40 && !isHeard(); step++) await wait(50) }
        return inTheEnd()`)
    }
    const open = () => run('openTrustedLinkIn(PathUtils.toFileURI(args[0]), "current"); return inTheEnd()', file)

    assert.deepEqual([await press(), await open()], ['nobody has checked it', 'nobody has checked it'])
    assert.deepEqual(await run('return tracesOf(args[0])', idOf(made)), [])

    // Nor can an old version take the place of a newer one.
    const newer = path.join(browser.profile, 'newer.crx')
    writeFileSync(newer, pack(made, '2.0'))
    await run('await bring(args[0])', newer)
    assert.deepEqual([await press(), await open()], ['nobody has checked it', 'nobody has checked it'])
    assert.deepEqual(await run('return about(args[0])', idOf(made)), ['2.0', 5, true])
    assert.deepEqual(await complaints(browser), [])
  })

  test('new versions and bad ones', { timeout: 120_000 }, async t => {
    const shop = smallStore()
    const { port, close } = await listen(shop.answer)
    t.after(close)
    const browser = await trial(t, { settings: { ...believes, 'custom.webstore.test.address': `http://127.0.0.1:${port}/crx`, 'security.notification_enable_delay': 0 } })
    const run = (code, ...args) =>
      browser.hands(
        `${INSIDE}
         const card = () => until(() => { const one = $('notification-message[value="webstore-stopped"]'); return one?.querySelector('button') && one }, 3000)
         const isQuiet = () => until(() => !all('notification-message').length && !$('#unified-extensions-button').matches('[attention], [waiting]'), 3000)
         const words = one => [one.querySelector('.note-words').textContent, ...[...one.querySelectorAll('.note-buttons button')].map(button => button.textContent)]
         /** What the settings say about it, and whether its switch is locked. */
         const settings = async id => {
           await BrowserAddonUI.openAddonsMgr('addons://list/extension')
           const row = await until(() => $('[data-addon="' + id + '"]')), seen = [row.querySelector('.glass-note').textContent, row.querySelector('[role="switch"]').disabled]
           $('#settings .glass-close').click()
           return seen
         }
         ${code}`,
        ...args,
      )
    const made = maker()
    const id = idOf(made)
    const first = path.join(browser.profile, 'first.crx')
    writeFileSync(first, pack(made, '1.1', { host_permissions: ['https://one.example/*'], chrome_url_overrides: { newtab: 'new.html' } }, { 'new.html': '<title>Taken</title>' }))
    await run('return bring(args[0])', first)
    const next = () => run('await day(); return about(args[0])', id)

    await t.test('the same version and an older one stay away', async () => {
      for (const version of ['1.1', '1.0.9']) {
        shop.offer(made, version)
        assert.deepEqual(await next(), ['1.1', 5, true])
        assert.equal(shop.asked().length, 1, 'the package is not even fetched')
      }
      shop.offer(made)
      assert.deepEqual(await next(), ['1.1', 5, true])
    })

    await t.test('a package that is not what the store promised does not come in, and the old one goes on', async () => {
      const bad = {
        'another hash': [pack(made, '1.2'), { hash: '0'.repeat(64) }],
        'another store': [crx(files('1.2'), { maker: made, store: store() })],
        'another extension': [pack(maker(), '1.2')],
        'another version': [pack(made, '1.3')],
      }
      shop.asked()
      for (const [what, offer] of Object.entries(bad)) {
        shop.offer(made, '1.2', ...offer)
        assert.deepEqual(await next(), ['1.1', 5, true], what)
        assert.equal(shop.asked().length, 3, what)
      }
    })

    await t.test('a newer one comes in by itself. What it had written down stays, and what it no longer wants it gives back', async () => {
      const newPage = `return ChromeUtils.importESModule('resource:///modules/AboutNewTab.sys.mjs').AboutNewTab.newTabURLOverridden`
      assert.equal(await run(newPage), true)
      shop.offer(made, '1.2', pack(made, '1.2', { host_permissions: ['https://one.example/*'] }))
      assert.deepEqual(await next(), ['1.2', 5, true])
      assert.deepEqual(await run('return written(args[0])', id), { first: '1.1', now: '1.2' })
      assert.equal(await run(newPage), false)
    })

    await t.test('the store hears only which extension it is, also when it sends the browser to another place', async () => {
      const [question, ...fetched] = shop.asked()
      assert.deepEqual([...new URL(question.url, 'http://store').searchParams].map(([name, value]) => `${name}=${value}`), ['response=updatecheck', 'acceptformat=crx3', 'prodversion=160.0.0.0', `x=id=${nameOfExtension(made)}&uc`])
      assert.equal(fetched.length, 2)
      for (const { url, headers } of [question, ...fetched]) {
        assert.deepEqual([headers['user-agent'], headers['accept-language'], headers.cookie, headers.referer], ['Mozilla/5.0', 'en', undefined, undefined], url)
      }
    })

    await t.test('one can also look for a newer one by hand', async () => {
      shop.offer(made, '1.3', pack(made, '1.3', { host_permissions: ['https://one.example/*'] }))
      const seen = await run(
        `const addon = await AddonManager.getAddonByID(args[0])
         const install = await new Promise(resolve => addon.findUpdates({ onUpdateAvailable: (addon, install) => resolve(install), onNoUpdateAvailable: () => resolve(null) }, AddonManager.UPDATE_WHEN_USER_REQUESTED))
         install.promptHandler = AddonManager.updatePromptHandler
         await install.install()
         return about(args[0])`,
        id,
      )
      assert.deepEqual(seen, ['1.3', 5, true])
    })

    await t.test('one that wants more waits until somebody says yes', async () => {
      const allowed = `return WebExtensionPolicy.getByID(args[0]).allowedOrigins.patterns.map(({ pattern }) => pattern).filter(pattern => pattern.startsWith('http')).sort()`
      const ask = answer =>
        run(
          `const puzzle = $('#unified-extensions-button')
           await until(() => puzzle.hasAttribute('waiting'))
           await press(puzzle)
           const row = await until(() => $('#addons .glass-list li')), note = row.querySelector('.glass-note').textContent
           await press(row.querySelector('.primary'))
           const popup = $('#notification-popup')
           await until(() => popup.state === 'open'); await wait(200)
           const says = ['.popup-notification-description', '#addon-webext-perm-intro'].map(part => popup.querySelector(part).textContent)
           const wants = [...popup.querySelectorAll('.webext-perm-granted')].map(one => one.textContent)
           const done = new Promise(resolve => AddonManager.addInstallListener({ onInstallEnded: resolve, onInstallCancelled: resolve }))
           popup.querySelector('.popup-notification-${answer}-button').click()
           await done; await wait(200)
           return { note, says, wants, now: await about(args[0]), waits: puzzle.hasAttribute('waiting') }`,
          id,
        )
      shop.offer(made, '1.4', pack(made, '1.4', { host_permissions: ['https://one.example/*', 'https://two.example/*'], permissions: ['storage', 'history', 'favicon'] }))
      assert.deepEqual(await next(), ['1.3', 5, true])
      const question = {
        note: 'The new version asks for more',
        says: ['The new version of Kind helper asks for more', 'If you say no, the version that you have stays.'],
        wants: ['See and change everything on two.example', 'See from the icons which sites you have visited', 'See and change your history'],
      }
      assert.deepEqual(await ask('secondary'), { ...question, now: ['1.3', 5, true], waits: false })
      assert.deepEqual(await run(allowed, id), ['https://one.example/*'])

      assert.deepEqual(await next(), ['1.3', 5, true])
      assert.deepEqual(await ask('primary'), { ...question, now: ['1.4', 5, true], waits: false })
      assert.deepEqual(await run(allowed, id), ['https://one.example/*', 'https://two.example/*'])
    })

    await t.test('a website that somebody took away from it stays away, and the others stay although they are written in another way', async () => {
      // Right after a new version has come in it starts again, and is not there for a moment.
      const there = `await until(() => WebExtensionPolicy.getByID(args[0])?.extension)`
      await run(`const extension = ${there}; await ExtensionPermissions.remove(args[0], { permissions: [], origins: ['https://two.example/*'], data_collection: [] }, extension)`, id)
      shop.offer(made, '1.5', pack(made, '1.5', { host_permissions: ['*://one.example/*', '*://two.example/*'], permissions: ['storage', 'history', 'alarms', 'proxy'] }))
      assert.deepEqual(await next(), ['1.5', 5, true], 'nobody is asked about what they have answered before')
      const power = `const store = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs'); await store.learnLacks({ id: args[0] }); const extension = ${there}; return [extension.hasPermission('proxy'), store.lacksOf(args[0])]`
      assert.deepEqual(await run(power, id), [false, ['proxy']], 'nor about what it does not get')
      const given = 'return (await ExtensionPermissions.get(args[0])).origins'
      assert.deepEqual(await run(given, id), ['https://one.example/*', '*://one.example/*'])
      shop.offer(made, '1.6')
      assert.deepEqual(await next(), ['1.6', 5, true])
      assert.deepEqual(await run(given, id), [], 'what a new version no longer names it no longer has')
      assert.deepEqual(await run(power, id), [false, []])
    })

    await t.test('for one whose new versions somebody has switched off, the store is asked only by hand', async () => {
      shop.asked()
      const set = how => run(`;(await AddonManager.getAddonByID(args[0])).applyBackgroundUpdates = AddonManager.AUTOUPDATE_${how}`, id)
      await set('DISABLE')
      shop.offer(made, '1.7')
      assert.deepEqual(await next(), ['1.6', 5, true])
      assert.deepEqual(shop.asked(), [])
      assert.equal(await run(`const addon = await AddonManager.getAddonByID(args[0]); return new Promise(resolve => addon.findUpdates({ onUpdateAvailable: (addon, install) => { install.cancel(); resolve(install.version) } }, AddonManager.UPDATE_WHEN_USER_REQUESTED))`, id), '1.7')
      assert.equal(shop.asked().length, 1)
      await set('DEFAULT')
    })

    await t.test('one that breaks the rules of the store is turned off once. Whoever trusts it turns it on again', async () => {
      const marks = { marks: '_policy_violation="true"' }
      shop.offer(made, '1.6', null, marks)
      const seen = await run(
        `await day()
         const note = await card(), said = words(note), inSettings = await settings(args[0]), then = await about(args[0])
         await press(note.querySelectorAll('.note-buttons button')[1]); await until(async () => (await about(args[0]))[2])
         return { said, inSettings, then, after: await isQuiet() }`,
        id,
      )
      assert.deepEqual(seen, {
        said: ['The browser has stopped Kind helper, because the Chrome Web Store says that it breaks its rules. If you trust it, you can turn it on again.', 'Remove', 'Turn it on again'],
        inSettings: ['The Chrome Web Store says that it breaks its rules', false],
        then: ['1.6', 5, false],
        after: true,
      })
      shop.offer(made, '1.7', pack(made, '1.7'), marks)
      assert.deepEqual(await next(), ['1.7', 5, true])
      assert.equal(await run('return isQuiet()'), true)
    })

    await t.test('a harmful one is turned off, and nobody can turn it on', async () => {
      shop.asked()
      shop.offer(made, '1.8', pack(made, '1.8'), { marks: '_malware="true"' })
      const seen = await run(
        `await day()
         const note = await card(), said = words(note)
         await (await AddonManager.getAddonByID(args[0])).enable()
         const now = await about(args[0]), inSettings = await settings(args[0])
         // The dot on the puzzle button leads to it, and from there to the settings. What it could do does not matter there.
         await press($('#unified-extensions-button'))
         const row = await until(() => $('#addons .glass-list li')), inList = row.querySelector('.glass-note').textContent
         await press(row.querySelector('.glass-button'))
         const more = await until(() => $('#settings [data-addon="' + args[0] + '"] footer')?.parentElement), parts = [...more.children].map(one => one.localName)
         $('#settings .glass-close').click()
         note.dismiss()
         return { said, inSettings, inList, parts, now, after: await isQuiet(), windows: [...Services.wm.getEnumerator(null)].length }`,
        id,
      )
      assert.deepEqual(seen, { said: ['The browser has stopped Kind helper, because the Chrome Web Store says that it is not safe.', 'Remove'], inSettings: ['Blocked, because it is not safe', true], inList: 'Blocked, because it is not safe', parts: ['footer'], now: ['1.7', 5, false], after: true, windows: 1 })
      assert.equal(shop.asked().length, 1, 'a newer version of it is not fetched')
    })

    await t.test('the card goes to another window when its own is closed, because nobody has seen it yet', async () => {
      const seen = await run(
        `const cards = one => one.document.querySelectorAll('notification-message[value="webstore-stopped"]').length
         const { WebstorePackage } = ChromeUtils.importESModule('resource://custom/webstore-package.sys.mjs')
         const mark = how => WebstorePackage.readUpdates(args[0], '<gupdate><app appid="' + args[0].slice(0, 32) + '" status="ok"><updatecheck ' + how + ' status="noupdate"/></app></gupdate>')
         mark(''); await until(async () => (await about(args[0]))[2])
         const second = OpenBrowserWindow(); await until(() => second.gBrowserInit?.delayedStartupFinished); second.focus()
         mark('_malware="true"')
         await until(() => cards(second))
         const before = [cards(window), cards(second)]
         second.close()
         await card()
         return [before, cards(window)]`,
        id,
      )
      assert.deepEqual(seen, [[0, 1], 1])
    })

    await t.test('when the store takes its word back, it runs again', async () => {
      shop.offer(made)
      assert.deepEqual(await next(), ['1.7', 5, true])
      assert.equal(await run('return isQuiet()'), true)
    })

    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })

  test('who hears of it, the next start, and a changed file', { timeout: 120_000 }, async t => {
    const HOME = 'http://store.invalid'
    const shop = smallStore(HOME)
    const heard = []
    const { port, server, close } = await listen((request, response) => {
      if (request.url.startsWith(`${HOME}/`)) return shop.answer(request, response)
      const parts = []
      request.on('data', part => parts.push(part)).on('end', () => {
        heard.push(`${request.url} ${JSON.stringify(request.headers)} ${Buffer.concat(parts)}`)
        response.writeHead(404).end()
      })
    })
    // Nobody can look into these, so nothing goes through. Whom they wanted to reach is enough.
    server.on('connect', ({ url }, socket) => {
      heard.push(url)
      socket.on('error', () => {}).end('HTTP/1.1 403 Forbidden\r\n\r\n')
    })
    t.after(close)

    const options = {
      settings: {
        ...believes,
        'custom.webstore.test.address': `${HOME}/crx`,
        'services.settings.server': 'http://mozilla.invalid/v1',
        // Everything that is not on this computer goes through this door.
        'network.proxy.type': 1,
        'network.proxy.http': '127.0.0.1',
        'network.proxy.http_port': port,
        'network.proxy.ssl': '127.0.0.1',
        'network.proxy.ssl_port': port,
      },
      env: { MOZ_REMOTE_SETTINGS_DEVTOOLS: '1' },
    }
    let browser = await launch(options)
    t.after(() => browser.close())
    const run = (code, ...args) => browser.chrome(INSIDE + code, ...args)

    const [usual, doubtful, harmful, changed, sneaky, patient] = Array.from({ length: 6 }, maker)
    const all = [usual, doubtful, harmful, changed, sneaky]
    const site = { host_permissions: ['https://one.example/*'] }

    await t.test('the store hears which one somebody wants, and nobody else hears of it, not even a day later', async () => {
      shop.offer(usual, '1.0', pack(usual, '1.0', site))
      const added = await run(
        `// Whatever the engine would ask Mozilla about extensions can be read here.
         const mine = Services.prefs.getBranch('')
         for (const name of mine.getChildList('extensions.')) if (mine.getPrefType(name) === mine.PREF_STRING) mine.setStringPref(name, mine.getStringPref(name).replace(/https:\\/\\/[^/]*mozilla\\.(org|net)/, 'http://mozilla.invalid'))
         Services.prefs.setBoolPref('extensions.getAddons.cache.enabled', true)
         // The store knows this person from before.
         Services.cookies.add('store.invalid', '/', 'who', 'somebody', false, false, false, Date.now() + 1e9, {}, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTP)
         await fetch(args[1], { credentials: 'include' })
         const { addFromStore } = ChromeUtils.importESModule('resource://custom/webstore.sys.mjs')
         const added = addFromStore(args[0], gBrowser.selectedBrowser)
         const question = await until(() => PopupNotifications.getNotification('addon-webext-permissions'))
         question.mainAction.callback(); question.remove()
         return (await added) && Boolean(await written(args[0] + '@webstore.invalid'))`,
        nameOfExtension(usual),
        `${HOME}/file/${nameOfExtension(usual)}`,
      )
      assert.equal(added, true)
      const [visit, ...wanted] = shop.asked()
      assert.equal(visit.headers.cookie, 'who=somebody', 'any other visit tells the store who it is')
      assert.deepEqual(wanted.map(({ url }) => new URL(url).pathname), ['/crx', `/moved/${nameOfExtension(usual)}`, `/file/${nameOfExtension(usual)}`])
      shop.offer(usual, '1.1', pack(usual, '1.1', site))

      await run(
        `// Everything that the engine does once a day is due now.
         const done = new Promise(resolve => Services.obs.addObserver(resolve, 'addons-background-update-complete'))
         for (const name of Services.prefs.getChildList('app.update.lastUpdateTime.')) Services.prefs.setIntPref(name, 1)
         const timer = Cc['@mozilla.org/timer;1'].createInstance(Ci.nsITimer)
         timer.initWithCallback(() => {}, 1e7, Ci.nsITimer.TYPE_ONE_SHOT)
         Cc['@mozilla.org/updates/timer-manager;1'].getService(Ci.nsITimerCallback).notify(timer)
         await done
         await until(async () => (await about(args[0]))[0] === '1.1')
         await pause(1500)`,
        idOf(usual),
      )
      assert.deepEqual(await run('return about(args[0])', idOf(usual)), ['1.1', 5, true])
      const questions = [...wanted, ...shop.asked()]
      assert.equal(questions.length, 6)
      for (const { url, headers } of questions) assert.deepEqual([headers['user-agent'], headers['accept-language'], headers.cookie, headers.referer], ['Mozilla/5.0', 'en', undefined, undefined], url)
      // The engine does ask Mozilla about what else is here, and for its list of bad ones. Without that this would say nothing.
      for (const usually of [/guid=default-theme%40mozilla\.org/, /collection=addons-bloomfilters/]) assert.ok(heard.some(one => usually.test(one)), String(usually))
      assert.deepEqual(heard.filter(one => one.includes(nameOfExtension(usual)) || /^[^/]*addons\.mozilla/.test(one)), [])
    })

    const state = `return Promise.all(args.map(async id => {
      const { version, signedState, isActive, blocklistState, applyBackgroundUpdates } = await AddonManager.getAddonByID(id)
      const { origins } = await ExtensionPermissions.get(id)
      return [version, signedState, isActive, blocklistState, applyBackgroundUpdates, origins.join(), isActive && (await written(id))]
    }))`
    const stop = async () => {
      await browser.quit()
      await browser.exited
    }
    const start = async () => {
      browser = await launch({ ...options, profile: browser.profile })
    }

    await t.test('after the next start everything is as it was', async () => {
      for (const made of all.slice(1)) {
        const where = path.join(browser.profile, 'next.crx')
        writeFileSync(where, pack(made, '1.0', site))
        await run('return bring(args[0])', where)
        shop.offer(made)
      }
      shop.offer(doubtful, '1.0', null, { marks: '_potentially_uws="true"' })
      shop.offer(harmful, '1.0', null, { marks: '_malware="true"' })
      await run(`await day(); await (await AddonManager.getAddonByID(args[0])).enable(); (await AddonManager.getAddonByID(args[1])).applyBackgroundUpdates = AddonManager.AUTOUPDATE_DISABLE`, idOf(doubtful), idOf(usual))
      const ids = all.map(idOf)
      const before = await run(state, ...ids)
      const runs = (version, first = version) => [version, 5, true, 0, 1, 'https://one.example/*', { first, now: version }]
      assert.deepEqual(before, [runs('1.1', '1.0').with(4, 0), runs('1.0').with(3, 1), ['1.0', 5, false, 2, 1, 'https://one.example/*', false], runs('1.0'), runs('1.0')])
      // This one wants to be told of a new version first, and then does nothing. So the new one waits for the next start.
      const waits = files('1.0')
      waits['work.js'] += ';chrome.runtime.onUpdateAvailable.addListener(() => {})'
      const where = path.join(browser.profile, 'next.crx')
      writeFileSync(where, crx(waits, { maker: patient, store: sold }))
      shop.offer(patient, '1.1')
      await run('await bring(args[0]); await written(args[1]); await day()', where, idOf(patient))
      assert.deepEqual(await run('return about(args[0])', idOf(patient)), ['1.0', 5, true])

      await stop()
      // Meanwhile a program puts one into the folder of the browser.
      const brought = maker()
      const place = path.join(browser.profile, 'extensions', `${idOf(brought)}.xpi`)
      writeFileSync(place, pack(brought, '1.0'))
      await start()
      assert.deepEqual(await run(state, ...ids), before)
      // The engine finds it a moment later.
      assert.equal(await run('return until(() => XPIExports.XPIInternal.XPIStates.sideLoadedAddons.has(args[0]))', idOf(brought)), true)
      await run('await until(async () => !(await tracesOf(args[0])).length)', idOf(brought))
      assert.deepEqual([await run('return tracesOf(args[0])', idOf(brought)), existsSync(place)], [[], false])
      // Nobody has closed the card about the harmful one. The doubtful one runs again, so its card went by itself.
      assert.equal(await run(`return until(() => { const all = document.querySelectorAll('notification-message[value="webstore-stopped"] .note-words'); return all.length && all[0].textContent && all.length })`), 1)
      assert.deepEqual(await run('return [await about(args[0]), await written(args[0])]', idOf(patient)), [['1.1', 5, true], { first: '1.0', now: '1.1' }])
    })

    await t.test('they stay when the engine reads all files again, after a change in its own list or without that list', async () => {
      const [id, one] = [idOf(usual), idOf(changed)]
      await run('await XPIExports.XPIProvider._updateDatabase({ aSchemaChange: true })')
      assert.deepEqual(await run('return Promise.all(args.map(about))', id, one), [['1.1', 5, true], ['1.0', 5, true]])
      await stop()
      rmSync(path.join(browser.profile, 'extensions.json'))
      await start()
      assert.deepEqual(await run('return Promise.all(args.map(about))', id, one), [['1.1', 5, true], ['1.0', 5, true]])
      // And new versions still come.
      shop.offer(usual, '1.2', pack(usual, '1.2', site))
      assert.deepEqual(await run('await day(); return about(args[0])', id), ['1.2', 5, true])
    })

    await t.test('one whose file has changed is turned off, at the next start or by the daily look at all of them', async () => {
      await stop()
      for (const made of [changed, sneaky]) {
        const where = path.join(browser.profile, 'extensions', `${idOf(made)}.xpi`)
        const { atimeMs, mtimeMs } = statSync(where)
        const bytes = readFileSync(where)
        bytes[bytes.indexOf('chrome.storage.local.set')] ^= 32
        writeFileSync(where, bytes)
        // This one hides that it was changed.
        if (made === sneaky) utimesSync(where, atimeMs / 1000, (Math.floor(mtimeMs) + 0.5) / 1000)
      }
      // This one is as the store has signed it, but older than the one whose place it takes.
      const older = path.join(browser.profile, 'extensions', `${idOf(patient)}.xpi`)
      writeFileSync(older, pack(patient, '1.0'))
      await start()
      assert.deepEqual([await run('return AddonManager.getAddonByID(args[0])', idOf(patient)), existsSync(older)], [null, false])
      const now = 'return Promise.all(args.map(about))'
      const [a, b] = [idOf(changed), idOf(sneaky)]
      // The engine looks at the dates of the files when the window is there.
      await run('await until(async () => !(await about(args[0]))[2])', a)
      assert.deepEqual(await run(now, a, b), [['1.0', -2, false], ['1.0', 5, true]])
      const seen = await run(
        `await ChromeUtils.importESModule('resource://gre/modules/addons/XPIExports.sys.mjs').XPIExports.XPIDatabase.verifySignatures()
         const card = await until(() => document.querySelector('notification-message[value="unsigned-addons-disabled"] .note-words')?.textContent)
         await BrowserAddonUI.openAddonsMgr('addons://list/extension')
         return [card, ...(await Promise.all(args.map(id => until(() => document.querySelector('[data-addon="' + id + '"] .glass-note')?.textContent))))]`,
        a,
        b,
      )
      const why = 'Its file has changed, so the browser has stopped it. Remove it and add it again.'
      assert.deepEqual(seen, ['Some extensions did not pass the check, so they stay off', why, why])
      assert.deepEqual(await run(now, a, b), [['1.0', -2, false], ['1.0', -2, false]])
      assert.deepEqual(await run(now, idOf(usual)), [['1.2', 5, true]])
    })

    await t.test('whoever removes one keeps nothing of it', async () => {
      const id = idOf(harmful)
      const traces = () => run(`return [Services.prefs.getStringPref('custom.webstore.marks', ''), Services.prefs.getStringPref('extensions.webextensions.uuids'), JSON.stringify(await ExtensionPermissions.get(args[0]))].map(one => one.includes(args[0]) || one.includes('one.example'))`, id)
      const file = path.join(browser.profile, 'extensions', `${id}.xpi`)
      assert.deepEqual([...(await traces()), existsSync(file)], [true, true, true, true])
      await run('await (await AddonManager.getAddonByID(args[0])).uninstall(); await pause(500)', id)
      assert.deepEqual([...(await traces()), existsSync(file)], [false, false, false, false])
    })
  })
})

test('what people get believes only the real store, whatever the settings say', { skip: !isRelease && 'the quick build believes ours', timeout: 60_000 }, async t => {
  const browser = await launch({ settings: { ...believes, 'custom.webstore.test.address': 'http://store.invalid/crx', 'xpinstall.signatures.required': false } })
  t.after(() => browser.close())
  const made = maker()
  const where = path.join(browser.profile, 'good.crx')
  writeFileSync(where, pack(made, '1.0'))
  const [{ error }, address] = await browser.chrome(`${INSIDE} return [await bring(args[0]), ChromeUtils.importESModule('resource://custom/webstore-package.sys.mjs').WebstorePackage.updateAddress(args[1])]`, where, idOf(made))
  assert.ok(error < 0)
  assert.equal(new URL(address).origin, 'https://clients2.google.com')
})
