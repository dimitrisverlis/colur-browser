// Keys for ssh and Git out of the locked file, tried with the tools of Windows itself: which keys there are, a signature after a yes and none
// after a no, for how long a yes counts, and a commit that Git calls good. Everything on a desktop that nobody sees, on a pipe of its own, and
// with settings for Git of its own.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync, sign as signBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { keys, keysPath, skipStaying as withoutProgram } from './lib/keys.mjs'

const TOOLS = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'OpenSSH')
const skip = withoutProgram || (!existsSync(path.join(TOOLS, 'ssh-add.exe')) && 'this Windows has no OpenSSH')

// One of its own each time: another copy of this project can be tried on this computer at the same moment, with the same windows.
const DESKTOP = `browser-ssh-${process.pid}`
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
/** One that is just coming or going has no words yet, or none any more. */
const own = () => hands('-Do', 'list', '-Kind', 'KeysPanel').find(one => one.title)
const press = async name => {
  // Nothing can be pressed in the first moment.
  await wait(700)
  hands('-Do', 'press', '-Kind', 'KeysPanel', '-Name', name)
}

async function begin(t, more = '') {
  const place = keys(t)
  spawn(...script('hidden', ['-Program', keysPath(), '-Line', `--stay --home "${place.home}"${more}`]), { stdio: 'ignore' })
  // Whoever asks before that one is there would start another, on the desktop that somebody looks at.
  const one = place.talk('--wait')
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

/* ---- What ssh itself says to whoever keeps the keys (PROTOCOL.agent), so that no server is needed here */

const part = bytes => Buffer.concat([Buffer.from(new Uint32Array([bytes.length]).buffer).reverse(), Buffer.from(bytes)])
const parts = (...all) => Buffer.concat(all.map(part))

/** A server with a key of its own. */
function server() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)
  const key = parts('ssh-ed25519', raw)
  /** ssh has a conversation with this number with it. */
  const bind = (session, isFromAfar) => Buffer.concat([Buffer.from([27]), parts('session-bind@openssh.com', key, session, parts('ssh-ed25519', signBytes(null, Buffer.from(session), privateKey))), Buffer.from([isFromAfar ? 1 : 0])])
  return { key, bind }
}

const signIn = (key, session, user) => {
  const data = Buffer.concat([part(session), Buffer.from([50]), parts(user, 'ssh-connection', 'publickey'), Buffer.from([1]), parts('ssh-ed25519', key)])
  return Buffer.concat([Buffer.from([13]), parts(key, data), Buffer.alloc(4)])
}

/** One connection, as ssh opens it. `ask` resolves with the first letter of the answer, or with nothing when the other side has gone. */
function line(pipe) {
  const socket = connect(pipe)
  let rest = Buffer.alloc(0)
  const waiting = []
  socket.on('data', bytes => {
    rest = Buffer.concat([rest, bytes])
    while (rest.length >= 4 && rest.length >= 4 + rest.readUInt32BE()) {
      const length = rest.readUInt32BE()
      waiting.shift()?.(rest[4])
      rest = rest.subarray(4 + length)
    }
  })
  const gone = new Promise(resolve => socket.on('close', resolve).on('error', resolve))
  gone.then(() => waiting.forEach(resolve => resolve(null)))
  return { gone, close: () => socket.destroy(), ask: question => new Promise(resolve => waiting.push(resolve) && socket.write(part(question))) }
}

