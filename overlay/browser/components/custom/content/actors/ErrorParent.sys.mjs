/* What the pages for failures may ask of the browser. A page says only which of these few things it wants. Which address
 * it is about is known here, and nothing that a page says takes its place. */

import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

import { failedAddress } from 'resource://custom/actors/failed-address.sys.mjs'
import { guesses, wordsOf } from 'resource://custom/meant.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs',
  SiteDataManager: 'resource:///modules/SiteDataManager.sys.mjs',
  WELL_KNOWN: 'resource://custom/places.mjs',
})

const { eTLD, io, prefs, scriptSecurityManager: security } = Services

/** So long somebody waits who wants to know whether something answers, and so long until somebody else is asked too. */
const PATIENCE = 8000
const SOON = 2000
/** The names that are worth asking for, and the letters that a search is worth. */
const MOST = 6
const LETTERS = 120

const wait = time => new Promise(resolve => setTimeout(resolve, time))

/** True as soon as one of them says yes, and false when all have said no. */
const oneOf = (...answers) =>
  Promise.any(answers.map(async answer => (await answer) || Promise.reject())).then(
    () => true,
    () => false,
  )

/* ---- What lies outside of this browser */

/** The computer's own settings. Linux has no addresses for them. */
const SETTINGS =
  {
    WINNT: { clock: 'ms-settings:dateandtime', network: 'ms-settings:network-status', proxy: 'ms-settings:network-proxy' },
    Darwin: {
      clock: 'x-apple.systempreferences:com.apple.preference.datetime',
      network: 'x-apple.systempreferences:com.apple.preference.network',
      proxy: 'x-apple.systempreferences:com.apple.preference.network?Proxies',
    },
  }[Services.appinfo.OS] ?? {}

/** Tests put something else in the place of these two, so that nothing opens on the computer. */
export const outside = {
  openSettings: address => Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService).loadURI(io.newURI(address), security.getSystemPrincipal()),
  openFolder: folder => folder.launch(),
}

/* ---- Questions about the network */

/** Whether a name leads somewhere. */
function exists(name, originAttributes) {
  const { promise, resolve } = Promise.withResolvers()
  try {
    const listener = { onLookupComplete: (question, answer, status) => resolve(Components.isSuccessCode(status)) }
    Services.dns.asyncResolve(name, Ci.nsIDNSService.RESOLVE_TYPE_DEFAULT, 0, null, listener, Services.tm.mainThread, originAttributes)
  } catch {
    resolve(false)
  }
  return Promise.race([promise, wait(PATIENCE).then(() => false)])
}

/** A failure that has to do with safety comes from a site that is there. */
function isAboutSafety(status) {
  try {
    Cc['@mozilla.org/nss_errors_service;1'].getService(Ci.nsINSSErrorsService).getErrorClass(status)
    return true
  } catch {
    return false
  }
}

/** Asks a site whether it is there: { status } when it answers, { isUnsafe } when only its safety is in the way, or nothing.
 * Nothing about the person goes with the question, and what is asked for a private page leaves no trace. */
function askSite(address, originAttributes) {
  const { promise, resolve } = Promise.withResolvers()
  const question = new XMLHttpRequest({ mozAnon: true })
  question.open('HEAD', address)
  question.setOriginAttributes(originAttributes)
  question.timeout = PATIENCE
  const { channel } = question
  channel.loadFlags |= Ci.nsIRequest.LOAD_BYPASS_CACHE | Ci.nsIRequest.INHIBIT_CACHING
  channel.loadInfo.allowDeprecatedSystemRequests = true
  channel.loadInfo.httpsOnlyStatus |= Ci.nsILoadInfo.HTTPS_ONLY_EXEMPT
  question.addEventListener('load', () => resolve({ status: question.status }))
  question.addEventListener('error', () => resolve(isAboutSafety(channel.status) ? { isUnsafe: true } : null))
  question.addEventListener('timeout', () => resolve(null))
  question.send()
  return promise
}

/** The place where the engine looks whether a network wants a sign-in first. It answers from everywhere. */
const usualPlace = () => (prefs.getBoolPref('network.captive-portal-service.enabled', false) ? prefs.getStringPref('captivedetect.canonicalURL') : null)

const engineFor = window => (lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? lazy.SearchService.getDefaultPrivate() : lazy.SearchService.getDefault())

const searchAnswers = async (window, originAttributes) => askSite((await engineFor(window)).getSubmission('a').uri.prePath, originAttributes)

/** Some networks let nobody through to that place. So where the person searches is asked as well when there is no good answer
 * soon. Only when that one is silent too, there is no internet. */
