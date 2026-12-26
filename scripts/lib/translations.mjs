// Greek for the parts of Firefox that stay in our browser: Mozilla's own translation, at the version
// that belongs to our Firefox. The build looks for it in this folder.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { engine } from '../moz.mjs'

const SOURCE = 'https://github.com/mozilla-l10n/firefox-l10n'
export const folder = path.join(os.homedir(), '.mozbuild', 'l10n-central')
const git = (...args) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim()

export function fetchTranslations() {
  const { el } = JSON.parse(readFileSync(path.join(engine, 'browser', 'locales', 'l10n-changesets.json'), 'utf8'))
  if (!existsSync(folder)) {
    execFileSync('git', ['clone', '--quiet', '--filter=blob:none', '--no-checkout', SOURCE, folder], { stdio: 'inherit' })
    git('sparse-checkout', 'set', '--cone', 'el')
  } else if (git('rev-parse', 'HEAD') === el.revision) return
  else git('fetch', '--quiet', 'origin')
  git('checkout', '--quiet', el.revision)
}
