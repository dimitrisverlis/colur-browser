// Gives the installer that `package.mjs` made to everybody, as a release of the public repository: with what is new in this version (CHANGELOG.md), and
// with its sum, by which anybody can see whether they have got the right file. The update that `make-update.mjs` made out of the same program goes along, and
// from that moment on every installed browser that is open fetches it within a quarter of an hour. The release is only shown when everything of it is there.
// Usage: node scripts/release.mjs [--all] [--look]     --look only says what it would do
// With --all there is a new version for Linux and for Macs as well, with updates for these systems. GitHub has packed them out of the same commit (docs/mac-linux.md), and
// they get their signature here. Without it what people with those systems get stays as it was in the release before.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { fetchMade, findMade } from './lib/made-elsewhere.mjs'
import { packedNote, sumOf } from './lib/packed.mjs'
import { namedIn } from './lib/unnamed.mjs'
import { areFound, notesOf, readUpdates, signedUpdate } from './lib/updates.mjs'
import { root } from './moz.mjs'

const [isLook, isAll] = ['--look', '--all'].map(one => process.argv.includes(one))
const git = (...words) => execFileSync('git', words, { cwd: root, encoding: 'utf8' }).trim()
const stop = words => {
  console.error(words)
  process.exit(2)
}

const dist = path.join(root, 'obj-release', 'dist')
const installer = path.join(dist, `${brand.exe}-setup.exe`)
const packed = JSON.parse(readFileSync(packedNote, 'utf8'))
const bytes = readFileSync(installer)
const sum = sumOf(bytes)
const { version } = brand
const tag = `v${version}`

/* ---- Only what is really this version, and what everybody can look up in the repository */

