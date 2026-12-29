// The program that keeps the passwords (keys/), as the browser talks to it: lines to and from `--talk`. Each test has a folder of its own for
// it, so nobody's own passwords are near. Whoever runs that way has no picture beside the clock and does not start with Windows.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { brand } from '../../scripts/lib/brand.mjs'
import { programPath } from './browser.mjs'

/** Beside the browser, as people have it. */
export const keysPath = () => process.env.KEYS ?? path.join(path.dirname(process.env.PROGRAM ?? programPath(process.env.BUILD ?? 'release')), `${brand.exe}-keys${process.platform === 'win32' ? '.exe' : ''}`)

export const skip = !existsSync(keysPath()) && 'this build has no program for passwords'
/** On a Mac and on Linux it ends with the browser, and nothing but the browser talks with it (tests/keys-child.test.mjs). */
export const skipStaying = skip || (process.platform !== 'win32' && 'only on Windows it stays when the browser closes')

/** `program` is another copy of it, by what gives back its path in the folder of the test. */
export function keys(t, program = keysPath) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'keys-'))
  const home = path.join(folder, 'home')
  const open = []
  t.after(async () => {
    for (const one of open) one.child.kill()
    spawnSync(program(folder), ['--end', '--home', home])
    await new Promise(resolve => setTimeout(resolve, 200))
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })

  /** One who asks. `ask` gives back what the answer holds, or `{ wrong }`, and `news` everything that came by itself. */
  function talk(...more) {
    const child = spawn(program(folder), ['--talk', '--home', home, ...more], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
    const waiting = new Map()
    const news = []
    let last = 0
    createInterface({ input: child.stdout }).on('line', line => {
      const said = JSON.parse(line)
      if ('now' in said) return news.push(said.now)
      waiting.get(said.n)?.(said)
      return waiting.delete(said.n)
    })
    const ended = new Promise(resolve => child.on('exit', resolve))
    ended.then(() => waiting.forEach(resolve => resolve({ wrong: 'gone' })))
    const one = {
      child,
      news,
      ended,
      ask: (what, more) =>
        new Promise(resolve => {
          const n = ++last
          waiting.set(n, answer => resolve('is' in answer ? answer.is : { wrong: answer.wrong, ...(answer.why && { why: answer.why }) }))
          child.stdin.write(`${JSON.stringify({ n, do: what, ...more })}\n`)
        }),
    }
    open.push(one)
    return one
  }
  /** As it is started for a person, but with a made-up folder in the place of the one where Windows keeps what belongs to programs. */
  const asPerson = (input, how) => spawnSync(keysPath(), how, { input, env: { ...process.env, LOCALAPPDATA: folder } })
  const forPerson = (...how) => asPerson('', how).status
  /** The same, with something to ask. What it answers. */
  const said = (question, ...how) => asPerson(question, how).stdout.toString()
  return { folder, home, talk, end: () => spawnSync(keysPath(), ['--end', '--home', home]).status, forPerson, said }
}
