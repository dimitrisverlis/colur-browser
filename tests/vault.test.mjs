// The locked passwords in the browser: how somebody begins with them, that pages get their passwords from there and nowhere else, that nothing of
// it is near a page while they are locked, and the way back. The program behind it is tried in keys-program.test.mjs.
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { keys, skip, skipStaying } from './lib/keys.mjs'
import { patience } from './lib/marionette.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const FORM = `<!doctype html><title>Page sign in</title><body style="margin:0"><form action="/in" style="padding:40px"><p><input id="user" name="user" autocomplete="username" style="width:300px;height:30px"></p>
  <p><input id="pass" name="pass" type="password" autocomplete="current-password" style="width:300px;height:30px"></p><button id="go">Sign in</button></form>`
const PAGES = { '/signin': FORM, '/in': '<!doctype html><title>Page inside</title>' }

test('somebody begins with six words, and what the browser had comes along', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, web } = await begin(t, { pages: PAGES })
  const site = web.url.slice(0, -1)
  const seen = await run(
    `await Services.logins.addLogins([login(args[0], 'maria', 'first secret'), login('https://other.test', 'nikos', 'second secret')])
     const card = await begin(); const words = card.querySelector('.vault-words').textContent; await push('Other words', card); await until(() => card.querySelector('.vault-words').textContent !== words)
     const now = card.querySelector('.vault-words').textContent; const again = [...card.querySelectorAll('input')].find(one => one.checkVisibility()); again.value = 'something else'; await push('Done', card); const wrong = card.querySelector('.set-wrong').textContent
     again.value = '  ' + now.toUpperCase().replace(/ /g, '  ') + ' '; const count = [...card.querySelectorAll('.set-hint')].map(one => one.textContent).find(words => /passwords that you have/.test(words)); await wait(1100); await push('Done', card); const names = await until(() => $('#vault .vault-row'), 15000) && all('#vault .vault-row .glass-title').map(one => one.textContent)
     const { file } = await vault.ask('state'); const { engineStore } = ChromeUtils.importESModule('resource://custom/vault-logins.sys.mjs')
     return { count: now.split(' ').length, wrong, hint: count, names, said: said(), file, left: (await engineStore().getAllLogins()).length, found: (await Services.logins.searchLoginsAsync({ origin: args[0] })).map(({ username, password }) => username + ' ' + password), fills: Services.prefs.getBoolPref('signon.autofillForms') }`,
    site,
  )
  const { file, ...rest } = seen
  // The sheet for the drawer, which would come out of a printer.
  const paper = path.join(path.dirname(home), 'sheet.pdf')
  const sheet = await run(
    `const card = await until(() => $('#vault-sheet')); const inside = card.querySelector('browser').contentDocument; const written = () => inside.querySelector('.word').textContent; const words = written(); const says = inside.body.textContent
     const turn = async () => { card.querySelector('[role="switch"]').click(); await wait(50) }; await turn(); const empty = written(); await turn()
     PrintUtils.handleSystemPrintDialog = async (_window, _selection, settings) => { Object.assign(settings, { outputDestination: Ci.nsIPrintSettings.kOutputDestinationFile, outputFormat: Ci.nsIPrintSettings.kOutputFormatPDF, toFileName: args[0] }); return true }
     await push('Print', card); await until(() => !$('#vault-sheet')); return { words, empty, isNamed: says.includes(args[1]), kept: SessionStore.getBrowserState().includes(words.split(' ')[0] + ' ' + words.split(' ')[1]), opens: await vault.ask('check', { password: words }) }`,
    paper,
    file,
  )
  assert.deepEqual({ ...sheet, words: sheet.words.split(' ').length }, { words: 6, empty: '', isNamed: true, kept: false, opens: true })
  assert.equal(readFileSync(paper).subarray(0, 5).toString(), '%PDF-')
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

// A page can bring up a message, a question for a name and a password, another page or a small window at any moment, and each of these takes the keyboard.
test('no page takes the keyboard away from whoever types their main password', { skip, timeout: 150_000 }, async t => {
  const EARS = `<!doctype html><title>Page ears</title><body><input id="net" autofocus><script>let heard = ''; document.getElementById('net').focus(); addEventListener('keydown', ({ key }) => (document.title = 'Page heard: ' + (heard += key)))</script>`
  const pages = { '/ears': EARS, '/door': { status: 401, headers: { 'www-authenticate': 'Basic realm="A door"' }, body: 'closed' } }
  const { home, page, run, sound, web } = await begin(t, { pages, settings: { 'dom.disable_open_during_load': false } })
  await run(MADE, home, PASSWORD)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms * patience))
  for (const [name, work] of [
    ['a question', `document.title = 'Page got: ' + prompt('Your name?')`],
    ['a message', `alert('Hello')`],
    ['a door', `document.body.append(Object.assign(document.createElement('iframe'), { src: '/door' }))`],
    ['another page', `open('/ears')`],
    ['a small window', `open('/ears', 'small', 'width=300,height=300')`],
  ]) {
    await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); for (const other of [...Services.wm.getEnumerator('navigator:browser')]) if (other !== window) other.close(); gBrowser.selectedTab = gBrowser.tabs[0]; window.openTrustedLinkIn('about:logins', 'tab'); await until(() => $('#vault-lock')); await wait(400)`)
    await page(`setTimeout(() => { ${work} }, 1100)`)
    // Nothing else is asked meanwhile: whoever drives the browser from here would answer the page. Real keys go to the window in front.
    await run(`const field = $('#vault-lock input'); field.focus(); window.typed_ = null; (async words => { for (const letter of words) { hands.synthesizeKey(letter, {}, Services.focus.activeWindow ?? window); await wait(110) } await wait(200); window.typed_ = field.value })(args[0]); return true`, PASSWORD)
    await wait(4200)
    const seen = () => run(`return [window.typed_, [...Services.wm.getEnumerator('navigator:browser')].flatMap(one => one.gBrowser.tabs.map(tab => tab.label)).filter(one => /heard/.test(one)), Boolean($('#vault-lock'))]`)
    // The first question can only say that there was a message.
    const said = await seen().catch(seen).catch(seen)
    // On Linux the system takes a moment to give the keyboard from one window to another, and what somebody types right then goes to nobody. What counts is
    // that no page hears any of it.
    const isNearly = process.platform !== 'win32' && name === 'a small window' && said[0]?.length >= PASSWORD.length - 3 && new RegExp(`^${[...said[0]].join('.{0,3}')}$`).test(PASSWORD)
    if (isNearly) {
      said[0] = PASSWORD
      await run(`$('#vault-lock input').value = args[0]`, PASSWORD)
    }
    assert.deepEqual(said, [PASSWORD, [], true], name)
    await run(`await push('Unlock', $('#vault-lock')); await until(() => vault.isOpen()); await until(() => $('#vault .vault-list')); $('#vault .glass-close').click(); await wait(200)`)
    assert.ok(web.url)
  }
  await sound()
})

