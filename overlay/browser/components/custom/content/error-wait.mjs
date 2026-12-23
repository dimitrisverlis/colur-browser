/* What a page for a failure does while it waits: it asks again and again whether the way is free, less and less often, and
 * opens the page by itself as soon as it can. Nobody has to press anything. */

import { answered, say, setOut } from './error-draw.mjs'
import { ask, engine, isPlain, isTop, pause } from './error-facts.mjs'

/** The seconds between two questions. A site that has trouble should not get more of it from us. */
const PAUSES = { internet: [2, 3, 5, 5, 10, 10, 15, 30], site: [5, 10, 20, 30, 60, 120, 300] }

/** What is asked for (actors/ErrorParent.sys.mjs), and what is said when the answer is yes. A site that does not exist will
 * never answer, so whoever waits for the internet asks for that. */
const QUESTIONS = { internet: ['isBack', 'back'], site: ['answers', 'answered'] }

/** So long the little point on the way needs, and so long somebody needs to read that it worked. */
const ON_THE_WAY = 900
const TO_READ = 700

let waiting = new AbortController()

export const stopWaiting = () => waiting.abort()

/** Opens the page again, and tells whether that was possible. */
const open = () => (isTop ? ask('open') : location.reload())

/** `what` is the internet, a site, the clock of the computer, or the page of a network where somebody has to sign in.
 * `offerToSend` is for what must not be sent a second time by itself. */
export function waitFor(what, offerToSend) {
  stopWaiting()
  waiting = new AbortController()
  const { signal } = waiting
  say(what === 'site' && !isPlain ? 'sent' : what)
  if (what === 'clock') waitForClock(signal)
  else if (what === 'portal') waitForPortal()
  else askAgain(what, offerToSend, signal)
}

async function askAgain(what, offerToSend, signal) {
  const [question, good] = QUESTIONS[what]
  let turn = 0
  let wake
  const hurry = () => {
    turn = 0
    wake()
  }
  window.addEventListener('online', hurry, { signal })
  document.addEventListener('visibilitychange', () => document.hidden || hurry(), { signal })
  for (;;) {
    await new Promise(resolve => {
      wake = resolve
      // While nobody looks at it, only the connection that comes back is a reason to go on.
      setTimeout(() => document.hidden || resolve(), (PAUSES[what][turn++] ?? PAUSES[what].at(-1)) * 1000)
    })
    if (signal.aborted) return
    const arrive = setOut()
    const [isThere] = await Promise.all([ask(question), pause(ON_THE_WAY)])
    arrive()
    if (signal.aborted) return
    if (isThere) break
  }
  if (!isPlain) return offerToSend()
  answered()
  say(good, true)
  await pause(TO_READ)
  if ((await open()) === false) waitFor(what)
}

/** The part of Firefox that hears of the sign-in only begins to listen when it gets a message from here, whatever is in it. */
function waitForPortal() {
  engine('AddMessageListener', 'AboutNetErrorCaptivePortalFreed', open)
  engine('SendAsyncMessage', 'GetChangedCertPrefs')
}

/** The clock jumps when somebody sets it right. Another clock in here only counts how long the page has been open. */
function waitForClock(signal) {
  const apart = () => Date.now() - performance.now()
  const first = apart()
  const watch = setInterval(() => Math.abs(apart() - first) > 60_000 && open(), 1000)
  signal.addEventListener('abort', () => clearInterval(watch))
}
