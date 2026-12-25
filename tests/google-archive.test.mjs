// What Google writes about somebody's Chrome when they ask for it, as a file (google-archive.sys.mjs), and the readers for it, which
// also have to live with files that nobody meant for them.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { google, skip } from './lib/google.mjs'
import { listReader } from '../overlay/browser/components/custom/content/inside/lists.mjs'
import { filesInZip } from '../overlay/browser/components/custom/content/inside/zip.mjs'
import { googleArchive, zipOf } from './lib/google-archive.mjs'
import { ago, beside, DAY, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

/* ---- The readers alone */

const inMemory = bytes => ({ size: bytes.length, read: async (offset, length) => new Uint8Array(bytes.subarray(offset, offset + length)) })
async function contentsOf(file) {
  const parts = []
  for await (const part of await file.open()) parts.push(part)
  return Buffer.concat(parts).toString()
}

test('a zip file is read part by part, also a very large one', async () => {
  const long = 'x'.repeat(200_000)
  const files = await filesInZip(inMemory(zipOf([{ name: 'a.txt', contents: 'Hello' }, { name: 'Φάκελος/β.txt', contents: long }, { name: 'c', contents: long, isStored: true }, { name: 'far', contents: 'Far', isFar: true }])))
  assert.deepEqual(files.map(({ name, size }) => [name, size]), [['a.txt', 5], ['Φάκελος/β.txt', 200_000], ['c', 200_000], ['far', 3]])
  assert.deepEqual(await Promise.all(files.map(contentsOf)), ['Hello', long, long, 'Far'])
})

test('a zip file that is broken, or lies about itself, is refused', async () => {
  const good = zipOf([{ name: 'a.txt', contents: Array.from({ length: 600 }, (_, at) => (at * 7919) % 1009).join(' ') }])
  const changed = (at, bytes) => {
    const other = Buffer.from(good)
    Buffer.from(bytes).copy(other, at < 0 ? good.length + at : at)
    return other
  }
  const bad = {
    empty: Buffer.alloc(0),
    'no zip': Buffer.from('nothing of that kind'.repeat(50)),
    'cut off': good.subarray(0, good.length - 30),
    'a list behind the end': changed(-6, [0xff, 0xff, 0xff, 0x7f]),
    'more files than there are': changed(-12, [0xff, 0x7f]),
    'a list without lines': changed(good.indexOf('PK\x01\x02'), [0, 0, 0, 0]),
  }
  for (const [name, bytes] of Object.entries(bad)) await assert.rejects(filesInZip(inMemory(bytes)), undefined, name)
  // The list is right, but what it leads to is not.
  const [file] = await filesInZip(inMemory(changed(0, [1, 1, 1, 1])))
  await assert.rejects(contentsOf(file))
  const [spoiled] = await filesInZip(inMemory(changed(36, Array(30).fill(0xff))))
  await assert.rejects(contentsOf(spoiled))
})

test('very long lists are taken apart wherever a piece of them ends', () => {
  const things = [{ a: 'one' }, { a: 'quotes " and \\ strokes \\', b: ['[{', { c: '}]' }] }, { a: 'Ελληνικά', b: null }, { deep: [[[{ x: [] }]]] }]
  const words = JSON.stringify({ first: things, second: [], none: 5, words: 'x{[', third: [{ last: true }] }, null, 1)
  for (const size of [1, 2, 3, 7, 64, words.length]) {
    const seen = []
    const read = listReader((name, one) => seen.push([name, one]))
    for (let at = 0; at < words.length; at += size) read(words.slice(at, at + size))
    assert.deepEqual(seen, [...things.map(one => ['first', one]), ['third', { last: true }]], `in pieces of ${size}`)
  }
  assert.throws(() => listReader(() => {})('}'))
})

/* ---- In the browser */

const HELP = `
  const { bringDownloaded, follow, pagesElsewhere } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
  const archive = async (path, how) => { const { pictures, id, ...result } = await bringDownloaded(path, how); return { ...result, favourites: result.favourites.added } }
  const times = async () => Object.fromEntries(await Promise.all((await bookmarks.search({})).map(async ({ title, dateAdded }) => [title, dateAdded.getTime()])))
`
const PHONE = { id: 'phone-1', name: 'Pixel 9', pages: [{ address: 'https://open.test/', title: 'Open there', when: ago(1) }] }
const ALL = {
  favourites: {
    bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(900) }, { title: 'Recipes', added: ago(800), children: [{ title: 'Bread & butter', address: 'https://food.test/?a=1&b=2', added: ago(700) }] }],
    other: [{ title: 'Other', address: 'https://other.test/', added: ago(600) }],
    phone: [{ title: 'From the phone', address: 'https://phone.test/', added: ago(500) }],
  },
  later: [{ title: 'Read this', address: 'https://later.test/', added: ago(10) }],
  visits: [
    { address: 'https://old.test/', title: 'Long ago', time: ago(500) },
    { address: 'https://last-summer.test/', title: 'Last summer', time: ago(200) },
    { address: 'https://bread.test/', title: 'Ψωμί', time: ago(3), device: PHONE.id },
    { address: 'https://bread.test/', title: 'Ψωμί', time: ago(3, 5), device: PHONE.id, way: 'RELOAD' },
    { address: 'https://typed.test/', title: 'Typed', time: ago(2), way: 'TYPED', isNewer: true },
    { address: 'chrome://settings/', title: 'Settings', time: ago(2) },
  ],
  devices: [PHONE, { id: 'this-computer', name: 'DESKTOP', kind: 'computer', pages: [] }],
}

