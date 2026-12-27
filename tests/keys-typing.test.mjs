// Typing into other programs, for real. Windows sends keys only to the screen that somebody looks at, so this takes the keyboard and the mouse away
// from whoever works here for a minute or two. It runs only when they have said yes to that: VISIBLE=yes. All windows are our own, and every
// word is made up. It stops as soon as another window comes to the front.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, linkSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { chromiumPath } from './lib/chromium.mjs'
import { keys, keysPath, skip as noKeys } from './lib/keys.mjs'
import { buildWindow, canBuild } from './lib/typing.mjs'

const skip = noKeys || (process.env.VISIBLE !== 'yes' && 'it needs the screen, the keyboard and the mouse of whoever works here, and their yes')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (what, look, ms = 12_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(120)) {
    const found = await look()
    if (found) return found
  }
  throw new Error(`Waited for nothing: ${what}`)
}
const script = (name, ...args) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests', 'lib', `${name}.ps1`), ...args]
const touch = (...args) => execFileSync('powershell', script('touch', ...args), { encoding: 'utf8' }).trim()
const front = () => touch('-Front').split('|')
const seen = kind => JSON.parse(execFileSync('powershell', script('desktop', '-Do', 'list', '-Kind', kind, '-Desktop', 'Default'), { encoding: 'utf8' }))[0]
const [ENTER, Y_BUTTON] = ['13', '13']

/** Letters of two languages, signs that stand on keys with Alt or Shift, and one that is made of two parts. */
const [NAME, WORD] = ['maria παπά', 'Ab1!αβΓ "\'\\ñ€ {~}^+ 🔑']

async function begin(t) {
  const place = keys(t)
  const server = spawn(keysPath(), ['--stay', '--home', place.home, '--beside'], { stdio: 'ignore', windowsHide: true })
  await wait(1200)
  const one = place.talk()
  await one.ask('create', { file: path.join(place.folder, 'a.kdbx'), password: 'three pears', name: 'Passwords' })
  await one.ask('lockAfter', { minutes: 0 })
  await one.ask('add', { all: [{ fields: { Title: { value: 'Trial' }, UserName: { value: NAME }, Password: { value: WORD, isSecret: true } } }] })
  const allowed = child => ['-Allowed', [server.pid, child].join(',')]
  /** Opens our window over the program in front, takes the only thing in it, and says yes when it asks. Gives back what was asked: a program can
   * have said only after the first yes which page it shows, and then that is asked, too. */
  async function type(child, { asks }) {
    assert.equal(await one.ask('pick', { front: true }), true)
    await until('our window', () => front()[0] === String(server.pid))
    assert.equal(touch(...allowed(child), '-Key', ENTER), 'done')
    const heard = []
    const title = () => seen('KeysPanel')?.title ?? ''
    for (let now; asks && (now = await until('the question', title, heard.length ? 2500 : 12_000).catch(() => '')) && now !== heard.at(-1); ) {
      heard.push(now)
      await wait(700)
      // The harmless button has the keyboard, and the one after it is the yes.
      assert.equal(touch(...allowed(child), '-Key', `9,${Y_BUTTON}`), 'done')
      await wait(400)
    }
    if (asks) assert.match(heard.at(-1) ?? 'nothing', asks)
    return heard
  }
  /** The suggestion that comes by itself, and a press on its first row. */
  async function beside(child) {
    const card = await until('the suggestion', () => seen('KeysBeside'))
    await wait(600)
    assert.equal(touch(...allowed(child), '-Place', `${card.left + 60},${card.top + 20}`), 'done')
  }
  return { one, type, beside }
}

