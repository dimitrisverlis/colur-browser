// Tries the whole way of a new version on this system: made, signed, found, fetched, checked and put in. The key is made up here, because ours never leaves
// the computer of the owner. So this comes after everything that people get was put away: the program that is there afterwards takes updates from this key.
// Usage, after package.mjs: node .github/update.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { seal } from '../scripts/mac.mjs'
import { root } from '../scripts/moz.mjs'

if (!process.env.GITHUB_ACTIONS) throw new Error('Only on a computer that is thrown away afterwards: it writes over the certificate for updates')
const run = (program, words, env = {}) => execFileSync(program, words, { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' })
const isMac = process.platform === 'darwin'
const [certificate, key] = ['overlay/toolkit/mozapps/update/updater/release_primary.der', 'secrets/update-primary.key'].map(file => path.join(root, file))
if (existsSync(key)) throw new Error('There is a real key here')

mkdirSync(path.dirname(key), { recursive: true })
run('openssl', ['req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-sha384', '-days', '3', '-subj', '/CN=Only for this test', '-keyout', key, '-outform', 'DER', '-out', certificate])
run('node', ['scripts/build.mjs', 'release', 'toolkit/mozapps/update/updater'])

// Only the program that puts updates in knows the certificate.
const dist = path.join(root, 'obj-release', 'dist')
const whole = path.join(dist, 'colur')
const app = isMac && path.join(whole, readdirSync(whole).find(name => name.endsWith('.app')))
const updater = isMac ? 'updater.app/Contents/MacOS/org.mozilla.updater' : 'updater'
cpSync(path.join(dist, 'bin', updater), path.join(isMac ? path.join(app, 'Contents', 'MacOS') : whole, updater), { dereference: true })
if (isMac) seal(app)

run('node', ['scripts/make-update.mjs'])
run('node', ['--test', '--test-reporter=spec', 'tests/update.test.mjs'], { BUILD: 'release', PROGRAM: isMac ? path.join(app, 'Contents', 'MacOS', 'colur') : path.join(whole, 'colur') })
