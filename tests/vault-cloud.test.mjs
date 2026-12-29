// The locked file in somebody's own place at Google, Microsoft and Dropbox, with ones of our own on this computer. A second program for passwords is
// the phone: it fetches the file from there, changes it, and writes over whatever lies there then.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { clouds, skip as noClouds } from './lib/clouds.mjs'
import { keys, skip as noKeys } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const skip = noKeys || noClouds
const FILE = 'Passwords.kdbx'
const NAMES = { google: 'Google Drive', microsoft: 'OneDrive', dropbox: 'Dropbox' }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (what, look, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) {
    const found = await look()
    if (found) return found
  }
  throw new Error(`Waited for nothing: ${what}`)
}

const HELP = `
  const cloud = ChromeUtils.importESModule('resource://custom/vault-cloud.sys.mjs')
  const add = (title, password) => vault.ask('add', { all: [{ fields: { Title: { value: title }, UserName: { value: 'maria' }, Password: { value: password, isSecret: true } }, sites: ['https://' + title.toLowerCase() + '.test'], ours: { kind: 'login' } }] })
  const titles = async () => (await vault.items()).filter(one => !one.isGone).map(one => one.title).sort()
  const show = async () => { window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await push('Show how', $('[data-setting="vaultCloud"]')); return until(() => $('#vault-cloud .set-panel') && $('#vault-cloud')) }
  /** The page of that company, and what somebody presses there. */
  const allow = async answer => { const tab = await until(() => gBrowser.tabs.find(one => /^Permission at/.test(one.label))); await wait(300); const seen = [tab.label, $('#cloud-link')?.textContent ?? '']; await SpecialPowersPress(tab, answer); return seen }
  const SpecialPowersPress = (tab, id) => tab.linkedBrowser.browsingContext.currentWindowGlobal.getActor('MarionetteCommands').executeScript('document.getElementById("' + id + '").click()', [], { sandboxName: null }).catch(() => {})
`

async function start(t, { rest = 700, settings } = {}) {
  const all = await clouds()
  t.after(all.close)
  const browser = await begin(t, { settings: { 'custom.cloud.test': all.url, 'custom.cloud.rest': rest, 'custom.secret.name': 'Browser secrets of a test', ...settings } })
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  /** What a phone does with the file there. */
  const phone = keys(t).talk()
  // Nobody may be touching this computer while the tests run, and then it would lock at once.
  await phone.ask('lockAfter', { minutes: 0 })
  const local = path.join(browser.home, '..', 'phone.kdbx')
  let now = local
  let looks = 0
  /** Another place on the phone each time. In the same one it would bring back what it had there before, and nobody could see what is missing. */
  const fetch = async (place, password = PASSWORD) => {
    now = path.join(browser.home, '..', `phone ${++looks}.kdbx`)
    writeFileSync(now, all[place].last(FILE).bytes)
    return phone.ask('take', { file: now, password })
  }
  const bytes = () => readFileSync(now)
  const send = place => all[place].put(FILE, bytes())
  const type = (title, password) => phone.ask('add', { all: [{ fields: { Title: { value: title }, Password: { value: password, isSecret: true } } }] })
  const titles = async (place, password) => {
    assert.equal(await fetch(place, password), true)
    return (await phone.ask('items')).filter(one => !one.isGone).map(one => one.title).sort()
  }
  const connect = async place => {
    const seen = await run(`const card = await show(); await wait(1100); const row = [...card.querySelectorAll('.set-row')].find(one => one.textContent.includes(args[0])); await push('Connect', row); const seen = await allow('yes'); await until(() => /The same there and here/.test($('#vault-cloud')?.textContent)); return seen`, NAMES[place])
    return seen
  }
  return { ...browser, all, run, phone, fetch, send, bytes, type, titles, connect, local }
}

