// Lays what builds and tests have to say on a branch of its own, where everybody can read it without signing in to GitHub. Each run puts its own in
// the place of the one before, so that the branch never holds more than one commit.
// Usage: node .github/tell.mjs <branch> <folder>
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const [branch, from] = process.argv.slice(2)
const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, GITHUB_SHA: commit, GITHUB_RUN_ID: run } = process.env
/** Of a longer one only its end is kept: that is where it says what went wrong. */
const MOST = 400_000

const folder = mkdtempSync(path.join(os.tmpdir(), 'tell-'))
cpSync(from, folder, { recursive: true })
for (const one of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  const file = path.join(one.parentPath, one.name)
  if (one.isFile() && /\.(log|txt)$/.test(one.name) && statSync(file).size > MOST) writeFileSync(file, `(only the end of it)\n${readFileSync(file).subarray(-MOST).toString('utf8')}`)
}
writeFileSync(path.join(folder, 'about.txt'), `${commit}\nhttps://github.com/${repository}/actions/runs/${run}\n`)

const git = (...words) => execFileSync('git', words, { cwd: folder, stdio: ['ignore', 'ignore', 'inherit'] })
git('init', '--quiet', '--initial-branch', branch)
git('add', '--all')
git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '--quiet', '--message', `What the run for ${commit.slice(0, 9)} had to say`)
git('push', '--quiet', '--force', `https://x-access-token:${token}@github.com/${repository}.git`, `HEAD:refs/heads/${branch}`)
