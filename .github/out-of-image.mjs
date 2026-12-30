// Whoever opens the browser right out of the disk image is asked whether it should be installed (patches/mac.patch). This presses what a person presses there, and sees what
// opens then. It puts the program into the folder of programs, so it only runs on a computer that is thrown away afterwards.
// Usage: node .github/out-of-image.mjs <disk image>
import { existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { patience } from '../tests/lib/marionette.mjs'
import { attempt, picture, run, running, wait, writeDown } from './mac.mjs'

if (!process.env.GITHUB_ACTIONS || process.platform !== 'darwin') throw new Error('Only on a Mac that is thrown away afterwards: it installs the browser')

/** Runs inside of osascript: every word in the questions of a program, and a press on one of their buttons. The window of the browser itself has thousands of parts. */
const PRESS = `function run([id, wanted]) {
  const seen = []
  for (const one of Application('System Events').processes.whose({ bundleIdentifier: id })()) for (const win of one.windows()) {
    if (win.subrole() === 'AXStandardWindow') { seen.push('(a window: ' + win.name() + ')'); continue }
    for (const part of win.entireContents()) {
      try {
        const role = part.role()
        const name = role === 'AXStaticText' ? part.value() : role === 'AXButton' ? part.title() : ''
        if (!name) continue
        seen.push(role === 'AXButton' ? '[' + name + ']' : name)
        if (wanted && role === 'AXButton' && name === wanted) { part.click(); return 'pressed' }
      } catch (error) {}
    }
  }
  return seen.join(' ')
}`

const image = path.resolve(process.argv[2])
let [id, name] = ['', '']
/** One that has only just begun does not answer yet. */
const look = (wanted = '') => attempt('osascript', ['-l', 'JavaScript', '-e', PRESS, id, wanted], { timeout: 20_000 }).trim()

async function open(way) {
  const volume = /\/Volumes\/.*$/m.exec(run('hdiutil', ['attach', '-noautoopen', image]))[0]
  name = readdirSync(volume).find(one => one.endsWith('.app'))
  const [there, here] = [path.join(volume, name), path.join('/Applications', name)]
  id = run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', path.join(there, 'Contents/Info.plist')]).trim()
  const isInstalled = () => running(name).some(({ place }) => place.startsWith(`${here}/`))
  // The system runs one that came over the internet from a place that it makes up.
  const isThere = () => running(name).some(({ place }) => !place.startsWith(`${here}/`))
  const until = async (what, test) => {
    const from = Date.now()
    for (; Date.now() < from + 60_000 * patience; await wait(1000)) {
      if (test()) return console.log(`   ${Math.round((Date.now() - from) / 1000)} seconds until ${what}`)
    }
    throw new Error(`No sign that ${what}. In its windows: ${look()}. Running: ${writeDown(`image-${way}`, name)}`)
  }
  /** Presses it until that has shown an effect: a press can come too early. */
  const press = (button, what, test) =>
    until(what, () => {
      if (test()) return true
      look(button)
      return false
    })
  const end = async () => {
    for (const { pid } of running(name)) attempt('kill', [pid])
    await wait(5000 * patience)
  }

  rmSync(here, { recursive: true, force: true })
  try {
    run('open', [there])
    await until('it asks whether it should be installed', () => look().includes('[Install]'))
    console.log(`It asks: ${look()}`)
    picture(`image-${way}-asks`)
    await press('Install', 'it runs from the folder of programs', () => existsSync(here) && isInstalled())
    await wait(8000 * patience)
    picture(`image-${way}-installed`)
    if (isThere()) throw new Error('The one in the disk image has stayed open')
    console.log(`Installed, and running from ${here}`)
    await end()

    run('open', [there])
    await until('it asks about the one that is installed', () => look().includes('[Open existing]'))
    console.log(`Once more it asks: ${look()}`)
    picture(`image-${way}-asks-again`)
    await press('Open existing', 'the installed one runs', () => isInstalled() && !isThere())
    console.log('The installed one has opened')
  } finally {
    await end()
    // Something can still look into it.
    attempt('hdiutil', ['detach', '-force', volume])
  }
}

console.log('== as it comes on a stick')
await open('stick')
console.log('== as it comes over the internet, when somebody has allowed it already')
run('xattr', ['-w', 'com.apple.quarantine', `00c3;${Math.floor(Date.now() / 1000).toString(16)};Safari;${run('uuidgen', []).trim()}`, image])
await open('internet')