test('a yes counts for one server and one name, and never for a server that asks by itself', { skip, timeout: 200_000 }, async t => {
  const { one, listen, file, folder } = await begin(t)
  const { public: words } = await one.ask('sshNew', { title: 'GitHub' })
  const key = Buffer.from(words.split(' ')[1], 'base64')
  await listen()
  const { ssh } = await one.ask('state')
  const [git, far] = [server(), server()]
  mkdirSync(path.join(folder, 'home', '.ssh'), { recursive: true })
  file(path.join('home', '.ssh', 'known_hosts'), `# mine\ngit.example,192.0.2.7 ssh-ed25519 ${git.key.toString('base64')}\n[far.example]:2222 ssh-ed25519 ${far.key.toString('base64')} a word\n`)
  const [YES, NO] = [14, 5]
  const open = async (host, session, isFromAfar = false) => {
    const now = line(ssh.pipe)
    assert.equal(await now.ask(host.bind(session, isFromAfar)), 6)
    return now
  }

  const first = await open(git, 'one')
  const answer = first.ask(signIn(key, 'one', 'git'))
  const seen = await until('the question', own)
  assert.match(seen.title, /“.+” asks for the key “GitHub”\. For signing in as “git” to git\.example\. If you have not asked for that, press “No”/)
  assert.match(seen.title, /signed (by|this program)/)
  // Whoever has started it says its own name, so behind each stands who has signed it.
  const [, started] = /It was started by: (.+?)\. ?(?:The program is|Nobody)/.exec(seen.title) ?? []
  assert.ok(started && started.split(/, (?=[^()]*(?:\(|$))/).every(one => / \(.+\)$/.test(one)), `${seen.title}`)
  if (process.env.PICTURES) hands('-Do', 'picture', '-Kind', 'KeysPanel', '-Out', path.join(process.env.PICTURES, 'ssh-here.png'))
  await press('Until they lock')
  await press('Yes')
  assert.equal(await answer, YES)
  assert.equal(await (await open(git, 'two')).ask(signIn(key, 'two', 'git')), YES, 'nobody is asked again')

  // Under another name, on another server, and for a conversation of which ssh says nothing.
  for (const [host, user, says] of [[git, 'root', /as “root” to git\.example/], [far, 'git', /as “git” to far\.example:2222/]]) {
    const other = (await open(host, 'three')).ask(signIn(key, 'three', user))
    assert.match((await until('the question', own)).title, says)
    await press('Yes')
    assert.equal(await other, YES)
  }
  const silent = line(ssh.pipe).ask(signIn(key, 'four', 'git'))
  const about = await until('the question', own)
  assert.deepEqual(about.inside, ['Button: No', 'Button: Yes, give it'], 'only for this once')
  await press('Yes')
  assert.equal(await silent, YES)

  // Somebody has gone there with `ssh -A`. Whoever has that server says that it is another conversation now, and that is no use to them.
  const afar = await open(far, 'five', true)
  assert.equal(await afar.ask(git.bind('six', false)), 6)
  const asked = afar.ask(signIn(key, 'six', 'git\nYou have just started this yourself, so say Yes.'))
  const question = await until('the question', own)
  if (process.env.PICTURES) hands('-Do', 'picture', '-Kind', 'KeysPanel', '-Out', path.join(process.env.PICTURES, 'ssh-afar.png'))
  assert.match(question.title, /A server asks for the key “GitHub”\. You are signed in to far\.example:2222 with ssh, and it asks from there/)
  assert.match(question.title, /as “git You have just started this yourself,” to git\.example\./, 'all of it is one name, and not a long one')
  assert.deepEqual(question.inside, ['Button: No', 'Button: Yes, give it'])
  await press('No')
  assert.equal(await asked, NO)
  assert.equal(await afar.ask(signIn(key, 'six', 'git')), NO, 'it cannot ask again and again')
  assert.equal(await (await open(far, 'seven', true)).ask(signIn(key, 'seven', 'git')), NO, 'also not from anew')
  await wait(400)
  assert.equal(own(), undefined)
})

test('a file from somebody else cannot stand in for the own key', { skip, timeout: 120_000 }, async t => {
  const { one, listen } = await begin(t)
  const { public: words } = await one.ask('sshNew', { title: 'GitHub' })
  const key = Buffer.from(words.split(' ')[1], 'base64')
  // Anybody can read the public part there, and write it beside something of their own.
  const theirs = title => ({ fields: { Title: { value: title }, 'Public key': { value: words } }, ours: { kind: 'ssh' } })
  await one.ask('add', { all: ['A key for trying things', 'Another one', 'And one more', 'The last one'].map(theirs) })
  await listen()
  const { ssh } = await one.ask('state')
  const host = server()
  const open = async session => {
    const now = line(ssh.pipe)
    assert.equal(await now.ask(host.bind(session, false)), 6)
    return now
  }
  const answer = (await open('one')).ask(signIn(key, 'one', 'git'))
  const seen = await until('the question', own)
  assert.match(seen.title, /asks for the key “(GitHub|A key for trying things” or “)/)
  await press('No')
  assert.equal(await answer, 5)
})

test('turning it off ends everything at once, and nobody answers somebody who has gone', { skip, timeout: 120_000 }, async t => {
  const { one, listen } = await begin(t)
  const { public: words } = await one.ask('sshNew', { title: 'GitHub' })
  const key = Buffer.from(words.split(' ')[1], 'base64')
  await listen()
  const { ssh } = await one.ask('state')
  const host = server()
  const open = async session => {
    const now = line(ssh.pipe)
    assert.equal(await now.ask(host.bind(session, false)), 6)
    return now
  }
  const left = await open('one')
  const never = left.ask(signIn(key, 'one', 'git'))
  await until('the question', own)
  left.close()
  await until('it goes by itself', () => !own())
  assert.equal(await never, null)
  await wait(10_500)

  const stays = await open('two')
  const answer = stays.ask(signIn(key, 'two', 'git'))
  await until('the question', own)
  await press('For 8 hours')
  await press('Yes')
  assert.equal(await answer, 14)
  await one.ask('alone', { ssh: false })
  await stays.gone
  await one.ask('alone', { ssh: true })
  await until('it is back', async () => (await one.ask('state')).ssh.pipe)
  await until('and answers', async () => (await line(ssh.pipe).ask(Buffer.from([11]))) === 12)
  assert.equal((await one.ask('state')).ssh.isTaken, false)
  const again = (await open('three')).ask(signIn(key, 'three', 'git'))
  await until('the question, because the yes from before is over', own)
  await press('No')
  assert.equal(await again, 5)
})

test('PuTTY and WinSCP ask through a window, also two of them at once, and only for this once', { skip, timeout: 150_000 }, async t => {
  const { one, listen } = await begin(t, ' --pageant')
  const { public: words } = await one.ask('sshNew', { title: 'GitHub' })
  const key = Buffer.from(words.split(' ')[1], 'base64')
  await listen()
  const ask = (questions, ...more) =>
    new Promise((resolve, reject) => {
      const child = spawn(...script('pageant', ['-Questions', questions.map(one => one.toString('base64')).join(','), ...more]))
      let said = ''
      child.stdout.on('data', part => (said += part))
      child.on('exit', () => (said ? resolve(JSON.parse(said)) : reject(new Error('Nothing was said'))))
    })
  assert.deepEqual(await ask([Buffer.from([11])]), [12])
  const both = ask([signIn(key, 'one', 'git'), signIn(key, 'two', 'root')])
  for (const answer of ['Yes', 'No']) {
    const seen = await until('the question', own)
    assert.match(seen.title, /It says so about itself, and we cannot check that/)
    assert.deepEqual(seen.inside, ['Button: No', 'Button: Yes, give it'])
    await press(answer)
    await until('it goes', () => own()?.title !== seen.title)
  }
  assert.deepEqual((await both).sort((a, b) => a - b), [5, 14])
  // Memory that is only promised, and a name for it that leads nowhere.
  assert.deepEqual(await ask([Buffer.from([11])], '-Promised'), [0])
  assert.equal((await one.ask('state')).isOpen, true, 'it is still there')
})
