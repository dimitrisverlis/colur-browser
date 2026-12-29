/* Several people on one computer, or several accounts of one person. Each of them has a browser of their own, with favourites, a
 * history, passwords, sign-ins, extensions and looks. The engine keeps their folders and a small list that all of them share, and each
 * of them runs as a program of its own (SelectableProfileService). This is the only place that talks with that service.
 *
 * As long as there is only one person nothing of it runs. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  forgetBox: 'resource://custom/bridge.sys.mjs',
  AsyncShutdown: 'resource://gre/modules/AsyncShutdown.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  Sqlite: 'resource://gre/modules/Sqlite.sys.mjs',
  SelectableProfileService: 'resource:///modules/profiles/SelectableProfileService.sys.mjs',
  vaultOf: 'resource://custom/vault.sys.mjs',
})
ChromeUtils.defineLazyGetter(lazy, 'store', () => ChromeUtils.importESModule('moz-src:///toolkit/profile/ProfilesDatastoreService.sys.mjs').ProfilesDatastoreService)

const { dirsvc, obs, prefs } = Services
const profiles = Cc['@mozilla.org/toolkit/profile-service;1'].getService(Ci.nsIToolkitProfileService)

/** Everybody who shows the people hears here that something about them has changed. */
export const CHANGED = 'custom-people'

/** Each of them also keeps in their own settings what they are called and how their picture looks: for the first moment, when nobody
 * has asked the list yet, and in case that list is lost. */
const NAME = 'custom.person.name'
const LOOK = 'custom.person.look'

/** What all of them share: whether everybody is asked at the start who they are, and whose browser opens when nobody says so. */
const ASKS = 'custom.people.asks'
const USUAL = 'custom.people.usual'
/** When somebody asked all the others to close their browser for a moment. */
const LEAVE = 'custom.people.leave'
const SHARED = [ASKS, USUAL, LEAVE]
/** The engine would share this too. But each of them says for themselves whether reports about crashes may be sent. */
const OWN = ['browser.crashReports.unsubmittedCheck.autoSubmit2']

/** In a new browser: who of another browser has things that should come here (old-browser.sys.mjs), as long as nobody has brought them. */
export const WISHED = 'custom.people.wished'

const LONGEST = 40
const nameFrom = words => words.replaceAll('\0', '').trim().slice(0, LONGEST)

/** The colours behind the pictures. White letters can be read on all of them. */
export const COLOURS = { blue: '#0057f5', green: '#0f766e', amber: '#b45309', red: '#b91c1c', violet: '#6d28d9', pink: '#be185d', grey: '#475569', brown: '#78350f' }

/** How the picture of somebody looks, as the engine keeps it: in the place for the name of a theme and its colours. */
const themeOf = look => ({ themeId: look, themeBg: COLOURS[look.split(' ')[0]] ?? COLOURS.blue, themeFg: '#ffffff' })

/** Whether there can be others here at all. Not for a browser that was started with a folder of its own, and not where whoever looks
 * after this computer does not want it. */
export const canShare = () => Boolean(profiles.currentProfile) && Services.policies.isAllowed('profileManagement')

/** Whether there has ever been anybody else. */
const isShared = () => prefs.getBoolPref('browser.profiles.created', false) || Boolean(profiles.currentProfile?.storeID)

/* ---- The engine's service, as we need it */

let service = null

/** A few of its functions do something else than here. */
function prepare() {
  if (service) return
  service = lazy.SelectableProfileService
  // Whoever is alone here has all of it switched off. Without this it would not repair a list that was cut off at its very beginning.
  prefs.getDefaultBranch('').setBoolPref('browser.profiles.enabled', true)
  service.updateEnabledState()
  const { constructor: kind, setDefaultProfileForGroup: setUsual, setShowProfileSelectorWindow: setAsking } = service
  kind.permanentSharedPrefs = [...kind.permanentSharedPrefs.filter(name => !OWN.includes(name)), ...SHARED]
  Object.assign(service, {
    // It would also ask when nobody else is here, or when somebody has said that they do not want that.
    setShowProfileSelectorWindow: async () => setAsking.call(service, asksAtStart() && (await service.getProfileCount()) > 1),
    // Whoever was used last is the usual one, unless they have chosen one for good.
    setDefaultProfileForGroup: async (one = service.currentProfile) => setUsual.call(service, (await chosenOne()) ?? one),
    // It would open a page of its own for that, which is not here.
    createNewProfile: () => Promise.reject(new Error('People are added in another way here')),
    // The colours of the window say nothing about whose it is.
    themeObserver() {},
    matchMediaObserver() {},
  })
}

