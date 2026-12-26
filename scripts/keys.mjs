// Compiles the program that keeps the passwords (keys/, in Rust) and puts it beside the browser. Windows only, for now.
// Usage: node scripts/keys.mjs quick|release     build.mjs does this too, at its end
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brand, fill, fourNumbers } from './lib/brand.mjs'
import { ico } from './lib/icons.mjs'
import { windowsTools } from './lib/windows-tools.mjs'
import { root } from './moz.mjs'

const out = path.join(root, 'generated', 'keys')
/** What Windows shows as its name, for example in the list of what is running. */
const NAME = `${brand.name} keys`

/** Its picture, its name and its version, for Windows. */
async function resources(tools) {
  mkdirSync(out, { recursive: true })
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
`,
  )
  const made = path.join(out, 'keys.res')
  execFileSync(path.join(tools, 'llvm-rc.exe'), ['-nologo', '-C', '65001', '-fo', made, 'keys.rc'], { cwd: out, stdio: 'inherit' })
  return made
}

/** Gives back the way to the program. Without a compiler for it there is none, and the browser does without. */
export async function compileKeys(bin) {
  if (process.platform !== 'win32') return null
  const { rust } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
  let compiler
  try {
    compiler = windowsTools(rust)
  } catch (error) {
    console.log(`Without the program for passwords: ${error.message}`)
    return null
  }
  const made = await resources(path.join(os.homedir(), '.mozbuild', 'clang', 'bin'))
  const target = path.join(out, 'target')
  execFileSync(compiler.CARGO, ['rustc', '--quiet', '--release', '--locked', '--bin', 'keys', '--', '-C', `link-arg=${made}`, '-C', 'link-arg=/MANIFEST:NO', '-C', 'link-arg=/DEPENDENTLOADFLAG:0x800'], {
    cwd: path.join(root, 'keys'),
    // Nothing of Microsoft's own libraries has to be on the computer for it, and nothing is loaded from the folder in which it lies. The packages
    // that it is made of are kept apart from the user's own, as in build.mjs.
    env: { ...process.env, CARGO_HOME: path.join(os.homedir(), '.mozbuild', 'cargo'), RUSTC: compiler.RUSTC, CARGO_TARGET_DIR: target, RUSTFLAGS: '-C target-feature=+crt-static -C control-flow-guard=yes', KEYS_NAME: brand.name, KEYS_FOLDER: brand.dataFolder },
    stdio: 'inherit',
  })
  const program = path.join(bin, `${brand.exe}-keys.exe`)
  const from = path.join(target, 'release', 'keys.exe')
  // One that is still running cannot be written over, and mostly it is the same.
  if (!existsSync(program) || !readFileSync(program).equals(readFileSync(from))) copyFileSync(from, program)
  return program
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kind = process.argv[2]
  if (!['quick', 'release'].includes(kind)) {
    console.error('Usage: node scripts/keys.mjs quick|release')
    process.exit(2)
  }
  console.log(await compileKeys(path.join(root, `obj-${kind}`, 'dist', 'bin')))
}
