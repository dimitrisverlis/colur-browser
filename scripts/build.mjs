// Builds the browser and reports the real result.
// Usage: [BUILD_TARGET=x86_64-apple-darwin] [BUILD_JOBS=4] node scripts/build.mjs quick|release [screens]
// With "screens" only what is written in JavaScript, HTML and CSS is renewed: seconds instead of minutes.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from './apply.mjs'
import { brand, fill } from './lib/brand.mjs'
import { addDictionaries } from './lib/dictionaries.mjs'
import { copyGenerated } from './lib/quick-files.mjs'
import { compileKeys } from './keys.mjs'
import { rustTools } from './lib/rust.mjs'
import { fetchTranslations } from './lib/translations.mjs'
import { windowsTools } from './lib/windows-tools.mjs'
import { engine, moz, root } from './moz.mjs'

const [, , kind, part] = process.argv
if (!['quick', 'release'].includes(kind) || ![undefined, 'screens'].includes(part)) {
  console.error('Usage: node scripts/build.mjs quick|release [screens]')
  process.exit(2)
}

const logs = path.join(root, 'logs')
mkdirSync(logs, { recursive: true })
stopIfBuilding(path.join(logs, 'building'))

const lock = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
await apply()
forgetNotes()

const env = {
  MOZCONFIG: settingsFile(),
  // Keep downloaded Rust packages apart from the user's own.
  CARGO_HOME: path.join(os.homedir(), '.mozbuild', 'cargo'),
}
// Quick builds use the engine files that Mozilla built from exactly this source version.
if (kind === 'quick') env.MOZ_ARTIFACT_REVISION = lock.commit
// The engine is called more than once below, and would give each time a number of its own: the first to the program, the last only to application.ini
// (lib/build-number.mjs). It is the time here, and has to grow from one version to the next. The two halves of the program for Macs are built on two computers
// and need the same one, so there somebody else says it (.github/workflows/build.yml).
if (kind === 'release' && !part) env.MOZ_BUILD_DATE = process.env.MOZ_BUILD_DATE ?? numberNow()

const log = path.join(logs, `build-${kind}.log`)
const output = openSync(log, 'w')
const started = Date.now()
/** So many compilers at once. Some processor threads stay free, so that the computer can be used during a long build. And a compiler can take two
 * gigabytes of memory: with too many of them beside other programs, all of them fail. */
const jobs = Number(process.env.BUILD_JOBS) || Math.max(2, Math.floor(Math.min(os.availableParallelism() * 0.75, freeMemory() / 2)))
const build = target => moz(`./mach --no-interactive build -j${jobs} ${target}`, { env, stdio: ['ignore', output, output] })
let status = build(part ? 'faster' : '')
// Mozilla's quick builds cannot hold a second language.
if (status === 0 && kind === 'release' && !part) {
  fetchTranslations()
  status = build('chrome-el')
}
if (status === 0 && kind === 'quick') copyGenerated()
if (status === 0) addDictionaries(path.join(root, `obj-${kind}`, 'dist'))
if (status === 0 && !part) await compileKeys(path.join(root, `obj-${kind}`, 'dist', 'bin'))
const minutes = ((Date.now() - started) / 60_000).toFixed(1)

if (status !== 0) console.error(errorsIn(readFileSync(log, 'utf8')))
console.log(`${status === 0 ? 'Built' : 'FAILED'}: ${kind}, ${minutes} minutes. Log: ${log}`)
process.exit(status)

/** As the engine itself would make it (build/variables.py). */
function numberNow() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()].map(part => String(part).padStart(2, '0')).join('')
}

/** What the compilers complained about, with a few lines around it, or the end of it all. */
function errorsIn(words) {
  const lines = words.split('\n')
  const places = lines.flatMap((line, at) => (/\berror\b[:\[]|FAILED|undefined symbol/.test(line) ? [at] : [])).slice(0, 30)
  return (places.length ? places.flatMap(at => [...lines.slice(Math.max(0, at - 2), at + 8), '…']) : lines.slice(-60)).join('\n')
}

/** What the program file says about itself, such as its version, comes from module.ver. The engine's build does not notice when only
 * that has changed. */
function forgetNotes() {
  const made = path.join(root, `obj-${kind}`, 'browser', 'app', `${brand.exe}.exe.rc`)
  const from = path.join(engine, 'browser', 'app', 'module.ver')
  if (existsSync(made) && statSync(made).mtimeMs < statSync(from).mtimeMs) rmSync(made)
}

/** In gigabytes. Windows gives programs no more than what fits into its memory and its page file together, also when there is memory left. */
function freeMemory() {
  const { freemem, totalmem } = os
  // A Mac calls only that free which nobody has used yet, and gives the rest away as soon as somebody wants it.
  if (process.platform === 'darwin') return (totalmem() / 1024 ** 3) * 0.7
  if (process.platform !== 'win32') return freemem() / 1024 ** 3
  const asked = '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'
  return Number(execFileSync('powershell', ['-NoProfile', '-Command', asked]).toString()) / 1024 ** 2
}

/** Two builds at once would change Firefox's source under each other's feet. */
function stopIfBuilding(file) {
  const other = existsSync(file) && Number(readFileSync(file, 'utf8'))
  let running = false
  try {
    running = Boolean(other) && process.kill(other, 0)
  } catch {
    // That build is gone.
  }
  if (running) {
    console.error('Another build is running. Wait until it ends.')
    process.exit(1)
  }
  writeFileSync(file, String(process.pid))
  process.on('exit', () => rmSync(file, { force: true }))
}

/**
 * configs/mozconfig.* with our name and this computer's tools filled in. The build sets itself up
 * again only when this file changes, so everything that matters for the setup must be in it.
 */
function settingsFile() {
  const settings = [kind, process.platform].map(name => path.join(root, 'configs', `mozconfig.${name}`)).filter(file => existsSync(file))
  let text = fill(settings.map(file => readFileSync(file, 'utf8')).join('\n'))
  if (process.env.BUILD_TARGET) text += `\n# For another processor than the one in this computer\nac_add_options --target=${process.env.BUILD_TARGET}\n`
  // What was compiled once is kept there, for computers that begin with an empty folder each time (.github).
  if (kind === 'release' && process.env.SCCACHE_DIR) text += '\nac_add_options --with-ccache=sccache\n'
  if (kind === 'release') {
    const tools = process.platform === 'win32' ? windowsTools(lock.rust) : rustTools(lock.rust)
    const lines = Object.entries(tools).map(([name, value]) => `export ${name}="${value}"\n`)
    text += `\n# Tools on this computer, found by scripts/lib/${process.platform === 'win32' ? 'windows-tools' : 'rust'}.mjs\n${lines.join('')}`
  }
  const file = path.join(root, 'generated', `mozconfig.${kind}`)
  mkdirSync(path.dirname(file), { recursive: true })
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
  return file.replaceAll('\\', '/')
}
