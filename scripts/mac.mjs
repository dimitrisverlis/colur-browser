// Makes what people with a Mac get out of the program that the engine has put together: a seal over every part of it, and one disk image. Only a Mac
// can do this. package.mjs calls it.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { picture } from './lib/image-window.mjs'
import { sumOfOurs, sumOfSeal } from './lib/our-seal.mjs'
import { root } from './moz.mjs'

const run = (program, ...words) => execFileSync(program, words, { stdio: ['ignore', 'inherit', 'inherit'] })

/** Which processors a program is for, in Apple's words. */
export const processorsOf = app => execFileSync('lipo', ['-archs', path.join(app, 'Contents', 'MacOS', brand.exe)], { encoding: 'utf8' }).trim().split(' ')

/** Lets `action` seal something with a key of our own. codesign takes it only out of a keychain, so there is one for this moment. */
function withKey(both, action) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'seal-'))
  const [keychain, packed, password] = [path.join(folder, 'seal.keychain-db'), path.join(folder, 'seal.p12'), randomBytes(24).toString('hex')]
  const listed = execFileSync('security', ['list-keychains', '-d', 'user'], { encoding: 'utf8' }).split('\n').map(line => line.trim().replaceAll('"', '')).filter(Boolean)
  const quietly = { stdio: ['pipe', 'ignore', 'inherit'] }
  try {
    // A Mac only opens such a file when it is locked in the older way.
    execFileSync('openssl', ['pkcs12', '-export', '-name', brand.name, '-keypbe', 'PBE-SHA1-3DES', '-certpbe', 'PBE-SHA1-3DES', '-macalg', 'sha1', '-passout', `pass:${password}`, '-out', packed], { ...quietly, input: both })
    run('security', 'create-keychain', '-p', password, keychain)
    run('security', 'set-keychain-settings', keychain)
    run('security', 'unlock-keychain', '-p', password, keychain)
    run('security', 'import', packed, '-k', keychain, '-P', password, '-T', '/usr/bin/codesign')
    execFileSync('security', ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', password, keychain], quietly)
    run('security', 'list-keychains', '-d', 'user', '-s', keychain, ...listed)
    action(sumOfSeal(both))
  } finally {
    run('security', 'list-keychains', '-d', 'user', '-s', ...listed)
    if (existsSync(keychain)) run('security', 'delete-keychain', keychain)
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Without a seal no Mac with a processor of Apple's starts a program. Apple does not know ours, so a Mac asks before it opens the program for the first time. But it is the same
 * in every version, and by it a Mac knows whom somebody has allowed the camera, the microphone and the screen. `both` is its key with its certificate (make-seal.mjs).
 * Without them the seal names nobody, which is enough for tests, and then everybody is asked again after each version. Gives back whose seal it is now, or null. */
export function seal(app, both = process.env.MAC_SEAL) {
  const put = name => run('codesign', '--force', '--deep', '--timestamp=none', '--sign', name, app)
  if (both) withKey(both, put)
  else put('-')
  run('codesign', '--verify', '--deep', '--strict', app)
  return both ? sumOfSeal(both) : null
}

/** The same for what people get. Another key than ours would make every Mac forget what was allowed. */
export function sealForPeople(app) {
  const whose = seal(app)
  if (whose && whose !== sumOfOurs()) throw new Error('MAC_SEAL is not the key that belongs to configs/mac-seal.crt')
  return whose
}

/** Gives back the way to the disk image: the program, and beside it the folder into which people pull it. `kind` stands in its name. */
export async function packImage(app, folder, kind = '') {
  const names = { arm64: 'apple-silicon', x86_64: 'intel' }
  const which = processorsOf(app)
  const image = path.join(folder, `${brand.exe}-${brand.version}${kind}-mac${which.length > 1 ? '' : `-${names[which[0]] ?? which[0]}`}.dmg`)
  const stage = mkdtempSync(path.join(os.tmpdir(), 'image-'))
  try {
    mkdirSync(folder, { recursive: true })
    // Links inside of the program have to stay links, and rights have to stay as they are.
    run('ditto', app, path.join(stage, path.basename(app)))
    symlinkSync('/Applications', path.join(stage, 'Applications'))
    // What is behind them in the window, and how the Finder lays it out.
    mkdirSync(path.join(stage, '.background'))
    writeFileSync(path.join(stage, '.background', 'window.png'), await picture())
    copyFileSync(path.join(root, 'setup', 'mac', 'window.DS_Store'), path.join(stage, '.DS_Store'))
    if (existsSync(image)) rmSync(image)
    // Every macOS that can run it can open this form, and none is smaller. Now and then the system still looks at the new files itself, and nobody gets an image of
    // them until it is done.
    for (let tries = 1; ; tries++) {
      try {
        run('hdiutil', 'create', '-ov', '-volname', brand.name, '-srcfolder', stage, '-fs', 'HFS+', '-format', 'ULMO', image)
        break
      } catch (error) {
        if (tries === 6) throw error
        run('sleep', '20')
      }
    }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
  return image
}
