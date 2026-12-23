// Builds the browser and reports the real result.
// Usage: node scripts/build.mjs quick|release [screens]
// With "screens" only what is written in JavaScript, HTML and CSS is renewed: seconds instead of minutes.
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from './apply.mjs'
import { fill } from './lib/brand.mjs'
import { copyGenerated } from './lib/quick-files.mjs'
import { fetchTranslations } from './lib/translations.mjs'
import { windowsTools } from './lib/windows-tools.mjs'
import { moz, root } from './moz.mjs'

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

const env = {
  MOZCONFIG: settingsFile(),
  // Leave some processor threads free, so the computer stays usable during a long build.
  MOZ_PARALLEL_BUILD: String(Math.max(2, Math.floor(os.availableParallelism() * 0.75))),
  // Keep downloaded Rust packages apart from the user's own.
  CARGO_HOME: path.join(os.homedir(), '.mozbuild', 'cargo'),
}
// Quick builds use the engine files that Mozilla built from exactly this source version.
if (kind === 'quick') env.MOZ_ARTIFACT_REVISION = lock.commit

const log = path.join(logs, `build-${kind}.log`)
const output = openSync(log, 'w')
const started = Date.now()
const build = target => moz(`./mach --no-interactive build ${target}`, { env, stdio: ['ignore', output, output] })
let status = build(part ? 'faster' : '')
// Mozilla's quick builds cannot hold a second language.
if (status === 0 && kind === 'release' && !part) {
  fetchTranslations()
  status = build('chrome-el')
}
if (status === 0 && kind === 'quick') copyGenerated()
const minutes = ((Date.now() - started) / 60_000).toFixed(1)

if (status !== 0) console.error(readFileSync(log, 'utf8').split('\n').slice(-60).join('\n'))
console.log(`${status === 0 ? 'Built' : 'FAILED'}: ${kind}, ${minutes} minutes. Log: ${log}`)
process.exit(status)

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
  let text = fill(readFileSync(path.join(root, 'configs', `mozconfig.${kind}`), 'utf8'))
  if (kind === 'release' && process.platform === 'win32') {
    const lines = Object.entries(windowsTools(lock.rust)).map(([name, value]) => `export ${name}="${value}"\n`)
    text += `\n# Tools on this computer, found by scripts/lib/windows-tools.mjs\n${lines.join('')}`
  }
  const file = path.join(root, 'generated', `mozconfig.${kind}`)
  mkdirSync(path.dirname(file), { recursive: true })
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
  return file.replaceAll('\\', '/')
}
