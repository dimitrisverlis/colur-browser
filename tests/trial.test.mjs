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

const INSIDE = `const page = () => gBrowser.selectedBrowser.contentDocument, button = name => page()?.getElementById(name), state = () => IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'trial.json')).catch(() => null);`

/** Somebody opens it. `films` is also where it leaves its file. */
async function open(t, more) {
  if (process.env.TRIAL) process.env.PROGRAM = process.env.TRIAL
  // The finished version has this one by itself. Without it a window of the system asks which screen somebody means, and stays in front of all tests after this one.
  const early = process.env.TRIAL ? '' : 'pref("media.getdisplaymedia.screencapturekit.picker.enabled", false);'
  const people = crowd(t, undefined, { early })
  const films = path.join(people.roaming, 'films')
  mkdirSync(films, { recursive: true })
  const settings = { 'custom.trial.pace': 8, 'custom.trial.folder': films, ...more }
  if (!process.env.TRIAL) {
    for (const [name, from] of Object.entries(FILMS)) copyFileSync(path.join(engine, 'dom/media/test', from), path.join(films, name))
    writeFileSync(path.join(films, 'stage.html'), stagePage)
    Object.assign(settings, { 'custom.guide.done': true, 'browser.startup.homepage': 'chrome://custom/content/trial/trial.html', 'browser.startup.page': 1, 'custom.trial.films': films })
  }
  return { browser: await people.start({ settings }), films, people }
}

test('a trial goes through all ways of drawing and leaves one file', { timeout: 900_000, skip }, async t => {
  // Those Macs have no graphics card, and there the last way would let the engine fall over.
  const ways = process.platform === 'darwin' ? [0, 2] : [0, 2, 1]
  const { films, people, ...opened } = await open(t, { 'custom.trial.ways': ways.join() })
  let { browser } = opened
  // Otherwise the version that is out would come in the middle of it. In a test no browser looks for one, so this asks for the rule.
  if (process.env.TRIAL) assert.equal(await browser.run(`return Services.policies.isAllowed('appUpdate')`), false)
  // A Mac may not have allowed yet that anybody sees its screen, and not every one shows it when it says that it does. Then it goes on without calls.
  const hasCalls = await browser.run(`${INSIDE} const one = await until(() => button('begin') ?? button('without')), { id } = one; one.click()
    await until(async () => (await state()) || button('retry'), 90000); if (await state()) return id === 'begin'
    button('without').click(); await until(() => state()); return false`)
  for (const at of ways.slice(1).keys().map(one => one + 1)) {
    browser = await people.reach(undefined, 240_000).catch(async error => {
      // How far the one before has come, for whoever has to find out why.
      const said = await browser.run(`${INSIDE} const now = await state(); return JSON.stringify([gBrowser.selectedTab.label, now?.at, now?.step, now?.way?.steps])`).catch(({ message }) => message)
      // And what lies in front there.
      if (process.platform === 'darwin') spawnSync('bash', ['-c', 'mkdir -p logs/pictures && screencapture -x logs/pictures/trial.png'], { cwd: root })
      throw new Error(`${error.message}. The one before: ${said}`)
    })
    assert.equal(await browser.run(`${INSIDE} return (await until(async () => (await state())?.at === args[0] && state(), 30000))?.at`, at), at)
  }
  const { name, text } = await browser.run(`${INSIDE} return until(async () => (await state())?.text && state(), 60000)`)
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
  const later = await browser.run(`${INSIDE} const file = PathUtils.join(PathUtils.profileDir, 'trial.json'); await IOUtils.writeJSON(file, { about: ['A computer'], name: 'second.txt', hasCalls: false, ways: [0, 1], at: 1, found: [{ name: 'as usual', painter: 'x', steps: [] }] })
    page().location.reload(); return until(async () => (await state())?.name === 'second.txt' && (await state()).text, 40000)`)
  assert.equal(later, 'A computer\n\nDrawn as usual (x)\n\nDrawn without the layers of the system (nobody)\n   The browser did not open like that')
})

// Since macOS 14 the engine sees the screen through ScreenCaptureKit, and on an old Mac that may show nothing. Here it is taken away from it.
test('where a trial does not see the screen it opens again and looks in the way before that one', { timeout: 600_000, skip }, async t => {
  const { browser, films, people } = await open(t, { 'custom.trial.ways': '0', 'custom.trial.blind': true })
  const first = await browser.run(`${INSIDE} const one = await until(() => button('begin') ?? button('without')), { id } = one; if (id === 'begin') { one.click(); (await until(() => button('retry'))).click() } return id`)
  // Nobody may see the screen of this computer at all.
  if (first !== 'begin') return t.skip('this Mac has not allowed it')
  const next = await people.reach(undefined, 240_000)
  // It goes on by itself, or says that it does not see the screen in this way either. Then it does not open once more.
  let text = null
  let isBlind = false
  for (let n = 0; n < 6 && !text; n++) {
    const now = await next.run(`${INSIDE} await until(async () => (await state())?.text || button('retry'), 40000); const isBlind = Boolean(button('retry')); if (isBlind) button('without').click(); return { text: (await state())?.text, isBlind }`)
    text = now.text
    isBlind ||= now.isBlind
  }
  t.diagnostic(text)
  assert.match(text, isBlind ? /^Calls: left out/m : /^Calls: made in the way before ScreenCaptureKit, which shows nothing here$/m)
  assert.equal(text.match(/^Drawn /gm).length, 1)
  assert.equal(readdirSync(films).filter(one => one.endsWith('.txt')).length, 1)
  if (process.platform === 'darwin') assert.equal(await next.run(`return Services.prefs.getBoolPref('media.getdisplaymedia.screencapturekit.enabled')`), false)
  assert.deepEqual(await next.run(`return [Services.env.get('MOZ_DEFAULT_PREFS').includes('screencapturekit.enabled'), Services.env.get('TRIAL_SCREEN')]`), [false, ''])
})
