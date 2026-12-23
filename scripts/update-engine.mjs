// Moves the browser to a newer Firefox. It first looks whether our changes still fit and touches nothing if not.
// Usage: node scripts/update-engine.mjs            the newest release of the line that we follow
//        node scripts/update-engine.mjs <tag>      this one
//        … --look                                  only says what would happen
// Afterwards: build, test, pack (docs/firefox-updates.md).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { apply, patchedFiles, takeBack } from './apply.mjs'
import { engine, root } from './moz.mjs'

const git = (...args) => execFileSync('git', ['-C', engine, '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim()

const lockFile = path.join(root, 'engine.lock')
const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
const words = process.argv.slice(2)
const onlyLook = words.includes('--look')
const [asked] = words.filter(word => !word.startsWith('--'))

/** "FIREFOX_153_9_0esr_RELEASE" as [153, 9, 0]. */
const versionOf = tag => /_(\d+(?:_\d+)*)esr_/.exec(tag)[1].split('_').map(Number)
const compare = (a, b) => {
  const [one, two] = [versionOf(a), versionOf(b)]
  const at = one.findIndex((number, n) => number !== (two[n] ?? 0))
  return at < 0 ? one.length - two.length : one[at] - (two[at] ?? 0)
}

const [main] = versionOf(lock.tag)
const released = git('ls-remote', '--tags', lock.repo, `FIREFOX_${main}_*esr_RELEASE`)
  .split('\n')
  .map(line => line.split('refs/tags/')[1])
  .filter(tag => tag && !tag.endsWith('^{}'))
const tag = asked ?? released.sort(compare).at(-1)

if (tag === lock.tag) {
  const isHere = git('rev-parse', 'HEAD') === lock.commit
  console.log(isHere ? `${tag} is the newest one, and we have it.` : 'engine/ is not at the version in engine.lock. Run: node scripts/fetch-engine.mjs')
  process.exit()
}
console.log(`From ${lock.tag} to ${tag}`)

git('fetch', '--quiet', '--depth', '1', lock.repo, `refs/tags/${tag}:refs/tags/${tag}`)
const commit = git('rev-list', '-n', '1', tag)

const broken = []
patchedFiles({ version: commit, failed: (name, why) => broken.push(`${name}\n    ${why.replaceAll('\n', '\n    ')}`) })
if (broken.length) {
  console.error(`These patches do not fit any more. Change them by hand, then try again:\n\n${broken.join('\n\n')}`)
  process.exit(1)
}
console.log('All our patches fit.')
if (onlyLook) process.exit()

takeBack()
git('checkout', '--quiet', '--detach', commit)
writeFileSync(lockFile, `${JSON.stringify({ ...lock, tag, commit }, null, 2)}\n`)
const { total } = await apply()
console.log(`Firefox is at ${tag} now, with ${total} files of ours. Next: node scripts/build.mjs release`)
