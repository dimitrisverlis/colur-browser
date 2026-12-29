// Everything out of another password program into the locked file: what 1Password, Bitwarden, KeePass and any other one write, that nothing comes
// twice, and that the file which lies open to everybody is deleted when somebody says so.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { brand } from '../scripts/lib/brand.mjs'
import { root } from '../scripts/moz.mjs'
import { zipOf } from './lib/google-archive.mjs'
import { skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const FILES = `const { thingsInFile } = ChromeUtils.importESModule('resource://custom/vault-files.sys.mjs')
  const short = thing => ({ kind: thing.ours.kind, ...Object.fromEntries(Object.entries(thing.fields).map(([name, { value, isSecret }]) => [name + (isSecret ? '*' : ''), value])), ...(thing.sites.length && { sites: thing.sites }), ...(thing.tags.length && { tags: thing.tags }), ...(thing.files?.length && { files: thing.files.map(([name, bytes]) => name + ': ' + atob(bytes)) }) })
`

const field = (id, title, value) => ({ id, title, value, guarded: false, multiline: false })
const item = (categoryUuid, title, details, overview = {}, more = {}) => ({ uuid: title, favIndex: 0, createdAt: 1_500_000_000, updatedAt: 1_600_000_000, state: 'active', categoryUuid, details: { loginFields: [], notesPlain: '', sections: [], passwordHistory: [], ...details }, overview: { subtitle: '', title, url: '', urls: [], tags: [], ...overview }, ...more })
const signIn = (username, password) => [
  { value: password, id: '', name: 'password', fieldType: 'P', designation: 'password' },
  { value: username, id: '', name: 'username', fieldType: 'T', designation: 'username' },
  { value: 'on', id: '', name: 'remember', fieldType: 'C' },
]

/** As 1Password writes it, after its own description and an export of a made-up person. */
function onePassword(file) {
  const personal = [
    item('001', 'Shop', { loginFields: [...signIn('maria', 'first 🔑'), { value: '12345', id: '', name: 'customer', fieldType: 'N' }], notesPlain: 'Behind the\nstation', passwordHistory: [{ value: 'older', time: 1_550_000_000 }], sections: [{ title: 'Security', name: 's', fields: [field('a', 'one-time password', { totp: 'otpauth://totp/shop?secret=JBSWY3DPEHPK3PXP' }), field('b', 'Mother', { concealed: 'Eleni' }), field('c', 'since', { date: 1_500_000_000 }), field('d', 'see', { reference: 'x' }), field('e', 'Password', { concealed: 'another' }), field('f', 'empty', { string: '' })] }] }, { url: 'https://shop.test/', urls: [{ label: '', url: 'https://shop.test/' }, { label: '', url: 'https://shop.gr/in' }], tags: ['Home'] }),
    item('002', 'Card', { sections: [{ title: '', name: 's', fields: [field('cardholder', 'cardholder name', { string: 'MARIA P' }), field('type', 'type', { creditCardType: 'visa' }), field('ccnum', 'number', { creditCardNumber: '4111111111111111' }), field('cvv', 'verification number', { concealed: '123' }), field('expiry', 'expiry date', { monthYear: 202804 })] }] }),
    item('005', 'Gate', { password: '4711' }),
    item('006', 'Passport', { documentAttributes: { fileName: 'Passport.txt', documentId: 'abc123', decryptedSize: 7 } }),
    item('109', 'Wi-Fi', { sections: [{ title: '', name: 's', fields: [field('name', 'base station name', { string: 'Home' }), field('password', 'base station password', { concealed: 'air' }), field('server', 'server', { url: 'http://192.168.1.1' })] }] }),
    item('114', 'Server key', { sections: [{ title: '', name: 's', fields: [field('private_key', 'private key', { sshKey: { privateKey: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----', metadata: { publicKey: 'ssh-ed25519 AAAA', fingerprint: 'SHA256:x', keyType: 'ed25519' } } })] }] }),
    item('004', 'Me', { sections: [{ title: 'Address', name: 's', fields: [field('address', 'address', { address: { street: 'Ermou 1', city: 'Athens', country: 'gr', zip: '105 63', state: '' } }), field('email', 'email', { email: { email_address: 'maria@mail.test', provider: null } })] }] }),
    item('001', 'Old', { loginFields: signIn('maria', 'x') }, { url: 'https://old.test' }, { state: 'archived' }),
  ]
  const vaults = [
    { attrs: { uuid: 'a', name: 'Personal', type: 'P' }, items: personal },
    { attrs: { uuid: 'b', name: 'Work', type: 'U' }, items: [item('003', 'Notes', { notesPlain: 'Only words', documentAttributes: { fileName: 'Film.mp4', documentId: 'big', decryptedSize: 9_000_000 } })] },
  ]
  writeFileSync(
    file,
    zipOf([
      { name: 'export.attributes', contents: JSON.stringify({ version: 3, description: '1Password Unencrypted Export', createdAt: 1 }) },
      { name: 'export.data', contents: JSON.stringify({ accounts: [{ attrs: { accountName: 'Maria', uuid: 'c' }, vaults }] }) },
      { name: 'files/abc123___Passport.txt', contents: 'picture' },
      { name: 'files/big___Film.mp4', contents: Buffer.alloc(9_000_000) },
    ]),
  )
  return file
}

const TAGS = { tags: ['Personal'] }
const FROM_1PASSWORD = [
  { kind: 'login', Title: 'Shop', UserName: 'maria', 'Password*': 'first 🔑', customer: '12345', 'otp*': 'otpauth://totp/shop?secret=JBSWY3DPEHPK3PXP', 'Mother*': 'Eleni', since: '2017-07-14', 'Password 2*': 'another', Notes: 'Behind the\nstation', sites: ['https://shop.test/', 'https://shop.gr/in'], tags: ['Home', 'Personal'] },
  { kind: 'card', Title: 'Card', UserName: 'MARIA P', type: 'visa', 'Number*': '4111111111111111', 'CVV*': '123', Expiry: '04/28', ...TAGS },
  { kind: 'login', Title: 'Gate', 'Password*': '4711', ...TAGS },
  { kind: 'note', Title: 'Passport', ...TAGS, files: ['Passport.txt: picture'] },
  { kind: 'login', Title: 'Wi-Fi', 'base station name': 'Home', 'Password*': 'air', sites: ['http://192.168.1.1'], ...TAGS },
  { kind: 'ssh', Title: 'Server key', 'Public key': 'ssh-ed25519 AAAA', Fingerprint: 'SHA256:x', ...TAGS, files: ['id_ed25519: -----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n'] },
  { kind: 'address', Title: 'Me', Street: 'Ermou 1', City: 'Athens', PostalCode: '105 63', Country: 'GR', Email: 'maria@mail.test', ...TAGS },
  { kind: 'note', Title: 'Notes', Notes: 'Only words', tags: ['Work'] },
]

const PASSKEY = { credentialId: '01020304-0506-0708-090a-0b0c0d0e0f10', keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256', keyValue: Buffer.alloc(60, 7).toString('base64url'), rpId: 'shop.test', userHandle: 'bWFyaWE', userName: 'maria', counter: '0', discoverable: 'true' }
const BITWARDEN = {
  encrypted: false,
  folders: [{ id: 'f1', name: 'Home/Shops' }],
  items: [
    { id: 'one', type: 1, folderId: 'f1', name: 'Shop', notes: null, favorite: false, creationDate: '2020-01-02T03:04:05.000Z', revisionDate: '2021-01-02T03:04:05.000Z', deletedDate: null, passwordHistory: [{ lastUsedDate: '2020-06-01T00:00:00.000Z', password: 'older' }], login: { uris: [{ match: null, uri: 'https://shop.test' }, { match: null, uri: 'androidapp://com.shop' }], username: 'maria', password: 'first', totp: 'JBSWY3DPEHPK3PXP', fido2Credentials: [PASSKEY, { credentialId: '?' }] }, fields: [{ name: 'PIN', value: '12', type: 1 }, { name: 'Shows', value: 'true', type: 2 }, { name: 'Leads', value: null, type: 3 }, { name: 'URL', value: 'no site', type: 0 }] },
    { id: 'two', type: 3, name: 'Card', card: { cardholderName: 'MARIA P', brand: 'Visa', number: '4111111111111111', expMonth: '4', expYear: '2028', code: '123' } },
    { id: 'three', type: 4, name: 'Me', identity: { firstName: 'Maria', lastName: 'P', ssn: '1', company: null } },
    { id: 'four', type: 5, name: 'Key', sshKey: { privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\n', publicKey: 'ssh-rsa AAAA', keyFingerprint: 'SHA256:y' } },
    { id: 'five', type: 2, name: 'Words', notes: 'One\nTwo', secureNote: { type: 0 }, deletedDate: '2022-01-01T00:00:00.000Z' },
  ],
}
const PEM = `-----BEGIN PRIVATE KEY-----\n${Buffer.alloc(60, 7).toString('base64').replace(/(.{64})(?=.)/g, '$1\n')}\n-----END PRIVATE KEY-----\n`
const FROM_BITWARDEN = [
  { kind: 'login', Title: 'Shop', UserName: 'maria', 'Password*': 'first', 'otp*': 'JBSWY3DPEHPK3PXP', 'KPEX_PASSKEY_CREDENTIAL_ID*': 'AQIDBAUGBwgJCgsMDQ4PEA', 'KPEX_PASSKEY_PRIVATE_KEY_PEM*': PEM, KPEX_PASSKEY_RELYING_PARTY: 'shop.test', KPEX_PASSKEY_USERNAME: 'maria', 'KPEX_PASSKEY_USER_HANDLE*': 'bWFyaWE', 'PIN*': '12', Shows: 'true', 'URL 2': 'no site', sites: ['https://shop.test', 'androidapp://com.shop'], tags: ['Home/Shops'] },
  { kind: 'card', Title: 'Card', UserName: 'MARIA P', 'Number*': '4111111111111111', Expiry: '04/28', 'CVV*': '123', 'Kind of card': 'Visa' },
  { kind: 'address', Title: 'Me', UserName: 'Maria P', 'Social security number*': '1' },
  { kind: 'ssh', Title: 'Key', 'Public key': 'ssh-rsa AAAA', Fingerprint: 'SHA256:y', files: ['id_rsa: -----BEGIN OPENSSH PRIVATE KEY-----\n'] },
]

const LASTPASS = `url,username,password,totp,extra,name,grouping,fav
https://shop.test/login,maria,"a, ""b""",JBSWY3DPEHPK3PXP,A note,Shop,Home,0
http://sn,,,,"NoteType:Wi-Fi
Name:home",Wi-Fi,,0
,,,,,Nothing,,0
`
const PROTON = `type,name,url,email,username,password,note,totp,createTime,modifyTime,vault,Colour
login,Bank,"https://bank.test, https://bank.gr",maria@mail.test,maria,one,,,1,2,Personal,blue
`
const NORD = `name,url,username,password,note,cardholdername,cardnumber,cvc,expirydate,zipcode,folder,full_name,phone_number,email,address1,address2,city,country,state,type
Card,,,,,MARIA P,4111111111111111,123,04/28,105 63,,,,,,,,,,credit_card
`

test('what each program writes is understood, with everything in it', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const place = path.dirname(home)
  const write = (name, contents) => {
    const file = path.join(place, name)
    writeFileSync(file, contents)
    return file
  }
  const read = file => run(`${FILES} const found = await thingsInFile(args[0]); return found && { from: found.from, things: found.things?.map(short), aside: found.aside?.map(short), left: found.left, first: found.things?.[0] }`, file)

  const { first, ...one } = await read(onePassword(path.join(place, 'maria.1pux')))
  assert.deepEqual(one, { from: 'onepassword', things: FROM_1PASSWORD, aside: [{ kind: 'login', Title: 'Old', UserName: 'maria', 'Password*': 'x', sites: ['https://old.test'], ...TAGS }], left: { links: 1, files: ['Film.mp4'] } })
  assert.deepEqual([first.created, first.changed, first.earlier], [1_500_000_000, 1_600_000_000, [[1_550_000_000, 'older']]])

  const bitwarden = { from: 'bitwarden', things: FROM_BITWARDEN, aside: [{ kind: 'note', Title: 'Words', Notes: 'One\nTwo' }], left: { passkeys: 1, files: [] } }
  const { first: theirs, ...list } = await read(write('bitwarden_export.json', JSON.stringify(BITWARDEN)))
  assert.deepEqual(list, bitwarden)
  assert.deepEqual([theirs.created, theirs.changed, theirs.earlier], [1_577_934_245, 1_609_556_645, [[1_590_969_600, 'older']]])
  const { first: _, ...packed } = await read(write('bitwarden_export.zip', zipOf([{ name: 'data.json', contents: JSON.stringify(BITWARDEN) }, { name: 'attachments/three/bill.txt', contents: 'hi' }])))
  assert.deepEqual(packed, { ...bitwarden, things: FROM_BITWARDEN.map(thing => (thing.Title === 'Me' ? { ...thing, files: ['bill.txt: hi'] } : thing)) })
  assert.equal((await read(write('locked.json', JSON.stringify({ encrypted: true, passwordProtected: true, data: 'x' })))).from, 'locked')

  assert.deepEqual((await read(write('lastpass.csv', LASTPASS))).things, [
    { kind: 'login', Title: 'Shop', UserName: 'maria', Notes: 'A note', 'Password*': 'a, "b"', 'otp*': 'JBSWY3DPEHPK3PXP', sites: ['https://shop.test/login'], tags: ['Home'] },
    { kind: 'note', Title: 'Wi-Fi', Notes: 'NoteType:Wi-Fi\nName:home' },
  ])
  assert.deepEqual((await read(write('proton.csv', PROTON))).things, [{ kind: 'login', Title: 'Bank', UserName: 'maria', 'Password*': 'one', 'Colour*': 'blue', email: 'maria@mail.test', sites: ['https://bank.test', 'https://bank.gr'], tags: ['Personal'] }])
  const [card] = (await read(write('nord.csv', NORD))).things
  assert.deepEqual(card, { kind: 'card', Title: 'Card', UserName: 'MARIA P', Expiry: '04/28', 'Number*': '4111111111111111', 'CVV*': '123', 'zipcode*': '105 63' })

  // What is something else, and what is broken.
  assert.equal(await read(write('costs.csv', 'month,euros\nMay,12\n')), null)
  assert.equal(await read(write('other.json', '{"items":3}')), null)
  assert.equal(await read(write('other.zip', zipOf([{ name: 'a.txt', contents: 'a' }]))), null)
  for (const [name, contents] of [['cut.1pux', zipOf([{ name: 'export.data', contents: '{"accounts":[' }])], ['cut.json', '{"items":[']]) await assert.rejects(read(write(name, contents)), name)
  assert.equal((await read(path.join(root, 'keys', 'tests', 'files', 'test_db_with_password.kdbx'))).from, 'keepass')
  await sound()
})

/** What a window says, row by row, how somebody opens it from the settings, and a window of Windows for choosing a file that answers by itself with
 * `window.chosen`. */
const ROWS = `const rows = () => [...$('#vault-bring').querySelectorAll('.set-panel .set-words')].filter(one => one.checkVisibility()).map(one => [...one.children].map(line => line.textContent).filter(Boolean)); const own = () => $('#vault-bring')
  const openIt = async () => { window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await push('Bring them', await until(() => $('[data-setting="vaultBring"]'))); await until(own); $('#settings .glass-close').click() }
  if (!window.answer) {
    window.answer = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilters() {}, appendFilter() {}, get file() { const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); file.initWithPath(window.chosen); return file }, open: heard => heard.done(Ci.nsIFilePicker.returnOK) }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => window.answer.QueryInterface(kind) })
  }`

test('the window waits for the file, brings all of it once, and deletes the file', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const downloads = await run(`return Services.dirsvc.get('DfltDwnld', Ci.nsIFile).path`)
  await run(`await Services.logins.addLogins([login('https://shop.test', 'maria', 'first 🔑')]); ${MADE} ${ROWS}; await openIt()`, home, PASSWORD)
  const file = onePassword(path.join(downloads, 'maria.1pux'))
  const seen = await run(
    `${ROWS}; await until(() => button('Bring them', own())); await wait(700); await push('Bring them', own()); await until(() => button('Delete it', own())); const first = rows(); await push('Bring it too', own()); await until(() => own().textContent.includes('1 password came over')); const second = rows()
     await push('Delete it', own()); await until(() => own().textContent.includes('The file has been deleted')); const things = await vault.items()
     return { first, second, count: things.length, shop: things.find(({ title }) => title === 'Shop'), found: (await Services.logins.searchLoginsAsync({ origin: 'https://shop.gr' })).map(({ password }) => password) }`,
  )
  assert.deepEqual(seen.first, [
    ['2 passwords, 1 card, 1 address, 2 notes, and 1 SSH key came over', 'One that you had already has got from there what it lacked.', 'These are too large and have stayed there: “Film.mp4”.', 'One link from one of them to another did not come.'],
    ['You had put one of them away there', 'In the archive, or among the deleted ones. If they come they are suggested here like the others.'],
    ['Delete the file?', 'Whoever opens it sees all of your passwords. What did not come will be deleted with it.'],
  ])
  assert.deepEqual(seen.second.map(([title]) => title), ['2 passwords, 1 card, 1 address, 2 notes, and 1 SSH key came over', '1 password came over', 'Delete the file?'])
  assert.equal(seen.count, 9)
  assert.deepEqual([seen.shop.sites, seen.shop.has.includes('otp')], [['https://shop.test', 'https://shop.gr/in'], true])
  assert.deepEqual(seen.found, ['first 🔑'])
  assert.equal(existsSync(file), false)

  // The same once more: nothing comes twice. And what came goes again.
  const again = onePassword(path.join(path.dirname(home), 'again.1pux'))
  const later = await run(
    `${ROWS}; const { bringVaultPath } = await import('chrome://custom/content/vault-bring.mjs'); const { all: came } = await bringVaultPath(args[0], {}); const told = [...came.querySelectorAll('.set-words')][0].textContent
     await push('Take them back', own()); await push('Yes, remove them', own()); await until(() => own().textContent.includes('gone again')); return { said: told, left: (await vault.items()).filter(({ isGone }) => !isGone).map(({ title }) => title).sort() }`,
    again,
  )
  assert.match(later.said, /^You had all of them already/)
  assert.deepEqual(later.left, ['Old', 'Shop'])
  await sound()
})

// Somebody has typed the password that they had in 1Password here, again and again.
test('a locked browser says whose password it wants, and brings everything once it is open', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const file = onePassword(path.join(path.dirname(home), 'maria.1pux'))
  const seen = await run(
    `${MADE} await vault.ask('lock'); await until(() => !vault.isOpen()); const { bringVaultPath } = await import('chrome://custom/content/vault-bring.mjs'); const coming = bringVaultPath(args[2], {})
     const card = await until(() => $('#vault-lock')); const head = [...card.querySelectorAll('header h3, header p')].map(one => one.textContent), hint = card.querySelector('.set-hint').textContent
     const body = card.querySelector('.moving-body'), fits = body.scrollHeight <= body.clientHeight + 1
     card.querySelector('input').value = 'the one of 1Password'; await push('Unlock', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent)
     await unlock(args[1]); const { all: came } = await coming; return { head, hint, fits, wrong, said: came.querySelector('strong').textContent, count: (await vault.items()).length }`,
    home,
    PASSWORD,
    file,
  )
  assert.deepEqual(seen.head, ['The file has been read. One step is left', `Type the main password that you made in ${brand.name}, not the one of 1Password. Then everything comes in.`])
  assert.deepEqual([seen.hint, seen.fits, seen.wrong], [`The one that you made in ${brand.name}.`, true, 'This is not the password.'])
  assert.match(seen.said, /came over$/)
  assert.ok(seen.count > 5)
  await sound()
})

test('a file of KeePass asks for its password, and a locked browser for its own', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const theirs = path.join(root, 'keys', 'tests', 'files', 'test_db_with_password.kdbx')
  const seen = await run(
    `${MADE} ${ROWS}; await vault.ask('lock'); await openIt(); await push('KeePass', own()); window.chosen = args[2]; await push('Choose the file', own()); const asks = await until(() => own().querySelector('input')?.closest('.set-panel')); const field = asks.querySelector('input'); field.value = 'wrong'; const pushed = push('Bring them', asks); await unlock(args[1]); await pushed; await until(() => asks.querySelector('.set-wrong').textContent); const wrong = asks.querySelector('.set-wrong').textContent
     field.value = 'demopass'; await push('Bring them', asks); await until(() => /came over/.test(asks.textContent)); return { wrong, said: asks.querySelector('strong').textContent, count: (await vault.items()).length }`,
    home,
    PASSWORD,
    theirs,
  )
  assert.equal(seen.wrong, 'This is not the password.')
  assert.match(seen.said, /came over$/)
  assert.ok(seen.count > 0)
  await sound()
})

test('a table that somebody brings as before goes into the locked file, with its notes', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const folder = mkdtempSync(path.join(os.tmpdir(), 'table-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const table = path.join(folder, 'Chrome Passwords.csv')
  writeFileSync(table, 'name,url,username,password,note\none.test,https://one.test/login,maria,first,A note\n')
  const seen = await run(
    `${MADE} const { bringPath } = await import('chrome://custom/content/moving-file.mjs'); const { all: came } = await bringPath('passwords', args[2], {}); const [thing] = await vault.items(); const { Notes } = await vault.ask('fields', { id: thing.id })
     return { said: came.querySelector('strong').textContent, title: thing.title, note: Notes.value, found: (await Services.logins.searchLoginsAsync({ origin: 'https://one.test' })).map(({ username, password }) => username + ' ' + password) }`,
    home,
    PASSWORD,
    table,
  )
  assert.deepEqual(seen, { said: '1 password came over', title: 'one.test', note: 'A note', found: ['maria first'] })
  await sound()
})
