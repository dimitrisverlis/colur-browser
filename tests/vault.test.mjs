// The locked passwords in the browser: how somebody begins with them, that pages get their passwords from there and nowhere else, that nothing of
// it is near a page while they are locked, and the way back. The program behind it is tried in keys-program.test.mjs.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const FORM = `<!doctype html><title>Page sign in</title><body style="margin:0"><form action="/in" style="padding:40px"><p><input id="user" name="user" autocomplete="username" style="width:300px;height:30px"></p>
  <p><input id="pass" name="pass" type="password" autocomplete="current-password" style="width:300px;height:30px"></p><button id="go">Sign in</button></form>`
const PAGES = { '/signin': FORM, '/in': '<!doctype html><title>Page inside</title>' }

test('somebody begins with six words, and what the browser had comes along', { skip, timeout: 90_000 }, async t => {
  const { run, sound, web } = await begin(t, { pages: PAGES })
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
  const { home, page, run, sound, web } = await begin(t, { pages: PAGES })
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
  const { home, page, run, sound, web } = await begin(t, { pages: PAGES })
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
  const { home, run, sound } = await begin(t, { pages: PAGES })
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
  const { home, run, sound } = await begin(t, { pages: PAGES })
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
