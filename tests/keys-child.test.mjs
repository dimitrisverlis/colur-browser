// The program that keeps the passwords on a Mac and on Linux, from outside: it belongs to the browser that has started it and ends with it, only one at a time
// holds the file of a person, and nobody else may look into its folder or its memory. What it does with the file itself is tried where it is written
// (keys/tests).
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { keys, keysPath, skip as isMissing } from './lib/keys.mjs'

const skip = isMissing || (process.platform === 'win32' && 'on Windows it stays when the browser closes (tests/keys-program.test.mjs)')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const secret = value => ({ value, isSecret: true })
const PERSON = '0123456789abcdef0123456789abcdef'

test('a file is made, filled, locked and opened, and says nothing openly', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const file = path.join(place.folder, 'Κωδικοί', 'passwords.kdbx')
  const one = place.talk()
  assert.equal((await one.ask('state')).hasFile, false)
  assert.equal(await one.ask('create', { file, password: 'αχλάδι στη στέγη', name: 'Κωδικοί' }), true)
  const [id] = await one.ask('add', { all: [{ fields: { Title: { value: 'Shop' }, UserName: { value: 'maria' }, Password: secret('σύννεφο 🔑') } }] })
  assert.deepEqual((await one.ask('fields', { id })).Password, secret('σύννεφο 🔑'))
  assert.equal(await one.ask('lock'), true)
  assert.deepEqual(await one.ask('items'), { wrong: 'locked' })
  assert.deepEqual(await one.ask('unlock', { password: 'αχλάδι' }), { wrong: 'password' })
  assert.equal(await one.ask('unlock', { password: 'αχλάδι στη στέγη' }), true)
  // The news about it come a moment later.
  for (let n = 0; n < 100 && !one.news.at(-1)?.isOpen; n++) await wait(20)
  assert.equal(one.news.at(-1).isOpen, true)
  // The browser puts it on the clipboard here, because nothing of this program would be there to take it away again.
  assert.deepEqual(await one.ask('copy', { id, field: 'Password' }), { words: 'σύννεφο 🔑' })
  const bytes = readFileSync(file)
  for (const word of ['Shop', 'maria', 'σύννεφο']) assert.ok(!bytes.includes(word))
})

test('it ends with whoever has started it, and the next one finds everything locked', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  // Another one for the same person waits until this one has gone, and says so when it does not go.
  const early = place.talk()
  first.child.stdin.end()
  assert.equal(await first.ended, 0)
  const { isOpen, hasFile } = await early.ask('state')
  assert.deepEqual({ isOpen, hasFile }, { isOpen: false, hasFile: true })
  // Also when the browser has fallen over.
  assert.equal(await early.ask('unlock', { password: 'one' }), true)
  early.child.stdout.destroy()
  early.child.stdin.end()
  await early.ended
})

test('two at the same time never hold the same file', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  const begin = Date.now()
  const second = place.talk()
  assert.deepEqual(await second.ask('state'), { wrong: 'gone' })
  assert.ok(Date.now() - begin > 5000, 'it has waited a while')
  assert.notEqual(await second.ended, 0)
  assert.equal((await first.ask('state')).isOpen, true)
})

test('what a browser wants right before it goes is done, however many things that are', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const first = place.talk()
  await first.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  // Nobody reads the answers any more.
  first.child.stdout.destroy()
  for (const [at, title] of ['Bank', 'Mail', 'Shop', 'Forum'].entries()) first.child.stdin.write(`${JSON.stringify({ n: 100 + at, do: 'add', all: [{ fields: { Title: { value: title } } }] })}\n`)
  first.child.stdin.end()
  assert.equal(await first.ended, 0)
  const second = place.talk()
  assert.equal(await second.ask('unlock', { password: 'one' }), true)
  assert.deepEqual((await second.ask('items')).map(({ title }) => title).sort(), ['Bank', 'Forum', 'Mail', 'Shop'])
})

test('a drive that does not answer keeps nobody from locking, and the next browser finds its way', { skip, timeout: 90_000 }, async t => {
  const place = keys(t)
  const file = path.join(place.folder, 'a.kdbx')
  const first = place.talk()
  await first.ask('create', { file, password: 'one', name: 'Passwords' })
  // Whoever opens such a thing waits until somebody writes into it, and here nobody does.
  const aside = path.join(place.folder, 'aside.kdbx')
  renameSync(file, aside)
  execFileSync('mkfifo', [file])
  const stuck = first.ask('look')
  await wait(500)
  const begun = Date.now()
  assert.deepEqual(await first.ask('lock'), { wrong: 'gone' })
  assert.ok(Date.now() - begun < 25_000)
  assert.deepEqual(await stuck, { wrong: 'gone' })
  rmSync(file)
  renameSync(aside, file)
  const second = place.talk()
  assert.equal((await second.ask('state')).isOpen, false)
  assert.equal(await second.ask('unlock', { password: 'one' }), true)
})

