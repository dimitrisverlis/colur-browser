// Keys for ssh and Git out of the locked file, tried with the tools of Windows itself: which keys there are, a signature after a yes and none
// after a no, for how long a yes counts, and a commit that Git calls good. Everything on a desktop that nobody sees, on a pipe of its own, and
// with settings for Git of its own.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { keys, keysPath, skip as withoutProgram } from './lib/keys.mjs'

const TOOLS = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'OpenSSH')
const skip = withoutProgram || (!existsSync(path.join(TOOLS, 'ssh-add.exe')) && 'this Windows has no OpenSSH')

const DESKTOP = 'browser-ssh'
const script = (name, args) => ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests', 'lib', `${name}.ps1`), ...args, '-Desktop', DESKTOP]]
const hands = (...args) => JSON.parse(execFileSync(...script('desktop', args), { encoding: 'utf8' }))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (what, look, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const found = await look()
    if (found) return found
  }
  throw new Error(`Waited for nothing: ${what}`)
}
const own = () => hands('-Do', 'list', '-Kind', 'KeysPanel')[0]
const press = async name => {
  // Nothing can be pressed in the first moment.
  await wait(700)
  hands('-Do', 'press', '-Kind', 'KeysPanel', '-Name', name)
}

async function begin(t) {
  const place = keys(t)
  spawn(...script('hidden', ['-Program', keysPath(), '-Line', `--stay --home "${place.home}"`]), { stdio: 'ignore' })
  await wait(1500)
  const one = place.talk()
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'three pears', name: 'Passwords' })
  await one.ask('lockAfter', { minutes: 0 })
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(place.folder, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
  const run = (program, words, input) =>
    new Promise(resolve => {
      const child = spawn(program, words, { env, cwd: place.folder, windowsHide: true })
      let said = ''
      for (const from of [child.stdout, child.stderr]) from.on('data', part => (said += part))
      child.stdin.end(input)
      child.on('exit', code => resolve({ code, said: said.replaceAll('\r\n', '\n').trim() }))
    })
  const tool = (name, ...words) => run(path.join(TOOLS, `${name}.exe`), words)
  /** The pipe is there as soon as there is a key. */
  const listen = async () => {
    const { ssh } = await until('the pipe', async () => { const state = await one.ask('state'); return state.ssh.pipe && state })
    env.SSH_AUTH_SOCK = ssh.pipe
    await until('an answer', async () => (await tool('ssh-add', '-l')).code === 0)
  }
  const file = (name, words) => {
    writeFileSync(path.join(place.folder, name), words)
    return path.join(place.folder, name)
  }
  return { one, run, tool, listen, file, folder: place.folder }
}

test('a new key is there for ssh, and signs only after a yes', { skip, timeout: 120_000 }, async t => {
  const { one, tool, listen, file, folder } = await begin(t)
  const { id, public: key } = await one.ask('sshNew', { title: 'GitHub' })
  assert.match(key, /^ssh-ed25519 AAAA/)
  assert.equal((await one.ask('items')).find(item => item.id === id).kind, 'ssh')
  await listen()
  assert.equal((await tool('ssh-add', '-L')).said.split(' ').slice(0, 2).join(' '), key.split(' ').slice(0, 2).join(' '))

  const [pub, paper] = [file('key.pub', key), file('paper.txt', 'hello')]
  const sign = () => tool('ssh-keygen', '-Y', 'sign', '-n', 'file', '-f', pub, '-O', 'hashalg=sha512', paper)
  const no = sign()
  const seen = await until('the question', own)
  assert.deepEqual(seen.inside, ['Button: Only now', 'Button: For 8 hours', 'Button: Until they lock', 'Button: No', 'Button: Yes, give it'])
  await press('No')
  assert.notEqual((await no).code, 0)
  assert.equal(existsSync(`${paper}.sig`), false)

  const yes = sign()
  await until('the question', own)
  await press('Yes')
  assert.equal((await yes).code, 0)
  assert.match(readFileSync(`${paper}.sig`, 'utf8'), /BEGIN SSH SIGNATURE/)
  assert.ok(folder)
})