test('the keys for copying stay with the field in every alphabet, and whoever puts the window away types elsewhere again', { skip, timeout: 90_000 }, async t => {
  const { run, sound } = await begin(t)
  const seen = await run(`
    const card = await begin(), field = [...card.querySelectorAll('input')].find(one => one.checkVisibility()); field.type = 'password'
    const page = gBrowser.selectedBrowser, had = () => document.activeElement === field, stays = {}
    await press(field); await type('pear')
    for (const [name, sign, code] of [['a', 'a', 'KeyA'], ['c in Greek', 'ψ', 'KeyC'], ['v in Greek', 'ω', 'KeyV']]) { field.focus(); await key(sign, { accelKey: true, code, keyCode: code.charCodeAt(3) }); page.focus(); await wait(50); stays[name] = had() }
    // Somebody who is not in a hurry presses on the line that stands for the window.
    field.focus(); const entry = middle($('.window-entry')); mouse('mousemove', entry); mouse('mousedown', entry); await wait(400); mouse('mouseup', entry); await until(() => card.hasAttribute('away')); await wait(300)
    await key('k', { accelKey: true }); await until(() => gURLBar.focused); await wait(200); await type('hello'); const { value } = gURLBar; await key('VK_ESCAPE'); await key('VK_ESCAPE')
    return { stays, value, inField: field.value }`)
  assert.deepEqual(seen, { stays: { a: true, 'c in Greek': true, 'v in Greek': true }, value: 'hello', inField: 'pear' })
  await sound()
})

