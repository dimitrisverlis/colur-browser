/* The logo of the program inside of a disk image for macOS (.dmg), so that a download can be known by its picture. The image
 * is read from the outside to the inside, and only where it is needed: the disk in it (udif.mjs), where its volumes begin
 * (partitions.mjs), their folders (hfs.mjs, apfs.mjs), and the file with the logo that the program names (icns.mjs). */

import { openApfs } from './apfs.mjs'
import { openHfs } from './hfs.mjs'
import { pictureIn } from './icns.mjs'
import { bytesAt, newAllowance } from './limits.mjs'
import { startsOn } from './partitions.mjs'
import { inList, readList } from './plist.mjs'
import { openDisk } from './udif.mjs'

const LARGEST_LIST = 2 ** 20
const MOST_FOLDERS = 12
const MOST_PROGRAMS = 4
const MOST_LOGOS = 40

/** How the file with the logo is mostly called when the program does not say it. */
const USUAL_NAMES = ['AppIcon', 'app', 'icon', 'electron']

/** `source` is { size, read(offset, length) }. The answer is a PNG as { type, bytes }, or { width, height, rgba } from very old
 * programs, or null when there is no logo or when anything is wrong with the file. */
export async function logoOfDiskImage(source, { size = 96 } = {}) {
  const allowance = newAllowance()
  try {
    const disk = await openDisk(source, allowance)
    for await (const start of startsOn(disk)) {
      for (const volume of await volumesAt(disk, start, allowance)) {
        const logo = await logoOn(volume, size).catch(() => null)
        if (logo) return logo
      }
    }
  } catch {
    // It is broken, or no disk image at all.
  }
  return null
}

async function volumesAt(disk, start, allowance) {
  const volume = await openHfs(disk, start, allowance).catch(() => null)
  return volume ? [volume] : openApfs(disk, start, allowance).catch(() => [])
}

async function logoOn(volume, size) {
  const top = await volume.list(volume.top)
  for (const program of (await programsOn(volume, top)).slice(0, MOST_PROGRAMS)) {
    const logo = await logoOf(volume, program, size).catch(() => null)
    if (logo) return logo
  }
  const own = called(top, '.VolumeIcon.icns')
  return own ? pictureOf(volume, own, size) : null
}

const pictureOf = async (volume, file, size) => pictureIn(await volume.open(file), size)

/* ---- Names. Some disks tell capital letters from small ones, and some write é as two signs. */

const plain = name => name.normalize('NFC').toLowerCase()
const called = (entries, name) => entries.find(entry => plain(entry.name) === plain(name))

/* ---- Which program is it about? */

const isProgram = ({ name, isFolder }) => isFolder && /^[^.].*\.app$/i.test(name)
const isInstaller = ({ name }) => /\.m?pkg$/i.test(name)
const takesAway = ({ name }) => /uninstal|deinstal|d[eé]sinstal|disinstal|remove|απεγκατ/.test(plain(name))

/** The programs at the top of the volume, or else in the folders there, the best one first. */
async function programsOn(volume, top) {
  const here = top.filter(isProgram)
  const found = here.filter(program => !takesAway(program))
  if (!found.length) {
    const folders = top.filter(entry => entry.isFolder && !entry.name.startsWith('.') && !isProgram(entry)).slice(0, MOST_FOLDERS)
    for (const folder of folders) {
      const inside = await volume.list(folder).catch(() => [])
      found.push(...inside.filter(entry => isProgram(entry) && !takesAway(entry)))
    }
  }
  // Beside something else it only takes that away again. Alone, it is what somebody has downloaded.
  if (!found.length && !top.some(isInstaller)) return here
  return found.sort((a, b) => likeness(b.name, volume.name) - likeness(a.name, volume.name))
}

/** A volume is mostly called like the program, often with a version behind it. */
function likeness(program, volume) {
  const [a, b] = [program.replace(/\.app$/i, ''), volume].map(name => plain(name).replace(/[^\p{L}\p{N}]/gu, ''))
  if (!a || !b) return 0
  if (a === b) return 3
  if (a.startsWith(b) || b.startsWith(a)) return 2
  return a.includes(b) || b.includes(a) ? 1 : 0
}

/* ---- Which file holds its logo? */

async function logoOf(volume, program, size) {
  const inside = await volume.list(called(await volume.list(program), 'Contents'))
  const files = (await volume.list(called(inside, 'Resources'))).filter(({ name, isFolder }) => !isFolder && /\.icns$/i.test(name))
  const names = [...(await namesIn(volume, called(inside, 'Info.plist')).catch(() => [])), ...USUAL_NAMES]
  for await (const file of likelyFiles(volume, files, names)) {
    const logo = await pictureOf(volume, file, size).catch(() => null)
    if (logo) return logo
  }
  return null
}

/** Those with the right names, then all others, the largest one first: a logo is mostly larger than the pictures that a program
 * has for its documents. */
async function* likelyFiles(volume, files, names) {
  const named = new Set(names.map(name => called(files, name) ?? called(files, `${name}.icns`)).filter(Boolean))
  yield* named
  const others = []
  for (const file of files.filter(one => !named.has(one)).slice(0, MOST_LOGOS)) {
    const { size } = await volume.open(file).catch(() => ({ size: 0 }))
    others.push({ file, size })
  }
  for (const { file } of others.sort((a, b) => b.size - a.size)) yield file
}

/** What the program itself calls its logo. */
async function namesIn(volume, file) {
  const { size, read } = await volume.open(file)
  const list = readList(await bytesAt({ size, read }, 0, Math.min(size, LARGEST_LIST)))
  return ['CFBundleIconFile', 'CFBundleIconName'].map(name => inList(list, name)).filter(name => typeof name === 'string' && name)
}
