/* What the functions of Chrome need from the browser itself: the panel at the side (webstore-panels.sys.mjs), the page that nobody sees, messages
 * with buttons, signing in without a window (webstore-signin.sys.mjs), the pages that an extension uses (driving/gate.sys.mjs), small pictures of
 * websites, and clearing what websites have stored. Every extension for Chrome has one of these, because its manifest has a part `webstore`. The
 * engine loads it beside its own functions (webstore-parent.json), and only webstore-scripts.sys.mjs calls it. What it remembers, it
 * remembers also while the background of the extension sleeps. */

// All files of this kind run in one place and share their names.
{
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const { ExtensionError } = ExtensionUtils
  const lazy = {}
  ChromeUtils.defineESModuleGetters(lazy, {
    clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
    Drivers: 'resource://custom/driving/drivers.sys.mjs',
    extensionStorageSession: 'resource://gre/modules/ExtensionStorage.sys.mjs',
    ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
    Gate: 'resource://custom/driving/gate.sys.mjs',
    MatchURLFilters: 'resource://gre/modules/MatchURLFilters.sys.mjs',
    NetUtil: 'resource://gre/modules/NetUtil.sys.mjs',
    setTimeout: 'resource://gre/modules/Timer.sys.mjs',
    ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs',
    signInQuietly: 'resource://custom/webstore-signin.sys.mjs',
    WebstoreOrigins: 'resource://custom/webstore-origins.sys.mjs',
    WebstorePanel: 'resource://custom/webstore-panels.sys.mjs',
    WebstoreTabs: 'resource://custom/webstore-tabs.sys.mjs',
  })

  /** For so long after a press an extension may open its panel. Web pages have the same time for what needs a press. */
  const PRESS_LASTS = Services.prefs.getIntPref('dom.user_activation.transient.timeout', 5000)

  /** A picture, whatever kind it is of. */
  const pictureAt = (uri, loadingPrincipal) => {
    const channel = lazy.NetUtil.newChannel({ uri, securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL, contentPolicyType: Ci.nsIContentPolicy.TYPE_IMAGE, loadingPrincipal })
    return ChromeUtils.fetchDecodedImage(channel.URI, channel)
  }

  /** A page of the extension that nobody sees. */
  class HiddenPage extends ExtensionParent.HiddenExtensionPage {
    /** One that is only there for sound goes when it has been silent for so long. */
    static SILENCE = 30_000

    constructor(extension) {
      super(extension, 'offscreen')
    }

    async load(url, reasons, gone) {
      const browser = await this.createBrowserElement()
      extensions.emit('extension-browser-inserted', browser)
      browser.addEventListener('oop-browser-crashed', gone)
      if (reasons.every(reason => reason === 'AUDIO_PLAYBACK')) {
        const stop = () => lazy.clearTimeout(this.timer)
        const wait = () => {
          stop()
          this.timer = lazy.setTimeout(gone, HiddenPage.SILENCE)
        }
        browser.addEventListener('DOMAudioPlaybackStarted', stop)
        browser.addEventListener('DOMAudioPlaybackStopped', wait)
        wait()
      }
      const { STATE_IS_NETWORK, STATE_STOP } = Ci.nsIWebProgressListener
      await new Promise((resolve, reject) => {
        this.listener = {
          QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
          onStateChange(progress, request, flags, status) {
            if (!progress.isTopLevel || !(flags & STATE_STOP) || !(flags & STATE_IS_NETWORK)) return
            if (Components.isSuccessCode(status)) resolve()
            else reject(new ExtensionError('Page failed to load.'))
          },
        }
        browser.addProgressListener(this.listener, Ci.nsIWebProgress.NOTIFY_STATE_ALL)
        browser.fixupAndLoadURIString(url, { triggeringPrincipal: this.extension.principal })
      })
    }

    shutdown() {
      lazy.clearTimeout(this.timer)
      super.shutdown()
    }
  }

  /** A message on the desktop with buttons, or one that stays. The engine's own knows neither. */
  class LoudMessage {
    constructor(all, id, options) {
      Object.assign(this, { all, id, options })
      all.set(id, this)
    }

    static get service() {
      return Cc['@mozilla.org/alerts-service;1'].getService(Ci.nsIAlertsService)
    }

    async show({ baseURI, principal }) {
      const { buttons, iconUrl, message, requireInteraction, silent, title } = this.options
      // It can also come without a picture.
      const image = await pictureAt(baseURI.resolve(iconUrl), principal).catch(() => null)
      const alert = Cc['@mozilla.org/alert-notification;1'].createInstance(Ci.nsIAlertNotification)
      const actions = (buttons ?? []).map((button, at) => ({ action: String(at), title: button.title }))
      alert.initWithObject({ name: this.id, title, text: message, textClickable: true, image, actions, requireInteraction: Boolean(requireInteraction), silent: Boolean(silent) })
      if (this.all.get(this.id) === this) LoudMessage.service.showAlert(alert, this)
    }

    clear() {
      LoudMessage.service.closeAlert(this.id)
      this.all.delete(this.id)
    }

    observe(subject, topic) {
      const pressed = subject?.QueryInterface?.(Ci.nsIAlertAction).action
      if (topic === 'alertshow') this.all.emit('shown', this.id)
      if (topic === 'alertclickcallback') this.all.emit(...(pressed ? ['pressed', this.id, Number(pressed)] : ['clicked', this.id]))
      if (topic !== 'alertfinished') return
      this.all.emit('closed', this.id)
      this.all.delete(this.id)
    }
  }

  this.webstore = class extends ExtensionAPIPersistent {
    /** What has to end together with the extension. */
    ends = []

    async onManifestEntry() {
      const { extension } = this
      // An extension is new after it was added, changed or turned on, and not each time its background starts.
      this.isNew = extension.startupReason !== 'APP_STARTUP' || Boolean(extension.updateReason)
      this.ends = [lazy.WebstoreOrigins.serve(extension), lazy.WebstoreTabs.serve(extension)]

      // The engine calls this for every press that is meant for an extension: its button, its keys, its lines in lists.
      const { tabManager } = extension
      const { addActiveTabPermission } = tabManager
      tabManager.addActiveTabPermission = (...how) => {
        this.pressed = Date.now()
        lazy.Drivers.touch(extension.id)
        return addActiveTabPermission.apply(tabManager, how)
      }
      extension.on('extension-proxy-context-load', (type, context) => {
        if (context.viewType === 'offscreen') Object.defineProperty(context, 'contextType', { value: 'OFFSCREEN_DOCUMENT' })
      })
      if (!extension.manifest.sidebar_action) return
      const [bar, { action }] = await Promise.all(['sidebarAction', 'browserAction'].map(name => this.engine(name)))
      // It can have gone meanwhile.
      if (this.extension) this.panel = new lazy.WebstorePanel(this, bar, action)
    }

    onShutdown() {
      for (const end of this.ends) end()
      this.panel?.shutdown()
      this.closeHidden()
      this.usedPages?.shutdown()
    }

    static onUninstall(id) {
      if (lazy.WebstorePanel.onButton().includes(id)) lazy.WebstorePanel.setOnButton(id, false)
    }

    /** The same thing of the engine for this extension. */
    engine = name => this.extension.apiManager.asyncGetAPI(name, this.extension)

    /** A stop also takes back the press before it. */
    get isPressed() {
      const { pressed = 0 } = this
      return Date.now() - pressed < PRESS_LASTS && pressed > lazy.Drivers.stoppedAt(this.extension.id)
    }

    /** Asks the person for more permissions. The engine's own function does the work, but it only knows the very moment of a
     * press. The background has no window for the question, so it comes in the one in front. */
    async request(what, context) {
      if (!this.isPressed) throw new ExtensionError('This function must be called during a user gesture')
      const { permissions } = (await this.engine('permissions')).getAPI(context)
      const ask = () => permissions.request({ ...what, data_collection: [] })
      return context.isBackgroundContext ? context.withPendingBrowser(context.pendingEventBrowser ?? windowTracker.topWindow.gBrowser.selectedBrowser, ask) : ask()
    }

    /** Signs in without a window. The background does not fall asleep meanwhile. */
    signIn(how, context) {
      this.check('identity')
      const promise = lazy.signInQuietly(this.extension, how)
      if (context.isBackgroundContext) this.extension.emit('background-script-idle-waituntil', { promise, reason: 'launchWebAuthFlow' })
      return promise
    }

    /** What it has keys for. A key that the browser uses itself never comes to an extension, so nobody shall be told to press it. */
    async keys() {
      const all = await this.extension.shortcuts.allCommands()
      const window = windowTracker.topWindow
      const isOurs = keys => Boolean(keys && window && lazy.ShortcutUtils.isSystem(window, keys))
      return all.map(command => (isOurs(command.shortcut) ? { ...command, shortcut: '' } : command))
    }

    /** Chrome has pages for the keys and the rights of an extension. Here both are in our settings, which open over the page in front
     * (addons-button.mjs). So this happens only after a press. */
    async openSettings() {
      if (!this.isPressed) return false
      await windowTracker.topWindow.BrowserAddonUI.openAddonsMgr(`addons://shortcuts/${encodeURIComponent(this.extension.id)}`)
      return true
    }

    /** The pages that it uses in the place of the person (chrome.debugger). */
    get pages() {
      const { extension } = this
      this.usedPages ??= new lazy.Gate(extension, { ask: () => this.askForPages(), tell: (what, ...how) => this.emit(`page-${what}`, ...how) })
      return this.usedPages
    }

    /** Whether it may use pages. Whoever has added it since this browser can do it was asked then. All others are asked when it wants to begin,
     * and after a no only when they have turned to the extension themselves. For several pages at the same time this is one question. */
    askForPages() {
      this.asking ??= this.askOnce().finally(() => (this.asking = null))
      return this.asking
    }
    async askOnce() {
      const { extension } = this
      const window = windowTracker.topWindow
      const tab = window?.gBrowser?.selectedTab
      if (!tab) return false
      const { linkedBrowser: browser } = tab
      // The question goes with its window or its page, and the engine does not say so or says no. But nobody has answered.
      const isGone = () => window.closed || tab.closing || !tab.isConnected
      const { promise: gone, resolve: close } = Promise.withResolvers()
      const hearClosed = () => close(false)
      window.addEventListener('unload', hearClosed)
      try {
        // The question lies over the page, and nobody would see it while a film fills the screen.
        if (window.document.fullscreenElement) await window.document.exitFullscreen()
        const answer = Promise.withResolvers()
        const subject = { wrappedJSObject: { browser, name: extension.name, id: extension.id, icon: extension.getPreferredIcon(32), permissions: { permissions: ['debugger'], origins: [], data_collection: [] }, resolve: answer.resolve } }
        Services.obs.notifyObservers(subject, 'webextension-optional-permission-prompt')
        const isAllowed = await Promise.race([answer.promise, gone])
        // The extension can have gone meanwhile.
        if (!this.extension) return false
        if (!isAllowed && !isGone()) lazy.Drivers.refuse(extension.id)
        if (!isAllowed) return false
        await lazy.ExtensionPermissions.add(extension.id, { permissions: ['debugger'], origins: [], data_collection: [] }, extension)
        return true
      } finally {
        window.removeEventListener('unload', hearClosed)
      }
    }

    async openHidden(url, reasons) {
      if (this.hidden) throw new ExtensionError('Only a single offscreen document may be created.')
      const page = (this.hidden = new HiddenPage(this.extension))
      const gone = () => this.hidden === page && this.closeHidden()
      await page.load(url, reasons, gone).catch(error => {
        gone()
        throw error
      })
    }

    closeHidden() {
      this.hidden?.shutdown()
      this.hidden = null
    }

    async notify(id, options) {
      const { notificationsMap: all } = await this.engine('notifications')
      if (!this.hears) all.on('pressed', (type, ...what) => this.emit('button', ...what))
      this.hears = true
      const before = all.get(id)
      // It changes. It does not close and come again.
      if (before) before.observe = () => {}
      before?.clear()
      const message = new LoudMessage(all, id || Services.uuid.generateUUID().toString().slice(1, -1), options)
      message.show(this.extension)
      return message.id
    }

    /** The engine does not ask this for functions that it does not know. */
    check(permission) {
      const { extension } = this
      const isGiven = extension.manifest.webstore.permissions?.includes(permission) || extension.hasPermission(permission)
      if (!isGiven) throw new ExtensionError(`The permission "${permission}" is missing.`)
    }
    checked(permission) {
      this.check(permission)
      return this
    }

    /** The small picture of a website. For one that is not known there is a picture too. */
    async icon(page, wanted = 16) {
      this.check('favicon')
      const size = Math.min(wanted, 256)
      const uri = Services.io.newURI(URL.canParse(page) ? page : 'about:blank').mutate().setRef(`size=${size}`).finalize()
      const picture = await pictureAt(`page-icon:${uri.spec}`, Services.scriptSecurityManager.getSystemPrincipal())
      const stream = Cc['@mozilla.org/image/tools;1'].getService(Ci.imgITools).encodeScaledImage(picture, 'image/png', size, size)
      return lazy.NetUtil.readInputStreamToString(stream, stream.available())
    }

    /** Removes what websites have stored: that of some, or of all but some. Chrome names them by their origins and takes the
     * cookies of the whole domain. The engine wants hosts, and has no word for two kinds of storage. */
    async clean({ origins, excludeOrigins = [], ...how }, { appcache, cacheStorage, cookies, fileSystems, webSQL, ...more }, context) {
      this.check('browsingData')
      const isPart = Boolean(origins || excludeOrigins.length)
      const isWhole = ['downloads', 'formData', 'history', 'passwords'].some(type => more[type])
      if (isPart && isWhole) throw new ExtensionError("At least one data type doesn't support filtering by origin.")

      const { eTLD, io, qms, scriptSecurityManager: security } = Services
      const meant = nameOf => {
        const [only, not] = [origins, excludeOrigins].map(all => all?.map(one => nameOf(io.newURI(one))))
        return one => (only ? only.includes(one) : !not.includes(one))
      }
      const isHost = meant(({ hostPort }) => hostPort)
      const isSite = meant(uri => eTLD.getSchemelessSite(uri))
      const usage = await new Promise(resolve => qms.getUsage(({ result }) => resolve(result)))
      const stored = usage
        .map(({ origin }) => security.createContentPrincipalFromOrigin(origin))
        .filter(({ hostPort, scheme }) => ['http', 'https'].includes(scheme) && isHost(hostPort))
      const baked = Services.cookies.cookies
        .map(({ host }) => host.replace(/^\./, ''))
        .filter(host => isSite(eTLD.getSchemelessSiteFromHost(host)))

      const { browsingData } = (await this.engine('browsingData')).getAPI(context)
      const remove = (types, hostnames) => browsingData.remove(isPart ? { ...how, hostnames } : how, types)
      const clear = client => stored.map(one => new Promise(resolve => (qms.clearStoragesForClient(one, client).callback = resolve)))
      await Promise.all([
        cookies && remove({ cookies }, baked),
        remove(more, origins?.map(one => io.newURI(one).hostPort) ?? stored.map(({ hostPort }) => hostPort)),
        ...(cacheStorage ? clear('cache') : []),
        ...(fileSystems ? clear('fs') : []),
      ])
    }

    /** What an extension can hear. The engine wakes its background for it. */
    from =
      name =>
      ({ fire }) => {
        const listener = (type, ...what) => fire.async(...what)
        this.on(name, listener)
        return { unregister: () => this.off(name, listener), convert: next => void (fire = next) }
      }
    PERSISTENT_EVENTS = {
      onPanelOpened: this.from('panel-opened'),
      onPanelClosed: this.from('panel-closed'),
      onButton: this.from('button'),
      onPageEvent: this.from('page-event'),
      onPageEnd: this.from('page-end'),
      onNothing: ({ fire }, [filter]) => {
        const fits = filter?.url ? new lazy.MatchURLFilters(filter.url) : null
        const unregister = lazy.WebstoreTabs.followNothing(this.extension, details => (!fits || fits.matches(details.url)) && fire.async(details))
        return { unregister, convert: next => void (fire = next) }
      },
      onSession: ({ fire }) => ({
        unregister: lazy.extensionStorageSession.registerListener(this.extension, changes => this.isSessionOpen && fire.async(changes)),
        convert: next => void (fire = next),
      }),
    }

    getAPI(context) {
      const { id } = this.extension
      const event = name => new EventManager({ context, module: 'webstore', event: name, extensionApi: this }).api()
      // What an extension has pressed in a page is no press of the person.
      const press = async () => {
        if (!lazy.Drivers.hasPressed(context.xulBrowser?.browserId)) this.pressed = Date.now()
      }
      const isSessionOpen = async () => Boolean(this.isSessionOpen)
      const icon = (page, size) => this.icon(page, size)
      // Its scripts in web pages, its pages inside them and those in the developer tools need only this.
      const few = { press, isSessionOpen, onSession: event('onSession'), icon }
      if (context.envType === 'content_parent') return { webstore: few }
      const pages = {
        usePage: async (...how) => this.checked('debugger').pages.attach(...how),
        leavePage: async (...how) => this.checked('debugger').pages.detach(...how),
        tellPage: async (...how) => this.checked('debugger').pages.send(...how),
        usablePages: async () => this.checked('debugger').pages.targets(),
        onPageEvent: event('onPageEvent'),
        onPageEnd: event('onPageEnd'),
      }
      if (context.envType === 'devtools_parent') {
        // Chrome counts lines from 0.
        const openResource = async (url, line, column = 0) => void (await context.devToolsToolbox.viewSourceInDebugger(url, line + 1, column))
        return { webstore: { ...few, ...pages, openResource } }
      }
      return {
        webstore: {
          ...few,
          request: what => this.request(what, context),
          openSession: async yes => void (this.isSessionOpen = yes),
          // Whoever asks for something keeps the background awake for another while.
          stay: async () => {},
          isNew: async () => {
            const { isNew } = this
            this.isNew = false
            return isNew
          },
          contexts: async filter => (await this.engine('runtime')).getContexts(filter),

          showPanel: async where => this.panel.show(where, context),
          hidePanel: async where => this.panel.hide(where, context),
          setPanel: async options => this.panel.set(options),
          getPanel: async where => this.panel.get(where),
          setPanelOnButton: async yes => lazy.WebstorePanel.setOnButton(id, yes),
          isPanelOnButton: async () => lazy.WebstorePanel.onButton().includes(id),
          onPanelOpened: event('onPanelOpened'),
          onPanelClosed: event('onPanelClosed'),

          openHidden: (url, reasons) => this.openHidden(url, reasons),
          closeHidden: async () => {
            if (!this.hidden) throw new ExtensionError('No current offscreen document.')
            this.closeHidden()
          },
          hasHidden: async () => Boolean(this.hidden),

          notify: (name, options) => this.notify(name, options),
          notified: async name => (await this.engine('notifications')).notificationsMap.get(name)?.options ?? null,
          onButton: event('onButton'),

          ...pages,

          signIn: how => this.signIn(how, context),
          keys: () => this.keys(),
          openSettings: () => this.openSettings(),
          /** The last window for ordinary pages that was in front, and not a small one. */
          async lastWindow() {
            const window = windowTracker.getTopNormalWindow(context)
            return window ? windowTracker.getId(window) : null
          },
          onNothing: event('onNothing'),

          clean: (how, types) => this.clean(how, types, context),
        },
      }
    }
  }
}
