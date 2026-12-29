import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createServer } from '../server.mjs'

const PASSWORD = 'a long password'
const DAY = 24 * 60 * 60 * 1000

async function start(t) {
  const data = mkdtempSync(path.join(os.tmpdir(), 'browser-server-'))
  let time = Date.UTC(2027, 0, 1)
  const server = createServer({ data, password: PASSWORD, now: () => time })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise(resolve => server.close(resolve).closeAllConnections())
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const form = (values, files = {}) => {
    const parcel = new FormData()
    for (const [name, value] of Object.entries(values)) parcel.append(name, value)
    for (const [name, [bytes, file]] of Object.entries(files)) parcel.append(name, new Blob([bytes]), file)
    return parcel
  }
  const send = (where, body, more = {}) => fetch(base + where, { method: 'POST', body, redirect: 'manual', ...more })
  const owner = { authorization: `Basic ${Buffer.from(`me:${PASSWORD}`).toString('base64')}`, 'sec-fetch-site': 'same-origin' }
  const page = async () => (await fetch(base, { headers: owner })).text()
  return { base, data, form, send, owner, page, later: days => (time += days * DAY) }
}

const trace = offset =>
  JSON.stringify({ crash_type: 'EXCEPTION_ACCESS_VIOLATION_READ', crash_thread: 0, modules: [{ base_address: '0x1000', filename: 'xul.dll' }], threads: [{ frames: [{ module_index: 0, ip: `0x${(0x1000 + offset).toString(16)}`, trust: 'context' }] }] })
const crash = (more = {}) => JSON.stringify({ Version: '153.9.0', ProcessType: 'content', StackTraces: trace(0x20), URL: 'https://secret.example/', ...more })
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('the same crash is counted, another one stands beside it', async t => {
  const { send, form, page } = await start(t)
  for (const body of [crash(), crash(), crash({ StackTraces: trace(0x40) })]) {
    const answer = await send('/submit', form({}, { extra: [body, 'extra.json'] }))
    assert.match(await answer.text(), /^CrashID=bp-[\w-]{36}\n$/)
  }
  const html = await page()
  assert.match(html, /<b>2×<\/b> <span>EXCEPTION_ACCESS_VIOLATION_READ · xul\.dll\+0x20/)
  assert.match(html, /<b>1×<\/b> <span>EXCEPTION_ACCESS_VIOLATION_READ · xul\.dll\+0x40/)
  assert.doesNotMatch(html, /secret\.example/, 'a field that is not on the list was kept')
})

test('a crash that was repaired and comes back says so', async t => {
  const { send, form, page, owner } = await start(t)
  await send('/submit', form({ extra: crash() }))
  const [, key] = /name="key" value="(\w+)"/.exec(await page())
  assert.equal((await send('/fixed', form({ key, version: '153.10.0' }), { headers: owner })).status, 303)
  assert.match(await page(), /διορθώθηκε στην 153\.10\.0/)
  await send('/submit', form({ extra: crash() }))
  assert.match(await page(), /διορθώθηκε στην 153\.10\.0/, 'an old version still has it')
  assert.doesNotMatch(await page(), /ξαναγύρισε/)
})

test('what people write arrives, and nothing of it runs on the page', async t => {
  const { send, form, page, base, owner } = await start(t)
  const report = { kind: 'page', words: '<script>alert(1)</script> δεν ανοίγει', email: 'maria@example.com', address: null, facts: { Version: '153.9.0' } }
  assert.equal((await send('/report', form({ report: JSON.stringify(report) }, { picture: [PNG, 'picture.png'] }))).status, 204)
  const html = await page()
  assert.match(html, /&#60;script&#62;alert\(1\)&#60;\/script&#62; δεν ανοίγει/)
  assert.doesNotMatch(html, /<script/)
  const [, picture] = /src="(\/picture\/[\w-]+)"/.exec(html)
  assert.equal((await fetch(base + picture)).status, 401)
  const found = await fetch(base + picture, { headers: owner })
  assert.equal(found.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await found.arrayBuffer()), PNG)
})

test('nonsense is refused', async t => {
  const { send, form, base } = await start(t)
  const status = async (...what) => (await send(...what)).status
  assert.equal(await status('/submit', 'hello'), 415)
  assert.equal(await status('/submit', form({ extra: 'not json' })), 400)
  assert.equal(await status('/submit', form({ extra: 'x'.repeat(3 * 2 ** 20) })), 413)
  assert.equal(await status('/report', form({ report: JSON.stringify({ kind: 'page', words: '  ' }) })), 400)
  assert.equal(await status('/report', form({ report: JSON.stringify({ kind: 'page', words: 'x' }) }, { picture: ['<svg onload=alert(1)>', 'picture.svg'] })), 400)
  assert.equal((await fetch(`${base}/files/../browser.db`)).status, 404)
  assert.equal((await fetch(`${base}/nowhere`)).status, 404)
})

