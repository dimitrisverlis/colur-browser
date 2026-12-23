/* What is known about the failure: from the address of this page, from the engine, and from our part that stands next to
 * the page (actors/ErrorChild.sys.mjs). */

import { nearness } from './error-cases.mjs'

const { documentURI } = document

/** Not every address is well written, and a failure is no reason for a second one. */
function decode(written) {
  try {
    return decodeURIComponent(written)
  } catch {
    return written
  }
}

/** What the engine wrote into the address of this page. */
const told = name => decode(new RegExp(`[?&]${name}=([^&]*)`).exec(documentURI)?.[1] ?? '')

export const page = /^about:(\w+)/.exec(documentURI)[1]
export const isTop = window === window.top

/** The address that could not be shown, and the same in its parts when it is well written. A name and a password in it are
 * left out, because from here on it is shown, copied and given to others. */
export const address = (told('u') || documentURI).replace(/^([a-z][\w+.:-]*\/\/)[^/?#]*@/i, '$1')
export const url = URL.parse(address.replace(/^view-source:/, ''))

/* ---- Our part next to the page */

const asked = new Map()
let count = 0
document.addEventListener('error:hear', ({ detail }) => {
  const { id, answer } = JSON.parse(detail)
  asked.get(id)?.(answer)
  asked.delete(id)
})

/** Asks the browser for something. When nobody is there to answer, there is no answer. */
export function ask(name) {
  const id = ++count
  const { promise, resolve } = Promise.withResolvers()
  asked.set(id, resolve)
  document.dispatchEvent(new CustomEvent('error:say', { detail: JSON.stringify({ id, name }), bubbles: true }))
  return promise
}

export const pause = time => new Promise(resolve => setTimeout(resolve, time))

// This answer is there before the question returns, so nothing waits here.
const facts = (await Promise.race([ask('facts'), null])) ?? {}

/** Whether asking for the page again asks for nothing but the page. Otherwise something would be sent a second time. */
export const { isPlain = true, reported } = facts
export const language = (facts.language ?? navigator.language).startsWith('el') ? 'el' : 'en'

/** A file as the computer writes it: «C:\Users\Maria\letter.pdf». */
function pathOf({ host, pathname }) {
  const path = decode(pathname)
  if (host) return `\\\\${host}${path.replaceAll('/', '\\')}`
  return /^\/[a-z]:/i.test(path) ? path.slice(1).replaceAll('/', '\\') : path
}

export const path = url?.protocol === 'file:' ? pathOf(url) : null

/** A call that the engine gives only to some of these pages. */
export const engine = (name, ...how) => window[`RPM${name}`]?.(...how)

/* ---- The certificate */

/** Firefox's own ways to look at a certificate. Without them the page has less to tell, but it still works. */
const { detectClockSkew, getSubjectAltNames } = page === 'certerror' ? await import('chrome://global/content/aboutNetErrorHelpers.mjs').catch(() => ({})) : {}

async function readCertificate() {
  if (page !== 'certerror') return null
  let found = null
  // Now and then the engine needs a moment until it knows.
  for (let tries = 0; tries < 4 && !found?.errorCodeString; tries++) {
    if (tries) await pause(100)
    try {
      found = document.getFailedCertSecurityInfo()
    } catch {
      return null
    }
  }
  return found
}

export const certificate = await readCertificate()

/** The names that a certificate is for: [«example.gr», «*.example.gr»]. */
async function namesIn(info) {
  try {
    return [...new Set(await getSubjectAltNames(info))]
  } catch {
    return []
  }
}

export const names = certificate ? await namesIn(certificate) : []

function readNetwork() {
  try {
    return document.getNetErrorInfo()
  } catch {
    return null
  }
}

const network = page === 'neterror' ? readNetwork() : null

/* ---- Everything that decides which case it is (error-cases.mjs) */

const isLookup = page === 'neterror' && told('e') === 'dnsNotFound' && engine('IsTRROnlyFailure')

export const failure = {
  page,
  isTop,
  name: told('e'),
  code: certificate?.errorCodeString || network?.errorCodeString || '',
  status: network?.responseStatus ?? 0,
  near: url ? nearness(url.hostname) : null,
  names: names.length,
  isOffline: engine('HasConnectivity') === false || !navigator.onLine,
  isCaptive: told('captive') === 'true',
  isVpn: page === 'neterror' && engine('GetBoolPref', 'browser.ipProtection.userEnabled', false),
  clockIsWrong: Boolean(certificate && /EXPIRED|NOT_YET_VALID/.test(certificate.errorCodeString) && detectClockSkew?.(certificate)),
  lookup: isLookup ? (engine('IsSiteSpecificTRRError') ? 'unknown' : 'lost') : null,
}

/** The site is only opened with a certificate that is beyond doubt, because it asked for that itself. */
export const isStrict = told('s') === 'badStsCert'
export const showsDetails = told('s') === 'expertBadCert'

/** Whether the engine lets somebody go on who knows the danger. */
export const mayGoOn = {
  blocked: told('o') === '1',
  certerror:
    isTop &&
    !isStrict &&
    Boolean(certificate?.errorIsOverridable) &&
    certificate.errorCodeString !== 'MOZILLA_PKIX_ERROR_INSUFFICIENT_CERTIFICATE_TRANSPARENCY' &&
    !engine('GetBoolPref', 'security.certerror.hideAddException', false),
}[page]

export const statusText = network?.responseStatus ? `${network.responseStatus} ${network.responseStatusText ?? ''}`.trim() : ''
export const technicalName = failure.code || facts.failure || failure.name
export const addon = told('a')
/** Who finds the addresses, when only one place is asked for them. Some of these keep an entrance of its own for Firefox. */
export const helper = isLookup ? engine('GetTRRDomain').replace(/^(?:mozilla|firefox)\./, '') : ''
export const site = facts.site || url?.host || address
