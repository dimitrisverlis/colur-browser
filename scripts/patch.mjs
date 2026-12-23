// Saves what was changed by hand in engine/ as one of our patches.
// Usage: node scripts/patch.mjs <name> <file> [<file> …]    The files are named as inside engine/.
// Not for patches with {{words}} from brand.json in them: here they are already filled in.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { engine, root } from './moz.mjs'

const [name, ...files] = process.argv.slice(2)
if (!name || !files.length) {
  console.error('Usage: node scripts/patch.mjs <name> <file> [<file> …]')
  process.exit(2)
}

const target = path.join(root, 'patches', `${name}.patch`)
if (existsSync(target) && /\{\{\w+\}\}/.test(readFileSync(target, 'utf8'))) {
  console.error(`${name}.patch has words from brand.json in it. Change it by hand.`)
  process.exit(1)
}
const patch = execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-color', '--no-ext-diff', 'HEAD', '--', ...files], { cwd: engine, maxBuffer: 1 << 28 })
if (!patch.length) {
  console.error('Nothing was changed in these files.')
  process.exit(1)
}
writeFileSync(target, patch)
console.log(`patches/${name}.patch: ${files.length} files, ${patch.toString().split('\n').filter(line => /^[+-](?![+-])/.test(line)).length} changed lines`)
