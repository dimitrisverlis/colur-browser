/* A copy of everything that somebody has here, as one file, and the way back from it. The engine can do both (BackupService.sys.mjs), but it
 * sends people to Firefox, leaves out their sign-ins and what extensions have stored, and brings everything back into a profile of its own
 * kind. So only those parts of it are used that do the work.
 *
 * With a password the file is locked, and has the passwords, the cards and the sign-ins in it too. Without one it has none of them, because
 * whoever finds it can read all of it. */

import { ERRORS } from 'chrome://browser/content/backup/backup-constants.mjs'
import { AddonsBackupResource } from 'resource:///modules/backup/AddonsBackupResource.sys.mjs'
import { ArchiveDecryptor } from 'resource:///modules/backup/ArchiveEncryption.sys.mjs'
import { ArchiveEncryptionState } from 'resource:///modules/backup/ArchiveEncryptionState.sys.mjs'
import { BackupResource } from 'resource:///modules/backup/BackupResource.sys.mjs'
import { BackupService } from 'resource:///modules/backup/BackupService.sys.mjs'
import { BookmarksBackupResource } from 'resource:///modules/backup/BookmarksBackupResource.sys.mjs'
import { CookiesBackupResource } from 'resource:///modules/backup/CookiesBackupResource.sys.mjs'
import { CredentialsAndSecurityBackupResource } from 'resource:///modules/backup/CredentialsAndSecurityBackupResource.sys.mjs'
import { FormHistoryBackupResource } from 'resource:///modules/backup/FormHistoryBackupResource.sys.mjs'
import { PlacesBackupResource } from 'resource:///modules/backup/PlacesBackupResource.sys.mjs'
import { PreferencesBackupResource } from 'resource:///modules/backup/PreferencesBackupResource.sys.mjs'
import { SessionStoreBackupResource } from 'resource:///modules/backup/SessionStoreBackupResource.sys.mjs'
import { SiteSettingsBackupResource } from 'resource:///modules/backup/SiteSettingsBackupResource.sys.mjs'
import { ONLY, OWN_FOLDER } from './home-pictures.sys.mjs'
import { me } from './people.sys.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  copyExtensions: 'resource://custom/own-extensions.sys.mjs',
  NetUtil: 'resource://gre/modules/NetUtil.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  SearchUtils: 'moz-src:///toolkit/components/search/SearchUtils.sys.mjs',
  waitFor: 'resource://custom/vault-move.sys.mjs',
})

const ZipReader = Components.Constructor('@mozilla.org/libjar/zip-reader;1', 'nsIZipReader', 'open')
const FileOutput = Components.Constructor('@mozilla.org/network/file-output-stream;1', 'nsIFileOutputStream', 'init')

const { filename, join, parent, profileDir } = PathUtils
const { appinfo, logins, obs, prefs, vc } = Services
const { copyFiles, copySqliteDatabases } = BackupResource

/* ---- What goes into it */

const isClearedAtTheEnd = what => prefs.getBoolPref('privacy.sanitize.sanitizeOnShutdown', false) && prefs.getBoolPref(`privacy.clearOnShutdown_v2.${what}`, false)

const THINGS = 'things'
/** What the engine calls the folders in which extensions store something. */
const OF_EXTENSION = /^moz-extension\+\+\+[\w-]+(\^[\w=&-]+)?$/

/** Password managers and wallets come with what they have stored only in a file that is locked. */
class Extensions extends AddonsBackupResource {
  async backup(place, _folder, isLocked) {
    // With their long names in it the way to a file would be longer than Windows allows.
    const names = []
    const { without } = await lazy.copyExtensions(place, { isWhole: isLocked, placeOf: name => [THINGS, String(names.push(name) - 1)] })
    const packages = await IOUtils.getChildren(join(place, 'extensions'))
    const times = Object.fromEntries(await Promise.all(packages.map(async path => [filename(path), (await IOUtils.stat(join(profileDir, 'extensions', filename(path)))).lastModified])))
    return { without, names, times }
  }
  async recover({ names, times }, place, folder) {
    await copyFiles(place, folder, (await IOUtils.getChildren(place, { ignoreAbsent: true })).map(filename).filter(name => name !== THINGS))
    // The engine takes one whose file is newer than it knows for a new version, and lets it welcome somebody again.
    for (const [name, time] of Object.entries(times)) await IOUtils.setModificationTime(join(folder, 'extensions', name), time)
    const all = join(folder, 'storage', 'default')
    await IOUtils.makeDirectory(all)
    for (const [at, name] of names.entries()) if (OF_EXTENSION.test(name)) await IOUtils.copy(join(place, THINGS, String(at)), join(all, name), { recursive: true })
    return null
  }
}

