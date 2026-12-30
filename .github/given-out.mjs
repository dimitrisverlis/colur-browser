// After a version has gone out: whoever has the one before gets it by themselves, out of the real release, and it opens afterwards.
// Usage: node .github/given-out.mjs [the version before, such as 0.14.0]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect, patience } from '../tests/lib/marionette.mjs'
import { attempt, picture, run, wait } from './mac.mjs'

const { GITHUB_ACTIONS, GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env
if (!GITHUB_ACTIONS) throw new Error('Only on a computer that is thrown away afterwards')
const isMac = process.platform === 'darwin'
const releases = `https://github.com/${repository}/releases`
const work = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'given-out-'))
const since = Date.now()
const say = words => console.log(`${String(Math.round((Date.now() - since) / 1000)).padStart(4)} s: ${words}`)
mkdirSync('logs', { recursive: true })

/** What a release tells the installed browsers of this system, or nothing when it has nothing for them. */
async function noteIn(place) {
  const answer = await fetch(`${releases}/${place}/update-${isMac ? 'mac' : 'linux-x64'}.xml`)
  if (!answer.ok) return null
  const words = await answer.text()
  return { build: /buildID="(\d+)"/.exec(words)[1], version: /displayVersion="([^"]+)"/.exec(words)[1] }
}

/** A system that got nothing new keeps its note in the next release. So the one before is the newest that says something else. */
async function theOneBefore() {
  const all = await (await fetch(`https://api.github.com/repos/${repository}/releases?per_page=30`, { headers: { authorization: `Bearer ${token}` } })).json()
  for (const { tag_name: tag } of all) {
    const note = await noteIn(`download/${tag}`)
    if (note && note.build !== wanted.build) return note.version
  }
  throw new Error('There is none before it')
}

const wanted = await noteIn('latest/download')
const before = process.argv[2] ?? (await theOneBefore())
const file = path.join(work, isMac ? 'before.dmg' : 'before.tar.xz')
run('curl', ['-sSfL', '-o', file, `${releases}/download/v${before}/${isMac ? 'colur-mac.dmg' : 'colur-linux-x64.tar.xz'}`])
const folder = isMac ? '/Applications/Colur.app' : path.join(work, 'colur')
if (isMac) {
  const image = path.join(work, 'image')
  run('hdiutil', ['attach', '-quiet', '-nobrowse', '-mountpoint', image, file])
  run('ditto', [path.join(image, 'Colur.app'), folder])
  attempt('hdiutil', ['detach', '-quiet', image])
} else run('tar', ['-xf', file, '-C', work])
const buildNow = () => /^BuildID=(\d{14})/m.exec(readFileSync(path.join(folder, isMac ? 'Contents/Resources' : '', 'application.ini'), 'utf8'))[1]
say(`${before} is build ${buildNow()}, and what is out is ${wanted.version}, build ${wanted.build}`)

const profile = mkdtempSync(path.join(work, 'profile-'))
const port = 29_111
const settings = { 'marionette.port': port, 'remote.prefs.recommended': false, 'app.update.disabledForTesting': false, 'intl.locale.requested': 'en-US', 'custom.guide.done': true }
writeFileSync(path.join(profile, 'user.js'), Object.entries(settings).map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`).join(''))
const words = ['--marionette', '--remote-allow-system-access', '--new-instance', '--profile', profile]
const start = () =>
  isMac
    ? run('open', ['-n', '-a', folder, '--env', 'MOZ_MARIONETTE=1', '--env', 'MOZ_CRASHREPORTER_DISABLE=1', '--args', ...words])
    : spawn(path.join(folder, 'colur'), words, { env: { ...process.env, MOZ_MARIONETTE: '1', MOZ_CRASHREPORTER_DISABLE: '1' }, stdio: 'ignore', detached: true }).unref()
const shot = name => (isMac ? picture(name) : attempt('import', ['-window', 'root', `logs/${name}.jpg`]))

start()
const first = await connect({ port, timeout: 120_000 * patience })
say('The one from before is open')
// Nobody asks it for anything. It writes down what its card says, and when.
await first.chrome(`
  const card = document.getElementById('update')
  window.said = []
  const hear = () => {
    if (card.hidden) return
    const words = card.querySelector('strong').textContent, share = card.querySelector('.update-share > span')?.textContent
    if (said.at(-1)?.words !== words) said.push({ words, shares: [], at: Math.round(performance.now() / 1000) })
    if (share) said.at(-1).shares.push(parseInt(share))
  }
  new MutationObserver(hear).observe(card, { attributes: true, childList: true, subtree: true, characterData: true })
  hear()`)
const READY = 'There is a new version'
let said = []
for (const end = Date.now() + 600_000; Date.now() < end && said.at(-1)?.words !== READY; await wait(2000)) said = await first.chrome('return said')
say(`Its card said: ${said.map(({ words: one, shares, at }) => `${one}${shares.length ? ` (${shares[0]} to ${shares.at(-1)} %)` : ''} after ${at} s`).join(', then ') || 'nothing'}`)
shot('there-is-one')
if (said.at(-1)?.words !== READY) throw new Error('It has not come')
await wait(3000)
await first.chrome(`document.querySelector('#update .primary').click()`).catch(() => {})
while (await first.chrome('return true').catch(() => false)) await wait(300)
say('After a press on its button it has closed itself')

const second = await connect({ port, timeout: 180_000 * patience })
const [state, build] = await second.chrome(`
  const manager = Cc['@mozilla.org/updates/update-manager;1'].getService(Ci.nsIUpdateManager)
  for (let n = 0; n < 80 && !(await manager.getHistory()).length; n++) await new Promise(resolve => setTimeout(resolve, 250))
  await new Promise(resolve => setTimeout(resolve, 3000))
  return [(await manager.getHistory())[0]?.state, Services.appinfo.appBuildID]`)
say(`It has opened again by itself, as build ${build}: ${state}`)
shot('open-again')
await Promise.race([second.quit(), wait(10_000)])
await wait(5000)
if (isMac) run('codesign', ['--verify', '--deep', '--strict', folder])
if (state !== 'succeeded' || build !== wanted.build || buildNow() !== wanted.build) throw new Error(`It is not the one that is out: ${buildNow()} lies there`)

start()
const third = await connect({ port, timeout: 120_000 * patience })
say(`Opened once more: build ${await third.chrome('return Services.appinfo.appBuildID')}`)
await Promise.race([third.quit(), wait(10_000)])
say(`Whoever has ${before} gets ${wanted.version}`)
process.exit(0)
