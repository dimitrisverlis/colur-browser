// The small windows of the program that keeps the passwords, on a desktop that nobody sees. That something is really typed into another program
// cannot be tried there, because Windows sends keys only to the desktop that somebody looks at.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { keys, keysPath, skipStaying as skip } from './lib/keys.mjs'

// One of its own each time: another copy of this project can be tried on this computer at the same moment, with the same windows.
const DESKTOP = `browser-keys-${process.pid}`
const script = (name, args) => ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests', 'lib', `${name}.ps1`), ...args, '-Desktop', DESKTOP]]
const hands = (...args) => JSON.parse(execFileSync(...script('desktop', args), { encoding: 'utf8' }))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (what, look, ms = 40_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const found = await look()
    if (found) return found
  }
  throw new Error(`Waited for nothing: ${what}`)
}

const own = () => hands('-Do', 'list', '-Kind', 'KeysPanel')[0]
const rows = seen => seen.inside.filter(line => line.startsWith('Row: ')).map(line => line.slice(5))
const type = words => hands('-Do', 'type', '-Kind', 'KeysPanel', '-Name', words)
const press = name => hands('-Do', 'press', '-Kind', 'KeysPanel', '-Name', name)
const key = number => hands('-Do', 'key', '-Kind', 'KeysPanel', '-Name', String(number))
const withCtrl = number => hands('-Do', 'ctrl', '-Kind', 'KeysPanel', '-Name', String(number))
const [ENTER, ESCAPE, DOWN] = [13, 27, 40]

const secret = value => ({ value, isSecret: true })
const THINGS = [
  { fields: { Title: { value: 'Τράπεζα' }, UserName: { value: 'maria' }, Password: secret('one') }, sites: ['https://bank.test'] },
  { fields: { Title: { value: 'Steam' }, UserName: { value: 'nikos' }, Password: secret('two') } },
  { fields: { Title: { value: 'Card' }, Number: secret('4111') }, ours: { kind: 'card' } },
  { fields: { Title: { value: 'Note' }, Notes: { value: 'words' } }, ours: { kind: 'note' } },
]

/** The program on that desktop, and somebody who talks with it from here. */
async function begin(t, more = '') {
  const place = keys(t)
  spawn(...script('hidden', ['-Program', keysPath(), '-Line', `--stay --home "${place.home}"${more}`]), { stdio: 'ignore' })
  // Whoever asks before that one is there would start another, on the desktop that somebody looks at.
  const one = place.talk('--wait')
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'three pears', name: 'Passwords' })
  await one.ask('lockAfter', { minutes: 0 })
  await one.ask('add', { all: THINGS })
  return Object.assign(one, { place })
}

test('it finds what somebody looks for, and goes with Escape', { skip, timeout: 60_000 }, async t => {
  const one = await begin(t)
  await one.ask('pick')
  const seen = await until('the window', own)
  // A screen reader hears all that stands there, and in a test that it is one.
  assert.match(seen.title, /^Passwords: TEST\. Type no password of your own here/)
  assert.deepEqual(rows(seen), ['> Card, ', 'Steam, nikos', 'Τράπεζα, maria'], 'a note cannot be typed anywhere')
  type('nothing like it')
  await until('none', () => rows(own()).length === 0)
  type('ΤΡΑΠΕΖΑ mar')
  await until('the bank', () => rows(own())[0] === '> Τράπεζα, maria')
  type('')
  await until('all of them', () => rows(own()).length === 3)
  key(DOWN)
  await until('the second one', () => rows(own())[1] === '> Steam, nikos')
  key(ESCAPE)
  await until('it goes', () => !own())
})

test('it names the keys for a one-time code where somebody has one', { skip, timeout: 60_000 }, async t => {
  const one = await begin(t)
  await one.ask('add', { all: [{ fields: { Title: { value: 'Shop' }, UserName: { value: 'maria' }, Password: secret('three'), otp: secret('otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop') } }] })
  await one.ask('pick')
  const says = () => own().title.includes('Ctrl Enter: one-time code')
  await until('the window', own)
  assert.equal(says(), true)
  type('steam')
  await until('only one without such a code', () => rows(own()).length === 1)
  assert.equal(says(), false)
  withCtrl(ENTER)
  await wait(500)
  assert.ok(own(), 'there is nothing to take')
  type('shop')
  await until('the one with a code', () => rows(own()).join() === '> Shop, maria')
  withCtrl(ENTER)
  await until('it is taken', () => !own())
})

