/* The small window of a video: our words, what it shows of the time, and when its controls leave the picture. All
 * else is done by the engine's player.js, which has run before this. */

import { followFrame } from './frame.mjs'

const WORDS = {
  el: {
    video: 'Βίντεο',
    back: 'Πίσω στη σελίδα',
    close: 'Κλείσιμο',
    play: 'Έναρξη',
    pause: 'Παύση',
    tenBack: '10 δευτερόλεπτα πίσω',
    tenForward: '10 δευτερόλεπτα μπροστά',
    place: 'Σημείο',
    of: (now, all) => `${now} από ${all}`,
    live: 'Ζωντανά',
    mute: 'Χωρίς ήχο',
    unmute: 'Με ήχο',
    volume: 'Ένταση ήχου',
    subtitles: 'Υπότιτλοι',
    sizes: 'Μέγεθος υποτίτλων',
    small: 'Μικροί',
    medium: 'Κανονικοί',
    large: 'Μεγάλοι',
    letters: 'Αα',
    whole: 'Όλη η οθόνη',
    notWhole: 'Μικρότερο',
  },
  en: {
    video: 'Video',
    back: 'Back to the page',
    close: 'Close',
    play: 'Play',
    pause: 'Pause',
    tenBack: '10 seconds back',
    tenForward: '10 seconds forward',
    place: 'Position',
    of: (now, all) => `${now} of ${all}`,
    live: 'Live',
    mute: 'No sound',
    unmute: 'With sound',
    volume: 'Volume',
    subtitles: 'Subtitles',
    sizes: 'Size of the subtitles',
    small: 'Small',
    medium: 'Normal',
    large: 'Large',
    letters: 'Aa',
    whole: 'Whole screen',
    notWhole: 'Smaller',
  },
}

/** So long after the last movement of the mouse the controls leave the picture, and a little later at the beginning.
 * Whoever goes from button to button with the keyboard needs more time to see where they are. */
const REST = 2500
const KEYS_REST = 10_000
const LATER = 500
/** When the controls are seen, as in film-window.css. */
const SEEN = ':is(:hover, :has(:focus-visible), [showing]):not([resting]), [donthide]'
/** The first time the window opens a little away from the corner of the screen. */
const MARGIN = 16

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AppConstants: 'resource://gre/modules/AppConstants.sys.mjs',
  PictureInPicture: 'resource://gre/modules/PictureInPicture.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const { prefs } = Services
