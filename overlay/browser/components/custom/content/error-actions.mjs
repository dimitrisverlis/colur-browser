/* What can be pressed on a page for a failure, and when. The words for each of these are in error-words.mjs under the same
 * name. What needs the browser is only offered when the browser says that it can (actors/ErrorParent.sys.mjs). */

import { ask, engine, failure, isTop, page, pause, url } from './error-facts.mjs'

/** What the page finds out while it is there already: what the browser offers, where one would search and for what, what
 * the address was probably meant to be, and whether somebody changed how the browser makes safe connections. */
export const known = { offers: {}, search: null, meant: null, safetyWasChanged: false }

const isWeb = /^https?:$/.test(url?.protocol)
const changed = change => Object.assign(new URL(url), change).href

/** Asks for the page once more. This one goes away as soon as there is an answer. When none comes, or when somebody stopped
 * it, it can be tried again after a while. */
function retry() {
  // Inside another page only this part is asked for again.
  if (isTop && page === 'neterror') engine('SendAsyncMessage', 'Browser:EnableOnlineMode')
  else location.reload()
  return pause(10_000)
}

/** Goes back, or home when there is nothing to go back to. From a dangerous page Firefox always leads home, and it goes by
 * the name of the button. */
const leave = page === 'blocked' ? { id: 'goBackButton' } : { press: () => engine('SendAsyncMessage', /^(neterror|certerror)$/.test(page) ? 'Browser:SSLErrorGoBack' : 'goBack') }

const deed = (picture, name, more) => ({ picture, can: () => Boolean(known.offers.can?.includes(name)), press: () => ask(name), ...more })
const link = (picture, can, change, more) => ({
  picture,
  can: () => Boolean(isWeb && can()),
  get href() {
    return changed(change)
  },
  ...more,
})
const always = () => true

/** Each has a `picture`, and either an `href` or what a `press` does. As long as that takes, it cannot be pressed again, and
 * with `isTry` the page says that it is trying. */
export const ACTIONS = {
  retry: { picture: 'rotate-cw', isTry: true, press: retry },
  resend: { picture: 'send', isTry: true, press: retry },
  back: { picture: 'arrow-left', can: () => isTop, ...leave },
  leave: { picture: 'log-out', can: () => isTop || page === 'blocked', ...leave },

  front: link('house', () => url.pathname + url.search !== '/', { pathname: '/', search: '', hash: '' }),
  newPage: link('square-arrow-out-up-right', always, {}, { target: '_blank' }),
  safely: link('lock', always, { protocol: 'https:' }),
  plainly: link('lock-open', () => failure.near, { protocol: 'http:' }),
  withoutPort: link('globe', () => url.port && !failure.near, { port: '' }),
  oldCopy: {
    picture: 'history',
    // Nobody wants to see how a mistyped address was before.
    can: () => isWeb && isTop && !failure.near && !known.meant,
    // What stands behind the question mark stays away, because it can be about the person.
    get href() {
      return `https://web.archive.org/web/${changed({ search: '', hash: '' })}`
    },
  },

  search: { picture: 'search', can: () => Boolean(known.search), press: () => ask('search') },
  edit: deed('pencil', 'edit'),
  network: deed('wifi', 'network'),
  clock: deed('clock-alert', 'clock'),
  checkClock: deed('clock-alert', 'clock'),
  proxy: deed('settings', 'proxy'),
  folder: deed('folder-open', 'folder'),
  addons: deed('puzzle', 'addons', { tone: 'red' }),
  forget: deed('cookie', 'forget', { tone: 'red', isTry: true }),
  safeOnly: deed('settings', 'safeOnly'),

  portal: { picture: 'wifi', press: () => engine('SendAsyncMessage', 'Browser:OpenCaptivePortalPage') },
  restoreSafety: { picture: 'shield', can: () => known.safetyWasChanged, press: () => engine('SendAsyncMessage', 'Browser:ResetSSLPreferences') },
  usualLookup: { picture: 'globe', isTry: true, can: () => failure.lookup === 'unknown', press: () => engine('SendQuery', 'Browser:AddTRRExcludedDomain').then(retry) },
  openUnsafe: { picture: 'lock-open', tone: 'amber', can: () => isTop, isRisky: true, press: () => document.reloadWithHttpsOnlyException() },
}

/** Advice that is only good for some computers. */
const CONDITIONS = { macAllows: () => Boolean(engine('ShowOSXLocalNetworkPermissionWarning')) }

export const isPossible = id => (id === 'meant' ? Boolean(known.meant) : ((ACTIONS[id]?.can ?? CONDITIONS[id])?.() ?? true))

/* ---- Going on in spite of a warning */

/** Firefox remembers for ever that somebody went on. Here that is so only for the own devices, which would ask each time. A
 * site on the internet that shows a wrong certificate again tomorrow should be a warning again. */
export const isForGood = page === 'certerror' && Boolean(failure.near) && !engine('IsWindowPrivate') && engine('GetBoolPref', 'security.certerrors.permanentOverride', true)

export async function goOnAnyway() {
  await document.addCertException(!isForGood)
  location.reload()
}

/** A page can lay a window over this one, to steal a press in the moment in which it goes away. So what is risky can only
 * be pressed once it was there to be seen for a while. `box` is what has to be unfolded first. */
export function guard(button, box) {
  let turn = 0
  const hold = () => {
    turn += 1
    button.disabled = true
  }
  const release = async () => {
    hold()
    if (box?.open === false || !document.hasFocus()) return
    const mine = turn
    // Only what was really painted was seen.
    for (let frame = 0; frame < 10; frame++) await new Promise(requestAnimationFrame)
    await pause(engine('GetIntPref', 'security.dialog_enable_delay', 1000) ?? 1000)
    if (mine === turn) button.disabled = false
  }
  box?.addEventListener('toggle', release)
  window.addEventListener('focus', release)
  window.addEventListener('blur', hold)
  release()
}
