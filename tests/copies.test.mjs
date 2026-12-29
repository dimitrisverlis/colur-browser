// A copy of everything that somebody has here: what is in the file and what is not, that all of it comes back beside this browser or in its
// place, that a file which is wrong changes nothing, and that a new one is made every week.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { skip } from './lib/crx.mjs'
import { EVERYTHING, extension, LOOK, NOTES, UNSIGNED } from './lib/keeping.mjs'
import { crowd, peopleIn } from './lib/people.mjs'
import { site } from './lib/site.mjs'

/** Windows keeps the key to somebody's cards under a name. The one of a test is not that of whoever works here. */
const SECRET = `Test of copies ${process.pid}`

const HELP = `
  const { OSKeyStore } = ChromeUtils.importESModule('resource://gre/modules/OSKeyStore.sys.mjs')
  const { BackupService } = ChromeUtils.importESModule('resource:///modules/backup/BackupService.sys.mjs')
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const Copies = ChromeUtils.importESModule('resource://custom/copies.sys.mjs')
  OSKeyStore.STORE_LABEL = '${SECRET}'; Object.defineProperty(BackupService, 'RECOVERY_OSKEYSTORE_LABEL', { configurable: true, get: () => '${SECRET}, coming back' })
  const forgetKeys = () => Promise.all([OSKeyStore.STORE_LABEL, BackupService.RECOVERY_OSKEYSTORE_LABEL].map(name => Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore).asyncDeleteSecret(name)))
  const card = () => $('#copies')
  const button = words => [...card().querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && one.textContent === words)
  const push = async words => { const one = await until(() => button(words)); if (!one) throw new Error('No button: ' + words + ' among ' + [...card().querySelectorAll('button')].map(one => one.textContent).join(' | ')); one.click(); await wait(200) }
  const fields = () => [...card().querySelectorAll('input')].filter(one => one.checkVisibility())
  const line = words => [...card().querySelectorAll('.set-row')].find(one => one.querySelector('strong')?.textContent === words)
  const open = async () => { openPreferences(); const place = await until(() => $('#settings [data-section="help"]')); place.click(); const row = await until(() => $('[data-setting="copies"]')); row.querySelector('button').click(); await until(() => card()?.querySelector('.set-panel')); await wait(1100) }
  const said = () => $('#toast:not([hidden]) span:not(.glass-icon)')?.textContent ?? ''
  /** Says to the question of Windows for a file what a person would choose there. */
  const answer = path => {
    window.chosen = path
    if (window.asked) return
    window.asked = []
    const picker = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init(_page, _title, mode) { this.mode = mode }, appendFilter() {}, appendFilters() {}, open(heard) { window.asked.push([this.mode === Ci.nsIFilePicker.modeSave ? 'save' : 'open', this.defaultString]); Services.tm.dispatchToMainThread(() => heard.done(window.chosen ? Ci.nsIFilePicker.returnOK : Ci.nsIFilePicker.returnCancel)) }, get file() { const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); file.initWithPath(window.chosen); return file } }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => picker.QueryInterface(kind) })
  }
  const save = async (path, password) => { answer(path); await open(); for (const field of fields()) field.value = password; await push('Save'); await until(() => /backup (is ready|was made)|could not/i.test(said()), 30000); return said() }
  const choose = async path => { answer(path); if (!card()) await open(); await push('Choose the file'); await until(() => fields().length === 1 || button('Bring it back') || said()) }
`

const PASSWORD = 'pears under the roof'

