/* Settings: for whoever knows what these words mean. */

import { list, onOff, prefs } from './setting-kinds.mjs'

const proxy = name => `network.proxy.${name}`
const [TYPE, FILE, NOT] = ['type', 'autoconfig_url', 'no_proxies_on'].map(proxy)
/** The engine's numbers for them. */
const WAYS = { system: 5, none: 0, detect: 4, file: 2, own: 1 }

/** "server:8080", also with an address between brackets. */
function serverFrom(words) {
  const [, host, port] = /^(?:\w+:\/\/)?(\[[\da-f:]+\]|[^\s/:]+):(\d{1,5})\/?$/i.exec(words.trim()) ?? []
  return host && Number(port) > 0 && Number(port) < 65536 ? `${host}:${port}` : null
}

const OWN = ['http', 'ssl', 'socks'].map(proxy)

/** Whoever writes one down wants to use it, and without any there is nothing of one's own to use. */
function useOwn(isWritten) {
  if (isWritten) prefs.set(TYPE, WAYS.own)
  else if (prefs.get(TYPE) === WAYS.own && !OWN.some(name => prefs.get(name))) prefs.reset(TYPE)
}

/** One server for these protocols, as one line. */
const server = (kinds, icon) => ({
  icon,
  isRare: true,
  kind: 'field',
  prefs: kinds.flatMap(one => [proxy(one), proxy(`${one}_port`)]),
  read: () => (prefs.get(proxy(kinds[0])) ? `${prefs.get(proxy(kinds[0]))}:${prefs.get(proxy(`${kinds[0]}_port`))}` : ''),
  write(value) {
    const [, host = '', port = 0] = /^(.*):(\d+)$/.exec(value) ?? []
    for (const one of kinds) {
      prefs.set(proxy(one), host)
      prefs.set(proxy(`${one}_port`), Number(port))
    }
    useOwn(Boolean(value))
  },
  understand: serverFrom,
})

export const settings = {
  hardware: { icon: 'cpu', restart: true, ...onOff('layers.acceleration.disabled', false, true) },
  proxy: list(Object.keys(WAYS), {
    icon: 'router',
    prefs: [TYPE],
    read: () => Object.keys(WAYS).find(one => WAYS[one] === prefs.get(TYPE)) ?? 'system',
    write: value => prefs.set(TYPE, WAYS[value]),
  }),
  ownLook: { icon: 'file-code', kind: 'actions', actions: { open: async () => (await import('./own-look.mjs')).openOwnLook() } },
  certificates: { icon: 'signature', kind: 'actions', actions: { look: async () => (await import('./certificates.mjs')).openCertificates() } },
  engine: {
    icon: 'wrench',
    kind: 'actions',
    actions: { open: () => openTrustedLinkIn('about:config', 'tab') },
  },

  proxyServer: server(['http', 'ssl'], 'server'),
  proxySocks: server(['socks'], 'server'),
  proxyFile: {
    icon: 'file-code',
    isRare: true,
    kind: 'field',
    prefs: [FILE],
    read: () => prefs.get(FILE),
    write(value) {
      prefs.set(FILE, value)
      if (value) prefs.set(TYPE, WAYS.file)
      else if (prefs.get(TYPE) === WAYS.file) prefs.reset(TYPE)
    },
    understand: words => (['http:', 'https:', 'file:', 'data:'].includes(URL.parse(words.trim())?.protocol) ? words.trim() : null),
  },
  proxyNot: {
    icon: 'route-off',
    isRare: true,
    kind: 'field',
    prefs: [NOT],
    read: () => prefs.get(NOT),
    write: value => prefs.set(NOT, value),
    understand: words => words.split(/[\s,;]+/).filter(Boolean).join(', '),
  },
}

