// The locked passwords in the browser: how somebody begins with them, that pages get their passwords from there and nowhere else, that nothing of
// it is near a page while they are locked, and the way back. The program behind it is tried in keys-program.test.mjs.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { keysPath, skip } from './lib/keys.mjs'
import { complaints, trial } from './lib/window.mjs'

const FORM = `<!doctype html><title>Page sign in</title><body style="margin:0"><form action="/in" style="padding:40px"><p><input id="user" name="user" autocomplete="username" style="width:300px;height:30px"></p>
  <p><input id="pass" name="pass" type="password" autocomplete="current-password" style="width:300px;height:30px"></p><button id="go">Sign in</button></form>`

const HELP = `
  const vault = ChromeUtils.importESModule('resource://custom/vault.sys.mjs')
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const button = (words, from) => [...from.querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && (one.textContent.trim() === words || one.ariaLabel === words))
  const push = async (words, from = document) => { const one = await until(() => button(words, from)); if (!one) throw new Error('No button: ' + words + ' among ' + [...from.querySelectorAll('button')].map(one => one.textContent.trim() || one.ariaLabel).join(' | ')); one.scrollIntoView({ block: 'center' }); await press(one) }
  const said = () => $('#toast:not([hidden]) span:not(.glass-icon)')?.textContent ?? ''
  const login = (origin, name, words) => { const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init(origin, origin, null, name, words, 'user', 'pass'); return one }
  const pageAt = (x, y) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const popup = () => document.getElementById('PopupAutoComplete')
  const lines = () => (popup().popupOpen ? [...popup().querySelectorAll('.field-row')].filter(one => one.checkVisibility()).map(one => one.querySelector('.field-title').textContent) : [])
  const begin = async () => { window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await push('Begin', $('[data-setting="vaultBegin"]')); await until(() => $('#vault-begin .vault-words')?.textContent); await wait(1100); $('#settings .glass-close').click(); return $('#vault-begin') }
  const unlock = async words => { const card = await until(() => $('#vault-lock')); card.querySelector('input').value = words; await push('Unlock', card); await until(() => !$('#vault-lock')) }
`

