/* What the functions of Chrome need from the browser itself: the panel at the side, the page that nobody sees, messages
 * with buttons. Every extension for Chrome has one of these, because its manifest has a part `webstore`. The engine loads it
 * beside its own functions (webstore-parent.json), and only webstore-scripts.sys.mjs calls it. What it remembers, it
 * remembers also while the background of the extension sleeps. */

// All files of this kind run in one place and share their names.
{
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const { ExtensionError } = ExtensionUtils
  const lazy = {}
  ChromeUtils.defineESModuleGetters(lazy, {
    clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
    extensionStorageSession: 'resource://gre/modules/ExtensionStorage.sys.mjs',
    NetUtil: 'resource://gre/modules/NetUtil.sys.mjs',
    setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  })

  /** For so long after a press an extension may open its panel. Web pages have the same time for what needs a press. */
  const PRESS_LASTS = Services.prefs.getIntPref('dom.user_activation.transient.timeout', 5000)

  /** A picture, whatever kind it is of. */
  const pictureAt = (uri, loadingPrincipal) => {
    const channel = lazy.NetUtil.newChannel({ uri, securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL, contentPolicyType: Ci.nsIContentPolicy.TYPE_IMAGE, loadingPrincipal })
    return ChromeUtils.fetchDecodedImage(channel.URI, channel)
  }

  /** The panel at the side. The engine has one page for it. In Chrome every page of the web can have its own, or none. */
  class Panel {
    /** Those that open it with their button. */
    static BUTTONS = 'custom.webstore.panels'
    static onButton = () => Services.prefs.getStringPref(Panel.BUTTONS, '').split(' ').filter(Boolean)
    static setOnButton = (id, yes) => Services.prefs.setStringPref(Panel.BUTTONS, [...Panel.onButton().filter(one => one !== id), ...(yes ? [id] : [])].join(' '))

    constructor(api, bar, button) {
      const { extension } = api
      Object.assign(this, { api, bar, extension })
      this.all = { path: extension.manifest.webstore.side_panel?.default_path, enabled: true }
      this.own = new WeakMap()
      // Where it is open: windows for the one of all pages, pages for their own.
      this.open = new WeakSet()

      // The engine calls this whenever another page comes to the front or something has changed.
      const { updateWindow } = bar
      bar.updateWindow = window => {
        if (!extension.canAccessWindow(window)) return
        const shown = this.shownIn(window)
        if (shown) bar.getContextData(window.gBrowser.selectedTab).panel = this.address(shown)
        updateWindow.call(bar, window)
        if (Boolean(shown) === bar.isOpen(window)) return
        this.isQuiet = true
        if (shown) window.SidebarController.show(bar.id)
        else window.SidebarController.hide()
        this.isQuiet = false
      }
      const eachEvent = work => window => ['sidebar-show', 'sidebar-hide'].forEach(type => window.document.getElementById('sidebar-box')?.[work](type, this))
      this.listenTo = eachEvent('addEventListener')
      this.leave = eachEvent('removeEventListener')
      this.windows().forEach(this.listenTo)
      windowTracker.addOpenListener(this.listenTo)
      // A page that moves to another window takes its panel along.
      this.move = (type, now, before) => {
        if (this.own.has(before)) this.own.set(now, this.own.get(before))
        if (this.open.has(before)) this.open.add(now)
      }
      tabTracker.on('tab-adopted', this.move)
      if (button) this.takeButton(button)
    }

    /** A press on the button of the extension opens and closes the panel, for those that want this. */
    takeButton(button) {
      const { getPopupUrl, triggerClickOrPopup } = button
      const isMeant = tab => Panel.onButton().includes(this.extension.id) && this.isThere(this.optionsOf(tab))
      button.getPopupUrl = (tab, ...how) => (isMeant(tab) ? undefined : getPopupUrl.call(button, tab, ...how))
      button.triggerClickOrPopup = (tab, how) => {
        if (!isMeant(tab)) return triggerClickOrPopup.call(button, tab, how)
        if (!button.isShownForTab(tab)) return
        this.extension.tabManager.addActiveTabPermission(tab)
        const window = tab.documentGlobal
        if (this.shownIn(window)) this.unmark(window)
        else this.mark(window, tab)
        this.bar.updateWindow(window)
      }
    }

    shutdown() {
      windowTracker.removeOpenListener(this.listenTo)
      tabTracker.off('tab-adopted', this.move)
      this.windows().forEach(this.leave)
    }

    address = ({ path }) => this.extension.baseURI.resolve(path)
    isThere = ({ enabled, path }) => Boolean(enabled && path)
    optionsOf = tab => this.own.get(tab) ?? this.all

    /** What stands at the side of a window now, if anything of this extension does. */
    shownIn(window) {
      const tab = window.gBrowser.selectedTab
      const own = this.own.get(tab)
      if (own && this.open.has(tab)) return this.isThere(own) ? { ...own, tab } : null
      return this.open.has(window) && own?.enabled !== false && this.isThere(this.all) ? this.all : null
    }

    tell(what, window, { path, tab }) {
      this.api.emit(what, { windowId: windowTracker.getId(window), path, ...(tab ? { tabId: tabTracker.getId(tab) } : {}) })
    }

    mark(window, tab) {
      const own = this.own.get(tab)
      const isOwn = Boolean(own) && this.isThere(own)
      this.open.add(isOwn ? tab : window)
      this.tell('panel-opened', window, isOwn ? { ...own, tab } : this.all)
    }

    /** A person has closed what stood there. */
    unmark(window) {
      const was = this.shownIn(window)
      this.open.delete(window.gBrowser.selectedTab)
      this.open.delete(window)
      if (was) this.tell('panel-closed', window, was)
    }

    /** The extension closes it for one page, or in a window for all pages without their own. */
    end(window, tab) {
      if (this.open.delete(tab ?? window)) this.tell('panel-closed', window, tab ? { ...this.own.get(tab), tab } : this.all)
    }

    /** Somebody opened or closed it in another way, for example with the cross above it. */
    handleEvent({ currentTarget, detail }) {
      if (this.isQuiet) return
      const window = currentTarget.documentGlobal
      if (detail?.viewId !== this.bar.id) return this.unmark(window)
      if (this.shownIn(window)) return
      const tab = window.gBrowser.selectedTab
      if (this.isThere(this.optionsOf(tab))) {
        this.mark(window, tab)
        this.bar.panel = this.address(this.shownIn(window))
      }
      // The engine is still at it. If there is nothing to show, it closes again.
      lazy.setTimeout(() => this.bar.updateWindow(window))
    }

    windows = () => [...windowTracker.browserWindows()].filter(window => window.gBrowser)

    /** A page by its number. Of one in a private window an extension hears nothing if it may not be there. */
    tabOf(id) {
      const tab = id == null ? null : tabTracker.getTab(id)
      if (tab && !this.extension.canAccessWindow(tab.documentGlobal)) throw new ExtensionError(`Invalid tab ID: ${id}`)
      return tab
    }

    set({ tabId, path, enabled }) {
      const tab = this.tabOf(tabId)
      if (path != null && !this.address({ path }).startsWith(this.extension.baseURL)) throw new ExtensionError(`Not a page of this extension: ${path}`)
      const options = { ...this.optionsOf(tab), ...(path == null ? {} : { path }), ...(enabled == null ? {} : { enabled }) }
      // One that is turned off does not come back by itself when it is turned on again.
      if (!options.enabled) (tab ? [tab.documentGlobal] : this.windows()).forEach(window => this.end(window, tab))
      if (tab) this.own.set(tab, options)
      else this.all = options
      this.windows().forEach(this.bar.updateWindow)
    }

    get({ tabId }) {
      const own = this.own.get(this.tabOf(tabId))
      return own ? { ...own, tabId } : this.all
    }

    /** The page and the window that somebody means. */
    place({ tabId, windowId }, context) {
      if (tabId == null && windowId == null) throw new ExtensionError('At least one of `tabId` and `windowId` must be provided')
      const tab = this.tabOf(tabId)
      const window = windowId == null ? tab.documentGlobal : windowTracker.getWindow(windowId, context)
      if (tab && tab.documentGlobal !== window) throw new ExtensionError('The specified tab does not belong to the specified window.')
      return { tab, window }
    }

    show(where, context) {
      const { tab, window } = this.place(where, context)
      if (!this.api.isPressed) throw new ExtensionError('`sidePanel.open()` may only be called in response to a user gesture.')
      if (!this.isThere(this.optionsOf(tab))) throw new ExtensionError(`No active side panel for ${tab ? `tabId: ${where.tabId}` : `windowId: ${where.windowId}`}`)
      this.mark(window, tab)
      this.bar.updateWindow(window)
    }

    hide(where, context) {
      const { tab, window } = this.place(where, context)
      if (tab && !this.open.has(tab) && this.open.has(window)) throw new ExtensionError(`No active side panel for tabId: ${where.tabId}`)
      this.end(window, tab)
      this.bar.updateWindow(window)
    }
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
    async onManifestEntry() {
      const { extension } = this
      // An extension is new after it was added, changed or turned on, and not each time its background starts.
      this.isNew = extension.startupReason !== 'APP_STARTUP' || Boolean(extension.updateReason)

      // The engine calls this for every press that is meant for an extension: its button, its keys, its lines in lists.
      const { tabManager } = extension
      const { addActiveTabPermission } = tabManager
      tabManager.addActiveTabPermission = (...how) => {
        this.pressed = Date.now()
        return addActiveTabPermission.apply(tabManager, how)
      }
      extension.on('extension-proxy-context-load', (type, context) => {
        if (context.viewType === 'offscreen') Object.defineProperty(context, 'contextType', { value: 'OFFSCREEN_DOCUMENT' })
      })
      if (!extension.manifest.sidebar_action) return
      const [bar, { action }] = await Promise.all(['sidebarAction', 'browserAction'].map(name => this.engine(name)))
      this.panel = new Panel(this, bar, action)
    }

    onShutdown() {
      this.panel?.shutdown()
      this.closeHidden()
    }

    static onUninstall(id) {
      if (Panel.onButton().includes(id)) Panel.setOnButton(id, false)
    }

    /** The same thing of the engine for this extension. */
    engine = name => this.extension.apiManager.asyncGetAPI(name, this.extension)

    get isPressed() {
      return Date.now() - (this.pressed ?? 0) < PRESS_LASTS
    }

    /** Asks the person for more permissions. The engine's own function does the work, but it only knows the very moment of a
     * press. The background has no window for the question, so it comes in the one in front. */
    async request(what, context) {
      if (!this.isPressed) throw new ExtensionError('This function must be called during a user gesture')
      const { permissions } = (await this.engine('permissions')).getAPI(context)
      const ask = () => permissions.request({ ...what, data_collection: [] })
      return context.isBackgroundContext ? context.withPendingBrowser(context.pendingEventBrowser ?? windowTracker.topWindow.gBrowser.selectedBrowser, ask) : ask()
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
      onSession: ({ fire }) => ({
        unregister: lazy.extensionStorageSession.registerListener(this.extension, changes => this.isSessionOpen && fire.async(changes)),
        convert: next => void (fire = next),
      }),
    }

    getAPI(context) {
      const { id } = this.extension
      const event = name => new EventManager({ context, module: 'webstore', event: name, extensionApi: this }).api()
      const press = async () => void (this.pressed = Date.now())
      const isSessionOpen = async () => Boolean(this.isSessionOpen)
      const icon = (page, size) => this.icon(page, size)
      // Its scripts in web pages, its pages inside them and those in the developer tools need only this.
      const few = { press, isSessionOpen, onSession: event('onSession'), icon }
      if (context.envType === 'content_parent') return { webstore: few }
      if (context.envType === 'devtools_parent') {
        // Chrome counts lines from 0.
        const openResource = async (url, line, column = 0) => void (await context.devToolsToolbox.viewSourceInDebugger(url, line + 1, column))
        return { webstore: { ...few, openResource } }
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
          setPanelOnButton: async yes => Panel.setOnButton(id, yes),
          isPanelOnButton: async () => Panel.onButton().includes(id),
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

          clean: (how, types) => this.clean(how, types, context),
        },
      }
    }
  }
}
