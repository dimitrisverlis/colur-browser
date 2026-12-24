// Makes our own program for installing and removing the browser out of setup/ (Windows only).
// Usage: node scripts/setup.mjs              helper.exe for the browser's folder, and the installer without its load
//        node scripts/setup.mjs --pack       and puts the packed browser behind the installer (package.mjs does this)
//        node scripts/setup.mjs --pictures   draws everything that it can say into generated/setup/pictures
import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brand, fill } from './lib/brand.mjs'
import { ico, png } from './lib/icons.mjs'
import { windowsTools } from './lib/windows-tools.mjs'
import { engine, root } from './moz.mjs'

const run = promisify(execFile)
const source = path.join(root, 'setup')
const out = path.join(root, 'generated', 'setup')
const content = path.join(root, 'overlay', 'browser', 'components', 'custom', 'content')
const dist = path.join(root, 'obj-release', 'dist')
const unpacker = path.join(engine, 'other-licenses', '7zstub', 'src', 'C')
const hash = path.join(engine, 'other-licenses', 'nsis', 'Contrib', 'CityHash', 'cityhash')

/** The numbers are those of `Picture` in window.h. */
const PICTURES = { 101: 'minus', 102: 'x', 103: 'arrow-left', 104: 'check', 105: 'triangle-alert', 106: 'monitor', 107: 'users', 108: 'folder-open', 109: 'trash-2', 110: 'picture-in-picture-2', 111: 'cookie', 112: 'volume-2', 113: 'search' }
const LETTERS = ['latin-400', 'latin-500', 'latin-700', 'greek-400', 'greek-500', 'greek-700']
const UNPACKER = ['7zArcIn', '7zAlloc', '7zBuf', '7zCrc', '7zCrcOpt', '7zDec', '7zStream', 'Alloc', 'Bcj2', 'Bra', 'Bra86', 'BraIA64', 'CpuArch', 'Delta', 'Lzma2Dec', 'LzmaDec']
const LIBRARIES = ['advapi32', 'comctl32', 'd2d1', 'dwmapi', 'dwrite', 'gdi32', 'kernel32', 'ole32', 'oleacc', 'oleaut32', 'propsys', 'shell32', 'shlwapi', 'user32', 'uuid', 'windowscodecs']

const real = address => (new URL(address).hostname.endsWith('.invalid') ? '' : address)

/** The version of the browser that was packed last. */
function versionOf(folder) {
  const file = path.join(folder, 'application.ini')
  return existsSync(file) ? /^Version=(.+)$/m.exec(readFileSync(file, 'utf8'))[1].trim() : '0.0'
}