const FILLED = `
  await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://kept.test/', title: 'Kept' })
  await PlacesUtils.history.insert({ url: 'https://seen.test/', title: 'Seen', visits: [{}] })
  const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); login.init('https://shop.test', 'https://shop.test', null, 'maria', 'my secret word', '', ''); await Services.logins.addLoginAsync(login)
  Services.cookies.add('shop.test', '/', 'signed', 'in', true, true, false, Date.now() + 9e8, {}, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTPS)
  Services.perms.addFromPrincipal(Services.scriptSecurityManager.createContentPrincipalFromOrigin('https://map.test'), 'geo', Services.perms.ALLOW_ACTION)
  const { formAutofillStorage } = ChromeUtils.importESModule('resource://autofill/FormAutofillStorage.sys.mjs'); await formAutofillStorage.initialize()
  await formAutofillStorage.creditCards.add({ 'cc-name': 'Maria P', 'cc-number': '4111111111111111', 'cc-exp-month': 4, 'cc-exp-year': 2036 })
  await IOUtils.writeUTF8(PathUtils.join(PathUtils.profileDir, 'home-picture.webp'), 'a picture of the sea'); Services.prefs.setStringPref('custom.home.picture', 'own')
  Services.prefs.setBoolPref('custom.easy', true); Services.prefs.setStringPref('services.sync.username', 'maria@mail.test'); Services.prefs.setBoolPref('custom.bridge.on', false)
  const page = gBrowser.addTrustedTab(args[0]); await until(() => page.label === 'Shop')
  // The store of the engine writes passwords and cards down only a moment later.
  await wait(2500)`

const SEEN = `
  await until(() => pages().some(address => address.startsWith('http://127.0.0.1')), 6000)
  const { formAutofillStorage } = ChromeUtils.importESModule('resource://autofill/FormAutofillStorage.sys.mjs'); await formAutofillStorage.initialize()
  const [paid] = await formAutofillStorage.creditCards.getAll()
  return {
    kept: (await PlacesUtils.bookmarks.fetch({ url: 'https://kept.test/' }))?.title,
    seen: (await PlacesUtils.history.fetch('https://seen.test/'))?.title,
    password: (await Services.logins.getAllLogins()).map(({ username, password }) => username + ' ' + password),
    cookie: [...Services.cookies.cookies].filter(({ host }) => host === 'shop.test').map(({ name, value }) => name + ' ' + value),
    allowed: Services.perms.testExactPermissionFromPrincipal(Services.scriptSecurityManager.createContentPrincipalFromOrigin('https://map.test'), 'geo') === Services.perms.ALLOW_ACTION,
    card: paid && (await OSKeyStore.decrypt(paid['cc-number-encrypted'], 'test')),
    easy: Services.prefs.getBoolPref('custom.easy', false),
    behind: [Services.prefs.getStringPref('custom.home.picture', ''), await (async () => { const { albums: { own } } = ChromeUtils.importESModule('resource://custom/home-pictures.sys.mjs'), [one] = await own.all(); return one ? IOUtils.readUTF8(own.pathOf(one.id)) : null })()],
    page: pages().some(address => address.startsWith('http://127.0.0.1')),
    account: Services.prefs.getStringPref('services.sync.username', ''),
    guide: Boolean($('#guide')),
  }`

const ALL = { kept: 'Kept', seen: 'Seen', password: ['maria my secret word'], cookie: ['signed in'], allowed: true, card: '4111111111111111', easy: true, behind: ['own', 'a picture of the sea'], page: true, account: '', guide: false }

/** Somebody with a browser and a few things in it, and a folder for the files. */
async function begin(t, { code = FILLED, settings } = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'copies-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const web = await site({ '/': '<!doctype html><title>Shop</title>' })
  t.after(web.close)
  const people = crowd(t, data => writeFileSync(path.join(data, 'notes.xpi'), extension('notes@test.invalid', 'My Wallet', NOTES)))
  const first = await people.start({ settings: { 'custom.guide.done': true, ...settings } })
  const run = browser => (words, ...args) => browser.run(HELP + words, ...args)
  await run(first)(code, web.url)
  return { folder, first: run(first), people, run }
}

/** What anybody can read in a file without a password. */
const openPart = file => {
  const words = readFileSync(file, 'latin1')
  return { words, about: JSON.parse(/\r?\n\r?\n(\{"version".*\})\r?\n/.exec(words)[1]) }
}

