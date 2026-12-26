/* Why something did not load, in Chrome's words. The engine has names of its own for it (ErrorList.py, and nsILoadInfo.idl for what a rule has
 * stopped). */

/** The engine's name → Chrome's. What stands in no line is ERR_FAILED. */
const ERRORS = {
  NS_BINDING_ABORTED: 'ERR_ABORTED',
  NS_BINDING_CANCELLED_OLD_LOAD: 'ERR_ABORTED',
  NS_BINDING_REDIRECTED: 'ERR_ABORTED',
  NS_ERROR_ABORT: 'ERR_ABORTED',
  NS_ERROR_DOCSHELL_DYING: 'ERR_ABORTED',
  NS_ERROR_UNKNOWN_HOST: 'ERR_NAME_NOT_RESOLVED',
  NS_ERROR_DEFINITIVE_UNKNOWN_HOST: 'ERR_NAME_NOT_RESOLVED',
  NS_ERROR_DNS_LOOKUP_QUEUE_FULL: 'ERR_NAME_RESOLUTION_FAILED',
  NS_ERROR_CONNECTION_REFUSED: 'ERR_CONNECTION_REFUSED',
  NS_ERROR_NET_RESET: 'ERR_CONNECTION_RESET',
  NS_ERROR_NET_INTERRUPT: 'ERR_CONNECTION_CLOSED',
  NS_ERROR_NET_TIMEOUT: 'ERR_CONNECTION_TIMED_OUT',
  NS_ERROR_NET_TIMEOUT_EXTERNAL: 'ERR_TIMED_OUT',
  NS_ERROR_OFFLINE: 'ERR_INTERNET_DISCONNECTED',
  // The engine only says these two of a whole page: the server has answered that there is a mistake, and has sent nothing to show.
  NS_ERROR_NET_EMPTY_RESPONSE: 'ERR_HTTP_RESPONSE_CODE_FAILURE',
  NS_ERROR_NET_ERROR_RESPONSE: 'ERR_HTTP_RESPONSE_CODE_FAILURE',
  NS_ERROR_NET_PARTIAL_TRANSFER: 'ERR_CONTENT_LENGTH_MISMATCH',
  NS_ERROR_INVALID_CONTENT_ENCODING: 'ERR_CONTENT_DECODING_FAILED',
  NS_ERROR_CORRUPTED_CONTENT: 'ERR_INVALID_RESPONSE',
  NS_ERROR_PARSING_HTTP_STATUS_LINE: 'ERR_INVALID_HTTP_RESPONSE',
  NS_ERROR_REDIRECT_LOOP: 'ERR_TOO_MANY_REDIRECTS',
  NS_ERROR_NET_HTTP2_SENT_GOAWAY: 'ERR_HTTP2_PROTOCOL_ERROR',
  NS_ERROR_NET_HTTP3_PROTOCOL_ERROR: 'ERR_QUIC_PROTOCOL_ERROR',
  NS_ERROR_NET_INADEQUATE_SECURITY: 'ERR_HTTP2_INADEQUATE_TRANSPORT_SECURITY',
  NS_ERROR_PROXY_CONNECTION_REFUSED: 'ERR_PROXY_CONNECTION_FAILED',
  NS_ERROR_UNKNOWN_PROXY_HOST: 'ERR_PROXY_CONNECTION_FAILED',
  NS_ERROR_PROXY_BAD_GATEWAY: 'ERR_TUNNEL_CONNECTION_FAILED',
  NS_ERROR_PORT_ACCESS_NOT_ALLOWED: 'ERR_UNSAFE_PORT',
  NS_ERROR_UNKNOWN_PROTOCOL: 'ERR_UNKNOWN_URL_SCHEME',
  NS_ERROR_MALFORMED_URI: 'ERR_INVALID_URL',
  NS_ERROR_DOCUMENT_NOT_CACHED: 'ERR_CACHE_MISS',
  NS_ERROR_FILE_NOT_FOUND: 'ERR_FILE_NOT_FOUND',
  NS_ERROR_FILE_ACCESS_DENIED: 'ERR_ACCESS_DENIED',
  NS_ERROR_LOCAL_NETWORK_ACCESS_DENIED: 'ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS',
  NS_ERROR_BLOCKED_BY_POLICY: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_CONTENT_BLOCKED: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_BLOCKED_URI: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_MALWARE_URI: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_PHISHING_URI: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_TRACKING_URI: 'ERR_BLOCKED_BY_CLIENT',
  NS_ERROR_CSP_FORM_ACTION_VIOLATION: 'ERR_BLOCKED_BY_CSP',
  NS_ERROR_CSP_FRAME_ANCESTOR_VIOLATION: 'ERR_BLOCKED_BY_RESPONSE',
  NS_ERROR_XFO_VIOLATION: 'ERR_BLOCKED_BY_RESPONSE',
  NS_ERROR_DOM_CORP_FAILED: 'ERR_BLOCKED_BY_RESPONSE',
  NS_ERROR_DOM_COEP_FAILED: 'ERR_BLOCKED_BY_RESPONSE',
  NS_ERROR_DOM_COOP_FAILED: 'ERR_BLOCKED_BY_RESPONSE',
  // Certificates and safe connections.
  SEC_ERROR_UNKNOWN_ISSUER: 'ERR_CERT_AUTHORITY_INVALID',
  SEC_ERROR_UNTRUSTED_ISSUER: 'ERR_CERT_AUTHORITY_INVALID',
  SEC_ERROR_CA_CERT_INVALID: 'ERR_CERT_AUTHORITY_INVALID',
  MOZILLA_PKIX_ERROR_SELF_SIGNED_CERT: 'ERR_CERT_AUTHORITY_INVALID',
  SEC_ERROR_EXPIRED_CERTIFICATE: 'ERR_CERT_DATE_INVALID',
  SEC_ERROR_EXPIRED_ISSUER_CERTIFICATE: 'ERR_CERT_DATE_INVALID',
  MOZILLA_PKIX_ERROR_NOT_YET_VALID_CERTIFICATE: 'ERR_CERT_DATE_INVALID',
  SEC_ERROR_REVOKED_CERTIFICATE: 'ERR_CERT_REVOKED',
  SEC_ERROR_CERT_SIGNATURE_ALGORITHM_DISABLED: 'ERR_CERT_WEAK_SIGNATURE_ALGORITHM',
  SSL_ERROR_BAD_CERT_DOMAIN: 'ERR_CERT_COMMON_NAME_INVALID',
  SSL_ERROR_UNSUPPORTED_VERSION: 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH',
  SSL_ERROR_PROTOCOL_VERSION_ALERT: 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH',
  SSL_ERROR_NO_CYPHER_OVERLAP: 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH',
}

