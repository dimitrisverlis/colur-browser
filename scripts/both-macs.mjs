// Puts the program for Macs with a processor of Apple's and the one for Macs with one of Intel's into one, so that nobody has to know which Mac they have.
// Only a Mac can do this, with engine/ beside it (fetch-engine.mjs). Afterwards it lies where package.mjs would have put it.
// Usage: node scripts/both-macs.mjs <disk image> <disk image>     those that package.mjs has made for each of the two
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { buildIn } from './lib/build-number.mjs'
import { notePacked } from './lib/packed.mjs'
import { packImage, processorsOf, sealForPeople } from './mac.mjs'
import { moz, root } from './moz.mjs'

const images = process.argv.slice(2).map(one => path.resolve(one))
if (images.length !== 2 || !images.every(one => existsSync(one))) {
  console.error('Usage: node scripts/both-macs.mjs <disk image> <disk image>')
  process.exit(2)
}

const run = (program, ...words) => execFileSync(program, words, { stdio: ['ignore', 'inherit', 'inherit'] })
const name = `${brand.fullName}.app`
const dist = path.join(root, 'obj-release', 'dist')
const work = mkdtempSync(path.join(os.tmpdir(), 'both-'))

function takeOut(image, at) {
  const [mount, app] = [path.join(work, `image-${at}`), path.join(work, String(at), name)]
  for (const folder of [mount, path.dirname(app)]) mkdirSync(folder)
  run('hdiutil', 'attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', mount, image)
  try {
    run('ditto', path.join(mount, name), app)
  } finally {
    run('hdiutil', 'detach', '-quiet', mount)
  }
  // The seal of one half does not fit the whole, and Mozilla's tool wants everything that is no program to be the same in both.
  run('find', app, '-type', 'd', '-name', '_CodeSignature', '-prune', '-exec', 'rm', '-rf', '{}', '+')
  return app
}

try {
  const [app, other] = images.map(takeOut)
  // It puts the whole into the place of the first one.
  const status = moz(`./mach --no-interactive python toolkit/mozapps/installer/unify.py "${app}" "${other}"`)
  if (status !== 0) throw new Error('The two could not be put together')
  const which = processorsOf(app)
  if (which.length !== 2) throw new Error(`Only for ${which}`)
  const place = path.join(dist, brand.exe, name)
  rmSync(place, { recursive: true, force: true })
  mkdirSync(path.dirname(place), { recursive: true })
  run('ditto', app, place)
  buildIn(place)
  const seal = sealForPeople(place)
  const image = await packImage(place, dist)
  notePacked([image], { seal })
  console.log(image)
} finally {
  rmSync(work, { recursive: true, force: true })
}
