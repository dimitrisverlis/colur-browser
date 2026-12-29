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
const until_ = async test => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 200))) if (await test()) return }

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
     // A page that only asks for the password, for example the one on which somebody changes it. It can also be for somebody else, so nothing is written over.
     await vault.ask('lock'); await until(() => !vault.isOpen()); const second = save(login('https://known.test', '', 'changed')); await unlock(args[1]); await second; const question = await until(() => /for which name/.test(said()) && said()), alone = await everything()
     await vault.ask('lock'); await until(() => !vault.isOpen()); const pin = save(login('https://known.test', '', '4711')); await unlock(args[1]); await pin; await until(() => /for which name/.test(said())); const both = await everything(); $('#toast .glass-control:last-child').click(); await vault.ask('remove', { ids: (await vault.items()).filter(({ user }) => !user).map(({ id }) => id), bin: 'Bin' })
     await vault.ask('lock'); await until(() => !vault.isOpen()); const third_ = save(login('https://known.test', '', 'changed')); await unlock(args[1]); await third_; await until(() => /for which name/.test(said())); await wait(300); await push('Yes, for maria', $('#toast')); await until(() => /^Password saved/.test(said())); const changed = await everything()
     // The same once more is nothing new, and no mistake.
     await vault.ask('lock'); await until(() => !vault.isOpen()); $('#toast .glass-control, #toast .glass-close')?.click(); const third = save(login('https://known.test', 'maria', 'changed')); await unlock(args[1]); await third; const again = await until(() => /saved/i.test(said()) && said()); return { early, no, yes, there, question, alone, both, changed, again, count: (await vault.items()).filter(({ isGone }) => !isGone).length }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    early: '',
    no: 'The password was not saved, because your passwords are locked',
    yes: 'Password saved',
    there: ['https://known.test maria Known secret', 'https://new.test eleni a new one'],
    question: 'The password was saved, but the page did not say for which name. Is it the new one for “maria”?',
    alone: ['https://known.test changed', 'https://known.test maria Known secret', 'https://new.test eleni a new one'],
    both: ['https://known.test 4711', 'https://known.test changed', 'https://known.test maria Known secret', 'https://new.test eleni a new one'],
    changed: ['https://known.test maria changed', 'https://new.test eleni a new one'],
    again: 'Password saved',
    count: 2,
  })
})

test('two that wait for the same main password are both told, and one press keeps both', { skip, timeout: 60_000 }, async t => {
  const { home, run } = await start(t)
  const seen = await run(
    `${MADE} await vault.ask('lock'); await until(() => !vault.isOpen()); const save = one => { ConfirmationHint.show(null, 'confirmation-hint-password-created'); return Services.logins.addLoginAsync(one).catch(() => {}) }
     const both = [save(login('https://one.test', 'maria', 'first')), save(login('https://two.test', 'maria', 'second'))]; await until(() => $('#vault-lock')); await wait(200); $('#vault-lock .glass-close').click(); await Promise.all(both); const told = await until(() => /^2 /.test(said()) && said())
     // Meanwhile the first one has come from a phone, and it is open.
     await vault.ask('unlock', { password: args[1] }); await vault.ask('add', { all: [{ fields: { Title: { value: 'one' }, UserName: { value: 'maria' }, Password: { value: 'first', isSecret: true } }, sites: ['https://one.test'] }] })
     await push('Save it', $('#toast')); await until(() => said() === 'Password saved'); return { told, all: await everything() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { told: '2 passwords were not saved, because your passwords are locked', all: ['https://one.test maria first', 'https://two.test maria second'] })
})

// The engine keeps it as soon as it stands in the field. It can be for a second account, or the page does not take it.
test('a suggested password takes nobody\'s place, whether they are locked or not', { skip, timeout: 90_000 }, async t => {
  const SIGN_UP = `<!doctype html><title>Page sign up</title><body style="margin:0"><form action="/in" style="padding:40px"><p><input id="user" name="user" autocomplete="username" style="width:300px;height:30px"></p><p><input id="new" type="password" autocomplete="new-password" style="width:300px;height:30px"></p><button>Go</button></form>`
  const { home, page, run, sound, web } = await start(t, { pages: { '/sign-up': SIGN_UP, '/in': '<!doctype html><title>Page inside</title>' } })
  const site = web.url.slice(0, -1)
  await run(`${MADE} await vault.ask('add', { all: [{ fields: { Title: { value: 'Shop' }, UserName: { value: 'anna' }, Password: { value: 'hers', isSecret: true } }, sites: [args[2]] }] }); await vault.ask('lock'); await until(() => !vault.isOpen()); return true`, home, PASSWORD, site)
  await run(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0] + '/sign-up', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === 'Page sign up'); await wait(700); await press(pageAt(100, 122)); await until(() => lines().length); await wait(300); return true`, site)
  const suggested = await run(`const line = [...popup().querySelectorAll('.field-row')].find(one => one.checkVisibility() && !/Unlock/.test(one.textContent)); const words = line.textContent; await press(line); await until(() => $('#vault-lock')); return words`)
  const typed = await page(`return document.getElementById('new').value`)
  assert.ok(typed.length >= 12 && suggested.includes(typed), `${suggested} and ${typed}`)
  const seen = await run(`await unlock(args[0]); const told = await until(() => /^Password saved/.test(said()) && said()); return { told, all: await everything(), asks: Boolean(button('Yes, for anna', document)) }`, PASSWORD)
  assert.deepEqual(seen, { told: 'Password saved', all: [`${site} ${typed}`, `${site} anna hers`].sort(), asks: false })
  await sound()
})