const SEARCH = 'search.json.mozlz4'

/** On the way back the engine would also compare what all people here share about reports to Mozilla. They share less than it believes. */
class Settings extends PreferencesBackupResource {
  async recover({ profileDirName }, place, folder) {
    await copyFiles(place, folder, (await IOUtils.getChildren(place, { ignoreAbsent: true })).map(filename))
    const path = join(folder, SEARCH)
    if (!(await IOUtils.exists(path))) return null
    // Which engine is in use counts only with a seal that has the name of the folder in it. One that was right there is right here too.
    const all = await IOUtils.readJSON(path, { decompress: true })
    const sealOf = (words, name) => lazy.SearchUtils.getVerificationHash(words, name)
    const renew = (words, holder, name) => {
      if (holder[name] && holder[name] === sealOf(words, profileDirName)) holder[name] = sealOf(words, filename(folder))
    }
    for (const which of ['defaultEngineId', 'privateDefaultEngineId']) renew(all.metaData[which], all.metaData, `${which}Hash`)
    for (const { _loadPath, _metaData } of all.engines) renew(_loadPath, _metaData, 'loadPathHash')
    await IOUtils.writeJSON(path, all, { compress: true })
    return null
  }
}

/** The engine can do this, and leaves it out. */
class SignIns extends CookiesBackupResource {
  static get requiresEncryption() {
    return true
  }
  static get canBackupResource() {
    return !isClearedAtTheEnd('cookiesAndStorage')
  }
}

/** What has come from other browsers (moving-in.sys.mjs). */
const LEDGER = 'moved-in.sqlite'
/** Their photographs behind the home page (home-pictures.sys.mjs), and the only one that older copies have. */
const PICTURES = [OWN_FOLDER, ONLY]
/** How the next copy is locked without asking for the password again. The password itself does not stand in it. */
const LOCK = 'copies-lock.json'

class Ours extends BackupResource {
  static get key() {
    return 'ours'
  }
  static get requiresEncryption() {
    return false
  }
  async backup(place, folder, isLocked) {
    await copySqliteDatabases(folder, place, [LEDGER])
    await copyFiles(folder, place, PICTURES)
    if (isLocked) await copyFiles(folder, place, [LOCK])
    return me() ?? {}
  }
  async recover(_entry, place, folder) {
    await copyFiles(place, folder, [LEDGER, LOCK, ...PICTURES])
    return null
  }
}

/** The locked file with the passwords, for whoever has one. It goes into every copy as it is, because without its main password nobody opens it. */
class Vault extends BackupResource {
  static get key() {
    return 'vault'
  }
  static get requiresEncryption() {
    return false
  }
  static get canBackupResource() {
    return lazy.vault.isOn() && lazy.vault.isThere()
  }
  async backup(place) {
    const { file } = await lazy.vault.ask('state')
    await IOUtils.copy(file, join(place, lazy.vault.BROUGHT))
    return { file }
  }
  async recover(_entry, place, folder) {
    await copyFiles(place, folder, [lazy.vault.BROUGHT])
    return null
  }
}

/** The names of all of them are those of the engine. */
const PARTS = Object.fromEntries(
  [PlacesBackupResource, BookmarksBackupResource, Settings, Extensions, SessionStoreBackupResource, SiteSettingsBackupResource, FormHistoryBackupResource, CredentialsAndSecurityBackupResource, SignIns, Vault, Ours].map(part => [
    part.key,
    part,
  ]),
)

/* ---- The page that shows when somebody opens the file */