test('a locked file is opened there first', { skip, timeout: 60_000 }, async t => {
  const one = await begin(t)
  await one.ask('lock')
  await one.ask('pick')
  const seen = await until('the window', own)
  assert.ok(seen.inside.includes('Button: Unlock') && !seen.inside.some(line => line.startsWith('Button: With')), JSON.stringify(seen))
  type('three apples')
  press('Unlock')
  await wait(1500)
  assert.equal((await one.ask('state')).isOpen, false)
  assert.deepEqual(rows(own()), [])
  type('Thrée  PEARS')
  key(ENTER)
  await until('the list', () => rows(own()).length === 3)
  assert.equal((await one.ask('state')).isOpen, true)
  await one.ask('pick')
  await wait(500)
  assert.equal(hands('-Do', 'list', '-Kind', 'KeysPanel').length, 1, 'never two of them')
})

test('of several people the keys go to whoever has opened their passwords last', { skip, timeout: 60_000 }, async t => {
  // Not the usual keys: these stand on no keyboard, and nobody who works here loses theirs meanwhile.
  const [maria, nikos] = [await begin(t, ' --keys'), await begin(t, ' --keys')]
  const all = () => Promise.all([maria, nikos].map(async one => (await one.ask('state')).keys))
  const here = async () => (await all()).map(one => one.areHere)
  const are = (...wanted) => until(`the keys: ${wanted}`, async () => String(await here()) === String(wanted))
  await are(false, true)
  assert.deepEqual((await all()).map(one => one.areTaken), [false, false], 'one of us is no stranger')
  await nikos.ask('lock')
  await are(true, false)
  await maria.ask('lock')
  await until('with none open one of them still asks for its password', async () => (await here()).filter(Boolean).length === 1)
  await nikos.ask('unlock', { password: 'three pears' })
  await are(false, true)
  await nikos.ask('alone', { keys: false })
  await are(true, false)
  await nikos.ask('alone', { keys: true })
  await until('one of them has the keys', async () => (await here()).filter(Boolean).length === 1)
  // When one ends the other one notices.
  maria.place.end()
  await until('the keys go to the one that is left', async () => (await nikos.ask('state')).keys.areHere)
})

test('somebody can choose other keys for it, and each keeps their own', { skip, timeout: 60_000 }, async t => {
  const [maria, nikos] = [await begin(t, ' --keys'), await begin(t, ' --keys')]
  const keysOf = async one => (await one.ask('state')).keys
  const are = (...wanted) => until(`the keys: ${wanted}`, async () => String([(await keysOf(maria)).areHere, (await keysOf(nikos)).areHere]) === String(wanted))
  await are(false, true)
  const usual = (await keysOf(nikos)).which
  assert.deepEqual(usual, { ctrl: true, shift: true, alt: false, win: false, code: 32 })
  const others = { ctrl: true, shift: true, alt: false, win: false, code: 75 }
  assert.equal(await nikos.ask('alone', { which: others }), true)
  assert.deepEqual((await keysOf(nikos)).which, others)
  await are(true, true)
  // With these alone nobody could write a letter in any program any more.
  for (const wrong of [{ ...others, ctrl: false }, { ...others, shift: false }, { ...others, code: 0 }]) assert.deepEqual(await nikos.ask('alone', { which: wrong }), { wrong: 'unknown' }, JSON.stringify(wrong))
  assert.deepEqual((await keysOf(nikos)).which, others)
  assert.equal(await nikos.ask('alone', { which: usual }), true)
  await are(true, false)
  assert.equal((await keysOf(nikos)).areTaken, false, 'one of us is no stranger')
})

test('beside a field it says which password belongs there, and leads to the others', { skip, timeout: 60_000 }, async t => {
  const one = await begin(t)
  const card = () => hands('-Do', 'list', '-Kind', 'KeysBeside')[0]
  const show = () => one.ask('beside', { is: [[['Steam', 'maria'], ['Steam', 'nikos']], [300, 200, 560, 236]] })
  const press = place => hands('-Do', 'click', '-Kind', 'KeysBeside', '-Name', place)
  const first = show()
  await until('the suggestion', card)
  if (process.env.PICTURES) hands('-Do', 'picture', '-Kind', 'KeysBeside', '-Out', path.join(process.env.PICTURES, 'beside.png'))
  await wait(600)
  press('60,20')
  assert.equal(await first, 0)
  assert.equal(card(), undefined, 'it goes with the press')
  const others = show()
  await until('the suggestion', card)
  await wait(600)
  // Below the two of them, however large the letters are here.
  const { height } = hands('-Do', 'list', '-Kind', 'KeysBeside')[0]
  press(`60,${height - 12}`)
  assert.equal(await others, 2)
})
