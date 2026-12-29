// Makes what people with Linux get out of the program that the engine has put together: an archive that runs anywhere, and a package for Debian, Ubuntu and
// Mint, which the system installs and removes like all others. Only a Linux with dpkg-deb can do this. package.mjs calls it.
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brand } from './lib/brand.mjs'
import { engine, root } from './moz.mjs'

const { exe, name, version } = brand
const ICONS = [16, 32, 48, 64, 128, 256]
/** What Debian and what we call a processor. */
const PROCESSOR = { x64: 'amd64', arm64: 'arm64' }[process.arch]

/** Ubuntu and Debian have given some of these new names since 2024. */
const NEEDS = [
  // For the engine. Our own program for passwords needs nothing of the system (keys.mjs).
  'libc6 (>= 2.28)',
  'libstdc++6',
  'libgtk-3-0t64 | libgtk-3-0 (>= 3.14)',
  'libglib2.0-0t64 | libglib2.0-0 (>= 2.42)',
  'libdbus-1-3',
  'libasound2t64 | libasound2',
  'libx11-xcb1',
  'libxcomposite1',
  'libxdamage1',
  'libxrandr2',
]
/** Without one of these most films on websites do not play. */
const LIKES = ['libavcodec-extra61 | libavcodec61 | libavcodec-extra60 | libavcodec60 | libavcodec-extra59 | libavcodec59 | libavcodec-extra58 | libavcodec58', 'libpulse0', 'xdg-desktop-portal']

const desktop = `[Desktop Entry]
Type=Application
Name=${name}
GenericName=Web browser
GenericName[el]=Πρόγραμμα για το διαδίκτυο
Comment=Open websites
Comment[el]=Ανοίξτε ιστοσελίδες
Exec=${exe} %u
Icon=${exe}
Terminal=false
StartupNotify=true
StartupWMClass=${exe}
Categories=Network;WebBrowser;
Keywords=internet;web;browser;ίντερνετ;διαδίκτυο;ιστοσελίδες;
MimeType=text/html;application/xhtml+xml;application/pdf;x-scheme-handler/http;x-scheme-handler/https;
Actions=window;private;

[Desktop Action window]
Name=New window
Name[el]=Νέο παράθυρο
Exec=${exe} --new-window %u

[Desktop Action private]
Name=New private window
Name[el]=Νέο ιδιωτικό παράθυρο
Exec=${exe} --private-window %u
`

/** Newer versions of Ubuntu keep programs that they do not know from building the walls around web pages. This lets ours do it. */
const mayBuildWalls = `abi <abi/4.0>,
include <tunables/global>

profile ${exe} /usr/lib/${exe}/${exe}{,-bin} flags=(unconfined) {
  userns,
  include if exists <local/${exe}>
}
`

const after = `#!/bin/sh
set -e
if [ "$1" = configure ]; then
  update-alternatives --install /usr/bin/x-www-browser x-www-browser /usr/bin/${exe} 90
  # Older systems have no such walls, and would not understand this.
  if [ -e /etc/apparmor.d/abi/4.0 ]; then
    cp /usr/lib/${exe}/apparmor /etc/apparmor.d/${exe}
    if [ -d /sys/kernel/security/apparmor ]; then apparmor_parser -r -T -W /etc/apparmor.d/${exe} || true; fi
  fi
fi
`
const before = `#!/bin/sh
set -e
if [ "$1" = remove ]; then
  update-alternatives --remove x-www-browser /usr/bin/${exe}
  if [ -e /etc/apparmor.d/${exe} ]; then
    if [ -d /sys/kernel/security/apparmor ]; then apparmor_parser -R /etc/apparmor.d/${exe} || true; fi
    rm -f /etc/apparmor.d/${exe}
  fi
fi
`

