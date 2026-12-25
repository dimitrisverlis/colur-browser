// A file as Google writes it when somebody asks for what their account holds: a zip with the folder of Chrome in it. Nobody's data
// is in there, only what a test makes up.
import { crc32, deflateRawSync } from 'node:zlib'

const DOS_TIME = 0x5a21_0000

/** A zip file with these files in it: { name, contents, isStored, isFar }. One that `isFar` is written as if it was larger than four
 * gigabytes. */
export function zipOf(files) {
  const parts = []
  const list = []
  let offset = 0
  for (const { name, contents, isStored = false, isFar = false } of files) {
    const [title, bytes] = [name, contents].map(one => Buffer.from(one))
    const packed = isStored ? bytes : deflateRawSync(bytes)
    const about = head => {
      head.writeUInt16LE(0x800, 2)
      head.writeUInt16LE(isStored ? 0 : 8, 4)
      head.writeUInt32LE(DOS_TIME, 6)
      head.writeUInt32LE(crc32(bytes), 10)
      return head
    }
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    about(local.subarray(4)).writeUInt16LE(45, 0)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(title.length, 26)
    parts.push(local, title, packed)

    const line = Buffer.alloc(46)
    line.writeUInt32LE(0x02014b50, 0)
    line.writeUInt16LE(45, 4)
    about(line.subarray(6)).writeUInt16LE(45, 0)
    const far = Buffer.alloc(isFar ? 28 : 0)
    if (isFar) {
      far.writeUInt16LE(1, 0)
      far.writeUInt16LE(24, 2)
      for (const [at, number] of [bytes.length, packed.length, offset].entries()) far.writeBigUInt64LE(BigInt(number), 4 + at * 8)
    }
    line.writeUInt32LE(isFar ? 0xffffffff : packed.length, 20)
    line.writeUInt32LE(isFar ? 0xffffffff : bytes.length, 24)
    line.writeUInt16LE(title.length, 28)
    line.writeUInt16LE(far.length, 30)
    line.writeUInt32LE(isFar ? 0xffffffff : offset, 42)
    list.push(line, title, far)
    offset += local.length + title.length + packed.length
  }
  const lines = Buffer.concat(list)
  const isFar = files.some(one => one.isFar)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(isFar ? 0xffff : files.length, 8)
  end.writeUInt16LE(isFar ? 0xffff : files.length, 10)
  end.writeUInt32LE(isFar ? 0xffffffff : lines.length, 12)
  end.writeUInt32LE(isFar ? 0xffffffff : offset, 16)
  const large = Buffer.alloc(isFar ? 76 : 0)
  if (isFar) {
    large.writeUInt32LE(0x06064b50, 0)
    large.writeBigUInt64LE(44n, 4)
    large.writeBigUInt64LE(BigInt(files.length), 24)
    large.writeBigUInt64LE(BigInt(files.length), 32)
    large.writeBigUInt64LE(BigInt(lines.length), 40)
    large.writeBigUInt64LE(BigInt(offset), 48)
    large.writeUInt32LE(0x07064b50, 56)
    large.writeBigUInt64LE(BigInt(offset + lines.length), 64)
    large.writeUInt32LE(1, 72)
  }
  return Buffer.concat([...parts, lines, large, end])
}

/* ---- What Google writes about Chrome, in the shape of real files from 2024 to 2026 */

const LOCKED = 'Your data is encrypted and cannot be exported'
const escape = words => words.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
/** Favourites have their time in millionths of a second since 1601, folders in thousandths since 1970. */
const since1601 = ms => (BigInt(Math.round(ms)) + 11_644_473_600_000n) * 1000n + 460n