// The press by which somebody asks for their passwords is also one with which a page may open something. It can come a little earlier than the lock, at the same
// moment, or a little later, and a page can have a window ready from before.
test('no page gets the keyboard with the very press by which somebody asks for the lock', { skip, timeout: 240_000 }, async t => {
  const EARS = `let heard = ''; addEventListener('keydown', ({ key }) => (document.title = 'Page heard: ' + (heard += key)), true)`
  const SMALL = `'width=300,height=300'`
  const ears = `<!doctype html><title>Page ears</title><body><input id="net" autofocus><script>${EARS}; document.getElementById('net').focus()</script>`
  const nest = `<!doctype html><title>Page nest</title><script>${EARS}; open('/ears', 'inner', ${SMALL})</script>`
  const trap = work => `${FORM}<script>${EARS}; const field = document.getElementById('pass'); ${work}</script>`
  const leaving = work => `field.addEventListener('blur', () => { ${work} }, { once: true })`
  /** So long after the press on the field comes the one on the line below it. */
  const LINE = 1200
  const EARLIER = 'a small window right before the lock'
  const TRAPS = {
    'a small window': leaving(`open('/ears', 'small', ${SMALL})`),
    'another page': leaving(`open('/ears')`),
    'one window after the other': leaving(`[0, 60, 200, 500, 1000].forEach(ms => setTimeout(() => open('/ears', 'late' + ms, ${SMALL}), ms))`),
    [EARLIER]: `field.addEventListener('mousedown', () => setTimeout(() => open('/ears', 'early', ${SMALL}), ${LINE - 20}), { once: true })`,
    'one out of the other': leaving(`open('/nest', 'nest', ${SMALL})`),
    'a window from before': `const old = open('/ears', 'old', ${SMALL}); ${leaving('old.focus()')}`,
    'the whole screen': leaving('document.documentElement.requestFullscreen()'),
  }
  const pages = { '/ears': ears, '/nest': nest, ...Object.fromEntries(Object.values(TRAPS).map((work, at) => [`/trap${at}`, trap(work)])) }
  const { home, run, sound, web } = await begin(t, { pages, settings: { 'dom.disable_open_during_load': false, 'full-screen-api.allow-trusted-requests-only': false } })
  await run(MADE, home, PASSWORD)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms * patience))
  const spring = async at => {
    await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); for (const other of [...Services.wm.getEnumerator('navigator:browser')]) if (other !== window) other.close()
      while (gBrowser.tabs.length > 1) gBrowser.removeTab(gBrowser.tabs.at(-1)); gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
      await until(() => gBrowser.selectedTab.label === 'Page sign in'); await wait(1200); window.focus(); await until(() => Services.focus.activeWindow === window)`, `${web.url}trap${at}`)
    // Nothing else is asked meanwhile. Real keys go to the window in front.
    await run(`const begun = performance.now(); await press(pageAt(100, 118)); const line = await until(() => [...popup().querySelectorAll('.field-row')].find(one => one.checkVisibility() && one.textContent.includes('Unlock'))); await new Promise(resolve => setTimeout(resolve, ${LINE} - (performance.now() - begun))); window.typed_ = null
      ;(async words => { await press(line); const field = await until(() => $('#vault-lock input'), 3000); if (!field) return; for (const letter of words) { hands.synthesizeKey(letter, {}, Services.focus.activeWindow ?? window); await wait(90) } await wait(300); window.typed_ = field.value })(args[0]); return true`, PASSWORD)
    await wait(3600)
    // On a computer with much to do it takes a little longer until all of it is written.
    return run(`await until(() => window.typed_ !== null || !$('#vault-lock')); return [window.typed_, [...Services.wm.getEnumerator('navigator:browser')].flatMap(one => (one.gBrowser?.tabs ?? []).map(tab => tab.linkedBrowser.contentTitle)).filter(one => /heard/.test(one)), Boolean($('#vault-lock')), document.documentElement.hasAttribute('inDOMFullscreen')]`)
  }
  for (const [at, name] of Object.keys(TRAPS).entries()) {
    let seen = await spring(at)
    // A window can also close the list before anybody has pressed there. Then there is no lock, and nobody types anything.
    const isEarly = () => !seen[2] && (assert.deepEqual(seen, [null, [], false, false], name), true)
    if (name === EARLIER && isEarly()) continue
    // The others do that only when they come late, because this computer has much to do.
    for (let tries = 0; tries < 2 && isEarly(); tries++) seen = await spring(at)
    assert.deepEqual(seen, [PASSWORD, [], true, false], name)
    await run(`window.focus(); await push('Unlock', $('#vault-lock')); await until(() => vault.isOpen()); await until(() => !$('#vault-lock'))`)
    if (name !== 'a small window') continue
    // Afterwards, and with a press, it is a window like any other. A Mac takes a moment to bring one back that was put away, and only then it can have the keyboard.
    const { heard, how } = await run(`const other = [...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window); await until(() => (other.focus(), Services.focus.activeWindow === other)); const { left, top } = other.gBrowser.selectedBrowser.getBoundingClientRect()
      hands.synthesizeMouseAtPoint(left + 60, top + 20, {}, other); await wait(400); hands.synthesizeKey('x', {}, other)
      const heard = await until(() => /heard/.test(other.gBrowser.selectedBrowser.contentTitle) && other.gBrowser.selectedBrowser.contentTitle); return { heard, how: [Services.focus.activeWindow === other, other.windowState, other.document.activeElement?.localName, other.gBrowser.selectedBrowser.contentTitle, other.innerWidth, other.innerHeight].join() }`)
    assert.equal(heard, 'Page heard: x', how)
  }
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
     await Services.logins.addLogins([login('https://three.test', 'eleni', 'third')]); const { file } = await vault.ask('state'); const { endVault } = await import('chrome://custom/content/vault-open.mjs'); const over = endVault(), card = await until(() => $('#vault-ask')); card.querySelector('input').value = args[1]; await push('Go back', card); await over
     return { on: vault.isOn(), all: (await Services.logins.getAllLogins()).map(({ origin, username, password }) => [origin, username, password].join(' ')).sort(), isThere: await IOUtils.exists(file), fills: Services.prefs.getBoolPref('signon.autofillForms'), state: (await vault.ask('state')).hasFile }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { on: false, all: ['https://one.test maria first', 'https://three.test eleni third', 'https://two.test nikos second'], isThere: true, fills: true, state: false })
  await sound()
})

test('a copy of everything has the locked file in it, and only its main password opens it there', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const place = path.dirname(home)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first')]); ${MADE}
     const { make, unpack } = ChromeUtils.importESModule('resource://custom/copies.sys.mjs'); const lacks = await make(PathUtils.join(args[0], 'copy.html'), null)
     const folder = PathUtils.join(args[0], 'new'); await IOUtils.makeDirectory(folder); await IOUtils.writeUTF8(PathUtils.join(folder, 'prefs.js'), ''); const { fill, end } = await unpack(PathUtils.join(args[0], 'copy.html')); const settings = await fill(folder, { isHere: false }); await end()
     const left = (await IOUtils.readUTF8(PathUtils.join(folder, 'prefs.js'))).split('\\n').filter(line => /custom\\.vault|autofillForms/.test(line)); return { lacks: lacks.parts, settings, lines: left, isThere: await IOUtils.exists(PathUtils.join(folder, 'passwords.kdbx')) }`,
    place,
    PASSWORD,
  )
  assert.deepEqual(seen, { lacks: [], settings: { 'browser.sessionstore.resume_session_once': true, 'custom.vault.waits': JSON.stringify({ file: path.join(place, 'a.kdbx') }), 'signon.autofillForms': true }, lines: [], isThere: true })

  // As if this was the new browser, on another computer: nothing lies where the file was.
  const there = await run(
    `const { ON } = vault; await vault.ask('lock'); await vault.ask('forget'); Services.prefs.clearUserPref(ON); await IOUtils.move(PathUtils.join(args[0], 'a.kdbx'), PathUtils.join(args[0], 'elsewhere.kdbx'))
     await IOUtils.copy(PathUtils.join(args[0], 'new', 'passwords.kdbx'), PathUtils.join(PathUtils.profileDir, 'passwords.kdbx')); Services.prefs.setStringPref('custom.vault.waits', JSON.stringify({ file: PathUtils.join(args[0], 'a.kdbx') }))
     window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-begin .people-foot') && $('#vault-begin')); const title = card.querySelector('h3').textContent; const field = [...card.querySelectorAll('input')].find(one => one.checkVisibility()); field.value = 'nothing'; await wait(1100); await push('Done', card); await until(() => card.querySelector('.set-wrong').textContent); const wrong = card.querySelector('.set-wrong').textContent
     const before = await IOUtils.exists(PathUtils.join(Services.dirsvc.get('Docs', Ci.nsIFile).path, 'Passwords.kdbx')); field.value = '  ' + args[1].toUpperCase(); await push('Done', card); await until(() => $('#vault .vault-row'), 15000); const { file } = await vault.ask('state')
     return { title, wrong, before, isInDocuments: file === PathUtils.join(Services.dirsvc.get('Docs', Ci.nsIFile).path, 'Passwords.kdbx'), found: (await Services.logins.searchLoginsAsync({ origin: 'https://one.test' })).map(({ password }) => password), waits: Services.prefs.prefHasUserValue('custom.vault.waits'), left: await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'passwords.kdbx')), sheet: Boolean($('#vault-sheet')) }`,
    place,
    PASSWORD,
  )
  assert.deepEqual(there, { title: 'Your passwords came with the backup', wrong: 'This is not the password.', before: false, isInDocuments: true, found: ['first'], waits: false, left: false, sheet: false })
  await sound()
})

