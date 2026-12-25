// The small program that hands letters over between this browser and an extension in another one (browser/app/nmhproxy). A quick build has
// Mozilla's program of that name, so this needs a full one.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { askProgram, helperPath } from './lib/bridge.mjs'

const skip = (process.env.BUILD === 'quick' || !existsSync(helperPath())) && 'needs the full version'

test('letters between two browsers', { timeout: 60_000, skip }, async t => {
  const where = mkdtempSync(path.join(os.tmpdir(), 'letters-'))
  t.after(() => rmSync(where, { recursive: true, force: true }))
  const boxes = path.join(where, 'Bridge')
  const ask = (question, how) => askProgram(helperPath(), boxes, question, how)
  const file = (...names) => path.join(boxes, ...names)
  const read = (...names) => JSON.parse(readFileSync(file(...names), 'utf8'))

  await t.test('where nobody wants it there is nobody', async () => {
    assert.deepEqual(await ask({ do: 'look' }), { version: 1, boxes: [] })
    assert.deepEqual(await ask({ do: 'begin', box: 'maria', start: 'one' }), { version: 1, isGone: true })
    assert.ok(!existsSync(boxes))
  })

  mkdirSync(file('maria'), { recursive: true })
  mkdirSync(file('Extension'))
  mkdirSync(file('a strange name'))
  writeFileSync(file('maria', 'box.json'), JSON.stringify({ name: 'Μαρία', isJoined: true, wants: 17 }))
  writeFileSync(file('a strange name', 'box.json'), '{}')

  await t.test('it says who has a box, and gives it to the last one that begins', async () => {
    assert.deepEqual(await ask({ do: 'look' }), { version: 1, boxes: [{ box: 'maria', name: 'Μαρία', isTaken: false }] })
    assert.deepEqual(await ask({ do: 'begin', box: 'maria', start: 'one' }), { version: 1 })
    assert.equal((await ask({ do: 'look' })).boxes[0].isTaken, true)
    writeFileSync(file('maria', 'out.json'), JSON.stringify({ number: 1, steps: ['Ω'] }))
    assert.deepEqual(await ask({ do: 'exchange', box: 'maria', start: 'one', letter: { all: ['Ψωμί'] } }), { version: 1, letter: { number: 1, steps: ['Ω'] }, isJoined: true, wants: 17 })
    assert.deepEqual(read('maria', 'in.json'), { all: ['Ψωμί'] })
    assert.deepEqual(readdirSync(file('maria')).sort(), ['box.json', 'in.json', 'out.json', 'owner.json', 'seen'])
    // Without a letter the last one stays. Each time says that somebody was there.
    const seen = () => statSync(file('maria', 'seen')).mtimeMs
    const before = seen()
    await ask({ do: 'exchange', box: 'maria', start: 'one', letter: null })
    assert.deepEqual(read('maria', 'in.json'), { all: ['Ψωμί'] })
    assert.ok(seen() > before)
    // Another account of that browser takes its place, and what lies there was not for them.
    await ask({ do: 'begin', box: 'maria', start: 'two' })
    assert.deepEqual(readdirSync(file('maria')).sort(), ['box.json', 'owner.json', 'seen'])
    assert.deepEqual(await ask({ do: 'exchange', box: 'maria', start: 'one', letter: { all: [] } }), { version: 1, isGone: true })
    assert.ok(!existsSync(file('maria', 'in.json')))
    // Whoever has no box any more cannot end it for the others either.
    await ask({ do: 'end', box: 'maria', start: 'one' })
    assert.ok(existsSync(file('maria', 'owner.json')))
    await ask({ do: 'end', box: 'maria', start: 'two' })
    assert.deepEqual(readdirSync(file('maria')), ['box.json'])
  })

  await t.test('it writes nowhere else, and believes nothing', async () => {
    writeFileSync(path.join(where, 'box.json'), '{}')
    for (const box of ['..', '../..', '..\\', 'C:\\Windows', 'maria/../maria', 'a strange name', '', 7, null, 'x'.repeat(65)]) {
      for (const what of ['begin', 'exchange', 'end']) assert.deepEqual(await ask({ do: what, box, start: 'one', letter: {} }), { version: 1, error: 'box' }, `${what} ${box}`)
    }
    assert.deepEqual(await ask({ do: 'begin', box: 'maria', start: '../x' }), { version: 1, error: 'start' })
    assert.deepEqual(await ask({ do: 'open', box: 'maria', start: 'one' }), { version: 1, error: 'question' })
    assert.deepEqual(await ask(null, { raw: Buffer.from('{"do":') }), { version: 1, error: 'words' })
    assert.deepEqual(readdirSync(where).sort(), ['Bridge', 'box.json'])
    // It says how much is coming before it comes. So much never does.
    const answer = await new Promise(resolve => {
      const child = spawn(helperPath(), ['--boxes', boxes], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
      const parts = []
      child.stdout.on('data', part => parts.push(part))
      child.on('close', () => resolve(Buffer.concat(parts).subarray(4).toString()))
      child.stdin.on('error', () => {})
      child.stdin.write(Buffer.from([255, 255, 255, 255]))
    })
    assert.deepEqual(JSON.parse(answer), { version: 1, error: 'size' })
  })

  await t.test('a letter larger than the other browser takes stays where it is', async () => {
    await ask({ do: 'begin', box: 'maria', start: 'one' })
    writeFileSync(file('maria', 'out.json'), JSON.stringify({ number: 2, steps: ['x'.repeat(1024 * 1024)] }))
    assert.equal((await ask({ do: 'exchange', box: 'maria', start: 'one' })).letter, null)
    const all = Array.from({ length: 60_000 }, (_, n) => ({ id: String(n), parent: 'bar', title: `Page ${n}`, address: `https://page-${n}.test/`, added: n }))
    await ask({ do: 'exchange', box: 'maria', start: 'one', letter: { all } })
    assert.equal(read('maria', 'in.json').all.length, 60_000)
  })
})
