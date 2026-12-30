// Packs what `build.mjs release` made into the program that people get: one folder without anything of
// the build in it, and out of that the installer for Windows, the disk image for Macs, or the archive and the package for Linux. Both languages are
// inside, and nothing about the computer on which it was built.
// Usage: node scripts/package.mjs
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { apply } from './apply.mjs'
import { brand } from './lib/brand.mjs'
import { buildIn } from './lib/build-number.mjs'
import { notePacked } from './lib/packed.mjs'
import { namedIn, namedInFolder, takeNameOut } from './lib/unnamed.mjs'
import { runtimeFiles } from './lib/windows-tools.mjs'
import { packArchive, packDeb } from './linux.mjs'
import { packImage, seal } from './mac.mjs'
import { moz, root } from './moz.mjs'
import { compileSetup, packInstaller } from './setup.mjs'

const { platform } = process
/** What the engine makes on the way, and what people got the last time. */
const PACKED = /\.(zip|installer\.exe|dmg|deb|tar\.\w+|tgz)$/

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

const clean = () => readdirSync(dist).filter(name => PACKED.test(name)).forEach(name => rmSync(path.join(dist, name)))
clean()
if (platform === 'win32') {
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

/** What people get on this system, out of the finished folder. */
const WAYS = {
  win32: folder => [packInstaller(folder)],
  async darwin(folder) {
    const app = path.join(folder, `${brand.fullName}.app`)
    seal(app)
    return [await packImage(app, dist)]
  },
  linux: folder => [packArchive(folder, dist), packDeb(folder, dist)],
}

let made = []
if (status !== 0) console.error(readFileSync(log, 'utf8').split('\n').slice(-60).join('\n'))
else {
  const folder = path.join(dist, brand.exe)
  buildIn(path.join(folder, platform === 'darwin' ? `${brand.fullName}.app` : ''))
  console.log(`Places that named this computer, and do not any more: ${takeNameOut(folder)}`)
  // The engine has packed its archives before that.
  clean()
  made = await WAYS[platform](folder)
  const named = [...namedInFolder(folder), ...namedIn(made)]
  if (named.length) throw new Error(`These still say whose computer it was: ${named.join(', ')}`)
  notePacked(made)
}
console.log(`${status === 0 ? 'Packed' : 'FAILED'}: ${((Date.now() - started) / 60_000).toFixed(1)} minutes. Log: ${log}`)
for (const file of made) console.log(file)
process.exit(status)
