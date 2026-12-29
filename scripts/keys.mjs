// Compiles the program that keeps the passwords (keys/, in Rust) and puts it beside the browser.
// Usage: node scripts/keys.mjs quick|release     build.mjs does this too, at its end
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brand, fill, fourNumbers } from './lib/brand.mjs'
import { ico, png } from './lib/icons.mjs'
import { rustTools } from './lib/rust.mjs'
import { windowsTools } from './lib/windows-tools.mjs'
import { root } from './moz.mjs'

const out = path.join(root, 'generated', 'keys')
/** What Windows shows as its name, for example in the list of what is running. */
const NAME = `${brand.name} keys`

/** What its own small windows draw: the numbers are those in keys/src/windows/pick.rs and look.rs. */
const PICTURES = { 101: 'key-round', 102: 'lock', 103: 'credit-card', 104: 'app-window', 105: 'triangle-alert', 106: 'file-lock' }
const LETTERS = ['latin-400', 'latin-500', 'latin-700', 'greek-400', 'greek-500', 'greek-700']

/** Its picture, its name and its version, for Windows, and the letters and pictures for its windows. */
async function resources(tools) {
  mkdirSync(out, { recursive: true })
  const content = path.join(root, 'overlay', 'browser', 'components', 'custom', 'content')
  for (const [id, name] of Object.entries(PICTURES)) {
    const shape = readFileSync(path.join(content, 'icons', `${name}.svg`), 'utf8').replace(/context-fill-opacity/g, '1').replace(/context-fill( #000)?/g, '#fff')
    writeFileSync(path.join(out, `${id}.png`), await png(shape, 96))
  }
  LETTERS.forEach((name, at) => copyFileSync(path.join(content, 'fonts', `fira-sans-${name}-normal.woff2`), path.join(out, `${200 + at}.woff2`)))
  const parts = [...Object.keys(PICTURES).map(id => `${id} RCDATA "${id}.png"`), ...LETTERS.map((_, at) => `${200 + at} RCDATA "${200 + at}.woff2"`)]
  const logo = fill(readFileSync(path.join(root, 'overlay', 'browser', 'branding', 'custom', 'icon.svg'), 'utf8'))
  writeFileSync(path.join(out, 'keys.ico'), await ico(logo, [16, 20, 24, 32, 48, 256]))
  const numbers = fourNumbers(brand.version)
  writeFileSync(
    path.join(out, 'keys.rc'),
    `1 ICON "keys.ico"
1 24 "${path.join(root, 'setup', 'setup.manifest').replaceAll('\\', '/')}"
1 VERSIONINFO FILEVERSION ${numbers} PRODUCTVERSION ${numbers} FILEOS 0x4 FILETYPE 1
{ BLOCK "StringFileInfo" { BLOCK "040904B0" {
  VALUE "CompanyName", "${brand.vendor}" VALUE "FileDescription", "${NAME}" VALUE "FileVersion", "${brand.version}" VALUE "ProductName", "${brand.name}" VALUE "ProductVersion", "${brand.version}" } }
  BLOCK "VarFileInfo" { VALUE "Translation", 0x409, 1200 } }
${parts.join('\n')}
`,
  )
  const made = path.join(out, 'keys.res')
  execFileSync(path.join(tools, 'llvm-rc.exe'), ['-nologo', '-C', '65001', '-fo', made, 'keys.rc'], { cwd: out, stdio: 'inherit' })
  return made
}

/** The packages that are in the program for a system. */
function packagesFor(target, env) {
  const asked = ['metadata', '--format-version', '1', '--locked', '--filter-platform', target]
  const { packages, resolve: { nodes, root: first } } = JSON.parse(execFileSync(env.CARGO, asked, { cwd: path.join(root, 'keys'), env, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }))
  const [node, about] = [new Map(nodes.map(one => [one.id, one])), new Map(packages.map(one => [one.id, one]))]
  const used = new Set()
  const add = id => {
    if (used.has(id)) return
    used.add(id)
    for (const { pkg, dep_kinds: kinds } of node.get(id).deps) if (kinds.some(({ kind }) => kind === null)) add(pkg)
  }
  add(first)
  used.delete(first)
  return [...used].map(id => [id, about.get(id)])
}

/** What the program is made of, as its makers want it to be told, with each text only once. */
function licences(env, targets) {
  const all = [...new Map(targets.flatMap(target => packagesFor(target, env))).values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  const texts = new Map()
  for (const one of all) {
    const folder = path.dirname(one.manifest_path)
    for (const file of readdirSync(folder).filter(name => /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(name) && statSync(path.join(folder, name)).isFile())) {
      const text = readFileSync(path.join(folder, file), 'utf8').replaceAll('\r\n', '\n').trim()
      texts.set(text, [...(texts.get(text) ?? []), `${one.name} ${one.version}`])
    }
  }
  const list = all.map(one => `${one.name} ${one.version}  (${one.license})${one.repository ? `  ${one.repository}` : ''}`)
  // What the system does elsewhere is inside of it there (TARGET).
  if (isLinux) {
    list.push('musl  (MIT)  https://musl.libc.org')
    texts.set(readFileSync(path.join(root, 'keys', 'licences', 'musl.txt'), 'utf8').trim(), ['musl'])
  }
  const words = 'The English words for passwords are the short list of the Electronic Frontier Foundation (CC BY), https://www.eff.org/dice'
  return [`${NAME} is made with the work of these people.`, `${list.join('\n')}\n\n${words}`, ...[...texts].map(([text, names]) => `${[...new Set(names)].join(', ')}\n\n${text}`)].join(`\n\n${'-'.repeat(80)}\n\n`)
}

const isWindows = process.platform === 'win32'
const isMac = process.platform === 'darwin'
const isLinux = process.platform === 'linux'
const PROCESSOR = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
/** What Rust calls this computer, or the one for which the browser is built (build.mjs). On Linux everything that it needs is inside of it (musl). Otherwise it
 * would only open where the library of the system is as new as on the computer that has built it. */
const TARGET = process.env.BUILD_TARGET || { win32: 'x86_64-pc-windows-msvc', darwin: `${PROCESSOR}-apple-darwin`, linux: `${PROCESSOR}-unknown-linux-musl` }[process.platform]

const MACS = ['aarch64-apple-darwin', 'x86_64-apple-darwin']

/** Where the program and its texts belong. On a Mac the browser is a folder of its own, in which only programs may lie beside programs. That one is for whoever
 * tries the build: when the engine packs, it makes the folder anew out of what lies in the usual one (patches/mac.patch says what is a program there). */
function placesIn(bin) {
  const name = `${brand.exe}-keys`
  const place = (programs, rest) => ({ program: path.join(programs, isWindows ? `${name}.exe` : name), texts: path.join(rest, `${name}-licences.txt`) })
  const app = isMac && readdirSync(path.dirname(bin)).find(one => one.endsWith('.app'))
  const own = ['MacOS', 'Resources'].map(one => path.join(path.dirname(bin), String(app), 'Contents', one))
  return [place(bin, bin), ...(app ? [place(...own)] : [])]
}

/** Gives back the way to the program. Without a compiler for it there is none, and the browser does without. */
export async function compileKeys(bin) {
  const { rust } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
  let compiler
  try {
    compiler = isWindows ? windowsTools(rust) : rustTools(rust, isLinux ? TARGET : null)
  } catch (error) {
    console.log(`Without the program for passwords: ${error.message}`)
    return null
  }
  const target = path.join(out, 'target')
  // Nothing of Microsoft's own libraries has to be on the computer for it, and nothing is loaded from the folder in which it lies. The packages
  // that it is made of are kept apart from the user's own, as in build.mjs.
  const packages = path.join(os.homedir(), '.mozbuild', 'cargo')
  // Whoever reads the program would find in it where these lie, and with that the name of whoever has built it.
  const unnamed = [[packages, 'packages'], [root, 'colur'], [os.homedir(), 'home']].map(([from, to]) => `--remap-path-prefix=${from}=${to}`)
  const flags = [...(isWindows ? ['-C', 'target-feature=+crt-static', '-C', 'control-flow-guard=yes'] : []), ...unnamed].join('\x1f')
  const env = { ...process.env, CARGO: compiler.CARGO, CARGO_HOME: packages, RUSTC: compiler.RUSTC, CARGO_TARGET_DIR: target, CARGO_ENCODED_RUSTFLAGS: flags, KEYS_NAME: brand.name, KEYS_FOLDER: brand.dataFolder }
  const more = isWindows ? ['-C', `link-arg=${await resources(path.join(os.homedir(), '.mozbuild', 'clang', 'bin'))}`, '-C', 'link-arg=/MANIFEST:NO', '-C', 'link-arg=/DEPENDENTLOADFLAG:0x800'] : []
  // The same macOS as the browser itself needs.
  if (isMac) env.MACOSX_DEPLOYMENT_TARGET = TARGET.startsWith('aarch64') ? '11.0' : '10.15'
  // Only where it is not what Rust makes by itself, or the place of what comes out would be a different one.
  const other = process.env.BUILD_TARGET || isLinux ? ['--target', TARGET] : []
  execFileSync(compiler.CARGO, ['rustc', '--quiet', '--release', '--locked', ...other, '--bin', 'keys', '--', ...more], { cwd: path.join(root, 'keys'), env, stdio: 'inherit' })
  const from = path.join(target, ...(other.length ? [TARGET] : []), 'release', isWindows ? 'keys.exe' : 'keys')
  // Of the two halves of the program for Macs each has a few packages that the other one has not. They are put into one, and that wants the same text in both.
  const words = licences(env, isMac ? MACS : [TARGET])
  for (const { program, texts } of placesIn(bin)) {
    // One that is still running cannot be written over, and mostly it is the same.
    if (!existsSync(program) || !readFileSync(program).equals(readFileSync(from))) copyFileSync(from, program)
    if (!isWindows) chmodSync(program, 0o755)
    writeFileSync(texts, words)
  }
  return placesIn(bin).at(-1).program
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kind = process.argv[2]
  if (!['quick', 'release'].includes(kind)) {
    console.error('Usage: node scripts/keys.mjs quick|release')
    process.exit(2)
  }
  console.log(await compileKeys(path.join(root, `obj-${kind}`, 'dist', 'bin')))
}
