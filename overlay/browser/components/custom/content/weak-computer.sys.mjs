/* What is asked of a computer that can do little. Where no graphics card draws, the windows have no glass. Where the processor is an old one, films and
 * calls come in the forms that cost it least. All of this is only what is usual there: whatever somebody has chosen themselves counts more
 * (setting-look.mjs, setting-sites.mjs). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const { obs, prefs, sysinfo } = Services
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

/** What draws the windows, in the words of the engine: 'none' as long as nothing has been drawn. */
const painter = () => Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).getFeatures().compositor
const KNOWS_PAINTER = 'compositor:created'
/** Whether the processor does the work of a graphics card. */
const isSlow = () => (said() ? said().includes('slow') : /software/.test(painter()))

/** How many cores the processor has. The engine has to look for that, so it is not known at the very start. */
let cores = Infinity

/** Intel's processors since 2013 and those of AMD since 2015 can do more at once (AVX2), which decoding and drawing for calls lives on. One with two
 * cores or fewer has nothing left for the rest of the computer. All of Apple's own are strong enough. */
function isOld() {
  if (said()) return said().includes('old')
  if (!Services.appinfo.XPCOMABI.startsWith('x86')) return false
  return !sysinfo.getProperty('hasAVX2') || cores <= 2
}

const choice = name => prefs.getStringPref(name, 'auto')
const isLight = name => choice(name) === 'light' || (choice(name) === 'auto' && isOld())

/** Whether films can lose pictures here. A Mac with a processor of Intel's can have any card, also one with which macOS does not get on any more. */
const mayLose = () => isOld() || isSlow() || (!said() && AppConstants.platform === 'macosx' && Services.appinfo.XPCOMABI.startsWith('x86'))
/** Whether somebody should look. */
const isWatched = () => choice(FILMS) === 'auto' && mayLose() && !prefs.getBoolPref(LOST, false)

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
  const hasLost = choice(FILMS) === 'auto' && prefs.getBoolPref(LOST, false)
  usual.setBoolPref('media.av1.enabled', !isLight(FILMS) && !hasLost)
  const isSpared = choice(FILMS) === 'light' || hasLost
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

/** The pages behind the arrows stay ready, so that somebody is there again at once. The engine keeps up to eight of them for half an hour, at most three for one
 * page, and does so on every computer, because it counts four megabytes for each (nsSHistory.cpp). Today each takes fifty, or two hundred. Hardly anybody goes back
 * further than one or two, and an older one is loaded again. They stay as long as in Chrome. */
const [BEHIND, FOR_SECONDS] = ['browser.sessionhistory.max_total_viewers', 'browser.sessionhistory.contentViewerTimeout']
function keepFewerBehind() {
  const gigabytes = sysinfo.getProperty('memsize') / 2 ** 30
  usual.setIntPref(BEHIND, gigabytes < 12 ? 2 : gigabytes < 24 ? 3 : 4)
  usual.setIntPref(FOR_SECONDS, 600)
}

/** Before the first window opens. */
export function sparePower() {
  keepFewerBehind()
  settle()
  for (const name of [FILMS, CALLS, LOST]) prefs.addObserver(name, settle)
}

/** Once the first window has had its time. */
export async function countCores() {
  const { cores: count } = await sysinfo.processInfo
  if (count > 0) cores = count
  settle()
}

/** A film has lost many pictures. From now on they come in the form that costs least. */
export const spareFilms = () => prefs.setBoolPref(LOST, true)

let isAsked = false

/** Each window asks. When the first one does, the engine does not know yet who will draw it. Whoever wants glass all the same gets it. */
export function spareGlass() {
  if (isAsked) return
  isAsked = true
  if (said() || painter() !== 'none') return withoutGlass()
  const hear = () => {
    obs.removeObserver(hear, KNOWS_PAINTER)
    withoutGlass()
  }
  obs.addObserver(hear, KNOWS_PAINTER)
}

function withoutGlass() {
  if (!isSlow()) return
  usual.setBoolPref(GLASS, false)
  const less = () => (prefs.prefHasUserValue(GLASS) ? prefs.deleteBranch(LESS_GLASS) : usual.setIntPref(LESS_GLASS, 1))
  prefs.addObserver(GLASS, less)
  less()
}
