// Makes the update that installed browsers fetch, out of what `package.mjs` packed: one signed file, and the note for browsers on the same system that
// says where it is (server/lib/systems.mjs). Nothing is sent anywhere.
// Usage: node scripts/make-update.mjs [<address of the folder it will lie in>]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { noteOf, systemHere } from '../server/lib/systems.mjs'
import { brand } from './lib/brand.mjs'
import { isSignedBy, sign } from './lib/mar.mjs'
import { moz, root } from './moz.mjs'

const dist = path.join(root, 'obj-release', 'dist')
// On a Mac the program is a folder of its own, with everything but the programs themselves in one part of it.
const isMac = process.platform === 'darwin'
const program = path.join(dist, brand.exe, isMac ? `${brand.fullName}.app` : '')
const facts = path.join(program, isMac ? 'Contents/Resources' : '', 'application.ini')
const keyFile = path.join(root, 'secrets', 'update-primary.key')
for (const needed of [facts, keyFile]) {
  if (existsSync(needed)) continue
  console.error(`Missing: ${needed}`)
  process.exit(2)
}

const about = Object.fromEntries([...readFileSync(facts, 'utf8').matchAll(/^(\w+)=(.*)$/gm)].map(([, name, value]) => [name, value.trim()]))
// The last word about it counts: that of the system (configs/mozconfig.*).
const [, channel] = [...readFileSync(path.join(root, 'generated', 'mozconfig.release'), 'utf8').matchAll(/^export MAR_CHANNEL_ID=(\S+)/gm)].at(-1)
const folder = path.join(dist, 'update')
const name = `${brand.exe}-${about.DisplayVersion}-${systemHere}-${about.BuildID}.mar`
const file = path.join(folder, name)
const where = process.argv[2] ?? `https://${brand.updateHost}/files/`

rmSync(folder, { recursive: true, force: true })
mkdirSync(folder, { recursive: true })
const unix = text => text.replaceAll('\\', '/')
const status = moz(`tools/update-packaging/make_full_update.sh -q "${unix(file)}" "${unix(program)}"`, {
  env: { MAR: unix(path.join(dist, 'host', 'bin', process.platform === 'win32' ? 'mar.exe' : 'mar')), MOZ_PRODUCT_VERSION: about.Version, MAR_CHANNEL_ID: channel },
  stdio: ['ignore', 'ignore', 'inherit'],
})
if (status !== 0) process.exit(status)

const signed = sign(readFileSync(file), readFileSync(keyFile))
// The public half of the key is inside every installed browser. If it does not fit, nobody could use this file.
if (!isSignedBy(signed, readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der')))) throw new Error('The key does not fit the certificate in the program')
writeFileSync(file, signed)

// The engine compares its own versions, and the number of the build when those are the same.
writeFileSync(
  path.join(folder, noteOf(systemHere)),
  `<?xml version="1.0" encoding="UTF-8"?>
<updates>
  <update type="minor" displayVersion="${about.DisplayVersion}" appVersion="${about.Version}" platformVersion="${about.Version}" buildID="${about.BuildID}" detailsURL="${brand.website}">
    <patch type="complete" URL="${where}${name}" hashFunction="SHA512" hashValue="${createHash('sha512').update(signed).digest('hex')}" size="${signed.length}"/>
  </update>
</updates>
`,
)
console.log(`${file}\n${(signed.length / 2 ** 20).toFixed(1)} MB, version ${about.DisplayVersion} with the engine ${about.Version}, build ${about.BuildID}`)