for (const place of ['google', 'microsoft', 'dropbox']) {
  test(`${NAMES[place]}: it goes there locked, and what changes on either side comes to the other`, { skip, timeout: 150_000 }, async t => {
    const { all, connect, fetch, home, run, send, sound, titles, type } = await start(t)
    const there = all[place]
    await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
    const [label, window_] = await connect(place)
    assert.equal(label, `Permission at ${place}`)
    assert.match(window_, /Give the permission on the page that has opened/)
    assert.ok(!there.last(FILE).bytes.includes('Bank'), 'only locked')
    assert.deepEqual(await titles(place), ['Bank'])

    // What the company was asked: one permission, a proof, and no sign-in of anybody's own.
    const [asked] = there.asked
    assert.equal(asked.query.get('code_challenge_method'), 'S256')
    assert.match(asked.query.get('redirect_uri'), place === 'google' ? /^http:\/\/127\.0\.0\.1:\d+$/ : place === 'dropbox' ? /^http:\/\/localhost:(17392|28461|39573)$/ : /^http:\/\/localhost:\d+$/)
    if (place !== 'dropbox') assert.equal(asked.query.get('scope'), { google: 'https://www.googleapis.com/auth/drive.file', microsoft: 'Files.ReadWrite.AppFolder offline_access' }[place])
    assert.ok(there.asked.filter(({ way }) => !way.endsWith('permission')).every(({ cookie }) => !cookie), 'nothing that somebody has open goes along')

    await run(`await add('Shop', 'two')`)
    await until('the new one goes there', async () => (await titles(place)).includes('Shop'))
    await type('From the phone', 'three')
    send(place)
    await run(`await until(async () => (await titles()).includes('From the phone'), 15000)`)
    assert.deepEqual(await run(`return titles()`), ['Bank', 'From the phone', 'Shop'])

    // Both at once: the phone is a moment faster, and knows nothing of what was done here.
    await fetch(place)
    await type('Fast', 'four')
    there.before = () => send(place)
    await run(`await add('Slow', 'five'); await until(async () => (await titles()).includes('Fast'), 15000)`)
    await until('all of them are there', async () => String(await titles(place)) === String(['Bank', 'Fast', 'From the phone', 'Shop', 'Slow']))
    assert.deepEqual(await run(`return titles()`), ['Bank', 'Fast', 'From the phone', 'Shop', 'Slow'])

    // When there is nothing to say nobody writes.
    await wait(1500)
    const count = there.files.get(FILE).length
    await wait(2500)
    assert.equal(there.files.get(FILE).length, count)

    // An old key is changed for a new one, and nobody notices.
    all.age(place)
    await run(`await add('Later', 'six')`)
    await until('with a new key', async () => (await titles(place)).includes('Later'))

    const left = await run(`const card = $('#vault-cloud'); await push('Disconnect', card); await wait(1100); await push('Yes, stop it', card); await until(() => /In a folder on this computer/.test(card.textContent)); return said()`)
    assert.equal(left, 'It has stopped. The file has stayed both there and here')
    // Google would end it on all computers of this person, and Microsoft has no way for it.
    assert.equal(there.isEnded, place === 'dropbox')
    const after = there.files.get(FILE).length
    await run(`await add('Only here', 'seven')`)
    await wait(1500)
    assert.equal(there.files.get(FILE).length, after)
    await sound()
  })
}

test('another computer finds it there, and needs only the main password', { skip, timeout: 120_000 }, async t => {
  const { all, home, phone, run, sound, local, titles } = await start(t)
  await phone.ask('create', { file: local, password: PASSWORD, name: 'Passwords' })
  await phone.ask('add', { all: [{ fields: { Title: { value: 'Bank' }, UserName: { value: 'maria' }, Password: { value: 'one', isSecret: true } }, sites: ['https://bank.test'] }] })
  const seen = await run(
    `Services.dirsvc.QueryInterface(Ci.nsIProperties); const docs = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); docs.initWithPath(args[0]); await IOUtils.makeDirectory(args[0], { ignoreExisting: true, createAncestors: true }); try { Services.dirsvc.undefine('Docs') } catch {} Services.dirsvc.set('Docs', docs)
     const card = await begin(); await wait(1100); await push('Connect…', card); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /Dropbox/.test(one.label ?? one.textContent))); await allow('yes'); await until(() => /There is no file with passwords there yet/.test(said())); return said()`,
    path.join(home, 'Documents'),
  )
  assert.match(seen, /There is no file with passwords there yet/)
  all.dropbox.put(FILE, readFileSync(local))
  const came = await run(
    `const card = $('#vault-begin'); await push('Connect…', card); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /Dropbox/.test(one.label ?? one.textContent))); await allow('yes'); await until(() => !card.querySelector('.vault-words')?.checkVisibility()); await wait(1100)
     const field = [...card.querySelectorAll('input')].find(one => one.checkVisibility()); field.value = 'not it'; await push('Done', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent); field.value = args[0]; await push('Done', card); await until(() => $('#vault .vault-row'), 15000); return [wrong, await titles(), (await vault.ask('state')).file]`,
    PASSWORD,
  )
  assert.deepEqual(came.slice(0, 2), ['This is not the password.', ['Bank']])
  assert.ok(came[2].startsWith(path.join(home, 'Documents')))
  await run(`await add('From here', 'two')`)
  await until('and it goes on from there', async () => (await titles('dropbox')).includes('From here'))
  await sound()
})