async function askForInternet({ window, browsingContext: { originAttributes } }) {
  const place = usualPlace()
  const first = place && askSite(place, originAttributes)
  if (await Promise.race([first, wait(SOON)])) return 'works'
  return (await oneOf(first, searchAnswers(window, originAttributes))) ? 'works' : 'gone'
}

let asking

/** 'works' or 'gone'. Several pages that ask at once get the same answer. */
async function internet(failure) {
  if (io.offline || !io.connectivity) return 'gone'
  asking ??= askForInternet(failure).finally(() => (asking = null))
  return asking
}

/* ---- Whether the page can be opened again by itself */

/** What was opened again by itself, how often in a row that did not help, and when. */
const tries = new WeakMap()
/** A page that fails again so soon after it was opened had not worked in between. */
const AT_ONCE = 20_000

/** Whoever has already asked for another page in the meantime gets that one, and not the old one again. */
const isOnTheWay = browser => browser.webProgress.isLoadingDocument

/** A site can answer and still fail to show its page. Then it is left in peace for longer and longer, so that nothing goes
 * round in circles. */
async function canOpen({ browser, address, id }, isReady) {
  let last = tries.get(browser)
  if (last?.id !== id) {
    const isAgain = last?.address === address && Date.now() - last.when < AT_ONCE
    last = { id, address, when: last?.when, times: isAgain ? last.times : 0 }
    tries.set(browser, last)
  }
  if (last.times && Date.now() - last.when < 30_000 * 4 ** (last.times - 1)) return false
  if (!(await isReady()) || isOnTheWay(browser)) return false
  last.when = Date.now()
  last.times += 1
  return true
}

const siteAnswers = ({ uri, browsingContext: { originAttributes } }) => askSite(uri.spec, originAttributes)

const answers = failure => canOpen(failure, () => siteAnswers(failure))

/** An address at home can answer although the internet is still gone. And one that nobody has will never answer, but then
 * the internet is not to blame any more, and the page that opens says so. */
const isBack = failure => canOpen(failure, () => oneOf(siteAnswers(failure), internet(failure).then(found => found === 'works')))

/* ---- What was meant */

/** The sites that this person has been to, those of every day first, and then those that everybody knows. */
async function knownSites() {
  const connection = await lazy.PlacesUtils.promiseDBConnection()
  const rows = await connection.executeCached(`SELECT host FROM moz_origins WHERE prefix IN ('http://', 'https://') ORDER BY frecency DESC LIMIT 3000`)
  // A site at a port of its own is kept with it.
  return [...rows.map(row => row.getResultByName('host').replace(/:\d+$/, '')), ...lazy.WELL_KNOWN]
}

/** The first for which the answer is yes. All are asked for at once, but the best guess does not wait for the others. */
async function firstWith(isRight, all) {
  const answers = all.map(isRight)
  for (const [order, answer] of answers.entries()) if (await answer) return all[order]
  return null
}

const isWeb = uri => Boolean(uri?.schemeIs('http') || uri?.schemeIs('https'))

/** The same address at another name. What was asked for in one part of a site is not in its front part. */
function moved(uri, site) {
  const bare = name => name.replace(/^www\./, '')
  const change = uri.mutate().setHost(site)
  return bare(uri.displayHost).endsWith(`.${bare(site)}`) ? change.setPathQueryRef('/') : change
}

/** Many sites have their safe connection only at the name with «www», or only without. And a site can show the certificate
 * of the one that it is a part of. */
function safeNames({ page, uri }) {
  const { displayHost: typed } = uri
  const names = new Set([typed.startsWith('www.') ? typed.slice(4) : `www.${typed}`])
  try {
    if (page === 'certerror') names.add(typed.split('.').slice(-eTLD.getBaseDomain(uri).split('.').length).join('.'))
  } catch {
    // A number instead of a name is a part of nothing.
  }
  names.delete(typed)
  return [...names].map(site => ({ site, address: moved(uri, site).setScheme('https').finalize().spec }))
}

async function meant(failure) {
  const { page, uri, browsingContext } = failure
  const { originAttributes } = browsingContext
  if (!isWeb(uri)) return null
  if (page !== 'neterror') return firstWith(async ({ address }) => (await askSite(address, originAttributes))?.status < 400, safeNames(failure))

  const names = guesses(uri.displayHost, await knownSites()).slice(0, MOST)
  const site = await firstWith(name => exists(name, originAttributes), names)
  if (!site) return null
  const change = moved(uri, site)
  // The engine tries the safe way first, and this one when there is none.
  if (uri.port === -1) change.setScheme('http')
  return { site, address: change.finalize().spec }
}

