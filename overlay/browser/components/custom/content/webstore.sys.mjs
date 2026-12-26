/* Bringing in extensions from the Chrome Web Store. Only when a person asks for one: nothing here looks into the store by
 * itself. The package goes to the engine as it came, and the engine checks who signed it (webstore-package.sys.mjs).
 *
 * Many makers offer the same extension for Firefox too. That one fits better here, so it is named first
 * (webstore-twins.sys.mjs). */

import { AddonManager } from 'resource://gre/modules/AddonManager.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'
import { twinOf } from './webstore-twins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionDNRLimits: 'resource://gre/modules/ExtensionDNRLimits.sys.mjs',
  ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
  ExtensionParent: 'resource://gre/modules/ExtensionParent.sys.mjs',
  NetUtil: 'resource://gre/modules/NetUtil.sys.mjs',
})

const STORE = 'https://chromewebstore.google.com'
const MOZILLA = 'https://addons.mozilla.org'

export { twinOf }

const isFromStore = ({ id }) => WebstorePackage.isStoreId(id)

/** Its page in the store, if it came from there. */
export const pageOf = addon => (isFromStore(addon) ? `${STORE}/detail/${WebstorePackage.nameOf(addon.id)}` : null)

/** Which extension a page of the store is about, if it is about one. */
export function nameIn(address) {
  const { host, pathname } = URL.parse(address) ?? {}
  if (host !== new URL(WebstorePackage.forTests('page') || STORE).host) return null
  return /^\/detail\/(?:[^/]+\/)?([a-p]{32})(?:\/|$)/.exec(pathname)?.[1] ?? null
}

/* ---- What is here, and what is on its way. The same for all windows. */

/** This very extension or the same one for Firefox, if one of them is here. One that was just removed can still come back. */
export async function hereAlready(name) {
  const twin = twinOf(name)
  const found = await AddonManager.getAddonsByIDs([WebstorePackage.idOf(name), ...(twin && !twin.isOther ? [twin.id] : [])])
  return found.find(Boolean) ?? null
}

const coming = new Set()
const followers = new Set()
const tell = () => followers.forEach(changed => changed())

const stays = addon => Boolean(addon && !(addon.pendingOperations & AddonManager.PENDING_UNINSTALL))

/** 'here', 'coming' or 'away', or 'covered' when another one that is here does the same work. */
export async function whereIs(name) {
  if (coming.has(name)) return 'coming'
  if (stays(await hereAlready(name))) return 'here'
  const { id, isOther } = twinOf(name) ?? {}
  return isOther && stays(await AddonManager.getAddonByID(id)) ? 'covered' : 'away'
}

const CHANGES = ['onInstalled', 'onUninstalling', 'onUninstalled', 'onOperationCancelled']

/** Calls `changed` whenever one comes or goes, in whatever way. Gives back what ends that. */
export function follow(changed) {
  const listener = Object.fromEntries(CHANGES.map(name => [name, changed]))
  AddonManager.addAddonListener(listener)
  followers.add(changed)
  return () => {
    AddonManager.removeAddonListener(listener)
    followers.delete(changed)
  }
}

/** Whoever asks for the same one again meanwhile gets nothing twice. */
export async function onItsWay(name, work) {
  if (coming.has(name)) return false
  coming.add(name)
  tell()
  try {
    return await work()
  } finally {
    coming.delete(name)
    tell()
  }
}

/* ---- What one from the store cannot do here */

const LACKS = { desktopCapture: 'capture', pageCapture: 'save', proxy: 'proxy', tabCapture: 'capture' }

/** As names of sentences in texts.mjs: by the permissions that it needs for that in Chrome, and by the lists with which it
 * stops adverts. Those that are too long for the engine are left out without a word. `read` gives a list of the package. */