test('when it can keep nothing it says so, and where', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const locked = path.join(place.folder, 'locked')
  mkdirSync(locked)
  chmodSync(locked, 0o500)
  t.after(() => chmodSync(locked, 0o700))
  const { stdout } = spawnSync(keysPath(), ['--talk', '--home', path.join(locked, 'home')], { input: '{"n":7,"do":"speak"}\n', encoding: 'utf8' })
  const { n, wrong, why } = JSON.parse(stdout)
  assert.deepEqual({ n, wrong, isNamed: why.includes(locked) }, { n: 7, wrong: 'home', isNamed: true })
})

test('nobody else on this computer can read what it keeps, or look into its memory', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const file = path.join(place.folder, 'a.kdbx')
  const one = place.talk()
  await one.ask('create', { file, password: 'one', name: 'Passwords' })
  await one.ask('add', { all: [{ fields: { Title: { value: 'Shop' } } }] })
  const home = path.join(place.folder, 'home')
  const all = readdirSync(home, { recursive: true, withFileTypes: true }).map(one_ => path.join(one_.parentPath, one_.name))
  assert.ok(all.length > 2)
  for (const one_ of [home, file, ...all]) assert.equal(statSync(one_).mode & 0o077, 0, one_)
  if (process.platform === 'linux') {
    // The system gives the memory of such a program to nobody but the administrator.
    assert.throws(() => readFileSync(`/proc/${one.child.pid}/environ`), { code: 'EACCES' })
    assert.match(spawnSync('cat', [`/proc/${one.child.pid}/limits`], { encoding: 'utf8' }).stdout || 'Max core file size 0 0', /Max core file size\s+0\s+0/)
  }
})

test('each person has a folder of their own, and it goes with them', { skip, timeout: 60_000 }, async t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'keys-people-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const env = { ...process.env, HOME: folder, XDG_DATA_HOME: path.join(folder, 'data') }
  const run = (input, ...words) => spawnSync(keysPath(), words, { input, env, encoding: 'utf8' })
  const ask = (person, what) => run(`${JSON.stringify({ n: 1, ...what })}\n`, '--talk', '--person', person).stdout.split('\n').filter(Boolean).map(line => JSON.parse(line)).find(({ n }) => n === 1)
  const file = path.join(folder, 'mine.kdbx')
  assert.equal(ask(PERSON, { do: 'create', file, password: 'one', name: 'Passwords' }).is, true)
  const other = 'fedcba9876543210fedcba9876543210'
  assert.equal(ask(other, { do: 'state' }).is.hasFile, false)
  assert.equal(ask(PERSON, { do: 'state' }).is.hasFile, true)
  // Only the name of a folder is taken, and no way to another place.
  assert.equal(run('', '--talk', '--person', '../../somewhere').stdout, '')
  const homes = path.dirname(readdirSync(folder, { recursive: true, withFileTypes: true }).filter(one => one.name === PERSON).map(one => path.join(one.parentPath, one.name))[0])
  assert.deepEqual(readdirSync(homes).sort(), [PERSON, other].sort())
  assert.equal(run('', '--forget', '--person', PERSON).status, 0)
  assert.deepEqual(readdirSync(homes), [other])
  assert.ok(existsSync(file), 'the file with the passwords stays')
  mkdirSync(path.join(homes, 'Something of somebody'))
  assert.equal(run('', '--forget', '--everybody').status, 0)
  assert.deepEqual(readdirSync(homes), ['Something of somebody'])
})

test('large files go through, and nonsense ends nothing', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const one = place.talk()
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  const [id] = await one.ask('add', { all: [{ fields: { Title: { value: 'Shop' } } }] })
  const bytes = Buffer.alloc(3_000_000, 'κάτι').toString('base64')
  await one.ask('attach', { id, name: 'large.bin', bytes })
  one.child.stdin.write('this is no question\n\n{"n": "x"}\n')
  await wait(200)
  assert.equal((await one.ask('state')).isOpen, true)
})
