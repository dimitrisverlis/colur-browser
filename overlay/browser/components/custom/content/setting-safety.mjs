/* Settings: what websites learn about somebody, and what is remembered here. */

import { cards, checks, list, onOff, pref, prefs } from './setting-kinds.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { AddonManager: 'resource://gre/modules/AddonManager.sys.mjs' })

const COOKIE_ANSWERS = ['cookiebanners.service.mode', 'cookiebanners.service.mode.privateBrowsing']
const CATEGORY = 'browser.contentblocking.category'

/** The other devices of an account at Mozilla keep the history that they have. */
const hasAccount = () => Boolean(prefs.get('services.sync.username'))

/* ---- Blocking adverts is the work of an extension that people know and trust. */
const BLOCKER = {
  id: 'uBlock0@raymondhill.net',
  address: 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi',
}

async function blockAdverts(value) {
  const blocker = await lazy.AddonManager.getAddonByID(BLOCKER.id)
  if (blocker) return value ? blocker.enable() : blocker.disable()
  if (!value) return undefined
  const install = await lazy.AddonManager.getInstallForURL(BLOCKER.address, { telemetryInfo: { source: 'settings' } })
  return install.install()
}

/* ---- Before a page can open, its name has to be turned into a number. Usually the company of the internet does that, and sees each name. */

const [MODE, SERVICE] = ['network.trr.mode', 'network.trr.uri']
/** The engine would otherwise look by itself whether it wants to do that. */
const OURS = 'doh-rollout.disable-heuristics'
const [OFF, FIRST, ONLY] = [5, 2, 3]
/** Anybody may use these. */
const SERVICES = {
  quad9: 'https://dns.quad9.net/dns-query',
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  mullvad: 'https://dns.mullvad.net/dns-query',
  google: 'https://dns.google/dns-query',
  family: 'https://doh.cleanbrowsing.org/doh/family-filter/',
}
const isLocked = () => [FIRST, ONLY].includes(prefs.get(MODE))
const serviceNow = () => (isLocked() ? prefs.get(SERVICE) : '')

function useService(address) {
  if (!address) return [MODE, SERVICE, OURS].forEach(name => prefs.reset(name))
  prefs.set(SERVICE, address)
  prefs.set(OURS, true)
  return isLocked() || prefs.set(MODE, FIRST)
}

/** One of somebody's own, for example at work. */
const isAddress = words => (/^https:\/\/[^\s/]+\/\S*$/.test(words.trim()) && URL.parse(words.trim())?.href) || null

const CLOSING = 'privacy.clearOnShutdown_v2.'

export const settings = {
  adverts: {
    icon: 'shield',
    kind: 'switch',
    slow: true,
    read: async () => Boolean((await lazy.AddonManager.getAddonByID(BLOCKER.id))?.isActive),
    write: blockAdverts,
    failed: () => say(text.guide.advertsFailed, { picture: 'triangle-alert' }),
  },
  tracking: cards(['standard', 'strict'], {
    icon: 'eye-off',
    ...pref(CATEGORY),
    read: () => (prefs.get(CATEGORY) === 'strict' ? 'strict' : 'standard'),
    changed: () => prefs.get(CATEGORY) === 'strict',
    reset: () => prefs.set(CATEGORY, 'standard'),
  }),
  cookies: {
    icon: 'cookie',
    kind: 'switch',
    prefs: COOKIE_ANSWERS,
    read: () => COOKIE_ANSWERS.every(name => prefs.get(name)),
    write: value => COOKIE_ANSWERS.forEach(name => prefs.set(name, value ? 1 : 0)),
  },
  httpsOnly: { icon: 'lock', ...onOff('dom.security.https_only_mode') },
  forget: { icon: 'trash-2', kind: 'actions', actions: { choose: async () => (await import('./clear.mjs')).openClear() }, hasMore: hasAccount },
  forgetOnClose: { icon: 'log-out', ...onOff('privacy.sanitize.sanitizeOnShutdown'), hasMore: hasAccount },
  siteData: { icon: 'hard-drive', kind: 'actions', actions: { look: async () => (await import('./site-data.mjs')).openSiteData() } },

  closingClears: checks(
    { pages: `${CLOSING}browsingHistoryAndDownloads`, signIns: `${CLOSING}cookiesAndStorage`, cache: `${CLOSING}cache`, forms: `${CLOSING}formdata`, answers: `${CLOSING}siteSettings` },
    { icon: 'list-checks', isRare: true },
  ),
  keepHistory: { icon: 'history', isRare: true, ...onOff('places.history.enabled') },
  noSelling: { icon: 'hand', isRare: true, ...onOff('privacy.globalprivacycontrol.enabled') },
  fingerprint: { icon: 'fingerprint', isRare: true, ...onOff('privacy.fingerprintingProtection') },
  dns: list(() => [...['', ...Object.values(SERVICES)].map(value => ({ value, name: Object.keys(SERVICES).find(one => SERVICES[one] === value) })), ...(isLocked() && !Object.values(SERVICES).includes(serviceNow()) ? [{ value: serviceNow(), title: serviceNow() }] : [])], {
    icon: 'signpost',
    isRare: true,
    prefs: [MODE, SERVICE],
    read: serviceNow,
    write: useService,
    reset: () => useService(''),
  }),
  dnsOwn: {
    icon: 'server',
    isRare: true,
    kind: 'field',
    prefs: [MODE, SERVICE],
    read: () => (Object.values(SERVICES).includes(serviceNow()) ? '' : serviceNow()),
    write: useService,
    understand: isAddress,
    // It stands there already as the one that was chosen above.
    changed: () => false,
  },
  dnsOnly: {
    icon: 'lock',
    isRare: true,
    kind: 'switch',
    prefs: [MODE],
    read: () => prefs.get(MODE) === ONLY,
    write(value) {
      if (value && !isLocked()) useService(SERVICES.quad9)
      prefs.set(MODE, value ? ONLY : isLocked() ? FIRST : OFF)
    },
    changed: () => prefs.get(MODE) === ONLY,
    reset: () => prefs.set(MODE, FIRST),
  },
}

