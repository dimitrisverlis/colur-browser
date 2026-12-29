// The pictures in the list of downloads: the logo of a program, the cover of a song, the photograph itself, or the
// drawing of its kind.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { apfs, hfsPlus, icns, png, udif, withNewMap, xmlList } from './lib/disk-image.mjs'
import { complaints, trial } from './lib/window.mjs'

/** A program for a Mac, with a logo of one colour. */
const macProgram = colour => ({
  'Try.app/Contents/Info.plist': xmlList({ CFBundleIconFile: 'logo' }),
  'Try.app/Contents/Resources/logo.icns': icns({ ic07: png(128, colour) }),
})

/** One that says of itself that it is as large as a house. Whoever drew it would stand still for minutes. */
function enormous() {
  const bytes = Buffer.from(png(16))
  bytes.writeUInt32BE(60_000, 16)
  bytes.writeUInt32BE(60_000, 20)
  return bytes
}

/** A song with a cover, as far as the reader of covers looks at it. */
function song(cover) {
  const sized = (size, bits) => Buffer.from([3, 2, 1, 0].map(at => (size >> (at * bits)) & (2 ** bits - 1)))
  const body = Buffer.concat([Buffer.from([0]), Buffer.from('image/png\0'), Buffer.from([3, 0]), cover])
  const frame = Buffer.concat([Buffer.from('APIC'), sized(body.length, 8), Buffer.from([0, 0]), body])
  return Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), sized(frame.length, 7), frame, Buffer.alloc(200)])
}

/** A photograph with this many bytes of notes before it, as some cameras write them. */
async function noted(length) {
  const photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer()
  const note = Buffer.alloc(60_000)
  note.writeUInt32BE(0xffe10000 + note.length - 2)
  return Buffer.concat([photo.subarray(0, 2), ...Array(Math.ceil(length / note.length)).fill(note), photo.subarray(2)])
}

const isWindows = process.platform === 'win32'
const windows = process.env.SystemRoot ?? 'C:/Windows'
/** It says that its picture is somewhere else. Of a file like this Windows would fetch it from there, also from another computer. */
const elsewhere = icon => `<?xml version="1.0"?><libraryDescription xmlns="http://schemas.microsoft.com/windows/2009/library"><name>x</name><iconReference>${icon}</iconReference></libraryDescription>`
/** Its address is longer than 260 letters, because each Greek one takes six. */
const LONG_NAME = 'Εγκατάσταση εφαρμογής ηλεκτρονικής υπογραφής.exe'

/** Only Windows knows the logos of its programs, and only there is a file like the last one a danger. */
const programs = () => ({
  // Both come with every Windows. One of them has a logo, the other one has none.
  'logo.exe': readFileSync(path.join(windows, 'regedit.exe')),
  'plain.exe': readFileSync(path.join(windows, 'System32', 'xcopy.exe')),
  [LONG_NAME]: readFileSync(path.join(windows, 'regedit.exe')),
  'Photos.library-ms': elsewhere(path.join(windows, 'regedit.exe')),
})

const FILES = {
  ...(isWindows ? programs() : {}),
  'photo.png': png(16, 0xdc2828),
  'camera.jpg': await noted(700_000),
  'broken.jpg': 'this is no picture',
  'enormous.png': enormous(),
  'drawing.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="red"/></svg>',
  'song.mp3': song(png(16, 0x28c83c)),
  'program.dmg': udif(withNewMap(hfsPlus(macProgram(0x2850dc)))),
  'newer.dmg': udif(withNewMap(apfs([{ name: 'Try', files: macProgram(0xc828c8) }]), 'Apple_APFS')),
  'empty.dmg': udif(withNewMap(hfsPlus({ 'read me.txt': Buffer.from('nothing else') }))),
  'τραγούδι.mp3': 'a song without a cover',
  'film.mp4': 'x',
  'letter.docx': 'x',
  'invoice.pdf': 'x',
  'packed.zip': 'x',
  nothing: 'x',
}

