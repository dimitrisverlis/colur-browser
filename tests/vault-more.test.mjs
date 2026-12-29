// What somebody expects of a password manager beside passwords: favourites, tags, finding what stands in a note, addresses, an empty bin, taking everything
// along, giving one thing to somebody else, older copies, and a second file that a cloud has kept.
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { keys, skip, skipStaying } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const HELP = `
  const plain = value => ({ value }), secret = value => ({ value, isSecret: true })
  const settings = async () => { window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')) }
  const show = async () => { window.openTrustedLinkIn('about:logins', 'tab'); return until(() => $('#vault .vault-list') && $('#vault')) }
  const names = () => all('#vault .vault-row .glass-title').map(one => one.textContent)
  const row = name => all('#vault .vault-row').find(one => one.querySelector('.glass-title').textContent === name)
  const shown = async names_ => { await until(() => names().join() === names_.join()); return names() }
  const tab = async group => { await press($('#vault [data-group="' + group + '"]')); await wait(150) }
  const open = async name => { await press(await until(() => row(name))); await until(() => $('#vault .vault-head h3')?.textContent === name && $('#vault .vault-line')); await wait(150) }
  const form = () => until(() => $('#vault .vault-form h3') && $('#vault .vault-form'))
  const field = name => [...$('#vault .vault-form').querySelectorAll('input, textarea')].find(one => one.ariaLabel === name)
  const write = (one, words) => { one.value = words; one.dispatchEvent(new Event('input', { bubbles: true })) }
  const line = async words => { const one = await until(() => [...document.querySelectorAll('menupopup menuitem')].find(item => item.getAttribute('label') === words && item.checkVisibility())); if (!one) throw new Error('No line: ' + words); await wait(200); one.doCommand(); one.closest('menupopup').hidePopup() }
  const add = (title, more = {}) => vault.ask('add', { all: [{ fields: { Title: plain(title), UserName: plain('maria'), Password: secret(title + ' secret'), ...more.fields }, sites: ['https://' + title.toLowerCase() + '.test'], tags: more.tags, ours: { kind: 'login' } }] }).then(([id]) => id)
`
/** The question of Windows for a file would stand on the screen of whoever works here. This one says at once what a person would have chosen. */
const PICKER = `
  const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar); const id = Services.uuid.generateUUID()
  class Picker { QueryInterface = ChromeUtils.generateQI(['nsIFilePicker']); init(_window, title) { window.asked_ = title } appendFilter() {} appendFilters() {} get file() { const one = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); one.initWithPath(window.answer_); return one } open(done) { window.name_ = this.defaultString; done.done ? done.done(Ci.nsIFilePicker.returnOK) : done(Ci.nsIFilePicker.returnOK) } }
  registrar.registerFactory(id, 'Picker of a test', '@mozilla.org/filepicker;1', { createInstance: iid => new Picker().QueryInterface(iid) })
`

async function start(t) {
  const browser = await begin(t)
  return { ...browser, folder: path.dirname(browser.home), run: (code, ...args) => browser.run(HELP + code, ...args) }
}

test('favourites stand first, tags and notes are found, and the bin gets empty', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); await add('Shop', { fields: { Notes: plain('Το κουτί είναι κοντά στον σταθμό'), Branch: plain('Kifisia') }, tags: ['home'] }); await add('Zoo'); await show(); const first = await shown(['Bank', 'Shop', 'Zoo'])
     await open('Zoo'); await push('Among the favourites', $('#vault')); const starred = await shown(['Zoo', 'Bank', 'Shop']); await tab('star'); const only = names(); await tab('all')
     const search = $('#vault .glass-search input'); const find = async words => { write(search, words); await wait(500); return names() }
     const found = { notes: await find('ΣΤΑΘΜΟ'), own: await find('kifi'), secret: await find('shop secret'), nothing: await find('nowhere'), tag: await find('home') }; await find('')
     await open('Shop'); await press([...$('#vault').querySelectorAll('.vault-tags button')][0]); const byTag = [search.value, names()]; await find('')
     await open('Bank'); await push('Change', $('#vault')); await form(); write(field('Tags'), 'work, home ,work'); await push('Save', $('#vault .vault-form')); await until(() => $('#vault .vault-tags')); const tags = [...$('#vault').querySelectorAll('.vault-tags button')].map(one => one.textContent)
     await push('No longer a favourite', (await open('Zoo'), $('#vault'))); await shown(['Bank', 'Shop', 'Zoo']); for (const name of ['Bank', 'Zoo']) { await open(name); await push('Delete', $('#vault .vault-foot')); await until(() => !row(name)) }
     await tab('gone'); const gone = await shown(['Bank', 'Zoo']); const bin = $('#vault .vault-emptying'); await push('Empty the bin', bin); await wait(700); await push('Yes, all for good', bin); await until(() => !names().length)
     return { first, starred, only, found, byTag, tags, gone, left: (await vault.items()).map(({ title }) => title), isHidden: bin.hidden }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    first: ['Bank', 'Shop', 'Zoo'],
    starred: ['Zoo', 'Bank', 'Shop'],
    only: ['Zoo'],
    found: { notes: ['Shop'], own: ['Shop'], secret: [], nothing: [], tag: ['Shop'] },
    byTag: ['home', ['Shop']],
    tags: ['work', 'home'],
    gone: ['Bank', 'Zoo'],
    left: ['Shop'],
    isHidden: true,
  })
  await sound()
})

