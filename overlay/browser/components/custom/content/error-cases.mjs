/* What each failure means for a person. The engine has many names for failures. Here every name leads to one of our cases,
 * and every case knows its picture and what can be done about it, the most likely help first. A name that is not known
 * here leads to «other», so no failure is ever without words. The words are in error-words.mjs under the same id. */

/** tone     amber: cannot be reached, violet: not private, red: danger, green: works again
 *  way      where on the way to the site the connection stopped, and how
 *  main     the large button: the first of these that can be done here
 *  second   a quiet button next to it
 *  rows     what else helps: actions that can be pressed, and advice
 *  list     what the rows are for, when the large button does not say it already
 *  noWayOn  that nobody can go on here: with a wrong clock no certificate can be judged, and behind a network that wants
 *           a sign-in it is not even the one of the site
 *  waits    what the page waits for, to open by itself
 *  words    when they are those of another case
 *  ifSent   the words when the page would have been the answer to something that was sent */
export const CASES = {
  notFound: { tone: 'amber', picture: 'map-pin-x', way: ['site', 'notFound'], main: ['meant', 'search', 'edit', 'retry'], rows: ['search', 'edit', 'retry', 'oldCopy'] },
  offline: { tone: 'amber', picture: 'wifi-off', way: ['internet', 'gone'], main: ['retry'], rows: ['network', 'router', 'phone'], waits: 'internet', ifSent: 'notSent' },
  /** The computer is on a network, but nothing beyond it answers. */
  cutOff: { tone: 'amber', picture: 'wifi-off', way: ['internet', 'gone'], main: ['retry'], rows: ['router', 'phone', 'others', 'network'], waits: 'internet', words: 'offline', ifSent: 'notSent' },
  silent: { tone: 'amber', picture: 'server-off', way: ['site', 'silent'], main: ['retry'], rows: ['oldCopy', 'search', 'urgent'], waits: 'site' },
  silentHere: { tone: 'amber', picture: 'server-off', way: ['site', 'silent'], main: ['retry'], rows: ['start', 'edit'], waits: 'site' },
  silentNear: { tone: 'amber', picture: 'server-off', way: ['site', 'silent'], main: ['retry'], rows: ['power', 'macAllows', 'edit'], waits: 'site' },
  slow: { tone: 'amber', picture: 'hourglass', way: ['site', 'silent'], main: ['retry'], rows: ['oldCopy', 'search', 'urgent'], waits: 'site' },
  broken: { tone: 'amber', picture: 'unplug', way: ['site', 'broken'], main: ['retry'], rows: ['vpnOff', 'search'], waits: 'site' },
  proxy: { tone: 'amber', picture: 'route-off', way: ['between', 'silent'], main: ['retry'], rows: ['work', 'proxy'] },
  proxyLost: { tone: 'amber', picture: 'route-off', way: ['between', 'notFound'], main: ['retry'], rows: ['work', 'proxy'] },
  vpn: { tone: 'amber', picture: 'route-off', way: ['between', 'silent'], main: ['retry'], rows: [] },
  lookup: { tone: 'amber', picture: 'map-pin-x', way: ['site', 'notFound'], main: ['edit', 'retry'], rows: ['usualLookup', 'search', 'retry'] },
  lookupLost: { tone: 'amber', picture: 'route-off', way: ['between', 'silent'], main: ['retry'], rows: ['work'] },
  signIn: { tone: 'amber', picture: 'wifi', way: ['network', 'asks'], main: ['portal'], rows: [], waits: 'portal', noWayOn: true },

  empty: { tone: 'amber', picture: 'file-x', main: ['retry'], rows: ['front', 'search'] },
  gone: { tone: 'amber', picture: 'file-question-mark', main: ['front', 'search', 'back'], rows: ['oldCopy', 'search', 'edit'] },
  forbidden: { tone: 'amber', picture: 'door-closed-locked', main: ['front', 'retry'], second: ['retry'], rows: ['search'] },
  busy: { tone: 'amber', picture: 'users', main: ['retry'], rows: ['oldCopy', 'search', 'urgent'] },
  troubled: { tone: 'amber', picture: 'construction', main: ['retry'], rows: ['oldCopy', 'search', 'urgent'] },
  damaged: { tone: 'amber', picture: 'file-x', main: ['retry'], rows: ['later', 'search'] },
  circles: { tone: 'amber', picture: 'repeat', main: ['retry'], rows: ['forget', 'search'] },
  port: { tone: 'amber', picture: 'ban', main: ['withoutPort', 'edit', 'back'], rows: ['edit'] },
  mistyped: { tone: 'amber', picture: 'spell-check', main: ['edit', 'back'], rows: ['search'] },
  program: { tone: 'amber', picture: 'app-window', main: ['search', 'back'], rows: ['edit'] },
  noFile: { tone: 'amber', picture: 'file-question-mark', main: ['folder', 'retry'], second: ['retry'], rows: ['bin', 'stick'] },
  closedFile: { tone: 'amber', picture: 'file-lock', main: ['retry'], rows: ['inUse', 'someoneElses'] },
  unsafeFile: { tone: 'amber', picture: 'shield-alert', main: ['back', 'retry'], rows: ['otherWay'], list: 'neededFile' },
  notKept: { tone: 'amber', picture: 'file-clock', main: ['resend'], second: ['back'], rows: ['payment'], list: 'before' },
  /** The way is free again, but what was sent must not be sent a second time by itself. */
  canSend: { tone: 'green', picture: 'circle-check', main: ['resend'], second: ['back'], rows: ['payment'], list: 'before' },
  closedHere: { tone: 'amber', picture: 'ban', main: ['back', 'retry'], rows: ['askThem'] },
  alone: { tone: 'violet', picture: 'square-arrow-out-up-right', main: ['newPage'], rows: [] },
  printing: { tone: 'amber', picture: 'printer', main: ['retry'], rows: [] },
  adults: { tone: 'violet', picture: 'eye-off', main: ['back'], rows: [] },
  other: { tone: 'amber', picture: 'circle-alert', main: ['retry'], rows: ['search'] },

  openPassword: { tone: 'violet', picture: 'lock-open', main: ['safely'], second: ['back'], rows: [] },
  weak: { tone: 'violet', picture: 'lock-open', main: ['leave', 'newPage'], rows: ['restoreSafety', 'urgent'] },
  noAgreement: { tone: 'violet', picture: 'lock-open', main: ['retry'], rows: ['restoreSafety', 'plainly', 'vpnOff', 'later'] },
  yourCard: { tone: 'violet', picture: 'id-card', main: ['retry'], rows: ['card'] },

  expired: { tone: 'violet', picture: 'calendar-x', main: ['leave', 'newPage'], rows: ['soon', 'checkClock'] },
  notYet: { tone: 'violet', picture: 'calendar-clock', main: ['clock', 'leave', 'newPage'], second: ['leave'], rows: ['byItself', 'soon'], waits: 'clock' },
  clock: { tone: 'amber', picture: 'clock-alert', main: ['clock', 'retry'], second: ['retry'], rows: ['byItself', 'battery'], waits: 'clock', noWayOn: true },
  wrongName: { tone: 'violet', picture: 'id-card', main: ['meant', 'leave', 'newPage'], rows: ['leave', 'antivirus', 'later'] },
  noName: { tone: 'violet', picture: 'id-card', main: ['leave', 'newPage'], rows: ['antivirus', 'later'] },
  unknownIssuer: { tone: 'violet', picture: 'shield-question-mark', main: ['leave', 'newPage'], rows: ['antivirus', 'work'] },
  selfMade: { tone: 'violet', picture: 'shield-question-mark', main: ['leave', 'newPage'], rows: ['work', 'later'] },
  device: { tone: 'violet', picture: 'router', main: ['leave', 'newPage'], rows: ['typed'] },
  ownProgram: { tone: 'violet', picture: 'app-window', main: ['leave', 'newPage'], rows: ['typed'] },
  middle: { tone: 'violet', picture: 'shield-alert', way: ['between', 'opens'], main: ['leave', 'newPage'], rows: ['yourAntivirus', 'work', 'strangeName'] },
  oldIdentity: { tone: 'violet', picture: 'id-card', main: ['leave', 'newPage'], rows: ['later'] },
  invalid: { tone: 'violet', picture: 'shield-alert', main: ['leave', 'newPage'], rows: ['later', 'work'] },
  changed: { tone: 'red', picture: 'shield-alert', main: ['leave', 'newPage'], rows: ['antivirus', 'work'] },
  revoked: { tone: 'red', picture: 'shield-x', main: ['leave', 'newPage'], rows: ['later'] },

  notSafe: { tone: 'violet', picture: 'lock-open', main: ['meant', 'leave'], rows: ['leave', 'openUnsafe', 'safeOnly'] },
  partNotSafe: { tone: 'violet', picture: 'lock-open', main: ['newPage'], rows: [] },

  scam: { tone: 'red', picture: 'hat-glasses', main: ['leave'], rows: ['message', 'password', 'bank'], list: 'sure' },
  malware: { tone: 'red', picture: 'bug', main: ['leave'], rows: ['downloaded'], list: 'sure' },
  unwanted: { tone: 'red', picture: 'package-x', main: ['leave'], rows: ['downloaded'], list: 'sure' },
  harmful: { tone: 'red', picture: 'package-x', main: ['leave'], rows: ['downloaded'], list: 'sure' },
  addon: { tone: 'red', picture: 'puzzle', main: ['leave'], rows: ['addons'], list: 'sure' },
}

