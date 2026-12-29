// Packs what `build.mjs release` made into the program that people get: one folder without anything of
// the build in it, a zip of it, and the installer. Both languages are inside.
// Usage: node scripts/package.mjs
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { apply } from './apply.mjs'
import { brand } from './lib/brand.mjs'
import { runtimeFiles } from './lib/windows-tools.mjs'
import { nameArchive, packDeb } from './linux.mjs'
import { packImage, seal } from './mac.mjs'
import { moz, root } from './moz.mjs'
import { compileSetup, packInstaller } from './setup.mjs'

const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
/** What people get, and what the engine makes on the way there. */
const PACKED = /\.(zip|exe|dmg|deb|tar\.\w+|tgz)$/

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

for (const name of readdirSync(dist).filter(name => PACKED.test(name) && !name.endsWith('-setup.exe'))) rmSync(path.join(dist, name))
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
else if (windows) packInstaller(path.join(dist, brand.exe))
else if (mac) {
  const app = path.join(dist, brand.exe, `${brand.fullName}.app`)
  seal(app)
  packImage(app, dist)
} else {
  nameArchive(dist)
  packDeb(path.join(dist, brand.exe), dist)
}
console.log(`${status === 0 ? 'Packed' : 'FAILED'}: ${((Date.now() - started) / 60_000).toFixed(1)} minutes. Log: ${log}`)
if (status === 0) for (const name of readdirSync(dist).filter(name => PACKED.test(name))) console.log(path.join(dist, name))
process.exit(status)
