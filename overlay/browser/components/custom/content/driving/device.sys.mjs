/* Another size, language, time or place for a page, as an extension wants it (Emulation in Chrome's protocol), and the little that can be said
 * about its speed (Performance, Audits). The engine can do most of this for one tab alone, because its own developer tools need it too.
 * Whatever it cannot do is refused.
 *
 * Nearly every page of a tab gets a new BrowsingContext, and most of this is lost with the old one. So it is written down here, and the next
 * one gets it before its first script. At the end everything is as it was, also when the tab has gone to another window meanwhile. */

import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { INVALID, check, refuse } from './errors.sys.mjs'
import { now } from './ids.sys.mjs'

/** What a BrowsingContext has a name for, with the value that changes nothing. */
const USUAL = {
  allowJavascript: true,
  customPlatform: '',
  customUserAgent: '',
  forcedColorsOverride: 'none',
  inRDMPane: false,
  languageOverride: '',
  mediumOverride: '',
  prefersColorSchemeOverride: 'none',
  prefersReducedMotionOverride: 'none',
  timezoneOverride: '',
  touchEventsOverride: 'none',
}
/** And what it has functions for. They come after the others, because some of them count only on a phone (inRDMPane). */
const FUNCTIONS = {
  orientation: (top, how) => (how ? top.setOrientationOverride(...how) : top.resetOrientationOverride()),
  screen: (top, size) => (size ? top.setScreenAreaOverride(...size) : top.resetScreenAreaOverride()),
  // As in Chrome a page that is zoomed reads both in one number.
  sharpness: (top, points, window) => void (top.overrideDPPX = points ? points * zoomOf(top, window) : 0),
  touchPoints: (top, most) => top.setRDMPaneMaxTouchPoints(most ?? 0),
}

const LARGEST = 10_000_000
const ORIENTATIONS = {
  landscapePrimary: 'landscape-primary',
  landscapeSecondary: 'landscape-secondary',
  portraitPrimary: 'portrait-primary',
  portraitSecondary: 'portrait-secondary',
}

/** What a page can ask about the person in front of it, and which answers the engine can put in the place of the true one. */
const FEATURES = {
  'forced-colors': ['forcedColorsOverride', ['active']],
  'prefers-color-scheme': ['prefersColorSchemeOverride', ['dark', 'light']],
  'prefers-reduced-motion': ['prefersReducedMotionOverride', ['reduce', 'no-preference']],
}
/** Chrome can do these as well. */
const MISSING_FEATURES = ['color-gamut', 'inverted-colors', 'prefers-contrast', 'prefers-reduced-data', 'prefers-reduced-transparency']
/** Whoever says this wants nothing special, and the page stays as it is for the person. Playwright always names every feature that it knows. */
const NOTHING_SPECIAL = ['', 'none', 'no-preference']

/** How much larger than usual a page is. The engine reckons in whole parts of a pixel, 60 for each, so a page has not quite the zoom that
 * somebody has chosen (nsDeviceContext.cpp). */
export function zoomOf({ fullZoom }, { devicePixelRatio }) {
  const parts = Math.round(60 / devicePixelRatio)
  return parts / Math.max(1, Math.round(parts / fullZoom))
}

/** The same as check(), for what stands inside of a parameter. */
function checkIn(name, what, wanted) {
  const named = all => Object.fromEntries(Object.entries(all ?? {}).map(([key, value]) => [`${name}.${key}`, value]))
  check(named(what), named(wanted))
}
const isUpTo = (number, most) => number >= 0 && number <= most

function orientationOf(how) {
  checkIn('screenOrientation', how, { angle: 'number', type: 'string' })
  const { angle, type } = how
  if (!Object.hasOwn(ORIENTATIONS, type)) refuse('Invalid screen orientation type value', INVALID)
  if (!isUpTo(angle, 359)) refuse('Screen orientation angle must be non-negative, less than 360', INVALID)
  return [ORIENTATIONS[type], angle]
}