const isThere = one => IOUtils.exists(PathUtils.join(one.path, 'prefs.js'))

/** The engine's own object for one of them. After somebody was deleted it gives their number to the next one, but never their folder. */
async function find({ id, folder }) {
  const one = await service.getProfile(id)
  if (one?.path !== folder || !(await isThere(one))) throw new Error('This person is not here any more')
  return one
}

async function chosenOne() {
  const id = Number(prefs.getStringPref(USUAL, ''))
  const one = id ? await service.getProfile(id) : null
  return one && (await isThere(one)) ? one : null
}

let waking = null

/** Begins with it, for whoever is not alone here. */
export function wake() {
  if (!canShare() || !isShared()) return null
  return (waking ??= begin().catch(error => {
    waking = null
    throw error
  }))
}

async function begin() {
  prepare()
  const isNew = await mend()
  const { showProfileSelector: asked } = profiles.currentProfile
  await service.init()
  if (!service.initialized) throw new Error('The list of people cannot be read')
  // What counts for all of them stood in the old list too.
  if (isNew) await service.flushAllSharedPrefsToDatabase()
  obs.addObserver(() => hear().catch(console.error), 'sps-profiles-updated')
  // A moment later the engine does not know the way to the browsers of the others any more.
  lazy.AsyncShutdown.appShutdownConfirmed.addBlocker('People: whose browser opens the next time', handOver)
  await hear()
  // The engine writes this down only together with something else. It has to stand there before the next start.
  if (profiles.currentProfile.showProfileSelector !== asked) await service.setShowProfileSelectorWindow()
  await comeBack()
}

/* ---- Who they are */

const personOf = one => ({ id: one.id, name: one.name, look: one.theme.themeId, folder: one.path, isMe: one.id === service.currentProfile?.id })

/** What this person is called and how their picture looks, or null as long as nobody else is here. */
export const me = () => (prefs.prefHasUserValue(NAME) ? { name: prefs.getStringPref(NAME), look: prefs.getStringPref(LOOK, '') } : null)

let all = []

/** Everybody, this person first: { id, name, look, folder, isMe }. */
export async function everybody() {
  if (!service?.initialized) await wake()
  if (!service?.initialized) return []
  all = (await service.getAllProfiles()).map(personOf).sort((a, b) => b.isMe - a.isMe || a.name.localeCompare(b.name))
  return all
}

/** The others, as far as is known at this moment. */
export const others = () => all.filter(({ isMe }) => !isMe)

/** Whether their browser is open. A word that means nothing to it reaches only one that is. */
export function isOpen({ folder }) {
  try {
    service.sendCommandLine(folder, ['--profiles-updated'], false)
    return true
  } catch {
    return false
  }
}

/** How everybody was when it was told last. The engine also tells when another browser has only asked whether this one is open. Two windows
 * that show everybody would then ask each other without end. */
let told = ''

