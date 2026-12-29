// The program that keeps the passwords, from outside: it stays when whoever has started it goes, answers several at once, and lets nobody in who
// is not the browser. What it does with the file itself is tried where it is written (keys/tests).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { brand } from '../scripts/lib/brand.mjs'
import { keys, keysPath, skipStaying as skip } from './lib/keys.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (test, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (await test()) return true
  return false
}
const secret = value => ({ value, isSecret: true })

test('a file is made, filled and locked, and two who ask at once see the same', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const file = path.join(place.folder, 'Κωδικοί', 'passwords.kdbx')
  const [one, other] = [place.talk(), place.talk()]
  assert.equal((await one.ask('state')).hasFile, false)
  assert.equal(await one.ask('create', { file, password: 'αχλάδι στη στέγη', name: 'Κωδικοί' }), true)
  assert.ok(existsSync(file))
  assert.ok(await until(() => other.news.at(-1)?.isOpen), 'the other one hears of it')
  const [id] = await other.ask('add', { all: [{ fields: { Title: { value: 'Shop' }, UserName: { value: 'maria' }, Password: secret('σύννεφο 🔑') } }] })
  assert.deepEqual((await one.ask('fields', { id })).Password, secret('σύννεφο 🔑'))
  assert.equal(await one.ask('lock'), true)
  assert.ok(await until(() => other.news.at(-1)?.isOpen === false))
  assert.deepEqual(await other.ask('items'), { wrong: 'locked' })
  assert.deepEqual(await other.ask('unlock', { password: 'αχλάδι' }), { wrong: 'password' })
  assert.equal(await other.ask('unlock', { password: 'αχλάδι στη στέγη' }), true)
  assert.equal((await one.ask('items'))[0].title, 'Shop')
  const bytes = readFileSync(file)
  for (const word of ['Shop', 'maria', 'σύννεφο']) assert.ok(!bytes.includes(word))
})

test('it stays open when the browser closes, and ends when a new version comes', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  first.child.stdin.end()
  await first.ended
  await wait(300)
  const second = place.talk()
  const state = await second.ask('state')
  assert.equal(state.isOpen, true, JSON.stringify(state))
  assert.equal(place.end(), 0)
  await second.ended
  const third = place.talk()
  const { isOpen, hasFile } = await third.ask('state')
  assert.deepEqual({ isOpen, hasFile }, { isOpen: false, hasFile: true })
  assert.equal(place.end(), 0)
  assert.equal(place.end(), 0, 'also when there is nothing to end')
})

test('what a browser wants right before it goes is done, however many things that are', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  // Nobody reads the answers any more.
  first.child.stdout.destroy()
  for (const [at, title] of ['Bank', 'Mail', 'Shop', 'Forum'].entries()) first.child.stdin.write(`${JSON.stringify({ n: 100 + at, do: 'add', all: [{ fields: { Title: { value: title } } }] })}\n`)
  first.child.stdin.end()
  await first.ended
  const second = place.talk()
  assert.deepEqual((await second.ask('items')).map(({ title }) => title).sort(), ['Bank', 'Forum', 'Mail', 'Shop'])
})

test('large files go through, and nonsense ends nothing', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const one = place.talk()
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  const bytes = Buffer.alloc(3_000_000, 'κάτι').toString('base64')
  const { added: [id] } = await one.ask('takeIn', { all: [{ fields: { Title: { value: 'Large' } }, files: [['large.bin', bytes]] }] })
  assert.equal(await one.ask('file', { id, name: 'large.bin' }), bytes)
  for (const what of ['nothing', '', '__proto__']) assert.deepEqual(await one.ask(what), { wrong: 'unknown' })
  one.child.stdin.write('this is no JSON\n\n[]\n')
  assert.equal((await one.ask('state')).isOpen, true)
})

