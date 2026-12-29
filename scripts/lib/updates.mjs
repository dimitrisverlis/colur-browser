// What installed browsers ask for by themselves: a note for their system, which says what the newest version is, and the signed file to which
// it leads (make-update.mjs). Both lie in a release (release.mjs), and every browser asks the newest one of these for its note.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'
import { brand } from './brand.mjs'
import { isSignedBy, sign } from './mar.mjs'
import { noteOf, systems } from './systems.mjs'

/** For a system on which there never was a version to fetch. Without any note a browser there would look in vain, and say so after some days. */
const NOTHING = '<?xml version="1.0" encoding="UTF-8"?>\n<updates/>\n'
const word = (note, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(note)?.[1]
/** When that was built to which a note leads, as fourteen digits. */
const buildIn = note => word(note, 'buildID') ?? ''
/** The public half of our key. It is inside every installed browser. */
const certificate = () => readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der'))

/** The key never leaves the folder in which it was made, also not for a second copy of this project on the same computer (git worktree). */
export const keyFile = () => path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), 'secrets', 'update-primary.key')

/** What goes into a release for one system, out of the file that `make-update.mjs --unsigned` has made and of what it wrote down about it: the signed file, and the
 * note that leads there. `where` is the address of the folder in which both will lie. Gives back the same as `readUpdates`. */
export function signedUpdate({ name, bytes, system, version, engine, build }, where = `${brand.website}/releases/download/v${version}/`) {
  const signed = sign(bytes, readFileSync(keyFile()))
  if (!isSignedBy(signed, certificate())) throw new Error('The key does not fit the certificate in the program, so nobody could use this file')
  // The engine compares its own versions, and the number of the build when those are the same (patches/updates.patch). It would wait for a day before it asks for the
  // moment to change over. Our card asks at once (updates.mjs).
  const note = `<?xml version="1.0" encoding="UTF-8"?>
<updates>
  <update type="minor" displayVersion="${version}" appVersion="${engine}" platformVersion="${engine}" buildID="${build}" promptWaitTime="0" detailsURL="${brand.website}/releases/tag/v${version}">
    <patch type="complete" URL="${where}${name}" hashFunction="SHA512" hashValue="${createHash('sha512').update(signed).digest('hex')}" size="${signed.length}"/>
  </update>
</updates>
`
  return { system, build, version, files: [{ name, bytes: signed }, { name: noteOf(system), bytes: Buffer.from(note) }] }
}

/** What `make-update.mjs` has left in `folder`: [{ system, build, version, files: [{ name, bytes }] }]. Whatever does not fit together is an error, because
 * no installed browser could use it. */
export function readUpdates(folder, where) {
  const found = systems.filter(system => existsSync(path.join(folder, noteOf(system))))
  const all = found.map(system => {
    const note = readFileSync(path.join(folder, noteOf(system)))
    const address = word(note, 'URL')
    const name = path.posix.basename(address)
    if (address !== `${where}${name}`) throw new Error(`The note for ${system} leads to ${address}`)
    const bytes = readFileSync(path.join(folder, name))
    if (word(note, 'size') !== String(bytes.length) || word(note, 'hashValue') !== createHash('sha512').update(bytes).digest('hex')) throw new Error(`${name} is not the file of which its note speaks`)
    if (!isSignedBy(bytes, certificate())) throw new Error(`${name} is not signed with our key`)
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