const world = async (t, make) => {
  const one = await beside(t, make)
  const put = (name, bytes) => {
    const where = path.join(one.downloads, name)
    writeFileSync(where, bytes)
    return where
  }
  return { ...one, put, run: (code, ...args) => one.run(HELP + code, ...args) }
}

test('favourites and history from Google come in their place, with their time and their device', { timeout: 60_000 }, async t => {
  const { browser, run, put } = await world(t)
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive(ALL, ['Takeout/Chrome/Σελιδοδείκτες.html', 'Takeout/Chrome/Ιστορικό.json', 'Takeout/Chrome/Λίστα.html']))
  const seen = await run(`const result = await archive(args[0]); return { result, kept: await kept(), visited: await visited(), times: await times(), elsewhere: (await pagesElsewhere(5)).map(({ address, name, kind }) => [address, name, kind]) }`, file)
  assert.deepEqual(seen.result.missing, [])
  assert.deepEqual([seen.result.favourites, seen.result.history], [5, { pages: 3, visits: 3, cleared: 0, from: {}, old: 1 }])
  assert.deepEqual(seen.kept, { bar: ['Mail', ['Recipes', 'Bread & butter']], other: ['Other', ['Reading list', 'Read this']], phone: ['From the phone'] })
  assert.deepEqual([seen.times.Mail, seen.times.Recipes, seen.times['Read this']], [ago(900), ago(800), ago(10)])
  const ours = seen.visited.filter(([address]) => address.startsWith('https:'))
  // What is older than a year stays there, and so do pages that were only loaded anew.
  assert.deepEqual(ours, [['https://last-summer.test/', 'Last summer', ago(200), 1], ['https://bread.test/', 'Ψωμί', ago(3), 1], ['https://typed.test/', 'Typed', ago(2), 2]])
  assert.deepEqual(seen.elsewhere, [['https://typed.test/', 'DESKTOP', 'computer'], ['https://bread.test/', 'Pixel 9', 'phone']])

  // The same file a second time, and another one with a little more in it.
  assert.deepEqual(await run(`const result = await archive(args[0]); return [result.favourites, result.history.visits]`, file), [0, 0])
  const more = put('takeout-20261225T101112Z-001.zip', googleArchive({ ...ALL, visits: [...ALL.visits, { address: 'https://more.test/', time: ago(1) }] }))
  assert.deepEqual(await run(`const result = await archive(args[0]); return [result.favourites, result.history.visits, (await whatCame()).length]`, more), [0, 1, 2])
  // What both brought stays until both are taken back.
  const back = await run(`const backs = []; for (const { id } of await whatCame()) backs.push(await takeBack(id)); return [backs.map(({ favourites, visits }) => [favourites, visits]), await kept(), await sites()]`)
  assert.deepEqual(back, [[[0, 1], [5, 3]], { bar: [], other: [], phone: [] }, []])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('what came from the Chrome of this computer is recognised in the file from Google, and the other way round', async t => {
  const { old, run, put } = await world(t, data => oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@example.test', gaia_id: '1', active_time: 2 } }))
  const { Default: maria } = old.people
  maria.favourites({ bar: ALL.favourites.bar.map(one => ({ ...one })), other: ALL.favourites.other })
  maria.visits([{ address: 'https://bread.test/', title: 'Ψωμί', time: ago(3), device: PHONE.id }, { address: 'https://typed.test/', title: 'Typed', time: ago(2) }])
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive(ALL))
  assert.deepEqual(await run(`await bring('Default', { phone: true }); const result = await archive(args[0]); return [result.favourites, result.history.visits, await kept(), await sites()]`, file), [
    2,
    1,
    { bar: ['Mail', ['Recipes', 'Bread & butter']], other: ['Other', ['Reading list', 'Read this']], phone: ['From the phone'] },
    ['last-summer', 'bread', 'typed'],
  ])
  // Chrome itself knows that the second one was opened on this computer, although Google names a device.
  assert.deepEqual(await run(`return (await pagesElsewhere(5)).map(({ address }) => address)`), ['https://bread.test/'])
  assert.deepEqual(await run(`await anew(); const { id } = await bringDownloaded(args[0]); const { favourites, history } = await bring('Default', { phone: true }); return [favourites.added, history.visits, (await sites()).length]`, file), [0, 0, 3])
})

test('what was cleared here stays away, a locked account says so, and what is no such file is refused', async t => {
  const { browser, run, put } = await world(t)
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive(ALL))
  // There has to be something from elsewhere already, or nobody would have noted it.
  const seen = await run(`
    await archive(args[0]); await PlacesUtils.history.clear(); await wait(500)
    const [{ id }] = await whatCame(); await takeBack(id)
    const again = await archive(args[0])
    const whole = await archive(args[0], { withCleared: true })
    return [again.history, whole.history, (await sites()).length]`, file)
  assert.deepEqual(seen, [{ pages: 0, visits: 0, cleared: 3, from: {}, old: 1 }, { pages: 3, visits: 3, cleared: 0, from: {}, old: 1 }, 3])

  const locked = put('takeout-20261224T111112Z-001.zip', googleArchive({ isLocked: true }))
  assert.deepEqual(await run(`const { isLocked, missing } = await archive(args[0]); return [isLocked, missing]`, locked), [true, ['phrase']])
  for (const [name, bytes] of [['takeout-20261224T121112Z-001.zip', Buffer.from('no zip at all')], ['takeout-20261224T131112Z-001.zip', zipOf([{ name: 'History.json', contents: '{"Browser History":[{"url":"https://a.test/","time_usec":17' }])]]) {
    const { favourites, history, missing } = await run(`return archive(args[0])`, put(name, bytes))
    assert.deepEqual([name, favourites, history.visits, missing], [name, 0, 0, name.includes('T12') ? ['history'] : []])
  }
  // A wrong file is told once, and does not stand there for ever.
  assert.equal(await run(`return (await whatCame()).length`), 1)
  assert.deepEqual(await complaints(browser), [])
})