test('only the owner sees the page, and no other site can press its buttons', async t => {
  const { base, send, form, owner } = await start(t)
  assert.equal((await fetch(base)).status, 401)
  assert.equal((await fetch(base, { headers: { authorization: `Basic ${Buffer.from('me:wrong').toString('base64')}` } })).status, 401)
  assert.equal((await send('/fixed', form({ key: 'x', version: '1.2' }), { headers: { ...owner, 'sec-fetch-site': 'cross-site' } })).status, 403)
})

test('whoever sends too much waits', async t => {
  const { send, form } = await start(t)
  const all = []
  for (let n = 0; n < 32; n++) all.push((await send('/submit', form({ extra: crash() }))).status)
  assert.deepEqual([all.filter(one => one === 200).length, all.at(-1)], [30, 429])
})

test('after 90 days everything is gone, and no address of a computer was ever written down', async t => {
  const { send, form, page, data, later } = await start(t)
  await send('/submit', form({ extra: crash() }))
  await send('/report', form({ report: JSON.stringify({ kind: 'idea', words: 'an idea' }) }, { picture: [PNG, 'picture.png'] }))
  const kept = readdirSync(data).filter(name => name.startsWith('browser.db')).map(name => readFileSync(path.join(data, name), 'latin1')).join('')
  assert.doesNotMatch(kept, /127\.0\.0\.1/)
  later(91)
  // The server looks once a day and when it starts.
  const server = createServer({ data, password: PASSWORD, now: () => Date.UTC(2027, 0, 1) + 91 * DAY })
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => server.close(resolve)))
  assert.match(await page(), /ξαφνικά \(0\)[\s\S]*άνθρωποι \(0\)/)
  assert.deepEqual(readdirSync(path.join(data, 'pictures')), [])
})

test('a browser hears of a newer version only', async t => {
  const { base, data } = await start(t)
  const ask = async (build, target = 'WINNT_x86_64-msvc-x64') => (await fetch(`${base}/update/6/Colur/153.9.0/${build}/${target}/el/release/x/default/default/update.xml`)).text()
  assert.match(await ask('20261223190317'), /<updates\/>/)
  mkdirSync(path.join(data, 'updates'), { recursive: true })
  writeFileSync(path.join(data, 'updates', 'update-win-x64.xml'), '<updates><update buildID="20270101000000"/></updates>')
  writeFileSync(path.join(data, 'updates', 'new.mar'), 'MAR1')
  assert.match(await ask('20261223190317'), /20270101000000/)
  assert.match(await ask('20270101000000'), /<updates\/>/)
  // What is new on Windows is nothing for the others. Each of them has a note of its own.
  for (const other of ['Darwin_aarch64-gcc3', 'Darwin_x86_64-gcc3', 'Linux_x86_64-gcc3', 'Haiku_x86-gcc2', '%2e%2e%2fupdate-win-x64']) assert.match(await ask('20261223190317', other), /<updates\/>/, other)
  writeFileSync(path.join(data, 'updates', 'update-linux-x64.xml'), '<updates><update buildID="20270202000000"/></updates>')
  assert.match(await ask('20261223190317', 'Linux_x86_64-gcc3'), /20270202000000/)
  assert.match(await ask('20261223190317'), /20270101000000/)
  assert.equal(await (await fetch(`${base}/files/new.mar`)).text(), 'MAR1')
})

test('an update can be fetched in parts, as Windows does it', async t => {
  const { base, data } = await start(t)
  mkdirSync(path.join(data, 'updates'), { recursive: true })
  writeFileSync(path.join(data, 'updates', 'new.mar'), '0123456789')
  const ask = async (range, method = 'GET') => {
    const answer = await fetch(`${base}/files/new.mar`, { method, headers: range ? { range } : {} })
    return [answer.status, answer.headers.get('content-length'), answer.headers.get('content-range'), await answer.text()]
  }
  assert.deepEqual(await ask(null, 'HEAD'), [200, '10', null, ''])
  assert.deepEqual(await ask(null), [200, '10', null, '0123456789'])
  assert.deepEqual(await ask('bytes=2-4'), [206, '3', 'bytes 2-4/10', '234'])
  assert.deepEqual(await ask('bytes=7-'), [206, '3', 'bytes 7-9/10', '789'])
  assert.deepEqual(await ask('bytes=-2'), [206, '2', 'bytes 8-9/10', '89'])
  assert.deepEqual(await ask('bytes=0-2147483646'), [206, '10', 'bytes 0-9/10', '0123456789'])
  assert.deepEqual((await ask('bytes=10-')).slice(0, 3), [416, '0', 'bytes */10'])
  assert.deepEqual((await ask('bytes=1-2,4-5')).slice(0, 2), [200, '10'])
})
