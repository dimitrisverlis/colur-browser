/* What Git has to know to use keys out of the locked file: it has a program of its own for signing in to servers, which cannot reach them, so it
 * gets that of Windows. Everything is written into Git's own settings for this person, and can be put back as it was, also much later. */

import { homeOf, isTrial } from './vault.sys.mjs'

const { env, prefs } = Services

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Subprocess: 'resource://gre/modules/Subprocess.sys.mjs' })

const slashes = path => path.replaceAll('\\', '/')
const slashless = path => path.replaceAll('/', '\\')
const ofWindows = name => slashes(PathUtils.join(Services.dirsvc.get('SysD', Ci.nsIFile).path, 'OpenSSH', name))

/** Whether this Windows has the programs for it. */
export const hasSsh = () => IOUtils.exists(PathUtils.join(Services.dirsvc.get('SysD', Ci.nsIFile).path, 'OpenSSH', 'ssh.exe'))

/** Where its installer puts it, for one person or for all of them. */
const USUAL = [['ProgramFiles', 'Git\\cmd'], ['ProgramW6432', 'Git\\cmd'], ['ProgramFiles(x86)', 'Git\\cmd'], ['LOCALAPPDATA', 'Programs\\Git\\cmd']]

let found = null
/** Where Git is, or null. The engine's own search ends at a place in the PATH that is empty or stands in quotes, as many have one. */
export async function findGit() {
  if (found && (await IOUtils.exists(found))) return found
  const usual = USUAL.map(([name, rest]) => env.get(name) && `${env.get(name)}\\${rest}`)
  // A place without a letter would mean whichever folder somebody happens to be in.
  const places = [...env.get('PATH').split(';').map(one => one.replaceAll('"', '').trim()), ...usual].filter(one => /^[a-z]:[\\/]/i.test(one))
  for (const place of places) {
    const path = `${slashless(place).replace(/\\+$/, '')}\\git.exe`
    if (await IOUtils.exists(path).catch(() => false)) return (found = path)
  }
  return null
}

async function git(...words) {
  const command = await findGit()
  if (!command) throw new Error('There is no Git on this computer')
  // A test has settings of its own for Git.
  const environment = isTrial() ? { GIT_CONFIG_GLOBAL: PathUtils.join(homeOf(), '.gitconfig') } : {}
  // Without a way for complaints the engine hears nothing at all of a program that ends so soon.
  const { stdout, exitPromise } = await lazy.Subprocess.call({ command, arguments: words, environmentAppend: true, environment, stderr: 'pipe' })
  let said = ''
  for (let part; (part = await stdout.readString()); ) said += part
  const { exitCode } = await exitPromise
  return { said: said.trim(), exitCode }
}

const read = async name => {
  const { said, exitCode } = await git('config', '--global', '--get', name)
  return exitCode ? null : said
}

async function write(name, value) {
  const { exitCode } = await (value === null ? git('config', '--global', '--unset-all', name) : git('config', '--global', '--replace-all', name, value))
  // 5: there was nothing to take away.
  if (exitCode && !(value === null && exitCode === 5)) throw new Error(`Git does not take ${name}`)
}

/** The public part of a key without the words after it, or nothing when it is something else. */
export const plainKey = words => /^(?:ssh|ecdsa|sk)-[\w@.-]+ [\w+/]+=*(?=\s|$)/.exec(words)?.[0]

/** What will stand there: with a `key`, the public part of one, also what makes Git sign each change with it. Without `key::` Git would take most
 * kinds for the name of a file. */
export const wanted = key => ({
  'core.sshCommand': ofWindows('ssh.exe'),
  ...(key && { 'gpg.format': 'ssh', 'gpg.ssh.program': ofWindows('ssh-keygen.exe'), 'user.signingkey': `key::${plainKey(key)}`, 'commit.gpgsign': 'true' }),
})

/** What stands there now under these names, with null for nothing. */
export async function now(names) {
  const values = {}
  for (const name of names) values[name] = await read(name)
  return values
}

async function writeAll(all) {
  for (const [name, value] of Object.entries(all)) await write(name, value)
}

/** What stood there before us, and what we have written: { name: [before, ours] }. */
const BEFORE = 'custom.vault.git.before'
const remembered = () => JSON.parse(prefs.getStringPref(BEFORE, '{}'))

/** Writes these, and remembers what stood there. */
export async function set(values) {
  const before = await now(Object.keys(values))
  try {
    await writeAll(values)
  } catch (error) {
    await writeAll(before).catch(console.error)
    throw error
  }
  const known = remembered()
  for (const [name, value] of Object.entries(values)) {
    // Whoever changes it a second time still wants back what was there before the first one.
    const [first, ours] = known[name] ?? []
    known[name] = [ours !== undefined && ours === before[name] ? first : before[name], value]
  }
  prefs.setStringPref(BEFORE, JSON.stringify(known))
}

/** Whether anything of ours stands there. */
export const canPutBack = () => prefs.prefHasUserValue(BEFORE)

/** Everything is as it was before us, except for what somebody has changed there since. */
export async function putBack() {
  const known = remembered()
  const there = await now(Object.keys(known))
  await writeAll(Object.fromEntries(Object.entries(known).filter(([name, [, ours]]) => there[name] === ours).map(([name, [before]]) => [name, before])))
  prefs.clearUserPref(BEFORE)
}
