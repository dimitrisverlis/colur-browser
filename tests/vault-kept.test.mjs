// Nothing that somebody has kept in the locked file, or was just writing, goes without a word: when their passwords move in and out, when the file is
// locked at the wrong moment, when another device has changed something, and when nobody remembers the main password.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { keys, skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const HELP = `
  /** One that a window of the engine asks for, and not a page. */
  const door = (origin, realm, name, words) => { const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init(origin, null, realm, name, words, '', ''); return one }
  const { engineStore } = ChromeUtils.importESModule('resource://custom/vault-logins.sys.mjs'), { moveBack } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs')
  const faces = some => some.map(({ origin, httpRealm, username, password }) => [origin, httpRealm, username, password].filter(Boolean).join(' ')).sort()
  const everything = async () => faces(await Services.logins.getAllLogins())
  const show = async () => { window.openTrustedLinkIn('about:logins', 'tab'); return until(() => $('#vault .vault-list') && $('#vault')) }
  const names = () => all('#vault .vault-row .glass-title').map(one => one.textContent)
  const row = name => all('#vault .vault-row').find(one => one.querySelector('.glass-title').textContent === name)
  const form = () => until(() => $('#vault .vault-form h3') && $('#vault .vault-form'))
  const field = name => [...$('#vault .vault-form').querySelectorAll('input, textarea')].find(one => one.ariaLabel === name)
  const write = (one, words) => { one.value = words; one.dispatchEvent(new Event('input', { bubbles: true })) }
  const add = (title, fields = {}, more = {}) => vault.ask('add', { all: [{ fields: { Title: { value: title }, UserName: { value: 'maria' }, Password: { value: title + ' secret', isSecret: true }, ...fields }, sites: ['https://' + title.toLowerCase() + '.test'], ...more }] }).then(([id]) => id)
`
async function start(t, options) {
  const browser = await begin(t, options)
  return { ...browser, run: (code, ...args) => browser.run(HELP + code, ...args) }
}

test('each address comes along and goes back, also two of one place, and sign-ins that are not for a page stay', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const all = [
    `login('http://shop.test', 'maria', 'one')`, `login('https://shop.test', 'maria', 'one')`, `login('https://www.shop.test', 'maria', 'one')`, `login('https://m.shop.test', 'maria', 'one')`,
    `door('https://shop.test', 'Office', 'maria', 'one')`, `door('http://router.test:8080', 'Router', 'admin', 'two')`, `login('http://router.test:8080', 'admin', 'two')`, `door('moz-proxy://proxy.test:3128', 'The network', 'maria', 'three')`,
  ]
  const seen = await run(
    `await Services.logins.addLogins([${all}]); const before = await everything(); ${MADE}
     const inside = await everything(), left = faces(await engineStore().getAllLogins()), found = faces(await Services.logins.searchLoginsAsync({ origin: 'moz-proxy://proxy.test:3128' })), titles = (await vault.items()).length
     const known = faces(await Services.logins.searchLoginsAsync({ origin: 'https://shop.test', httpRealm: 'Office' })); await moveBack(); return { before, inside, left, found, known, titles, after: await everything() }`,
    home,
    PASSWORD,
  )
  assert.equal(seen.before.length, all.length)
  assert.deepEqual([seen.inside, seen.after], [seen.before, seen.before])
  const proxy = ['moz-proxy://proxy.test:3128 The network maria three']
  assert.deepEqual([seen.left, seen.found, seen.known], [proxy, proxy, ['https://shop.test Office maria one']])
  // Addresses of one place are one thing, and what a window of the engine asks for is another one.
  assert.equal(seen.titles, 4)
  await sound()
})

test('of two passwords for the same name the newer one goes back', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} const at = when => ({ created: when, changed: when }); const thing = (words, when) => ({ fields: { Title: { value: words }, UserName: { value: 'maria' }, Password: { value: words, isSecret: true } }, sites: ['https://shop.test'], ...at(when) })
     await vault.ask('takeIn', { all: [thing('older', 1500000000), thing('newer', 1700000000), thing('oldest', 1400000000)] }); const inside = (await vault.items()).length; await moveBack(); return { inside, after: await everything() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { inside: 3, after: ['https://shop.test maria newer'] })
  await sound()
})

test('nothing is called saved before it is, and with one press it is after all', { skip, timeout: 90_000 }, async t => {
  const { home, run } = await start(t)
  const seen = await run(
    `${MADE} const known = await add('Known'); await vault.ask('lock'); await until(() => !vault.isOpen())
     // As the engine does it after a press on «Save» (LoginManagerPrompter.sys.mjs).
     const save = async one => { ConfirmationHint.show(null, 'confirmation-hint-password-created'); await Services.logins.addLoginAsync(one).catch(() => {}) }
     const first = save(login('https://new.test', 'eleni', 'a new one')); await until(() => $('#vault-lock')); await wait(300); const early = said(); $('#vault-lock .glass-close').click(); await first; const no = await until(said)
     await push('Save it', $('#toast')); await unlock(args[1]); const yes = await until(() => /saved/i.test(said()) && !/not/.test(said()) && said()), there = await everything()
     // A page that only asks for the password, for example the one on which somebody changes it.
     await vault.ask('lock'); await until(() => !vault.isOpen()); const second = save(login('https://known.test', '', 'changed')); await unlock(args[1]); await second; const changed = await everything()
     // The same once more is nothing new, and no mistake.
     await vault.ask('lock'); await until(() => !vault.isOpen()); $('#toast .glass-control, #toast .glass-close')?.click(); const third = save(login('https://known.test', 'maria', 'changed')); await unlock(args[1]); await third; const again = await until(() => /saved/i.test(said()) && said()); return { early, no, yes, there, changed, again, count: (await vault.items()).length }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    early: '',
    no: 'The password was not saved, because your passwords are locked',
    yes: 'Password saved',
    there: ['https://known.test maria Known secret', 'https://new.test eleni a new one'],
    changed: ['https://known.test maria changed', 'https://new.test eleni a new one'],
    again: 'Password saved',
    count: 2,
  })
})