test('addresses with Greek letters are found in both ways of writing them, and whatever nobody can read stays with the engine', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `const { LoginHelper } = ChromeUtils.importESModule('resource://gre/modules/LoginHelper.sys.mjs'); const site = LoginHelper.getLoginOrigin('https://καφές.test/login'); await Services.logins.addLogins([login(site, 'maria', 'one'), login('https://ψωμί.test', 'maria', 'two'), door('https://καφές.test', 'Office', 'maria', 'four'), door('moz-proxy://proxy.test:3128', 'The network', 'maria', 'three')]); const before = await everything()
     // One that the engine itself cannot read any more.
     const store = engineStore(), { data } = store._store; data.logins.push({ ...data.logins[0], id: 99, guid: '{11111111-1111-1111-1111-111111111111}', hostname: 'https://broken.test', encryptedPassword: 'bm90aGluZw==' }); await store._store._save(); await store._store._save()
     // And another window saves one while the others are on their way.
     const { moveIn } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await vault.ask('create', { file: PathUtils.join(args[0], 'a.kdbx'), password: args[1], name: 'Passwords' }); const moving = moveIn(); await until(async () => (await vault.ask('items')).length); store._store.data.logins.push({ ...data.logins[0], id: 100, guid: '{22222222-2222-2222-2222-222222222222}', hostname: 'https://later.test' }); store._store.data.logins[1].encryptedPassword = store._store.data.logins.find(({ hostname }) => hostname.startsWith('moz-proxy')).encryptedPassword; await moving
     const left = store._store.data.logins.map(({ hostname }) => hostname), older = (await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'logins-backup.json'))).logins.map(({ hostname }) => hostname), found = []; const bread = LoginHelper.getLoginOrigin('https://ψωμί.test/buy'); for (const wanted of [{ origin: site, formActionOrigin: site }, { origin: bread, formActionOrigin: bread }, { origin: 'https://καφές.test', httpRealm: 'Office' }]) found.push(...(await Services.logins.searchLoginsAsync(wanted)).map(({ password }) => password))
     const titles = (await vault.items()).map(({ title }) => title).sort(); await moveBack(); return { site: site.slice(0, 12), left: left.sort(), older: older.sort(), found, titles, before, after: await everything(), store: store._store.data.logins.length }`,
    home,
    PASSWORD,
  )
  const { before, after, ...rest } = seen
  assert.deepEqual(rest, {
    site: 'https://xn--',
    left: ['https://broken.test', 'moz-proxy://proxy.test:3128'],
    older: ['https://broken.test', 'moz-proxy://proxy.test:3128'],
    // The second one had another password by then, and that one is there, too.
    found: ['one', 'two', 'three', 'four'],
    titles: ['later.test', 'καφές.test', 'καφές.test', 'ψωμί.test', 'ψωμί.test'],
    store: 6,
  })
  // In the same letters as before.
  assert.equal(before.length, 4)
  assert.equal(after.length, 5)
  for (const one of before.filter(one => !/ψωμί/.test(one))) assert.ok(after.includes(one), one)
  await sound()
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
  // And now it is deleted there while somebody writes here, once for good and once into the bin. What they wrote is the later word.
  const again = await run(`row('Bank').click(); await push('Change', $('#vault .vault-thing')); await form(); write(field('User name'), 'anna'); return true`)
  assert.equal(again, true)
  await other.ask('erase', { ids: [id] })
  const anew = await run(
    `await until(async () => !(await vault.ask('items')).some(one => one.id === args[0]), 15000); await push('Save', $('#vault .vault-form')); await until(() => !$('#vault .vault-form')); const told = said(), now = (await vault.items()).find(({ title }) => title === 'Bank'), fields = await vault.ask('fields', { id: now.id }); row('Bank').click(); await push('Change', $('#vault .vault-thing')); await form(); write(field('User name'), 'katerina'); return { told, isNew: now.id !== args[0], id: now.id, user: fields.UserName.value, note: fields.Notes.value, sites: now.sites, password: fields.Password.value }`,
    id,
  )
  assert.deepEqual({ ...anew, id: 0 }, { told: 'Another device had deleted it meanwhile. We have kept it as a new one', isNew: true, id: 0, user: 'anna', note: 'from the phone', sites: ['https://bank.test', 'https://new.bank.test'], password: 'Bank secret' })
  await until_(async () => (await other.ask('items')).some(one => one.id === anew.id))
  await other.ask('remove', { ids: [anew.id], bin: 'Bin' })
  const back = await run(`await until(async () => (await vault.ask('items')).find(one => one.id === args[0])?.isGone, 15000); await push('Save', $('#vault .vault-form')); await until(() => !$('#vault .vault-form')); const now = (await vault.items()).find(one => one.id === args[0]); return [now.isGone, now.user]`, anew.id)
  assert.deepEqual(back, [false, 'katerina'])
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
     await push('Save', $('#vault .vault-form')); await until(() => !$('#vault .vault-form')); const note = (await vault.ask('fields', { id: (await vault.items()).find(one => one.title === 'Shop').id })).Notes.value
     // Whoever presses «Lock» and leaves relies on it. What they were writing is there again afterwards, too.
     await edit('Shop'); write(field('Notes'), 'and more'); await push('Lock', $('#vault .set-nav')); const locks = await until(() => !vault.isOpen() && !$('#vault')); await push('Unlock', $('#toast')); await unlock(args[1]); await form(); const more = field('Notes').value; return { calm, asked, left, escaped, stays, kept, told, back, note, locks, more }`,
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
    locks: true,
    more: 'and more',
  })
  await sound()
})

test('going back wants the main password, because nothing else opens the file from then on', { skip, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `await Services.logins.addLogins([login('https://one.test', 'maria', 'first')]); ${MADE} window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const more = $('.set-pane > .set-rarer'); if (more?.ariaExpanded === 'false') more.click(); await push('Go back', $('[data-setting="vaultEnd"]'))
     const card = await until(() => $('#vault-ask')); card.querySelector('input').value = 'something else'; await push('Go back', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent), on = vault.isOn(); const win = await show(); await until(() => row('one.test')); row('one.test').click(); await push('Change', win.querySelector('.vault-thing')); await form(); write(field('Notes'), 'only for me'); card.querySelector('input').value = args[1]
     // The other window lies over this one now.
     button('Go back', card).click(); const off = await until(() => !vault.isOn()); await until(() => !$('#vault') && !$('#vault-ask')); const all_ = await everything()
     await vault.ask('create', { file: PathUtils.join(args[0], 'b.kdbx'), password: 'another person here', name: 'Passwords' }); const { moveIn: again } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await again(); const next = await show(); await wait(800); return { wrong, on, off, all: all_, sees: Boolean(next.querySelector('.vault-form')) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { wrong: 'This is not the password.', on: true, off: true, all: ['https://one.test maria first'], sees: false })
  await sound()
})