test('it reads the square code in a picture, and a broken one ends it without a word', { skip, timeout: 60_000 }, () => {
  const rows = readFileSync(new URL('../keys/tests/files/square.txt', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean)
  const [size, edge] = [4, 4]
  const width = (rows.length + 2 * edge) * size
  const paper = Buffer.alloc(width * width, 255)
  const drawn = paper.map((_, at) => (rows[Math.floor(at / width / size) - edge]?.[Math.floor((at % width) / size) - edge] === '#' ? 0 : 255))
  const read = (wide, high, grey) => {
    const sides = Buffer.alloc(8)
    sides.writeUInt32LE(wide)
    sides.writeUInt32LE(high, 4)
    const { status, stdout } = spawnSync(keysPath(), ['--read-square'], { input: Buffer.concat([sides, grey]), encoding: 'utf8', timeout: 20_000 })
    return [status, stdout.trim()]
  }
  assert.deepEqual(read(width, width, drawn), [0, '["otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop"]'])
  assert.deepEqual(read(width, width, paper), [0, '[]'])
  assert.deepEqual(read(width, width, drawn.subarray(0, 1000)), [1, ''])
  assert.deepEqual(read(0xffff_ffff, 0xffff_ffff, drawn), [1, ''])
})

test('whoever is not the browser gets no answer', { skip, timeout: 30_000 }, async t => {
  const place = keys(t)
  // Started by this test and not by the browser, so for the one of a person that would be somebody else.
  const stranger = place.talk('--strict')
  assert.deepEqual(await stranger.ask('state'), { wrong: 'gone' })
  assert.deepEqual(stranger.news, [])
  assert.equal(place.end(), 0, 'to end it is allowed: it only locks')
})

test('whoever is deleted takes along what the program has kept for them, and nothing else', { skip, timeout: 30_000 }, t => {
  const place = keys(t)
  const all = path.join(place.folder, brand.dataFolder, 'Keys')
  const [maria, nikos] = ['a'.repeat(32), 'b'.repeat(32)].map(name => path.join(all, name))
  for (const home of [maria, nikos, path.join(all, 'Not one of ours')]) {
    mkdirSync(path.join(home, 'copies'), { recursive: true })
    writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ file: path.join(place.folder, 'mine.kdbx'), lockAfter: 5 }))
  }
  writeFileSync(path.join(place.folder, 'mine.kdbx'), 'locked')
  assert.equal(place.forPerson('--forget', '--person', '..\\..'), 0)
  assert.equal(place.forPerson('--forget'), 0, 'somebody has to be named')
  assert.deepEqual([maria, nikos].map(existsSync), [true, true])
  // Whoever names the folder of a person as if it was that of a test gets nothing at all.
  const question = `${JSON.stringify({ n: 1, do: 'state' })}\n`
  assert.match(place.said(question, '--talk', '--home', place.home), /"hasFile":false/, 'any other folder will do')
  for (const odd of [maria, `${maria}\\`, `${maria}\\..\\${path.basename(maria)}`, maria.toUpperCase(), path.join(maria, 'deeper')]) assert.equal(place.said(question, '--talk', '--home', odd), '', odd)
  assert.equal(place.forPerson('--leave'), 0)
  assert.deepEqual([maria, nikos].map(existsSync), [true, true], 'when only the browser goes everything stays')
  assert.equal(place.forPerson('--forget', '--person', path.basename(maria)), 0)
  assert.deepEqual([maria, nikos].map(existsSync), [false, true])
  assert.equal(place.forPerson('--forget', '--everybody'), 0)
  assert.deepEqual([nikos, path.join(all, 'Not one of ours'), path.join(place.folder, 'mine.kdbx')].map(existsSync), [false, true, true])
})

test('a new version takes the place of one that still runs', { skip, timeout: 30_000 }, async t => {
  const own = folder => path.join(folder, path.basename(keysPath()))
  const place = keys(t, own)
  copyFileSync(keysPath(), own(place.folder))
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  first.child.stdin.end()
  await first.ended
  // As the updater does it with a file that is in use.
  mkdirSync(path.join(place.folder, 'tobedeleted'))
  renameSync(own(place.folder), path.join(place.folder, 'tobedeleted', 'moz1234'))
  copyFileSync(keysPath(), own(place.folder))
  const { isOpen, hasFile } = await place.talk().ask('state')
  assert.deepEqual({ isOpen, hasFile }, { isOpen: false, hasFile: true }, 'the older one would still have it open')
  rmSync(path.join(place.folder, 'tobedeleted', 'moz1234'), { maxRetries: 10, retryDelay: 100 })
})