const [, owner, repository] = /github\.com[/:]([\w-]+)\/([\w.-]+?)(?:\.git)?$/.exec(git('remote', 'get-url', 'origin')) ?? stop('The repository is not at GitHub.')
// This address stands in every browser that somebody has.
if (brand.downloadPage !== `https://github.com/${owner}/${repository}/releases/latest`) stop('brand.json names another page for new versions.')
/** Everything that goes into the program. */
const INSIDE = ['brand.json', 'configs', 'engine.lock', 'keys', 'overlay', 'patches', 'scripts', 'setup']
git('fetch', '--quiet', 'origin')
if (packed.version !== version || packed.sha256 !== sum) stop('This installer is not the one that was packed last for this version. Pack it again: node scripts/package.mjs')
if (!packed.isWhole) stop('It was packed with changes that are in no commit. Commit them, build and pack it again.')
const isOfNow = commit => !git('diff', '--name-only', commit, 'HEAD', '--', ...INSIDE.filter(name => name !== 'scripts'))
if (!isOfNow(packed.commit)) stop('Something that belongs into the program has changed since it was packed.')
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('What it was made of is not on main at GitHub yet.')
if (namedIn([installer]).length) stop('The installer says whose computer it was made on.')
const all = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n')
const news = all.split(/^## /m).find(part => part.startsWith(`${version}\n`) || part.startsWith(`${version} `))?.replace(/^.*\n/, '').trim()
if (!news) stop(`CHANGELOG.md says nothing about ${version}.`)

/* ---- The update for installed browsers */

const updates = readUpdates(path.join(dist, 'update'), `${brand.website}/releases/download/${tag}/`)
const inFolder = readFileSync(path.join(dist, brand.exe, 'application.ini'), 'utf8')
const [, build] = /^BuildID=(\d{14})/m.exec(inFolder)
if (!updates.length || updates.some(one => one.version !== version)) stop('There is no update for this version yet: node scripts/make-update.mjs')
if (!updates.some(one => one.build === build)) stop('The update was not made out of the program that was packed last. Make it again: node scripts/make-update.mjs')

/* ---- What was made elsewhere. Everybody can see what there is, and only whoever is signed in gets the files. */

const here = `https://api.github.com/repos/${owner}/${repository}`
const others = isAll ? await findMade(here, async address => (await fetch(address, { headers: { Accept: 'application/vnd.github+json' } })).json()) : []
for (const { system, commit, artifact } of others) {
  if (!artifact) stop(`GitHub has nothing for ${system} that has passed its tests.`)
  if (!isOfNow(commit)) stop(`What GitHub has for ${system} was made out of ${commit.slice(0, 9)}, and something in the program has changed since then.`)
}

/** The version stands in no name, so that a page can always lead to the newest one (README.md). */
const plain = name => name.replace(`-${version}`, '')
/** For whom each file is, by how it ends: in English and in Greek. */
const FOR = {
  '.exe': [
    'Windows 10 and 11, 64 bit. Nobody has signed it yet, so Windows asks before it opens it: «More info», then «Run anyway».',
    'Για Windows 10 και 11. Δεν έχει ακόμη υπογραφή, γι\' αυτό τα Windows ρωτούν πριν το ανοίξουν: «Περισσότερες πληροφορίες» και μετά «Εκτέλεση».',
  ],
  '.dmg': [
    'Every Mac with macOS 11 or newer, with a processor of Apple or of Intel. Open it and drag the browser onto «Applications». Apple has not signed it, so the first time your Mac refuses to open it. Then go to System Settings, «Privacy & Security», and press «Open Anyway» at the bottom.',
    'Για κάθε Mac με macOS 11 ή νεότερο, με επεξεργαστή Apple ή Intel. Το ανοίγετε και σέρνετε τον browser στις «Εφαρμογές». Δεν έχει υπογραφή της Apple, γι\' αυτό την πρώτη φορά το Mac αρνείται να τον ανοίξει. Πηγαίνετε τότε στις Ρυθμίσεις συστήματος, «Απόρρητο και ασφάλεια», και πατάτε κάτω κάτω «Άνοιγμα ούτως ή άλλως».',
  ],
  '.deb': ['Ubuntu, Mint and Debian, 64 bit.', 'Για Ubuntu, Mint και Debian.'],
  '.xz': [`Every other Linux, 64 bit. Unpack it, and open \`${brand.exe}\` in its folder.`, `Για κάθε άλλο Linux. Το αποσυμπιέζετε και ανοίγετε το \`${brand.exe}\` μέσα στον φάκελό του.`],
}
const TYPES = { '.exe': 'application/vnd.microsoft.portable-executable', '.dmg': 'application/x-apple-diskimage', '.deb': 'application/vnd.debian.binary-package', '.xz': 'application/x-xz', '.mar': 'application/octet-stream', '.xml': 'text/xml' }
const wordsFor = files => `${news}

---

${files.map(({ name, version: its }) => `- **[${name}](${brand.website}/releases/download/${tag}/${name})** ${its}<br>${FOR[path.extname(name)].join('<br>')}`).join('\n')}

Whoever has the browser already need not fetch anything: a new version comes by itself. That is what the files ending in \`.mar\` and \`.xml\` are for. / Όποιος έχει ήδη τον browser δεν χρειάζεται να κατεβάσει τίποτα: η νέα έκδοση έρχεται μόνη της. Για αυτό είναι τα αρχεία που τελειώνουν σε \`.mar\` και \`.xml\`.

SHA-256:
${files.map(({ name, sum: one }) => `- ${name}: \`${one}\``).join('\n')}
`

const files = [{ name: path.basename(installer), bytes, sum, version }]
console.log(`${owner}/${repository} ${tag}, from ${packed.commit.slice(0, 9)}, ${(bytes.length / 1e6).toFixed(1)} MB\n\n${wordsFor(files)}`)
for (const { system, build: number, files: [file] } of updates) console.log(`The update for ${system}: ${file.name}, ${(file.bytes.length / 1e6).toFixed(1)} MB, build ${number}`)
for (const { system, commit, artifact } of others) console.log(`And for ${system}, from ${commit.slice(0, 9)}: ${(artifact.size_in_bytes / 1e6).toFixed(1)} MB`)
if (isLook) process.exit(0)

/* ---- The same sign-in with which Git pushes to this repository. It is asked for here, goes only to GitHub, and is written down nowhere. Without one nobody
 * gets a window for it on their screen. */

const env = { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' }
const filled = execFileSync('git', ['credential', 'fill'], { cwd: root, env, encoding: 'utf8', input: `protocol=https\nhost=github.com\npath=${owner}/${repository}.git\n\n`, stdio: ['pipe', 'pipe', 'inherit'] })
const token = /^password=(.+)$/m.exec(filled)?.[1]
if (!token) stop('Git knows no sign-in for GitHub on this computer.')

async function ask(address, { method = 'GET', body, type = 'application/json' } = {}) {
  const answer = await fetch(address, { method, body, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': type }) } })
  if (!answer.ok) throw new Error(`GitHub: ${answer.status} ${(await answer.json().catch(() => ({}))).message ?? ''} (${method} ${new URL(address).pathname})`)
  return answer.status === 204 ? null : answer.json()
}
/** GitHub leads to another place for these, and that one gets no sign-in. */
async function fetchIt(address) {
  const answer = await fetch(address, { headers: { Authorization: `Bearer ${token}` }, redirect: 'manual' })
  const file = answer.status === 302 ? await fetch(answer.headers.get('location')) : answer
  if (!file.ok) throw new Error(`GitHub: ${file.status} for ${new URL(address).pathname}`)
  return Buffer.from(await file.arrayBuffer())
}

const { private: isPrivate } = await ask(here)
if (isPrivate) stop('The repository is private, so nobody could get it from there.')

const releases = await ask(`${here}/releases?per_page=100`)
const known = releases.find(one => one.tag_name === tag)
if (known && !known.draft) stop(`${tag} is there already: ${known.html_url}\nA new installer needs a new version in brand.json.`)
// One that was broken off begins anew.
if (known) await ask(`${here}/releases/${known.id}`, { method: 'DELETE' })

/** The one that browsers ask until now. */
const before = releases.some(one => !one.draft && !one.prerelease) ? await ask(`${here}/releases/latest`) : null
const ofBefore = await notesOf(before)
for (const one of others) {
  const { files: theirs, update } = await fetchMade(one, version, fetchIt)
  for (const { name, bytes: data } of theirs) files.push({ name: plain(name), bytes: data, sum: sumOf(data), version })
  updates.push(signedUpdate(update))
}
// A page that leads to the newest file for a system has to find one in every release. So what is not new this time comes along as it was, with the version that stands beside it.
for (const { name, size, digest, browser_download_url: address } of before?.assets ?? []) {
  if (!(path.extname(name) in FOR) || files.some(one => one.name === name)) continue
  const data = Buffer.from(await (await fetch(address)).arrayBuffer())
  if (data.length !== size || (digest && digest !== `sha256:${sumOf(data)}`)) throw new Error(`${name} did not arrive as it lies in ${before.tag_name}`)
  files.push({ name, bytes: data, sum: sumOf(data), version: before.body.split(`/${name})** `)[1]?.match(/^[\d.]+/)?.[0] ?? before.tag_name.slice(1) })
}
for (const one of updates) if (one.build <= ofBefore.find(({ system }) => system === one.system).build) stop(`No browser would take this update for ${one.system}: the one that everybody has is not older.`)
/** A note for each system, also for one that gets nothing new this time. */
const notes = [...updates, ...ofBefore.filter(({ system }) => !updates.some(one => one.system === system))]

files.sort((one, other) => Object.keys(FOR).indexOf(path.extname(one.name)) - Object.keys(FOR).indexOf(path.extname(other.name)))
const draft = await ask(`${here}/releases`, { method: 'POST', body: JSON.stringify({ tag_name: tag, target_commitish: git('rev-parse', 'HEAD'), name: `${brand.name} ${version}`, body: wordsFor(files), draft: true }) })
const put = (name, data, type) => ask(`${draft.upload_url.replace(/\{.*$/, '')}?name=${encodeURIComponent(name)}`, { method: 'POST', body: data, type })
for (const { name, bytes: data } of [...files, ...notes.flatMap(one => one.files)]) {
  const there = await put(name, data, TYPES[path.extname(name)])
  if (there.size !== data.length || (there.digest && there.digest !== `sha256:${sumOf(data)}`)) throw new Error(`What lies there as ${name} is not the same file. The draft stays there and is seen by nobody else.`)
}
await put('SHA256SUMS.txt', Buffer.from(files.map(({ name, sum: one }) => `${one}  ${name}\n`).join('')), 'text/plain')
const shown = await ask(`${here}/releases/${draft.id}`, { method: 'PATCH', body: JSON.stringify({ draft: false, make_latest: 'true' }) })
console.log(`Everybody can get it now: ${shown.html_url}`)
if (!(await areFound(notes, brand.downloadPage))) stop('But installed browsers do not find it. Look at the notes (update-….xml) in this release.')
console.log('Installed browsers find it. Those that are open ask every quarter of an hour, and the ones before 0.13.1 once a day.')