/* ---- */

/** What somebody would search for who does not get to this address. */
function wordsFor({ uri, address, name }) {
  if (isWeb(uri)) return wordsOf(uri.displayHost, uri.filePath).slice(0, LETTERS)
  if (uri) return name === 'unknownProtocolFound' ? `${uri.scheme} ${Services.locale.appLocaleAsBCP47.startsWith('el') ? 'πρόγραμμα' : 'program'}` : ''
  // A name and a password in it are not for anybody else.
  const words = address.replace(/^[a-z][\w+.:-]*\/\/([^/?#]*@)?/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, LETTERS)
  return /\p{L}{3}/u.test(words) ? words : ''
}

/** The folder in which a file should have been, if at least that is still there. A folder of another computer is not
 * touched, because only looking at it tells that computer who is asking. */
function folderOf(uri) {
  if (!uri?.schemeIs('file')) return null
  try {
    const { parent, path } = uri.QueryInterface(Ci.nsIFileURL).file
    return !path.startsWith('\\\\') && parent?.exists() && parent.isDirectory() ? parent : null
  } catch {
    return null
  }
}

/** What the page can offer. */
function offers({ uri, isTop }) {
  if (!isTop) return { can: [] }
  return {
    can: [
      'edit',
      'addons',
      'safeOnly',
      ...Object.keys(SETTINGS).filter(name => name !== 'proxy' || prefs.getIntPref('network.proxy.type', 5) === 5),
      folderOf(uri) && 'folder',
      isWeb(uri) && 'forget',
    ].filter(Boolean),
  }
}

/** Where the person would search for it, and with which words. Right after the start of the browser this takes a while. */
async function searching(failure) {
  const { window, isTop } = failure
  const words = wordsFor(failure)
  if (!isTop || !words) return null
  const engine = await engineFor(window)
  return engine && { engine: engine.name, words }
}

/** Opens the box with the address in it. The cursor stands behind the name of the site, because that is where most mistakes
 * are, and nothing is chosen that the first new letter would take away. */
function edit({ window, address, uri }) {
  const { gURLBar } = window
  window.openLocation()
  // An address that nobody can read never got into the bar. The one of the page before is still there.
  if (!uri) gURLBar.value = address
  const { inputField, value } = gURLBar
  const host = isWeb(uri) ? uri.displayHost : ''
  const end = host && value.includes(host) ? value.indexOf(host) + host.length : value.length
  inputField.setSelectionRange(end, end)
}

async function search(failure) {
  const { browser, window } = failure
  const { uri, postData } = (await engineFor(window)).getSubmission(wordsFor(failure))
  browser.loadURI(uri, { triggeringPrincipal: security.getSystemPrincipal(), postData })
}

function open({ browser }) {
  if (isOnTheWay(browser)) return false
  browser.reload()
  return true
}

async function forget({ browser, uri }) {
  await lazy.SiteDataManager.remove(uri.host)
  browser.reload()
}

const QUESTIONS = {
  offers,
  searching,
  meant,
  internet,
  answers,
  isBack,
}

/** What changes something, or takes the person somewhere else. */
const DEEDS = {
  open,
  search,
  forget,
  edit,
  // Our window opens in the place of these two (lead.mjs).
  addons: ({ window }) => window.openTrustedLinkIn('about:addons', 'tab'),
  safeOnly: ({ window }) => window.openTrustedLinkIn('about:preferences#privacy', 'tab'),
  folder: ({ uri }) => outside.openFolder(folderOf(uri)),
  ...Object.fromEntries(Object.entries(SETTINGS).map(([name, address]) => [name, () => outside.openSettings(address)])),
}

export class CustomErrorParent extends JSWindowActorParent {
  receiveMessage({ name: wanted }) {
    const { browsingContext, manager } = this
    const isTop = !browsingContext.parent
    // A page inside another page may only ask.
    const wish = Object.hasOwn(QUESTIONS, wanted) ? QUESTIONS[wanted] : isTop && Object.hasOwn(DEEDS, wanted) ? DEEDS[wanted] : null
    const browser = browsingContext.top.embedderElement
    if (!wish || !browser) return null
    const { spec, filePath: page } = manager.documentURI
    const [, name] = /[?&]e=(\w+)/.exec(spec) ?? []
    return wish({ ...failedAddress(spec), page, name, id: manager.innerWindowId, isTop, browser, browsingContext, window: browser.documentGlobal })
  }
}