/** Something was changed, here or in the browser of somebody else. */
async function hear() {
  leaveIfAsked()
  const { currentProfile: mine } = service
  const now = mine && (await service.getProfile(mine.id))
  // Somebody else has given this person another name or picture, and the engine does not look at that again by itself.
  if (now && (now.name !== mine.name || now.avatar !== mine.avatar || now.theme.themeId !== mine.theme.themeId)) await service.updateProfile(now)
  const isAlone = (await service.getProfileCount()) < 2
  // The engine writes this down whenever a window comes to the front, out of what each browser knows of it.
  profiles.currentProfile.showProfileSelector = !isAlone && asksAtStart()
  const pictures = (await service.getAllProfiles()).map(({ avatar }) => avatar)
  const state = JSON.stringify([await everybody(), pictures, asksAtStart(), usualOne()])
  if (state === told) return
  for (const [name, value] of [[NAME, now?.name], [LOOK, now?.theme.themeId]]) {
    if (isAlone || !value) prefs.clearUserPref(name)
    else if (prefs.getStringPref(name, '') !== value) prefs.setStringPref(name, value)
  }
  // Windows would show the pages that one of them visits most to all the others, in the list at the button of the browser.
  prefs.getDefaultBranch('').setBoolPref('browser.taskbar.lists.frequent.enabled', isAlone)
  await noteAll()
  told = state
  obs.notifyObservers(null, CHANGED)
}

/* ---- A second list, much simpler than the first one. Mozilla knows of people whose list was lost or spoiled while all of their
 * folders were still there (bug 2031051). */

const STORE = 'toolkit.profiles.storeID'
const groups = () => lazy.store.constructor.PROFILE_GROUPS_DIR
const secondList = () => PathUtils.join(groups(), 'people.json')
const relative = async path => lazy.SelectableProfileService.getRelativeProfilePath(await IOUtils.getDirectory(path))

async function noteAll() {
  const people = (await service.getAllProfiles()).map(one => ({ id: one.id, name: one.name, look: one.theme.themeId, avatar: one.avatar, folder: PathUtils.filename(one.path) }))
  // The language is for the question at the start, when nobody's settings are there yet.
  const [language] = Services.locale.appLocaleAsBCP47.split('-')
  await IOUtils.writeJSON(secondList(), { store: prefs.getStringPref(STORE, ''), language, people }, { tmpPath: `${secondList()}.${Services.appinfo.processID}` })
}

/** Everybody in it whose folder is still there, with its whole `path`. */
async function noted() {
  const { store = '', language = 'en', people = [] } = await IOUtils.readJSON(secondList()).catch(() => ({}))
  const root = dirsvc.get('DefProfRt', Ci.nsIFile).path
  const all = people.map(one => ({ ...one, path: PathUtils.join(root, one.folder) }))
  const there = await Promise.all(all.map(isThere))
  return { store, language, people: all.filter((_one, at) => there[at]) }
}

/** Whether the engine will be able to read its list. */
async function isSound(path) {
  if (!(await IOUtils.exists(path))) return true
  let list
  try {
    list = await lazy.Sqlite.openConnection({ path, openNotExclusive: true })
    const [state] = await list.execute('PRAGMA quick_check(1)')
    if ((await list.getSchemaVersion()) > 0) await list.execute('SELECT id, path, name, avatar, themeId, themeFg, themeBg FROM Profiles LIMIT 1')
    return state.getResultByIndex(0) === 'ok'
  } catch (error) {
    console.error(error)
    return false
  } finally {
    await list?.close()
  }
}

/** Whoever is missing in the engine's list, although their folder is still there, comes back into it. A list that cannot be read is kept
 * beside the new one, for whoever may want to look into it. Gives back whether the list had to begin anew. */
async function mend() {
  const path = PathUtils.join(groups(), `${prefs.getStringPref(STORE, '')}.sqlite`)
  if (!(await isSound(path))) for (const part of ['', '-wal', '-shm']) if (await IOUtils.exists(path + part)) await IOUtils.move(path + part, `${path}.spoiled${part}`)
  const list = await lazy.store.getConnection()
  const known = new Set((await list.execute('SELECT path FROM Profiles')).map(row => row.getResultByName('path')))
  const isNew = !known.size
  const { people } = await noted()
  const mine = me()
  if (mine) people.push({ ...mine, avatar: 'star', path: PathUtils.profileDir })
  for (const { id, name, look, avatar, path: folder } of people) {
    const place = await relative(folder)
    if (known.has(place)) continue
    known.add(place)
    // In a new list everybody keeps their number, because whose browser opens for links is known by that.
    await list.execute('INSERT INTO Profiles VALUES (:id, :path, :name, :avatar, :themeId, :themeFg, :themeBg)', { id: (isNew && id) || null, path: place, name, avatar, ...themeOf(look) })
  }
  return isNew && people.length > 0
}