async function begin(t, options = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'vault-'))
  const home = path.join(folder, 'home')
  const browser = await trial(t, { pages: { '/signin': FORM, '/in': '<!doctype html><title>Page inside</title>' }, settings: { 'custom.vault.test': home, 'security.dialog_enable_delay': 100, ...options.settings } })
  t.after(() => {
    spawnSync(keysPath(), ['--end', '--home', home])
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  // Nobody may be touching this computer while the tests run, and then it would lock at once.
  await run(`await vault.ask('lockAfter', { minutes: 0 })`)
  return { ...browser, run, home, sound: async () => assert.deepEqual(await complaints(browser), []) }
}

const PASSWORD = 'pears on a warm roof'

/** The quick way for tests about something else. */
const MADE = `await vault.ask('create', { file: PathUtils.join(args[0], 'a.kdbx'), password: args[1], name: 'Passwords' }); const { moveIn } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await moveIn();`

test('somebody begins with six words, and what the browser had comes along', { skip, timeout: 90_000 }, async t => {
  const { run, sound, web } = await begin(t)
  const site = web.url.slice(0, -1)
  const seen = await run(
    `await Services.logins.addLogins([login(args[0], 'maria', 'first secret'), login('https://other.test', 'nikos', 'second secret')])
     const card = await begin(); const words = card.querySelector('.vault-words').textContent; await push('Other words', card); await until(() => card.querySelector('.vault-words').textContent !== words)
     const now = card.querySelector('.vault-words').textContent; const again = [...card.querySelectorAll('input')].find(one => one.checkVisibility()); again.value = 'something else'; await push('Done', card); const wrong = card.querySelector('.set-wrong').textContent
     again.value = '  ' + now.toUpperCase().replace(/ /g, '  ') + ' '; const count = [...card.querySelectorAll('.set-hint')].at(-1).textContent; await wait(1100); await push('Done', card); const names = await until(() => $('#vault .vault-row'), 15000) && all('#vault .vault-row .glass-title').map(one => one.textContent)
     const { file } = await vault.ask('state'); const { engineStore } = ChromeUtils.importESModule('resource://custom/vault-logins.sys.mjs')
     return { count: now.split(' ').length, wrong, hint: count, names, said: said(), file, left: (await engineStore().getAllLogins()).length, found: (await Services.logins.searchLoginsAsync({ origin: args[0] })).map(({ username, password }) => username + ' ' + password), fills: Services.prefs.getBoolPref('signon.autofillForms') }`,
    site,
  )
  const { file, ...rest } = seen
  assert.deepEqual(rest, {
    count: 6,
    wrong: 'It is not the same.',
    hint: 'The 2 passwords that you have in the browser come here too.',
    names: ['127.0.0.1', 'other.test'],
    said: 'Your passwords are in the locked file now',
    left: 0,
    found: ['maria first secret'],
    fills: false,
  })
  assert.ok(existsSync(file) && !readFileSync(file).includes('maria'))
  await sound()
})

test('a page gets its password only after a press, and nothing while they are locked', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, sound, web } = await begin(t)
  const site = web.url.slice(0, -1)
  await run(`await Services.logins.addLogins([login(args[2], 'maria', 'first secret')]); ${MADE} gBrowser.selectedBrowser.fixupAndLoadURIString(args[2] + '/signin', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === 'Page sign in'); await wait(800)`, home, PASSWORD, site)
  const typed = () => page(`return [document.getElementById('user').value, document.getElementById('pass').value]`)
  assert.deepEqual(await typed(), ['', ''], 'nothing comes by itself')

  assert.deepEqual(await run(`await press(pageAt(100, 70)); await until(() => lines().length); return lines()`), ['maria', 'All your passwords'])
  await run(`const row = [...popup().querySelectorAll('.field-row')].find(one => one.textContent.includes('maria')); await wait(300); await press(row); await wait(300)`)
  assert.deepEqual(await typed(), ['maria', 'first secret'])

  await page(`document.querySelector('form').reset(); document.activeElement.blur()`)
  assert.deepEqual(await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); const found = (await Services.logins.searchLoginsAsync({ origin: args[0] })).length; await press(pageAt(100, 70)); await until(() => lines().length); return [found, lines()]`, site), [0, ['Unlock your passwords', 'All your passwords']])
  const after = await run(`await wait(300); await press([...popup().querySelectorAll('.field-row')].find(one => one.textContent.includes('Unlock'))); await unlock(args[0]); await until(() => lines().includes('maria')); return lines()`, PASSWORD)
  assert.deepEqual(after, ['maria', 'All your passwords'])
  await sound()
})

test('what somebody signs in with is kept there, also when it was locked at that moment', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, sound, web } = await begin(t)
  const site = web.url.slice(0, -1)
  await run(`${MADE} await vault.ask('lock')`, home, PASSWORD)
  const signIn = async (user, password) => {
    await run(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0] + '/signin', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === 'Page sign in'); await wait(700)`, site)
    await run(`popup().hidePopup(); await press(pageAt(100, 70)); popup().hidePopup(); for (const letter of args[0]) hands.synthesizeKey(letter, {}, window); await key('KEY_Tab'); for (const letter of args[1]) hands.synthesizeKey(letter, {}, window); await key('KEY_Enter'); await until(() => gBrowser.selectedTab.label === 'Page inside')`, user, password)
  }
  await signIn('eleni', 'a new secret')
  const kept = await run(
    `const note = await until(() => [...document.querySelectorAll('popupnotification, .question')].find(one => one.checkVisibility())); await wait(700); const go = [...document.querySelectorAll('.question button, popupnotification button, .popup-notification-primary-button')].find(one => one.checkVisibility() && /save/i.test(one.textContent + (one.label ?? ''))); if (!go) throw new Error('No question: ' + [...document.querySelectorAll('.question button, popupnotification button')].map(one => one.label ?? one.textContent)); go.click()
     await unlock(args[0]); await until(async () => (await vault.items()).length); return (await Services.logins.getAllLogins()).map(({ origin, username, password }) => [origin, username, password])`,
    PASSWORD,
  )
  assert.deepEqual(kept, [[site, 'eleni', 'a new secret']])
  assert.equal(await page(`return document.title`), 'Page inside')
  await sound()
})

