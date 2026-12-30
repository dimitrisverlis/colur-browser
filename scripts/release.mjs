// Gives the installer that `package.mjs` made to everybody, as a release of the public repository: with what is new in this version (CHANGELOG.md), and
// with its sum, by which anybody can see whether they have got the right file. The update that `make-update.mjs` made out of the same program goes along, and
// from that moment on every installed browser that is open fetches it within a quarter of an hour. The release is only shown when everything of it is there.
// Usage: node scripts/release.mjs [Windows] [Linux] [Mac] [--untested] [--look]     without a name for all three; --look only says what it would do
// What is for Linux and for Macs GitHub has packed out of the same commit (docs/mac-linux.md). Its updates get their signature here. It has to have passed its tests, unless the
// owner wants it out before they have ended (--untested). A system that is not named keeps what it had in the release before. When this version is out already, what is named
// comes to it: a program for a Mac takes hours longer than the others.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { fetchMade, findMade } from './lib/made-elsewhere.mjs'
import { packedNote, sumOf } from './lib/packed.mjs'
import { namedIn } from './lib/unnamed.mjs'
import { areFound, notesOf, readUpdates, signedUpdate } from './lib/updates.mjs'
import { root } from './moz.mjs'

const said = process.argv.slice(2)
const [isLook, isUntested] = ['--look', '--untested'].map(one => said.includes(one))
/** For each system how the names of its files end. */
const ENDS = { Windows: ['.exe'], Mac: ['.dmg'], Linux: ['.deb', '.xz'] }
const named = Object.keys(ENDS).filter(name => said.includes(name))
const wanted = named.length ? named : Object.keys(ENDS)
const git = (...words) => execFileSync('git', words, { cwd: root, encoding: 'utf8' }).trim()
const stop = words => {
  console.error(words)
  process.exit(2)
}

const strange = said.find(one => !(one in ENDS) && !['--look', '--untested'].includes(one))
if (strange) stop(`What is "${strange}"? Usage: node scripts/release.mjs [${Object.keys(ENDS).join('] [')}] [--untested] [--look]`)
const { version } = brand
const tag = `v${version}`

/* ---- Only what is really this version, and what everybody can look up in the repository */

const [, owner, repository] = /github\.com[/:]([\w-]+)\/([\w.-]+?)(?:\.git)?$/.exec(git('remote', 'get-url', 'origin')) ?? stop('The repository is not at GitHub.')
// This address stands in every browser that somebody has.
if (brand.downloadPage !== `https://github.com/${owner}/${repository}/releases/latest`) stop('brand.json names another page for new versions.')
/** Everything that goes into the program. */
const INSIDE = ['brand.json', 'configs', 'engine.lock', 'keys', 'overlay', 'patches', 'scripts', 'setup']
git('fetch', '--quiet', 'origin')
const isOfNow = commit => !git('diff', '--name-only', commit, 'HEAD', '--', ...INSIDE.filter(name => name !== 'scripts'))
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('What it was made of is not on main at GitHub yet.')
const news = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n').split(/^## /m).find(part => part.startsWith(`${version}\n`) || part.startsWith(`${version} `))?.replace(/^.*\n/, '').trim()
if (!news) stop(`CHANGELOG.md says nothing about ${version}.`)

/* ---- What was packed here, with the update for installed browsers */

/** The files that are new for people: [{ name, bytes, sum, version }]. */
const files = []
/** And what installed browsers fetch by themselves (lib/updates.mjs). */
const updates = []
function takeWindows() {
  const dist = path.join(root, 'obj-release', 'dist')
  const installer = path.join(dist, `${brand.exe}-setup.exe`)
  const packed = JSON.parse(readFileSync(packedNote, 'utf8'))
  const bytes = readFileSync(installer)
  const sum = sumOf(bytes)
  if (packed.version !== version || packed.sha256 !== sum) stop('This installer is not the one that was packed last for this version. Pack it again: node scripts/package.mjs')
  if (!packed.isWhole) stop('It was packed with changes that are in no commit. Commit them, build and pack it again.')
  if (!isOfNow(packed.commit)) stop('Something that belongs into the program has changed since it was packed.')
  if (namedIn([installer]).length) stop('The installer says whose computer it was made on.')
  files.push({ name: path.basename(installer), bytes, sum, version })

  updates.push(...readUpdates(path.join(dist, 'update'), `${brand.website}/releases/download/${tag}/`))
  const [, build] = /^BuildID=(\d{14})/m.exec(readFileSync(path.join(dist, brand.exe, 'application.ini'), 'utf8'))
  if (!updates.length || updates.some(one => one.version !== version)) stop('There is no update for this version yet: node scripts/make-update.mjs')
  if (!updates.some(one => one.build === build)) stop('The update was not made out of the program that was packed last. Make it again: node scripts/make-update.mjs')
  console.log(`Windows, from ${packed.commit.slice(0, 9)}: ${(bytes.length / 1e6).toFixed(1)} MB, and the update ${(updates[0].files[0].bytes.length / 1e6).toFixed(1)} MB, build ${build}`)
}
if (wanted.includes('Windows')) takeWindows()