test('a small program in such a file is only named, and nobody can press the message by mistake', { skip, timeout: 60_000 }, async t => {
  const { run, documents } = await world(t)
  // Any page can save a file with this name.
  const planted = googleArchive({ favourites: { bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'Gmail', address: 'javascript:alert(1)', added: ago(8) }] } })
  const file = path.join(documents, 'takeout-20261224T101112Z-001.zip')
  writeFileSync(file, planted)
  const server = await google({ takeout: () => planted })
  t.after(() => server.close())
  await run(`Services.prefs.setStringPref('custom.google.test', args[0])`, server.url)
  const seen = await run(
    `const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
     const get = async source => { const download = await Downloads.createDownload({ source, target: PathUtils.join(await Downloads.getPreferredDownloadsDirectory(), PathUtils.filename(args[0])) }); await (await Downloads.getList(Downloads.PUBLIC)).add(download); await download.start() }
     // Only one that Google gave is called that.
     await get(PathUtils.toFileURI(args[0])); await wait(900); if ($('#google-file')) return 'a stranger is believed'
     await get(args[1]); await until(() => $('#google-file .google-arrived')); const isShut = $('#google-file .glass-body').inert
     await push('Bring them', $('#google-file')); await until(() => win() && lines(win()).some(([title]) => title === 'One is not a page'))
     const first = [(await kept()).bar, lines(win()).find(([title]) => title === 'One is not a page')?.[1].includes('“Gmail”') ?? lines(win())]
     await push('Bring it too', win()); await until(async () => (await kept()).bar.length === 2)
     return { isShut, first, then: (await kept()).bar }`,
    file,
    `${server.url}files/takeout`,
  )
  assert.deepEqual(seen, { isShut: true, first: [['Mail'], true], then: ['Mail', 'Gmail'] })
})

