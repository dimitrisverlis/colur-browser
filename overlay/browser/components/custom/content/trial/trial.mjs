/* How films and calls do on this computer. It plays, counts, opens the browser again with another way of drawing, and at the end writes all of that into one
 * file. The version for trials begins with this page (scripts/trial.mjs). */

import { copy, make } from '../make.mjs'
import { button, focusMain, row, tile } from '../recovery.mjs'
import { CALLS, call, seeScreen } from './calls.mjs'
import { describe, painter } from './computer.mjs'
import { draw, DRAWINGS } from './drawing.mjs'
import { FILMS, playFilm } from './films.mjs'
import { inTime, wait } from './measure.mjs'
import { openStage } from './stage.mjs'
import { language, words } from './words.mjs'

const { FileUtils } = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs')
const { dirsvc, env, prefs, startup, sysinfo } = Services
const browserWindow = window.browsingContext.topChromeWindow

/** The ways in which the engine can draw. */
const WAYS = [
  { name: 'as usual', settings: {} },
  { name: 'without the layers of the system', settings: { 'gfx.webrender.compositor': false } },
  { name: 'by the processor', settings: { 'gfx.webrender.software': true } },
]

/** Which of them are tried here, and in which order. Where the processor draws already that one is the first once more, and without the layers the engine falls over on
 * a Mac. Nobody has seen yet whether it does so with a graphics card, too. So that comes last, when the file holds all the others. A test says itself which ones it
 * wants. */
function waysHere() {
  const wanted = prefs.getStringPref('custom.trial.ways', '')
  if (wanted) return wanted.split(',').map(Number)
  return painter().includes('software') ? [0] : [0, 2, 1]
}

/** Since macOS 14 the engine sees the screen through ScreenCaptureKit. Nobody knows whether that works on a Mac without Metal. The way before it is still there. */
const OLDER = { 'media.getdisplaymedia.screencapturekit.enabled': false }

/** What goes along with a new start, by the names that the engine has for it. It stands in no file: should the browser fall over with such a way of drawing, it opens
 * as usual the next time. */
const [FOR_NOW, USUAL, WHICH, SCREEN, QUIET] = ['MOZ_DEFAULT_PREFS', 'TRIAL_USUAL', 'TRIAL_WAY', 'TRIAL_SCREEN', 'MOZ_CRASHREPORTER_DISABLE']

function openAgain(at, way) {
  if (!env.exists(USUAL)) env.set(USUAL, JSON.stringify([env.get(FOR_NOW), env.get(QUIET)]))
  const [settings] = JSON.parse(env.get(USUAL))
  const own = { ...WAYS[way].settings, ...(env.get(SCREEN) && OLDER) }
  env.set(FOR_NOW, [settings, ...Object.entries(own).map(([name, value]) => `pref(${JSON.stringify(name)}, ${value});`)].join('\n'))
  env.set(WHICH, String(at))
  // Our own window about a crash would open it in the same way once more. That of the system opens it as usual.
  env.set(QUIET, '1')
  startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart)
}

/** From here on a new start is like any other. */
function forgetWays() {
  if (!env.exists(USUAL)) return
  const [settings, quiet] = JSON.parse(env.get(USUAL))
  for (const [name, value] of Object.entries({ [FOR_NOW]: settings, [QUIET]: quiet, [WHICH]: '', [SCREEN]: '', [USUAL]: '' })) env.set(name, value)
}

/* ---- How far it is, so that it can go on after the browser has opened again: { about, name, hasCalls, ways, at, found }, with { way, step } while it measures, and
 * in the end { name, text } */

const NOTES = PathUtils.join(PathUtils.profileDir, 'trial.json')
const read = () => IOUtils.readJSON(NOTES).catch(() => null)
const keep = state => (state ? IOUtils.writeJSON(NOTES, state, { tmpPath: `${NOTES}.tmp` }) : IOUtils.remove(NOTES, { ignoreAbsent: true }))

/** On the desktop, except in a test. */
function fileOf(name) {
  const folder = prefs.getStringPref('custom.trial.folder', '')
  const file = folder ? new FileUtils.File(folder) : dirsvc.get('Desk', Ci.nsIFile)
  file.append(name)
  return file
}

