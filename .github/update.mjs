// Tries the whole way of a new version on this system: made, signed, found, fetched, checked and put in. Our key never leaves the computer of the owner, so one is
// made up here, and its certificate takes the place of ours in the finished program. So this comes after everything that people get was put away.
// Usage, with a packed program in obj-release/dist/colur: node .github/update.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { seal } from '../scripts/mac.mjs'
import { root } from '../scripts/moz.mjs'

if (!process.env.GITHUB_ACTIONS) throw new Error('Only on a computer that is thrown away afterwards: it writes over the certificate for updates')
const run = (program, words, env = {}) => execFileSync(program, words, { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' })
const isMac = process.platform === 'darwin'
const [certificate, key] = ['overlay/toolkit/mozapps/update/updater/release_primary.der', 'secrets/update-primary.key'].map(file => path.join(root, file))
if (existsSync(key)) throw new Error('There is a real key here')

/** It has to be exactly as long as ours, which it is after a few tries: the number in it is made up each time. */
const ours = readFileSync(certificate)
mkdirSync(path.dirname(key), { recursive: true })
execFileSync('openssl', ['genrsa', '-out', key, '4096'], { stdio: 'ignore' })
let other
for (let left = 40; other?.length !== ours.length; left--) {
  if (!left) throw new Error(`The certificate is ${other.length} long, and ours is ${ours.length}`)
  execFileSync('openssl', ['req', '-x509', '-new', '-key', key, '-sha384', '-days', '9125', '-subj', '/CN=Browser updates (primary)', '-outform', 'DER', '-out', certificate], { stdio: 'ignore' })
  other = readFileSync(certificate)
}

// Only the program that puts updates in knows the certificate. On a Mac it stands there once for each kind of processor.
const whole = path.join(root, 'obj-release', 'dist', 'colur')
const app = isMac && path.join(whole, readdirSync(whole).find(name => name.endsWith('.app')))
const updater = isMac ? path.join(app, 'Contents/MacOS/updater.app/Contents/MacOS/org.mozilla.updater') : path.join(whole, 'updater')
const bytes = readFileSync(updater)
let times = 0
for (let at = bytes.indexOf(ours); at >= 0; at = bytes.indexOf(ours, at + ours.length)) {
  other.copy(bytes, at)
  times++
}
if (!times) throw new Error('Our certificate is not in the program that puts updates in')
writeFileSync(updater, bytes)
console.log(`Another certificate, put in ${times} times`)
if (isMac) seal(app)

run('node', ['scripts/make-update.mjs'])
run('node', ['--test', '--test-reporter=spec', 'tests/update.test.mjs'], { BUILD: 'release', PROGRAM: isMac ? path.join(app, 'Contents', 'MacOS', 'colur') : path.join(whole, 'colur') })