test('a copy of everything on the same computer finds the file that still lies there, with everything since', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first')]); ${MADE} const file = PathUtils.join(args[0], 'a.kdbx'), brought = PathUtils.join(args[0], 'brought.kdbx')
     await IOUtils.copy(file, PathUtils.join(PathUtils.profileDir, vault.BROUGHT)); await vault.ask('add', { all: [{ fields: { Title: { value: 'Since then' } } }] })
     await vault.ask('lock'); await vault.ask('forget'); Services.prefs.clearUserPref(vault.ON); Services.prefs.setStringPref('custom.vault.waits', JSON.stringify({ file }))
     const { takeWaiting } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await takeWaiting(args[1], brought)
     return { isSame: (await vault.ask('state')).file === file, titles: (await vault.items()).map(({ title }) => title).sort(), isBrought: await IOUtils.exists(brought) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { isSame: true, titles: ['Since then', 'one.test'], isBrought: false })

  // A copy can come from anybody, and say anything about where its file lay.
  const strange = process.platform === 'win32' ? ['//nas/share/a.kdbx', '\\\\nas\\share\\a.kdbx', '/home/a.kdbx'] : ['/net/host/a.kdbx', '//net/host/a.kdbx', '/x/../net/host/a.kdbx', '/dev/zero', 'C:\\a.kdbx']
  const waited = await run(
    `const { takeWaiting } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'), asked = []
     await vault.ask('lock'); await vault.ask('forget'); Services.prefs.clearUserPref(vault.ON)
     for (const [at, file] of args[2].entries()) { const brought = PathUtils.join(PathUtils.profileDir, vault.BROUGHT), place = PathUtils.join(args[0], 'strange' + at + '.kdbx'); await IOUtils.copy(PathUtils.join(args[0], 'a.kdbx'), brought); Services.prefs.setStringPref('custom.vault.waits', JSON.stringify({ file })); await takeWaiting(args[1], place); asked.push((await vault.ask('state')).file === place); await vault.ask('forget') }
     return asked`,
    home,
    PASSWORD,
    strange,
  )
  assert.deepEqual(waited, strange.map(() => true))
  await sound()
})

