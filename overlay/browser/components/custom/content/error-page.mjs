/* The page that appears in the place of one that cannot be shown: a picture of what happened, one sentence about it, and
 * what helps, the most likely first. Which case it is stands in error-cases.mjs, the words in error-words.mjs, what is
 * known about the failure in error-facts.mjs, what can be pressed in error-actions.mjs, how it looks in error-draw.mjs, and
 * what the page does while it waits in error-wait.mjs. */

import { known } from './error-actions.mjs'
import { caseOf, CASES } from './error-cases.mjs'
import { mend, showHead, showHelp } from './error-draw.mjs'
import { ask, engine, failure, isTop, language, page, pause } from './error-facts.mjs'
import { stopWaiting, waitFor } from './error-wait.mjs'

/** So long the page waits for an answer before it says what helps, and so long no hand may have touched it before
 * something in it changes. */
const PATIENCE = 900
const QUIET = 1000

/** The case that is shown now. Another one takes its place when the page finds out more. */
let now

let touched = -Infinity
for (const touch of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(touch, () => (touched = performance.now()), { passive: true })

/** Finds out what can be offered here. Every answer counts as soon as it is there. */
function askWhatHelps(id) {
  const learn = async (name, question) => (known[name] = (await question) ?? known[name])
  const mayBeMeant = isTop && CASES[id].main.includes('meant')
  return Promise.all([learn('offers', ask('offers')), learn('search', ask('searching')), mayBeMeant && learn('meant', ask('meant'))])
}

/** Right after the start of the browser, or on a busy computer, answers can take longer than anybody wants to look at half a
 * page. What they bring is put in afterwards, but not under somebody's hand. */
async function addLater(id, answers) {
  const before = JSON.stringify(known)
  await answers
  while (performance.now() - touched < QUIET) await pause(QUIET / 5)
  if (now === id && JSON.stringify(known) !== before) showHelp(id)
}

async function become(id) {
  now = id
  stopWaiting()
  showHead(id)
  const answers = askWhatHelps(id)
  const isLate = await Promise.race([answers.then(() => false), pause(PATIENCE).then(() => true)])
  if (now !== id) return
  showHelp(id)
  const { waits } = CASES[id]
  // A page can have many parts from elsewhere that nobody sees. None of them may bother its site again and again.
  if (waits && (isTop || waits !== 'site')) waitFor(waits, () => become('canSend'))
  if (isLate) addLater(id, answers)
}

/** Whether the internet is there decides whose fault it is, and that is what people want to know first. */
async function checkInternet() {
  if (!isTop || CASES[now].way?.[0] !== 'site' || failure.near) return
  const found = await ask('internet')
  const stop = document.getElementById('internet')
  if (found === 'gone') await become('cutOff')
  else if (stop && found === 'works') mend(stop)
  else if (stop) stop.querySelector('.state').textContent = ''
}

/** Firefox knows whether somebody changed how safe connections are made, but only on request. */
function askAboutSafety() {
  engine('AddMessageListener', 'HasChangedCertPrefs', ({ data }) => {
    if (!data.hasChangedCertPrefs) return
    known.safetyWasChanged = true
    become(now)
  })
  engine('SendAsyncMessage', 'GetChangedCertPrefs')
}

/** Many antivirus programs open safe connections to look inside, and are not known to the engine. It can find out at a
 * place of its own whether there is one, and then it opens the page again. */
function lookForListeners() {
  if (!isTop || !engine('GetBoolPref', 'security.certerrors.mitm.priming.enabled', false)) return
  if (failure.code === 'SEC_ERROR_UNKNOWN_ISSUER') engine('SendAsyncMessage', 'Browser:PrimeMitm')
  // It trusted the certificates of the computer because of this program, and that did not help.
  if (failure.code === 'MOZILLA_PKIX_ERROR_MITM_DETECTED' && engine('GetBoolPref', 'security.enterprise_roots.auto-enabled', false)) engine('SendAsyncMessage', 'Browser:ResetEnterpriseRootsPref')
}

document.documentElement.lang = language
document.documentElement.toggleAttribute('framed', !isTop)

try {
  await become(caseOf(failure))
} catch (error) {
  // Better a page with few words than one with none.
  console.error(error)
  await become('other')
}
checkInternet()
if (page === 'certerror') lookForListeners()
if (now === 'weak' || now === 'noAgreement') askAboutSafety()

// Whoever drives the browser from outside waits for this.
document.dispatchEvent(new CustomEvent('AboutNetErrorLoad', { bubbles: true }))
