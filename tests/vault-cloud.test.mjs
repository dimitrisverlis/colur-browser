// The locked file in somebody's own place at Google, Microsoft and Dropbox, with ones of our own on this computer. A second program for passwords is
// the phone: it fetches the file from there, changes it, and writes over whatever lies there then.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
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

async function start(t, { rest = 700 } = {}) {
  const all = await clouds()
  t.after(all.close)
  const browser = await begin(t, { settings: { 'custom.cloud.test': all.url, 'custom.cloud.rest': rest, 'custom.secret.name': 'Browser secrets of a test' } })
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  /** What a phone does with the file there. */
  const phone = keys(t).talk()
  const local = path.join(browser.home, '..', 'phone.kdbx')
  const fetch = async (place, password = PASSWORD) => {
    writeFileSync(local, all[place].last(FILE).bytes)
    return phone.ask('take', { file: local, password })
  }
  const send = place => all[place].put(FILE, readFileSync(local))
  const type = (title, password) => phone.ask('add', { all: [{ fields: { Title: { value: title }, Password: { value: password, isSecret: true } } }] })
  const titles = async place => {
    assert.equal(await fetch(place), true)
    return (await phone.ask('items')).filter(one => !one.isGone).map(one => one.title).sort()
  }
  const connect = async place => {
    const seen = await run(`const card = await show(); await wait(1100); const row = [...card.querySelectorAll('.set-row')].find(one => one.textContent.includes(args[0])); await push('Connect', row); const seen = await allow('yes'); await until(() => /The same there and here/.test($('#vault-cloud')?.textContent)); return seen`, NAMES[place])
    return seen
  }
  return { ...browser, all, run, phone, fetch, send, type, titles, connect, local }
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
    assert.match(asked.query.get('redirect_uri'), place === 'google' ? /^http:\/\/127\.0\.0\.1:\d+$/ : place === 'dropbox' ? /^http:\/\/localhost:5368[234]$/ : /^http:\/\/localhost:\d+$/)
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
    if (place !== 'microsoft') assert.ok(there.isEnded, 'the company has heard of it')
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
  all.google.put(FILE, readFileSync(local))
  // At Google a file is found by a number that it got when it was made.
  await fetch(`${all.url}google/files`, { method: 'POST' }).catch(() => {})
  const seen = await run(
    `Services.prefs.setStringPref('browser.download.dir', args[0]); Services.dirsvc.QueryInterface(Ci.nsIProperties); const docs = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); docs.initWithPath(args[0]); await IOUtils.makeDirectory(args[0], { ignoreExisting: true, createAncestors: true }); try { Services.dirsvc.undefine('Docs') } catch {} Services.dirsvc.set('Docs', docs)
     const card = await begin(); await wait(1100); await push('Connect…', card); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /Dropbox/.test(one.label ?? one.textContent))); await allow('yes'); await until(() => /There is no file with passwords there yet/.test(said())); return said()`,
    path.join(home, 'Documents'),
  )
  assert.match(seen, /There is no file with passwords there yet/)
  all.dropbox.put(FILE, readFileSync(local))
  const came = await run(
    `const card = $('#vault-begin'); await push('Connect…', card); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /Dropbox/.test(one.label ?? one.textContent))); await allow('yes'); await until(() => [...card.querySelectorAll('input')].filter(one => one.checkVisibility()).length === 1); await wait(1100)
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
    `const card = await show(); await wait(1100); await push('Connect', [...card.querySelectorAll('.set-row')].find(one => one.textContent.includes('Dropbox'))); await allow('yes'); await until(() => /another main password already/.test(card.textContent)); await push('Type it', card); const ask = await until(() => $('#vault-ask')); const field = ask.querySelector('input'); field.value = 'wrong'; await push('Go on', ask); const wrong = await until(() => ask.querySelector('.set-wrong').textContent)
     field.value = args[0]; await push('Go on', ask); await until(() => !$('#vault-ask')); await until(() => /The same there and here/.test(card.textContent)); return [wrong, await titles()]`,
    'another one altogether',
  )
  assert.deepEqual(asked, ['This is not the password.', ['Bank', 'Older']])
  // Ours was chosen later, so it counts there too from now on.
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
