// The program that keeps the passwords, from outside: it stays when whoever has started it goes, answers several at once, and lets nobody in who
// is not the browser. What it does with the file itself is tried where it is written (keys/tests).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { keys, skip } from './lib/keys.mjs'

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

test('large files go through, and nonsense ends nothing', { skip, timeout: 60_000 }, async t => {
  const place = keys(t)
  const one = place.talk()
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'one', name: 'Passwords' })
  const bytes = Buffer.alloc(3_000_000, 'κάτι').toString('base64')
  const [id] = await one.ask('add', { all: [{ fields: { Title: { value: 'Large' } }, files: [['large.bin', bytes]] }] })
  assert.equal(await one.ask('file', { id, name: 'large.bin' }), bytes)
  for (const what of ['nothing', '', '__proto__']) assert.deepEqual(await one.ask(what), { wrong: 'unknown' })
  one.child.stdin.write('this is no JSON\n\n[]\n')
  assert.equal((await one.ask('state')).isOpen, true)
})

test('whoever is not the browser gets no answer', { skip, timeout: 30_000 }, async t => {
  const place = keys(t)
  // Started by this test and not by the browser, so for the one of a person that would be somebody else.
  const stranger = place.talk('--strict')
  assert.deepEqual(await stranger.ask('state'), { wrong: 'gone' })
  assert.deepEqual(stranger.news, [])
  assert.equal(place.end(), 0, 'to end it is allowed: it only locks')
})
