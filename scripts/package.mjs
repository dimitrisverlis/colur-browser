// Packs what `build.mjs release` made into the program that people get: one folder without anything of
// the build in it, and the installer. Both languages are inside, and nothing about the computer on which it was built.
// Usage: node scripts/package.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { apply } from './apply.mjs'
import { brand } from './lib/brand.mjs'
import { namedIn, namedInFolder, takeNameOut } from './lib/unnamed.mjs'
import { runtimeFiles } from './lib/windows-tools.mjs'
import { moz, root } from './moz.mjs'
import { compileSetup, packInstaller } from './setup.mjs'

const windows = process.platform === 'win32'

const dist = path.join(root, 'obj-release', 'dist')
if (!existsSync(path.join(dist, 'bin'))) {
  console.error('Build it first: node scripts/build.mjs release')
  process.exit(2)
}
// Somebody can have changed a file in engine/ by hand for a trial. Nothing of that may reach people, and nothing that was not built yet may be missing.
const { changed, removed } = await apply()
if (changed || removed) {
  console.error(`${changed + removed} files in engine/ were not those of this version. They are now. Build it first: node scripts/build.mjs release`)
  process.exit(2)
}

for (const name of readdirSync(dist).filter(name => /\.(zip|installer\.exe)$/.test(name))) rmSync(path.join(dist, name))
if (windows) {
  for (const file of runtimeFiles()) copyFileSync(file, path.join(dist, 'bin', path.basename(file)))
  // Our own program for installing and removing. The updater looks for it under this name.
  mkdirSync(path.join(dist, 'bin', 'uninstall'), { recursive: true })
  copyFileSync(await compileSetup(path.join(dist, 'bin')), path.join(dist, 'bin', 'uninstall', 'helper.exe'))
}

const logs = path.join(root, 'logs')
mkdirSync(logs, { recursive: true })
const log = path.join(logs, 'package.log')
const output = openSync(log, 'w')
const started = Date.now()
const status = moz('./mach --no-interactive package-multi-locale --locales en-US el', {
  env: { MOZCONFIG: path.join(root, 'generated', 'mozconfig.release').replaceAll('\\', '/') },
  stdio: ['ignore', output, output],
})
if (status !== 0) console.error(readFileSync(log, 'utf8').split('\n').slice(-60).join('\n'))
else {
  const folder = path.join(dist, brand.exe)
  console.log(`Places that named this computer, and do not any more: ${takeNameOut(folder)}`)
  // The engine has packed its archives before that.
  for (const name of readdirSync(dist).filter(name => name.endsWith('.zip'))) rmSync(path.join(dist, name))
  const installer = windows ? packInstaller(folder) : null
  const named = [...namedInFolder(folder), ...(installer ? namedIn([installer]) : [])]
  if (named.length) throw new Error(`These still say whose computer it was: ${named.join(', ')}`)
  if (installer) {
    // What it was made of, so that nothing else is ever given out under this version (release.mjs).
    const git = (...words) => execFileSync('git', words, { cwd: root, encoding: 'utf8' }).trim()
    // Somebody can be writing a page of documents or a test meanwhile.
    const isWhole = git('status', '--porcelain', '--untracked-files=no', '--', '.', ':!docs', ':!tests', ':!*.md', ':!scripts/release.mjs') === ''
    writeFileSync(path.join(dist, 'packed.json'), `${JSON.stringify({ version: brand.version, commit: git('rev-parse', 'HEAD'), isWhole, sha256: createHash('sha256').update(readFileSync(installer)).digest('hex') }, null, 2)}\n`)
  }
}
console.log(`${status === 0 ? 'Packed' : 'FAILED'}: ${((Date.now() - started) / 60_000).toFixed(1)} minutes. Log: ${log}`)
if (status === 0) for (const name of readdirSync(dist).filter(name => name.endsWith('.exe'))) console.log(path.join(dist, name))
process.exit(status)
