// For the quick version only. Web pages may read what lies in the program's own folder or in engine/, and nothing else.
// The quick build links to files that it generated elsewhere, so these become copies. Without that the reading view, for
// example, finds no text.
import { copyFileSync, existsSync, lstatSync, readdirSync, readlinkSync, rmSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'

const build = path.join(root, 'obj-quick')

export function copyGenerated(folder = path.join(build, 'dist', 'bin')) {
  let copied = 0
  for (const { name } of readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, name)
    const about = lstatSync(file)
    if (about.isDirectory()) copied += copyGenerated(file)
    if (!about.isSymbolicLink()) continue
    const target = path.resolve(folder, readlinkSync(file))
    // On Linux a browser that is open from here leaves a link beside itself that leads nowhere, and only says which one it is.
    if (!target.toLowerCase().startsWith(build.toLowerCase() + path.sep) || !existsSync(target)) continue
    rmSync(file)
    copyFileSync(target, file)
    copied++
  }
  return copied
}