/** The pictures of the advice, which is only said and cannot be pressed. */
export const ADVICE = {
  antivirus: 'shield',
  askThem: 'user-round',
  bank: 'credit-card',
  battery: 'battery-warning',
  bin: 'trash-2',
  byItself: 'calendar',
  card: 'usb',
  checkClock: 'clock-alert',
  downloaded: 'download',
  inUse: 'app-window',
  later: 'hourglass',
  macAllows: 'settings',
  message: 'mail',
  others: 'shield',
  otherWay: 'mail',
  password: 'key-round',
  payment: 'credit-card',
  phone: 'smartphone',
  power: 'power',
  router: 'router',
  someoneElses: 'user-round',
  soon: 'hourglass',
  start: 'app-window',
  stick: 'usb',
  strangeName: 'triangle-alert',
  typed: 'keyboard',
  urgent: 'phone',
  vpnOff: 'shield-off',
  work: 'building-2',
  yourAntivirus: 'shield',
}

/* ---- The names of the engine (nsDocShell.cpp) */

const NETWORK = {
  netOffline: 'offline',
  netTimeout: 'slow',
  netInterrupt: 'broken',
  netReset: 'broken',
  redirectLoop: 'circles',
  deniedPortAccess: 'port',
  malformedURI: 'mistyped',
  unknownProtocolFound: 'program',
  fileNotFound: 'noFile',
  fileAccessDenied: 'closedFile',
  unsafeContentType: 'unsafeFile',
  contentEncodingError: 'damaged',
  corruptedContentErrorv2: 'damaged',
  networkProtocolError: 'damaged',
  invalidHeaderValue: 'damaged',
  notCached: 'notKept',
  proxyResolveFailure: 'proxyLost',
  blockedByPolicy: 'closedHere',
  blockedByCOOP: 'alone',
  blockedByCOEP: 'alone',
  cspBlocked: 'alone',
  xfoBlocked: 'alone',
  basicHttpAuthDisabled: 'openPassword',
  inadequateSecurityError: 'weak',
  sslv3Used: 'weak',
  weakCryptoUsed: 'weak',
  isprinting: 'printing',
}