/** All files of a folder with their rights set as for everybody, and how much room they take, in kilobytes. */
function tidy(folder) {
  let bytes = 0
  for (const one of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (one.isSymbolicLink()) continue
    const file = path.join(one.parentPath, one.name)
    const { mode, size } = statSync(file)
    chmodSync(file, one.isDirectory() || mode & 0o100 ? 0o755 : 0o644)
    if (one.isFile()) bytes += size
  }
  return Math.ceil(bytes / 1024)
}

/** Gives back the way to the package. `program` is the folder with everything that belongs to the browser. */
export function packDeb(program, folder) {
  const stage = mkdtempSync(path.join(os.tmpdir(), 'deb-'))
  const put = (where, words, mode = 0o644) => {
    const file = path.join(stage, where)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, words)
    chmodSync(file, mode)
  }
  try {
    const inside = path.join(stage, 'usr', 'lib', exe)
    cpSync(program, inside, { recursive: true, dereference: true })
    put(`usr/lib/${exe}/apparmor`, mayBuildWalls)
    mkdirSync(path.join(stage, 'usr', 'bin'), { recursive: true })
    symlinkSync(`../lib/${exe}/${exe}`, path.join(stage, 'usr', 'bin', exe))
    put(`usr/share/applications/${exe}.desktop`, desktop)
    for (const size of ICONS) {
      const place = path.join(stage, 'usr', 'share', 'icons', 'hicolor', `${size}x${size}`, 'apps')
      mkdirSync(place, { recursive: true })
      copyFileSync(path.join(engine, 'browser', 'branding', 'custom', `default${size}.png`), path.join(place, `${exe}.png`))
    }
    put(`usr/share/doc/${exe}/copyright`, `${name} is made from Mozilla's source code of Firefox, under the Mozilla Public License 2.0.\nAll licences: open about:license in the browser.\nIts own source code: ${brand.website}\n`)
    const size = tidy(path.join(stage, 'usr'))
    chmodSync(stage, 0o755)
    const about = {
      Package: exe,
      Version: version,
      Architecture: PROCESSOR,
      Maintainer: `${brand.vendor} <noreply@${brand.website.replace(/^https?:\/\/([^/]+).*$/, '$1')}>`,
      'Installed-Size': size,
      Depends: NEEDS.join(', '),
      Recommends: LIKES.join(', '),
      Provides: 'www-browser, gnome-www-browser',
      Section: 'web',
      Priority: 'optional',
      Homepage: brand.website,
      Description: 'A web browser in Greek and English\n It has windows of its own for downloads, history and settings, and an easy mode.\n The engine underneath is that of Firefox.',
    }
    put('DEBIAN/control', `${Object.entries(about).map(([one, value]) => `${one}: ${value}`).join('\n')}\n`)
    put('DEBIAN/postinst', after, 0o755)
    put('DEBIAN/prerm', before, 0o755)
    const file = path.join(folder, `${exe}-${version}-linux-${process.arch}.deb`)
    rmSync(file, { force: true })
    execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', stage, file], { stdio: ['ignore', 'ignore', 'inherit'] })
    return file
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

/** Gives back the way to the archive. Whoever opens it has one folder with everything in it. */
export function packArchive(program, folder) {
  const file = path.join(folder, `${exe}-${version}-linux-${process.arch}.tar.xz`)
  rmSync(file, { force: true })
  const line = ['--create', '--xz', '--sort=name', '--owner=0', '--group=0', '--numeric-owner', '--file', file, '--directory', path.dirname(program), path.basename(program)]
  execFileSync('tar', line, { env: { ...process.env, XZ_OPT: '-T0 -6' }, stdio: ['ignore', 'ignore', 'inherit'] })
  return file
}

// Usage by itself: node scripts/linux.mjs <folder of the program> <where to>
if (process.argv[1] === path.join(root, 'scripts', 'linux.mjs') && process.argv.length === 4) console.log(packDeb(path.resolve(process.argv[2]), path.resolve(process.argv[3])))
