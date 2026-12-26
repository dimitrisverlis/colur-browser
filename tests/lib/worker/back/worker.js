importScripts('../answer.js', 'parts/small.js', '/large.js')

// Some look up in their first lines whatever they know. If one of these names was missing, nothing here would work.
const looked = [chrome.declarativeContent.onPageChanged, chrome.extensionTypes.DocumentLifecycle.ACTIVE, chrome.system.storage.onAttached]
// And some notice which engine this is, and use its word for the same thing.
chrome.proxy.onError.addListener(() => {})

const events = []
self.addEventListener('install', event => {
  events.push('install')
  event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', event => {
  events.push('activate')
  event.waitUntil(clients.claim())
})
self.addEventListener('message', ({ data, ports: [port], source }) => {
  port?.postMessage(`worker heard ${data.word}`)
  source?.postMessage({ word: 'answer' })
})
chrome.runtime.onConnect.addListener(port => port.onMessage.addListener(word => port.postMessage(`${port.name} heard ${word}`)))
chrome.runtime.onInstalled.addListener(({ reason }) => events.push(`installed: ${reason}`))
// How often it was started.
const counted = chrome.storage.local.get({ starts: 0 }).then(({ starts }) => chrome.storage.local.set({ starts: starts + 1 }))

const panel = []
chrome.sidePanel.onOpened.addListener(({ windowId, ...info }) => panel.push({ opened: info, inWindow: typeof windowId }))
chrome.sidePanel.onClosed.addListener(({ windowId, ...info }) => panel.push({ closed: info, inWindow: typeof windowId }))
const presses = []
chrome.action.onClicked.addListener(({ id }) => presses.push(id))
const buttons = []
chrome.notifications.onButtonClicked.addListener((...what) => buttons.push(what))
const ended = []
chrome.notifications.onClosed.addListener(id => ended.push(id))
const requests = []
chrome.webRequest.onBeforeSendHeaders.addListener(({ initiator, url, frameType }) => void requests.push({ initiator, path: new URL(url).pathname, frameType }), { urls: ['http://127.0.0.1/*'] }, ['requestHeaders', 'extraHeaders'])

const inTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
let opened
const open = where => (opened = chrome.sidePanel.open(where).then(() => 'open', error => error.message))
chrome.commands.onCommand.addListener(async (name, tab) => open({ windowId: tab.windowId }))

/** What a function says that answers by calling a function: [value, the error meanwhile, the error afterwards]. */
const called = (work, ...how) =>
  new Promise(resolve =>
    work(...how, value => {
      const meanwhile = chrome.runtime.lastError
      setTimeout(() => resolve([value === undefined ? 'nothing' : value, meanwhile?.message ?? 'none', String(chrome.runtime.lastError)]))
    }),
  )
const failed = async work => {
  try {
    return { value: await work() }
  } catch (error) {
    return { error: error.message }
  }
}

