// The page that measures films and calls on a computer that somebody lends us (content/trial, scripts/trial.mjs). Its numbers mean nothing here, because it
// does not wait as long as it should. What counts is that it goes all the way: three ways of drawing, with two new starts in between, and one file.
// With TRIAL it is the finished version for trials (scripts/trial.mjs), which begins by itself and has its own films.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { engine, root } from '../scripts/moz.mjs'
import { stagePage } from '../scripts/trial.mjs'
import { crowd } from './lib/people.mjs'

const FILMS = { 'h264-360.mp4': 'gizmo.mp4', 'h264-1080.mp4': 'gizmo.mp4', 'vp9-360.webm': 'vp9.webm', 'vp9-1080.webm': 'vp9.webm', 'av1-360.webm': 'av1.mp4', 'av1-1080.webm': 'av1.mp4' }

/** It is made for Macs. On the desktop that nobody sees nothing of the screen can be recorded, and every call would wait. */
const skip = process.platform === 'win32' && 'nobody can see the screen there'

test('a trial goes through all ways of drawing and leaves one file', { timeout: 900_000, skip }, async t => {
  if (process.env.TRIAL) process.env.PROGRAM = process.env.TRIAL
  const people = crowd(t)
  const films = path.join(people.roaming, 'films')
  mkdirSync(films, { recursive: true })
  // Those Macs have no graphics card, and there the last way would let the engine fall over.
  const ways = process.platform === 'darwin' ? [0, 2] : [0, 2, 1]
  const settings = { 'custom.trial.pace': 8, 'custom.trial.folder': films, 'custom.trial.ways': ways.join() }
  if (!process.env.TRIAL) {
    for (const [name, from] of Object.entries(FILMS)) copyFileSync(path.join(engine, 'dom/media/test', from), path.join(films, name))
    writeFileSync(path.join(films, 'stage.html'), stagePage)
    Object.assign(settings, { 'custom.guide.done': true, 'browser.startup.homepage': 'chrome://custom/content/trial/trial.html', 'browser.startup.page': 1, 'custom.trial.films': films })
  }
  // The finished version has the second one by itself. It counts from the start on, so it cannot come with the other settings.
  const env = { MOZ_DEFAULT_PREFS: 'pref("remote.prefs.recommended", false); pref("media.getdisplaymedia.screencapturekit.picker.enabled", false);' }
  let browser = await people.start({ settings, ...(process.env.TRIAL ? {} : { env }) })
  const inside = `const page = () => gBrowser.selectedBrowser.contentDocument, state = () => IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'trial.json')).catch(() => null);`
  // A Mac may not have allowed yet that anybody sees its screen, and not every one shows it when it says that it does. Then it goes on without calls.
  const hasCalls = await browser.run(`${inside} const button = name => page()?.getElementById(name)
    const one = await until(() => button('begin') ?? button('without')), { id } = one; one.click()
    await until(async () => (await state()) || button('retry'), 90000); if (await state()) return id === 'begin'
    button('without').click(); await until(() => state()); return false`)
  for (const at of ways.slice(1).keys().map(one => one + 1)) {
    browser = await people.reach(undefined, 240_000).catch(async error => {
      // How far the one before has come, for whoever has to find out why.
      const said = await browser.run(`${inside} const now = await state(); return JSON.stringify([gBrowser.selectedTab.label, now?.at, now?.step, now?.way?.steps])`).catch(({ message }) => message)
      // And what lies in front there.
      if (process.platform === 'darwin') spawnSync('bash', ['-c', 'mkdir -p logs/pictures && screencapture -x logs/pictures/trial.png'], { cwd: root })
      throw new Error(`${error.message}. The one before: ${said}`)
    })
    assert.equal(await browser.run(`${inside} return (await until(async () => (await state())?.at === args[0] && state(), 30000))?.at`, at), at)
  }
  const { name, text } = await browser.run(`${inside} return until(async () => (await state())?.text && state(), 60000)`)
  t.diagnostic(text)
  assert.deepEqual(readdirSync(films).filter(one => one.endsWith('.txt')), [name])
  assert.equal(readFileSync(path.join(films, name), 'utf8'), `${text}\n`)
  const drawn = ['Drawn as usual', 'Drawn without the layers of the system', 'Drawn by the processor (webrender_software']
  assert.deepEqual(drawn.filter(words => text.includes(words)), ways.toSorted().map(way => drawn[way]))
  // Each film in each way, and the calls once.
  assert.equal(text.match(/^ {3}vp9 1080: \d+ a second/gm).length, ways.length)
  if (hasCalls) assert.match(text, /^ {3}now, something moves: [\d.]+ a second, .*\d+x\d+, /m)
  else assert.match(text, /^Calls: left out/m)
  // Not every computer can make H.264 for a call. The page says so, and that is no mistake.
  assert.ok(!text.replaceAll('Error: This form is not there', '').includes('Error'), text)
  // Nothing of it stays, or the next start would still draw in another way.
  const stays = ['gfx.webrender.software', 'gfx.webrender.compositor', 'media.navigator.permission.disabled', 'media.webrtc.capture.max-short-side']
  assert.deepEqual(await browser.run(`return [args[0].filter(one => Services.prefs.prefHasUserValue(one)), args[0].some(one => Services.env.get('MOZ_DEFAULT_PREFS').includes(one)), Services.env.get('TRIAL_WAY')]`, stays), [[], false, ''])

  // When it does not open at all in one of the ways, somebody opens it by hand. Then it draws as usual, and goes on behind that one.
  const later = await browser.run(`${inside} const file = PathUtils.join(PathUtils.profileDir, 'trial.json'); await IOUtils.writeJSON(file, { about: ['A computer'], name: 'second.txt', hasCalls: false, ways: [0, 1], at: 1, found: [{ name: 'as usual', painter: 'x', steps: [] }] })
    page().location.reload(); return until(async () => (await state())?.name === 'second.txt' && (await state()).text, 40000)`)
  assert.equal(later, 'A computer\n\nDrawn as usual (x)\n\nDrawn without the layers of the system (nobody)\n   The browser did not open like that')
})
