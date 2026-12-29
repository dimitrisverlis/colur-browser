// Lays what a build or a test has to say on the branch «results», where everybody can read it without signing in to GitHub. Each job has a folder of its
// own there and puts the newest in the place of the one before. The branch never holds more than one commit.
// Usage: node .github/tell.mjs <name of the job> <folder>
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const [name, from] = process.argv.slice(2)
const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, GITHUB_SHA: commit, GITHUB_RUN_ID: run } = process.env
const BRANCH = 'results'
/** Of a longer one only its end is kept: that is where it says what went wrong. */
const MOST = 400_000
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Several jobs can end at the same time. Whoever comes second looks again at what is there now. */
for (let tries = 1; ; tries++) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'tell-'))
  const git = (...words) => execFileSync('git', words, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '--quiet', '--initial-branch', BRANCH)
  git('remote', 'add', 'origin', `https://x-access-token:${token}@github.com/${repository}.git`)
  let before = ''
  try {
    git('fetch', '--quiet', '--depth', '1', 'origin', BRANCH)
    before = git('rev-parse', 'FETCH_HEAD')
    git('checkout', '--quiet', 'FETCH_HEAD', '--', '.')
  } catch {
    // There is no such branch yet.
  }

  const own = path.join(folder, name)
  rmSync(own, { recursive: true, force: true })
  mkdirSync(own, { recursive: true })
  if (existsSync(from)) cpSync(from, own, { recursive: true })
  for (const one of readdirSync(own, { recursive: true, withFileTypes: true })) {
    const file = path.join(one.parentPath, one.name)
    if (one.isFile() && /\.(log|txt)$/.test(one.name) && statSync(file).size > MOST) writeFileSync(file, `(only the end of it)\n${readFileSync(file).subarray(-MOST).toString('utf8')}`)
  }
  writeFileSync(path.join(own, 'about.txt'), `${commit}\nhttps://github.com/${repository}/actions/runs/${run}\n`)

  git('add', '--all')
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '--quiet', '--message', 'What the last builds and tests had to say')
  try {
    git('push', '--quiet', `--force-with-lease=refs/heads/${BRANCH}:${before}`, 'origin', `HEAD:refs/heads/${BRANCH}`)
    break
  } catch (error) {
    if (tries === 10) throw new Error(String(error.stderr).replaceAll(token, '…'))
    await wait(1000 + Math.random() * 4000)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