/* ---- What it says */

const $ = selector => document.querySelector(selector)
const [title, hint, found] = ['h1', 'header p', '#found'].map($)
const panel = make('div', { className: 'panel' })
$('#below').append(panel)
document.documentElement.lang = language
document.title = words.name

const mayUse = Cc['@mozilla.org/ospermissionrequest;1'].getService(Ci.nsIOSPermissionRequest)
function maySeeScreen() {
  const state = {}
  mayUse.getScreenCapturePermissionState(state)
  return state.value === Ci.nsIOSPermissionRequest.PERMISSION_STATE_AUTHORIZED
}

/** A test can take the new way of seeing the screen away from it. */
const isBlindForTest = () => prefs.getBoolPref('custom.trial.blind', false)

/** Newer Macs ask about the screen a second time, when the first picture of it is taken. So that happens right at the beginning, while somebody still sits there. */
async function doesSeeScreen() {
  if (isBlindForTest() && !env.get(SCREEN)) return false
  let stage
  try {
    stage = await openStage(browserWindow)
    await stage.say(words.look)
    await inTime(seeScreen(stage))
    return true
  } catch {
    return false
  } finally {
    stage?.leave()
  }
}

/** The browser opens again and sees the screen in the way before ScreenCaptureKit. It has told somebody to try once more, so whoever comes here has answered
 * whatever the Mac wanted to know. */
const hasOlderWay = () => !env.get(SCREEN) && (isBlindForTest() || (sysinfo.getProperty('name') === 'Darwin' && parseInt(sysinfo.getProperty('version')) >= 23))
async function tryOlderWay() {
  work(words.again)
  env.set(SCREEN, 'older')
  await wait(1500)
  openAgain(0, 0)
}

/** `isAgain` is a second try, because it has not seen the screen in the first one. */
async function begin(hasCalls, isAgain = false) {
  work(words.leave)
  if (hasCalls && !(await doesSeeScreen())) return isAgain && hasOlderWay() ? tryOlderWay() : intro(true)
  const name = `${Services.appinfo.name.toLowerCase()}-trial-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`
  const calls = hasCalls ? env.get(SCREEN) && 'made in the way before ScreenCaptureKit, which shows nothing here' : 'left out, because it may not see the screen'
  const about = [...(await describe()), ...(calls ? [`Calls: ${calls}`] : [])]
  return goOn({ about, name, hasCalls, ways: waysHere(), at: 0, found: [] })
}

function intro(isBlind = false) {
  title.textContent = words.title
  hint.textContent = words.hint
  found.hidden = true
  const without = () => button(words.without, () => begin(false), { id: 'without' })
  if (!maySeeScreen()) panel.replaceChildren(row(tile('monitor', 'amber'), words.screen, words.screenHint, without(), button(words.ask, () => mayUse.maybeRequestScreenCapturePermission(), { className: 'primary' })))
  else if (isBlind) panel.replaceChildren(row(tile('monitor', 'amber'), words.blind, words.blindHint, without(), button(words.retry, () => begin(true, true), { id: 'retry', className: 'primary' })))
  else panel.replaceChildren(row(tile('gauge'), words.ready, words.readyHint, button(words.begin, () => begin(true), { id: 'begin', className: 'primary' })))
  focusMain()
}

function work(now) {
  title.textContent = words.title
  hint.textContent = words.leave
  found.hidden = true
  panel.replaceChildren(row(tile('gauge'), now, words.leave))
}

function result({ name, text }) {
  title.textContent = name ? words.done : words.notKept
  hint.textContent = name ? words.doneHint(name) : words.notKeptHint
  found.hidden = false
  found.textContent = text
  const again = button(words.anew, async () => {
    await keep(null)
    intro()
  })
  const copied = button(words.copy, () => {
    copy(text)
    copied.textContent = words.copied
  })
  panel.replaceChildren(row(tile('circle-check', 'green'), name || words.name, null, again, copied, name ? button(words.show, () => fileOf(name).reveal(), { className: 'primary' }) : null))
}

/* ---- What it does */

