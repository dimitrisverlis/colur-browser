// The browser keeps a few things outside of anybody's profile: the list of the people here, reports about crashes, the letters for another
// browser. Whoever works here can have the same browser installed, and no test may touch theirs. So for each test the program gets another
// name for that folder.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { forNow, programPath } from './browser.mjs'

const isWindows = process.platform === 'win32'

/** The program reads the name of its folder in the letters of this Windows. Gives back how to write that, and whether it knows these at all. */
function lettersOfWindows() {
  const { stdout } = spawnSync('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', windowsHide: true })
  const all = new TextDecoder(`windows-${/REG_SZ\s+(125\d)/.exec(stdout)?.[1] ?? 1252}`).decode(Uint8Array.from({ length: 256 }, (_one, at) => at))
  return { knows: words => [...words].every(one => all.includes(one)), write: words => Buffer.from([...words].map(one => all.indexOf(one))) }
}

/** Whether the program can be told of a file that lies beside it: it reads such a name in those letters too. Only the test of the installer
 * has a folder with others, and that one runs only where nobody has this browser. */
export const canBeTold = program => !isWindows || /^[\x20-\x7e]*$/.test(program) || lettersOfWindows().knows(program)

/** Gives back what the program has to be started with (`env`), its two folders, which it makes itself, and what takes all of that away
 * again. `letters` stand in the name of the folders, where Windows has them. */
export function ownFolder({ program = process.env.PROGRAM ?? programPath(process.env.BUILD ?? 'release'), letters = '' } = {}) {
  const number = Math.random().toString(36).slice(2, 10)
  if (!isWindows) return anywhere(`ColurTest-${letters}${number}`)
  const windows = letters ? lettersOfWindows() : { knows: () => true, write: Buffer.from }
  const name = `ColurTest-${windows.knows(letters) ? letters : ''}${number}`
  const [roaming, local] = [process.env.APPDATA, process.env.LOCALAPPDATA].map(folder => path.join(folder, name))
  // It has to lie beside the parts of the program.
  const about = path.join(path.dirname(program), 'browser', `ColurTest-${number}.ini`)
  const own = readFileSync(path.join(path.dirname(program), 'application.ini'), 'utf8')
  // Nor does it look for new versions of itself where everybody gets them.
  writeFileSync(about, windows.write(own.replace(/^Profile=.*$/m, `Profile=${name}`).replace(/^URL=.*$/m, 'URL=https://updates.invalid/update.xml')))
  return {
    env: { XUL_APP_FILE: about },
    roaming,
    local,
    forget() {
      for (const folder of [roaming, local]) rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
      rmSync(about, { force: true })
    },
  }
}

/** On Linux and on a Mac the program can simply be told where its folders are. */
function anywhere(name) {
  const folder = path.join(forNow, name)
  const [roaming, local] = ['data', 'cache'].map(one => path.join(folder, one))
  for (const one of [roaming, local]) mkdirSync(one, { recursive: true })
  return { env: { MOZ_APP_DATA: roaming, MOZ_LOCAL_APP_DATA: local }, roaming, local, forget: () => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }) }
}
