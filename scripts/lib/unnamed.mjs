// The compilers write down where each file lay on the computer on which they ran, and with that the name of whoever sat there. Nobody else has to know that.
// So in the finished program that name becomes a word of the same length: nothing in a file moves, and these places are only read by people.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { username } = os.userInfo()
const other = 'builder'.repeat(Math.ceil(username.length / 7)).slice(0, username.length)
const isLetter = code => code === undefined || /[\w-]/.test(String.fromCharCode(code))

/** Where the name stands as that of a folder: behind «Users», or «home» on Linux, and one or two strokes of either kind. In letters of one byte, or of two. */
function* places(bytes) {
  for (const [kind, wide] of [['latin1', 1], ['utf16le', 2]]) {
    const name = Buffer.from(username, kind)
    for (let at = bytes.indexOf(name); at >= 0; at = bytes.indexOf(name, at + name.length)) {
      const before = bytes.subarray(Math.max(0, at - 8 * wide), at).toString(kind)
      if (/(users|home)[\\/]{1,2}$/i.test(before) && !isLetter(bytes[at + name.length])) yield [at, kind]
    }
  }
}

/** What a link leads to lies in the folder itself too. */
const filesIn = folder => readdirSync(folder, { withFileTypes: true }).flatMap(one => (one.isSymbolicLink() ? [] : one.isDirectory() ? filesIn(path.join(folder, one.name)) : [path.join(folder, one.name)]))

/** Takes the name out of everything in a folder. Gives back in how many places it stood. */
export function takeNameOut(folder) {
  let count = 0
  for (const file of filesIn(folder)) {
    const bytes = readFileSync(file)
    const all = [...places(bytes)]
    for (const [at, kind] of all) bytes.write(other, at, kind)
    if (all.length) writeFileSync(file, bytes)
    count += all.length
  }
  return count
}

/** The files in which it still stands. */
export const namedIn = files => files.filter(file => !places(readFileSync(file)).next().done)
export const namedInFolder = folder => namedIn(filesIn(folder))
