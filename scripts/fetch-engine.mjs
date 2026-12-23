// Fetches Firefox's source into engine/, at the version in engine.lock: in a new copy of this project (about one
// gigabyte), and after a git pull that changed engine.lock. scripts/update-engine.mjs looks for a newer version.
// If it is interrupted, run it again.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { takeBack } from './apply.mjs'
import { engine, root } from './moz.mjs'

const { repo, tag, commit } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))

// Git moves HEAD only when a checkout is complete, so this also tells whether an earlier try was interrupted.
let at = ''
try {
  if (existsSync(path.join(engine, '.git'))) at = execFileSync('git', ['-C', engine, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8' }).trim()
} catch {
  // It was.
}
if (at === commit) {
  console.log('engine/ is there already.')
  process.exit()
}
const git = (...args) => execFileSync('git', ['-C', engine, ...args], { stdio: 'inherit' })

mkdirSync(engine, { recursive: true })
git('init', '--quiet')
// Some paths in there are longer than Windows allows by itself, and no line ending may change.
git('config', 'core.longpaths', 'true')
git('config', 'core.autocrlf', 'false')
git('fetch', '--depth', '1', '--progress', repo, `refs/tags/${tag}:refs/tags/${tag}`)
if (at) takeBack()
else rmSync(path.join(engine, '.git', 'index.lock'), { force: true })
git('checkout', ...(at ? [] : ['--force']), '--detach', commit)
console.log(`Firefox ${tag} is in engine/. Next: node scripts/build.mjs quick`)