/** Each step of one way: what it is called, what it does, and what it needs for that. */
const stepsOf = ({ at, hasCalls }) => [
  ...FILMS.map(one => ['films', playFilm, one]),
  ...DRAWINGS.map(one => ['drawing', draw, one]),
  // How the window is drawn changes little about a call.
  ...(at || !hasCalls ? [] : CALLS.map(one => ['calls', call, one])),
]

async function goThrough(state) {
  // The browser has stopped on the way, so the rest of this way of drawing is nothing for this computer.
  if (state.way) return { ...state.way, error: `The browser did not get past: ${state.step}` }
  const { name } = WAYS[state.ways[state.at]]
  // Somebody had to open it by hand.
  if (state.at && env.get(WHICH) !== String(state.at)) return { name, painter: 'nobody', steps: [], error: 'The browser did not open like that' }
  const way = { name, painter: painter(), steps: [] }
  browserWindow.maximize()
  const steps = stepsOf(state)
  let stage = null
  let isBlind = false
  for (const [at, [kind, run, one]] of steps.entries()) {
    // Where nobody gets to see the screen every other call would wait in vain, too.
    if (kind === 'calls' && isBlind) {
      way.steps.push({ name: one.name, error: 'Left out' })
      continue
    }
    await keep({ ...state, way, step: one.name })
    const work = async () => {
      stage ??= await openStage(browserWindow)
      await stage.say(`${words.part(state.at + 1, state.ways.length)}, ${at + 1}/${steps.length}: ${words[kind]}. ${words.leave}`)
      const found = await run(stage, one)
      await stage.clear()
      return found
    }
    try {
      way.steps.push(await inTime(work()))
    } catch ({ message, isLate }) {
      isBlind = kind === 'calls' && Boolean(isLate) && !way.steps.some(({ bits }) => bits)
      way.steps.push({ name: one.name, error: message })
      // Whatever this step still wants of its page ends with it, and the next one gets a page of its own.
      stage?.leave()
      stage = null
    }
  }
  stage?.leave()
  return way
}

async function goOn(state) {
  work(words.leave)
  navigator.wakeLock?.request('screen').catch(() => {})
  state.found.push(await goThrough(state))
  const at = state.at + 1
  if (at === state.ways.length) return finish(state)
  // Whatever stops it from now on takes only the rest.
  await write(state, 'It has not come to its end yet.')
  await keep({ ...state, at, way: null, step: null })
  work(words.again)
  await wait(1500)
  openAgain(at, state.ways[at])
}

/** One line of the file. */
function lineOf({ name, error, perSecond, lost, all, parts, card, isHelped, by, size, each, bits }) {
  const facts = error
    ? [error]
    : [
        `${perSecond} a second`,
        lost !== undefined && `${lost} % lost`,
        `processor ${all} % (${Object.entries(parts).map(([part, one]) => `${part} ${one}`).join(', ')})`,
        card !== null && `card ${card} %`,
        by && `decoded by the ${isHelped ? 'card' : 'processor'} (${by})`,
        size && `${size}, ${each} ms for each, ${bits} kbit/s`,
      ]
  return `   ${name}: ${facts.filter(Boolean).join(', ')}`
}

/** Writes the file with everything that was found until now. Gives back its words, and its name when it is there. */
async function write({ about, name, found: ways }, ...last) {
  const lines = [...about, ...ways.flatMap(({ name: way, painter: by, steps, error }) => ['', `Drawn ${way} (${by})`, ...steps.map(lineOf), ...(error ? [`   ${error}`] : [])])]
  const text = [...lines, ...last.flatMap(one => ['', one])].join('\n')
  return IOUtils.writeUTF8(fileOf(name).path, `${text}\n`).then(
    () => ({ name, text }),
    () => ({ name: '', text }),
  )
}

async function finish(state) {
  forgetWays()
  const written = await write(state)
  await keep(written)
  result(written)
}

const state = await read()
if (state?.text) result(state)
else if (!state && !env.get(SCREEN)) intro()
else {
  work(words.leave)
  // A browser that has only just opened still has other things to do.
  await wait(5000)
  if (state) goOn(state)
  else begin(true)
}
