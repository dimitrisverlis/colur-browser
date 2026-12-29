// What installed browsers fetch by themselves once a day: a note for their system, which says what the newest version is, and the signed file to which
// it leads (make-update.mjs). Both lie in a release (release.mjs), and every browser asks the newest one of these for its note.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'
import { isSignedBy } from './mar.mjs'
import { noteOf, systems } from './systems.mjs'

/** For a system on which there never was a version to fetch. Without any note a browser there would look in vain, and say so after some days. */
const NOTHING = '<?xml version="1.0" encoding="UTF-8"?>\n<updates/>\n'
const word = (note, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(note)?.[1]
/** When that was built to which a note leads, as fourteen digits. */
const buildIn = note => word(note, 'buildID') ?? ''

/** What `make-update.mjs` has left in `folder`: [{ system, build, version, files: [{ name, bytes }] }]. Whatever does not fit together is an error, because
 * no installed browser could use it. */
export function readUpdates(folder, where) {
  const certificate = readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der'))
  const found = systems.filter(system => existsSync(path.join(folder, noteOf(system))))
  const all = found.map(system => {
    const note = readFileSync(path.join(folder, noteOf(system)))
    const address = word(note, 'URL')
    const name = path.posix.basename(address)
    if (address !== `${where}${name}`) throw new Error(`The note for ${system} leads to ${address}`)
    const bytes = readFileSync(path.join(folder, name))
    if (word(note, 'size') !== String(bytes.length) || word(note, 'hashValue') !== createHash('sha512').update(bytes).digest('hex')) throw new Error(`${name} is not the file of which its note speaks`)
    if (!isSignedBy(bytes, certificate)) throw new Error(`${name} is not signed with our key`)
    return { system, build: buildIn(note), version: word(note, 'displayVersion'), files: [{ name, bytes }, { name: noteOf(system), bytes: note }] }
  })
  const known = new Set(all.flatMap(({ files }) => files.map(({ name }) => name)))
  const strange = existsSync(folder) ? readdirSync(folder).filter(name => !known.has(name)) : []
  if (strange.length) throw new Error(`Nothing leads to these: ${strange.join(', ')}. One that is not signed yet needs make-update.mjs --sign.`)
  return all
}

/** The note for each system in the release before, as [{ system, build, files }]. */
export function notesOf(before) {
  return Promise.all(
    systems.map(async system => {
      const asset = before?.assets.find(({ name }) => name === noteOf(system))
      const answer = asset && (await fetch(asset.browser_download_url))
      if (answer && !answer.ok) throw new Error(`The note for ${system} in ${before.tag_name}: ${answer.status}`)
      const bytes = answer ? Buffer.from(await answer.arrayBuffer()) : Buffer.from(NOTHING)
      return { system, build: buildIn(bytes), files: [{ name: noteOf(system), bytes }] }
    }),
  )
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Whether browsers find it now, as somebody whom nobody knows: the note by the address that stands in them, and behind it the whole file. */
export async function areFound(notes, page, { tries = 30, every = 4000 } = {}) {
  for (const { files } of notes) {
    const { name, bytes } = files.at(-1)
    let there
    for (let left = tries; left; left--) {
      const answer = await fetch(`${page}/download/${name}`, { cache: 'no-store' })
      there = answer.ok ? Buffer.from(await answer.arrayBuffer()) : null
      if (there?.equals(bytes)) break
      await pause(every)
    }
    if (!there?.equals(bytes)) return false
    const address = word(bytes, 'URL')
    if (address && Number((await fetch(address, { method: 'HEAD' })).headers.get('content-length')) !== Number(word(bytes, 'size'))) return false
  }
  return true
}