test('a yes for as long as they are open counts until they are locked, and a locked file asks for its password', { skip, timeout: 120_000 }, async t => {
  const { one, tool, listen, file } = await begin(t)
  const { public: key } = await one.ask('sshNew', { title: 'Server' })
  await listen()
  const pub = file('key.pub', key)
  let count = 0
  const sign = () => tool('ssh-keygen', '-Y', 'sign', '-n', 'file', '-f', pub, file(`paper${++count}.txt`, 'hello'))
  const first = sign()
  await until('the question', own)
  await press('Until they lock')
  await press('Yes')
  assert.equal((await first).code, 0)
  assert.equal((await sign()).code, 0, 'nobody is asked again')

  await one.ask('lock')
  assert.equal((await tool('ssh-add', '-l')).code, 0, 'which keys there are is known all the same')
  const locked = sign()
  const seen = await until('the question for the password', own)
  assert.ok(seen.inside.includes('Button: Unlock'), JSON.stringify(seen))
  hands('-Do', 'type', '-Kind', 'KeysPanel', '-Name', 'three pears')
  await press('Unlock')
  assert.equal((await locked).code, 0, 'whoever types the password for it has said yes')
  const again = sign()
  await until('the question, because the earlier yes is over', own)
  await press('No')
  assert.notEqual((await again).code, 0)
})

test('keys come out of files of every kind, and Git calls a commit good', { skip, timeout: 120_000 }, async t => {
  const { one, run, tool, listen, file, folder } = await begin(t)
  const make = async (name, ...how) => {
    await tool('ssh-keygen', '-q', ...how, '-C', name, '-f', path.join(folder, name))
    return { file: path.join(folder, name), public: readFileSync(path.join(folder, `${name}.pub`), 'utf8').split(' ').slice(0, 2).join(' ') }
  }
  const two = words => words.split(' ').slice(0, 2).join(' ')
  const plain = await make('plain', '-t', 'ed25519', '-N', '')
  const locked = await make('locked', '-t', 'ed25519', '-N', 'apples')
  const old = await make('old', '-t', 'rsa', '-b', '2048', '-m', 'PEM', '-N', '')
  const curve = await make('curve', '-t', 'ecdsa', '-m', 'PKCS8', '-N', '')
  assert.equal(two((await one.ask('sshRead', { file: plain.file, title: 'Plain' })).public), plain.public)
  assert.deepEqual(await one.ask('sshRead', { file: locked.file, title: 'Locked' }), { wrong: 'locked' })
  assert.deepEqual(await one.ask('sshRead', { file: locked.file, title: 'Locked', password: 'pears' }), { wrong: 'password' })
  assert.equal(two((await one.ask('sshRead', { file: locked.file, title: 'Locked', password: 'apples' })).public), locked.public)
  assert.equal(two((await one.ask('sshRead', { file: old.file, title: 'Old' })).public), old.public)
  assert.equal(two((await one.ask('sshRead', { words: readFileSync(curve.file, 'utf8'), title: 'Curve' })).public), curve.public)
  assert.equal((await one.ask('sshRead', { file: plain.file, title: 'Again' })).id, null, 'it is here already')
  assert.equal((await one.ask('sshRead', { file: file('words.txt', 'no key'), title: 'Odd' })).wrong, 'damaged')
  await listen()
  assert.equal((await tool('ssh-add', '-l')).said.split('\n').length, 4)

  const slashes = name => path.join(folder, name).replaceAll('\\', '/')
  writeFileSync(path.join(folder, 'signers'), `trial@example.test ${old.public}\n`)
  writeFileSync(
    path.join(folder, 'gitconfig'),
    `[user]\n name = Trial\n email = trial@example.test\n signingkey = ${slashes('old.pub')}\n[gpg]\n format = ssh\n[gpg "ssh"]\n program = ${path.join(TOOLS, 'ssh-keygen.exe').replaceAll('\\', '/')}\n allowedSignersFile = ${slashes('signers')}\n[commit]\n gpgsign = true\n`,
  )
  assert.equal((await run('git', ['init', '-q', 'work'])).code, 0)
  const commit = run('git', ['-C', 'work', 'commit', '-q', '--allow-empty', '-m', 'signed'])
  await until('the question', own)
  await press('Yes')
  assert.deepEqual(await commit, { code: 0, said: '' })
  assert.equal((await run('git', ['-C', 'work', 'log', '-1', '--format=%G? %GS'])).said, 'G trial@example.test')
})