test('what another device changes shows at once, and writing here does not take it away', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  await run(`${MADE} await add('Bank'); const win = await show(); await until(() => names().includes('Bank')); return true`, home, PASSWORD)
  // Another program opens the same file, as a phone does through a synced folder.
  const other = keys(t).talk()
  await other.ask('lockAfter', { minutes: 0 })
  assert.equal(await other.ask('take', { file: path.join(home, 'a.kdbx'), password: PASSWORD }), true)
  const [{ id }] = await other.ask('items')
  await other.ask('add', { all: [{ fields: { Title: { value: 'From the phone' } }, ours: { kind: 'note' } }] })
  assert.deepEqual(await run(`return [await until(() => names().includes('From the phone'), 15000), vault.isOpen()]`), [true, true])
  // Somebody has the form open here while the phone gives the same thing another site and a note.
  await run(`row('Bank').click(); await push('Change', $('#vault .vault-thing')); await form(); write(field('User name'), 'eleni'); return true`)
  await other.ask('change', { all: [[id, { fields: { Notes: { value: 'from the phone' } }, sites: ['https://bank.test', 'https://new.bank.test'] }]] })
  const seen = await run(
    `await until(async () => (await vault.ask('fields', { id: args[0] })).Notes?.value === 'from the phone', 15000); await push('Save', $('#vault .vault-form')); await until(() => !$('#vault .vault-form')); const item = (await vault.items()).find(one => one.id === args[0]), fields = await vault.ask('fields', { id: args[0] }); return { user: fields.UserName.value, note: fields.Notes?.value, sites: item.sites, password: fields.Password.value }`,
    id,
  )
  assert.deepEqual(seen, { user: 'eleni', note: 'from the phone', sites: ['https://bank.test', 'https://new.bank.test'], password: 'Bank secret' })
  await sound()
})

test('a field with several lines stays as it is, and somebody can add fields of their own', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} const id = await add('Shop', { 'Recovery codes': { value: 'aaa\\nbbb\\nccc', isSecret: true }, Branch: { value: 'Athens' } }); const win = await show(); await until(() => row('Shop')); row('Shop').click(); await push('Change', win.querySelector('.vault-thing')); const card = await form()
     const codes = field('Recovery codes'), look = [codes.localName, codes.value, getComputedStyle(codes).webkitTextSecurity]; write(field('Name'), 'The shop')
     const own = async (name, words) => { await push('Another field', card); const [title, value] = [...card.querySelectorAll('.vault-own')].at(-1).querySelectorAll('input, textarea'); write(title, name); write(value, words) }
     await own('', 'x'); await push('Save', card); const nameless = card.querySelector('.set-wrong').textContent; const first = card.querySelector('.vault-own input'); write(first, 'Password'); await push('Save', card); const taken = card.querySelector('.set-wrong').textContent
     write(first, 'Customer number'); card.querySelector('.vault-own [role="checkbox"]').click(); await push('Save', card); await until(() => !$('#vault .vault-form')); const now = await vault.ask('fields', { id }); return { look, nameless, taken, title: now.Title.value, codes: now['Recovery codes'], own: now['Customer number'], branch: now.Branch.value, before: (await vault.ask('earlier', { id })).length }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    look: ['textarea', 'aaa\nbbb\nccc', 'disc'],
    nameless: 'The field needs a name.',
    taken: 'There is a field with the name “Password” already.',
    title: 'The shop',
    codes: { value: 'aaa\nbbb\nccc', isSecret: true },
    own: { value: 'x', isSecret: true },
    branch: 'Athens',
    before: 1,
  })
  await sound()
})

