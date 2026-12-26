/* The voices of the computer. The one that somebody likes is kept for each language, and how fast it speaks for all of
 * them, under the names that Firefox gave these settings (narrate.*). */

import { head, openList, part } from './list.mjs'
import { language } from './texts.mjs'

const WORDS = {
  el: { voice: 'Φωνή', pressToo: 'Πατήστε σε μια πρόταση, και η ανάγνωση συνεχίζει από εκεί' },
  en: { voice: 'Voice', pressToo: 'Press a sentence, and the reading goes on from there' },
}
export const words = WORDS[language]

const { prefs } = Services
const VOICE = 'narrate.voice'
const SPEED = 'narrate.rate'

/** The first time they arrive a moment later. */
async function allVoices() {
  const known = speechSynthesis.getVoices()
  if (known.length) return known
  await new Promise(resolve => {
    speechSynthesis.addEventListener('voiceschanged', resolve, { once: true })
    setTimeout(resolve, 2000)
  })
  return speechSynthesis.getVoices()
}

/** «Microsoft Stefanos - Greek (Greece)» is Stefanos. */
export const nameOf = ({ name }) => name.replace(/^Microsoft | Desktop\b| - .*$/g, '')

/** The voices that speak this language. Windows has some of them twice, once for older programs. */
export async function voicesFor(tongue) {
  const fitting = (await allVoices()).filter(({ lang }) => lang.toLowerCase().split('-')[0] === tongue)
  const first = new Map()
  for (const voice of fitting.toSorted((a, b) => /Desktop/.test(a.name) - /Desktop/.test(b.name))) {
    const name = `${nameOf(voice)} ${voice.lang}`
    if (!first.has(name)) first.set(name, voice)
  }
  return [...first.values()]
}

/** Which voice was chosen for each language: { el: 'urn:…' }. */
function chosen() {
  try {
    return JSON.parse(prefs.getStringPref(VOICE))
  } catch {
    return {}
  }
}

/** The voice that somebody chose for this language, or the usual one of the computer. */
export const voiceOf = (tongue, voices) => voices.find(({ voiceURI }) => voiceURI === chosen()[tongue]) ?? voices.find(({ default: isUsual }) => isUsual) ?? voices[0]

export const chooseFor = (tongue, voiceURI) => prefs.setStringPref(VOICE, JSON.stringify({ ...chosen(), [tongue]: voiceURI }))

/** A list of them over the button that was pressed. */
export function chooseVoice(event, { tongue, voices, now }, change) {
  const country = ({ lang }) => new Intl.DisplayNames(language, { type: 'region' }).of(new Intl.Locale(lang).maximize().region)
  const many = new Set(voices.map(({ lang }) => lang)).size > 1
  const lines = voices.map(voice => ({
    icon: voice === now ? 'check' : 'user-round',
    words: many ? `${nameOf(voice)} (${country(voice)})` : nameOf(voice),
    checked: voice === now,
    press() {
      chooseFor(tongue, voice.voiceURI)
      change(voice)
    },
  }))
  openList(event, [part({ id: 'voices', head: head({ title: words.voice }), lines })])
}

/* ---- Firefox counts from -100, half as fast, over 0 to 100, twice as fast. */

export const SPEEDS = [0.7, 0.85, 1, 1.2, 1.5, 1.8]
const toRate = speed => Math.round((speed < 1 ? 1 - 1 / speed : speed - 1) * 100)

export function speed() {
  const rate = prefs.getIntPref(SPEED, 0)
  return rate < 0 ? 1 / (1 - rate / 100) : 1 + rate / 100
}

export const setSpeed = value => prefs.setIntPref(SPEED, toRate(value))

/** The next faster one, and after the fastest the slowest. */
export function nextSpeed() {
  const now = speed()
  setSpeed(SPEEDS.find(one => one > now + 0.02) ?? SPEEDS[0])
}