test('everything goes into a locked file, and comes back beside this browser', { skip, timeout: 120_000 }, async t => {
  const { folder, first, people, run } = await begin(t, {
    settings: { 'xpinstall.signatures.required': false },
    code: `${UNSIGNED}; ${LOOK}
      const install = await AddonManager.getInstallForFile(await IOUtils.getFile(PathUtils.join(Services.prefs.getStringPref('custom.elsewhere.test'), 'notes.xpi'))); await install.install(); await until(() => written('notes@test.invalid')?.includes('"rules":1'))
      const welcome = await until(() => gBrowser.tabs.find(one => one.linkedBrowser.currentURI.spec.endsWith('welcome.html'))); if (welcome) gBrowser.removeTab(welcome); ${FILLED}`,
  })
  const file = path.join(folder, 'mine.html')

  await t.test('the password has to be long enough and the same twice, and the name of the file has the day in it', async () => {
    const seen = await first(
      `answer(args[0]); await open(); const [one, two] = fields(), wrong = () => card().querySelector('.set-wrong').textContent, seen = []
       for (const [first, second] of [['short', 'short'], ['long enough', 'long enoug']]) { one.value = first; two.value = second; await push('Save'); seen.push(wrong()) }
       const locked = fields().length; line('Locked with a password').click(); await wait(100); seen.push(line('Without a password it has only favourites, history, settings, extensions and open pages. Whoever finds the file can see them.').checkVisibility(), locked - fields().length); $('#copies .glass-close').click(); return [seen, window.asked]`,
      file,
    )
    assert.deepEqual(seen, [['It needs at least 8 letters or numbers.', 'The two are not the same.', true, 2], []])
  })

  assert.equal(await first(`return save(args[0], args[1])`, file, PASSWORD), 'The backup is ready')
  const [[how, name]] = await first(`return window.asked`)
  assert.equal(how, 'save')
  assert.match(name, /^\S+ \d{4}-\d\d-\d\d\.html$/)

  await t.test('whoever has only the file learns when and where it was made, and nothing else', () => {
    const { words, about } = openPart(file)
    assert.ok(words.startsWith('<!DOCTYPE html>\n<!-- Version: 1 -->\n'))
    assert.equal(words.includes(Buffer.from('To bring it back').toString('latin1')), true)
    assert.ok(about.encConfig)
    assert.deepEqual([about.meta.accountEmail, about.meta.accountID, about.meta.legacyClientID, about.meta.isOurs], [undefined, undefined, '', true])
    for (const secret of ['maria@mail.test', 'kept.test', 'my secret word', 'https://shop.test', '4111111111111111']) assert.ok(!words.includes(secret), secret)
  })

  await t.test('a wrong password changes nothing', async () => {
    const seen = await first(
      `await choose(args[0]); const title = card().querySelector('h3').textContent; await wait(1100); fields()[0].value = 'not this one'; await push('Bring it back'); await until(() => card().querySelector('.set-wrong').textContent)
       return { isDated: title.startsWith('Backup of '), wrong: card().querySelector('.set-wrong').textContent, people: (await People.everybody()).length, left: await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'copy-coming')) }`,
      file,
    )
    assert.deepEqual(seen, { isDated: true, wrong: 'This is not the password.', people: 0, left: false })
  })

  // Somebody who has something here gets it beside that, unless they want it otherwise.
  assert.equal(await first(`await wait(1100); fields()[0].value = args[0]; await push('Bring it back'); await until(() => said().includes('window of its own')); return said()`, PASSWORD), 'The backup opens in a window of its own')
  const second = run(await people.reach())
  assert.deepEqual(await second(`await until(() => People.me()); await People.askAtStart(false); ${SEEN}`), ALL)
  const seen = await second(`${LOOK}; return { stored: await stored('notes@test.invalid'), name: People.me().name, others: People.others().map(({ name }) => name), weekly: Copies.weekly(), left: await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'copy-coming')) }`)
  assert.match(seen.name, /^Backup \d/)
  assert.deepEqual({ ...seen, name: '' }, { stored: EVERYTHING, name: '', others: ['Me'], weekly: null, left: false })
  // Whoever is here keeps their account and everything else.
  assert.deepEqual(await first(SEEN), { ...ALL, account: 'maria@mail.test' })
  assert.deepEqual(await first(`const left = await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'copy-coming')); await forgetKeys(); return left`), false)
})