test('whoever asks for all cards does not lose what they are just writing', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await add('Bank'); await show(); await open('Bank'); await push('Change', $('#vault')); await form(); write(field('Name'), 'My bank')
     // As the last line of the list under a field does it.
     window.openPreferences('privacy-payment-methods-autofill'); const asks = Boolean(await until(() => $('#vault .vault-question'))), still = field('Name').value
     await push('Save', $('#vault .vault-form')); await until(() => $('#vault [data-group="card"]')?.ariaSelected === 'true'); return { asks, still, isOver: !$('#vault .vault-form'), left: (await vault.items()).map(({ title }) => title) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { asks: true, still: 'My bank', isOver: true, left: ['My bank'] })
  await sound()
})

test('an address is written down with the name of its country and kept with its letters', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await show(); await push('Add', $('#vault')); await line('Address'); await form(); write(field('Name'), 'Home'); write(field('Who'), 'Maria Papa'); write(field('Street and number'), 'Ermou 1\\n2nd floor'); write(field('Country'), 'greece'); await push('Save', $('#vault .vault-form'))
     await until(() => $('#vault .vault-line')); const shown_ = [...$('#vault').querySelectorAll('.vault-line')].map(one => one.querySelector('.vault-label').textContent + ': ' + one.querySelector('.vault-value').textContent); const [one] = await vault.ask('addresses')
     await push('Change', $('#vault')); await form(); const again = field('Country').value; await push('Cancel', $('#vault .vault-form')); return { shown: shown_, fields: one.fields, again }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    shown: ['Who: Maria Papa', 'Street and number: Ermou 1\n2nd floor', 'Country: Greece'],
    fields: { Title: 'Home', UserName: 'Maria Papa', Street: 'Ermou 1\n2nd floor', Country: 'GR' },
    again: 'Greece',
  })
  await sound()
})

test('everything leaves in a table, a list or a locked copy, and only with the main password', { skip, timeout: 120_000 }, async t => {
  const { folder, home, run, sound } = await start(t)
  await run(`${PICKER} ${MADE} await add('Bank'); await vault.ask('add', { all: [{ fields: { Title: plain('Visa'), Number: secret('4111111111111111') }, ours: { kind: 'card' } }] })`, home, PASSWORD)
  const [table, list, locked] = ['all.csv', 'all.json', 'copy.kdbx'].map(name => path.join(folder, name))
  const take = (form, file, password) =>
    run(
      `window.answer_ = args[1]; $('#vault-export .glass-close')?.click(); await settings(); await push('Choose how', await until(() => $('[data-setting="vaultExport"]'))); $('#settings .glass-close').click(); const card = await until(() => $('#vault-export .set-choice') && $('#vault-export')); await press(card.querySelector('[data-value="' + args[0] + '"]'))
       const warns = card.querySelector('.vault-watch').checkVisibility(); await push('Choose the place', card); const ask_ = await until(() => $('#vault-ask input') && $('#vault-ask')); ask_.querySelector('input').value = 'wrong one'; await push('Go on', ask_); await until(() => ask_.querySelector('.set-wrong').textContent); const wrong = ask_.querySelector('.set-wrong').textContent, before = await IOUtils.exists(args[1])
       ask_.querySelector('input').value = args[2]; await push('Go on', ask_); await until(() => card.querySelector('.glass-button.primary')?.textContent === 'Close'); return { warns, wrong, before, name: window.name_, says: [...card.querySelectorAll('.set-panel:not([hidden]) .set-words > *')].map(one => one.textContent) }`,
      form,
      file,
      password,
    )
  assert.deepEqual(await take('table', table, PASSWORD), { warns: true, wrong: 'This is not the password.', before: false, name: 'Passwords.csv', says: ['It was written, with one thing in it', 'all.csv', 'One card, address or note does not fit into a table and was left out.', 'Delete it as soon as you are done', 'As long as it is there, your passwords lie open for whoever finds the file.'] })
  assert.equal(readFileSync(table, 'utf8'), 'name,url,username,password,note,otpauth\r\nBank,https://bank.test,maria,Bank secret,,\r\n')
  const gone = await run(`const card = $('#vault-export'); await push('Delete the file', card); await wait(700); await push('Yes, delete it', card); await until(() => said() === 'The file was deleted'); return said()`)
  assert.deepEqual([gone, existsSync(table)], ['The file was deleted', false])
  await take('list', list, PASSWORD)
  // What we write we can read, too, and so nothing in it comes twice.
  const again = await run(`const { thingsInFile, takeIn } = ChromeUtils.importESModule('resource://custom/vault-files.sys.mjs'); const { from, things } = await thingsInFile(args[0]); const { added, more, same } = await takeIn(things); return { from, count: things.length, added: added.length, same: same + more }`, list)
  assert.deepEqual(again, { from: 'bitwarden', count: 2, added: 0, same: 2 })
  const { says } = await take('locked', locked, PASSWORD)
  assert.deepEqual(says, ['2 were written', 'copy.kdbx'])
  assert.ok(!readFileSync(locked).includes('maria'))
  await sound()
})