const HELP = `
  const [base, names, folder] = args
  const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const rowOf = name => all('#downloads .glass-row').find(row => row.querySelector('.glass-title').textContent === name)
  const pictureOf = name => rowOf(name).querySelector('.file-picture').firstElementChild
  /** The name of its drawing, or the colour in the middle of its own picture. */
  const look = name => {
    const picture = pictureOf(name)
    if (picture.localName !== 'canvas') return picture.querySelector('.glass-icon').style.getPropertyValue('--icon').match(/([\\w-]+)\\.svg/)[1]
    const canvas = new OffscreenCanvas(9, 9), pen = canvas.getContext('2d')
    pen.drawImage(picture, 0, 0, 9, 9)
    return [...pen.getImageData(4, 4, 1, 1).data.slice(0, 3)].join(' ')
  }
  const load = async name => {
    const store = await Downloads.getList(Downloads.PUBLIC)
    const one = await Downloads.createDownload({ source: base + encodeURIComponent(name), target: PathUtils.join(folder, name) })
    await store.add(one)
    await one.start()
  }
`

test('the pictures of downloaded files', { timeout: 90_000 }, async t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'downloads-test-'))
  const names = Object.keys(FILES)
  const pages = Object.fromEntries(names.map(name => [`/${encodeURIComponent(name)}`, { type: name.endsWith('-ms') ? 'application/x-msdownload' : 'application/octet-stream', body: FILES[name] }]))
  const browser = await trial(t, { pages, settings: { 'browser.download.folderList': 2, 'browser.download.dir': folder } })
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code, browser.web.url, names, folder), wanted))

  await browser.hands(`${HELP} $('#open-downloads').click(); for (const name of names) await load(name); await wait(300)
    // Nothing is read before it is seen, so the window has to be large.
    $('#downloads .glass-bar').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await until(() => pictureOf('song.mp3').localName === 'canvas')`, browser.web.url, names, folder)

  if (isWindows) {
    await step('a program shows its own logo right after it has arrived', `return pictureOf('logo.exe').localName`, 'canvas')
    await step('also one with a long Greek name', `await until(() => pictureOf('${LONG_NAME}').localName === 'canvas'); return pictureOf('${LONG_NAME}').localName`, 'canvas')
    await step('nothing is fetched for a file that a website only calls a program', `await wait(300); return look('Photos.library-ms')`, 'app-window')
    await step('one without a logo gets our drawing', `await wait(300); return look('plain.exe')`, 'app-window')
  }
  await step('a photograph is its own picture', `return ['photo.png', 'camera.jpg'].map(look)`, ['220 40 40', '128 128 128'])
  await step('a song shows its cover', `return look('song.mp3')`, '40 200 60')
  await step('a disk image for a Mac shows the logo of the program in it', `await until(() => pictureOf('newer.dmg').localName === 'canvas'); return ['program.dmg', 'newer.dmg'].map(look)`, ['40 80 220', '200 40 200'])
  await step(
    'everything else has the drawing of its kind',
    `return ['empty.dmg', 'τραγούδι.mp3', 'film.mp4', 'letter.docx', 'invoice.pdf', 'packed.zip', 'nothing', 'broken.jpg', 'enormous.png', 'drawing.svg'].map(look)`,
    ['disc-3', 'music', 'film', 'file-text', 'file-text', 'archive', 'file', 'image', 'image', 'image'],
  )
  const [first, other] = isWindows ? ['logo.exe', 'plain.exe'] : ['photo.png', 'camera.jpg']
  await step(
    'a file that takes the place of another one shows its own picture',
    `const store = await Downloads.getList(Downloads.PUBLIC), target = PathUtils.join(folder, '${first}'); await IOUtils.remove(target)
     const again = await Downloads.createDownload({ source: base + '${other}', target }); await store.add(again); await again.start(); await wait(900)
     // The newest one stands on top.
     return look('${first}')`,
    isWindows ? 'app-window' : '128 128 128',
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