test('what somebody has written and not kept is asked about, and survives the lock', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); await add('Shop'); const win = await show(); await until(() => row('Shop')); const question = () => $('#vault .vault-question')?.textContent ?? null, thing = () => $('#vault .vault-thing')
     const edit = async name => { row(name).click(); await push('Change', thing()); await form() }, passwordOf = async name => (await vault.ask('fields', { id: (await vault.items()).find(one => one.title === name).id })).Password.value
     // Nothing was changed, so nobody is asked.
     await edit('Bank'); row('Shop').click(); await wait(150); const calm = [question(), thing().querySelector('h3').textContent]
     await edit('Bank'); write(field('Password'), 'typed'); row('Shop').click(); await wait(150); const asked = [question(), Boolean($('#vault .vault-form'))]; await push('No', $('#vault .vault-form')); await wait(200); const left = [thing().querySelector('h3').textContent, await passwordOf('Bank')]
     await edit('Bank'); write(field('Password'), 'typed'); field('Password').focus(); await key('KEY_Escape'); await wait(150); const escaped = [question(), Boolean($('#vault'))]; win.querySelector('.glass-close').click(); await wait(150); const stays = Boolean($('#vault')); await push('Save', $('#vault .people-foot')); await until(() => !$('#vault')); const kept = await passwordOf('Bank')
     // It locks by itself while somebody is away, in the middle of something.
     await show(); await until(() => row('Shop')); await edit('Shop'); write(field('Notes'), 'half a sen'); await vault.ask('lock'); await until(() => !$('#vault')); const told = said(); await push('Unlock', $('#toast')); await unlock(args[1]); await form(); const back = [field('Notes').value, field('Name').value, field('Password').value]
     await push('Save', $('#vault .vault-form')); await until(() => !$('#vault .vault-form')); const note = (await vault.ask('fields', { id: (await vault.items()).find(one => one.title === 'Shop').id })).Notes.value; return { calm, asked, left, escaped, stays, kept, told, back, note }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    calm: [null, 'Shop'],
    asked: ['Keep what you have written?', true],
    left: ['Shop', 'Bank secret'],
    escaped: ['Keep what you have written?', true],
    stays: true,
    kept: 'typed',
    told: 'Your passwords have locked. You will find what you were writing when you unlock them',
    back: ['half a sen', 'Shop', 'Shop secret'],
    note: 'half a sen',
  })
  await sound()
})

test('going back wants the main password, because nothing else opens the file from then on', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first')]); ${MADE} window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const more = $('.set-pane > .set-rarer'); if (more?.ariaExpanded === 'false') more.click(); await push('Go back', $('[data-setting="vaultEnd"]'))
     const card = await until(() => $('#vault-ask')); card.querySelector('input').value = 'something else'; await push('Go back', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent), on = vault.isOn(); card.querySelector('input').value = args[1]; await push('Go back', card); await until(() => !vault.isOn()); return { wrong, on, off: !vault.isOn(), all: await everything() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { wrong: 'This is not the password.', on: true, off: true, all: ['https://one.test maria first'] })
  await sound()
})