const BLOCKED = {
  deceptiveBlocked: 'scam',
  malwareBlocked: 'malware',
  unwantedBlocked: 'unwanted',
  harmfulBlocked: 'harmful',
  addonBlocked: 'addon',
}

const CERTIFICATE = {
  SEC_ERROR_EXPIRED_CERTIFICATE: 'expired',
  SEC_ERROR_EXPIRED_ISSUER_CERTIFICATE: 'expired',
  MOZILLA_PKIX_ERROR_NOT_YET_VALID_CERTIFICATE: 'notYet',
  MOZILLA_PKIX_ERROR_NOT_YET_VALID_ISSUER_CERTIFICATE: 'notYet',
  SSL_ERROR_BAD_CERT_DOMAIN: 'wrongName',
  SEC_ERROR_UNKNOWN_ISSUER: 'unknownIssuer',
  SEC_ERROR_CA_CERT_INVALID: 'unknownIssuer',
  MOZILLA_PKIX_ERROR_CA_CERT_USED_AS_END_ENTITY: 'unknownIssuer',
  MOZILLA_PKIX_ERROR_EMPTY_ISSUER_NAME: 'unknownIssuer',
  MOZILLA_PKIX_ERROR_V1_CERT_USED_AS_CA: 'unknownIssuer',
  MOZILLA_PKIX_ERROR_SELF_SIGNED_CERT: 'selfMade',
  MOZILLA_PKIX_ERROR_MITM_DETECTED: 'middle',
  SEC_ERROR_CERT_SIGNATURE_ALGORITHM_DISABLED: 'oldIdentity',
  MOZILLA_PKIX_ERROR_INADEQUATE_KEY_SIZE: 'oldIdentity',
  SEC_ERROR_INVALID_KEY: 'oldIdentity',
  MOZILLA_PKIX_ERROR_KEY_PINNING_FAILURE: 'changed',
  SEC_ERROR_REVOKED_CERTIFICATE: 'revoked',
  SEC_ERROR_UNTRUSTED_CERT: 'revoked',
}

/** These are as bad at home as anywhere else. */
const NEVER_A_DEVICE = ['changed', 'revoked', 'middle']

