// Which build a finished program is. The engine compiles that number into the program, and writes it into application.ini as well. A browser that asks itself
// whether a version is newer knows only the first, and the note about an update is made out of the second. In 0.13.1 they were different: whoever had it was
// told of it as something new, and fetched it again and again.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './brand.mjs'

const LIBRARY = { win32: 'xul.dll', darwin: 'XUL', linux: 'libxul.so' }[process.platform]
/** On Linux the one with the short name only starts the other. */
const PROGRAM = `${brand.exe}${{ win32: '.exe', linux: '-bin' }[process.platform] ?? ''}`

/** The number of the program in `folder`, on a Mac of the program that is itself a folder. Throws when it does not stand everywhere. */
export function buildIn(folder) {
  const isMac = process.platform === 'darwin'
  const [, build] = /^BuildID=(\d{14})\s*$/m.exec(readFileSync(path.join(folder, isMac ? 'Contents/Resources' : '', 'application.ini'), 'utf8'))
  for (const name of [PROGRAM, LIBRARY]) {
    const file = path.join(folder, isMac ? 'Contents/MacOS' : '', name)
    if (!readFileSync(file).includes(build)) throw new Error(`${name} is of another build than application.ini (${build}). Everybody who gets this would fetch it again and again. Build it again as a whole: node scripts/build.mjs release`)
  }
  return build
}