test('everything in the window: a new thing, its secrets, a change, how it was before, the bin', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE}
     window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-find') && $('#vault')); const empty = (await until(() => card.querySelector('.vault-list .glass-empty strong'))).textContent
     await push('Add', card); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /Page or program/.test(one.label ?? one.textContent))); const form = await until(() => card.querySelector('.vault-form h3') && card.querySelector('.vault-form'))
     const field = name => [...form.querySelectorAll('input, textarea')].find(one => one.ariaLabel === name); await push('Save', form); const wrong = form.querySelector('.set-wrong').textContent
     field('Name').value = 'Bank'; field('User name').value = 'maria'; field('Password').value = 'one two'; field('Pages').value = 'bank.test\\nhttps://www.bank.gr/login'; field('One-time code').value = 'JBSWY3DPEHPK3PXP'; field('Notes').value = 'Two\\nlines'; await push('Save', form)
     const thing = await until(() => card.querySelector('.vault-lines .vault-line') && card.querySelector('.vault-thing')); const labels = () => [...thing.querySelectorAll('.vault-lines:not([hidden]) .vault-line')].map(one => [...one.children].slice(0, 2).map(part => part.textContent).join(': '))
     await until(() => /\\d{3} \\d{3}/.test(thing.textContent)); const shown = labels().map(words => words.replace(/\\d{3} \\d{3}.*/, '000 000')); await push('Show: Password', thing); await until(() => /one two/.test(thing.textContent)); const open = labels()[1]
     return { empty, wrong, shown, open }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    empty: 'You have nothing here yet',
    wrong: 'It needs a name.',
    shown: ['User name: maria', 'Password: ••••••••••', 'One-time code: 000 000', 'Pages: bank.test', ': bank.gr/login', 'Notes: Two\nlines'],
    open: 'Password: one two',
  })
  const later = await run(
    `const card = $('#vault'), thing = card.querySelector('.vault-thing'); await push('Change', thing); const form = await until(() => card.querySelector('.vault-form h3') && card.querySelector('.vault-form')); const field = name => [...form.querySelectorAll('input, textarea')].find(one => one.ariaLabel === name)
     const had = field('Password').value; await push('Make one', form); const made = await until(() => field('Password').value !== had && field('Password').value); await push('Save', form); await until(() => button('Earlier passwords', thing)); await push('Earlier passwords', thing); const row = [...thing.querySelectorAll('.vault-earlier .vault-line')]; await push('Show', row[0]); const earlier = row[0].querySelector('.vault-value').textContent
     await push('Delete', thing); await until(() => /In the bin/.test(said())); const gone = await until(() => !card.querySelector('.vault-row')); await press(card.querySelector('[data-group="gone"]')); const bin = [...card.querySelectorAll('.vault-row .glass-title')].map(one => one.textContent); await press(card.querySelector('.vault-row')); await push('Bring it back', thing); await until(async () => !(await vault.items())[0].isGone)
     await press(card.querySelector('[data-group="all"]')); const back = [...card.querySelectorAll('.vault-row .glass-title')].map(one => one.textContent); await push('Lock', card); await until(() => !$('#vault')); return { long: made.length, earlier, gone, bin, back }`,
  )
  assert.deepEqual(later, { long: 20, earlier: 'one two', gone: true, bin: ['Bank'], back: ['Bank'] })
  await sound()
})

test('and all of them go back into the browser', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first'), login('https://two.test', 'nikos', 'second')]); ${MADE}
     await Services.logins.addLogins([login('https://three.test', 'eleni', 'third')]); const { file } = await vault.ask('state'); const { endVault } = await import('chrome://custom/content/vault-open.mjs'); await endVault()
     return { on: vault.isOn(), all: (await Services.logins.getAllLogins()).map(({ origin, username, password }) => [origin, username, password].join(' ')).sort(), isThere: await IOUtils.exists(file), fills: Services.prefs.getBoolPref('signon.autofillForms'), state: (await vault.ask('state')).hasFile }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { on: false, all: ['https://one.test maria first', 'https://three.test eleni third', 'https://two.test nikos second'], isThere: true, fills: true, state: false })
  await sound()
})