/** The site only knows ways to connect that were given up because they are not safe. */
const OLD_WAYS = [
  'SSL_ERROR_UNSUPPORTED_VERSION',
  'SSL_ERROR_PROTOCOL_VERSION_ALERT',
  'SSL_ERROR_NO_CYPHER_OVERLAP',
  'SSL_ERROR_NO_CIPHERS_SUPPORTED',
  'SSL_ERROR_SSL_DISABLED',
  'SSL_ERROR_SSL2_DISABLED',
  'SSL_ERROR_WEAK_SERVER_CERT_KEY',
  'SSL_ERROR_WEAK_SERVER_EPHEMERAL_DH_KEY',
  'SSL_ERROR_INSUFFICIENT_SECURITY_ALERT',
  'SSL_ERROR_UNSAFE_NEGOTIATION',
]

/** The site wants to see a certificate of the person, or did not like the one it saw. */
const WANTS_YOURS = [
  'SSL_ERROR_RX_CERTIFICATE_REQUIRED_ALERT',
  'SSL_ERROR_NO_CERTIFICATE',
  'SSL_ERROR_BAD_CERT_ALERT',
  'SSL_ERROR_UNSUPPORTED_CERT_ALERT',
  'SSL_ERROR_REVOKED_CERT_ALERT',
  'SSL_ERROR_EXPIRED_CERT_ALERT',
  'SSL_ERROR_CERTIFICATE_UNKNOWN_ALERT',
]

/** The site answered, but with a number that means trouble and without a page of its own. */
function byStatus(status) {
  if (status === 404 || status === 410) return 'gone'
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 429 || status === 503) return 'busy'
  return status >= 400 ? 'troubled' : 'empty'
}

/** Whether an address is in this computer, or on the network at home or at work: 'here', 'near', or nothing. */
export function nearness(host) {
  const name = host.toLowerCase()
  if (/^(127\.[\d.]+|0\.0\.0\.0|\[::1?\]|(.+\.)?localhost)$/.test(name)) return 'here'
  if (/^(10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$/.test(name) || /^\[f(e[89ab]|[cd])/.test(name)) return 'near'
  return /\.(local|lan|home|internal|home\.arpa)$/.test(name) || /^[^.:]+$/.test(name) ? 'near' : null
}

/** Failures that a missing connection explains, whatever the engine calls them. */
const WITHOUT_CONNECTION = ['dnsNotFound', 'connectionFailure', 'netTimeout', 'netInterrupt', 'netReset', 'netOffline', 'proxyConnectFailure', 'proxyResolveFailure']

/** The case for a failure. `page` is the page that the engine wanted to show, `name` its name for the failure, `code` the
 * exact one of a certificate or a safe connection, `status` the answer of the site, `near` as above, and `names` how many
 * names there are in the certificate. */
export function caseOf({ page, name, code, status = 0, near, names = 0, isTop = true, isOffline, isCaptive, clockIsWrong, isVpn, lookup }) {
  if (page === 'blocked') return BLOCKED[name] ?? 'harmful'
  if (page === 'restricted') return 'adults'
  if (page === 'httpsonlyerror') return isTop ? 'notSafe' : 'partNotSafe'
  // Whoever is behind such a network gets no page at all, whatever the reason is called.
  const isCutOff = WITHOUT_CONNECTION.includes(name) || (name === 'nssFailure2' && !code)
  if (isCaptive && !near && (isCutOff || page === 'certerror')) return 'signIn'

  if (page === 'certerror') {
    if (clockIsWrong) return 'clock'
    const found = CERTIFICATE[code] ?? 'invalid'
    if (near && !NEVER_A_DEVICE.includes(found)) return near === 'here' ? 'ownProgram' : 'device'
    return found === 'wrongName' && !names ? 'noName' : found
  }

  if (isOffline && isCutOff && near !== 'here') return 'offline'

  switch (name) {
    case 'dnsNotFound':
      return { unknown: 'lookup', lost: 'lookupLost' }[lookup] ?? 'notFound'
    case 'connectionFailure':
      return { here: 'silentHere', near: 'silentNear' }[near] ?? 'silent'
    case 'proxyConnectFailure':
      return isVpn ? 'vpn' : 'proxy'
    case 'httpErrorPage':
    case 'serverError':
      return byStatus(status)
    case 'nssFailure2':
      // On the way to a safe connection the engine gives this name also to one that merely broke off.
      if (!code) return 'broken'
      if (WANTS_YOURS.includes(code)) return 'yourCard'
      return OLD_WAYS.includes(code) ? 'weak' : 'noAgreement'
  }
  return NETWORK[name] ?? 'other'
}