test('only the owner can begin anew, and nobody else gets to see anything of theirs that way', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} const { LoginHelper } = ChromeUtils.importESModule('resource://gre/modules/LoginHelper.sys.mjs'); let isThere = false; const asked = []; LoginHelper.requestReauth = async (browser, until_, sentence) => (asked.push([until_, sentence]), { isAuthorized: isThere })
     // With an account at Mozilla, which has all passwords of its owner.
     Services.prefs.setStringPref('services.sync.username', 'maria@example.test'); const travels = () => !Services.prefs.getStringPref('custom.account.without', '').includes('passwords'); const before = travels()
     await add('Bank'); await show(); await until(() => row('Bank')); row('Bank').click(); await push('Change', $('#vault .vault-thing')); await form(); write(field('Notes'), 'only for me'); await vault.ask('lock'); await until(() => !$('#vault')); await push('Unlock', $('#toast')); await push('I do not remember it', await until(() => $('#vault-lock')))
     const card = await until(() => $('#vault-forgotten .set-panel') && $('#vault-forgotten')); const anew = async () => { await push('New file', card); await wait(700); await push('Yes, begin anew', card) }; await anew(); const no = await until(() => card.querySelector('.set-wrong').textContent), stays = vault.isOn()
     isThere = true; await anew(); await until(() => $('#vault-begin .vault-words')?.textContent); const after = travels(), isOver = !vault.isOn(); $('#vault-begin .glass-close').click(); Services.prefs.clearUserPref('services.sync.username')
     // Somebody else begins with a file of their own.
     await vault.ask('create', { file: PathUtils.join(args[0], 'b.kdbx'), password: 'another person here', name: 'Passwords' }); await moveIn(); const win = await show(); await wait(800); const sees = [Boolean(win.querySelector('.vault-form')), names()]; return { asked, before, no, stays, after, isOver, sees }`,
    home,
    PASSWORD,
  )
  const sentence = 'Confirm that it is you, to begin with a new file for passwords.'
  assert.deepEqual(seen, { asked: [[0, sentence], [0, sentence]], before: false, no: 'It was not confirmed that it is you.', stays: true, after: false, isOver: true, sees: [false, []] })
  await sound()
})

test('whoever has forgotten the main password hears what can help, and can begin anew without losing the old file', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  // No test asks Windows who sits here.
  await run(`const { LoginHelper } = ChromeUtils.importESModule('resource://gre/modules/LoginHelper.sys.mjs'); LoginHelper.requestReauth = async () => ({ isAuthorized: true }); return true`)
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
    // After a change the engine asks for the cards and addresses in the file. If it is still in the middle of that, the program begins once more.
    `${MADE} await add('Bank'); await wait(700); await vault.end(); const empty = PathUtils.join(PathUtils.profileDir, 'empty'); await IOUtils.makeDirectory(empty); const place = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); place.initWithPath(empty); const { dirsvc } = Services, real = dirsvc.get('GreBinD', Ci.nsIFile); dirsvc.undefine('GreBinD'); dirsvc.set('GreBinD', place)
     try {
       const wrong = await until(async () => { try { await vault.ask('state'); return null } catch (error) { return error.wrong } }); window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const line = $('[data-setting="vaultMissing"] strong')?.textContent, pretends = /no saved passwords/.test($('.set-pane').textContent), begins = Boolean($('[data-setting="vaultBegin"]'))
       $('#settings .glass-close').click(); ConfirmationHint.show(null, 'confirmation-hint-password-created'); await Services.logins.addLoginAsync(login('https://new.test', 'eleni', 'x')).catch(() => {}); const told = await until(said), isMissing = vault.isMissing(); dirsvc.undefine('GreBinD'); dirsvc.set('GreBinD', real)
       // A moment later it is there again, for example because a new version has come in.
       return { wrong, line, pretends, begins, told, isMissing, isBack: !vault.isMissing(), opens: await vault.ask('unlock', { password: args[1] }), all: (await everything()).length }
     } finally { dirsvc.undefine('GreBinD'); dirsvc.set('GreBinD', real) }`,
    home,
    PASSWORD,
  )
  const missing = 'The program that opens your passwords is missing'
  assert.deepEqual(seen, { wrong: 'missing', line: missing, pretends: false, begins: false, told: missing, isMissing: true, isBack: true, opens: true, all: 1 })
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