/** The name of a status. For certificates it stands inside: NS_ERROR_GENERATE_FAILURE(NS_ERROR_MODULE_SECURITY, SEC_ERROR_UNKNOWN_ISSUER). */
function nameOf(status) {
  const name = ChromeUtils.getXPCOMErrorName(status)
  return /MODULE_SECURITY, (\w+)/.exec(name)?.[1] ?? name
}

export function errorTextOf(status) {
  const name = nameOf(status)
  if (ERRORS[name]) return `net::${ERRORS[name]}`
  if (name.startsWith('SSL_')) return 'net::ERR_SSL_PROTOCOL_ERROR'
  return /^(SEC|MOZILLA_PKIX)_/.test(name) ? 'net::ERR_CERT_INVALID' : 'net::ERR_FAILED'
}

/** By the word in the address of the page that says what went wrong (about:neterror?e=…), for a load that never began. */
const PAGES = {
  connectionFailure: 'ERR_CONNECTION_REFUSED',
  deniedPortAccess: 'ERR_UNSAFE_PORT',
  dnsNotFound: 'ERR_NAME_NOT_RESOLVED',
  fileAccessDenied: 'ERR_ACCESS_DENIED',
  fileNotFound: 'ERR_FILE_NOT_FOUND',
  malformedURI: 'ERR_INVALID_URL',
  netInterrupt: 'ERR_CONNECTION_CLOSED',
  netOffline: 'ERR_INTERNET_DISCONNECTED',
  netReset: 'ERR_CONNECTION_RESET',
  netTimeout: 'ERR_CONNECTION_TIMED_OUT',
  nssBadCert: 'ERR_CERT_AUTHORITY_INVALID',
  nssFailure2: 'ERR_SSL_PROTOCOL_ERROR',
  redirectLoop: 'ERR_TOO_MANY_REDIRECTS',
  unknownProtocolFound: 'ERR_UNKNOWN_URL_SCHEME',
}
export const errorTextOfPage = address => `net::${PAGES[/[?&]e=(\w+)/.exec(address)?.[1]] ?? 'ERR_FAILED'}`

/* ---- What a rule has stopped */

const { nsILoadInfo: rule } = Ci

/** Why an answer of another website is not for the page that has asked (CORS). */
const CORS = {
  [rule.BLOCKING_REASON_CORSDISABLED]: 'DisallowedByMode',
  [rule.BLOCKING_REASON_CORSREQUESTNOTHTTP]: 'CorsDisabledScheme',
  [rule.BLOCKING_REASON_CORSMULTIPLEALLOWORIGINNOTALLOWED]: 'MultipleAllowOriginValues',
  [rule.BLOCKING_REASON_CORSMISSINGALLOWORIGIN]: 'MissingAllowOriginHeader',
  [rule.BLOCKING_REASON_CORSNOTSUPPORTINGCREDENTIALS]: 'WildcardOriginNotAllowed',
  [rule.BLOCKING_REASON_CORSALLOWORIGINNOTMATCHINGORIGIN]: 'AllowOriginMismatch',
  [rule.BLOCKING_REASON_CORSMISSINGALLOWCREDENTIALS]: 'InvalidAllowCredentials',
  [rule.BLOCKING_REASON_CORSORIGINHEADERNOTADDED]: 'InvalidResponse',
  [rule.BLOCKING_REASON_CORSEXTERNALREDIRECTNOTALLOWED]: 'RedirectContainsCredentials',
  [rule.BLOCKING_REASON_CORSPREFLIGHTDIDNOTSUCCEED]: 'PreflightInvalidStatus',
  [rule.BLOCKING_REASON_CORSINVALIDALLOWMETHOD]: 'InvalidAllowMethodsPreflightResponse',
  [rule.BLOCKING_REASON_CORSMETHODNOTFOUND]: 'MethodDisallowedByPreflightResponse',
  [rule.BLOCKING_REASON_CORSINVALIDALLOWHEADER]: 'InvalidAllowHeadersPreflightResponse',
  [rule.BLOCKING_REASON_CORSMISSINGALLOWHEADERFROMPREFLIGHT]: 'HeaderDisallowedByPreflightResponse',
}
/** These have a second name when it was the question before the request itself that was not answered well. */
const BEFOREHAND = ['MissingAllowOriginHeader', 'MultipleAllowOriginValues', 'AllowOriginMismatch', 'WildcardOriginNotAllowed', 'InvalidAllowCredentials']
export const beforehand = corsError => (BEFOREHAND.includes(corsError) ? `Preflight${corsError}` : corsError)

