// Whoever opens the browser right out of the disk image is asked whether it should be installed (patches/mac.patch). This presses what a person presses there, and sees what
// opens then. It puts the program into the folder of programs, so it only runs on a computer that is thrown away afterwards.
// Usage: node .github/out-of-image.mjs <disk image>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

if (!process.env.GITHUB_ACTIONS || process.platform !== 'darwin') throw new Error('Only on a Mac that is thrown away afterwards: it installs the browser')
const run = (program, words, options) => execFileSync(program, words, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 120_000, ...options }).trim()
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const picture = name => {
  mkdirSync('logs', { recursive: true })
  run('screencapture', ['-x', '-t', 'jpg', `logs/image-${name}.jpg`])
}

/** Runs inside of osascript: every word in the windows of a program, and a press on one of its buttons. */
const PRESS = `function run([id, wanted]) {
  const all = Application('System Events').processes.whose({ bundleIdentifier: id })()
  const seen = []
  for (const one of all) for (const win of one.windows()) for (const part of win.entireContents()) {
    try {
      const role = part.role()
      const name = role === 'AXStaticText' ? part.value() : role === 'AXButton' ? part.title() : ''
      if (!name) continue
      seen.push(role === 'AXButton' ? '[' + name + ']' : name)
      if (wanted && role === 'AXButton' && name === wanted) { part.click(); return 'pressed' }
    } catch (error) {}
  }
  return seen.join(' ')
}`
const look = (id, wanted = '') => run('osascript', ['-l', 'JavaScript', '-e', PRESS, id, wanted])
/** Where it runs from. */
const running = () => run('ps', ['ax', '-o', 'command']).split('\n').filter(line => /\.app\/Contents\/MacOS\/[^/ ]+$/.test(line) && !/plugin-container|Helper|crashhelper/.test(line))
async function until(what, test, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(1000)) {
    const found = test()
    if (found) return found
  }
  picture('missing')
  throw new Error(`Not within ${seconds} seconds: ${what}. In its windows: ${look(id)}. Running: ${running().join(', ')}`)
}

const image = path.resolve(process.argv[2])
let id = ''
async function open(way) {
  const volume = /\/Volumes\/.*$/m.exec(run('hdiutil', ['attach', '-noautoopen', image]))[0]
  const name = readdirSync(volume).find(one => one.endsWith('.app'))
  const [there, here] = [path.join(volume, name), path.join('/Applications', name)]
  id = run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', path.join(there, 'Contents/Info.plist')])
  const isInstalled = () => running().some(line => line.startsWith(`${here}/`))
  // The system runs one that came over the internet from a place that it makes up.
  const others = () => running().filter(line => line.startsWith(`${there}/`) || (line.includes('/AppTranslocation/') && line.includes(`/${name}/`)))
  const end = async () => {
    for (const line of [...others(), ...running().filter(one => one.startsWith(`${here}/`))]) {
      try {
        run('pkill', ['-f', line])
      } catch {
        // It has gone by itself.
      }
    }
    await wait(5000)
  }
  rmSync(here, { recursive: true, force: true })
  try {
    run('open', [there])
    await until('a question whether it should be installed', () => look(id).includes('[Install]'))
    console.log(`It asks: ${look(id)}`)
    picture(`${way}-asks`)
    look(id, 'Install')
    await until('it runs from the folder of programs', () => existsSync(here) && isInstalled())
    await wait(8000)
    picture(`${way}-installed`)
    if (others().length) throw new Error('The one in the disk image has stayed open')
    console.log(`Installed, and running from ${here}`)
    await end()

    run('open', [there])
    await until('a question about the one that is installed', () => look(id).includes('[Open existing]'))
    console.log(`Once more it asks: ${look(id)}`)
    picture(`${way}-asks-again`)
    look(id, 'Open existing')
    await until('the installed one opens', () => isInstalled() && !others().length)
    console.log('The installed one has opened')
  } finally {
    await end()
    try {
      run('hdiutil', ['detach', '-force', volume])
    } catch {
      // Something still looks into it.
    }
  }
}

console.log('== as it comes on a stick')
await open('stick')
console.log('== as it comes over the internet, when somebody has allowed it already')
run('xattr', ['-w', 'com.apple.quarantine', `00c3;${Math.floor(Date.now() / 1000).toString(16)};Safari;${run('uuidgen', [])}`, image])
await open('internet')