const text = WORDS[Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en']
const root = document.documentElement
const byId = id => document.getElementById(id)
const controls = byId('controls')

/* ---- Words */

function call(element, name) {
  element.ariaLabel = name
  element.title = name
}

const NAMES = { unpip: 'back', seekBackward: 'tenBack', seekForward: 'tenForward', 'audio-scrubber': 'volume', 'closed-caption': 'subtitles' }
for (const [id, name] of Object.entries(NAMES)) call(byId(id), text[name])
for (const id of ['small', 'medium', 'large']) {
  byId(id).ariaLabel = text[id]
  byId(id).parentElement.title = text[id]
  byId(id).nextElementSibling.textContent = text.letters
}
byId('scrubber').ariaLabel = text.place
byId('settings').ariaLabel = text.subtitles
document.querySelector('.font-size-selection').ariaLabel = text.sizes
byId('subtitles-toggle-label').textContent = text.subtitles
byId('live').textContent = text.live
document.querySelector('#unpip > span').textContent = text.back

/* player.js names the buttons that change through the translations of the engine. Ours answer in their place. */
const CHANGING = {
  'pictureinpicture-close-btn': 'close',
  'pictureinpicture-play-btn': 'play',
  'pictureinpicture-pause-btn': 'pause',
  'pictureinpicture-mute-btn': 'mute',
  'pictureinpicture-unmute-btn': 'unmute',
  'pictureinpicture-fullscreen-btn2': 'whole',
  'pictureinpicture-exit-fullscreen-btn2': 'notWhole',
}
Object.defineProperty(document, 'l10n', { value: { setAttributes: (element, id) => call(element, text[CHANGING[id]]) } })

/* ---- The time stands at the two ends of the line */

const { setTimestamp, setupPlayer } = window
window.setTimestamp = time => {
  setTimestamp(time)
  const [now = '', all = ''] = time?.split(' / ') ?? []
  byId('position').textContent = now
  byId('length').textContent = all
  byId('scrubber').setAttribute('aria-valuetext', text.of(now, all))
}

for (const name of ['setVolume', 'setIsMutedState']) {
  const set = window[name]
  window[name] = value => {
    set(value)
    const sound = byId('audio-scrubber')
    sound.setAttribute('aria-valuetext', `${Math.round(sound.valueAsNumber * 100)}%`)
  }
}

/* ---- The window is called like the page it belongs to */

window.setupPlayer = (...how) => {
  const player = setupPlayer(...how)
  // The engine writes down whose window this is once it has the player.
  setTimeout(() => {
    const page = lazy.PictureInPicture.weakWinToBrowser.get(window)
    if (!page) return
    const follow = () => (document.title = page.contentTitle || text.video)
    page.addEventListener('pagetitlechanged', follow)
    window.addEventListener('unload', () => page.removeEventListener('pagetitlechanged', follow), { once: true })
    follow()
  })
  return player
}

/* ---- The controls leave the picture, also while the mouse lies on it, after the keyboard was used and when the film stopped */

let resting
function stir() {
  clearTimeout(resting)
  rest(false)
  resting = setTimeout(() => (controls.querySelector('.control-item:hover') ? stir() : rest(true)), controls.querySelector(':focus-visible') ? KEYS_REST : REST)
}

function rest(is) {
  if (controls.hasAttribute('resting') === is) return
  controls.toggleAttribute('resting', is)
  makeRoom()
}

/** Subtitles make room for the bar as long as it is seen. */
function makeRoom() {
  const isSeen = controls.matches(SEEN)
  Player.actor?.sendAsyncMessage(`PictureInPicture:${isSeen ? 'Show' : 'Hide'}VideoControls`, {
    isFullscreen: Player.isFullscreen,
    isVideoControlsShowing: isSeen,
    playerBottomControlsDOMRect: byId('controls-bottom').getBoundingClientRect(),
    isScrubberShowing: true,
  })
}
// The engine asks for the same, but does not know that they also leave under a mouse that lies still.
Player.showVideoControls = Player.hideVideoControls = makeRoom
window.addEventListener('MozDOMFullscreen:Exited', makeRoom)

for (const type of ['mousemove', 'focusin']) controls.addEventListener(type, stir)
window.addEventListener('keydown', stir, true)
setTimeout(stir, LATER)

// Many people press everything twice. The second press would take back what the first one did.
window.addEventListener('click', event => event.detail > 1 && event.target.matches('#playpause, #audio, #closed-caption, #fullscreen') && event.stopImmediatePropagation(), true)

/* ---- What the person chose for the whole browser, and what belongs to the computer */

const opaque = matchMedia('(prefers-reduced-transparency), (prefers-contrast)')
const mark = () => {
  root.toggleAttribute('easy', prefs.getBoolPref('custom.easy', false))
  root.toggleAttribute('solid', opaque.matches || !prefs.getBoolPref('custom.glass', true))
}
mark()
prefs.addObserver('custom.', mark)
opaque.addEventListener('change', mark)
window.addEventListener('unload', () => prefs.removeObserver('custom.', mark), { once: true })
root.toggleAttribute('private', lazy.PrivateBrowsingUtils.isWindowPrivate(window))
followFrame()

if (lazy.AppConstants.platform === 'macosx') {
  root.toggleAttribute('mac', true)
  for (const key of document.querySelectorAll('.back')) key.setAttribute('modifiers', 'accel,alt,shift')
}

if (!Services.xulStore.hasValue(location.href, 'picture-in-picture', 'left')) window.moveBy(-MARGIN, -MARGIN)
