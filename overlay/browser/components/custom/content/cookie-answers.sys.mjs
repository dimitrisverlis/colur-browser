/* Nearly every page begins with a question about cookies. The browser answers «no» by itself, wherever the page
 * offers a «no». The engine can do this, but its list is old: many answers do not fit any more, and a site that
 * has an answer of its own never gets the ones that are for every site. So the old ones go and ours come in. */

import { CookieBannerListService } from 'resource://gre/modules/CookieBannerListService.sys.mjs'

/** Systems that many sites use: the question and its «no». Ours takes the place of an old one with the same name. */
const SYSTEMS = {
  quantcast: ['#qc-cmp2-container, .qc-cmp2-summary-buttons', '#disagree-btn'],
  google: ['.fc-consent-root', '.fc-cta-do-not-consent'],
  cookiebot: ['#CybotCookiebotDialogBodyButtons', '#CybotCookiebotDialogBodyButtonDecline'],
  usercentrics: ['#usercentrics-cmp-ui', '#usercentrics-cmp-ui >>> #deny'],
  cookieyes: ['.cky-consent-container', '.cky-btn-reject'],
  cookiescript: ['.cookiescript_injected', '#cookiescript_reject'],
  osano: ['.osano-cm-window', '.osano-cm-denyAll'],
}

const FACEBOOK = ':is([aria-label="Απόρριψη προαιρετικών cookies"], [aria-label="Decline optional cookies"]):not([aria-disabled])'

/** Sites with a question of their own. */
const SITES = {
  'youtube.com': ['ytd-consent-bump-v2-lightbox', 'ytd-consent-bump-v2-lightbox .eom-button-row ytd-button-renderer:first-child button'],
  'facebook.com': [FACEBOOK, FACEBOOK],
  'instagram.com': ['[role="dialog"]:has(a[href*="/legal/cookies"])', '[role="dialog"]:has(a[href*="/legal/cookies"]) button._a9_1'],
  'telekom.gr': ['#cookie-consent-root', '.cc_button--required'],
  'www.gov.gr': ['section.fixed .govgr-btn-group', 'section.fixed .govgr-btn-group > button:nth-of-type(2)'],
  'ikea.gr': ['.nvcookies', '.nvcookies .consent-reject'],
  'praktiker.gr': ['[role="dialog"][aria-label="Ρυθμίσεις cookies"]', '[role="dialog"][aria-label="Ρυθμίσεις cookies"] .order-2'],
}

const namesIn = selector => selector?.match(/[#.][\w-]+/g) ?? []

/** The engine keeps only plain letters of a selector, so all others are written with their number. */
const plain = selector => selector.replace(/[^\0-\x7f]/g, letter => `\\${letter.codePointAt(0).toString(16)} `)

function insert(id, domains, [question, no]) {
  const rule = Cc['@mozilla.org/cookie-banner-rule;1'].createInstance(Ci.nsICookieBannerRule)
  rule.id = id
  rule.domains = domains
  rule.addClickRule(plain(question), false, Ci.nsIClickRule.RUN_TOP, undefined, plain(no))
  Services.cookieBanners.insertRule(rule)
}

function renew() {
  const { cookieBanners } = Services
  for (const [id, answer] of Object.entries(SYSTEMS)) insert(id, [], answer)

  const { rules } = cookieBanners
  const everywhere = new Set(rules.filter(({ domains }) => !domains.length).flatMap(({ clickRule }) => namesIn(clickRule?.presence)))
  const isOld = ({ domains, clickRule, cookiesOptOut }) =>
    domains.length && (namesIn(clickRule?.presence).some(name => everywhere.has(name)) || !(clickRule?.optOut || cookiesOptOut.length))
  rules.filter(isOld).forEach(rule => cookieBanners.removeRule(rule))

  for (const [site, answer] of Object.entries(SITES)) insert(site, [site], answer)
}

export function answerCookieQuestions() {
  const { importAllRules } = CookieBannerListService.prototype
  CookieBannerListService.prototype.importAllRules = async function () {
    await importAllRules.call(this)
    // It may have been turned off meanwhile.
    if (Services.cookieBanners.isEnabled) renew()
  }
}