test('it comes back in the place of this browser, whose things are gone afterwards', { skip, timeout: 120_000 }, async t => {
  const { folder, first, people, run } = await begin(t)
  const file = path.join(folder, 'mine.html')
  // One every week goes on in the browser that takes this place.
  assert.equal(await first(`answer(args[0]); await open(); for (const field of fields()) field.value = args[1]; line('And one every week').click(); await push('Save'); await until(() => said(), 30000); return said()`, file, PASSWORD), 'The backup is ready')
  const before = await first(`await PlacesUtils.bookmarks.eraseEverything(); await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://later.test/', title: 'Later' }); return PathUtils.filename(PathUtils.profileDir)`)
  await first(
    `await choose(args[0]); await wait(1100); fields()[0].value = args[1]; [...card().querySelectorAll('.set-choice')].find(one => one.textContent.startsWith('Here, as it was then')).click(); await wait(100); await push('Bring it back'); await wait(700)
     // The answer cannot come any more once this browser closes.
     setTimeout(() => button('Yes, in its place').click())`,
    file,
    PASSWORD,
  )
  const second = run(await people.reach())
  const seen = await second(`await until(() => said().includes('as in the backup'), 30000); return { said: said(), me: People.me(), people: (await People.everybody()).length, folder: PathUtils.filename(PathUtils.profileDir), weekly: Copies.weekly()?.isLocked, instead: Services.prefs.prefHasUserValue('custom.people.instead'), later: Boolean(await PlacesUtils.bookmarks.fetch({ url: 'https://later.test/' })) }`)
  assert.notEqual(seen.folder, before)
  assert.deepEqual({ ...seen, folder: '' }, { said: 'Everything is here as in the backup', me: null, people: 1, folder: '', weekly: true, instead: false, later: false })
  assert.deepEqual(await second(SEEN), ALL)
  assert.ok(!existsSync(path.join(peopleIn(people.roaming), before)))
  assert.deepEqual(people.list(), { usual: process.platform === 'linux' ? seen.folder : `Profiles/${seen.folder}`, asks: false })
  // The one for the next week needs no password.
  const next = await second(`Services.prefs.setStringPref('custom.copies.weekly', JSON.stringify({ ...Copies.weekly(), when: 0 })); await Copies.renew(); const made = Copies.weekly().files.at(-1); const { isLocked } = await Copies.look(made); await forgetKeys(); return { isLocked, made }`)
  assert.equal(next.isLocked, true)
  assert.ok(existsSync(next.made))
})

test('without a password nothing secret is in it, and a file that is wrong changes nothing', { skip, timeout: 120_000 }, async t => {
  const { folder, first } = await begin(t)
  const file = path.join(folder, 'open.html')
  await first(`answer(args[0]); await open(); line('Locked with a password').click(); await push('Save'); await until(() => said(), 30000); await wait(1100)`, file)
  const names = await first(`const found = await Copies.unpack(args[0]); const parts = PathUtils.join(PathUtils.profileDir, 'copy-coming', 'all'), inside = async folder => (await IOUtils.getChildren(folder)).map(path => PathUtils.filename(path)).sort(); const names = [await inside(parts), await inside(PathUtils.join(parts, 'ours'))]; await found.end(); return names`, file)
  // The picture behind the home page belongs to the settings. Here it still lies where an earlier version has put it, or in its folder already.
  names[1] = names[1].map(name => name.replace(/^home-picture(\.webp|s)$/, 'their picture'))
  assert.deepEqual(names, [['addons', 'backup-manifest.json', 'ours', 'places', 'preferences', 'sessionstore', 'site_settings'], ['their picture']])
  assert.equal(openPart(file).about.encConfig, null)

  const whole = readFileSync(file, 'latin1')
  const meta = change => whole.replace(/"meta":\{.*?\}/, part => `"meta":${JSON.stringify(change(JSON.parse(part.slice(7))))}`)
  // The size of that part stands before it.
  const sized = words => words.replace(/(Content-Length: )\d+(\r?\n\r?\n)(\{"version".*\})(?=\r?\n)/, (_all, name, gap, json) => `${name}${Buffer.byteLength(json, 'latin1')}${gap}${json}`)
  const wrong = {
    'no.html': '<!doctype html><title>Just a page</title>'.padEnd(2000),
    'firefox.html': sized(meta(({ isOurs, ...others }) => others)),
    'newer.html': sized(meta(others => ({ ...others, appVersion: '999.0' }))),
    'half.html': whole.slice(0, Math.floor(whole.length / 2)),
  }
  const before = await first(`return (await IOUtils.getChildren(PathUtils.parent(PathUtils.profileDir))).length`)
  for (const [name, words] of Object.entries(wrong)) writeFileSync(path.join(folder, name), words, 'latin1')
  const seen = {}
  for (const name of Object.keys(wrong)) {
    seen[name] = await first(
      `$('#toast .glass-control[aria-label="Close"]')?.click(); $('#copies .glass-close')?.click(); await wait(200); await choose(args[0]); if (!said()) { await wait(1100); await push('Bring it back'); await until(() => said()) } return said()`,
      path.join(folder, name),
    )
  }
  assert.deepEqual(seen, {
    'no.html': 'The file cannot be read. Perhaps not all of it was copied.',
    'firefox.html': 'This is no backup of Colur.',
    'newer.html': 'It was made with a newer version. Update this browser first.',
    'half.html': 'The file cannot be read. Perhaps not all of it was copied.',
  })
  const after = await first(`return { folders: (await IOUtils.getChildren(PathUtils.parent(PathUtils.profileDir))).length, people: (await People.everybody()).length, left: await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'copy-coming')) }`)
  assert.deepEqual(after, { folders: before, people: 0, left: false })
})

