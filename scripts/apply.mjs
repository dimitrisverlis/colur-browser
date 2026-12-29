// Puts our own files, name, icons and changes onto the Firefox source in engine/.
// It first works out how every file must look and then writes only what differs, so the next
// build stays short. scripts/build.mjs runs it before every build.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brand, fill } from './lib/brand.mjs'
import { brandingPictures } from './lib/icons.mjs'
import { emptyPicture, isMascot } from './lib/mascots.mjs'
import { engine, root } from './moz.mjs'

const branding = 'browser/branding/custom'

const git = (args, options) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { maxBuffer: 1 << 28, ...options })

/** The file as Mozilla ships it, or null when it is not one of theirs. */
const original = (file, version = 'HEAD') => {
  try {
    return git(['-C', engine, 'show', `${version}:${file}`], { stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

const write = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, data)
}

/** Fills in the words from brand.json; pictures and other binary files stay as they are. */
const filled = data => {
  const text = data.toString('utf8')
  return Buffer.from(text, 'utf8').equals(data) ? Buffer.from(fill(text)) : data
}

const filesIn = folder =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
        .sort()
    : []

/** Applies patches/*.patch to copies of the files they touch. Returns { file: contents }. `failed` hears of a
 * patch that does not fit, with what git says about it. Without it that is an error. */
export function patchedFiles({ version, failed } = {}) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'apply-'))
  const tree = path.join(work, 'tree')
  mkdirSync(tree)
  try {
    const touched = new Set()
    for (const name of filesIn(path.join(root, 'patches')).filter(name => name.endsWith('.patch'))) {
      const patch = path.join(work, name)
      write(patch, fill(readFileSync(path.join(root, 'patches', name), 'utf8')))
      for (const line of git(['apply', '--numstat', patch], { cwd: tree }).toString().trim().split('\n')) {
        const file = line.split('\t')[2]
        if (touched.has(file)) continue
        touched.add(file)
        const data = original(file, version)
        if (data) write(path.join(tree, file), data)
      }
      try {
        git(['apply', '--whitespace=nowarn', patch], { cwd: tree, stdio: ['ignore', 'ignore', failed ? 'pipe' : 'inherit'] })
      } catch (error) {
        if (!failed) throw error
        failed(name, error.stderr.toString().trim())
      }
    }
    return Object.fromEntries([...touched].filter(file => existsSync(path.join(tree, file))).map(file => [file, readFileSync(path.join(tree, file))]))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export async function apply() {
  const { commit } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
  const head = git(['-C', engine, 'rev-parse', 'HEAD']).toString().trim()
  if (head !== commit) throw new Error(`engine/ is at ${head}, but engine.lock asks for ${commit}`)

  const wanted = new Map()
  const add = (file, data) => {
    if (wanted.has(file)) throw new Error(`Two of our sources write the same file: ${file}`)
    wanted.set(file, data)
  }

  const overlay = path.join(root, 'overlay')
  for (const file of filesIn(overlay)) add(file, filled(readFileSync(path.join(overlay, file))))

  const icon = readFileSync(path.join(overlay, branding, 'icon.svg'), 'utf8')
  const pictures = await brandingPictures({
    icon: fill(icon),
    privateIcon: fill(icon, { ...brand, accent: brand.privateAccent }),
    pdf: wanted.get(`${branding}/content/document_pdf.svg`).toString(),
    accent: brand.accent,
  })
  for (const [file, data] of Object.entries(pictures)) add(`${branding}/${file}`, data)
  // Two programs have its picture built in: the one that takes over when the browser fell over, and the updater.
  add('toolkit/crashreporter/client/app/src/ui/crashreporter.png', pictures['default32.png'])
  add('toolkit/mozapps/update/updater/updater.ico', pictures['firefox.ico'])
  add('toolkit/crashreporter/client/app/macos_app_bundle/Resources/crashreporter.icns', pictures['firefox.icns'])
  add('toolkit/mozapps/update/updater/macbuild/Contents/Resources/updater.icns', pictures['firefox.icns'])
  add('toolkit/mozapps/update/updater/updater.png', pictures['default48.png'])
  // And the extension of ours for another browser (bridge.sys.mjs).
  for (const size of [16, 48, 128]) add(`browser/components/custom/content/bridge/icon${size}.png`, pictures[`default${size}.png`])

  for (const [file, data] of Object.entries(patchedFiles())) add(file, data)

  const pictureFiles = git(['-C', engine, 'ls-files', 'browser', 'toolkit']).toString().split('\n').filter(isMascot)
  for (const file of pictureFiles) add(file, await emptyPicture(file))

  // Everything is ready, so write. First undo files that we changed before but no longer want.
  const removed = takeBack(file => !wanted.has(file))
  let changed = 0
  for (const [file, data] of wanted) {
    const target = path.join(engine, file)
    if (existsSync(target) && readFileSync(target).equals(data)) continue
    write(target, data)
    changed++
  }
  writeFileSync(listFile, JSON.stringify([...wanted.keys()].sort(), null, 1))
  return { total: wanted.size, changed, removed: removed.length }
}

const listFile = path.join(engine, '.our-files.json')

/** Gives files that we changed back as Mozilla ships them, and removes those that are only ours. */
export function takeBack(which = () => true) {
  const before = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : []
  const files = before.filter(which)
  for (const file of files) {
    const data = original(file)
    if (data) write(path.join(engine, file), data)
    else rmSync(path.join(engine, file), { force: true })
  }
  return files
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { total, changed, removed } = await apply()
  console.log(`Our files: ${total}. Written now: ${changed}. Taken back: ${removed}.`)
}
