// Makes the update that installed browsers fetch, out of what `package.mjs` packed: one signed file, and the note for browsers on the same system that
// says where it is (scripts/lib/systems.mjs). Nothing is sent anywhere: release.mjs does that.
// Usage: node scripts/make-update.mjs [<address of the folder it will lie in>]
//        node scripts/make-update.mjs --unsigned                    where the key is not, because it never leaves the computer of the owner
//        node scripts/make-update.mjs --sign <file> [<address>]     signs there what was made elsewhere
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { buildIn } from './lib/build-number.mjs'
import { systemHere } from './lib/systems.mjs'
import { signedUpdate } from './lib/updates.mjs'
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

/** The file without a signature. */
function make() {
  // On a Mac the program is a folder of its own, with everything but the programs themselves in one part of it.
  const isMac = process.platform === 'darwin'
  const program = path.join(dist, brand.exe, isMac ? `${brand.fullName}.app` : '')
  const said = need(path.join(program, isMac ? 'Contents/Resources' : '', 'application.ini'))
  const { DisplayVersion: version, Version: engine } = Object.fromEntries([...readFileSync(said, 'utf8').matchAll(/^(\w+)=(.*)$/gm)].map(([, name, value]) => [name, value.trim()]))
  const build = buildIn(program)
  // The last word about it counts: that of the system. The build puts these two together in the same order.
  const settings = ['release', process.platform].map(name => readFileSync(path.join(root, 'configs', `mozconfig.${name}`), 'utf8')).join('\n')
  const [, channel] = [...settings.matchAll(/^export MAR_CHANNEL_ID=(\S+)/gm)].at(-1)
  const file = path.join(folder, `${brand.exe}-${version}-${systemHere}-${build}.mar`)

  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const unix = text => text.replaceAll('\\', '/')
  const status = moz(`tools/update-packaging/make_full_update.sh -q "${unix(file)}" "${unix(program)}"`, {
    env: { MAR: [process.execPath, path.join(root, 'scripts', 'pack-mar.mjs')].map(one => `"${unix(one)}"`).join(' '), MOZ_PRODUCT_VERSION: `${engine}.${version}`, MAR_CHANNEL_ID: channel },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  if (status !== 0) process.exit(status)
  writeFileSync(factsOf(file), `${JSON.stringify({ system: systemHere, version, engine, build }, null, 2)}\n`)
  return file
}

function signIt(file, where) {
  const facts = JSON.parse(readFileSync(need(factsOf(file)), 'utf8'))
  const { system, version, build, files } = signedUpdate({ ...facts, name: path.basename(file), bytes: readFileSync(file) }, where)
  for (const { name, bytes } of files) writeFileSync(path.join(path.dirname(file), name), bytes)
  rmSync(factsOf(file))
  console.log(`${file}\n${(files[0].bytes.length / 2 ** 20).toFixed(1)} MB for ${system}, version ${version} with the engine ${facts.engine}, build ${build}`)
}

const [first, second, third] = process.argv.slice(2)
if (first === '--unsigned') console.log(make())
else if (first === '--sign') signIt(need(path.resolve(second ?? 'a file')), third)
else signIt(make(), first)