/** The engine knows an offset only with GMT in front of it, and passes over a name that it does not know without a word. */
function zoneOf(name) {
  const [, sign, hours, minutes = '00'] = /^(?:GMT|UTC)?([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(name) ?? []
  if (sign) return `GMT${sign}${hours.padStart(2, '0')}:${minutes}`
  try {
    const { timeZone } = new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions()
    // The capital letters have to be right. Some names stand for another one, and there only the first letters can be compared.
    const isSame = timeZone.toLowerCase() === name.toLowerCase()
    if (isSame ? timeZone === name : /^[A-Z]/.test(name) && !/\/[a-z]/.test(name)) return name
  } catch {}
  return refuse('Invalid timezone id', INVALID)
}

export default class Device {
  /** Everything that somebody has wanted so far, by its name in USUAL or FUNCTIONS. */
  #wanted = new Map()
  #size = null
  /** The <browser> that has another size now. A tab gets a new one when it goes to another window. */
  #sized = null
  #languages = { accepted: '', locale: '' }
  /** When the page was a phone for the last time. */
  #phoneUntil = 0

  /** For pictures (pictures.sys.mjs): how many points each pixel of the window has, or 0 for those of the screen. */
  sharpness = 0
  /** And what lies under a page without a colour of its own, or null. */
  background = null

  constructor(session) {
    this.session = session
    Services.obs.addObserver(this, 'browsing-context-attached')
  }

  end() {
    Services.obs.removeObserver(this, 'browsing-context-attached')
    this.#resize(null)
    if (!this.#wanted.size) return
    this.#set(Object.fromEntries([...this.#wanted.keys()].map(name => [name, USUAL[name]])))
    // A page that comes back out of the memory would still have it.
    this.session.top?.sessionHistory?.evictAllDocumentViewers()
  }

  observe(context, topic, why) {
    if (context.parent) return
    const { browserId } = this.session
    if (why === 'replace' && context.browserId === browserId) this.#give(context)
    // A window that the page opens takes this over from it, and nobody would ever change it back.
    const isOpened = context.opener?.top.browserId === browserId
    if (isOpened && this.#wanted.get('allowJavascript') === false) context.allowJavascript = true
  }

  /* ---- For this page and all that come after it */

  #set(changes) {
    for (const [name, value] of Object.entries(changes)) this.#wanted.set(name, value)
    const { browser, top } = this.session
    if (!top) return
    // On a phone the zoom of the person does not count. The engine keeps it until this is over.
    if (changes.inRDMPane) browser.enterResponsiveMode()
    if (changes.inRDMPane === false && top.inRDMPane) {
      this.#phoneUntil = Date.now()
      browser.leaveResponsiveMode()
    }
    this.#give(top)
  }
  #give(top) {
    // A new context does not belong to any window for a moment, but the page stays in the one where it was.
    const window = (this.session.browser ?? this.#sized)?.documentGlobal
    for (const [name, value] of this.#wanted) if (name in USUAL && top[name] !== value) top[name] = value
    for (const [name, value] of this.#wanted) FUNCTIONS[name]?.(top, value, window)
  }

  /** The page stands at the upper left of its place in the window, and the rest of that place stays empty. 0 is as large as the place. */
  #resize(size) {
    this.#size = size
    const { browser } = this.session
    if (this.#sized && (!size || this.#sized !== browser)) this.#leave(this.#sized)
    if (!size || !browser) return
    if (this.#sized !== browser) for (const [type, listener] of this.#listeners) browser.addEventListener(type, listener)
    this.#sized = browser
    this.#fit(browser, size)
  }
  #leave(browser) {
    this.#sized = null
    for (const [type, listener] of this.#listeners) browser.removeEventListener(type, listener)
    this.#fit(browser, [0, 0])
  }
  #fit(browser, [width, height]) {
    const { ownerDocument, parentElement: place } = browser
    const isOther = Boolean(width || height)
    const long = one => (one ? `${one}px` : isOther ? '100%' : '')
    // In the flow a larger page would make the small window around it larger too (pages.mjs).
    Object.assign(browser.style, { height: long(height), position: isOther ? 'absolute' : '', width: long(width) })
    // What the page asks finds the middle by this name (window.css). It has to be the middle of what one sees.
    browser.style.anchorName = isOther ? 'none' : ''
    place.style.anchorName = isOther ? '--browser-with-dialog' : ''
    // A larger page ends at the edge of its place, and never lies over the panel at the side.
    place.style.overflow = isOther ? 'clip' : ''
    for (const one of [browser, place]) if (!one.getAttribute('style')) one.removeAttribute('style')
    // Pages behind others would not hear of it.
    ownerDocument.synchronouslyUpdateRemoteBrowserDimensions(true)
  }
  #listeners = [
    // The tab has gone to another window, and its page has another <browser> there.
    ['EndSwapDocShells', () => this.#resize(this.#size)],
    ['FullZoomChange', () => this.session.top && this.#give(this.session.top)],
  ]

  /** Whoever waits for the answer wants to find the page in its new size. What it is asked now it hears after that. */
  async #arrive() {
    const { session } = this
    if (session.inside(session.top)) await session.ask(session.top, 'page.measures').catch(() => {})
  }

  /* ---- Its size, and touch */

  async 'Emulation.setDeviceMetricsOverride'(params) {
    const maybe = Object.fromEntries(['positionX', 'positionY', 'scale', 'screenHeight', 'screenWidth'].map(name => [name, 'number?']))
    check(params, { deviceScaleFactor: 'number', height: 'number', mobile: 'boolean', width: 'number', ...maybe, screenOrientation: 'object?' })
    const { deviceScaleFactor: points, height, mobile, scale = 1, screenOrientation, width } = params
    const { positionX = 0, positionY = 0, screenHeight = 0, screenWidth = 0 } = params
    const isSize = (...sizes) => sizes.every(one => isUpTo(one, LARGEST))
    if (!isSize(screenWidth, screenHeight)) refuse(`Screen width and height values must be positive, not greater than ${LARGEST}`, INVALID)
    if (!isUpTo(positionX, screenWidth) || !isUpTo(positionY, screenHeight)) refuse('View position should be on the screen', INVALID)
    if (!isSize(width, height)) refuse(`Width and height values must be positive, not greater than ${LARGEST}`, INVALID)
    if (!isUpTo(points, Number.MAX_VALUE)) refuse('deviceScaleFactor must be finite and non-negative', INVALID)
    if (points && !(points >= 0.01 && points <= 100)) refuse('deviceScaleFactor must be zero or between 0.01 and 100', INVALID)
    if (!scale || !isUpTo(scale, 10)) refuse('scale must be positive, not greater than 10', INVALID)
    const orientation = screenOrientation ? orientationOf(screenOrientation) : null
    const screen = screenWidth && screenHeight ? [screenWidth, screenHeight] : null

    this.sharpness = points
    this.#set({ inRDMPane: mobile, orientation, screen, sharpness: points })
    this.#resize([width, height])
    await this.#arrive()
    if (orientation) await this.#keepOrientation()
  }
  /** When a page stops being a phone, every process that has ever had a part of it puts the orientation of the screen back, in its own time
   * (BrowsingContext.cpp). Nobody can ask them whether they have done it. */
  async #keepOrientation() {
    if (Date.now() - this.#phoneUntil > 500) return
    const again = () => this.#size && this.session.top && this.#give(this.session.top)
    for (const ms of [0, 20, 40, 80]) {
      await new Promise(resolve => setTimeout(resolve, ms))
      again()
    }
    // Nearly all of them have done it by now. For the last one nobody has to wait.
    setTimeout(again, 500)
  }

  async 'Emulation.clearDeviceMetricsOverride'() {
    if (!this.#size) return
    this.sharpness = 0
    this.#set({ inRDMPane: false, orientation: null, screen: null, sharpness: 0 })
    this.#resize(null)
    await this.#arrive()
  }

  /** At once for what a page asks in its styles. Whether there are events for fingers it asks when it begins, as in Chrome. */
  'Emulation.setTouchEmulationEnabled'(params) {
    check(params, { enabled: 'boolean', maxTouchPoints: 'number?' })
    const { enabled, maxTouchPoints = 1 } = params
    if (maxTouchPoints < 1) refuse('Touch points must be greater than 0', INVALID)
    this.#set({ touchEventsOverride: enabled ? 'enabled' : 'none', touchPoints: enabled ? Math.min(maxTouchPoints, 255) : 0 })
  }

  'Emulation.canEmulate'() {
    return { result: true }
  }

  /* ---- Who asks, in which language, where and when */

  /** Also for Network.setUserAgentOverride. The last word of both counts. */
  'Emulation.setUserAgentOverride'(params) {
    check(params, { acceptLanguage: 'string?', platform: 'string?', userAgent: 'string', userAgentMetadata: 'object?' })
    const { acceptLanguage = '', platform = '', userAgent, userAgentMetadata } = params
    if (/[\0\r\n]/.test(userAgent)) refuse('Invalid characters found in userAgent', INVALID)
    if (/[\0\r\n]/.test(acceptLanguage)) refuse('Invalid characters found in acceptLanguage', INVALID)
    if (userAgentMetadata && !userAgent) refuse('Empty userAgent invalid with userAgentMetadata provided', INVALID)
    this.#languages.accepted = acceptLanguage
    this.#set({ customPlatform: platform, customUserAgent: userAgent, languageOverride: this.#language })
  }

  'Emulation.setLocaleOverride'(params) {
    check(params, { locale: 'string?' })
    // Chrome also takes names such as fr_FR.
    const locale = params.locale?.replaceAll('_', '-') ?? ''
    try {
      Intl.getCanonicalLocales(locale || 'en')
    } catch {
      refuse('Invalid locale name')
    }
    this.#languages.locale = locale
    this.#set({ languageOverride: this.#language })
  }

  /** The engine knows one language for a page: for its numbers and dates, for its scripts, and for what it asks websites for. With a list it
   * would find none for the first of these and write every date as the British do. */
  get #language() {
    const { accepted, locale } = this.#languages
    return locale || accepted.split(/[,;]/)[0].trim()
  }

  'Emulation.setTimezoneOverride'(params) {
    check(params, { timezoneId: 'string' })
    this.#set({ timezoneOverride: params.timezoneId && zoneOf(params.timezoneId) })
  }

  async 'Emulation.setGeolocationOverride'(params) {
    const names = ['accuracy', 'altitude', 'altitudeAccuracy', 'heading', 'latitude', 'longitude', 'speed']
    check(params, Object.fromEntries(names.map(name => [name, 'number?'])))
    const { accuracy, latitude, longitude } = params
    // In Chrome the page hears then that nobody knows the place. The engine has nothing for that.
    if ([accuracy, latitude, longitude].includes(undefined)) refuse('Position unavailable cannot be emulated')
    if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && accuracy >= 0)) refuse('Invalid geolocation')
    await this.#locate(Object.fromEntries(names.map(name => [name, params[name] ?? NaN])))
  }
  async 'Emulation.clearGeolocationOverride'() {
    if (this.session.notes.device) await this.#locate(null)
  }
  /** Only the process of a page can do this (in-page/device.sys.mjs), and each one that has a frame of the page has to. */
  async #locate(place) {
    const { session } = this
    session.note('device', place && { place })
    try {
      if (session.inside(session.top)) await session.ask(session.top, 'device.locate', place)
    } catch (error) {
      // The page has gone, and the next one reads what is written down. Anything else means that it cannot be done.
      if (!error.inFull) {
        session.note('device', null)
        refuse('Geolocation cannot be emulated')
      }
    }
    session.toAll('device.locate', place)
  }

  /* ---- How it looks */

  'Emulation.setEmulatedMedia'(params) {
    check(params, { features: 'array?', media: 'string?' })
    const { features = [], media = '' } = params
    for (const one of features) checkIn('features', one, { name: 'string', value: 'string' })
    const values = Object.fromEntries(features.map(({ name, value }) => [name, value]))
    const missing = MISSING_FEATURES.find(name => name in values && !NOTHING_SPECIAL.includes(values[name]))
    if (missing) refuse(`Unsupported media feature: ${missing}`)
    const answers = Object.entries(FEATURES).map(([name, [where, known]]) => [where, known.includes(values[name]) ? values[name] : 'none'])
    this.#set({ mediumOverride: media, ...Object.fromEntries(answers) })
  }

  /** It shows in pictures of the page. In the window the page keeps the white that it has. */
  'Emulation.setDefaultBackgroundColorOverride'(params) {
    check(params, { color: 'object?' })
    const { color } = params
    if (color) checkIn('color', color, { a: 'number?', b: 'number', g: 'number', r: 'number' })
    this.background = color ? `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a ?? 1})` : null
  }

  'Emulation.setEmulatedVisionDeficiency'(params) {
    check(params, { type: 'string' })
    const others = ['achromatopsia', 'blurredVision', 'deuteranopia', 'protanopia', 'reducedContrast', 'tritanopia']
    if (others.includes(params.type)) refuse('Vision deficiencies cannot be emulated')
    if (params.type !== 'none') refuse('Unknown vision deficiency type', INVALID)
  }

  /* ---- What it may and can do */

  /** Only for the scripts of the page. Those of the extension go on, as in Chrome. */
  'Emulation.setScriptExecutionDisabled'(params) {
    check(params, { value: 'boolean' })
    this.#set({ allowJavascript: !params.value })
  }

  'Emulation.setCPUThrottlingRate'(params) {
    check(params, { rate: 'number' })
    if (params.rate !== 1) refuse('CPU throttling cannot be emulated')
  }

  /** No page can ask here whether somebody is there (IdleDetector), so there is nothing that could be different. */
  'Emulation.setIdleOverride'(params) {
    check(params, { isScreenUnlocked: 'boolean', isUserActive: 'boolean' })
  }
  'Emulation.clearIdleOverride'() {}

  /* ---- What the developer tools of Chrome want to know */

  /** The engine collects nothing of this kind, so nothing is ever told. */
  'Audits.enable'() {
    this.session.on.add('Audits')
  }
  'Audits.disable'() {
    this.session.on.delete('Audits')
  }

  'Performance.enable'(params) {
    check(params, { timeDomain: 'string?' })
    const { timeDomain = 'timeTicks' } = params
    // The engine does not say how long the page itself was at work, so there is only the time of the clock.
    if (timeDomain === 'threadTicks') refuse('Thread time is not supported on this platform.')
    if (timeDomain !== 'timeTicks') refuse('Invalid time domain specification.')
    this.session.on.add('Performance')
  }
  'Performance.disable'() {
    this.session.on.delete('Performance')
  }
  /** Only what is really known, with Chrome's names for it. */
  async 'Performance.getMetrics'() {
    const { contexts, on, top } = this.session
    if (!on.has('Performance')) return { metrics: [] }
    const { children } = await ChromeUtils.requestProcInfo()
    const process = children.find(({ pid }) => pid === top?.currentWindowGlobal?.osPid)
    const known = { Timestamp: now(), Documents: contexts.filter(one => one.currentWindowGlobal).length, Frames: contexts.length }
    // It comes in billionths of a second.
    if (process) known.ProcessTime = process.cpuTime / 1e9
    return { metrics: Object.entries(known).map(([name, value]) => ({ name, value })) }
  }
}
