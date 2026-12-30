// What was packed last and out of what, so that nothing else is ever given out under this version (release.mjs).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'
import { brand } from './brand.mjs'

export const packedNote = path.join(root, 'obj-release', 'dist', 'packed.json')
export const sumOf = bytes => createHash('sha256').update(bytes).digest('hex')

/** `more` is whatever else has to be known about them later on. */
export function notePacked(files, more = {}) {
  const git = (...words) => execFileSync('git', words, { cwd: root, encoding: 'utf8' }).trim()
  // Somebody can be writing a page of documents or a test meanwhile.
  const isWhole = git('status', '--porcelain', '--untracked-files=no', '--', '.', ':!docs', ':!tests', ':!*.md', ':!scripts/release.mjs') === ''
  const sums = Object.fromEntries(files.map(file => [path.basename(file), sumOf(readFileSync(file))]))
  writeFileSync(packedNote, `${JSON.stringify({ version: brand.version, commit: git('rev-parse', 'HEAD'), isWhole, sha256: Object.values(sums)[0], files: sums, ...more }, null, 2)}\n`)
}