function page(title, lines) {
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
It will be read and overwritten.
DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>${title}</TITLE>
<H1>${title}</H1>
    <DL><p>
${lines}    </DL><p>
`
}

const line = ({ title, address, added = 0, children, place }) =>
  children
    ? `        <DT><H3 ADD_DATE="${place ? 0 : added}" LAST_MODIFIED="1678738548816">${escape(title)}</H3>\n        <DL><p>\n${children.map(line).join('')}        </DL><p>\n`
    : `        <DT><A HREF="${escape(address)}" ADD_DATE="${since1601(added)}" ICON_URI="https://icon.test/a.ico">${escape(title)}</A>\n`

/** Google writes the folders that stand for a place like all others, and some of them twice. */
const favourites = ({ bar = [], other = [], phone = [] }) =>
  page(
    'Bookmarks',
    [['Bookmark Bar', []], ['Bookmark Bar', bar], ['Other Bookmarks', other], ['Other Bookmarks', []], ['Synced Bookmarks', phone]].map(([title, children]) => line({ title, children, place: true })).join(''),
  )

const later = all => page('Reading List', all.map(({ title, address, added }) => `        <DT><A HREF="${escape(address)}" ADD_DATE="${added * 1000}">${escape(title)}</A>\n`).join(''))

const visit = ({ address, title = address, time, device = 'this-computer', way = 'LINK', isNewer = false }) => ({
  favicon_url: 'https://icon.test/a.ico',
  [isNewer ? 'page_transition_qualifier' : 'page_transition']: way,
  title,
  ptoken: {},
  url: address,
  client_id: device,
  time_usec: time * 1000 + 321,
})

const SHAPES = { computer: ['DEVICE_FORM_FACTOR_DESKTOP', 'TYPE_WIN'], phone: ['DEVICE_FORM_FACTOR_PHONE', 'TYPE_PHONE'], tablet: ['DEVICE_FORM_FACTOR_TABLET', 'TYPE_TABLET'] }

const session = ({ id, name, kind = 'phone', pages = [] }) => [
  ...pages.map(({ address, title, when }, at) => ({
    tab_node_id: at,
    tab: { current_navigation_index: 1, tab_id: at + 3, pinned: false, navigation: [{ title: 'Before', virtual_url: 'https://earlier.test/', timestamp_msec: when - 9 }, { title, virtual_url: address, timestamp_msec: when }], extension_app_id: '', browser_type: 'TYPE_TABBED', last_active_time_unix_epoch_millis: when, window_id: 1, tab_visual_index: 0 },
    session_tag: id,
  })),
  { session_tag: id, header: { device_form_factor: SHAPES[kind][0], device_type: SHAPES[kind][1], client_name: name, window: [{ selected_tab_index: -1, window_id: 1, browser_type: 'TYPE_TABBED', tab: pages.map((_, at) => at + 3) }] } },
]

/** The whole file. `all` holds favourites { bar, other, phone }, pages to be read `later`, `visits` with the newest first as Google
 * has them, and `devices`. In every language the files in it are called something else, so `names` are only what a person sees. */
export function googleArchive({ favourites: kept, later: list, visits = [], devices = [], isLocked = false }, names = ['Takeout/Chrome/Bookmarks.html', 'Takeout/Chrome/History.json', 'Takeout/Chrome/ReadingList.html']) {
  const [first, second, third] = names
  const locked = isLocked ? [LOCKED] : null
  return zipOf([
    { name: 'Takeout/archive_browser.html', contents: '<!doctype html><title>Google</title>' },
    { name: 'Takeout/Chrome/Settings.json', contents: JSON.stringify({ Apps: [], Preferences: [{ name: 'x', value: '{"Browser History": [1]}' }] }) },
    ...(kept ? [{ name: first, contents: favourites(kept) }] : []),
    { name: second, contents: JSON.stringify({ 'Browser History': locked ?? visits.toSorted((a, b) => b.time - a.time).map(visit), 'Typed Url': locked ?? [], Session: locked ?? devices.flatMap(session) }, null, 2) },
    ...(list ? [{ name: third, contents: later(list) }] : []),
  ])
}
