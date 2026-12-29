// Gives the installer that `package.mjs` made to everybody, as a release of the public repository: with what is new in this version (CHANGELOG.md), and
// with its sum, by which anybody can see whether they have got the right file. It is only shown when everything of it is there.
// Usage: node scripts/release.mjs [--all] [--look]     --look only says what it would do
// With --all the files for Linux and for Macs go along, which GitHub has packed out of the same commit (docs/mac-linux.md). Nobody has had these before, so
// the first time needs a yes of the owner.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { fetchMade, findMade } from './lib/made-elsewhere.mjs'
import { packedNote, sumOf } from './lib/packed.mjs'
import { namedIn } from './lib/unnamed.mjs'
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

/* ---- What was made elsewhere. Everybody can see what there is, and only whoever is signed in gets the files. */

const here = `https://api.github.com/repos/${owner}/${repository}`
const others = isAll ? await findMade(here, async address => (await fetch(address, { headers: { Accept: 'application/vnd.github+json' } })).json()) : []
for (const { system, commit, artifact } of others) {
  if (!artifact) stop(`GitHub has nothing for ${system} that has passed its tests.`)
  if (!isOfNow(commit)) stop(`What GitHub has for ${system} was made out of ${commit.slice(0, 9)}, and something in the program has changed since then.`)
}

/** For whom each file is, by how it ends. */
const FOR = {
  '.exe': name => `**${name}** is for Windows 10 and 11, 64 bit. Nobody has signed it yet, so Windows asks before it opens it: «More info», then «Run anyway». / Για Windows 10 και 11. Δεν έχει ακόμη υπογραφή, γι' αυτό τα Windows ρωτούν πριν το ανοίξουν: «Περισσότερες πληροφορίες» και μετά «Εκτέλεση».`,
  '.dmg': name => `**${name}** is for every Mac with macOS 11 or newer, whatever processor it has. Apple has not signed it, so the first time a Mac refuses to open it: Settings, Privacy and security, "Open anyway". / Για κάθε Mac με macOS 11 ή νεότερο. Δεν έχει υπογραφή της Apple, γι' αυτό την πρώτη φορά ανοίγει από τις Ρυθμίσεις, «Απόρρητο και ασφάλεια», «Άνοιγμα ούτως ή άλλως».`,
  '.deb': name => `**${name}** is for Ubuntu, Mint and Debian, 64 bit. / Για Ubuntu, Mint και Debian.`,
  '.xz': name => `**${name}** is for every other Linux: unpack it, and open \`${brand.exe}\` in its folder. / Για κάθε άλλο Linux: το αποσυμπιέζετε και ανοίγετε το \`${brand.exe}\` μέσα στον φάκελό του.`,
}
const TYPES = { '.exe': 'application/vnd.microsoft.portable-executable', '.dmg': 'application/x-apple-diskimage', '.deb': 'application/vnd.debian.binary-package', '.xz': 'application/x-xz' }
const wordsFor = files => `${news}

---

${files.map(({ name }) => FOR[path.extname(name)](name)).join('\n\n')}

SHA-256:
${files.map(({ name, sum: one }) => `- ${name}: \`${one}\``).join('\n')}
`

const files = [{ name: path.basename(installer), bytes, sum }]
console.log(`${owner}/${repository} ${tag}, from ${packed.commit.slice(0, 9)}, ${(bytes.length / 1e6).toFixed(1)} MB\n\n${wordsFor(files)}`)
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

const known = (await ask(`${here}/releases?per_page=100`)).find(one => one.tag_name === tag)
if (known && !known.draft) stop(`${tag} is there already: ${known.html_url}\nA new installer needs a new version in brand.json.`)
// One that was broken off begins anew.
if (known) await ask(`${here}/releases/${known.id}`, { method: 'DELETE' })

for (const one of others) for (const file of await fetchMade(one, version, fetchIt)) files.push({ ...file, sum: sumOf(file.bytes) })

const draft = await ask(`${here}/releases`, { method: 'POST', body: JSON.stringify({ tag_name: tag, target_commitish: git('rev-parse', 'HEAD'), name: `${brand.name} ${version}`, body: wordsFor(files), draft: true }) })
const put = (name, data, type) => ask(`${draft.upload_url.replace(/\{.*$/, '')}?name=${encodeURIComponent(name)}`, { method: 'POST', body: data, type })
for (const { name, bytes: data, sum: one } of files) {
  const there = await put(name, data, TYPES[path.extname(name)])
  if (there.size !== data.length || (there.digest && there.digest !== `sha256:${one}`)) throw new Error(`What lies there as ${name} is not the same file. The draft stays there and is seen by nobody else.`)
}
await put('SHA256SUMS.txt', Buffer.from(files.map(({ name, sum: one }) => `${one}  ${name}\n`).join('')), 'text/plain')
const shown = await ask(`${here}/releases/${draft.id}`, { method: 'PATCH', body: JSON.stringify({ draft: false, make_latest: 'true' }) })
console.log(`Everybody can get it now: ${shown.html_url}`)
