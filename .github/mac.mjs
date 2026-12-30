// What the looks at a whole Mac have in common (out-of-image.mjs, permissions.mjs). The Macs of GitHub with a processor of Intel's take several times as long as the others.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { patience } from '../tests/lib/marionette.mjs'

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
export const run = (program, words, options) => execFileSync(program, words, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], timeout: 120_000 * patience, ...options })

/** Something that may fail: whatever it was for has gone already, or is not there. */
export function attempt(...what) {
  try {
    return run(...what)
  } catch {
    return ''
  }
}

export function picture(name) {
  mkdirSync('logs', { recursive: true })
  attempt('screencapture', ['-x', '-t', 'jpg', `logs/${name}.jpg`])
}

/** The programs that run with this name, without their helpers: the number of each, and where it lies. */
export const running = name =>
  run('ps', ['ax', '-o', 'pid=,command='])
    .split('\n')
    .map(line => /^\s*(\d+) (\/.*\/([^/]+\.app)\/Contents\/MacOS\/[^/ ]+)( .*)?$/.exec(line))
    .filter(found => found?.[3] === name && !/plugin-container|crashhelper|\.app\/.*\.app\//.test(found[2]))
    .map(([, pid, place]) => ({ pid, place }))

/** Something did not come: the screen, and what the program does instead. */
export function writeDown(what, name) {
  picture(`${what}-missing`)
  const all = running(name)
  for (const { pid } of all) writeFileSync(`logs/${what}-${pid}.txt`, attempt('sample', [pid, '3']).split('\n').slice(0, 400).join('\n'))
  return all.map(({ place }) => place).join(', ') || 'nothing'
}