async function lacksIn({ declarative_net_request: rules, oauth2, optional_permissions: later = [], permissions = [] }, read) {
  let room = lazy.ExtensionDNRLimits.GUARANTEED_MINIMUM_STATIC_RULES
  for (const { enabled, path } of rules?.rule_resources ?? []) if (enabled) room -= (await read(path.replace(/^\.?\//, ''))).length ?? 0
  return [...new Set([...[...permissions, ...later].map(name => LACKS[name]), oauth2 && 'google', room < 0 && 'lists'].filter(Boolean))]
}

/** Of those that were fetched or looked at since the browser was opened. */
const lacks = new Map()
export const lacksOf = id => lacks.get(id) ?? []

/** Looks at one that is here. The engine keeps the answer for as long as this version stays. */
export async function learnLacks({ id }) {
  const policy = WebExtensionPolicy.getByID(id)
  // One that is just starting, such as a new version, gets another policy as soon as its manifest is known.
  const { extension } = (await policy?.readyPromise) ?? policy ?? {}
  const manifest = extension?.manifest?.webstore
  if (!manifest) return
  const read = file => fetch(extension.baseURL + file).then(answer => answer.json()).catch(() => [])
  lacks.set(id, await lazy.ExtensionParent.StartupCache.get(extension, ['webstore', 'lacks', 2], () => lacksIn(manifest, read)))
}

/* ---- Using pages in the place of the person (driving/) */

const CONTROL = { permissions: ['debugger'], origins: [], data_collection: [] }

/** Those that were fetched since the browser was opened and want to do that. */
const controls = new Set()
export const wantsControl = id => controls.has(id)
/** Somebody has said yes to that. */
const allowControl = id => lazy.ExtensionPermissions.add(id, CONTROL, WebExtensionPolicy.getByID(id)?.extension)

/* ---- Installing */

/** Why it did not work, as the name of a sentence in texts.mjs. */
export class WebstoreError extends Error {
  constructor(reason, detail = reason) {
    super(detail)
    this.reason = reason
  }
}

const REASONS = {
  [AddonManager.ERROR_BLOCKLISTED]: 'blocked',
  [AddonManager.ERROR_FILE_ACCESS]: 'later',
  [AddonManager.ERROR_NETWORK_FAILURE]: 'offline',
  [AddonManager.ERROR_SIGNEDSTATE_REQUIRED]: 'unchecked',
  [AddonManager.ERROR_SOFT_BLOCKED]: 'blocked',
}
/** The reason of the engine, as the name of such a sentence. */
export const reasonOf = ({ error }) => REASONS[error] ?? 'refused'

export const refusal = install => new WebstoreError(reasonOf(install), `The engine refused it (${install.error})`)

const awaited = new Set()
/** Whether somebody here waits for it. They say what goes wrong, and not the engine (addons-button.mjs). */
export const isAwaited = install => awaited.has(install)

/** The engine asks the person, as it does for every extension. True when it was added, false when they said no. */
async function askAndInstall(install, browser, from) {
  const { documentGlobal: window, isConnected } = browser
  // Whoever has closed the page meanwhile cannot be asked there any more.
  if (!isConnected || window.closed) {
    install.cancel()
    return false
  }
  const { promise, resolve, reject } = Promise.withResolvers()
  const failed = () => reject(refusal(install))
  install.addListener({
    onInstallEnded: () => resolve(true),
    onInstallCancelled: () => resolve(false),
    onDownloadCancelled: () => (install.error ? failed() : resolve(false)),
    onInstallFailed: failed,
    onDownloadFailed: failed,
  })
  // The question goes with its window, and the engine does not say so.
  window.addEventListener('unload', () => resolve(false), { once: true })
  awaited.add(install)
  AddonManager.installAddonFromAOM(browser, Services.io.newURI(from), install)
  return promise.finally(() => awaited.delete(install))
}

/** A connection that has said nothing for so long counts as broken. */
const QUIET = 30_000
/** With fewer bytes than this a disk counts as full. Some packages are as large as that. */
const ROOM = 100_000_000

async function fetchPackage(name, path, signal) {
  const broken = new AbortController()
  signal?.addEventListener('abort', () => broken.abort())
  let timer
  const goOn = () => {
    clearTimeout(timer)
    timer = setTimeout(() => broken.abort(), QUIET)
  }
  goOn()
  try {
    const answer = await fetch(WebstorePackage.packageAddress(name), {
      signal: broken.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
    })
    // The store says "nothing here" for one that it no longer offers, or that needs a newer Chrome.
    if (answer.status === 204 || answer.status === 404) throw new WebstoreError('gone')
    if (!answer.ok) throw new WebstoreError('later', `The store answered with ${answer.status}`)
    for await (const part of answer.body) {
      goOn()
      await IOUtils.write(path, part, { mode: 'appendOrCreate' }).catch(async error => {
        const { diskSpaceAvailable } = await IOUtils.getFile(PathUtils.tempDir)
        throw new WebstoreError(diskSpaceAvailable < ROOM ? 'full' : 'later', String(error))
      })
    }
  } catch (error) {
    throw error instanceof WebstoreError ? error : new WebstoreError('offline', String(error))
  } finally {
    clearTimeout(timer)
  }
}

/** A file with JSON out of a package that is not here yet. */
async function readIn(path, name) {
  const zip = Cc['@mozilla.org/libjar/zip-reader;1'].createInstance(Ci.nsIZipReader)
  zip.open(await IOUtils.getFile(path))
  try {
    const stream = zip.getInputStream(name)
    return JSON.parse(lazy.NetUtil.readInputStreamToString(stream, stream.available(), { charset: 'utf-8' }).replace(/^\uFEFF/, ''))
  } catch {
    // It has comments or a fault. The engine reads it with more patience, and says so itself if it cannot.
    return {}
  } finally {
    zip.close()
  }
}

/* All of these give back { id, install, from, tidy }: the engine's `install` does nothing before somebody lets it, `from` is the place that
 * the question names, and `tidy` takes away what was only needed for this. */

/** The signal can end it on the way. */
async function fetchFromStore(name, signal) {
  const folder = await IOUtils.createUniqueDirectory(PathUtils.tempDir, 'extension')
  const tidy = () => IOUtils.remove(folder, { recursive: true, ignoreAbsent: true })
  try {
    const path = PathUtils.join(folder, `${name}.crx`)
    await fetchPackage(name, path, signal)
    const id = await WebstorePackage.prove(path).catch(error => {
      throw new WebstoreError('unsafe', String(error))
    })
    if (id !== WebstorePackage.idOf(name)) throw new WebstoreError('unsafe', 'The store sent another extension')
    const manifest = await readIn(path, 'manifest.json')
    if (manifest.theme) throw new WebstoreError('theme')
    if (manifest.app) throw new WebstoreError('app')
    lacks.set(id, await lacksIn(manifest, file => readIn(path, file)))
    controls[manifest.permissions?.includes('debugger') ? 'add' : 'delete'](id)
    const install = await AddonManager.getInstallForFile(await IOUtils.getFile(path), 'application/x-xpinstall', { source: 'webstore' })
    if (install.error) throw refusal(install)
    return { id, install, from: `${STORE}/`, tidy }
  } catch (error) {
    await tidy()
    throw error
  }
}

/** The newest version that Mozilla has of one. `page` is its name there, or its id. */
export async function fetchFromMozilla(id, page = id) {
  const address = `${WebstorePackage.forTests('mozilla') || MOZILLA}/firefox/downloads/latest/${encodeURIComponent(page)}/latest.xpi`
  return { id, install: await AddonManager.getInstallForURL(address, { telemetryInfo: { source: 'webstore' } }), from: `${MOZILLA}/firefox/`, tidy: async () => {} }
}

/** One that lies in a file. The engine checks who has signed it, as for every other one. The browser to which the file belongs can take it away
 * at any time, so a copy is used. */
export async function fetchFromFile(id, path) {
  const folder = await IOUtils.createUniqueDirectory(PathUtils.tempDir, 'extension')
  const tidy = () => IOUtils.remove(folder, { recursive: true, ignoreAbsent: true })
  try {
    const copy = PathUtils.join(folder, 'extension.xpi')
    await IOUtils.copy(path, copy)
    const install = await AddonManager.getInstallForFile(await IOUtils.getFile(copy), 'application/x-xpinstall', { source: 'file' })
    if (install.error) throw refusal(install)
    if (install.addon.id !== id) throw new WebstoreError('unsafe', 'The file holds another extension')
    return { id, install, from: `${MOZILLA}/firefox/`, tidy }
  } catch (error) {
    await tidy()
    throw error
  }
}

/** The same extension, made for Firefox by the same maker. */
const fetchTwin = name => fetchFromMozilla(twinOf(name).id, twinOf(name).page)

/** The engine asks about one that was fetched. */
export async function askAbout({ id, install, from, tidy }, browser) {
  try {
    const isAdded = await askAndInstall(install, browser, from)
    // The question has named this too (extension-notices.sys.mjs).
    if (isAdded && wantsControl(id)) await allowControl(id)
    return isAdded
  } finally {
    await tidy()
  }
}

export const addFromStore = (name, browser) => onItsWay(name, async () => askAbout(await fetchFromStore(name), browser))
export const addTwin = (name, browser) => onItsWay(name, async () => askAbout(await fetchTwin(name), browser))

/* ---- For whoever comes from Chrome and had extensions there */

/** What we can offer for these 32-letter names: { id, from: 'firefox' | 'chrome' | null, here, covered, name, twin, isOther,
 * fetch() }. The name is known only for what Mozilla offers. There `twin` is its id, and `isOther` says that it is another
 * extension which does the same work; `covered` says that this one is here already. Neither Google nor Mozilla is asked for any of
 * it, because then they would know which extensions somebody had. So whether the store still has one shows only in fetch(), which gives
 * back what fetchFromStore does (several-extensions.sys.mjs). When it fails, `reason` names a sentence in texts.mjs. */
export async function offersFor(names) {
  return Promise.all(
    names.map(async id => {
      const known = WebstorePackage.NAME.test(id)
      const twin = twinOf(id)
      const place = known ? await whereIs(id) : 'away'
      return {
        id,
        from: twin ? 'firefox' : known ? 'chrome' : null,
        here: place === 'here',
        covered: place === 'covered',
        name: twin?.name ?? null,
        twin: twin?.id ?? null,
        isOther: Boolean(twin?.isOther),
        fetch: signal => (twin ? fetchTwin(id) : fetchFromStore(id, signal)),
      }
    }),
  )
}