test('one thing goes to somebody else in a small locked file', { skip, timeout: 90_000 }, async t => {
  const { folder, home, run, sound } = await start(t)
  const file = path.join(folder, 'for nikos.kdbx')
  const seen = await run(
    `${PICKER} ${MADE} const bank = await add('Bank'); await add('Shop'); await show(); await open('Bank'); window.answer_ = args[2]; await push('Give it to somebody', $('#vault')); const card = await until(() => $('#vault-share .vault-words')?.textContent && $('#vault-share')); const words = () => card.querySelector('.vault-words').textContent
     const first = words(); await push('Other words', card); await until(() => words() !== first); const word = words(); await push('Save the file', card); await until(() => button('Copy instructions', card)); const says = [...card.querySelectorAll('.set-words > *')].map(one => one.textContent)
     // Whoever gets it brings it in like any other file of KeePass.
     await vault.ask('erase', { ids: [bank] }); const came = await vault.ask('bring', { file: args[2], password: word }); return { count: word.split(' ').length, hasWord: says.includes(word), title: says[0], came: came.added.length, names: (await vault.items()).filter(one => !one.isGone).map(({ title }) => title).sort() }`,
    home,
    PASSWORD,
    file,
  )
  assert.deepEqual(seen, { count: 5, hasWord: true, title: 'The file is ready', came: 1, names: ['Bank', 'Shop'] })
  await sound()
})

test('an older copy shows what has gone since, and gives it back', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} const bank = await add('Bank'), shop = await add('Shop'); await vault.ask('change', { all: [[bank, { fields: { Password: secret('newer'), Notes: plain('new note') } }]] }); await vault.ask('erase', { ids: [shop] }); await show(); await push('More', $('#vault')); await line('Older copies…')
     const card = await until(() => $('#vault-past [data-when]') && $('#vault-past')); const rows = () => [...card.querySelectorAll('.past-place .glass-row')].map(one => one.querySelector('.glass-title').textContent + ': ' + one.querySelector('.glass-note').textContent)
     const all_ = {}; for (const { when } of [...card.querySelectorAll('[data-when]')].map(one => one.dataset)) { await press(card.querySelector('[data-when="' + when + '"]')); await until(() => !card.querySelector('.past-place').textContent.includes('One moment')); all_[when] = rows() }
     const [when] = Object.entries(all_).find(([, rows]) => rows.length === 2); await press(card.querySelector('[data-when="' + when + '"]')); await until(() => rows().length === 2); const says = rows().sort(); const hasSecret = /secret|newer/.test(card.textContent)
     await press([...card.querySelectorAll('.past-place .glass-row')].find(one => one.textContent.startsWith('Shop')).querySelector('button')); await until(async () => (await vault.items()).length === 2); await until(() => rows().length === 1)
     await push('Bring it back', card); await until(async () => (await vault.ask('fields', { id: bank })).Password.value === 'Bank secret'); await until(() => card.querySelector('.past-place .glass-empty')); const { Notes } = await vault.ask('fields', { id: bank })
     return { day: card.querySelector('.past-day').textContent, says, hasSecret, names: (await vault.items()).map(({ title }) => title).sort(), notes: Notes.value, before: (await vault.ask('earlier', { id: bank }))[0].fields.Password.value }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { day: 'Today', says: ['Bank: Changed since: Notes and Password  ·  maria', 'Shop: It is not here any more  ·  maria'], hasSecret: false, names: ['Bank', 'Shop'], notes: '', before: 'newer' })
  await sound()
})