test('into a usual window of Windows', { skip: skip || (!canBuild && 'nothing here can build the small program for it'), timeout: 120_000 }, async t => {
  const { type, beside } = await begin(t)
  const folder = mkdtempSync(path.join(os.tmpdir(), 'typing-'))
  const file = path.join(folder, 'said.json')
  const child = spawn(buildWindow(folder), [file], { stdio: 'ignore' })
  t.after(async () => {
    child.kill()
    await wait(300)
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  const said = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {})
  await until('the window for the test', () => said().at === 0 && front()[0] === String(child.pid))
  await type(child.pid, { asks: /has never been typed there\. Nobody has signed this program: .*trial\.exe/ })
  await until('both fields', () => said().name === NAME && said().word === WORD)
  await wait(9000)
  // This program is known now. A key in the field, and the suggestion comes by itself.
  assert.equal(touch('-Allowed', String(child.pid), '-Key', '8'), 'done')
  await beside(child.pid)
  await until('the whole password again', () => said().word.endsWith(WORD))
})

test('into a page of another browser', { skip: skip || (!chromiumPath() && 'there is no Chromium here'), timeout: 120_000 }, async t => {
  const { type, beside } = await begin(t)
  let last = {}
  const page = `<!doctype html><title>A page for a test</title><body><form><p><input id="name" autofocus autocomplete="off"><p><input id="word" type="password" autocomplete="off"></form>
    <script>const [name, word] = ['name', 'word'].map(id => document.getElementById(id)); const say = () => fetch('/', { method: 'POST', body: JSON.stringify({ name: name.value, word: word.value, at: document.activeElement.id }) }); for (const type of ['input', 'focusin']) document.addEventListener(type, say); window.onload = () => { name.focus(); say() }</script>`
  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    if (body) last = JSON.parse(body)
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(request.method === 'GET' ? page : '')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const folder = mkdtempSync(path.join(os.tmpdir(), 'typing-chromium-'))
  const child = spawn(chromiumPath(), [`--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--window-size=700,500', `--app=http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' })
  t.after(async () => {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    server.closeAllConnections()
    server.close()
    await wait(800)
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
  })
  await until('the page', () => last.at === 'name' && front()[1] === 'A page for a test')
  const [owner] = front()
  const asks = /The page http:\/\/127\.0\.0\.1:\d+ is open there\. Is it the one for “Trial”\?/
  await type(owner, { asks })
  await until('both fields', () => last.name === NAME && last.word === WORD)
  // The next page can be any other one. So nothing comes by itself, and the question comes again.
  await wait(4000)
  assert.equal(seen('KeysBeside'), undefined)
  await type(owner, { asks })
  await until('the password again', () => last.word === WORD + WORD)
})

// Launchers, mail programs and many others show pages in a window of their own. Any browser engine will do for that, if it has another name.
test('into a page inside of a program, and into no other page there by itself', { skip: skip || (!chromiumPath() && 'there is no Chromium here'), timeout: 180_000 }, async t => {
  const { type, beside } = await begin(t)
  const last = {}
  const page = `<!doctype html><title>A page in a program</title><body><form><p><input id="name" autofocus autocomplete="off"><p><input id="word" type="password" autocomplete="off"></form>
    <script>const [name, word] = ['name', 'word'].map(id => document.getElementById(id)); const say = () => fetch('/', { method: 'POST', body: JSON.stringify({ name: name.value, word: word.value, at: document.activeElement.id }) }); for (const type of ['input', 'focusin']) document.addEventListener(type, say); window.onload = () => { name.focus(); say() }; setInterval(async () => { const { to } = await (await fetch('/where')).json(); if (to) location = to }, 400)</script>`
  let to = ''
  const servers = await Promise.all(
    ['own', 'evil'].map(async who => {
      const server = http.createServer(async (request, response) => {
        let body = ''
        for await (const part of request) body += part
        if (body) last[who] = JSON.parse(body)
        if (request.url === '/where') return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ to: who === 'own' ? to : '' }))
        return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(request.method === 'GET' ? page : '')
      })
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      return server
    }),
  )
  const [own, evil] = servers.map(server => `http://127.0.0.1:${server.address().port}`)
  const folder = mkdtempSync(path.join(os.tmpdir(), 'typing-program-'))
  const program = path.join(folder, 'program')
  // The files are the same ones under other names, so this takes neither time nor room.
  cpSync(path.dirname(chromiumPath()), program, { recursive: true, filter: from => !/\.exe$/i.test(from) })
  linkSync(chromiumPath(), path.join(program, 'launcher.exe'))
  const child = spawn(path.join(program, 'launcher.exe'), [`--user-data-dir=${path.join(folder, 'things')}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--window-size=700,500', `--app=${own}/`], { stdio: 'ignore' })
  t.after(async () => {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    for (const server of servers) {
      server.closeAllConnections()
      server.close()
    }
    await wait(800)
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
  })
  await until('the page', () => last.own?.at === 'name' && front()[1] === 'A page in a program')
  const [owner] = front()
  await type(owner, { asks: /The page http:\/\/127\.0\.0\.1:\d+ is open there\. Is it the one for “Trial”\?/ })
  await until('both fields', () => last.own.name === NAME && last.own.word === WORD)
  await wait(9000)
  // It is known now, with this page.
  assert.equal(touch('-Allowed', owner, '-Key', '8'), 'done')
  await beside(owner)
  await until('the whole password again', () => last.own.word.endsWith(WORD) && last.own.word.length > WORD.length)
  await wait(9000)

  // Then it shows a page of somebody else, and that looks just the same. Nothing comes by itself, and whoever presses the keys hears where it would go.
  to = `${evil}/`
  await until('the other page', () => last.evil?.at === 'name')
  assert.equal(touch('-Allowed', owner, '-Key', '9'), 'done')
  await until('its field for the password', () => last.evil.at === 'word')
  await wait(3500)
  assert.equal(seen('KeysBeside'), undefined)
  const [question] = await type(owner, { asks: new RegExp(`The page ${evil.replaceAll('.', '\\.')} is open there`) })
  assert.ok(question.includes(evil), question)
  await until('it goes there with a yes', () => last.evil.word === WORD)
})