/** The people who were here before, for somebody whose browser has just begun with nothing: the engine keeps in another list where
 * everybody's things are, and without that one it makes a new place. Gives back their names. */
export async function lost() {
  if (!canShare() || isShared()) return []
  const { people } = await noted()
  return people.filter(({ path }) => path !== PathUtils.profileDir).map(({ name }) => name)
}

/** Brings them back, beside whoever is here now: `mine`, { name, look, picture }, is what they are called from now on. */
export async function findAgain({ name, look, picture }) {
  const { store } = await noted()
  prefs.setStringPref(NAME, nameFrom(name))
  prefs.setStringPref(LOOK, look)
  prefs.setStringPref(STORE, store)
  prefs.setBoolPref('browser.profiles.created', true)
  // The entry of a copy of this program in another folder can still have that number, and then the engine finds neither of the two. That
  // entry also has to stand behind this one: whoever was used last there will be in both, and the engine takes the first.
  for (const one of [...profiles.profiles]) {
    if (one === profiles.currentProfile || one.storeID !== store) continue
    const { rootDir, name: entry } = one
    one.remove(false)
    if (rootDir.exists()) profiles.createProfile(rootDir, entry, 'people')
  }
  profiles.currentProfile.storeID = store
  await profiles.asyncFlush()
  await wake()
  const { id, path: folder } = service.currentProfile
  await change({ id, folder, name, look, picture })
}

/* ---- Adding, changing, opening and removing somebody */

/** The first time, this person gets into the list too: `mine` is what they are called from now on. */
async function beginWith(mine) {
  if (isShared()) return wake()
  // Whoever was here before comes back with the first new one, or their own browsers would know nobody any more.
  if ((await lost()).length) return findAgain(mine)
  prepare()
  await service.maybeSetupDataStore()
  const { id, path: folder } = service.currentProfile
  await change({ id, folder, ...mine })
  return (waking = begin())
}

/** Makes a browser for somebody: { name, look, picture }, with the picture as a file. The `settings` are there before it opens for the
 * first time, and `fill` can put more into its folder and give back more settings. One that `isInstead` takes the place of this one here
 * (takePlace). Gives back who it is. */