test('a file with another main password there, a full place, and a permission that has gone', { skip, timeout: 150_000 }, async t => {
  const { all, connect, home, local, phone, run, titles } = await start(t)
  await phone.ask('create', { file: local, password: 'another one altogether', name: 'Passwords' })
  await phone.ask('add', { all: [{ fields: { Title: { value: 'Older' } } }] })
  all.dropbox.put(FILE, readFileSync(local))
  await wait(1100)
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  const row = `[...$('#vault-cloud').querySelectorAll('.set-row')][0].textContent`
  const asked = await run(
    `const card = await show(); await wait(1100); await push('Connect', [...card.querySelectorAll('.set-row')].find(one => one.textContent.includes('Dropbox'))); await allow('yes'); await until(() => /another main password/.test(card.textContent)); await push('Type it', card); const ask = await until(() => $('#vault-ask')); const field = ask.querySelector('input'); field.value = 'wrong'; await push('Go on', ask); const wrong = await until(() => ask.querySelector('.set-wrong').textContent)
     field.value = args[0]; await push('Go on', ask); await until(() => !$('#vault-ask')); const before = await titles(); const whose = await until(() => $('#vault-whose')); const chosen = whose.querySelector('input:checked, [aria-checked="true"]')?.closest('label, [role="radio"]').textContent ?? ''; await wait(1100); await push('Go on', whose); await until(() => !$('#vault-whose')); await until(() => /The same there and here/.test(card.textContent)); return [wrong, before, /The one that I have here/.test(chosen), await titles()]`,
    'another one altogether',
  )
  assert.deepEqual(asked, ['This is not the password.', ['Bank'], true, ['Bank', 'Older']])
  // Ours was chosen, so it counts there too from now on.
  assert.deepEqual(await titles('dropbox'), ['Bank', 'Older'])

  all.dropbox.isFull = true
  assert.match(await run(`await add('No room', 'two'); await until(() => /is full/.test(${row}), 15000); return ${row}`), /Your place there is full/)
  all.dropbox.isFull = false
  await run(`await until(() => /The same there and here/.test(${row}), 15000)`)
  assert.ok((await titles('dropbox')).includes('No room'))

  all.isAway = true
  await run(`await add('Without the internet', 'three'); await until(() => /does not answer now/.test(${row}), 15000)`)
  all.isAway = false
  await until('it goes when it can', async () => (await titles('dropbox')).includes('Without the internet'))

  all.dropbox.isEnded = true
  assert.equal(await run(`$('#vault-cloud .glass-close').click(); await until(() => /do not go to/.test(said()), 15000); return said()`), 'Your passwords do not go to Dropbox any more')
  assert.deepEqual(await run(`return titles()`), ['Bank', 'No room', 'Older', 'Without the internet'])
  assert.ok(connect)
})

/** A file that somebody else has made, locked with a password that they know. */
async function stranger(phone, local, title, password) {
  await phone.ask('forget')
  rmSync(local, { force: true })
  await phone.ask('create', { file: local, password, name: 'Passwords' })
  await phone.ask('add', { all: [{ fields: { Title: { value: title } } }] })
  return readFileSync(local)
}