test('one every week, of which two stay, and a word when it cannot be made', { skip, timeout: 90_000 }, async t => {
  const { folder, first } = await begin(t, { code: '' })
  const place = path.join(folder, 'weekly')
  mkdirSync(place)
  const file = path.join(place, 'first.html')
  assert.equal(await first(`answer(args[0]); await open(); for (const field of fields()) field.value = args[1]; line('And one every week').click(); await push('Save'); await until(() => said(), 30000); return said()`, file, PASSWORD), 'The backup is ready')
  const state = await first(`return { isLocked: Copies.weekly().isLocked, files: Copies.weekly().files, row: line('One is made every week') !== undefined, lock: Object.keys(await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'copies-lock.json'))).sort() }`)
  assert.deepEqual(state, { isLocked: true, files: [file], row: true, lock: ['backupAuthKey', 'nonce', 'publicKey', 'salt', 'version', 'wrappedSecrets'] })

  await t.test('nothing happens before a week is over', async () => {
    await first(`Services.obs.notifyObservers(null, 'idle-daily'); await wait(1500)`)
    assert.deepEqual(readdirSync(place), ['first.html'])
  })

  await t.test('then a new one comes, and only the last two stay', async () => {
    // Somebody has put something else in the place of one that would go now.
    const seen = await first(
      `const again = async change => { Services.prefs.setStringPref('custom.copies.weekly', JSON.stringify({ ...Copies.weekly(), when: Date.now() - 8 * 24 * 3600 * 1000, ...change })); Services.obs.notifyObservers(null, 'idle-daily'); await until(() => Copies.weekly().when > Date.now() - 60000, 30000); await wait(500) }
       await again(); const today = Copies.weekly().files.at(-1); await IOUtils.move(today, PathUtils.join(args[0], 'second.html')); await again({ files: [args[1], PathUtils.join(args[0], 'second.html')] }); return PathUtils.filename(today)`,
      place,
      file,
    )
    assert.deepEqual(readdirSync(place).sort(), [seen, 'second.html'].sort())
  })

  await t.test('a folder that is gone and a lock that is lost are told, and nothing lies there open', async () => {
    const seen = await first(
      `const again = async change => { $('#toast .glass-control').click(); Services.prefs.setStringPref('custom.copies.weekly', JSON.stringify({ ...Copies.weekly(), when: 0, ...change })); await Copies.renew(); return until(() => said()) }
       const folder = await again({ folder: PathUtils.join(args[0], 'stick') }); await IOUtils.remove(PathUtils.join(PathUtils.profileDir, 'copies-lock.json')); const lock = await again({ folder: args[0] }); await forgetKeys(); return { folder, lock }`,
      place,
    )
    assert.deepEqual(seen, { folder: `The backup of this week was not made, because the folder ${path.join(place, 'stick')} was not found`, lock: 'The backup of this week was not made, because it needs your password again' })
    assert.equal(readdirSync(place).length, 2)
  })

  await t.test('and it ends with one press', async () => {
    assert.equal(await first(`$('#copies .glass-close')?.click(); await wait(100); await open(); await push('Stop'); await until(() => !Copies.weekly()); return Copies.weekly() === null && line('And one every week') !== undefined`), true)
  })
})