test('of a file from which nothing came somebody hears why, and can still have it', { timeout: 60_000 }, async t => {
  const { run, put } = await world(t)
  const open = `const { bringGoogleFiles } = await import('chrome://custom/content/moving.mjs')`
  const [cleared, old, other] = [
    put('takeout-20261224T101112Z-001.zip', googleArchive({ visits: [{ address: 'https://a.test/', time: ago(3) }, { address: 'https://b.test/', time: ago(2) }] })),
    put('takeout-20261224T101112Z-002.zip', googleArchive({ visits: [{ address: 'https://a.test/', time: ago(500) }] })),
    put('takeout-20261224T101112Z-003.zip', zipOf([{ name: 'Takeout/Google Photos/album.json', contents: '{"title":"Summer"}' }])),
  ]
  await run(`await bring().catch(() => {}); await archive(args[0]); await PlacesUtils.history.clear(); await wait(500); for (const { id } of await whatCame()) await takeBack(id)`, cleared)
  const seen = await run(`${open}
    const words = []
    for (const path of args[0]) { $('#toast .glass-control')?.click(); await wait(300); bringGoogleFiles([path]); words.push(await until(said)) }
    $('#toast .glass-control')?.click(); await wait(300); bringGoogleFiles([args[0][0]]); await until(said); await push('Bring them too', $('#toast')); await until(async () => (await sites()).length === 2)
    return [words, (await sites()).sort()]`, [cleared, old, other])
  assert.deepEqual(seen, [['2 visits are from times that you cleared here', '1 visit to a page more than a year ago did not come', 'There is nothing of Chrome in this file'], ['a', 'b']])
})

test('Google makes several files of a large one: one question for all of them, also while the steps are open', { skip, timeout: 60_000 }, async t => {
  const { run } = await world(t)
  const server = await google({ one: () => googleArchive({ favourites: ALL.favourites }), two: () => googleArchive({ visits: ALL.visits, devices: ALL.devices }) })
  t.after(() => server.close())
  await run(`Services.prefs.setStringPref('custom.google.test', args[0])`, server.url)
  const seen = await run(
    `const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
     const get = async (source, name) => { const download = await Downloads.createDownload({ source, target: PathUtils.join(await Downloads.getPreferredDownloadsDirectory(), name) }); await (await Downloads.getList(Downloads.PUBLIC)).add(download); await download.start() }
     await open(); await push('From your Google accountWhat it keeps for Chrome from all of your devices, in a file from Google.', win()); await until(() => $('#google-file .moving-steps'))
     await get(args[0] + 'files/one', 'takeout-20261224T101112Z-001.zip'); await get(args[0] + 'files/two', 'takeout-20261224T101112Z-002.zip')
     const words = await until(() => { const [title, names] = lines($('#google-file'))[0] ?? []; return title?.startsWith('2 files') ? [title, names] : null })
     await push('Bring them', $('#google-file')); await until(async () => (await whatCame()).length === 2 && (await sites()).length === 3)
     return [words, (await kept()).bar, await sites()]`,
    server.url,
  )
  assert.deepEqual(seen, [['2 files from Google are here', '“takeout-20261224T101112Z-001.zip”, “takeout-20261224T101112Z-002.zip”'], ['Mail', ['Recipes', 'Bread & butter']], ['last-summer', 'bread', 'typed']])
})