test('whoever gets into that cloud can neither read anything nor take anything away', { skip, timeout: 200_000 }, async t => {
  const { all, connect, home, local, phone, run, sound, titles } = await start(t)
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  await connect('dropbox')
  const row = `[...$('#vault-cloud').querySelectorAll('.set-row')][0].textContent`
  const good = all.dropbox.last(FILE).bytes
  const theirs = await stranger(phone, local, 'Theirs', 'maria1985')

  // Nothing, half of a file, and something else. Ours takes its place again, and nobody has to do anything.
  for (const bytes of [Buffer.alloc(0), good.subarray(0, good.length / 2), Buffer.alloc(3000, 7)]) {
    all.dropbox.put(FILE, bytes)
    await until(`ours is there again after ${bytes.length}`, async () => all.dropbox.last(FILE).bytes.length === good.length)
    assert.deepEqual(await titles('dropbox'), ['Bank'])
  }

  // One of their own. Whoever does not know it can put theirs there, and hears what that means.
  all.dropbox.put(FILE, theirs)
  const about = await run(`const card = $('#vault-cloud'); await until(() => /another main password/.test(${row}), 15000); await push('It is not mine', card); await until(() => /Your file will take its place/.test(${row})); const seen = ${row}; await wait(700); await push('Put mine there', card); await until(() => /The same there and here/.test(${row}), 15000); return seen`)
  assert.match(about, /If you do not know who has put it there, change the password of this account/)
  assert.deepEqual(await titles('dropbox'), ['Bank'])
  assert.deepEqual(await run(`return titles()`), ['Bank'])

  // Or they know that password, because it is one that they use somewhere. Theirs stays the one that counts unless they say something else.
  all.dropbox.put(FILE, theirs)
  await run(`const card = $('#vault-cloud'); await until(() => /another main password/.test(${row}), 15000); await push('Type it', card); const ask = await until(() => $('#vault-ask')); ask.querySelector('input').value = 'maria1985'; await push('Go on', ask); const whose = await until(() => $('#vault-whose')); await wait(1100); await push('Go on', whose); await until(() => !$('#vault-whose')); await until(() => /The same there and here/.test(${row}), 15000)`)
  assert.deepEqual(await titles('dropbox'), ['Bank', 'Theirs'], 'it opens with the main password of this person')

  // A file that never ends, and one with a beginning that would keep the program busy for minutes.
  let most = 0
  all.dropbox.put(FILE, theirs)
  all.dropbox.instead = async ({ way }, response) => {
    if (way !== 'download') return false
    response.writeHead(200)
    const part = Buffer.alloc(1 << 20, 7)
    let sent = 0
    let gone = false
    response.once('close', () => (gone = true))
    // As fast as the very best line. The engine itself takes whatever comes, and from this same computer that is far more than anybody can count meanwhile.
    for (; !gone && sent < 700; sent++) {
      response.write(part)
      await wait(4)
    }
    most = Math.max(most, sent)
    response.end()
    return true
  }
  await run(`await until(() => /with the same name that does not open here/.test(${row}), 30000)`)
  // After 128 it hangs up. What is on its way by then counts too.
  await until('one of them has ended', () => most)
  assert.ok(most < 160, `${most} MB`)
  all.dropbox.instead = null
  await run(`const card = $('#vault-cloud'); await push('It is not mine', card); await wait(700); await push('Put mine there', card); await until(() => /The same there and here/.test(${row}), 15000)`)
  assert.deepEqual(await titles('dropbox'), ['Bank', 'Theirs'])
  await sound().catch(error => assert.match(String(error), /Passwords there|Cloud: /))
})

test('only what is whole and really ours goes there', { skip, timeout: 200_000 }, async t => {
  const { all, connect, fetch, home, run, titles } = await start(t)
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  await connect('dropbox')
  const file = path.join(home, 'a.kdbx')
  const count = () => all.dropbox.files.get(FILE).length

  // Something has damaged the file on this computer. That does not go anywhere, and a moment later it is mended.
  const before = count()
  writeFileSync(file, Buffer.alloc(5000, 7))
  await run(`cloud.syncNow(); await wait(4000)`)
  assert.equal(count(), before)
  await run(`await until(() => /has been damaged|was damaged/.test(said()), 40000)`)
  await until('it is mended', async () => (await fetch('dropbox')) && (await titles('dropbox')).join() === 'Bank')
  assert.ok(readFileSync(file).length !== 5000)

  // Somebody begins anew with another file. The one that lies there is looked at first, whoever knew it before.
  const old = all.dropbox.last(FILE).bytes
  await run(`await vault.ask('forget'); await vault.ask('create', { file: PathUtils.join(args[0], 'b.kdbx'), password: 'quite another one', name: 'Passwords' }); await until(() => /another main password/.test($('#vault-cloud').textContent), 20000)`, home)
  assert.ok(all.dropbox.last(FILE).bytes.equals(old), 'nobody has written over it')

  // Two computers begin at Google at the same moment. The other one was faster, so theirs is the file.
  await run(`const card = $('#vault-cloud'); await push('Disconnect', card); await wait(1100); await push('Yes, stop it', card); await until(() => /In a folder on this computer/.test(card.textContent))`)
  const other = await run(`return Array.from(await IOUtils.read(PathUtils.join(args[0], 'b.kdbx')))`, home)
  all.google.before = () => {
    all.google.ids.set(FILE, 'id of the other one')
    all.google.put(FILE, Buffer.from(other))
  }
  await run(`await add('From here', 'two'); $('#vault-cloud .glass-close').click(); await wait(300)`)
  await connect('google')
  assert.equal(all.google.trashed.length, 1)
  assert.equal(await fetch('google', 'quite another one'), true)
})