/* ---- The same sign-in with which Git pushes to this repository. It is asked for here, goes only to GitHub, and is written down nowhere. Without one nobody
 * gets a window for it on their screen. Whoever only looks needs none, but GitHub answers a stranger no more than sixty times an hour. */

function signIn() {
  const env = { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' }
  const filled = execFileSync('git', ['credential', 'fill'], { cwd: root, env, encoding: 'utf8', input: `protocol=https\nhost=github.com\npath=${owner}/${repository}.git\n\n`, stdio: ['pipe', 'pipe', 'inherit'] })
  return /^password=(.+)$/m.exec(filled)?.[1] ?? stop('Git knows no sign-in for GitHub on this computer.')
}
const token = isLook ? null : signIn()

async function ask(address, { method = 'GET', body, type = 'application/json' } = {}) {
  const answer = await fetch(address, { method, body, headers: { Accept: 'application/vnd.github+json', ...(token && { Authorization: `Bearer ${token}` }), 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': type }) } })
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

/* ---- What was made elsewhere. Everybody can see what there is, and only whoever is signed in gets the files. */

const here = `https://api.github.com/repos/${owner}/${repository}`
const others = await findMade(here, ask, wanted, isUntested)
for (const { system, commit, artifact } of others) {
  if (!artifact) stop(`GitHub has nothing for ${system}${isUntested ? '' : ' that has passed its tests'}.`)
  if (!isOfNow(commit)) stop(`What GitHub has for ${system} was made out of ${commit.slice(0, 9)}, and something in the program has changed since then.`)
  console.log(`${system}, from ${commit.slice(0, 9)}: ${(artifact.size_in_bytes / 1e6).toFixed(1)} MB`)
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
    'Every Mac with macOS 10.15 (Catalina) or newer, with a processor of Apple or of Intel. Open it and drag the browser onto «Applications». Apple has not signed it, so the first time your Mac refuses to open it. Press «Done» there, not «Move to Trash». Then go to System Settings, «Privacy & Security», and press «Open Anyway» at the very bottom. Your Mac asks once more: «Open Anyway» again, and then its password. With macOS 14 or older it is quicker: hold Control while you click the browser, choose «Open», and then «Open» again.',
    'Για κάθε Mac με macOS 10.15 (Catalina) ή νεότερο, με επεξεργαστή Apple ή Intel. Το ανοίγετε και σέρνετε τον browser στις «Εφαρμογές». Δεν έχει υπογραφή της Apple, γι\' αυτό την πρώτη φορά το Mac αρνείται να τον ανοίξει. Εκεί πατήστε «Τέλος», όχι «Μετακίνηση στον Κάδο». Μετά πηγαίνετε στις Ρυθμίσεις συστήματος, «Απόρρητο και ασφάλεια», και πατήστε κάτω κάτω «Άνοιγμα οπωσδήποτε». Το Mac ρωτά άλλη μία φορά: πάλι «Άνοιγμα οπωσδήποτε», και μετά τον κωδικό του. Με macOS 14 ή παλιότερο γίνεται πιο γρήγορα: κρατάτε πατημένο το Control, κάνετε κλικ στον browser, διαλέγετε «Άνοιγμα», και μετά πάλι «Άνοιγμα».',
  ],
  '.deb': ['Ubuntu, Mint and Debian, 64 bit.', 'Για Ubuntu, Mint και Debian.'],
  '.xz': [`Every other Linux, 64 bit. Unpack it, and open \`${brand.exe}\` in its folder.`, `Για κάθε άλλο Linux. Το αποσυμπιέζετε και ανοίγετε το \`${brand.exe}\` μέσα στον φάκελό του.`],
}
const TYPES = { '.exe': 'application/vnd.microsoft.portable-executable', '.dmg': 'application/x-apple-diskimage', '.deb': 'application/vnd.debian.binary-package', '.xz': 'application/x-xz', '.mar': 'application/octet-stream', '.xml': 'text/xml', '.txt': 'text/plain' }
/** What stands in the release, about all files that are in it. */
const wordsFor = all => `${news}

---

${all.map(({ name, version: its }) => `- **[${name}](${brand.website}/releases/download/${tag}/${name})** ${its}<br>${FOR[path.extname(name)].join('<br>')}`).join('\n')}

Whoever has the browser already need not fetch anything: a new version comes by itself. That is what the files ending in \`.mar\` and \`.xml\` are for. / Όποιος έχει ήδη τον browser δεν χρειάζεται να κατεβάσει τίποτα: η νέα έκδοση έρχεται μόνη της. Για αυτό είναι τα αρχεία που τελειώνουν σε \`.mar\` και \`.xml\`.

SHA-256:
${all.map(({ name, sum }) => `- ${name}: \`${sum}\``).join('\n')}
`
/** Which version a file in a release is: that stands beside it. */
const versionOf = (name, { body, tag_name: from }) => body.split(`/${name})** `)[1]?.match(/^[\d.]+/)?.[0] ?? from.slice(1)

console.log(`\n${owner}/${repository} ${tag} for ${wanted.join(', ')}\n\n${news}`)
if (isLook) process.exit(0)

const { private: isPrivate } = await ask(here)
if (isPrivate) stop('The repository is private, so nobody could get it from there.')

const releases = await ask(`${here}/releases?per_page=100`)
let release = releases.find(one => one.tag_name === tag)
// One that was broken off begins anew.
if (release?.draft) {
  await ask(`${here}/releases/${release.id}`, { method: 'DELETE' })
  release = null
}
const isOut = Boolean(release)
const there = release?.assets.filter(({ name }) => path.extname(name) in FOR && versionOf(name, release) === version).map(({ name }) => name) ?? []
const again = wanted.find(system => there.some(name => ENDS[system].includes(path.extname(name))))
if (again) stop(`${tag} for ${again} is there already: ${release.html_url}\nA new one needs a new version in brand.json.`)

/** The one that browsers ask until now. It can be this version, with what it has so far. */
const before = releases.some(one => !one.draft && !one.prerelease) ? await ask(`${here}/releases/latest`) : null
if (isOut && before.id !== release.id) stop(`${before.tag_name} is newer than ${tag}.`)
const ofBefore = await notesOf(before)
for (const one of others) {
  const { files: theirs, update } = await fetchMade(one, version, fetchIt)
  for (const { name, bytes } of theirs) files.push({ name: plain(name), bytes, sum: sumOf(bytes), version })
  updates.push(signedUpdate(update))
}
for (const one of updates) if (one.build <= ofBefore.find(({ system }) => system === one.system).build) stop(`No browser would take this update for ${one.system}: the one that everybody has is not older.`)
/** A note for each system. One that gets nothing new this time keeps its own, which is there already when this version is. */
const notes = [...updates, ...ofBefore.filter(({ system }) => !isOut && !updates.some(one => one.system === system))]

/** All files that people find there in the end. A page that leads to the newest file for a system has to find one in every release, so what is not new comes along as it was. */
const all = [...files]
for (const { name, size, digest, browser_download_url: address } of before?.assets ?? []) {
  if (!(path.extname(name) in FOR) || files.some(one => one.name === name)) continue
  const bytes = isOut && digest ? null : Buffer.from(await (await fetch(address)).arrayBuffer())
  const sum = bytes ? sumOf(bytes) : digest.replace('sha256:', '')
  if (bytes && (bytes.length !== size || (digest && digest !== `sha256:${sum}`))) throw new Error(`${name} did not arrive as it lies in ${before.tag_name}`)
  all.push({ name, bytes: isOut ? null : bytes, sum, version: versionOf(name, before) })
}
const placeOf = ({ name }) => Object.keys(FOR).indexOf(path.extname(name))
all.sort((one, other) => placeOf(one) - placeOf(other))

const about = { name: `${brand.name} ${version}`, body: wordsFor(all) }
release ??= await ask(`${here}/releases`, { method: 'POST', body: JSON.stringify({ ...about, tag_name: tag, target_commitish: git('rev-parse', 'HEAD'), draft: true }) })

/** Puts a file there. When there is one with this name, everybody gets that one until the new one is there as a whole. */
async function put(name, bytes) {
  const [old, half] = [name, `new-${name}`].map(called => release.assets.find(one => one.name === called))
  if (half) await ask(`${here}/releases/assets/${half.id}`, { method: 'DELETE' })
  const made = await ask(`${release.upload_url.replace(/\{.*$/, '')}?name=${encodeURIComponent(old ? `new-${name}` : name)}`, { method: 'POST', body: bytes, type: TYPES[path.extname(name)] })
  if (made.size !== bytes.length || (made.digest && made.digest !== `sha256:${sumOf(bytes)}`)) throw new Error(`What lies there as ${made.name} is not the same file`)
  if (!old) return
  await ask(`${here}/releases/assets/${old.id}`, { method: 'DELETE' })
  await ask(`${here}/releases/assets/${made.id}`, { method: 'PATCH', body: JSON.stringify({ name }) })
}
// The notes come after everything to which they lead.
for (const { name, bytes } of [...all.filter(one => one.bytes), ...notes.flatMap(one => one.files.slice(0, -1)), ...notes.map(one => one.files.at(-1))]) await put(name, bytes)
await put('SHA256SUMS.txt', Buffer.from(all.map(({ name, sum }) => `${sum}  ${name}\n`).join('')))
const { html_url: page } = await ask(`${here}/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ ...about, draft: false, make_latest: 'true' }) })
console.log(`Everybody can get it now: ${page}`)
if (!(await areFound(notes, brand.downloadPage))) stop('But installed browsers do not find it. Look at the notes (update-….xml) in this release.')
console.log('Installed browsers find it. Those that are open ask every quarter of an hour, and the ones before 0.13.1 once a day.')
