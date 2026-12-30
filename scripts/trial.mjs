// Makes the version for trials: the packed program, which begins with a page that measures films and calls on the computer where it is opened (content/trial).
// It is for a few Macs that somebody lends us, and never for people. Only a Mac can make it, after package.mjs. The films need ffmpeg, on any computer.
// Usage: node scripts/trial.mjs                    the disk image, beside the usual one
//        node scripts/trial.mjs <folder>           only the films and their page, to try it with a build of this computer (custom.trial.films)
//        node scripts/trial.mjs --with <folder>    the disk image with the films that are in there already
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { brand } from './lib/brand.mjs'
import { packImage, seal } from './mac.mjs'
import { root } from './moz.mjs'

const SECONDS = 8
const SIZES = { 360: '640x360', 1080: '1920x1080' }
/** About as many thousand bits a second as YouTube sends in each form. */
const FORMS = {
  h264: { ending: 'mp4', rates: { 360: 700, 1080: 4500 }, coder: ['-c:v', 'libx264', '-profile:v', 'high'] },
  vp9: { ending: 'webm', rates: { 360: 400, 1080: 2600 }, coder: ['-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '5', '-row-mt', '1'] },
  av1: { ending: 'webm', rates: { 360: 300, 1080: 1800 }, coder: ['-c:v', 'libsvtav1', '-preset', '9'] },
}

/** The page that is like any other website (content/trial/stage.js). */
export const stagePage = `<!doctype html>
<meta charset="utf-8" />
<title>Stage</title>
<style>
  body { margin: 0; background: #fff; color: #111827; font: 18px/1.5 system-ui }
  video, canvas { display: block; width: 100%; height: calc(100vh - 44px); background: #000 }
  p { margin: 0 0 18px; padding: 6px 18px }
  footer { position: fixed; inset: auto 0 0; height: 44px; padding: 0 18px; background: #0057f5; color: #fff; line-height: 44px }
</style>
<body><script src="chrome://custom/content/trial/stage.js"></script></body>
`

/** Films in which everything changes all the time, with a little noise as real ones have it. */
export function makeFilms(folder) {
  mkdirSync(folder, { recursive: true })
  for (const [form, { ending, rates, coder }] of Object.entries(FORMS)) {
    for (const [size, shape] of Object.entries(SIZES)) {
      const picture = `testsrc2=size=${shape}:rate=30,noise=alls=12:allf=t`
      const line = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', picture, '-t', String(SECONDS), '-pix_fmt', 'yuv420p', ...coder, '-b:v', `${rates[size]}k`, path.join(folder, `${form}-${size}.${ending}`)]
      execFileSync('ffmpeg', line, { stdio: ['ignore', 'inherit', 'inherit'] })
    }
  }
  writeFileSync(path.join(folder, 'stage.html'), stagePage)
}

/** It begins with its page also for somebody who has this browser already, and whose own begins with something else. */
const BEGINS = {
  'browser.startup.homepage': 'chrome://custom/content/trial/trial.html',
  'browser.startup.page': 1,
}
const SETTINGS = {
  'browser.shell.checkDefaultBrowser': false,
  'custom.guide.done': true,
  // Since macOS 14 the system brings a window of its own for each call, in which somebody has to choose a screen.
  'media.getdisplaymedia.screencapturekit.picker.enabled': false,
}
const written = (how, settings) => Object.entries(settings).map(([name, value]) => `${how}(${JSON.stringify(name)}, ${JSON.stringify(value)})\n`).join('')
/** What the program reads at its start, after all settings of its own. The first line of such a file is never read. */
const settingsFile = `// Trial\n${written('lockPref', BEGINS)}${written('defaultPref', SETTINGS)}`

async function makeImage(films) {
  const dist = path.join(root, 'obj-release', 'dist')
  const work = mkdtempSync(path.join(os.tmpdir(), 'trial-'))
  try {
    const app = path.join(work, `${brand.fullName}.app`)
    // Links inside of the program have to stay links.
    execFileSync('ditto', [path.join(dist, brand.exe, `${brand.fullName}.app`), app])
    const inside = path.join(app, 'Contents', 'Resources')
    if (films) cpSync(films, path.join(inside, 'trial'), { recursive: true })
    else makeFilms(path.join(inside, 'trial'))
    mkdirSync(path.join(inside, 'defaults', 'pref'), { recursive: true })
    writeFileSync(path.join(inside, 'defaults', 'pref', 'trial.js'), 'pref("general.config.filename", "trial.cfg");\npref("general.config.obscure_value", 0);\n')
    writeFileSync(path.join(inside, 'trial.cfg'), settingsFile)
    // It would find the version that is out while it measures, and at its next start it would be that one.
    mkdirSync(path.join(inside, 'distribution'), { recursive: true })
    writeFileSync(path.join(inside, 'distribution', 'policies.json'), JSON.stringify({ policies: { DisableAppUpdate: true } }))
    seal(app)
    return await packImage(app, dist, '-trial')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [first, second] = process.argv.slice(2)
  if (first === '--with') console.log(await makeImage(path.resolve(second)))
  else if (first) makeFilms(path.resolve(first))
  else console.log(await makeImage())
}
