/* What Git has to know to use keys out of the locked file: it has a program of its own for signing in to servers, which cannot reach them, so it
 * gets that of Windows. Everything is written into Git's own settings for this person, and can be put back as it was. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Subprocess: 'resource://gre/modules/Subprocess.sys.mjs' })

/** Only in tests: another file for the settings of Git. */
const TEST = 'custom.vault.git'

const slashes = path => path.replaceAll('\\', '/')
const ofWindows = name => slashes(PathUtils.join(Services.dirsvc.get('SysD', Ci.nsIFile).path, 'OpenSSH', name))

/** Whether this Windows has the programs for it. */
export const hasSsh = () => IOUtils.exists(PathUtils.join(Services.dirsvc.get('SysD', Ci.nsIFile).path, 'OpenSSH', 'ssh.exe'))

let found = null
/** Where Git is, or null. */
export const findGit = () => (found ??= lazy.Subprocess.pathSearch('git').catch(() => null))

async function git(...words) {
  const command = await findGit()
  if (!command) throw new Error('There is no Git on this computer')
  const file = Services.prefs.getStringPref(TEST, '')
  const { stdout, exitPromise } = await lazy.Subprocess.call({ command, arguments: words, environmentAppend: true, environment: file ? { GIT_CONFIG_GLOBAL: file } : {} })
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

/** What will stand there: with a `key`, the public part of one, also what makes Git sign each change with it. */
export const wanted = key => ({
  'core.sshCommand': ofWindows('ssh.exe'),
  ...(key && { 'gpg.format': 'ssh', 'gpg.ssh.program': ofWindows('ssh-keygen.exe'), 'user.signingkey': key.split(' ').slice(0, 2).join(' '), 'commit.gpgsign': 'true' }),
})

/** What stands there now under these names, with null for nothing. */
export async function now(names) {
  const values = {}
  for (const name of names) values[name] = await read(name)
  return values
}

/** Writes these. Gives back a function that puts everything back as it was before. */
export async function set(values) {
  const before = await now(Object.keys(values))
  const writeAll = async all => {
    for (const [name, value] of Object.entries(all)) await write(name, value)
  }
  try {
    await writeAll(values)
  } catch (error) {
    await writeAll(before).catch(console.error)
    throw error
  }
  return () => writeAll(before)
}
