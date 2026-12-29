/* What Chrome gives to extensions and this engine does not, written with what the engine has. It runs in a page of the
 * extension or beside its scripts in a web page, with their rights and before them (webstore-scripts.sys.mjs). What is
 * different in the web page itself stands in webstore-beside.js. Whatever has to be remembered while the background sleeps, or
 * needs more rights, is asked of the browser itself (webstore-parent.js).
 *
 * The first part really does the work. What cannot be done here says so when it is called, so that the rest of an
 * extension goes on. Many of them listen to everything they know in their first lines, and one missing name there
 * would stop them completely. */
;(() => {
  // Some extensions take global names away later.
  const {
    Array, Date, Error, Event, EventTarget, JSON, MessagePort, Object, Promise, Proxy, Response, Set, String, TypeError, URL, Uint8Array, WeakMap,
    crypto, fetch, setTimeout, structuredClone, window,
  } = globalThis
  const { ask, events, failureOf, id, importScripts, isPressed, manifest, mendRules, place, session, worker } = globalThis.__webstore
  delete globalThis.__webstore

  const put = (owner, key, value) => Object.defineProperty(owner, key, { value, configurable: true, enumerable: true, writable: true })

  // What the engine gives.
  const { chrome } = globalThis
  if (!chrome?.runtime) return
  const { getManifest } = chrome.runtime
  // Scripts in web pages, pages of the extension inside them and in the developer tools have only a few functions.
  const beside = ['script', 'frame'].includes(place)
  const own = !beside && place !== 'tools'
  const background = place === 'background'
  const home = chrome.runtime.getURL('')
  // Parts of ours are there from the beginning or not at all. Nobody can add them later.
  const { permissions: given = [] } = manifest
  const may = name => given.includes(name)

  /* ---- Tools */

  /** Something one can listen to. Here it is only heard when somebody calls `tell`. */
  const event = () => {
    const all = new Set()
    return {
      addListener: listener => void all.add(listener),
      removeListener: listener => void all.delete(listener),
      hasListener: listener => all.has(listener),
      tell: (...what) => [...all].forEach(listener => listener(...what)),
    }
  }

  let why = null
  /** Calls somebody while lastError says what went wrong. */
  const tellWhy = (error, work) => {
    why = error
    try {
      work()
    } finally {
      why = null
    }
  }

  /** Answers with a promise, or to a function at the end, as Chrome does. */
  const answers =
    work =>
    (...how) => {
      const callback = typeof how.at(-1) === 'function' ? how.pop() : null
      const answer = worded((async () => work(...how))())
      if (!callback) return answer
      answer.then(
        value => callback(value),
        error => tellWhy(error, callback),
      )
    }
  const fails = words =>
    answers(() => {
      throw new Error(words)
    })
  const cannot = what => fails(`${what} is not available in this browser.`)
  const nothing = answers(() => {})

  /** Adds names that are not there yet. What the engine has always counts more. */
  const add = (owner, parts) => {
    for (const [key, value] of Object.entries(parts)) if (owner[key] === undefined) put(owner, key, value)
  }
  /** Puts a function of ours around one of the engine's. */
  const wrap = (owner, key, around) => {
    if (typeof owner?.[key] === 'function') owner[key] = around(owner[key].bind(owner))
  }
  /** Puts something of ours between what happens and those who listen to it. */
  const between = (happening, around) => {
    const ours = new WeakMap()
    const of = listener => {
      if (typeof listener !== 'function') return listener
      if (!ours.has(listener)) ours.set(listener, around(listener))
      return ours.get(listener)
    }
    for (const key of ['addListener', 'removeListener', 'hasListener']) wrap(happening, key, work => (listener, ...how) => work(of(listener), ...how))
  }
  const names = (...all) => Object.fromEntries(all.map(one => [one.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase(), one]))
  /** Pages of the browser itself and of extensions. */
  const isInside = address => /^chrome(-extension)?:/.test(address)

  /** What is different in the parts of the engine. It is done when somebody first asks for a part: most pages need only a
   * few, and some parts come only after a person has said yes. */
  const changes = {}
  const change = (part, work) => void (changes[part] ??= []).push(work)
  /** Parts that the engine has not. */
  const offers = {}

  /* ---- What went wrong, in Chrome's words. Extensions look for some of them. */

  const WORDS = [
    [/^Invalid tab ID: (.+)$/, 'No tab with id: $1.'],
    [/^Invalid window ID: (.+)$/, 'No window with id: $1.'],
    [/^The menu id (.+) already exists in menus.create\.$/, 'Cannot create item with duplicate id $1'],
    [/^Attempt to postMessage on disconnected port$/, 'Attempting to use a disconnected port object'],
    [/^Requires user interaction$/, 'User interaction required.'],
    [/^User cancelled or denied access\.$/, 'The user did not approve access.'],
    [/^Missing host permission for the tab.*/, 'Cannot access contents of the page. Extension manifest must request permission to access the respective host.'],
    [
      /^Promised response from onMessage listener went out of scope$/,
      'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received',
    ],
  ]
  const inWords = error => {
    const words = WORDS.reduce((text, [theirs, chromes]) => text.replace(theirs, chromes), String(error?.message))
    return words === error?.message ? error : new Error(words)
  }
  /** What a function of the engine answers, with Chrome's words when it fails. */
  const worded = answer =>
    typeof answer?.catch === 'function'
      ? answer.catch(error => {
          throw inWords(error)
        })
      : answer

  change('runtime', runtime => {
    // The engine finishes this one only when somebody asks for it.
    void runtime.lastError
    const { get } = Object.getOwnPropertyDescriptor(runtime, 'lastError')
    const lastError = () => {
      const error = why ?? get.call(runtime)
      return error ? { message: inWords(error).message } : undefined
    }
    Object.defineProperty(runtime, 'lastError', { get: lastError, configurable: true, enumerable: true })
  })

  /* ---- Its name: 32 letters in Chrome. The engine adds something to them. */

  const name = id.slice(0, 32)
  const short = one => (one?.endsWith?.(id.slice(32)) ? one.slice(0, 32) : one)
  const long = one => (/^[a-p]{32}$/.test(one) ? one + id.slice(32) : one)
  const isLetters = one => typeof one === 'string' && long(one) !== one

  change('runtime', runtime => put(runtime, 'id', name))
  change('management', management => {
    const shorten = one => (one ? { ...one, id: short(one.id) } : one)
    const all = found => (Array.isArray(found) ? found.map(shorten) : shorten(found))
    for (const key of ['get', 'getAll', 'getSelf', 'setEnabled']) wrap(management, key, work => answers(async (...how) => all(await work(...how.map(long)))))
    for (const key of ['onDisabled', 'onEnabled', 'onInstalled', 'onUninstalled']) between(management[key], listener => one => listener(shorten(one)))
  })

  /** Its own pages begin with another address here. Claude and others ask by the one of Chrome whether a message comes from such a page:
   * sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`). That is so, and this question gets a yes. The address itself stays what it is,
   * because even more of them compare it with chrome.runtime.getURL(''). */
  if (own) {
    const CHROMES = `chrome-extension://${name}`
    const { startsWith } = String.prototype
    const isMeant = (words, what, ...how) =>
      typeof what === 'string' && startsWith.call(what, CHROMES) && startsWith.call(words, home.slice(0, -1) + what.slice(CHROMES.length), ...how)
    // A method like this has no more to it than the real one. Some look for that.
    const { startsWith: mended } = {
      startsWith(what, ...how) {
        return startsWith.call(this, what, ...how) || isMeant(this, what, ...how)
      },
    }
    Object.defineProperty(String.prototype, 'startsWith', { value: mended, configurable: true, writable: true })
  }

  /** An address inside the extension, also when somebody has written it down as Chrome calls it. Pictures find their way by
   * themselves (webstore-addresses.sys.mjs). */
  const real = address => (typeof address === 'string' || address instanceof URL ? String(address).replace(`chrome-extension://${name}/`, home) : address)
  /** Chrome counts the names of files from the top of the package, and the engine from the page that calls. */
  const full = file => URL.parse(real(file), home)?.href ?? file
  /** The same for places that take only files of the package: /folder/file.js */
  const fromTop = file => full(file).slice(home.length - 1)
  /** Here Chrome keeps the small pictures of websites. They are no files, so they need its own word. A person can also allow
   * them later. Until then the browser itself says no. */
  const ICONS = `chrome-extension://${name}/_favicon/`
  const hasIcons = may('favicon') || Boolean(manifest.optional_permissions?.includes('favicon'))
  globalThis.fetch = (what, ...how) => (hasIcons && String(what).startsWith(ICONS) ? icon(what) : fetch(real(what), ...how))
  const icon = async address => {
    const { pageUrl, size } = Object.fromEntries(new URL(address).searchParams)
    const signs = await ask('icon', pageUrl, Number(size))
    return new Response(Uint8Array.from(signs, sign => sign.charCodeAt()), { headers: { 'content-type': 'image/png' } })
  }
  if (hasIcons) {
    const START = /^\/?_favicon\//
    change('runtime', runtime => wrap(runtime, 'getURL', get => file => (START.test(file) ? file.replace(START, ICONS) : get(file))))
  }
  // What stands in a frame is opened by the main process, and there nobody knows Chrome's word.
  {
    const { prototype: frame } = window.HTMLIFrameElement
    const { setAttribute } = window.Element.prototype
    const src = Object.getOwnPropertyDescriptor(frame, 'src')
    const set = function (address) {
      src.set.call(this, real(address))
    }
    Object.defineProperty(frame, 'src', { ...src, set })
    put(frame, 'setAttribute', function (key, value) {
      setAttribute.call(this, key, String(key).toLowerCase() === 'src' ? real(value) : value)
    })
  }

  /* ---- The extension sees its own manifest as its maker wrote it, in the language of the person */

  change('runtime', runtime => {
    const translated = words => words.replace(/__MSG_([\w@]+)__/g, (_, message) => chrome.i18n.getMessage(message))
    let whole
    runtime.getManifest = () => {
      whole ??= JSON.parse(JSON.stringify(manifest), (key, value) => (typeof value === 'string' ? translated(value) : value))
      return structuredClone(whole)
    }
    add(runtime, { getVersion: () => manifest.version })
  })

  /* ---- Messages. Chrome sends them as JSON. The engine copies more, but refuses the whole message when one thing in it
   * cannot be copied, such as a function. */

  const inJson = message => JSON.parse(JSON.stringify(message) ?? 'null')
  /** Sends it as it is, and only when the engine refuses, as JSON. To look before would take as long as to send it. */
  const sent = (message, send) => {
    const again = error => {
      if (!/could not be cloned/.test(error?.message)) throw error
      return send(inJson(message))
    }
    try {
      const answer = send(message)
      return typeof answer?.catch === 'function' ? answer.catch(again) : answer
    } catch (error) {
      return again(error)
    }
  }
  /** An answer has only one try. */
  const plain = message => {
    if (typeof message !== 'function' && (typeof message !== 'object' || !message)) return message
    try {
      structuredClone(message)
      return message
    } catch {
      return inJson(message)
    }
  }

  /** A panel and a question for more permissions need a press. In Chrome it counts for some seconds, also when it was made in
   * another page of the extension or in a web page and a message comes from there. The browser itself keeps the time. */
  const needsPress = may('sidePanel') || manifest.optional_permissions || manifest.optional_host_permissions
  const press = () => {
    if (needsPress && isPressed()) ask('press')
  }

  const from = sender => {
    sender.id = short(sender.id)
    sender.documentLifecycle ??= 'active'
    return sender
  }

  const known = new WeakMap()
  /** The end of a connection. While somebody hears that it has ended, lastError says why. */
  const port = (one, usual) => {
    if (known.has(one)) return one
    known.set(one, true)
    if (one.sender) from(one.sender)
    wrap(one, 'postMessage', post => message => {
      press()
      try {
        sent(message, post)
      } catch (error) {
        throw inWords(error)
      }
    })
    between(one.onDisconnect, listener => () => tellWhy(one.error ?? (usual && new Error(usual)), () => listener(one)))
    return one
  }

  /** The answer to a message. Whoever has given a function hears it as an error when nobody answers. */
  const answered = (answer, callback) => {
    if (!callback) return worded(answer)
    answer.then(
      value => (value === undefined ? tellWhy(new Error('The message port closed before a response was received.'), callback) : callback(value)),
      error => tellWhy(error, callback),
    )
  }

  change('runtime', runtime => {
    wrap(runtime, 'sendMessage', send => (...how) => {
      const callback = typeof how.at(-1) === 'function' ? how.pop() : null
      // (message), (id, message) or either of them with options at the end. The engine guesses less when it gets all three.
      const isTo = how.length > 2 || (how.length === 2 && (how[0] == null || isLetters(how[0])))
      const [to, message] = isTo ? how : [null, how[0]]
      press()
      return answered(sent(message, one => send(to ? long(to) : null, one, {})), callback)
    })
    wrap(runtime, 'connect', connect => (...how) => {
      press()
      return port(connect(...how.map(long)))
    })
    wrap(runtime, 'connectNative', connect => (...how) => port(connect(...how), 'Native host has exited.'))
    for (const key of ['onMessage', 'onMessageExternal', 'onUserScriptMessage']) {
      between(runtime[key], listener => (message, sender, answer) => {
        // An answer without a value is one all the same.
        const said = listener(message, from(sender), (value = null) => answer(plain(value)))
        return typeof said?.then === 'function' ? Promise.resolve(said).then((value = null) => plain(value)) : said
      })
    }
    for (const key of ['onConnect', 'onConnectExternal', 'onUserScriptConnect']) between(runtime[key], listener => one => listener(port(one)))
  })
  change('tabs', tabs => {
    wrap(tabs, 'sendMessage', send => (tab, message, ...how) => {
      const callback = typeof how.at(-1) === 'function' ? how.pop() : null
      return answered(sent(message, one => send(tab, one, ...how)), callback)
    })
    wrap(tabs, 'connect', connect => (...how) => port(connect(...how)))
  })

  /* ---- What is stored. Here too the engine refuses what it cannot copy. */

  const STORAGE = ['clear', 'get', 'getBytesInUse', 'getKeys', 'remove', 'set']
  change('storage', storage => {
    for (const key of ['local', 'session', 'sync']) wrap(storage[key], 'set', set => answers(items => sent(items, set)))
    // Scripts in web pages always reach the others here.
    const open = answers(({ accessLevel }) => ask('openSession', accessLevel === 'TRUSTED_AND_UNTRUSTED_CONTEXTS'))
    if (own) for (const key of ['local', 'session', 'sync']) add(storage[key], { setAccessLevel: key === 'session' ? open : nothing })
    add(storage, { AccessLevel: names('TRUSTED_CONTEXTS', 'TRUSTED_AND_UNTRUSTED_CONTEXTS') })
    // By these numbers some cut into pieces what is too long, and put it together again. The engine keeps to them as well.
    add(storage.local, { QUOTA_BYTES: 10_485_760 })
    if (own) add(storage.session, { QUOTA_BYTES: 10_485_760 })
    add(storage.sync, { QUOTA_BYTES: 102_400, QUOTA_BYTES_PER_ITEM: 8192, MAX_ITEMS: 512, MAX_WRITE_OPERATIONS_PER_HOUR: 1800, MAX_WRITE_OPERATIONS_PER_MINUTE: 120 })
    // Settings by a company. Whoever has none hears nothing in Chrome, and an error here.
    const usual = keys => (keys && typeof keys === 'object' && !Array.isArray(keys) ? { ...keys } : {})
    wrap(storage.managed, 'get', get => answers((keys = null) => get(keys).catch(() => usual(keys))))
  })

  /* ---- The background script is written as a worker. Here it runs in a page. */

  /** Hands a message over to another window of the extension, as a worker and its pages do. */
  const hand = (window, target, message, how, source) => {
    const transfer = Array.isArray(how) ? how : (how?.transfer ?? [])
    const { data, ports } = window.structuredClone({ data: message, ports: transfer.filter(one => one instanceof MessagePort) }, { transfer })
    const said = Object.assign(new window.MessageEvent('message', { data, ports, origin: location.origin }), { waitUntil() {} })
    Object.defineProperty(said, 'source', { value: source })
    window.setTimeout(() => {
      target.dispatchEvent(said)
      if (target !== window) target.onmessage?.(said)
    })
  }

  if (worker) {
    const { getViews } = chrome.extension
    const { getBackgroundPage } = chrome.runtime
    /** One of its pages, as its worker sees it. */
    const client = view => ({
      id: (known.has(view) ? known : known.set(view, crypto.randomUUID())).get(view),
      type: 'window',
      frameType: view.parent === view ? 'top-level' : 'nested',
      url: view.location.href,
      visibilityState: view.document.visibilityState,
      focused: view.document.hasFocus(),
      focus: async () => view.focus(),
      postMessage: (message, how) => hand(view, view.navigator.serviceWorker, message, how, null),
    })
    const active = Object.assign(new EventTarget(), {
      state: 'activated',
      scriptURL: worker,
      async postMessage(message, how) {
        const window = background ? globalThis : await getBackgroundPage()
        hand(window, window, message, how, background ? active : client(globalThis))
      },
    })
    const registration = Object.assign(new EventTarget(), {
      active,
      scope: home,
      update: async () => registration,
      unregister: async () => true,
      async showNotification(title, { body = '', icon = '' } = {}) {
        await chrome.notifications?.create({ type: 'basic', title, message: body, iconUrl: icon })
      },
      getNotifications: async () => [],
      pushManager: { getSubscription: async () => null, subscribe: cannot('Push') },
    })

    if (background) {
      const only = what =>
        class {
          static [Symbol.hasInstance] = one => one === what
        }
      const clients = () => getViews().filter(view => view !== globalThis).map(client)
      add(globalThis, {
        importScripts,
        skipWaiting: async () => {},
        clients: {
          claim: async () => {},
          get: async one => clients().find(({ id }) => id === one),
          matchAll: async ({ type = 'window' } = {}) => (['window', 'all'].includes(type) ? clients() : []),
          openWindow: async url => void (await chrome.tabs.create({ url })),
        },
        registration,
        serviceWorker: active,
        // By these scripts ask whether they run in a worker.
        ServiceWorkerGlobalScope: only(globalThis),
        WorkerGlobalScope: only(globalThis),
        WorkerLocation: only(location),
        WorkerNavigator: only(navigator),
      })
      // A worker hears this once, when it is new, and not each time it is woken.
      const isNew = ask('isNew')
      addEventListener('load', async () => {
        if (!(await isNew)) return
        for (const type of ['install', 'activate']) {
          const happening = Object.assign(new Event(type), { waitUntil() {}, addRoutes: async () => {} })
          dispatchEvent(happening)
          globalThis[`on${type}`]?.(happening)
        }
      })

      // These work in a worker too and keep it awake. The engine does not notice them.
      let last = 0
      const stay = () => {
        if (Date.now() - last < 10_000) return
        last = Date.now()
        ask('stay')
      }
      globalThis.WebSocket = class WebSocket extends globalThis.WebSocket {
        constructor(...how) {
          super(...how)
          this.addEventListener('message', stay)
        }
        send(data) {
          stay()
          super.send(data)
        }
      }
      change('storage', ({ local }) => STORAGE.forEach(key => wrap(local, key, work => (...how) => (stay(), work(...how)))))
      // What Chrome does not give to a worker. Some ask by this where they are.
      change('extension', extension => ['getBackgroundPage', 'getViews'].forEach(key => delete extension[key]))
      change('runtime', runtime => ['getBackgroundPage', 'getDocumentId'].forEach(key => delete runtime[key]))
    } else {
      // The other pages of the extension talk to the worker. But it does not stand between them and what they load, and by
      // `controller` they would see that.
      add(navigator, {
        serviceWorker: Object.assign(new EventTarget(), {
          controller: null,
          onmessage: null,
          ready: Promise.resolve(registration),
          register: async () => registration,
          getRegistration: async () => registration,
          getRegistrations: async () => [registration],
        }),
      })
      change('extension', extension => void (extension.getBackgroundPage = () => null))
      change('runtime', runtime => void (runtime.getBackgroundPage = fails('You do not have a background page.')))
    }
  }

  /* ---- The panel at the side */

  if (own && may('sidePanel')) {
    offers.sidePanel = {
      open: answers(where => {
        press()
        return ask('showPanel', where)
      }),
      close: answers(where => ask('hidePanel', where)),
      setOptions: answers(options => ask('setPanel', options)),
      getOptions: answers((where = {}) => ask('getPanel', where)),
      setPanelBehavior: answers(({ openPanelOnActionClick: yes }) => (yes === undefined ? null : ask('setPanelOnButton', yes))),
      getPanelBehavior: answers(async () => ({ openPanelOnActionClick: await ask('isPanelOnButton') })),
      onOpened: events.onPanelOpened,
      onClosed: events.onPanelClosed,
    }
  }

  /* ---- A page that nobody sees, for what a worker cannot do */

  if (own && may('offscreen')) {
    const Reason = names(
      'TESTING', 'AUDIO_PLAYBACK', 'IFRAME_SCRIPTING', 'DOM_SCRAPING', 'BLOBS', 'DOM_PARSER', 'USER_MEDIA', 'DISPLAY_MEDIA', 'WEB_RTC',
      'CLIPBOARD', 'LOCAL_STORAGE', 'WORKERS', 'BATTERY_STATUS', 'MATCH_MEDIA', 'GEOLOCATION',
    )
    offers.offscreen = {
      Reason,
      createDocument: answers(({ url, reasons: given }) => {
        const isRight = given?.length && given.every(reason => reason in Reason)
        if (!isRight) throw new TypeError("Error at property 'reasons': it needs at least one of offscreen.Reason.")
        const address = full(url)
        if (!address.startsWith(home)) throw new Error('Invalid URL.')
        return ask('openHidden', address, given)
      }),
      closeDocument: answers(() => ask('closeHidden')),
      hasDocument: answers(() => ask('hasHidden')),
    }
  }
  if (own) {
    change('runtime', runtime => {
      runtime.getContexts = answers(({ documentUrls, ...filter } = {}) => ask('contexts', { ...filter, ...(documentUrls ? { documentUrls: documentUrls.map(real) } : {}) }))
      add(runtime.ContextType, { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT', DEVELOPER_TOOLS: 'DEVELOPER_TOOLS' })
    })
  }

  /* ---- Using a page in the place of the person, with the commands of Chrome's developer tools (driving/). A page that the extension has in our
   * own developer tools can do it too. */

  if ((own || place === 'tools') && may('debugger')) {
    offers.debugger = {
      attach: answers((target, version) => ask('usePage', target, version)),
      detach: answers(target => ask('leavePage', target)),
      sendCommand: answers((target, method, params) => ask('tellPage', target, method, params)),
      getTargets: answers(() => ask('usablePages')),
      onEvent: events.onPageEvent,
      onDetach: events.onPageEnd,
      DetachReason: names('target_closed', 'canceled_by_user'),
      TargetInfoType: names('page', 'background_page', 'worker', 'other'),
    }
  }

  /* ---- Reading aloud, with the voices of the computer */

  if (own && may('tts') && globalThis.speechSynthesis) {
    const { SpeechSynthesisUtterance, speechSynthesis } = globalThis
    const kinds = { start: 'start', end: 'end', pause: 'pause', resume: 'resume', boundary: 'word' }
    const broken = { interrupted: 'interrupted', canceled: 'cancelled' }
    const changed = event()
    const next = () => new Promise(resolve => speechSynthesis.addEventListener('voiceschanged', resolve, { once: true }))
    speechSynthesis.addEventListener('voiceschanged', () => changed.tell())
    offers.tts = {
      speak: answers((words, how = {}) => {
        if (words.length > 32_768) throw new Error('Utterance is too long.')
        const speech = new SpeechSynthesisUtterance(words)
        const voice = speechSynthesis.getVoices().find(({ name }) => name === how.voiceName)
        for (const key of ['lang', 'pitch', 'rate', 'volume']) if (how[key] !== undefined) speech[key] = how[key]
        if (voice) speech.voice = voice
        const tell = what => (!how.desiredEventTypes || how.desiredEventTypes.includes(what.type)) && how.onEvent?.(what)
        for (const [theirs, type] of Object.entries(kinds)) {
          speech.addEventListener(theirs, ({ charIndex, charLength }) => tell({ type, charIndex, ...(charLength ? { length: charLength } : {}) }))
        }
        speech.addEventListener('error', ({ charIndex, error }) => tell({ type: broken[error] ?? 'error', charIndex, errorMessage: error }))
        // The background does not fall asleep in the middle of a sentence.
        const awake = background && setInterval(() => ask('stay'), 10_000)
        for (const type of ['end', 'error']) speech.addEventListener(type, () => clearInterval(awake))
        if (!how.enqueue) speechSynthesis.cancel()
        speechSynthesis.speak(speech)
      }),
      stop() {
        speechSynthesis.resume()
        speechSynthesis.cancel()
      },
      pause: () => speechSynthesis.pause(),
      resume: () => speechSynthesis.resume(),
      isSpeaking: answers(() => speechSynthesis.speaking),
      getVoices: answers(async () => {
        // The computer needs a moment to say which it has.
        if (!speechSynthesis.getVoices().length) await Promise.race([next(), new Promise(resolve => setTimeout(resolve, 2000))])
        const eventTypes = Object.values(kinds)
        return speechSynthesis.getVoices().map(({ lang, localService, name }) => ({ voiceName: name, lang, remote: !localService, eventTypes }))
      }),
      onVoicesChanged: changed,
    }
  }

  /* ---- Rules for requests */

  change('declarativeNetRequest', rules => {
    const better = how => (how?.addRules ? { ...how, addRules: mendRules(how.addRules) } : how)
    for (const key of ['updateDynamicRules', 'updateSessionRules']) wrap(rules, key, update => answers(how => update(better(how))))
    add(rules.ResourceType, names('webbundle', 'webtransport'))
    add(rules, {
      RuleActionType: names('block', 'redirect', 'allow', 'upgradeScheme', 'modifyHeaders', 'allowAllRequests'),
      HeaderOperation: names('append', 'set', 'remove'),
      DomainType: names('firstParty', 'thirdParty'),
      MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES: rules.MAX_NUMBER_OF_DYNAMIC_RULES,
      MAX_NUMBER_OF_UNSAFE_SESSION_RULES: rules.MAX_NUMBER_OF_SESSION_RULES,
      setExtensionActionOptions: nothing,
      getMatchedRules: answers(() => ({ rulesMatchedInfo: [] })),
    })
  })

  /* ---- Requests. Options that only Chrome knows, and "blocking" without the permission for it, do nothing instead of
   * failing. Chrome also says who has asked. */

  const originOf = address => {
    const { protocol, origin } = URL.parse(address) ?? {}
    return protocol === 'moz-extension:' ? address.startsWith(home) ? `chrome-extension://${name}` : 'null' : origin
  }
  /** Chrome says more about a frame. */
  const framed = details => {
    details.frameType ??= details.frameId ? 'sub_frame' : 'outermost_frame'
    details.documentLifecycle ??= 'active'
    return details
  }
  const explained = details => {
    details.initiator ??= details.originUrl ? originOf(details.originUrl) : undefined
    return framed(details)
  }
  change('webRequest', requests => {
    for (const one of Object.values(requests)) {
      between(one, listener => (details, ...how) => listener(explained(details), ...how))
      wrap(one, 'addListener', add => (listener, filter, extra) => {
        const rest = extra?.filter(key => key !== 'extraHeaders' && (key !== 'blocking' || may('webRequestBlocking')))
        return rest?.length ? add(listener, filter, rest) : add(listener, filter)
      })
    }
    // What this word asks for, the engine gives in any case.
    for (const [key, all] of Object.entries(requests)) if (key.endsWith('Options')) add(all, { EXTRA_HEADERS: 'extraHeaders' })
  })
  change('webNavigation', ways => {
    const whole = frame => frame && Object.assign(framed(frame), { errorOccurred: frame.errorOccurred ?? false })
    // To ask for a frame that is not there is no mistake in Chrome.
    const orNothing = error => {
      if (/^(No frame found|Invalid tab ID)/.test(error.message)) return null
      throw error
    }
    wrap(ways, 'getFrame', get => answers(async how => whole(await get(how).catch(orNothing))))
    wrap(ways, 'getAllFrames', get => answers(async how => (await get(how).catch(orNothing))?.map(whole) ?? null))

    // The engine says that a page is complete when a file was saved, and names the old page when a load was cut off. So all of these come from us
    // (webstore-tabs.sys.mjs), and the engine tells only of what failed.
    if (own) {
      const { onErrorOccurred: failures } = ways
      const failed = listener => details => {
        const status = /^Error code (\d+)$/.exec(details.error)?.[1]
        const error = status ? failureOf(Number(status)) : details.error
        if (details.frameId || error !== 'net::ERR_ABORTED') listener({ ...details, error })
      }
      between(failures, failed)
      for (const key of ['addListener', 'removeListener']) wrap(failures, key, work => (listener, ...filter) => {
        events.onNothing[key](listener, ...filter)
        work(listener, ...filter)
      })
    }
    for (const one of Object.values(ways)) between(one, listener => details => listener(framed(details)))
  })

  /* ---- What websites have stored */

  change('browsingData', data => {
    const TYPES = [
      'appcache', 'cache', 'cacheStorage', 'cookies', 'downloads', 'fileSystems', 'formData', 'history', 'indexedDB', 'localStorage',
      'passwords', 'pluginData', 'serviceWorkers', 'webSQL',
    ]
    data.remove = answers((how, types) => ask('clean', how, types))
    for (const type of TYPES) data[`remove${type[0].toUpperCase()}${type.slice(1)}`] = answers(how => ask('clean', how, { [type]: true }))
  })

  /* ---- Messages on the desktop */

  change('notifications', messages => {
    wrap(messages, 'create', create =>
      answers((...how) => {
        const [one, options] = how.length > 1 ? how : ['', how[0]]
        const { buttons, requireInteraction, silent, ...rest } = options
        return buttons?.length || requireInteraction || silent ? ask('notify', one, options) : create(one, rest)
      }),
    )
    messages.onButtonClicked = events.onButton
    add(messages, {
      update: answers(async (one, options) => {
        const before = await ask('notified', one)
        if (before) await ask('notify', one, { ...before, ...options })
        return Boolean(before)
      }),
      getPermissionLevel: answers(() => 'granted'),
      onPermissionLevelChanged: event(),
      onShowSettings: event(),
    })
  })

  /* ---- Small differences */

  /** The engine refuses a whole call because of one option that it does not know, and some functions take none at the end. */
  const mild = work =>
    function call(...how) {
      try {
        return worded(work(...how))
      } catch (error) {
        const odd = /[Pp]ropert(?:y|ies:) "?(\w+)/.exec(error.message)?.[1]
        const at = odd ? how.findIndex(one => one && typeof one === 'object' && odd in one) : -1
        if (at >= 0) {
          const { [odd]: gone, ...rest } = how[at]
          return call(...how.with(at, rest))
        }
        if (typeof how.at(-1) === 'function' && error.message.startsWith('Incorrect argument types')) return answers(work)(...how)
        throw error
      }
    }
  // Here an unknown option only changes how something looks. Elsewhere the call could do more than it should without it.
  const MILD = {
    action: ['getBadgeTextColor', 'isEnabled', 'openPopup', 'setBadgeTextColor'],
    alarms: ['create'],
    contextMenus: ['create', 'update'],
    menus: ['create', 'update'],
    identity: ['launchWebAuthFlow'],
    scripting: ['executeScript', 'insertCSS', 'removeCSS'],
    tabs: ['captureVisibleTab', 'create', 'discard', 'duplicate', 'get', 'move', 'query', 'reload', 'remove', 'ungroup', 'update'],
    userScripts: ['configureWorld', 'getScripts', 'register', 'unregister', 'update'],
    windows: ['create', 'get', 'getAll', 'getCurrent', 'getLastFocused', 'remove', 'update'],
  }
  for (const [part, keys] of Object.entries(MILD)) change(part, functions => keys.forEach(key => wrap(functions, key, mild)))

  change('action', action => {
    // A picture lies beside the script that names it, a small window at the top of the package.
    const at = file => new URL(real(file), location.href).href
    const all = files => Object.fromEntries(Object.entries(files).map(([size, file]) => [size, at(file)]))
    wrap(action, 'setIcon', set => ({ path, ...how }, ...rest) => {
      return set(path ? { ...how, path: typeof path === 'string' ? at(path) : all(path) } : how, ...rest)
    })
    wrap(action, 'setPopup', set => (how, ...rest) => set({ ...how, popup: how.popup ? full(how.popup) : '' }, ...rest))
    // Without a text the one for this tab goes. The engine wants to hear that.
    wrap(action, 'setBadgeText', set => ({ text = null, ...how }, ...rest) => set({ ...how, text }, ...rest))
  })
  // A key that the browser uses itself never comes to the extension.
  if (own) change('commands', commands => void (commands.getAll = answers(() => ask('keys'))))
  // The name can also stand among the options.
  change('alarms', alarms => wrap(alarms, 'create', create => (...how) => (how[0]?.name ? create(how[0].name, ...how) : create(...how))))
  // Lines in the lists of the right button. The engine refuses the older names for the button of an extension, and pages of
  // the browser itself and of other extensions.
  for (const part of ['contextMenus', 'menus']) {
    change(part, menus => {
      const pages = all => all?.map(real).filter(one => !isInside(one))
      const mend = ({ contexts, documentUrlPatterns, targetUrlPatterns, ...how }) => {
        const [places, targets] = [documentUrlPatterns, targetUrlPatterns].map(pages)
        return {
          ...how,
          ...(contexts ? { contexts: [...new Set(contexts.map(one => (['browser_action', 'page_action'].includes(one) ? 'action' : one)))] } : {}),
          ...(places?.length ? { documentUrlPatterns: places } : {}),
          ...(targets?.length ? { targetUrlPatterns: targets } : {}),
          // It was only meant for those.
          ...([places, targets].some(all => all && !all.length) ? { visible: false } : {}),
        }
      }
      wrap(menus, 'create', create => (how, ...rest) => create(mend(how), ...rest))
      wrap(menus, 'update', update => (one, how, ...rest) => update(one, mend(how), ...rest))
    })
  }
  change('downloads', downloads => {
    wrap(downloads, 'download', download => ({ conflictAction: action, ...how }, ...rest) => {
      const more = action === 'prompt' ? { saveAs: true } : action ? { conflictAction: action } : {}
      return download({ ...how, ...more }, ...rest)
    })
    const whole = item => Object.assign(item, { finalUrl: item.url })
    wrap(downloads, 'search', search => answers(async how => (await search(how)).map(whole)))
    between(downloads.onCreated, listener => item => listener(whole(item)))
    add(downloads, { onDeterminingFilename: event(), setShelfEnabled: nothing, setUiOptions: nothing })
  })
  // Chrome shows marked words in the lines under the address field in its own way. Here the marks would be read out as they are.
  change('omnibox', field => {
    const SIGNS = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' }
    const bare = words => words.replace(/<\/?(?:dim|match|url)>/g, '').replace(/&(\w+);/g, (whole, sign) => SIGNS[sign] ?? whole)
    const mend = line => ({ ...line, description: bare(line.description) })
    wrap(field, 'setDefaultSuggestion', set => (line, ...how) => set(mend(line), ...how))
    between(field.onInputChanged, listener => (words, suggest) => listener(words, lines => suggest(lines.map(mend))))
  })
  change('i18n', words => wrap(words, 'getMessage', get => (message, parts) => get(message, parts)))
  change('runtime', runtime => {
    between(runtime.onInstalled, listener => how => listener({ ...how, reason: how.reason === 'browser_update' ? 'chrome_update' : how.reason }))
    if (own) add(runtime.OnInstalledReason, { CHROME_UPDATE: 'chrome_update' })
  })
  /** Changes the addresses in what a function is told. */
  const withUrl = (owner, key, mend) => {
    const better = how => (how?.url ? { ...how, url: Array.isArray(how.url) ? how.url.map(mend) : mend(how.url) } : how)
    wrap(owner, key, work => (...how) => work(...how.map(better)))
  }
  /** The page of a new tab. The engine opens it when no address is named, and refuses this one. */
  const NEW = /^(?:brave|chrome|edge):\/\/(?:new-tab-page|newtab)\/?$/
  // Older code writes null where it has nothing to say, here and in getLastFocused.
  const orNew = what => {
    const { url, ...how } = what ?? {}
    const named = [url].flat().filter(one => one != null && !NEW.test(one))
    return named.length ? { ...how, url: Array.isArray(url) ? named : url } : how
  }
  /** Where Chrome shows the keys and the rights of an extension. */
  const SETTINGS = /^chrome:\/\/(?:extensions(?:\/|$)|settings\/content\/siteDetails\?site=chrome-extension:)/
  change('tabs', tabs => {
    wrap(tabs, 'create', create => answers(async how => {
      if (own && SETTINGS.test(how?.url)) {
        if (isPressed()) await ask('press')
        // Here that is no page, so there is no tab to give back.
        if (await ask('openSettings')) return undefined
      }
      return create(orNew(how))
    }))
    for (const key of ['create', 'update']) withUrl(tabs, key, full)
    withUrl(tabs, 'query', real)
    wrap(tabs.onUpdated, 'addListener', add => (listener, filter) => (filter && typeof filter === 'object' ? add(listener, filter) : add(listener)))
    add(tabs, { MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND: 2 })
  })
  change('windows', windows => {
    const { getLastFocused, update } = windows
    wrap(windows, 'create', create => answers(async how => {
      const front = how?.focused === false ? await getLastFocused() : null
      const made = await create(orNew(how))
      // The engine puts a new window in front of the others, whatever it was asked for.
      if (!front?.focused) return made
      await update(front.id, { focused: true })
      // On Linux the system brings it there only a moment later.
      for (let turn = 0; turn < 20 && (await getLastFocused()).id !== front.id; turn++) await new Promise(resolve => setTimeout(resolve, 25))
      return { ...made, focused: false }
    }))
    withUrl(windows, 'create', full)
    // The engine does not look at the kinds of windows that somebody means.
    wrap(windows, 'getLastFocused', get => answers(async what => {
      const { windowTypes: kinds, ...how } = what ?? {}
      const last = await get(how)
      if (!kinds || kinds.includes(last.type)) return last
      const other = kinds.includes('normal') ? await ask('lastWindow') : null
      if (other === null) throw new Error('No last-focused window')
      return windows.get(other, how)
    }))
    for (const key of ['onCreated', 'onFocusChanged', 'onRemoved']) wrap(windows[key], 'addListener', add => listener => add(listener))
  })
  // Pages of the browser itself have their own sentence in Chrome.
  change('scripting', scripting => {
    const files = how => {
      const lists = ['css', 'files', 'js'].filter(key => Array.isArray(how[key]))
      return { ...how, ...Object.fromEntries(lists.map(key => [key, how[key].map(fromTop)])) }
    }
    const explain = async (error, { target }) => {
      const { url } = (await chrome.tabs.get(target.tabId).catch(() => null)) ?? {}
      const isInner = url && !/^(https?|file|ftp):/.test(url)
      throw isInner && error.message.startsWith('Cannot access') ? new Error('Cannot access a chrome:// URL') : error
    }
    for (const key of ['executeScript', 'insertCSS', 'removeCSS']) {
      wrap(scripting, key, work => answers(how => work(files(how)).catch(error => explain(error, how))))
    }
    for (const key of ['registerContentScripts', 'updateContentScripts']) wrap(scripting, key, work => (all, ...rest) => work(all.map(files), ...rest))
  })

  // The engine knows fewer names of permissions than Chrome. What it does not know is there if the extension came with it,
  // and cannot be added later.
  change('permissions', permissions => {
    const { optional_permissions: later = [], permissions: here = [] } = getManifest()
    const isKnown = one => here.includes(one) || later.includes(one)
    const known = ({ origins = [], permissions: all = [] }) => ({ origins: origins.filter(one => !isInside(one)), permissions: all.filter(isKnown) })
    const isThere = ({ permissions: all = [] }) => all.every(one => isKnown(one) || given.includes(one))
    wrap(permissions, 'contains', contains => answers(what => isThere(what) && contains(known(what))))
    // The engine's own function only works in the moment of the press.
    permissions.request = answers(what => {
      press()
      return isThere(what) && ask('request', known(what))
    })
    wrap(permissions, 'remove', remove => answers(what => remove(known(what))))
    wrap(permissions, 'getAll', get => answers(async () => {
      const all = await get()
      return { ...all, permissions: [...new Set([...all.permissions, ...given.filter(one => !isKnown(one))])] }
    }))
  })

  /* ---- What scripts in a web page can reach of what is stored */

  if (beside) {
    // The engine keeps this from scripts in web pages. In Chrome an extension can open it for them.
    change('storage', storage => {
      const reach = key =>
        answers(async what => {
          if (!(await ask('isSessionOpen'))) throw new Error('Access to storage is not allowed from this context.')
          return session(key, plain(what))
        })
      add(storage, { session: { ...Object.fromEntries(STORAGE.map(key => [key, reach(key)])), onChanged: events.onSession } })
      const ours = new WeakMap()
      wrap(storage.onChanged, 'addListener', add => listener => {
        ours.set(listener, ours.get(listener) ?? (changed => listener(changed, 'session')))
        events.onSession.addListener(ours.get(listener))
        add(listener)
      })
      wrap(storage.onChanged, 'removeListener', remove => listener => {
        if (ours.has(listener)) events.onSession.removeListener(ours.get(listener))
        remove(listener)
      })
    })
  }

  /* ---- A page in the developer tools */

  change('devtools', ({ inspectedWindow, panels }) => {
    add(inspectedWindow, { getResources: answers(() => []) })
    add(panels, { openResource: answers((url, line, column) => ask('openResource', url, line, column)), setOpenResourceHandler() {} })
    wrap(panels, 'create', create => (title, picture, page, ...rest) => create(title, picture && fromTop(picture), fromTop(page), ...rest))
    wrap(panels.elements, 'createSidebarPane', create => answers(async title => {
      const side = await create(title)
      add(side, { setHeight() {} })
      wrap(side, 'setPage', set => (page, ...rest) => set(fromTop(page), ...rest))
      return side
    }))
  })

  /* ---- Names that Chrome has too. Nothing of this happens here, but some extensions listen to everything they know, or look
   * up a word. None of those that were tried needs what is empty. */

  const never = (...all) => Object.fromEntries(all.map(key => [key, event()]))
  const MORE = {
    bookmarks: { ...never('onChildrenReordered', 'onImportBegan', 'onImportEnded'), FolderType: {} },
    extensionTypes: { DocumentLifecycle: {} },
    privacy: {
      IPHandlingPolicy: names('default', 'default_public_and_private_interfaces', 'default_public_interface_only', 'disable_non_proxied_udp'),
    },
    windows: never('onBoundsChanged'),
  }
  if (own) MORE.runtime = never('onBrowserUpdateAvailable', 'onRestartRequired')
  for (const [part, more] of Object.entries(MORE)) change(part, theirs => add(theirs, more))

  /* ---- What is not here. It can be asked, and answers that it cannot. */

  if (own) {
    /** A part with functions that are not here, and with events that never come. */
    const absent = (part, functions, happenings, more = {}) => ({
      ...Object.fromEntries(functions.map(key => [key, cannot(`chrome.${part}`)])),
      ...never(...happenings),
      ...more,
    })

    // What websites may do is up to the person here. An extension hears what is usual.
    const ASKED = ['automaticDownloads', 'camera', 'clipboard', 'location', 'microphone', 'notifications']
    const setting = kind => ({
      ...absent('contentSettings', ['set'], ['onChanged']),
      get: answers(() => ({ setting: ASKED.includes(kind) ? 'ask' : 'allow' })),
      clear: nothing,
    })
    const missing = {
      contentSettings: new Proxy({}, { get: (all, kind) => (all[kind] ??= setting(kind)) }),
      declarativeContent: never('onPageChanged'),
      desktopCapture: {
        chooseDesktopMedia(...how) {
          const callback = how.findLast(one => typeof one === 'function')
          const error = new Error('chrome.desktopCapture is not available in this browser.')
          setTimeout(() => tellWhy(error, () => callback?.('', { canRequestAudioTrack: false })))
          return 1
        },
        cancelChooseDesktopMedia() {},
      },
      gcm: absent('gcm', ['register', 'send'], ['onMessage', 'onMessagesDeleted', 'onSendError']),
      pageCapture: absent('pageCapture', ['saveAsMHTML'], []),
      power: absent('power', ['releaseKeepAwake', 'requestKeepAwake'], []),
      printerProvider: never('onGetPrintersRequested', 'onGetCapabilityRequested', 'onPrintRequested'),
      proxy: {
        // Those that notice the engine listen to its own word.
        ...never('onError', 'onProxyError'),
        settings: absent('proxy', ['set'], ['onChange'], {
          get: answers(() => ({ levelOfControl: 'not_controllable', value: { mode: 'system' } })),
          clear: nothing,
        }),
      },
      tabCapture: absent('tabCapture', ['capture', 'getMediaStreamId'], ['onStatusChanged']),
    }
    for (const [part, functions] of Object.entries(missing)) if (may(part)) offers[part] = functions
    if (may('gcm')) offers.instanceID = absent('instanceID', ['getID', 'getToken'], ['onTokenRefresh'])
    change('runtime', runtime => {
      // The browser looks for new versions by itself.
      add(runtime, { requestUpdateCheck: answers(() => ({ status: 'no_update' })) })
      if (may('userScripts')) add(runtime, never('onUserScriptConnect', 'onUserScriptMessage'))
    })
    change('identity', identity => {
      // Signing in without a window. The engine only follows a server that sends the browser on. In Chrome a page can do that too, for whoever asks
      // for it.
      wrap(identity, 'launchWebAuthFlow', launch =>
        answers(({ abortOnLoadForNonInteractive: isQuick = true, ...how }) => (how.interactive || isQuick ? launch(how) : ask('signIn', how))),
      )
      add(identity, {
        getAuthToken: cannot('chrome.identity.getAuthToken'),
        removeCachedAuthToken: nothing,
        clearAllCachedAuthTokens: nothing,
        // Chrome answers the same to an extension that may not know the address.
        getProfileUserInfo: answers(() => ({ email: '', id: '' })),
        onSignInChanged: event(),
        AccountStatus: names('SYNC', 'ANY'),
      })
    })

    const display = () => {
      const { availHeight, availLeft, availTop, availWidth, height, width } = screen
      const dpi = 96 * devicePixelRatio
      const bounds = { left: 0, top: 0, width, height }
      const workArea = { left: availLeft, top: availTop, width: availWidth, height: availHeight }
      return { id: '0', name: '', isPrimary: true, isEnabled: true, isInternal: false, rotation: 0, dpiX: dpi, dpiY: dpi, bounds, workArea }
    }
    const cpu = () => ({ archName: 'x86_64', modelName: '', features: [], numOfProcessors: navigator.hardwareConcurrency, processors: [], temperatures: [] })
    const system = {
      cpu: { getInfo: answers(cpu) },
      display: { ...never('onDisplayChanged'), getInfo: answers(() => [display()]) },
      // The same size for everybody. The real one would help to recognise a computer.
      memory: { getInfo: answers(() => ({ capacity: 8 * 2 ** 30, availableCapacity: 4 * 2 ** 30 })) },
      storage: {},
    }
    const parts = Object.entries(system).filter(([part]) => may(`system.${part}`))
    if (parts.length) offers.system = Object.fromEntries(parts)
  }
  offers.dom = { openOrClosedShadowRoot: element => element.openOrClosedShadowRoot ?? null }

  /* ---- What the extension sees */

  const ours = {}
  const done = new WeakMap()
  for (const part of new Set([...Object.keys(chrome), ...Object.keys(offers)])) {
    Object.defineProperty(ours, part, {
      get() {
        const theirs = chrome[part]
        if (theirs && !done.has(theirs)) {
          done.set(theirs, true)
          for (const work of changes[part] ?? []) work(theirs)
        }
        return theirs ?? offers[part]
      },
      set: value => void Object.defineProperty(ours, part, { value, writable: true }),
      configurable: true,
      enumerable: true,
    })
  }
  // Such a page gets no more than this in Chrome.
  if (place === 'offscreen') {
    const { runtime } = ours
    const kept = ['connect', 'getURL', 'id', 'lastError', 'onConnect', 'onConnectExternal', 'onMessage', 'onMessageExternal', 'sendMessage']
    for (const part of Object.keys(ours)) delete ours[part]
    ours.runtime = Object.defineProperties({}, Object.fromEntries(kept.map(key => [key, Object.getOwnPropertyDescriptor(runtime, key)])))
  }
  // Beside a web page these names belong to the script alone. Many look for them on the window.
  for (const key of ['browser', 'chrome']) for (const owner of [globalThis, window]) put(owner, key, ours)
})()
