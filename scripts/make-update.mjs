// Makes the update that installed browsers fetch, out of what `package.mjs` packed: one signed file, and the note for browsers on the same system that
// says where it is (scripts/lib/systems.mjs). Nothing is sent anywhere: release.mjs does that.
// Usage: node scripts/make-update.mjs [<address of the folder it will lie in>]
//        node scripts/make-update.mjs --unsigned                    where the key is not, because it never leaves the computer of the owner
//        node scripts/make-update.mjs --sign <file> [<address>]     signs there what was made elsewhere
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { isSignedBy, sign } from './lib/mar.mjs'
import { noteOf, systemHere } from './lib/systems.mjs'
import { moz, root } from './moz.mjs'

const dist = path.join(root, 'obj-release', 'dist')
const folder = path.join(dist, 'update')
const stop = words => {
  console.error(words)
  process.exit(2)
}
const need = file => (existsSync(file) ? file : stop(`Missing: ${file}`))
/** What is known about a file lies beside it until it is signed. */
const factsOf = file => file.replace(/\.mar$/, '.json')
/** The key never leaves the folder in which it was made, also not for a second copy of this project on the same computer (git worktree). */
const keyFile = () => path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), 'secrets', 'update-primary.key')

/** The file without a signature. */
function make() {
  // On a Mac the program is a folder of its own, with everything but the programs themselves in one part of it.
  const isMac = process.platform === 'darwin'
  const program = path.join(dist, brand.exe, isMac ? `${brand.fullName}.app` : '')
  const said = need(path.join(program, isMac ? 'Contents/Resources' : '', 'application.ini'))
  const { DisplayVersion: version, Version: engine, BuildID: build } = Object.fromEntries([...readFileSync(said, 'utf8').matchAll(/^(\w+)=(.*)$/gm)].map(([, name, value]) => [name, value.trim()]))
  // The last word about it counts: that of the system (configs/mozconfig.*).
  const [, channel] = [...readFileSync(path.join(root, 'generated', 'mozconfig.release'), 'utf8').matchAll(/^export MAR_CHANNEL_ID=(\S+)/gm)].at(-1)
  const file = path.join(folder, `${brand.exe}-${version}-${systemHere}-${build}.mar`)

  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const unix = text => text.replaceAll('\\', '/')
  const status = moz(`tools/update-packaging/make_full_update.sh -q "${unix(file)}" "${unix(program)}"`, {
    env: { MAR: unix(path.join(dist, 'host', 'bin', process.platform === 'win32' ? 'mar.exe' : 'mar')), MOZ_PRODUCT_VERSION: `${engine}.${version}`, MAR_CHANNEL_ID: channel },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  if (status !== 0) process.exit(status)
  writeFileSync(factsOf(file), `${JSON.stringify({ system: systemHere, version, engine, build }, null, 2)}\n`)
  return file
}

function signIt(file, where) {
  const key = readFileSync(need(keyFile()))
  const { system, version, engine, build } = JSON.parse(readFileSync(need(factsOf(file)), 'utf8'))
  // Usually it lies in the release of its version (release.mjs).
  where ??= `${brand.website}/releases/download/v${version}/`
  const signed = sign(readFileSync(file), key)
  // The public half of the key is inside every installed browser. If it does not fit, nobody could use this file.
  if (!isSignedBy(signed, readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der')))) throw new Error('The key does not fit the certificate in the program')
  writeFileSync(file, signed)
  rmSync(factsOf(file))

  // The engine compares its own versions, and the number of the build when those are the same (patches/updates.patch). It would wait for a day before it asks for the
  // moment to change over. Our card can come at once, because it waits by itself until nobody is in the middle of something (updates.mjs).
  writeFileSync(
    path.join(path.dirname(file), noteOf(system)),
    `<?xml version="1.0" encoding="UTF-8"?>
<updates>
  <update type="minor" displayVersion="${version}" appVersion="${engine}" platformVersion="${engine}" buildID="${build}" promptWaitTime="0" detailsURL="${brand.website}/releases/tag/v${version}">
    <patch type="complete" URL="${where}${path.basename(file)}" hashFunction="SHA512" hashValue="${createHash('sha512').update(signed).digest('hex')}" size="${signed.length}"/>
  </update>
</updates>
`,
  )
  console.log(`${file}\n${(signed.length / 2 ** 20).toFixed(1)} MB for ${system}, version ${version} with the engine ${engine}, build ${build}`)
}

const [first, second, third] = process.argv.slice(2)
if (first === '--unsigned') console.log(make())
else if (first === '--sign') signIt(need(path.resolve(second ?? 'a file')), third)
else signIt(make(), first)