export const words = {
  el: {
    adverts: {
      title: 'Μπλοκάρισμα διαφημίσεων',
      hint: 'Με το δωρεάν uBlock Origin, από τη σελίδα προσθέτων της Mozilla.',
      words: 'διαφήμιση adblock ublock αναδυόμενα popup',
    },
    tracking: {
      title: 'Προστασία από παρακολούθηση',
      options: { standard: 'Κανονική', strict: 'Δυνατή' },
      notes: {
        standard: 'Όλες οι σελίδες δείχνουν σωστά.',
        strict: 'Μπλοκάρει περισσότερα. Κάποιες σελίδες μπορεί να μη δείχνουν σωστά.',
      },
      words: 'cookies trackers ιδιωτικότητα',
    },
    cookies: {
      title: 'Απάντηση «όχι» στα cookies',
      hint: 'Ο browser απαντά μόνος του, όπου η σελίδα έχει κουμπί για «όχι».',
      words: 'συγκατάθεση απόρριψη αποδοχή ερώτηση banner',
    },
    httpsOnly: {
      title: 'Μόνο ασφαλείς συνδέσεις',
      hint: 'Σας ρωτάμε πριν ανοίξει μια σελίδα που δεν είναι ασφαλής.',
      words: 'https κλειδαριά',
    },
    forget: {
      title: 'Διαγραφή ιστορικού',
      hint: 'Σελίδες που είδατε, συνδέσεις, προσωρινά αρχεία. Διαλέγετε τι θα σβηστεί και από πότε.',
      more: 'Στις άλλες συσκευές του λογαριασμού σας στη Mozilla μπορεί να μείνει.',
      actions: { choose: 'Διαλέξτε' },
      words: 'καθαρισμός cookies cache προσωρινά σβήσιμο',
    },
    forgetOnClose: {
      title: 'Διαγραφή κάθε φορά που κλείνετε τον browser',
      hint: 'Θα χρειάζεται να συνδέεστε ξανά στις σελίδες σας, εκτός από όσες έχετε πει ότι μένουν.',
      more: 'Το ιστορικό μπορεί να μείνει στις άλλες συσκευές του λογαριασμού σας στη Mozilla.',
      words: 'ιστορικό έξοδος cookies',
    },
    siteData: {
      title: 'Τι κρατούν οι σελίδες εδώ',
      hint: 'Συνδέσεις και αρχεία, και πόσο πιάνει η καθεμία. Εδώ λέτε και ποιες μένουν όταν σβήνονται οι άλλες.',
      actions: { look: 'Δείτε τα' },
      words: 'cookies δεδομένα χώρος αποθήκευση εξαιρέσεις storage',
    },
    closingClears: {
      title: 'Τι σβήνεται όταν κλείνετε τον browser',
      hint: 'Όταν είναι ανοιχτή η διαγραφή στο κλείσιμο.',
      options: { pages: 'Ιστορικό', signIns: 'Συνδέσεις και cookies', cache: 'Προσωρινά αρχεία', forms: 'Όσα γράψατε σε πεδία', answers: 'Άδειες σελίδων' },
      words: 'έξοδος καθαρισμός cache φόρμες',
    },
    keepHistory: {
      title: 'Να κρατιέται ιστορικό',
      hint: 'Αλλιώς δεν θυμάται καμία σελίδα που ανοίγετε από εδώ και πέρα.',
      words: 'ποτέ ιστορικό remember history',
    },
    noSelling: {
      title: '«Μην πουλάτε τα στοιχεία μου»',
      hint: 'Το λέει ο browser σε κάθε σελίδα. Σε κάποιες χώρες είναι υποχρεωμένες να το δεχτούν.',
      words: 'gpc global privacy control do not track προσωπικά δεδομένα',
    },
    fingerprint: {
      title: 'Να μην αναγνωρίζουν τη συσκευή σας',
      hint: 'Οι σελίδες μαθαίνουν λιγότερα για τον υπολογιστή σας. Κάποιες μπορεί να μη δείχνουν σωστά.',
      words: 'fingerprinting αποτύπωμα παρακολούθηση',
    },
    dns: {
      title: 'Ποιος βρίσκει τις διευθύνσεις των σελίδων',
      hint: 'Σε μια τέτοια υπηρεσία η ερώτηση πηγαίνει κλειδωμένη, και δεν τη βλέπει η εταιρεία του διαδικτύου σας.',
      none: 'Η εταιρεία του διαδικτύου σας',
      options: { quad9: 'Quad9, και μπλοκάρει επικίνδυνες σελίδες', cloudflare: 'Cloudflare', mullvad: 'Mullvad', google: 'Google', family: 'CleanBrowsing, και μπλοκάρει σελίδες για ενήλικες' },
      words: 'dns doh https οικογένεια παιδιά φίλτρο secure',
    },
    dnsOwn: { title: 'Άλλη τέτοια υπηρεσία', hint: 'Για παράδειγμα της δουλειάς σας.', example: 'https://…', wrong: 'Αρχίζει με https:// και έχει κάτι μετά το όνομα', words: 'dns doh διακομιστής server' },
    dnsOnly: { title: 'Μόνο με αυτή την υπηρεσία', hint: 'Αν δεν απαντά, δεν ανοίγει καμία σελίδα.', words: 'dns doh αυστηρά strict' },
  },
  en: {
    adverts: {
      title: 'Block adverts',
      hint: 'With the free uBlock Origin, from Mozilla’s extension site.',
      words: 'ads adblock ublock popup',
    },
    tracking: {
      title: 'Protection against tracking',
      options: { standard: 'Standard', strict: 'Strong' },
      notes: { standard: 'Every page looks right.', strict: 'Blocks more. Some pages may not look right.' },
      words: 'cookies trackers privacy',
    },
    cookies: {
      title: 'Say “no” to cookies',
      hint: 'The browser answers by itself, wherever the page has a button for “no”.',
      words: 'consent reject accept question banner',
    },
    httpsOnly: {
      title: 'Only safe connections',
      hint: 'We ask you before a page opens that is not safe.',
      words: 'https lock',
    },
    forget: {
      title: 'Clear history',
      hint: 'Pages you saw, sign-ins, temporary files. You choose what goes, and since when.',
      more: 'It can stay on the other devices of your Mozilla account.',
      actions: { choose: 'Choose' },
      words: 'clean cookies cache delete',
    },
    forgetOnClose: {
      title: 'Clear it every time you close the browser',
      hint: 'You will have to sign in to your pages again, except for those that you have said stay.',
      more: 'The history can stay on the other devices of your Mozilla account.',
      words: 'history exit cookies',
    },
    siteData: {
      title: 'What pages keep here',
      hint: 'Sign-ins and files, and how much room each one takes. Here you also say which ones stay when the others are cleared.',
      actions: { look: 'Look at it' },
      words: 'cookies data storage room exceptions',
    },
    closingClears: {
      title: 'What goes when you close the browser',
      hint: 'While clearing at the end is on.',
      options: { pages: 'History', signIns: 'Sign-ins and cookies', cache: 'Temporary files', forms: 'What you wrote into fields', answers: 'What pages may do' },
      words: 'exit clean cache forms',
    },
    keepHistory: { title: 'Keep a history', hint: 'Otherwise it remembers no page that you open from now on.', words: 'never remember' },
    noSelling: {
      title: '“Do not sell my data”',
      hint: 'The browser says so to every page. In some countries they have to accept it.',
      words: 'gpc global privacy control do not track personal',
    },
    fingerprint: {
      title: 'Make your device hard to recognise',
      hint: 'Pages learn less about your computer. Some may not look right.',
      words: 'fingerprinting tracking',
    },
    dns: {
      title: 'Who finds the addresses of pages',
      hint: 'With such a service the question travels locked, and your internet company does not see it.',
      none: 'Your internet company',
      options: { quad9: 'Quad9, and it blocks dangerous pages', cloudflare: 'Cloudflare', mullvad: 'Mullvad', google: 'Google', family: 'CleanBrowsing, and it blocks pages for adults' },
      words: 'dns doh https family children filter secure',
    },
    dnsOwn: { title: 'Another such service', hint: 'For example the one at your work.', example: 'https://…', wrong: 'It begins with https:// and has something after the name', words: 'dns doh server' },
    dnsOnly: { title: 'Only with this service', hint: 'When it does not answer, no page opens.', words: 'dns doh strict' },
  },
}