test('a person is led to Google, and asked as soon as the file is here', { timeout: 60_000 }, async t => {
  const { run, put } = await world(t)
  await run(`await open(); await push('From your Google accountWhat it keeps for Chrome from all of your devices, in a file from Google.', win()); await until(() => $('#google-file .moving-steps'))`)
  assert.deepEqual(await run(`return steps($('#google-file')).map(one => one.split('.')[0].slice(0, 40))`), ["Open Google's pageSign in with your account", 'Press Next step, and then Create export', 'Wait for the email from GoogleMostly it ', 'In the email, press Download archive'].map(one => one.slice(0, 40)))
  put('takeout-20261224T101112Z-001.zip', googleArchive(ALL))
  put('holiday.zip', zipOf([{ name: 'x', contents: 'x' }]))
  const asked = await run(`await until(() => $('#google-file .set-panel')); await wait(1300); return $('#google-file .set-words').textContent`)
  assert.match(asked, /takeout-.*001\.zip” is here/)
  const seen = await run(`await push('Bring them', $('#google-file')); await until(() => win() && lines(win())[0]?.[1]?.startsWith('From the file')); return [Boolean($('#google-file')), lines(win())[0], buttons(win())]`)
  assert.equal(seen[0], false)
  assert.equal(seen[1][0], '5 favourites and 3 visits to pages came over')
  assert.ok(seen[2].includes('Take them back'))
})

test('a year of a busy person takes seconds, and can be stopped', { timeout: 60_000 }, async t => {
  const { run, put } = await world(t)
  const visits = Array.from({ length: 12_000 }, (_, at) => ({ address: `https://site${at % 400}.test/page/${at % 3000}`, title: `Page ${at}`, time: ago(0) - at * 0.02 * DAY }))
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive({ visits }))
  const [first, second, took] = await run(
    `const since = performance.now()
     const stopped = archive(args[0]); await until(() => going.work?.done > 0 && going.work.part === 'history'); going.work.stop()
     const first = await stopped
     const second = await archive(args[0])
     return [first, second, Math.round(performance.now() - since)]`,
    file,
  )
  assert.ok(first.history.visits > 0 && first.history.visits < 12_000, String(first.history.visits))
  assert.deepEqual([first.missing, second.missing, first.history.visits + second.history.visits], [['rest'], [], 12_000])
  assert.ok(took < 30_000, `${took} ms`)
})

test('visits within the same second, those of this computer, and two files one after the other', { timeout: 60_000 }, async t => {
  const { run, put } = await world(t)
  const here = (await run(`return Services.dns.myHostName`)).slice(0, 15).toUpperCase()
  const near = [0, 300, 650].map(more => ({ address: 'https://twice.test/', title: 'Twice', time: ago(4) + more, device: 'here-1' }))
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive({ visits: [...near, { address: 'https://bread.test/', time: ago(3), device: PHONE.id }], devices: [PHONE, { id: 'here-1', name: here, kind: 'computer' }] }))
  const second = put('takeout-20261224T101112Z-002.zip', googleArchive({ visits: [{ address: 'https://second.test/', time: ago(2) }] }))
  const seen = await run(`
    const [first, next] = await Promise.all([bringDownloaded(args[0]), bringDownloaded(args[1])])
    const elsewhere = (await pagesElsewhere(5)).map(({ address }) => address)
    const back = await takeBack(first.id)
    return [first.history.visits, next.history.visits, elsewhere, back.visits, await sites()]`, file, second)
  assert.deepEqual(seen, [4, 1, ['https://second.test/', 'https://bread.test/'], 4, ['second']])
})

test('a very long history is taken back piece by piece, and what the person did in between stays', { timeout: 90_000 }, async t => {
  const { run, put } = await world(t)
  // Some of them were made in the same moment, also where one piece ends and the next one begins.
  const visits = Array.from({ length: 11_000 }, (_, at) => ({ address: `https://page${at % 700}.test/${at % 3}`, title: 'Page', time: ago(40) + Math.floor(at / 4) * 5000 }))
  const file = put('takeout-20261224T101112Z-001.zip', googleArchive({ visits }))
  const mine = [100, 9_999, 10_001].map(at => visits[at].time)
  const seen = await run(`
    await PlacesUtils.history.insertMany(args[1].map((time, at) => ({ url: 'https://mine' + at + '.test/', visits: [{ date: new Date(time) }] })))
    const { id, history } = await bringDownloaded(args[0])
    const told = await whatGoes(id), back = await takeBack(id)
    return [history.visits, told.visits, back.visits, await sites(), (await visited()).filter(([url]) => url.includes('.test/')).length, (await whatCame()).length]`, file, mine)
  assert.deepEqual([seen[0] > 10_000, seen[1], seen[2]], [true, seen[0], seen[0]])
  assert.deepEqual(seen.slice(3), [['mine0', 'mine1', 'mine2'], 3, 0])
})