const isGreek = () => Services.locale.appLocaleAsBCP47.startsWith('el')
const brand = () => Services.strings.createBundle('chrome://branding/locale/brand.properties').GetStringFromName('brandShortName')
const safely = words => words.replace(/[&<>"]/g, letter => `&#${letter.charCodeAt()};`)

const PAGE = {
  el: {
    title: name => `Αντίγραφο ασφαλείας του ${name}`,
    made: 'Φτιάχτηκε',
    computer: 'Υπολογιστής',
    who: 'Άτομο',
    lock: 'Κλειδωμένο με κωδικό',
    yes: 'Ναι. Χωρίς τον κωδικό δεν ανοίγει κανείς όσα έχει μέσα.',
    no: 'Όχι. Όποιος έχει αυτό το αρχείο μπορεί να δει το ιστορικό και τα αγαπημένα που έχει μέσα.',
    how: 'Για να τα φέρετε πίσω',
    steps: name => [`Ανοίξτε το ${name}. Αν δεν το έχετε σε αυτόν τον υπολογιστή, εγκαταστήστε το πρώτα.`, 'Πηγαίνετε στις Ρυθμίσεις, στο «Έκδοση και βοήθεια», και πατήστε «Αντίγραφο ασφαλείας».', 'Διαλέξτε αυτό το αρχείο.'],
  },
  en: {
    title: name => `Backup of ${name}`,
    made: 'Made',
    computer: 'Computer',
    who: 'Person',
    lock: 'Locked with a password',
    yes: 'Yes. Without the password nobody can open what is in it.',
    no: 'No. Whoever has this file can see the history and the favourites in it.',
    how: 'To bring it back',
    steps: name => [`Open ${name}. If it is not on this computer, install it first.`, 'Go to Settings, to “Version and help”, and press “Backup”.', 'Choose this file.'],
  },
}

const STYLE = `
:root { color-scheme: light dark; font: 16px/1.55 "Fira Sans", "Segoe UI", sans-serif; }
body { max-width: 34em; margin: 12vh auto; padding: 0 24px; background: light-dark(#fff, #14161a); color: light-dark(#1b1d21, #eceef2); }
img { width: 64px; height: 64px; }
h1 { margin: 18px 0 24px; font-size: 28px; line-height: 1.2; }
h2 { margin: 36px 0 8px; font-size: 18px; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 24px; margin: 0; padding: 18px 20px; border: 1px solid light-dark(#d9dce2, #33373f); border-radius: 8px; }
dt { color: light-dark(#5c626d, #a3a9b5); }
dd { margin: 0; overflow-wrap: anywhere; }
ol { margin: 0; padding-inline-start: 22px; }
li { margin: 6px 0; }`

async function pictureOfOurs() {
  const bytes = await (await fetch('chrome://branding/content/icon128.png')).arrayBuffer()
  return `data:image/png;base64,${new Uint8Array(bytes).toBase64()}`
}

/** The engine looks for the first two lines, and puts everything else behind the last one. */
async function draw({ date, machineName, profileName }, isLocked) {
  const words = PAGE[isGreek() ? 'el' : 'en']
  const when = new Intl.DateTimeFormat(Services.locale.appLocaleAsBCP47, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(date))
  const facts = [[words.made, when], [words.computer, machineName], [words.who, profileName], [words.lock, isLocked ? words.yes : words.no]].filter(([, value]) => value)
  return `<!DOCTYPE html>
<!-- Version: 1 -->
<html lang="${isGreek() ? 'el' : 'en'}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safely(words.title(brand()))}</title>
<style>${STYLE}</style>
</head>
<body>
<img src="${await pictureOfOurs()}" alt="">
<h1>${safely(words.title(brand()))}</h1>
<dl>${facts.map(([name, value]) => `<dt>${safely(name)}</dt><dd>${safely(value)}</dd>`).join('')}</dl>
<h2>${safely(words.how)}</h2>
<ol>${words.steps(brand()).map(step => `<li>${safely(step)}</li>`).join('')}</ol>
</body>
</html>`
}

/* ---- Making one */

/** What everybody can read who has the file: when and where it was made, and nothing about an account. A copy of Firefox looks the same but
 * for the mark that it is ours. */
const factsOf = ({ accountEmail, accountID, profileGroupID, ...others }) => ({ ...others, legacyClientID: '', machineName: others.deviceName ?? '', profileName: me()?.name ?? '', isOurs: true })

class Copies extends BackupService {
  /** Where the file shall lie. */
  goal = ''

  /** The engine would give the folder a name and a picture of its own. */
  async resolveArchiveDestFolderPath() {
    return parent(this.goal)
  }

  renderTemplate(_template, isLocked, about) {
    return draw(about, isLocked)
  }

  createArchive(path, template, packed, lock, about) {
    return super.createArchive(path, template, packed, lock, factsOf(about))
  }

  /** The engine would delete the other copies there. */
  async finalizeSingleFileArchive(from) {
    await IOUtils.move(from, this.goal)
    return this.goal
  }

  /** The engine looks for the names by a pattern, and finds none that has a sign of these patterns in it, as the folders of extensions do. */
  async decompressRecoveryFile(packed, folder) {
    const reader = new ZipReader(await IOUtils.getFile(packed))
    try {
      // Each part has a number that shows whether it is whole.
      reader.test(null)
      for (const name of reader.findEntries(null)) if (!name.endsWith('/')) await takeOut(reader, name, await IOUtils.getFile(folder, ...name.split('/')))
    } finally {
      reader.close()
    }
  }
}

const takeOut = (reader, name, file) =>
  new Promise((resolve, reject) => lazy.NetUtil.asyncCopy(reader.getInputStream(name), new FileOutput(file, -1, -1, Ci.nsIFileOutputStream.DEFER_OPEN), result => (Components.isSuccessCode(result) ? resolve() : reject(new Error(`${name} cannot be written`)))))

/** Whoever looks after this computer can forbid either. */
export const isAllowed = () => {
  const { archiveEnabledStatus, restoreEnabledStatus } = new Copies(PARTS)
  return { making: archiveEnabledStatus.enabled, comingBack: restoreEnabledStatus.enabled }
}

/** Where and when the last one was made: { path, when }. */
const LAST = 'custom.copies.last'
export const lastCopy = () => JSON.parse(prefs.getStringPref(LAST, 'null'))

/** Makes the file, locked if there is a `lock`. Gives back what of this person is missing in it, because the engine would only write into its
 * console that it could not read their passwords: { parts, extensions }, the parts as it names them, and the names of extensions without what
 * these have stored. */
async function write(path, lock) {
  const copies = new Copies(PARTS)
  copies.goal = path
  const { manifest } = await copies.createBackup({ reason: 'person', encState: lock })
  prefs.setStringPref(LAST, JSON.stringify({ path, when: Date.now() }))
  const wanted = Object.values(PARTS).filter(part => part.canBackupResource && (lock || !part.requiresEncryption))
  const { resources } = manifest
  return { parts: wanted.map(({ key }) => key).filter(key => !(key in resources)), extensions: resources[Extensions.key]?.without ?? [] }
}

/** One file, locked if there is a `password`. With `isWeekly` a new one comes beside it every week. */
export async function make(path, password, { isWeekly = false } = {}) {
  const lock = password ? (await ArchiveEncryptionState.initialize(password)).instance : null
  if (!isWeekly) return write(path, lock)
  // It stands in the file already that they go on.
  await beginWeekly(parent(path), lock)
  try {
    const lacks = await write(path, lock)
    keepWeekly({ files: [path], when: Date.now() })
    return lacks
  } catch (error) {
    await endWeekly()
    throw error
  }
}

/* ---- One every week */

/** { folder, isLocked, files, when }: where they go, those that were made this way, and when the last one was. */
const WEEKLY = 'custom.copies.weekly'
const WEEK = 7 * 24 * 60 * 60 * 1000
/** So many of them stay. */
const KEPT = 2

export const weekly = () => JSON.parse(prefs.getStringPref(WEEKLY, 'null'))

const keepWeekly = what => prefs.setStringPref(WEEKLY, JSON.stringify({ ...weekly(), ...what }))
const lockFile = () => join(profileDir, LOCK)

/** From here on the password is not needed any more. */
async function beginWeekly(folder, lock) {
  if (lock) await IOUtils.writeJSON(lockFile(), await lock.serialize())
  else await IOUtils.remove(lockFile(), { ignoreAbsent: true })
  keepWeekly({ folder, isLocked: Boolean(lock), files: [], when: Date.now() })
  followWeekly()
}

export async function endWeekly() {
  prefs.clearUserPref(WEEKLY)
  await IOUtils.remove(lockFile(), { ignoreAbsent: true })
}

/** What the files are called: with the name of this person, when there are several of them here. */
export function nameFor(when = new Date()) {
  const day = [when.getFullYear(), when.getMonth() + 1, when.getDate()].map(number => String(number).padStart(2, '0')).join('-')
  return [brand(), me()?.name.replace(/[\\/:*?"<>|]/g, ' ').trim(), day].filter(Boolean).join(' ')
}

/** The windows hear here when one could not be made: { error, folder }. */
export const TOLD = 'custom-copies'
const tell = what => obs.notifyObservers({ wrappedJSObject: what }, TOLD)

let isRenewing = false

/** Makes the next one when a week is over, and takes away the oldest. */
export async function renew() {
  const last = weekly()
  if (!last || isRenewing || Date.now() - last.when < WEEK) return
  isRenewing = true
  const { folder, isLocked } = last
  // A folder that is gone, for example on a stick, does not come back by asking again in a minute.
  const failed = reason => {
    keepWeekly({ when: Date.now() - WEEK / 2 })
    tell({ error: reason, folder })
  }
  try {
    if (!(await IOUtils.exists(folder))) return failed('folder')
    // Without it the file would lie there open, and somebody has wanted it locked.
    if (isLocked && !(await IOUtils.exists(lockFile()))) return failed('lock')
    const lock = isLocked ? (await ArchiveEncryptionState.initialize(await IOUtils.readJSON(lockFile()))).instance : null
    const path = join(folder, `${nameFor()}.html`)
    await write(path, lock)
    const files = [...last.files.filter(one => one !== path), path]
    const old = files.splice(0, Math.max(0, files.length - KEPT))
    keepWeekly({ files, when: Date.now() })
    // Somebody may have put something else there under the same name.
    for (const one of old) if (await look(one).then(() => true, () => false)) await IOUtils.remove(one, { ignoreAbsent: true }).catch(console.error)
  } catch (error) {
    console.error(error)
    failed('work')
  } finally {
    isRenewing = false
  }
}

let isFollowing = false

/** The engine says once a day that nobody is using the computer at this moment. */
export function followWeekly() {
  if (isFollowing) return
  isFollowing = true
  obs.addObserver(() => renew().catch(console.error), 'idle-daily')
}

/* ---- The way back */

/** Why a file cannot be brought back. */
export const reasonOf = ({ cause }) => ({ [ERRORS.UNAUTHORIZED]: 'password', [ERRORS.UNSUPPORTED_BACKUP_VERSION]: 'newer', [ERRORS.UNSUPPORTED_APPLICATION]: 'other' })[cause] ?? 'unread'
const because = cause => Object.assign(new Error('This copy cannot be brought back'), { cause })

/** What a file says about itself without its password: { when, computer, name, isLocked }. */
export async function look(path) {
  const { isEncrypted, archiveJSON } = await new Copies(PARTS).sampleArchive(path)
  const { appVersion, date, isOurs, machineName, profileName } = archiveJSON.meta
  if (!isOurs) throw because(ERRORS.UNSUPPORTED_APPLICATION)
  // Its databases could not be read here.
  if (vc.compare(appinfo.version, appVersion) < 0) throw because(ERRORS.UNSUPPORTED_BACKUP_VERSION)
  return { when: Date.parse(date), computer: machineName, name: profileName, isLocked: isEncrypted, about: archiveJSON }
}

/** Whether this person has nothing here yet that they could miss. */
export async function hasNothing() {
  if (lazy.vault.isOn()) return false
  const database = await lazy.PlacesUtils.promiseDBConnection()
  const [row] = await database.execute("SELECT (SELECT COUNT(*) FROM moz_bookmarks b JOIN moz_places h ON h.id = b.fk WHERE b.type = 1 AND h.url NOT GLOB 'place:*') AS kept, (SELECT COUNT(*) FROM moz_historyvisits) AS seen")
  return !row.getResultByName('kept') && row.getResultByName('seen') < FEW && !(await logins.countLoginsAsync('', '', ''))
}
/** Looking at a page or two is nothing yet. */
const FEW = 10

/** These belong to one folder or to one computer: who somebody is here, and what is tied to another program or to an account. The first ones
 * the new folder has already. */
const NOT_THESE = /^user_pref\("(toolkit\.profiles\.|browser\.profiles\.|custom\.(person|people|bridge|vault)\.|services\.sync\.|identity\.fxaccounts\.)/
const COPIES = /^user_pref\("custom\.copies\./
const isLine = line => line.startsWith('user_pref(')
const linesOf = async path => (await IOUtils.readUTF8(path)).split(/\r?\n/).filter(isLine)

/** The account at Mozilla stands among the passwords. Two browsers with one sign-in would throw each other out. */
const ACCOUNT = 'chrome://FirefoxAccounts'

async function withoutAccount(folder) {
  const path = join(folder, 'logins.json')
  // The engine would take this one if it could not read the first.
  await IOUtils.remove(join(folder, 'logins-backup.json'), { ignoreAbsent: true })
  if (!(await IOUtils.exists(path))) return
  const all = await IOUtils.readJSON(path)
  await IOUtils.writeJSON(path, { ...all, logins: (all.logins ?? []).filter(({ hostname }) => hostname !== ACCOUNT) })
}

/** The engine's word for whoever wants to have their pages again the next time. */
const PAGES = 'browser.sessionstore.resume_session_once'
/** The engine puts these in their place when the new browser opens for the first time. */
const FAVOURITES = 'bookmarks.jsonlz4'

/** Opens a file and lays out what is in it. Nothing of this person changes, and `end` takes it away again. `fill` puts it into the folder of a
 * browser that has never been open and gives back the settings that have to stand there too (add in people.sys.mjs). When that comes in the
 * place of this one the copies of every week go on. */
export async function unpack(path, password) {
  const { isLocked, about } = await look(path)
  // A wrong one shows here, and not after a minute.
  if (isLocked) await ArchiveDecryptor.initialize(password, about)
  const place = join(profileDir, 'copy-coming')
  const [packed, all] = [join(place, 'all.zip'), join(place, 'all')]
  const copies = new Copies(PARTS)
  const end = async () => {
    await Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore).asyncDeleteSecret(BackupService.RECOVERY_OSKEYSTORE_LABEL).catch(console.error)
    await IOUtils.remove(place, { recursive: true, ignoreAbsent: true, retryReadonly: true }).catch(console.error)
  }
  await IOUtils.remove(place, { recursive: true, ignoreAbsent: true, retryReadonly: true })
  await IOUtils.makeDirectory(place)
  try {
    await copies.extractCompressedSnapshotFromArchive(path, packed, password)
    await copies.decompressRecoveryFile(packed, all)
    await IOUtils.remove(packed)
    const { resources } = await IOUtils.readJSON(join(all, BackupService.MANIFEST_FILE_NAME))

    const fill = async (folder, { isHere }) => {
      const ofFolder = await linesOf(join(folder, 'prefs.js'))
      for (const [key, entry] of Object.entries(resources)) {
        const part = PARTS[key]
        // What needs a lock did not come from us when it lies in a file without one.
        if (part && (isLocked || !part.requiresEncryption)) await new part().recover(entry, join(all, key), folder)
      }
      const brought = await linesOf(join(folder, 'prefs.js'))
      const settings = brought.filter(line => !NOT_THESE.test(line) && (isHere || !COPIES.test(line)))
      // The locked file waits until somebody opens it there, and until then it is as if they had none.
      const { [Vault.key]: vault } = resources
      const waiting = vault ? lazy.waitFor(vault.file, brought) : null
      await IOUtils.writeUTF8(join(folder, 'prefs.js'), `${[prefs.prefsJsPreamble, ...settings.filter(line => !waiting?.isOver(line)), ...ofFolder].join('\n')}\n`)
      if (!isHere) await IOUtils.remove(join(folder, LOCK), { ignoreAbsent: true })
      await withoutAccount(folder)
      const favourites = join(all, BookmarksBackupResource.key, FAVOURITES)
      if (await IOUtils.exists(favourites)) {
        await IOUtils.copy(favourites, join(folder, FAVOURITES))
        await IOUtils.writeJSON(join(folder, BackupService.POST_RECOVERY_FILE_NAME), { [BookmarksBackupResource.key]: { bookmarksBackupPath: join(folder, FAVOURITES) } })
      }
      return { [PAGES]: true, ...waiting?.settings }
    }
    return { ...resources[Ours.key], fill, end }
  } catch (error) {
    await end()
    throw error
  }
}
