/* How films and calls do on this computer. It plays, counts, opens the browser again with another way of drawing, and at the end writes all of that into one
 * file. The version for trials begins with this page (scripts/trial.mjs). */

import { copy, make } from '../make.mjs'
import { button, focusMain, row, tile } from '../recovery.mjs'
import { CALLS, call } from './calls.mjs'
import { describe, painter } from './computer.mjs'
import { draw, DRAWINGS } from './drawing.mjs'
import { FILMS, playFilm } from './films.mjs'
import { wait } from './measure.mjs'
import { openStage } from './stage.mjs'
import { language, words } from './words.mjs'

const { FileUtils } = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs')
const { dirsvc, prefs, startup } = Services
/** How far it is, so that it can go on after the browser has opened again: { about, hasCalls, at, isOnWay, found }, and in the end { name, text }. */
const STATE = 'custom.trial.state'

/** The ways in which the engine can draw. Each one counts from the next start on. */
const WAYS = [
  { name: 'as usual', settings: {} },
  { name: 'without the layers of the system', settings: { 'gfx.webrender.compositor': false } },
  { name: 'by the processor', settings: { 'gfx.webrender.software': true } },
]
const SETTINGS = [...new Set(WAYS.flatMap(({ settings }) => Object.keys(settings)))]

const $ = selector => document.querySelector(selector)
const [title, hint, bar, place, found] = ['h1', 'header p', 'progress', '#stage', '#found'].map($)
const panel = make('div', { className: 'panel' })
$('#below').append(panel)

document.documentElement.lang = language
document.title = words.name

const screenLeave = Cc['@mozilla.org/ospermissionrequest;1'].getService(Ci.nsIOSPermissionRequest)
function maySeeScreen() {
  const state = {}
  screenLeave.getScreenCapturePermissionState(state)
  return state.value === Ci.nsIOSPermissionRequest.PERMISSION_STATE_AUTHORIZED
}

function read() {
  try {
    return JSON.parse(prefs.getStringPref(STATE, 'null'))
  } catch {
    return null
  }
}

function keep(state) {
  if (state) prefs.setStringPref(STATE, JSON.stringify(state))
  else prefs.clearUserPref(STATE)
  prefs.savePrefFile(null)
}

/* ---- What it says */

function intro() {
  title.textContent = words.title
  hint.textContent = words.hint
  place.hidden = bar.hidden = found.hidden = true
  const begin = hasCalls => async () => {
    panel.replaceChildren(row(tile('hourglass'), words.title, words.leave))
    goOn({ about: await describe(), hasCalls, at: 0, found: [] })
  }
  panel.replaceChildren(
    ...(maySeeScreen()
      ? [row(tile('gauge'), words.ready, words.readyHint, button(words.begin, begin(true), { id: 'begin', className: 'primary' }))]
      : [row(tile('monitor', 'amber'), words.screen, words.screenHint, button(words.without, begin(false)), button(words.ask, () => screenLeave.maybeRequestScreenCapturePermission(), { className: 'primary' }))]),
  )
  focusMain()
}

function result({ name, text }) {
  title.textContent = name ? words.done : words.notKept
  hint.textContent = name ? words.doneHint(name) : words.notKeptHint
  place.hidden = bar.hidden = true
  found.hidden = false
  found.textContent = text
  const copied = button(words.copy, () => {
    copy(text)
    copied.textContent = words.copied
  }, { id: 'copy' })
  const file = name && fileOf(name)
  panel.replaceChildren(row(tile('circle-check', 'green'), words.name, '', button(words.anew, () => (keep(null), intro())), copied, name ? button(words.show, () => file.reveal(), { className: 'primary' }) : null))
}

/** On the desktop, except in a test. */
function fileOf(name) {
  const folder = prefs.getStringPref('custom.trial.folder', '')
  const file = folder ? new FileUtils.File(folder) : dirsvc.get('Desk', Ci.nsIFile)
  file.append(name)
  return file
}

/* ---- What it does */

/** Each step of one way: what it is called, and what it finds out. */
const stepsOf = ({ at, hasCalls }) => [
  ...FILMS.map(one => ['films', stage => playFilm(stage, one), one]),
  ...DRAWINGS.map(one => ['drawing', stage => draw(stage, one), one]),
  // How the window is drawn changes little about a call.
  ...(at || !hasCalls ? [] : CALLS.map(one => ['calls', stage => call(stage, one), one])),
]

async function goOn(state) {
  title.textContent = words.title
  hint.textContent = words.leave
  found.hidden = true
  const way = { name: WAYS[state.at].name, painter: painter(), steps: [] }
  // The browser has stopped on the way, so this way of drawing is nothing for this computer.
  if (state.isOnWay) way.error = 'The browser did not get to the end'
  else {
    state.isOnWay = true
    keep(state)
    place.hidden = bar.hidden = false
    const steps = stepsOf(state)
    bar.max = steps.length
    navigator.wakeLock?.request('screen').catch(() => {})
    const stage = await openStage(place)
    for (const [at, [kind, run, one]] of steps.entries()) {
      bar.value = at
      panel.replaceChildren(row(tile('gauge'), words[kind], words.part(state.at + 1, WAYS.length)))
      const name = one.name ?? `${one.form} ${one.size}`
      way.steps.push(await run(stage).catch(error => ({ name, error: error.message })))
      await stage.clear().catch(() => {})
    }
  }
  state.found.push(way)
  state.isOnWay = false
  state.at++
  for (const name of SETTINGS) prefs.clearUserPref(name)
  if (state.at === WAYS.length) return finish(state)

  for (const [name, value] of Object.entries(WAYS[state.at].settings)) prefs.setBoolPref(name, value)
  keep(state)
  place.hidden = bar.hidden = true
  panel.replaceChildren(row(tile('refresh-cw'), words.again, words.leave))
  await wait(1500)
  startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart)
}

const line = ({ name, error, perSecond, lost, all, parts, card, isHelped, by, size, each, bits }) =>
  `   ${name}: ${
    error ??
    [
      `${perSecond} a second`,
      lost === undefined ? null : `${lost} % lost`,
      `processor ${all} % (${Object.entries(parts).map(([part, one]) => `${part} ${one}`).join(', ')})`,
      card === null ? null : `card ${card} %`,
      by === undefined ? null : `${isHelped ? 'decoded by the card' : 'decoded by the processor'}, ${by}`,
      size === undefined ? null : `${size}, ${each} ms each, ${bits} kbit/s`,
    ]
      .filter(Boolean)
      .join(', ')
  }`

async function finish({ about, found: ways }) {
  const text = [...about, ...ways.flatMap(({ name, painter: by, steps, error }) => ['', `Drawn ${name} (${by})`, ...(error ? [`   ${error}`] : steps.map(line))])].join('\n')
  let name = `${Services.appinfo.name.toLowerCase()}-trial-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`
  await IOUtils.writeUTF8(fileOf(name).path, `${text}\n`).catch(() => (name = ''))
  keep({ name, text })
  result({ name, text })
}

const state = read()
if (!state) intro()
else if (state.text) result(state)
else {
  title.textContent = words.title
  hint.textContent = words.leave
  // A browser that has only just opened still has other things to do.
  await wait(5000)
  goOn(state)
}