serve('worker', {
  /* ---- The worker itself */
  imported: () => [fromSmall, alsoFromSmall, globalThis.large.length].join(),
  importMissing: () => failed(() => importScripts('nowhere.js')),
  importOutside: () => failed(() => importScripts('https://example.com/x.js')),
  importBroken: () => failed(() => importScripts('parts/broken.js')),
  place: async () => [location.pathname, (await (await fetch('data.json')).json()).beside, self instanceof ServiceWorkerGlobalScope && self instanceof WorkerGlobalScope && navigator instanceof WorkerNavigator, registration.active.scriptURL.endsWith('/back/worker.js'), typeof chrome.extension.getViews].join(),
  events: () => events,
  async starts() {
    await counted
    return (await chrome.storage.local.get('starts')).starts
  },
  toPages: async word => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    const one = all.find(({ url }) => url === chrome.runtime.getURL('hidden.html'))
    const channel = new MessageChannel()
    const answer = new Promise(resolve => (channel.port1.onmessage = ({ data }) => resolve(data)))
    one.postMessage({ word }, [channel.port2])
    return answer
  },

  /* ---- Its name, its manifest, its words */
  names: async () => ({
    id: chrome.runtime.id,
    self: (await chrome.management.getSelf()).id,
    manifest: Object.keys(chrome.runtime.getManifest()).join(),
    name: chrome.runtime.getManifest().name,
    worker: chrome.runtime.getManifest().background.service_worker,
    version: chrome.runtime.getVersion(),
    back: chrome.identity.getRedirectURL('done'),
    words: chrome.i18n.getMessage('greeting', ['you'], { escapeLt: true }),
  }),

  /* ---- What goes wrong */
  callbacks: async () => ({
    good: await called(chrome.tabs.query, { active: true, status: 'complete', title: 'nowhere' }),
    tab: await called(chrome.tabs.get, 987654),
    window: await called(chrome.windows.get, 987654),
    attach: await called(chrome.debugger.attach, { tabId: 987654 }, '1.3'),
    record: await called(chrome.tabCapture.getMediaStreamId, {}),
    screen: await called((what, back) => chrome.desktopCapture.chooseDesktopMedia(what, back), ['screen']),
    token: await called(chrome.identity.getAuthToken, { interactive: false }),
    proxy: await called(chrome.proxy.settings.set, { value: { mode: 'fixed_servers', rules: { singleProxy: { host: 'example.com' } } } }),
    awake: await called(chrome.power.requestKeepAwake, 'display'),
    discard: (await called(chrome.tabs.discard, 987654))[1],
    enabled: await called(chrome.action.isEnabled, {}),
    menu: [await called(chrome.contextMenus.create, { id: 'one', title: 'One' }), await called(chrome.contextMenus.create, { id: 'one', title: 'One' })],
  }),
  promises: async () => ({
    tab: await failed(() => chrome.tabs.sendMessage(987654, 'hello')),
    window: await failed(() => chrome.windows.update(987654, { focused: true })),
    page: await failed(async () => chrome.scripting.executeScript({ target: { tabId: (await chrome.tabs.query({ url: chrome.runtime.getURL('page.html') }))[0].id }, func: () => 1 })),
    attach: await failed(() => chrome.debugger.attach({ tabId: 987654 }, '1.3')),
  }),
  vpn: async () => (await chrome.proxy.settings.get({})).levelOfControl,
  // The same in the words of the engine.
  otherVpn: () => failed(() => chrome.proxy.settings.set({ value: { proxyType: 'manual', http: 'http://127.0.0.1:9' } })),
  // Whoever does not find the first one manages without it. The second one nobody has allowed.
  none: () => [typeof chrome.fontSettings, typeof chrome.pageCapture].join(),
  want: name => failed(() => chrome.permissions.request({ permissions: [name] })),

  /* ---- Messages */
  sender() {
    return this
  },
  tangled: async () => {
    // Chrome leaves out what JSON does not know. The engine would refuse the whole message.
    const answer = await chrome.runtime.sendMessage({ where: 'hidden', what: 'heard', how: [], extra: { work() {}, proxy: new Proxy({ a: 1 }, {}) } }).catch(error => ({ error: error.message }))
    await chrome.storage.local.set({ odd: { a: 1, work() {} } })
    return [Array.isArray(answer.value), JSON.stringify((await chrome.storage.local.get('odd')).odd)].join()
  },
  silence: () => called(chrome.runtime.sendMessage, { where: 'nobody' }),
  noProgram: () =>
    new Promise(resolve => {
      const port = chrome.runtime.connectNative('com.example.nobody')
      port.onDisconnect.addListener(() => resolve([chrome.runtime.lastError?.message, port.name === undefined ? '' : 'port'].join()))
    }),
  nobody: () =>
    new Promise(resolve => {
      const port = chrome.runtime.connect({ name: 'nobody listens' })
      port.onDisconnect.addListener(() => {
        const meanwhile = chrome.runtime.lastError?.message
        const after = failed(() => port.postMessage('late'))
        setTimeout(async () => resolve([meanwhile, String(chrome.runtime.lastError), (await after).error]))
      })
    }),

  /* ---- The panel */
  openPanel: async () => open({ tabId: (await inTab()).id }),
  opened: () => opened,
  open: where => failed(() => chrome.sidePanel.open(where)),
  close: where => failed(() => chrome.sidePanel.close(where)),
  setPanel: options => failed(() => chrome.sidePanel.setOptions(options)),
  getPanel: where => chrome.sidePanel.getOptions(where),
  setBehavior: how => chrome.sidePanel.setPanelBehavior(how),
  getBehavior: () => chrome.sidePanel.getPanelBehavior(),
  panel: () => panel.splice(0),
  presses: () => presses.splice(0),

  /* ---- The page that nobody sees */
  hide: how => failed(() => chrome.offscreen.createDocument({ url: 'hidden.html', reasons: ['DOM_PARSER'], justification: 'for the test', ...how })),
  unhide: () => failed(() => chrome.offscreen.closeDocument()),
  hidden: async () => ({ has: await chrome.offscreen.hasDocument(), contexts: (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [chrome.runtime.getURL('hidden.html')] })).map(({ contextType, documentUrl }) => [contextType, new URL(documentUrl).pathname].join()) }),
  contexts: async () => (await chrome.runtime.getContexts({})).map(({ contextType }) => contextType).sort().join(),

  /* ---- What is stored */
  managed: async () => [await chrome.storage.managed.get(), await chrome.storage.managed.get({ a: 1 })],
  openSession: yes => chrome.storage.session.setAccessLevel({ accessLevel: yes ? chrome.storage.AccessLevel.TRUSTED_AND_UNTRUSTED_CONTEXTS : 'TRUSTED_CONTEXTS' }),
  sizes: () => [chrome.storage.local.QUOTA_BYTES, chrome.storage.session.QUOTA_BYTES, chrome.storage.sync.QUOTA_BYTES_PER_ITEM, chrome.storage.sync.MAX_ITEMS].join(),
  setSession: value => chrome.storage.session.set({ secret: value }),
  getSession: () => chrome.storage.session.get(),

  /* ---- The rest */
  notify: (...how) => chrome.notifications.create(...how),
  renew: (...how) => chrome.notifications.update(...how),
  allowed: () => chrome.notifications.getPermissionLevel(),
  buttons: () => buttons.splice(0),
  ended: () => ended.splice(0),
  requests: () => requests.splice(0),
  addRules: addRules => chrome.declarativeNetRequest.updateDynamicRules({ addRules }),
  // Which of these a web page can load.
  async pictures(tabId, addresses) {
    const func = all =>
      Promise.all(
        all.map(address => {
          const picture = new Image()
          picture.src = address
          return picture.decode().then(() => address, () => null)
        }),
      )
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: [addresses] })
    return result.filter(Boolean)
  },
  may: async () => [await chrome.permissions.contains({ permissions: ['sidePanel', 'tabs'] }), await chrome.permissions.contains({ permissions: ['pageCapture'] }), await chrome.permissions.contains({ permissions: ['history'] }), (await chrome.permissions.getAll()).permissions.includes('offscreen')].join(),
  alarm: async () => {
    await chrome.alarms.create({ name: 'later', delayInMinutes: 5, persistAcrossSessions: true })
    return (await chrome.alarms.getAll()).map(({ name }) => name).join()
  },
  screens: async () => (await chrome.system.display.getInfo())[0].isPrimary,
  picture: async () => {
    await chrome.action.setIcon({ path: '../pictures/dot.svg' })
    await chrome.action.setPopup({ popup: 'small.html' })
    return new URL(await chrome.action.getPopup({})).pathname
  },
  // A program on this computer.
  call: address =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket(address)
      socket.onmessage = ({ data }) => resolve(data)
      socket.onerror = () => reject(new Error('no connection'))
    }),
  noPopup: () => chrome.action.setPopup({ popup: '' }),
  say: words =>
    new Promise(resolve => {
      const said = []
      chrome.tts.speak(words, { volume: 0, onEvent: ({ type }) => said.push(type) && ['end', 'error', 'interrupted'].includes(type) && resolve(said.join()) })
    }),
  chromeAddress: async () => {
    const tab = await chrome.tabs.create({ url: `chrome-extension://${chrome.runtime.id}/small.html`, active: false })
    let found = []
    for (let tries = 0; tries < 40 && found.length < 1; tries++) {
      await new Promise(resolve => setTimeout(resolve, 50))
      found = await chrome.tabs.query({ url: `chrome-extension://${chrome.runtime.id}/small.html` })
    }
    await chrome.tabs.remove(tab.id)
    return found[0]?.id === tab.id
  },
})
