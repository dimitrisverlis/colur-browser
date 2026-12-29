// The file in which a new version comes (scripts/lib/mar.mjs). Nobody needs a browser for this, only what a whole build leaves behind.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pack } from '../scripts/lib/mar.mjs'
import { root } from '../scripts/moz.mjs'

const theirs = path.join(root, 'obj-release', 'dist', 'host', 'bin', `mar${process.platform === 'win32' ? '.exe' : ''}`)

test("it is, byte for byte, what Mozilla's own program makes of the same files", { skip: !existsSync(theirs) && 'only a whole build has that program' }, t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mar-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const files = { 'updatev3.manifest': 'type "complete"\n', 'colur.exe': Buffer.alloc(3_000_001, 7), 'a folder/two words.txt': 'words', 'browser/empty': '', 'browser/omni.ja': Buffer.from([0, 1, 2, 0, 255]), run: '#!/bin/sh\n' }
  for (const [name, inside] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true })
    writeFileSync(path.join(folder, name), inside)
  }
  chmodSync(path.join(folder, 'run'), 0o755)
  const [names, channel, version] = [Object.keys(files), 'custom-release-mac', '153.9.0.0.14.0']
  execFileSync(theirs, ['-V', version, '-H', channel, '-C', folder, '-c', 'theirs.mar', ...names])
  assert.ok(pack(folder, names, { channel, version }).equals(readFileSync(path.join(folder, 'theirs.mar'))))
})