/** Why a request has failed: { errorText, blockedReason, corsError }. `reason` is that of the rule that has stopped it (requestBlockingReason of
 * its loadInfo), or 0. */
export function describeFailure(status, reason) {
  // Chrome does not even begin these, so it has no error for them.
  if (reason === rule.BLOCKING_REASON_MIXED_BLOCKED) return { errorText: '', blockedReason: 'mixed-content' }
  const isForbidden = reason >= rule.BLOCKING_REASON_CONTENT_POLICY_GENERAL && reason < rule.BLOCKING_REASON_NOT_SAME_ORIGIN
  if (isForbidden) return { errorText: '', blockedReason: 'csp' }
  // Another extension, and the lists of trackers and dangerous websites.
  const isListed = reason >= rule.BLOCKING_REASON_CLASSIFY_MALWARE_URI && reason < rule.BLOCKING_REASON_MIXED_BLOCKED
  if (isListed || reason === rule.BLOCKING_REASON_EXTENSION_WEBREQUEST) return { errorText: 'net::ERR_BLOCKED_BY_CLIENT', blockedReason: 'other' }
  if (CORS[reason]) return { errorText: 'net::ERR_FAILED', corsError: CORS[reason] }
  const errorText = errorTextOf(status)
  if (nameOf(status) === 'NS_ERROR_DOM_CORP_FAILED') return { errorText, blockedReason: 'corp-not-same-origin' }
  return { errorText, ...(/_BLOCKED_BY_(CLIENT|RESPONSE)$/.test(errorText) ? { blockedReason: 'other' } : {}) }
}

/* ---- What an extension lets fail itself */

/** Chrome's word (Network.ErrorReason) → the engine's name for it, and what is said of the request then. */
const REASONS = {
  Failed: ['NS_ERROR_FAILURE', 'ERR_FAILED'],
  Aborted: ['NS_BINDING_ABORTED', 'ERR_ABORTED'],
  TimedOut: ['NS_ERROR_NET_TIMEOUT', 'ERR_TIMED_OUT'],
  AccessDenied: ['NS_ERROR_FILE_ACCESS_DENIED', 'ERR_ACCESS_DENIED'],
  ConnectionClosed: ['NS_ERROR_NET_INTERRUPT', 'ERR_CONNECTION_CLOSED'],
  ConnectionReset: ['NS_ERROR_NET_RESET', 'ERR_CONNECTION_RESET'],
  ConnectionRefused: ['NS_ERROR_CONNECTION_REFUSED', 'ERR_CONNECTION_REFUSED'],
  ConnectionAborted: ['NS_ERROR_NET_INTERRUPT', 'ERR_CONNECTION_ABORTED'],
  ConnectionFailed: ['NS_ERROR_CONNECTION_REFUSED', 'ERR_CONNECTION_FAILED'],
  NameNotResolved: ['NS_ERROR_UNKNOWN_HOST', 'ERR_NAME_NOT_RESOLVED'],
  InternetDisconnected: ['NS_ERROR_OFFLINE', 'ERR_INTERNET_DISCONNECTED'],
  AddressUnreachable: ['NS_ERROR_CONNECTION_REFUSED', 'ERR_ADDRESS_UNREACHABLE'],
  BlockedByClient: ['NS_ERROR_BLOCKED_BY_POLICY', 'ERR_BLOCKED_BY_CLIENT'],
  BlockedByResponse: ['NS_ERROR_BLOCKED_BY_POLICY', 'ERR_BLOCKED_BY_RESPONSE'],
}
/** { status, errorText } for one of these words, or null when there is no such word. */
export function failureOf(reason) {
  if (!Object.hasOwn(REASONS, reason)) return null
  const [name, error] = REASONS[reason]
  return { status: Cr[name], errorText: `net::${error}` }
}
export const reasonOf = errorText => Object.keys(REASONS).find(reason => `net::${REASONS[reason][1]}` === errorText) ?? 'Failed'
