// Packs what `build.mjs release` made into the program that people get: one folder without anything of
// the build in it, a zip of it, and the installer. Both languages are inside.
// Usage: node scripts/package.mjs
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { runtimeFiles } from './lib/windows-tools.mjs'
import { moz, root } from './moz.mjs'

const dist = path.join(root, 'obj-release', 'dist')
if (!existsSync(path.join(dist, 'bin'))) {
  console.error('Build it first: node scripts/build.mjs release')
  process.exit(2)
}

if (process.platform === 'win32') for (const file of runtimeFiles()) copyFileSync(file, path.join(dist, 'bin', path.basename(file)))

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
console.log(`${status === 0 ? 'Packed' : 'FAILED'}: ${((Date.now() - started) / 60_000).toFixed(1)} minutes. Log: ${log}`)
if (status === 0) for (const name of readdirSync(dist).filter(name => /\.(zip|exe)$/.test(name))) console.log(path.join(dist, name))
process.exit(status)