export async function add({ name, look, picture, settings = {}, fill = () => {}, isInstead = false }, mine) {
  await beginWith(mine)
  const folder = await service.createProfileDirs('person')
  let one
  try {
    await service.createProfileInitialFiles(folder, 'people')
    const { id, path } = service.currentProfile
    const more = { ...(await fill(folder.path)), ...(isInstead && { [INSTEAD]: JSON.stringify({ id, folder: path }) }) }
    const lines = Object.entries({ ...settings, ...more, [NAME]: nameFrom(name), [LOOK]: look }).map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});\n`)
    await IOUtils.writeUTF8(PathUtils.join(folder.path, 'prefs.js'), lines.join(''), { mode: 'append' })
    one = await service.insertProfile({ name: nameFrom(name), avatar: 'star', path: service.getRelativeProfilePath(folder), ...themeOf(look) })
  } catch (error) {
    // Whatever has come into it already, such as a history and sign-ins, would lie there for good, and nobody would ever see it.
    await profiles.removeProfileFilesByPath(folder, null, 0).catch(console.error)
    throw error
  }
  // From here on this person is in the list, also when something of this does not work.
  await one.setAvatar(picture).catch(console.error)
  await hear().catch(console.error)
  await service.setShowProfileSelectorWindow()
  return personOf(one)
}

/** In the settings of somebody who came from a copy: in whose place (copies.mjs). */
const INSTEAD = 'custom.people.instead'
let placing = null

/** Deletes whoever was there before, as soon as their browser is closed. Gives back whether that is done. */
export function takePlace() {
  const before = JSON.parse(prefs.getStringPref(INSTEAD, 'null'))
  return before ? (placing ??= replace(before).finally(() => (placing = null))) : false
}

async function replace(before) {
  // Something there can still want to stay open. Then the next start looks again.
  for (let left = PATIENCE; isOpen(before); left -= 500) {
    if (left <= 0) return false
    await wait(500)
  }
  const isHere = (await everybody()).some(({ id, folder }) => id === before.id && folder === before.folder)
  if (isHere) await remove(before)
  prefs.clearUserPref(INSTEAD)
  return isHere
}

const pictureAt = avatar => PathUtils.join(groups(), 'avatars', avatar)

/** Gives somebody another name or picture. */
export async function change({ id, folder, name, look, picture }) {
  const one = await find({ id, folder })
  const { avatar, hasCustomAvatar } = one
  await one.setNameAsync(nameFrom(name))
  await one.setThemeAsync(themeOf(look))
  await one.setAvatar(picture)
  if (hasCustomAvatar) await IOUtils.remove(pictureAt(avatar), { ignoreAbsent: true })
}

/** Opens somebody's browser, with these pages if there are any. */
export async function open(person, addresses = []) {
  // The engine would make an empty folder in the place of one that is gone.
  service.launchInstance(await find(person), addresses)
}

/** Deletes everything of somebody whose browser is closed. */
export async function remove({ id, folder }) {
  const one = await find({ id, folder })
  const { avatar, hasCustomAvatar } = one
  // Where the program for passwords keeps something for them stands in there.
  const vault = await lazy.vaultOf(folder)
  // A browser that was closed only now still writes for a moment, and nothing of it can be deleted before that.
  for (let left = 20; ; left--) {
    try {
      await service.deleteProfile(one)
      break
    } catch (error) {
      if (!left || isOpen({ folder })) throw error
      await wait(500)
    }
  }
  if (hasCustomAvatar) await IOUtils.remove(pictureAt(avatar), { ignoreAbsent: true })
  await vault.forget().catch(console.error)
  // Their favourites can also have been the same as those of another browser.
  await lazy.forgetBox(folder).catch(console.error)
  if (usualOne() === String(id)) prefs.clearUserPref(USUAL)
  // Nobody may be left among whom to choose. What somebody has said about the question stays, for whoever comes next.
  await service.setShowProfileSelectorWindow()
  // The browser would still want to open the one that is gone, and then nothing opens any more.
  await service.setDefaultProfileForGroup()
  await hear()
}

/* ---- What counts for all of them */

/** As soon as there are several people the browser asks at the start who is there, until somebody says that it should not. */
export const asksAtStart = () => prefs.getBoolPref(ASKS, true)

export async function askAtStart(value) {
  prefs.setBoolPref(ASKS, value)
  await service.setShowProfileSelectorWindow()
}

/** Whose browser opens from the icon and for links from other programs: the id of one of them, or '' for whoever was used last. */
export const usualOne = () => prefs.getStringPref(USUAL, '')

export async function setUsualOne(id) {
  prefs.setStringPref(USUAL, String(id))
  await service.setDefaultProfileForGroup()
}

/** For the question before anybody's browser is open (who-page.mjs): { people, usual, language, folders, askAgain }. `usual` is the one who
 * would be there without that question, `folders` gives those of one of them, and `askAgain` says whether everybody is asked the next
 * time too. */
export async function everybodyAtStart() {
  const { language, people: second } = await noted()
  const usual = { path: profiles.currentProfile.rootDir.path }
  const looks = ({ name, look, path }) => ({ name, path, colour: themeOf(look).themeBg, picture: look.split(' ')[1] })
  let first = []
  try {
    prepare()
    await service.init()
    first = await service.getAllProfiles()
  } catch (error) {
    console.error(error)
  }
  const people = (first.length ? first.map(one => ({ name: one.name, look: one.theme.themeId, path: one.path })) : second).map(looks)
  return {
    people: people.sort((a, b) => a.name.localeCompare(b.name)),
    usual: people.find(({ path }) => path === usual.path) ?? usual,
    language,
    async folders({ path }) {
      const root = await IOUtils.getDirectory(path)
      return [root, profiles.getLocalDirFromRootDir(root)]
    },
    async askAgain(value) {
      prefs.setBoolPref(ASKS, value)
      await service.flushSharedPrefToDatabase(ASKS)
      await service.setShowProfileSelectorWindow()
    },
  }
}

/* ---- A new version can only come in when nobody has the browser open. */

const REOPEN = 'custom.people.reopen'
/** The engine's word for whoever wants to have their pages again the next time. */
const PAGES = 'browser.sessionstore.resume_session_once'
const STARTED = Services.startup.getStartupInfo().process.getTime()
const PATIENCE = 40_000
const wait = ms => new Promise(resolve => lazy.setTimeout(resolve, ms))
/** The last time that somebody asked for this, and this browser has heard it. Its own requests are not for itself. */
let heard = STARTED

/** Who else has their browser open now. */
export const othersOpen = async () => (service?.initialized ? (await everybody()).filter(one => !one.isMe && isOpen(one)) : [])

/** Asks all the others to close their browser. They keep their pages, and open again as soon as this one does, or with comeBack. Gives back
 * whether nobody else is open any more: somebody can have something there that they do not want to lose. */
export async function closeOthers() {
  const open = await othersOpen()
  if (!open.length) return true
  heard = Date.now()
  prefs.setStringPref(LEAVE, String(heard))
  await service.flushSharedPrefToDatabase(LEAVE)
  const end = Date.now() + PATIENCE
  while (open.some(isOpen) && Date.now() < end) await wait(500)
  prefs.setStringPref(REOPEN, JSON.stringify(open.filter(one => !isOpen(one)).map(({ id, folder }) => ({ id, folder }))))
  return !open.some(isOpen)
}

/** Whether nothing would be lost here. A private window is gone once it is closed, the engine asks about downloads that are still on their way, and
 * whoever wants everything to be forgotten at the end would come back without their pages, and signed out everywhere. */
function mayLeave() {
  if (prefs.getBoolPref('privacy.sanitize.sanitizeOnShutdown', false)) return false
  for (const window of Services.wm.getEnumerator('navigator:browser')) if (lazy.PrivateBrowsingUtils.isWindowPrivate(window)) return false
  const isKept = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool)
  obs.notifyObservers(isKept, 'quit-application-requested', 'restart')
  return !isKept.data
}

/** Each request counts once, and only while whoever made it still waits. A page can ask here before it closes, and that question may not be
 * answered by the next request. */
function leaveIfAsked() {
  const when = Number(prefs.getStringPref(LEAVE, ''))
  const isLate = () => Math.abs(Date.now() - when) > PATIENCE
  if (when <= heard || isLate()) return
  heard = when
  // Whoever has thought about an answer for long would close a browser that nobody opens again.
  if (mayLeave() && !isLate()) leave()
}

/** Closes this browser, and does not ask whether several pages may go. Gives back whether it does: a page can want to stay. */
export function leave() {
  prefs.setBoolPref(PAGES, true)
  const isLeaving = Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit)
  if (!isLeaving) prefs.clearUserPref(PAGES)
  return isLeaving
}

/** Opens those again that were closed for that. */
export async function comeBack() {
  const closed = JSON.parse(prefs.getStringPref(REOPEN, '[]'))
  prefs.clearUserPref(REOPEN)
  for (const one of closed) await open(one).catch(console.error)
}

/** Whoever closes their browser while that of somebody else is open does not want it back with the next link. */
async function handOver() {
  if (Services.startup.restarting || !service.currentProfile) return
  const { setDefaultProfileForGroup: setUsual } = service
  // Whoever has just pressed on their window to close it has used it last, and the engine writes that down a little later.
  service.setDefaultProfileForGroup = async () => {}
  const other = (await service.getAllProfiles()).find(one => one.id !== service.currentProfile.id && isOpen({ folder: one.path }))
  if (other) await setUsual(other)
}
