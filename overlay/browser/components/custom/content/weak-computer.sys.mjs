/* What is asked of a computer that can do little. Where no graphics card draws, the windows have no glass. Where the processor is an old one, films and
 * calls come in the forms that cost it least. All of this is only what is usual there: whatever somebody has chosen themselves counts more
 * (setting-look.mjs, setting-sites.mjs). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const { prefs, sysinfo } = Services
const usual = prefs.getDefaultBranch('')

/** 'auto', 'light' or 'all'. */
export const FILMS = 'custom.films'
export const CALLS = 'custom.calls'
/** That films have lost pictures here (FilmsChild), so that nobody has to see it a second time. */
const LOST = 'custom.films.lost'
const GLASS = 'custom.glass'
/** What the styles of our windows and of all pages ask for: (prefers-reduced-transparency). */
const LESS_GLASS = 'ui.prefersReducedTransparency'

/** Computers for tests are mostly both, so a test says by itself what it runs on: 'strong', 'slow' or 'old', or two of these. */
const isTest = !AppConstants.MOZ_REQUIRE_SIGNING || Services.env.exists('MOZ_MARIONETTE')
const said = () => (isTest ? prefs.getStringPref('custom.computer.test', '') : '')

/** Whether the processor does the work of a graphics card. The engine knows it as soon as the first window is there. */
const isSlow = () => (said() ? said().includes('slow') : /software/.test(Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).getFeatures().compositor))

/** Intel's processors since 2013 and those of AMD since 2015 can do more at once (AVX2), which decoding and drawing for calls lives on. One with two
 * cores or fewer has nothing left for the rest of the computer. All of Apple's own are strong enough. */
function isOld() {
  if (said()) return said().includes('old')
  if (!Services.appinfo.XPCOMABI.startsWith('x86')) return false
  return !sysinfo.getProperty('hasAVX2') || sysinfo.getProperty('cpucores') <= 2
}

const choice = name => prefs.getStringPref(name, 'auto')
const isLight = name => choice(name) === 'light' || (choice(name) === 'auto' && isOld())

/** Whether somebody should look if films lose pictures here. */
const isWatched = () => choice(FILMS) === 'auto' && isOld() && !prefs.getBoolPref(LOST, false)

const WATCHER = 'CustomFilms'
let isWatching = false

function watch() {
  if (isWatched() === isWatching) return
  isWatching = !isWatching
  if (isWatching) {
    ChromeUtils.registerWindowActor(WATCHER, {
      parent: { esModuleURI: 'resource://custom/actors/FilmsParent.sys.mjs' },
      child: { esModuleURI: 'resource://custom/actors/FilmsChild.sys.mjs', events: { playing: { capture: true } } },
      allFrames: true,
    })
  } else ChromeUtils.unregisterWindowActor(WATCHER)
}

/** Says it in the words of the engine. Without AV1 a site sends the next best form (VP9), and without that one H.264, which nearly every
 * graphics card since 2010 can decode by itself. In that form YouTube has pictures of 1080 lines at most. */
function settle() {
  const isLightFilm = isLight(FILMS)
  usual.setBoolPref('media.av1.enabled', !isLightFilm)
  const isSpared = choice(FILMS) === 'light' || (isLightFilm && prefs.getBoolPref(LOST, false))
  usual.setBoolPref('media.mediasource.vp9.enabled', !isSpared)
  // Without a graphics card that decodes H.264 the engine would send VP9 all the same (patches/films.patch).
  usual.setBoolPref('media.mediasource.vp9.spared', isSpared)
  // In calls the own picture is the expensive one: it has to be made in that form, and hardly any computer has something for that.
  const isLightCall = isLight(CALLS)
  usual.setBoolPref('media.webrtc.codec.video.av1.enabled', !isLightCall)
  usual.setBoolPref('media.peerconnection.video.vp9_enabled', !isLightCall)
  usual.setIntPref('media.webrtc.capture.max-short-side', isLightCall ? 720 : AppConstants.platform === 'macosx' ? 1080 : 0)
  watch()
}

/** Before the first window opens. */
export function sparePower() {
  settle()
  for (const name of [FILMS, CALLS, LOST]) prefs.addObserver(name, settle)
}

/** A film has lost many pictures. From now on they come in the form that costs least. */
export const spareFilms = () => prefs.setBoolPref(LOST, true)

let isAsked = false

/** Each window asks once the engine is there. Whoever wants glass all the same gets it. */
export function spareGlass() {
  if (isAsked) return
  isAsked = true
  if (!isSlow()) return
  usual.setBoolPref(GLASS, false)
  const less = () => (prefs.prefHasUserValue(GLASS) ? prefs.deleteBranch(LESS_GLASS) : usual.setIntPref(LESS_GLASS, 1))
  prefs.addObserver(GLASS, less)
  less()
}
