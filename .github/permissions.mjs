// Whether a Mac still lets the browser use the camera, the microphone and the screen after a new version (scripts/mac.mjs). It keeps such a yes together with a description of
// who got it, and that comes out of the seal. When the seal names nobody it describes one single build. When it names us it describes every version of ours.
// And whether the new version can read what the one before has locked away, without a question of the Mac for the password of its keychain (patches/mac-keychain.patch).
// Nobody is there who could press "Allow", so this writes the yes into the list of the system. That is why it only runs on a computer that is thrown away afterwards.
// Usage: node .github/permissions.mjs <program>.app
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { seal } from '../scripts/mac.mjs'
import { makeSeal } from '../scripts/make-seal.mjs'
import { connect } from '../tests/lib/marionette.mjs'

if (!process.env.GITHUB_ACTIONS || process.platform !== 'darwin') throw new Error('Only on a Mac that is thrown away afterwards: it changes what the system allows')
const run = (program, words, options) => execFileSync(program, words, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], ...options })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const from = path.resolve(process.argv[2])
const app = path.join('/Applications', path.basename(from))
const id = run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', path.join(from, 'Contents/Info.plist')]).trim()
const work = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'permissions-'))

/* ---- The list of the system */

const place = 'Library/Application Support/com.apple.TCC/TCC.db'
const [own, everybody] = [path.join(os.homedir(), place), path.join('/', place)]
const LISTS = { Camera: own, Microphone: own, ScreenCapture: everybody }
function change(words) {
  // The system can be writing there at this moment.
  for (const [name, list] of Object.entries(LISTS)) run('sudo', ['sqlite3', '-cmd', '.timeout 20000', list, words(`kTCCService${name}`)])
  // Whoever answers for the system reads the list again.
  try {
    run('sudo', ['pkill', '-x', 'tccd'], { stdio: 'ignore' })
  } catch {
    // Nobody had asked it anything yet.
  }
}
const forget = () => change(service => `DELETE FROM access WHERE service = '${service}' AND client = '${id}'`)

/** What the system does when somebody presses "Allow". */
function allow() {
  const [, who] = /designated => (.*)/.exec(run('codesign', ['-d', '-r-', app], { stdio: ['ignore', 'pipe', 'ignore'] }))
  console.log(`   the Mac writes down: ${who}`)
  const file = path.join(work, 'who')
  run('csreq', ['-r-', '-b', file], { input: who })
  const described = readFileSync(file).toString('hex')
  change(service => `INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, csreq, indirect_object_identifier, flags, last_modified)
    VALUES ('${service}', '${id}', 0, 2, 2, 1, X'${described}', 'UNUSED', 0, CAST(strftime('%s', 'now') AS INTEGER))`)
}

/* ---- One version after the other */

function put(version, key) {
  rmSync(app, { recursive: true, force: true })
  run('ditto', [from, app])
  run('plutil', ['-replace', 'CFBundleShortVersionString', '-string', version, path.join(app, 'Contents/Info.plist')])
  appendFileSync(path.join(app, 'Contents/Resources/application.ini'), `; ${version}\n`)
  seal(app, key)
}

const freePort = () =>
  new Promise(resolve => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

const KEYS = "const keys = Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore), name = 'Only for trying'\n"
/** What the first version has locked away. */
let locked = null

/** What the browser hears when it asks the system. The system has to open it: one that a script has started stands for that script. */
async function mayUse({ isFirst }) {
  const profile = mkdtempSync(path.join(work, 'profile-'))
  const port = await freePort()
  writeFileSync(path.join(profile, 'user.js'), `user_pref('marionette.port', ${port});\nuser_pref('remote.prefs.recommended', false);\nuser_pref('app.update.disabledForTesting', true);\n`)
  run('open', ['-n', '-a', app, '--env', 'MOZ_MARIONETTE=1', '--env', 'MOZ_CRASHREPORTER_DISABLE=1', '--args', '--marionette', '--remote-allow-system-access', '--new-instance', '--profile', profile])
  const browser = await connect({ port, timeout: 120_000 })
  const states = await browser.chrome(`const system = Cc['@mozilla.org/ospermissionrequest;1'].getService(Ci.nsIOSPermissionRequest)
    return Object.fromEntries(Object.entries({ camera: 'Video', microphone: 'Audio', screen: 'Screen' }).map(([name, word]) => {
      const state = {}
      system['get' + word + 'CapturePermissionState'](state)
      return [name, ['nobody was asked', 'restricted', 'no', 'yes'][state.value]]
    }))`)
  if (isFirst) locked = await browser.chrome(`${KEYS} await keys.asyncDeleteSecret(name).catch(() => {}); await keys.asyncGenerateSecret(name); return keys.asyncEncryptBytes(name, [7, 8, 9])`)
  else {
    const reading = browser.chrome(`${KEYS} return keys.asyncDecryptBytes(name, ${JSON.stringify(locked)})`).then(all => (String(all) === '7,8,9' ? 'yes' : `wrong: ${all}`), String)
    states.secret = await Promise.race([reading, wait(25_000).then(() => 'the Mac asks for a password')])
    if (states.secret !== 'yes') {
      mkdirSync('logs', { recursive: true })
      run('screencapture', ['-x', '-t', 'jpg', `logs/secret-${Date.now()}.jpg`])
      // Nothing closes the question but the end of whoever shows it.
      for (const name of ['SecurityAgent', path.basename(run('plutil', ['-extract', 'CFBundleExecutable', 'raw', path.join(app, 'Contents/Info.plist')]).trim())]) {
        try {
          run('sudo', ['pkill', '-9', '-x', name], { stdio: 'ignore' })
        } catch {
          // It was not there.
        }
      }
    }
  }
  await Promise.race([browser.quit(), wait(5000)])
  await wait(4000)
  return states
}

const found = {}
for (const [who, key] of [['nobody', ''], ['us', makeSeal().both]]) {
  console.log(`== sealed by ${who}`)
  const look = async (what, isFirst = false) => {
    const states = await mayUse({ isFirst })
    console.log(`   ${what}: ${JSON.stringify(states)}`)
    return Object.values(states)
  }
  forget()
  put('1.0', key)
  await look('at first', true)
  allow()
  const allowed = await look('after the yes')
  if (!allowed.every(state => state === 'yes')) throw new Error('What was written down does not count here, so this says nothing')
  put('2.0', key)
  found[who] = await look('the next version')
}
rmSync(work, { recursive: true, force: true })
if (!found.us.every(state => state === 'yes')) throw new Error('Somebody would be asked again after each version')
if (found.nobody.at(-1) !== 'yes') throw new Error('Without our name the next version cannot read what is locked away')
console.log('What somebody has allowed stays allowed in the next version, and it can read what is locked away')