test('whoever has forgotten the main password hears what can help, and can begin anew without losing the old file', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); await vault.ask('lock'); await until(() => !vault.isOpen()); window.openTrustedLinkIn('about:logins', 'tab'); const lock = await until(() => $('#vault-lock')); await push('I do not remember it', lock); const card = await until(() => $('#vault-forgotten .set-panel') && $('#vault-forgotten'))
     const ways = [...card.querySelectorAll('.set-row strong')].map(one => one.textContent); await push('New file', card); await wait(700); await push('Yes, begin anew', card); const next = await until(() => $('#vault-begin .vault-words')?.textContent && $('#vault-begin'))
     return { ways, isLocked: Boolean($('#vault-lock')), on: vault.isOn(), hasFile: (await vault.ask('state')).hasFile, fills: Services.prefs.getBoolPref('signon.autofillForms'), kept: (await Services.logins.addLogins([login('https://later.test', 'maria', 'x')])).length, title: next.querySelector('h3').textContent }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { ways: ['The sheet for the drawer', 'An older copy', 'Begin anew, with a new file'], isLocked: false, on: false, hasFile: false, fills: true, kept: 1, title: 'One locked file, and only yours' })
  assert.ok(existsSync(path.join(home, 'a.kdbx')))
  // The old one opens again on the day when somebody remembers.
  assert.equal(await run(`return vault.ask('take', { file: PathUtils.join(args[0], 'a.kdbx'), password: args[1] })`, home, PASSWORD), true)
  await sound()
})

test('an easy main password is refused, at the beginning and later', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const first = await run(`const card = await begin(); [...card.querySelectorAll('[role="radio"]')].find(one => /My own/.test(one.textContent)).click(); await wait(100); const [one, again] = [...card.querySelectorAll('input')].filter(one => one.checkVisibility()); const seen = []
    for (const words of ['short', '1234567890', 'password12']) { one.value = again.value = words; await push('Done', card); seen.push(await until(() => card.querySelector('.set-wrong').textContent)); await wait(50) }
    $('#vault-begin .glass-close').click(); return seen`)
  const easy = 'This one is easy to guess. Take a longer one, or choose the six words.'
  assert.deepEqual(first, ['It needs at least 10 letters.', easy, easy])
  const later = await run(
    `${MADE} const { openChange } = await import('chrome://custom/content/vault-open.mjs'); const over = openChange(); const card = await until(() => $('#vault-ask')); const [old, next, again] = card.querySelectorAll('input'); old.value = args[1]; next.value = again.value = 'qwertyuiop'; await push('Change', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent)
     next.value = again.value = 'kavala rain 47 lamps'; await push('Change', card); const isDone = await over; await vault.ask('lock'); return { wrong, isDone, opens: await vault.ask('unlock', { password: 'kavala rain 47 lamps' }) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(later, { wrong: easy, isDone: true, opens: true })
  await sound()
})

test('when the program has gone the browser says so, and does not pretend that there are no passwords', { skip, timeout: 60_000 }, async t => {
  const { home, run } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); await vault.end(); const empty = PathUtils.join(PathUtils.profileDir, 'empty'); await IOUtils.makeDirectory(empty); const place = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); place.initWithPath(empty); const { dirsvc } = Services, real = dirsvc.get('GreBinD', Ci.nsIFile); dirsvc.undefine('GreBinD'); dirsvc.set('GreBinD', place)
     try {
       const wrong = await until(async () => { try { await vault.ask('state'); return null } catch (error) { return error.wrong } }); window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const line = $('[data-setting="vaultMissing"] strong')?.textContent, pretends = /no saved passwords/.test($('.set-pane').textContent), begins = Boolean($('[data-setting="vaultBegin"]'))
       $('#settings .glass-close').click(); ConfirmationHint.show(null, 'confirmation-hint-password-created'); await Services.logins.addLoginAsync(login('https://new.test', 'eleni', 'x')).catch(() => {}); const told = await until(said); return { wrong, line, pretends, begins, told, isMissing: vault.isMissing() }
     } finally { dirsvc.undefine('GreBinD'); dirsvc.set('GreBinD', real) }`,
    home,
    PASSWORD,
  )
  const missing = 'The program that opens your passwords is missing'
  assert.deepEqual(seen, { wrong: 'missing', line: missing, pretends: false, begins: false, told: missing, isMissing: true })
})

test('a new password can be longer, without signs, or made of words, and that is remembered', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); const win = await show(); await until(() => row('Bank')); row('Bank').click(); await push('Change', win.querySelector('.vault-thing')); const card = await form(), made = () => field('Password').value, next = async work => { const before = made(); await work(); return until(() => made() !== before && made()) }
     const first = await next(() => push('Make one', card)), long = await next(() => push('Longer', card)), plain = await next(() => push('Signs', card)), words = await next(() => push('As words', card)); await push('Cancel', card)
     row('Bank').click(); await push('Change', win.querySelector('.vault-thing')); const later = await form(); const again = await next(() => push('Make one', later)); return { first: first.length, long: long.length, plain: /^[\\da-zA-Z]{24}$/.test(plain), words: words.split(' ').length, again: again.split(' ').length }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { first: 20, long: 24, plain: true, words: 4, again: 4 })
  await sound()
})
