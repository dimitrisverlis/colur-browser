// Finds the compilers for a full build on Windows: Rust, Visual Studio and the Windows SDK.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mozbuild = path.join(os.homedir(), '.mozbuild')

/** The installed Visual Studio. */
function visualStudio() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  const compiler = 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64'
  const args = ['-latest', '-products', '*', '-requires', compiler, '-property', 'installationPath']
  const studio = execFileSync(vswhere, args, { encoding: 'utf8' }).trim()
  if (!studio) throw new Error('Visual Studio with the C++ tools is not installed')
  return studio
}

/** Microsoft's own libraries, which every program made with its compiler needs. Many computers have them already,
 * but not all. Microsoft allows everybody to pass on the files in this folder. */
export function runtimeFiles() {
  const base = path.join(visualStudio(), 'VC', 'Redist', 'MSVC')
  const [version] = readdirSync(base).filter(name => /^\d/.test(name)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  const folder = path.join(base, version, 'x64')
  const crt = path.join(folder, readdirSync(folder).find(name => name.endsWith('.CRT')))
  return ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'].map(name => path.join(crt, name))
}

export function windowsTools(rustVersion) {
  // The Rust version Mozilla used for this release, kept apart from the user's own Rust.
  const rust = path.join(mozbuild, 'rustup', 'toolchains', `${rustVersion}-x86_64-pc-windows-msvc`, 'bin')

  // The installed Visual Studio and Windows SDK. Without these two the build downloads its own.
  const studio = visualStudio()
  const versionFile = path.join(studio, 'VC', 'Auxiliary', 'Build', 'Microsoft.VCToolsVersion.default.txt')
  const version = readFileSync(versionFile, 'utf8').trim()
  const kits = 'HKLM\\SOFTWARE\\Microsoft\\Windows Kits\\Installed Roots'
  const answer = execFileSync('reg', ['query', kits, '/v', 'KitsRoot10', '/reg:32'], { encoding: 'utf8' })
  const sdk = /REG_SZ\s+(.+?)\\?\s*$/m.exec(answer)[1]

  const tools = {
    RUSTC: path.join(rust, 'rustc.exe'),
    CARGO: path.join(rust, 'cargo.exe'),
    // The build reads the compiler version from the last folder name, so the link sits one higher.
    VC_PATH: path.join(withoutSpaces(path.join(studio, 'VC', 'Tools', 'MSVC'), 'msvc'), version),
    WINDOWSSDKDIR: withoutSpaces(sdk, 'windows-sdk'),
  }
  const missing = Object.values(tools).filter(file => !existsSync(file))
  if (missing.length) throw new Error(`Not found: ${missing.join(', ')}`)
  return Object.fromEntries(Object.entries(tools).map(([name, file]) => [name, file.replaceAll('\\', '/')]))
}

/** Firefox's build cannot use folder names with spaces, so it gets a link to the folder instead. */
function withoutSpaces(folder, name) {
  if (!folder.includes(' ')) return folder
  const link = path.join(mozbuild, 'links', name)
  const old = lstatSync(link, { throwIfNoEntry: false })
  if (old?.isSymbolicLink() && path.resolve(readlinkSync(link)) === path.resolve(folder)) return link
  if (old) unlinkSync(link) // Removes only the link, never the folder it points to.
  mkdirSync(path.dirname(link), { recursive: true })
  symlinkSync(folder, link, 'junction')
  return link
}