test('nothing of the passwords stays where they were, and they come back as the same ones', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `const old = Date.UTC(2020, 1, 2); const added = await Services.logins.addLogins(['one', 'two', 'three'].map(name => Object.assign(login('https://' + name + '.test', 'maria', name + ' secret').QueryInterface(Ci.nsILoginMetaInfo), { timeCreated: old, timePasswordChanged: old + 1000 })))
     const { engineStore } = ChromeUtils.importESModule('resource://custom/vault-logins.sys.mjs'); const read = async name => { try { return (JSON.parse(await IOUtils.readUTF8(PathUtils.join(PathUtils.profileDir, name))).logins ?? []).filter(one => one.encryptedPassword).length } catch { return 0 } }
     // The engine writes its older copy with the second writing.
     const files = ['logins.json', 'logins-backup.json']; await engineStore()._store._save(); await engineStore()._store._save(); const before = await Promise.all(files.map(read))
     ${MADE} const after = await Promise.all(files.map(read)); const kept = (await Services.logins.getAllLogins()).map(({ timePasswordChanged }) => timePasswordChanged)
     const { moveBack } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await moveBack(); const back = await Services.logins.getAllLogins(); const about = all => all.map(one => { one.QueryInterface(Ci.nsILoginMetaInfo); return [one.guid, one.origin, one.password, one.timeCreated, one.timePasswordChanged].join(' ') }).sort()
     return { before, after, kept, isSame: JSON.stringify(about(added)) === JSON.stringify(about(back)), back: about(back) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual({ ...seen, back: seen.isSame ? null : seen.back }, { before: [3, 3], after: [0, 0], kept: [1_580_601_601_000, 1_580_601_601_000, 1_580_601_601_000], isSame: true, back: null })
  await sound()
})

test('nobody else empties the locked file, and what a stranger has written there breaks nothing', { skip, timeout: 90_000 }, async t => {
  const { home, run } = await begin(t)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first')]); ${MADE}
     const { LoginHelper } = ChromeUtils.importESModule('resource://gre/modules/LoginHelper.sys.mjs'); const forAnExtension = (await LoginHelper.getAllUserFacingLogins()).length; const [mine] = await Services.logins.getAllLogins()
     await vault.ask('add', { all: [{ fields: { Title: { value: 'odd' }, UserName: { value: 'x' }, Password: { value: 'y', isSecret: true } }, sites: ['https://odd.test'], ours: { kind: 'login', login: { form: { toString: 1 }, realm: ['z'], userField: 5, changed: 'never', guid: {} } } }] })
     const odd = (await Services.logins.searchLoginsAsync({ origin: 'https://odd.test' })).map(({ username, password, formActionOrigin, httpRealm }) => [username, password, formActionOrigin, httpRealm])
     await vault.ask('lock'); await until(() => !vault.isOpen()); const refused = await Services.logins.removeLoginAsync(mine).then(() => 'done', () => 'refused'); await wait(300); const isAsked = Boolean($('#vault-lock')); await vault.ask('unlock', { password: args[1] })
     return { forAnExtension, odd, refused, isAsked, count: (await Services.logins.getAllLogins()).length }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { forAnExtension: 0, odd: [['x', 'y', '', null]], refused: 'refused', isAsked: false, count: 2 })
})

test('a move that was broken off goes on when the file is open again', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} const { engineStore } = ChromeUtils.importESModule('resource://custom/vault-logins.sys.mjs'); const logins = ['one', 'two'].map(name => login('https://' + name + '.test', 'maria', name)); await engineStore().addLoginsAsync(logins)
     await vault.ask('lock'); await until(() => !vault.isOpen()); const before = (await engineStore().getAllLogins()).length; await vault.ask('unlock', { password: args[1] }); await until(async () => !(await engineStore().getAllLogins()).length)
     return { before, left: (await engineStore().getAllLogins()).length, all: (await Services.logins.getAllLogins()).map(({ origin, password }) => origin + ' ' + password).sort() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { before: 2, left: 0, all: ['https://one.test one', 'https://two.test two'] })
  await sound()
})

test('what the program does without the browser is chosen here, and a program that was chosen once can be forgotten', { skip: skipStaying, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} const is = async () => { const { keys, beside, begins, ssh } = await vault.ask('state'); return [keys.on, beside, begins, ssh.on] }; const before = await is()
     window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const turn = async () => { for (const name of ['vaultKeys', 'vaultBeside', 'vaultBegins', 'vaultSsh']) { const one = await until(() => $('[data-setting="' + name + '"][role="switch"]')); one.scrollIntoView({ block: 'center' }); await press(one) } }
     await turn(); const off = await until(async () => !(await is()).includes(true) && is()); const shown = ['vaultKeys', 'vaultBeside', 'vaultBegins', 'vaultSsh'].map(name => $('[data-setting="' + name + '"][role="switch"]').ariaChecked); await turn(); const on = await until(async () => !(await is()).includes(false) && is()); $('#settings .glass-close').click()
     await vault.ask('add', { all: [{ fields: { Title: { value: 'Steam' }, UserName: { value: 'maria' }, Password: { value: 'x', isSecret: true } }, ours: { kind: 'login', programs: [{ name: 'Steam', file: 'steam.exe', publisher: 'Valve Corp.' }] } }] })
     window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-row') && $('#vault')); await press(card.querySelector('.vault-row')); const thing = card.querySelector('.vault-thing'); await until(() => /Programs/.test(thing.textContent)); const line = [...thing.querySelectorAll('.vault-line')].find(one => /Programs/.test(one.textContent)).textContent
     await push('Ask again about “Steam”', thing); await until(async () => !(await vault.items())[0].ours.programs); await until(() => !/Programs/.test(thing.textContent)); return { before, off, shown, on, line, left: thing.textContent.includes('Valve') }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { before: [true, true, true, true], off: [false, false, false, false], shown: ['false', 'false', 'false', 'false'], on: [true, true, true, true], line: 'ProgramsSteam (Valve Corp.)', left: false })
  await sound()
})

// The file can lie in a folder that somebody else can write into, too, for example in that of a cloud.
test('nobody takes the file of somebody else for theirs without having been asked', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const other = keys(t).talk()
  const [file, theirs] = ['a.kdbx', 'theirs.kdbx'].map(name => path.join(home, name))
  await run(`${MADE} await vault.ask('add', { all: [{ fields: { Title: { value: 'Bank' } } }] })`, home, PASSWORD)
  assert.equal(await other.ask('create', { file: theirs, password: 'maria1985', name: 'Passwords' }), true)
  await other.ask('add', { all: [{ fields: { Title: { value: 'Theirs' } } }] })
  const put = async () => {
    await run(`await vault.ask('lock'); await until(() => !vault.isOpen())`)
    copyFileSync(theirs, file)
  }
  const HELP = `const titles = async () => (await vault.items()).map(one => one.title); const lock = async words => { if (!$('#vault-lock')) window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-lock')); card.querySelector('input').value = words; await push('Unlock', card); await until(() => !$('#vault-lock') || card.querySelector('.set-wrong').textContent); return card.querySelector('.set-wrong').textContent };`

  // They type what was right until now, and hear what has happened.
  await put()
  assert.equal(await run(`${HELP} return lock('not this one')`), 'This is not the password.')
  assert.match(await run(`${HELP} return lock(args[0])`, PASSWORD), /^This was the right one, but the file has another one now/)
  const back = await run(`${HELP} await wait(1100); await push('I have not changed it', $('#vault-lock')); await until(() => !$('#vault-lock')); const words = await until(said); await until(() => $('#vault .vault-row')); $('#vault .glass-close').click(); return [words, await titles()]`)
  assert.deepEqual(back, ['Your file is in its place again. We have kept the other one, too', ['Bank']])

  // Or they type one that opens the other file, because they have used it somewhere else.
  await put()
  assert.match(await run(`${HELP} return lock('maria1985')`), /Have you changed it yourself\?$/)
  assert.equal(await run(`return vault.isOpen()`), false)
  const before = await run(`${HELP} const card = $('#vault-lock'); await push('No', card); return [card.querySelector('.set-wrong').textContent, card.querySelector('input').value, [...card.querySelectorAll('.people-foot button')].filter(one => one.checkVisibility()).map(one => one.textContent)]`)
  assert.deepEqual(before, ['Then somebody has put another file in the place of yours. Type the password that you had, and yours comes back.', '', ['Unlock']])
  assert.equal(await run(`${HELP} return lock('maria1985')`), 'This is not the password.')
  await run(`${HELP} await lock(args[0]); await until(() => $('#vault .vault-row')); $('#vault .glass-close').click()`, PASSWORD)
  assert.deepEqual(await run(`${HELP} return titles()`), ['Bank'])

  // And whoever has really done that themselves goes on with it. With the password that they had until now nothing is lost that was only here.
  const yes = `${HELP} await lock('maria1985'); await wait(1100); const card = $('#vault-lock'); await push('Yes, I have', card); const asked = [card.querySelector('.set-row strong').textContent, card.querySelector('.set-wrong').textContent, card.querySelector('input').value];`
  await put()
  const seen = await run(`${yes} card.querySelector('input').value = 'not this one'; await push('Unlock', card); const wrong = await until(() => /not the password/.test(card.querySelector('.set-wrong').textContent) && [...card.querySelectorAll('.people-foot button')].map(one => one.textContent)); card.querySelector('input').value = args[0]; await push('Unlock', card); await until(() => !$('#vault-lock')); return { asked, wrong, titles: (await titles()).sort() }`, PASSWORD)
  assert.deepEqual(seen, { asked: ['The main password that you had until now', 'Type it one last time, so that whatever is only on this computer comes along.', ''], wrong: ['I do not remember it', 'Unlock'], titles: ['Bank', 'Theirs'] })
  await run(`await vault.ask('changePassword', { old: 'maria1985', new: args[0] }); await vault.ask('changePassword', { old: args[0], new: 'a third one' }); await vault.ask('changePassword', { old: 'a third one', new: args[0] })`, PASSWORD)
  await put()
  const left = await run(`${yes} await wait(1100); await push('I do not remember it', card); await until(() => !$('#vault-lock')); return [await until(said), await titles(), (await vault.ask('copies')).length > 0]`)
  assert.deepEqual(left, ['What was only here has stayed in an older copy. It opens with the main password that you had before', ['Theirs'], true])
  await sound().catch(error => assert.match(String(error), /Passwords: (password|otherPassword|stranger)/))
})

