// Makes what people with a Mac get out of the program that the engine has put together: a seal over every part of it, and one disk image. Only a Mac
// can do this. package.mjs calls it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brand } from './lib/brand.mjs'

const run = (program, ...words) => execFileSync(program, words, { stdio: ['ignore', 'inherit', 'inherit'] })

/** Which processors a program is for, in Apple's words. */
export const processorsOf = app => execFileSync('lipo', ['-archs', path.join(app, 'Contents', 'MacOS', brand.exe)], { encoding: 'utf8' }).trim().split(' ')

/** Without a seal no Mac with a processor of Apple's starts it. Ours names nobody ('-') as long as the owner has no account at Apple, so a Mac asks before it
 * opens it for the first time. */
export function seal(app, name = '-') {
  run('codesign', '--force', '--deep', '--sign', name, app)
  run('codesign', '--verify', '--deep', '--strict', app)
}

/** Gives back the way to the disk image: the program, and beside it the folder into which people pull it. `kind` stands in its name. */
export function packImage(app, folder, kind = '') {
  const names = { arm64: 'apple-silicon', x86_64: 'intel' }
  const which = processorsOf(app)
  const image = path.join(folder, `${brand.exe}-${brand.version}${kind}-mac${which.length > 1 ? '' : `-${names[which[0]] ?? which[0]}`}.dmg`)
  const stage = mkdtempSync(path.join(os.tmpdir(), 'image-'))
  try {
    mkdirSync(folder, { recursive: true })
    // Links inside of the program have to stay links, and rights have to stay as they are.
    run('ditto', app, path.join(stage, path.basename(app)))
    symlinkSync('/Applications', path.join(stage, 'Applications'))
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
