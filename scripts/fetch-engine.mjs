// Fetches Firefox's source into engine/, at the version in engine.lock. Only for a new copy of this project; later
// versions come with scripts/update-engine.mjs. It is about one gigabyte.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { engine, root } from './moz.mjs'

if (existsSync(path.join(engine, 'mach'))) {
  console.log('engine/ is there already.')
  process.exit()
}
const { repo, tag, commit } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
const git = (...args) => execFileSync('git', ['-C', engine, ...args], { stdio: 'inherit' })

mkdirSync(engine, { recursive: true })
git('init', '--quiet')
// Some paths in there are longer than Windows allows by itself, and no line ending may change.
git('config', 'core.longpaths', 'true')
git('config', 'core.autocrlf', 'false')
git('fetch', '--depth', '1', '--progress', repo, `refs/tags/${tag}:refs/tags/${tag}`)
git('checkout', '--detach', commit)
console.log(`Firefox ${tag} is in engine/. Next: node scripts/build.mjs quick`)