test('as long as something else lies in the place of our own file nothing goes there', { skip, timeout: 120_000 }, async t => {
  const { all, connect, home, run, titles, phone, local } = await start(t)
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  await connect('dropbox')
  const theirs = await stranger(phone, local, 'Theirs', 'maria1985')
  const count = all.dropbox.files.get(FILE).length
  writeFileSync(path.join(home, 'a.kdbx'), theirs)
  const seen = await run(`const card = $('#vault-cloud'); await vault.ask('look'); await until(() => /as soon as your file is in its place again/.test(card.textContent)); await add('Saved meanwhile', 'two'); await wait(2500); return [card.querySelector('.vault-place strong').textContent, card.querySelector('.vault-place').hidden]`)
  assert.deepEqual([seen, all.dropbox.files.get(FILE).length], [['The file with your passwords has another main password now', false], count])
  await run(`const card = $('#vault-cloud'); await push('I have not changed it', card); await until(() => /The same there and here/.test(card.textContent) && card.querySelector('.vault-place').hidden, 15000)`)
  await until('it goes there', async () => (await titles('dropbox')).includes('Saved meanwhile'))
  assert.deepEqual(await run(`return titles()`), ['Bank', 'Saved meanwhile'])
})

test('what comes at the worst moment is not written over', { skip, timeout: 200_000 }, async t => {
  // It looks there only when this test says so.
  const { all, bytes, connect, fetch, home, local, phone, run, send, titles, type } = await start(t, { rest: 600_000 })
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  await connect('dropbox')
  const row = `[...$('#vault-cloud').querySelectorAll('.set-row')].find(one => !one.closest('.vault-place')).textContent`

  // Somebody says that the file there is not theirs. Meanwhile their phone has put its own there, with something new in it.
  await fetch('dropbox')
  await type('From the phone', 'two')
  const fromPhone = bytes()
  all.dropbox.put(FILE, await stranger(phone, local, 'Theirs', 'maria1985'))
  await run(`cloud.syncNow(); const card = $('#vault-cloud'); await until(() => /another main password/.test(${row}), 15000); await push('It is not mine', card); await wait(700)`)
  all.dropbox.put(FILE, fromPhone)
  await run(`await push('Put mine there', $('#vault-cloud')); await until(() => /The same there and here/.test(${row}), 15000)`)
  assert.deepEqual(await run(`return titles()`), ['Bank', 'From the phone'])
  assert.deepEqual(await titles('dropbox'), ['Bank', 'From the phone'])

  // Google takes any new state. Another computer has just chosen a new main password, and theirs lies under ours for a moment.
  const change = async (from, to) => await run(`const card = $('#vault-cloud'); await push('Disconnect', card); await wait(1100); await push('Yes, stop it', card); await until(() => /In a folder on this computer/.test(card.textContent)); $('#vault-cloud .glass-close').click(); await wait(300); return [args[0], args[1]]`, from, to)
  await change('dropbox', 'google')
  await connect('google')
  await fetch('google')
  await phone.ask('changePassword', { old: PASSWORD, new: 'a new one from there' })
  await type('With the new one', 'three')
  all.google.before = () => send('google')
  await run(`await add('From here', 'four'); cloud.syncNow(); const card = $('#vault-cloud'); await until(() => /another main password/.test(${row}), 20000); await push('Type it', card); const ask = await until(() => $('#vault-ask')); ask.querySelector('input').value = args[0]; await push('Go on', ask); await until(() => !$('#vault-ask')); await until(() => /The same there and here/.test(${row}), 20000)`, 'a new one from there')
  const all_ = ['Bank', 'From here', 'From the phone', 'With the new one']
  assert.deepEqual(await run(`return titles()`), all_)
  assert.deepEqual(await titles('google', 'a new one from there'), all_)
  assert.equal(await run(`return Boolean($('#vault-whose'))`), false, 'it is known which one is the newer one')

  // Microsoft looks only at the beginning whether somebody else has written. A phone does it a moment later.
  await change('google', 'microsoft')
  await connect('microsoft')
  await fetch('microsoft', 'a new one from there')
  await type('Between two pieces', 'five')
  let hasBegun = false
  all.microsoft.instead = ({ way }) => {
    if (way.includes('createUploadSession')) hasBegun = true
    else if (hasBegun) {
      all.microsoft.instead = null
      send('microsoft')
    }
    return false
  }
  await run(`await add('Later from here', 'six'); await cloud.syncNow(); await until(async () => (await titles()).includes('Between two pieces'), 15000)`)
  await until('all of them are there', async () => (await titles('microsoft', 'a new one from there')).length === 6)
})