async function prepare(version) {
  mkdirSync(path.join(out, 'pictures'), { recursive: true })
  const wide = text => `L${JSON.stringify(text)}`
  const names = { BRAND: brand.name, VENDOR: brand.vendor, EXE: `${brand.exe}.exe`, DATA_FOLDER: brand.dataFolder, WEBSITE: real(brand.website), VERSION: version, MESSAGES: brand.exe[0].toUpperCase() + brand.exe.slice(1), UPDATES: `${brand.dataFolder}-7f0b6c52-93c4-4d0e-a5f7-2f1f6a1d8e94` }
  writeFileSync(path.join(out, 'brand.h'), `// Made by scripts/setup.mjs out of brand.json\n#pragma once\n${Object.entries(names).map(([name, value]) => `#define ${name} ${wide(value)}\n`).join('')}`)

  const logo = fill(readFileSync(path.join(root, 'overlay', 'browser', 'branding', 'custom', 'icon.svg'), 'utf8'))
  writeFileSync(path.join(out, 'setup.ico'), await ico(logo, [16, 20, 24, 32, 40, 48, 64, 256]))
  writeFileSync(path.join(out, '100.png'), await png(logo, 384))
  for (const [id, name] of Object.entries(PICTURES)) {
    const shape = readFileSync(path.join(content, 'icons', `${name}.svg`), 'utf8').replace(/context-fill-opacity/g, '1').replace(/context-fill( #000)?/g, '#fff')
    writeFileSync(path.join(out, `${id}.png`), await png(shape, 144))
  }
  LETTERS.forEach((name, at) => copyFileSync(path.join(content, 'fonts', `fira-sans-${name}-normal.woff2`), path.join(out, `${200 + at}.woff2`)))

  const numbers = [...version.split('.').map(part => Number.parseInt(part, 10) || 0), 0, 0, 0, 0].slice(0, 4).join(',')
  const facts = what => `1 VERSIONINFO FILEVERSION ${numbers} PRODUCTVERSION ${numbers} FILEOS 0x4 FILETYPE 1
{ BLOCK "StringFileInfo" { BLOCK "040904B0" {
  VALUE "CompanyName", "${brand.vendor}" VALUE "FileDescription", "${what}" VALUE "FileVersion", "${version}" VALUE "ProductName", "${brand.name}" VALUE "ProductVersion", "${version}" } }
  BLOCK "VarFileInfo" { VALUE "Translation", 0x409, 1200 } }`
  const parts = [...[100, ...Object.keys(PICTURES)].map(id => `${id} RCDATA "${id}.png"`), ...LETTERS.map((_, at) => `${200 + at} RCDATA "${200 + at}.woff2"`)]
  for (const [name, what] of [['helper', `${brand.name}`], ['installer', `${brand.name} Setup`]]) {
    writeFileSync(path.join(out, `${name}.rc`), `1 ICON "setup.ico"\n1 24 "${path.join(source, 'setup.manifest').replaceAll('\\', '/')}"\n${facts(what)}\n${parts.join('\n')}\n`)
  }
}

async function compile() {
  const { rust } = JSON.parse(readFileSync(path.join(root, 'engine.lock'), 'utf8'))
  const { VC_PATH: studio, WINDOWSSDKDIR: kit } = windowsTools(rust)
  const [version] = readdirSync(path.join(kit, 'Include')).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  const tools = path.join(os.homedir(), '.mozbuild', 'clang', 'bin')
  const headers = [path.join(studio, 'include'), ...['ucrt', 'um', 'shared', 'winrt'].map(part => path.join(kit, 'Include', version, part))]
  const libraries = [path.join(studio, 'lib', 'x64'), path.join(kit, 'Lib', version, 'ucrt', 'x64'), path.join(kit, 'Lib', version, 'um', 'x64')]

  const how = ['-nologo', '-c', '-O1', '-MT', '-GS', '-guard:cf', '-Gy', '-DNDEBUG', '-DUNICODE', '-D_UNICODE', '-DWIN32_LEAN_AND_MEAN', '-DNOMINMAX', '-D_WIN32_WINNT=0x0A00', '-DNTDDI_VERSION=0x0A00000C', ...headers.map(folder => `-imsvc${folder}`), `-I${out}`, `-I${unpacker}`, `-I${hash}`]
  const objects = path.join(out, 'objects')
  mkdirSync(objects, { recursive: true })
  const jobs = [
    ...UNPACKER.map(name => ({ file: path.join(unpacker, `${name}.c`), object: `${name}.obj`, more: ['-w'] })),
    { file: path.join(hash, 'city.cpp'), object: 'city.obj', more: ['-w', '-EHsc'] },
    ...['archive', 'place', 'window', 'words', 'work'].map(name => ({ file: path.join(source, `${name}.cpp`), object: `${name}.obj`, more: ['-std:c++20', '-EHsc', '-W3', '-WX'] })),
    { file: path.join(source, 'main.cpp'), object: 'main-helper.obj', more: ['-std:c++20', '-EHsc', '-W3', '-WX'] },
    { file: path.join(source, 'main.cpp'), object: 'main-installer.obj', more: ['-std:c++20', '-EHsc', '-W3', '-WX', '-DCARRIES'] },
  ]
  const problems = []
  await Promise.all(jobs.map(({ file, object, more }) => run(path.join(tools, 'clang-cl.exe'), [...how, ...more, file, `-Fo${path.join(objects, object)}`], { maxBuffer: 1 << 24 }).catch(({ stdout, stderr }) => problems.push(`${stdout}${stderr}`))))
  if (problems.length) throw new Error(problems.join('\n'))

  for (const name of ['helper', 'installer']) {
    execFileSync(path.join(tools, 'llvm-rc.exe'), ['-nologo', '-C', '65001', '-fo', path.join(objects, `${name}.res`), `${name}.rc`], { cwd: out, stdio: 'inherit' })
    // Nothing is loaded from the folder of the program itself, because a downloaded file lies among many others.
    const link = ['-nologo', '-subsystem:windows', '-machine:x64', '-opt:ref', '-opt:icf', '-guard:cf', '-dynamicbase', '-highentropyva', '-nxcompat', '-dependentloadflag:0x800', '-manifest:no', `-out:${path.join(out, `${name}.exe`)}`, ...libraries.map(folder => `-libpath:${folder}`)]
    const parts = [...jobs.map(({ object }) => object).filter(object => !object.startsWith('main-')), `main-${name}.obj`, `${name}.res`].map(object => path.join(objects, object))
    execFileSync(path.join(tools, 'lld-link.exe'), [...link, ...parts, ...LIBRARIES.map(one => `${one}.lib`)], { stdio: 'inherit' })
  }
}

/** Behind the installer comes the packed browser, then how long it is, so that the program finds it in itself. */
export function packInstaller(folder) {
  const archive = path.join(out, 'browser.7z')
  rmSync(archive, { force: true })
  // In blocks, so that several can be unpacked at the same time, and with methods that archive.cpp understands.
  const how = ['a', '-t7z', '-mx=9', '-m0=BCJ2', '-m1=LZMA:d26:fb=128', '-m2=LZMA:d19', '-m3=LZMA:d19', '-mb0:1', '-mb0s1:2', '-mb0s2:3', '-ms=64m', '-mtc=off', '-mta=off', '-bso0', '-bsp0', archive, '*']
  execFileSync(path.join(os.homedir(), '.mozbuild', '7zz', '7zz.exe'), how, { cwd: folder, stdio: 'inherit' })
  const installer = path.join(dist, `${brand.exe}-setup.exe`)
  copyFileSync(path.join(out, 'installer.exe'), installer)
  appendFileSync(installer, readFileSync(archive))
  const end = Buffer.alloc(16)
  end.write('PACKED01')
  end.writeBigUInt64LE(BigInt(statSync(archive).size), 8)
  appendFileSync(installer, end)
  return installer
}

/** Compiles both programs for the browser that is in this folder. */
export async function compileSetup(folder) {
  await prepare(versionOf(folder))
  await compile()
  return path.join(out, 'helper.exe')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const words = process.argv.slice(2)
  const started = Date.now()
  const folder = path.join(dist, brand.exe)
  const helper = await compileSetup(folder)
  const installer = words.includes('--pack') && packInstaller(folder)
  if (words.includes('--pictures')) execFileSync(helper, ['/pictures', path.join(out, 'pictures')], { stdio: 'inherit' })
  for (const file of [helper, installer].filter(Boolean)) console.log(file, (statSync(file).size / 1e6).toFixed(1), 'MB')
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} seconds`)
}