export const words = {
  el: {
    hardware: {
      title: 'Χρήση της κάρτας γραφικών',
      hint: 'Κλείστε την μόνο αν βλέπετε προβλήματα στην εικόνα.',
      words: 'gpu επιτάχυνση υλικού',
    },
    proxy: {
      title: 'Proxy',
      hint: 'Ένας άλλος υπολογιστής που στέκεται ανάμεσα σε εσάς και το διαδίκτυο, συνήθως στη δουλειά.',
      options: { system: 'Όπως ο υπολογιστής', none: 'Χωρίς proxy', detect: 'Να βρεθεί μόνο του', file: 'Από αρχείο ρύθμισης', own: 'Αυτό που έγραψα' },
      words: 'διακομιστής μεσολάβησης σύνδεση δίκτυο socks pac',
    },
    ownLook: {
      title: 'Δικό σας CSS',
      hint: 'Κανόνες που αλλάζουν το παράθυρο του browser, για όσους ξέρουν από CSS.',
      actions: { open: 'Άνοιγμα' },
      words: 'userchrome mods στυλ εμφάνιση style stylesheet κώδικας',
    },
    certificates: {
      title: 'Πιστοποιητικά',
      hint: 'Με αυτά κάποιες σελίδες ξέρουν ποιος είστε, για παράδειγμα της δουλειάς σας.',
      actions: { look: 'Δείτε τα' },
      words: 'ψηφιακή υπογραφή certificate p12 pfx αρχή',
    },
    engine: {
      title: 'Όλες οι ρυθμίσεις της μηχανής',
      hint: 'Για ειδικούς. Μια λάθος αλλαγή μπορεί να χαλάσει τον browser.',
      actions: { open: 'Άνοιγμα' },
      words: 'about:config firefox gecko',
    },
    proxyServer: { title: 'Proxy για σελίδες', example: 'server:8080', wrong: 'Χρειάζεται όνομα και αριθμός, για παράδειγμα server:8080', words: 'http https διακομιστής' },
    proxySocks: { title: 'Proxy SOCKS', example: 'server:1080', wrong: 'Χρειάζεται όνομα και αριθμός, για παράδειγμα server:1080', words: 'socks5 διακομιστής' },
    proxyFile: { title: 'Αρχείο ρύθμισης του proxy', example: 'http://server/proxy.pac', wrong: 'Αυτό δεν είναι διεύθυνση αρχείου', words: 'pac autoconfig' },
    proxyNot: { title: 'Χωρίς proxy για', hint: 'Ονόματα με κόμμα ανάμεσά τους.', example: 'localhost, .example.gr', words: 'εξαιρέσεις παράκαμψη' },
  },
  en: {
    hardware: {
      title: 'Use the graphics card',
      hint: 'Turn this off only if the picture has problems.',
      words: 'gpu hardware acceleration',
    },
    proxy: {
      title: 'Proxy',
      hint: 'Another computer that stands between you and the internet, mostly at work.',
      options: { system: 'As the computer', none: 'No proxy', detect: 'Find it by itself', file: 'From a settings file', own: 'The one I wrote' },
      words: 'server connection network socks pac',
    },
    ownLook: {
      title: 'Your own CSS',
      hint: 'Rules that change the window of the browser, for whoever knows CSS.',
      actions: { open: 'Open' },
      words: 'userchrome mods style stylesheet look code',
    },
    certificates: {
      title: 'Certificates',
      hint: 'Some pages know by them who you are, for example those of your work.',
      actions: { look: 'Look at them' },
      words: 'digital signature p12 pfx authority',
    },
    engine: {
      title: 'Every setting of the engine',
      hint: 'For experts. A wrong change can break the browser.',
      actions: { open: 'Open' },
      words: 'about:config firefox gecko',
    },
    proxyServer: { title: 'Proxy for pages', example: 'server:8080', wrong: 'It needs a name and a number, for example server:8080', words: 'http https server' },
    proxySocks: { title: 'SOCKS proxy', example: 'server:1080', wrong: 'It needs a name and a number, for example server:1080', words: 'socks5 server' },
    proxyFile: { title: 'Settings file of the proxy', example: 'http://server/proxy.pac', wrong: 'That is not the address of a file', words: 'pac autoconfig' },
    proxyNot: { title: 'No proxy for', hint: 'Names with a comma between them.', example: 'localhost, .example.com', words: 'exceptions bypass' },
  },
}