test('a new main password doubles nothing, also when others have changed things a moment before', { skip, timeout: 120_000 }, async t => {
  const { all, connect, fetch, home, phone, run, send, titles } = await start(t, { rest: 600_000 })
  await run(`${MADE} await add('Bank', 'one'); await add('Shop', 'one')`, home, PASSWORD)
  await connect('dropbox')
  await fetch('dropbox')
  const [{ id }] = (await phone.ask('items')).filter(one => one.title === 'Bank')
  const change = async password => {
    await phone.ask('change', { all: [[id, { fields: { Password: { value: password, isSecret: true } } }]] })
    send('dropbox')
  }
  await change('two')
  await change('three')
  const words = await run(
    `window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const row = await until(() => $('[data-setting="vaultPassword"]')); await push('Change', row); const card = await until(() => $('#vault-ask')); const [old, next, again] = card.querySelectorAll('input'); old.value = args[0]; next.value = again.value = 'a longer one than that'; await wait(800); await push('Change', card); await until(() => !$('#vault-ask'), 20000); return until(() => /was changed/.test(said()) && said())`,
    PASSWORD,
  )
  assert.equal(words, 'The main password was changed')
  // One that has not heard of it goes on with the old one.
  await change('four')
  await run(`await cloud.syncNow()`)
  const passwords = await run(`const banks = (await vault.items()).filter(one => one.title === 'Bank'); return Promise.all(banks.map(async one => (await vault.ask('fields', { id: one.id })).Password.value))`)
  assert.deepEqual(passwords.sort(), ['four', 'three'], 'only what was changed after it stands beside the other one')
  assert.deepEqual(await titles('dropbox', 'a longer one than that'), ['Bank', 'Bank', 'Shop'])
  assert.ok(existsSync(path.join(home, 'a.kdbx')) && all.dropbox.files.get(FILE).length < 9)
})

test('it stops when somebody says so, also when nobody answers', { skip, timeout: 150_000 }, async t => {
  const { all, connect, home, run } = await start(t, { settings: { 'custom.cloud.patience': 4000 } })
  await run(`${MADE} await add('Bank', 'one')`, home, PASSWORD)
  // Whoever closes the window after having given the permission does not want it any more.
  all.dropbox.instead = async ({ way }) => (way === 'keys' ? void (await wait(1500)) : false)
  const seen = await run(`const card = await show(); await wait(1100); await push('Connect', [...card.querySelectorAll('.set-row')].find(one => one.textContent.includes('Dropbox'))); await allow('yes'); await wait(500); $('#cloud-link .glass-close').click(); await wait(2500); const { place } = await cloud.syncState(); $('#vault-cloud .glass-close').click(); await wait(300); return place`)
  assert.equal(seen, '')
  assert.ok(!all.dropbox.files.has(FILE))
  all.dropbox.instead = null
  await connect('dropbox')

  // An answer that never comes.
  all.dropbox.instead = ({ way }) => way === 'about' && new Promise(() => {})
  const row = `[...$('#vault-cloud').querySelectorAll('.set-row')][0].textContent`
  await run(`await until(() => /does not answer now/.test(${row}), 20000)`)
  const took = await run(`cloud.syncNow(); await wait(300); const from = performance.now(); await cloud.signOut(); return performance.now() - from`)
  assert.ok(took < 2500, `${took}`)
})
