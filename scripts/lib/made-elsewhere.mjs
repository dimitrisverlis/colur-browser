// What GitHub has packed for Linux and for Macs (.github/workflows/build.yml), for whoever gives out a new version (release.mjs).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sumOfOurs } from './our-seal.mjs'
import { sumOf } from './packed.mjs'

/** The branch whose push makes it, under which name it lies beside the run, and what this system is called where updates are concerned (systems.mjs). */
const MADE = [
  { system: 'Linux', branch: 'ports-build', name: 'colur-linux-x64', updates: 'linux-x64' },
  { system: 'Mac', branch: 'ports-build-mac', name: 'colur-mac', updates: 'mac' },
]

/** For each of these systems the newest that was made and passed its tests: { system, updates, commit, artifact }. Without one there is no `artifact`. With `isUntested` its tests
 * can still be running. `ask` reads from GitHub. */
export const findMade = (here, ask, systems, isUntested) =>
  Promise.all(
    MADE.filter(({ system }) => systems.includes(system)).map(async ({ system, branch, name, updates }) => {
      const { workflow_runs: runs } = await ask(`${here}/actions/workflows/build.yml/runs?branch=${branch}&${isUntested ? 'per_page=3' : 'per_page=1&status=success'}`)
      for (const run of runs) {
        const { artifacts } = await ask(`${here}/actions/runs/${run.id}/artifacts`)
        const artifact = artifacts.find(one => one.name === name && !one.expired)
        if (artifact) return { system, updates, commit: run.head_sha, artifact }
      }
      return { system, updates }
    }),
  )

/** What there is of one of them: { files: [{ name, bytes }], update }. The update is not signed yet, and is what `signedUpdate` wants (updates.mjs). GitHub gives them only to
 * whoever is signed in, so `fetchIt` is signed in. */
export async function fetchMade({ system, updates, commit, artifact }, version, fetchIt) {
  const zip = await fetchIt(artifact.archive_download_url)
  if (artifact.digest && artifact.digest !== `sha256:${sumOf(zip)}`) throw new Error(`What has arrived for ${system} is not what lies there`)
  const work = mkdtempSync(path.join(os.tmpdir(), 'made-'))
  try {
    const [file, folder] = [path.join(work, 'all.zip'), path.join(work, 'all')]
    writeFileSync(file, zip)
    mkdirSync(folder)
    // The tar of Windows opens zip files too.
    execFileSync(process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'bsdtar', ['-xf', file, '-C', folder])
    const packed = JSON.parse(readFileSync(path.join(folder, 'packed.json'), 'utf8'))
    if (packed.version !== version || packed.commit !== commit || !packed.isWhole) throw new Error(`What was made for ${system} is version ${packed.version} out of ${packed.commit}, and not this one`)
    if (system === 'Mac' && (packed.seal ?? null) !== sumOfOurs()) throw new Error('The program for Macs has another seal than ours, so every Mac would forget what somebody has allowed. Does GitHub still have MAC_SEAL?')
    const files = Object.entries(packed.files).map(([name, sum]) => {
      const bytes = readFileSync(path.join(folder, name))
      if (sumOf(bytes) !== sum) throw new Error(`${name} is not the file that was packed`)
      return { name, bytes }
    })
    const place = path.join(folder, 'update')
    const name = existsSync(place) && readdirSync(place).find(one => one.endsWith('.mar'))
    if (!name) throw new Error(`There is no update for ${system} beside it`)
    const update = { ...JSON.parse(readFileSync(path.join(place, name.replace(/\.mar$/, '.json')), 'utf8')), name, bytes: readFileSync(path.join(place, name)) }
    if (update.version !== version || update.system !== updates) throw new Error(`The update for ${system} is version ${update.version} for ${update.system}`)
    return { files, update }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