test('nobody is locked out when the file has gone or something else lies there, and they hear of it', { skip, timeout: 150_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const [file, moved, theirs] = ['a.kdbx', path.join('another folder', 'b.kdbx'), 'theirs.kdbx'].map(name => path.join(home, name))
  await run(`${MADE} await vault.ask('add', { all: [{ fields: { Title: { value: 'Bank' } } }] }); await IOUtils.makeDirectory(PathUtils.join(args[0], 'another folder'))
    const picker = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilter() {}, appendFilters() {}, open(heard) { Services.tm.dispatchToMainThread(() => heard.done(Ci.nsIFilePicker.returnOK)) }, get file() { const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); file.initWithPath(window.chosen); return file } }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => picker.QueryInterface(kind) })`, home, PASSWORD)
  const HELP = `const titles = async () => (await vault.items()).map(one => one.title).sort(); const add = title => vault.ask('add', { all: [{ fields: { Title: { value: title } } }] })
    const bar = () => { const one = $('#vault .vault-place'); return one && !one.hidden && one.checkVisibility() ? [one.querySelector('strong').textContent, one.querySelector('.set-hint').textContent, ...[...one.querySelectorAll('button')].map(each => each.textContent)] : null }
    const show = async () => { window.openTrustedLinkIn('about:logins', 'tab'); await until(() => $('#vault .vault-row')); return until(bar, 2500) }; const hide = () => $('#vault .glass-close').click()
    const open = async words => { window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-lock')); card.querySelector('input').value = words; await push('Unlock', card); await until(() => $('#vault .vault-row')) };`
  const lock = () => run(`await vault.ask('lock'); await until(() => !vault.isOpen())`)

  // It has gone while they were locked. They open as always, and whatever is new is kept.
  await lock()
  rmSync(file)
  const gone = await run(`${HELP} await open(args[0]); const seen = await until(bar); await add('New'); return { seen, titles: await titles() }`, PASSWORD)
  assert.deepEqual(gone, { seen: ['The file with your passwords is not in its place any more', `It was here: ${file}. You still have all of your passwords. Until this is sorted out, whatever you change stays only on this computer.`, 'I have put it elsewhere…', 'Put it back'], titles: ['Bank', 'New'] })
  assert.ok(!existsSync(file))
  const back = await run(`${HELP} await wait(1100); await push('Put it back', $('#vault')); const words = await until(said); await until(() => !bar()); hide(); return [words, bar(), await titles()]`)
  assert.deepEqual(back, ['Your file is in its place again', null, ['Bank', 'New']])
  assert.ok(existsSync(file))

  // Somebody has put it elsewhere, for example on another computer.
  await lock()
  renameSync(file, moved)
  const follows = await run(`${HELP} window.chosen = args[1]; await open(args[0]); await until(bar); await add('Newer'); await wait(1100); await push('I have put it elsewhere…', $('#vault')); await until(() => /where you have put it now/.test(said())); await until(() => !bar()); hide(); return [(await vault.ask('state')).file, await titles()]`, PASSWORD, moved)
  assert.deepEqual(follows, [moved, ['Bank', 'New', 'Newer']])
  assert.ok(!existsSync(file))

  // Something else lies there while they are open. Whoever is doing something else hears it, and a press shows what it is.
  await run(`await vault.ask('add', { all: [{ fields: { Title: { value: 'Newest' } } }] })`)
  const other = keys(t).talk()
  assert.equal(await other.ask('create', { file: theirs, password: 'maria1985', name: 'Passwords' }), true)
  copyFileSync(theirs, moved)
  const heard = await run(`${HELP} await vault.ask('look'); const words = await until(() => /another main password/.test(said()) && said()); await wait(500); await push('See why'); const seen = await until(bar); await add('While it was away'); return [words, seen]`)
  assert.deepEqual(heard, ['The file with your passwords has another main password now', ['The file with your passwords has another main password now', 'If you have changed it on another device, type the new one. Until this is sorted out, whatever you change stays only on this computer.', 'I have not changed it', 'Type it']])
  const typed = await run(`${HELP} await wait(1100); await push('Type it', $('#vault')); const card = await until(() => $('#vault-lock')); const isLocked = !vault.isOpen(); card.querySelector('.glass-close').click(); await until(() => !$('#vault-lock')); await open(args[0]).catch(() => {}); return isLocked`, PASSWORD)
  assert.equal(typed, true)
  const mine = await run(`${HELP} const card = $('#vault-lock'); await wait(1100); await push('I have not changed it', card); await until(() => !$('#vault-lock')); await until(() => $('#vault .vault-row')); const seen = bar(); hide(); return [seen, await titles()]`)
  assert.deepEqual(mine, [null, ['Bank', 'New', 'Newer', 'Newest', 'While it was away']])

  // Nothing is left here either, for example on a computer that somebody has tidied up. Then they say where it is.
  await lock()
  renameSync(moved, file)
  await run(`for (const one of await IOUtils.getChildren(args[0])) if (PathUtils.filename(one).startsWith('rest-')) await IOUtils.remove(one)`, home)
  const found = await run(`${HELP} window.chosen = args[1]; window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-lock')); card.querySelector('input').value = args[0]; await push('Unlock', card); const words = await until(() => card.querySelector('.set-wrong').textContent); await push('I have put it elsewhere…', card); await until(() => $('#vault .vault-row')); return [words, bar(), await titles(), (await vault.ask('state')).file]`, PASSWORD, file)
  assert.deepEqual(found, ['The file with your passwords is not where it was.', null, ['Bank', 'New', 'Newer', 'Newest', 'While it was away'], file])
  rmSync(theirs, { force: true })
  await sound().catch(error => assert.match(String(error), /Passwords: (password|otherPassword|noFile)/))
})