test('a second file that a cloud has kept comes in, and goes when somebody wants that', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await start(t)
  await run(`${MADE} await add('Bank'); return true`, home, PASSWORD)
  // The phone and this computer have written at the same moment, and the program of the cloud has given the file of the phone another name.
  const twin = path.join(home, "a (Maria's conflicted copy).kdbx")
  copyFileSync(path.join(home, 'a.kdbx'), twin)
  const phone = keys(t).talk()
  await phone.ask('lockAfter', { minutes: 0 })
  assert.equal(await phone.ask('take', { file: twin, password: PASSWORD }), true)
  await phone.ask('add', { all: [{ fields: { Title: { value: 'From the phone' } }, ours: { kind: 'note' } }] })
  await phone.ask('forget')
  const seen = await run(
    `await vault.ask('look'); await until(() => said().startsWith('What a second')); const says = said(); await wait(1200); await push('See why', $('#toast')); const card = await until(() => $('#vault .vault-place .set-row') && $('#vault')); const names_ = await shown(['Bank', 'From the phone']), bar = card.querySelector('.vault-place'), hint = bar.querySelector('.set-hint').textContent
     await wait(1100); await push('Take it away', bar); await until(() => bar.hidden); return { says, names: names_, hint, isThere: await IOUtils.exists(args[0]), left: (await vault.items()).length }`,
    twin,
  )
  assert.deepEqual(seen, {
    says: 'What a second file with your passwords had is here now, too',
    names: ['Bank', 'From the phone'],
    hint: "Beside your file lies «a (Maria's conflicted copy).kdbx», as a cloud leaves it when two devices write at the same moment. Whatever was new in it has come here, and nothing of yours has gone. Unless you have made it yourself for some reason, nobody needs it any more.",
    isThere: false,
    left: 2,
  })
  await sound()
})

test('somebody can choose the keys for the small window', { skip: skipStaying, timeout: 60_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `${MADE} await settings(); const row_ = await until(() => $('[data-setting="vaultWhich"]')); const field_ = () => row_.querySelector('.set-keys'); await until(() => field_().textContent); const first = field_().textContent
     const pressing = async (key, how) => { await press(field_()); await until(() => field_().hasAttribute('listening')); hands.synthesizeKey(key, how, window); await wait(500) }
     await pressing('c', { ctrlKey: true }); const wrong = row_.querySelector('.set-wrong').textContent, still = field_().textContent; await pressing('e', { ctrlKey: true, altKey: true }); const sign = row_.querySelector('.set-wrong').textContent === wrong && field_().textContent; await pressing('p', { ctrlKey: true, shiftKey: true }); const second = field_().textContent; const { keys } = await vault.ask('state')
     await push('As they were at first', row_); await until(() => field_().textContent === first); return { first, wrong, still, sign, second, which: keys.which, after: (await vault.ask('state')).keys.which.code }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { first: 'Ctrl Shift Space', wrong: 'Other programs need these, or they write signs such as €. Try Ctrl and Shift together with one more.', still: 'Ctrl Shift Space', sign: 'Ctrl Shift Space', second: 'Ctrl Shift P', which: { alt: false, code: 80, ctrl: true, shift: true, win: false }, after: 32 })
  await sound()
})

test('the guide asks where passwords shall stay, and leads there when it is over', { skip, timeout: 90_000 }, async t => {
  const { run, sound } = await begin(t, { settings: { 'custom.guide.done': false } })
  // Not to its end: there it would put a picture on the desktop of whoever works here.
  const seen = await run(`
    const step = () => $('#guide .guide-page')?.dataset.step
    const on = async () => { const before = step(); await press($('#guide .guide-foot button:last-child')); await until(() => step() !== before); await wait(150) }
    const chosen = () => $('#guide .guide-page [aria-checked="true"]')?.dataset.value
    const reach = async () => { await until(step); while (step() !== 'passwords') await on(); await wait(200) }
    await reach(); const usual = chosen(); await press($('#guide [data-value="vault"]')); const now = chosen()
    await on(); const next = step(); await press($('#guide .guide-foot button')); await until(() => step() === 'passwords'); const again = chosen()
    await wait(300); await press($('#guide .glass-close')); await until(() => $('#vault-begin .vault-words, #vault-begin input')); const leads = Boolean($('#vault-begin')) && !$('#guide')
    await press($('#vault-begin .glass-close')); await until(() => !$('#vault-begin'))
    window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="help"]')); const door = await until(() => all('#settings .set-row').find(one => one.querySelector('strong')?.textContent === 'Guide')); door.scrollIntoView({ block: 'center' }); await press(door.querySelector('button')); $('#settings .glass-close').click(); await reach(); const later = chosen(); await press($('#guide .glass-close')); await until(() => !$('#guide')); await wait(600)
    return { usual, now, next, again, leads, later, isQuiet: !$('#vault-begin') }`)
  assert.deepEqual(seen, { usual: 'browser', now: 'vault', next: 'theme', again: 'vault', leads: true, later: 'browser', isQuiet: true })
  await sound()
})
