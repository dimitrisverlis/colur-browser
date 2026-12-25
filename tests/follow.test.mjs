// Going on with another browser: what is new there comes by itself, also from the phone, for whoever wants that.
import assert from 'node:assert/strict'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { ago, beside, DAY, forgetKey, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser, WAY } from './lib/old-browser.mjs'

const MARIA = { name: 'Maria', user_name: 'maria@example.test', gaia_name: 'Maria P.', gaia_id: '1', active_time: 2 }

const PHONE = {
  id: 'phone-1',
  name: 'Pixel 9',
  pages: [
    { address: 'https://bread.test/recipe', title: 'Ψωμί', when: Date.now() - 60_000 },
    { address: 'https://news.test/today', title: 'News', when: Date.now() - 5000 },
    { address: 'https://gone.test/', title: 'Closed again', isClosed: true },
    { address: 'chrome://newtab/', title: 'New tab' },
  ],
}
const TABLET = { id: 'tablet-1', name: 'iPad', kind: 'tablet', seen: Date.now() - 3 * DAY, pages: [{ address: 'https://map.test/', title: 'Map' }] }
const LAPTOP = { id: 'laptop-1', name: 'LAPTOP', kind: 'computer', seen: Date.now() - 2 * DAY, isAlone: true }

const chrome = (fill = () => {}) => data => {
  const all = oldBrowser(data, { Default: MARIA })
  const { Default: maria } = all.people
  maria.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }] })
  maria.visits([
    { address: 'https://desk.test/', title: 'At the desk', time: ago(2) },
    { address: 'https://bread.test/recipe', title: 'Ψωμί', time: ago(1), device: PHONE.id },
  ])
  maria.devices([PHONE, TABLET, LAPTOP])
  fill(all)
  return all
}

const FOLLOW = `
  const { devicesNow, lookNow, stateOf } = ChromeUtils.importESModule('resource://custom/follow.sys.mjs')
  const { follow, pagesElsewhere, clearSince, forgetPages } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
  const { readerFor } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs')
  const elsewhere = async () => (await pagesElsewhere(10)).map(({ address, name, kind }) => [address, name, kind].join(' '))
  const theirs = Cu.getGlobalForObject(ChromeUtils.importESModule('resource://custom/follow.sys.mjs')).Date
  /** As if so much time had gone by. */
  const later = async (ms, work) => { const { now } = theirs; theirs.now = () => Reflect.apply(now, theirs, []) + ms; try { return await work() } finally { theirs.now = now } }
  const begin = async how => { await bring('Default', { phone: true, ...how }); await follow('chrome/Default', { all: true }); await lookNow() }
`
const world = async (t, fill, options) => {
  const one = await beside(t, chrome(fill), options)
  return { ...one, maria: one.old.people.Default, run: (code, ...args) => one.run(FOLLOW + code, ...args) }
}

test('the other devices, and what is open on them now', async t => {
  const { maria, run, browser } = await world(t)
  const all = () => run(`const { folder } = await person('Default'); return readerFor(await person('Default')).devicesIn(folder)`)
  const devices = async () => (await all()).devices.map(({ name, kind, pages }) => [name, kind, ...pages.map(({ title, address }) => `${title} ${address}`)])
  assert.deepEqual(await devices(), [
    ['Pixel 9', 'phone', 'News https://news.test/today', 'Ψωμί https://bread.test/recipe'],
    ['LAPTOP', 'computer'],
    ['iPad', 'tablet', 'Map https://map.test/'],
  ])
  // What is newer counts, and a phone with nothing open on it is still a phone.
  maria.devices([PHONE, TABLET, LAPTOP], [{ ...PHONE, name: 'Pixel 10', pages: [] }])
  assert.deepEqual((await devices())[0], ['Pixel 10', 'phone'])
  assert.equal((await all()).hears, true)
  // Many phones only say the number of their model. Some do not tell their pages, some were forgotten long ago, and this computer had
  // another name until yesterday.
  maria.choices({ sync: { local_device_guids_with_timestamp: [{ cache_guid: 'laptop-1', timestamp: 1 }], device_tab_visibility_hidden_sessions: { 'hidden-1': true } } })
  maria.devices([
    { ...PHONE, name: 'SM-S921B', model: 'SM-S921B', maker: 'samsung' },
    { id: 'iphone-1', name: 'iPhone', model: 'iPhone16,2', maker: 'Apple Inc.', wishes: [1, 2], seen: 5 },
    { ...PHONE, id: 'old-1', name: 'Old', seen: 4, pages: [{ address: 'https://old.test/', title: 'Old', when: Date.now() - 40 * DAY }] },
    { ...PHONE, id: 'hidden-1', name: 'Hidden', seen: 3 },
    LAPTOP,
  ])
  assert.deepEqual((await all()).devices.map(({ name, isSilent, pages }) => [name, isSilent, pages.length]), [['Samsung', false, 2], ['Hidden', false, 0], ['Old', false, 0], ['iPhone', true, 0]])
  // A phone on which Chrome was put anew, this computer under an id that nobody remembers, and an app that is no browser.
  maria.devices([
    { ...PHONE, seen: Date.now() - 1000 },
    { ...PHONE, id: 'phone-0', seen: Date.now() - 6 * DAY, pages: [{ address: 'https://before.test/', title: 'Before', when: Date.now() - 6 * DAY }] },
    { id: 'desk-0', name: 'DESKTOP', kind: 'computer', pages: [{ address: 'https://here.test/', title: 'Here too' }] },
    { id: 'app-0', name: 'iPhone', agent: 'iGSA/408.0', isAlone: true },
    { id: 'app-1', name: 'Something', version: '', isAlone: true },
    // Chrome for Android did not always say what it tells. One page was never used, and the clock is ahead.
    { id: 'phone-2', name: 'Galaxy', version: '150.0.7871.12', wishes: [1, 2], isOld: true, seen: Date.now() - 3000, pages: [{ address: 'https://ahead.test/', title: 'Ahead', when: Date.now() + DAY, used: -11644473600000 }] },
  ])
  const { devices: known } = await all()
  assert.deepEqual(known.map(({ name, isSilent, pages }) => [name, isSilent, pages.length]).sort(), [['Galaxy', false, 1], ['Pixel 9', false, 2]])
  assert.ok(known.every(({ seen, pages }) => [seen, ...pages.map(({ when }) => when)].every(time => time > Date.now() - DAY && time <= Date.now())), JSON.stringify(known))
  maria.devices([PHONE], [], { hears: false })
  assert.equal((await all()).hears, false)
  maria.remove('Sync Data/LevelDB/CURRENT')
  assert.deepEqual(await devices(), [])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('what is new comes by itself, once, and with the device from which it came', async t => {
  const { maria, run, browser } = await world(t)
  await run(`await begin()`)
  assert.deepEqual(await run(`return [await sites(), await elsewhere(), devicesNow().map(({ name, pages }) => name + ' ' + pages.length), Services.prefs.getBoolPref('custom.follow')]`), [
    ['desk'],
    ['https://bread.test/recipe Pixel 9 phone'],
    ['Pixel 9 2', 'LAPTOP 0', 'iPad 1'],
    true,
  ])

  maria.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }], phone: [{ title: 'From the phone', address: 'https://phone.test/', added: Date.now() }] })
  maria.visits([
    { address: 'https://new.test/', title: 'New', time: Date.now() - 4000 },
    { address: 'https://weather.test/', title: 'Weather', time: Date.now() - 3000, device: PHONE.id },
    { address: 'https://strange.test/', title: 'Unknown device', time: Date.now() - 2000, device: 'nobody-knows' },
    { address: 'https://frame.test/', title: 'Only a part', time: Date.now() - 1000, way: WAY.frame, device: PHONE.id },
  ])
  const seen = () => run(`await lookNow(); return [await kept(), await sites(), await elsewhere()]`)
  const first = await seen()
  assert.deepEqual(first, [
    { bar: ['Mail'], other: [], phone: ['From the phone'] },
    ['desk', 'new', 'weather', 'strange'],
    ['https://strange.test/  ', 'https://weather.test/ Pixel 9 phone', 'https://bread.test/recipe Pixel 9 phone'],
  ])
  // Nothing changed, so nothing comes, however often somebody looks.
  assert.deepEqual(await seen(), first)

  await run(`await follow('chrome/Default', { all: false }); await lookNow()`)
  maria.visits([{ address: 'https://later.test/', time: Date.now() }])
  assert.deepEqual(await run(`await lookNow(); return [await sites(), devicesNow().length, Services.prefs.prefHasUserValue('custom.follow')]`), [first[1], 0, false])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('what was cleared or deleted here does not come from elsewhere either', async t => {
  const { maria, run, browser } = await world(t)
  await run(`await begin()`)
  const late = (address, minutes) => ({ address, time: Date.now() - minutes * 60_000, device: PHONE.id })
  // A page of the phone can take a while until it reaches the other browser.
  await run(`await clearSince(Date.now() - 30 * 60_000, async () => {}); await PlacesUtils.history.insert({ url: 'https://secret.test/', visits: [{ date: new Date(Date.now() - 86400000) }] }); await PlacesUtils.history.remove('https://secret.test/'); await wait(300)`)
  maria.visits([late('https://cleared.test/', 10), late('https://before.test/', 50), late('https://secret.test/', 60)])
  await run(`await lookNow()`)
  maria.visits([{ address: 'https://secret.test/', time: Date.now() + 500, device: PHONE.id }, { address: 'https://after.test/', time: Date.now() + 500, device: PHONE.id }])
  await run(`await wait(600); await lookNow()`)
  assert.deepEqual(await run(`return (await sites()).sort()`), ['after', 'before', 'desk', 'secret'])
  // Whoever has the file cannot try which page was deleted: its marks need a key that only opens on this computer.
  const memory = readFileSync(await run(`return PathUtils.join(PathUtils.profileDir, 'moved-in.sqlite')`)).toString('latin1')
  assert.doesNotMatch(memory, /secret/)

  await run(`await PlacesUtils.history.clear(); await wait(500)`)
  maria.visits([late('https://old.test/', 5)])
  assert.deepEqual(await run(`await lookNow(); return await sites()`), [])
  // They say how many stay away, and bring them for whoever wants them after all.
  const result = await run(`await takeBack('chrome/Default'); return (await bring('Default', { phone: true })).history`)
  assert.deepEqual([result.visits, result.cleared > 5], [0, true])
  // A page that was deleted alone does not come with them, except for the time when somebody looked at it again.
  assert.deepEqual(await run(`await bring('Default', { withCleared: true }); return (await sites()).filter(one => ['old', 'cleared', 'secret'].includes(one)).sort()`), ['cleared', 'old', 'secret'])
  assert.deepEqual(await moduleComplaints(browser), [])
})

/** Asks the memory itself. */
const MEMORY = `
  const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs')
  const ask = async sentence => { const memory = await until(() => Sqlite.openConnection({ path: 'moved-in.sqlite' }).catch(() => null)); try { return (await memory.execute(sentence)).map(row => row.getResultByIndex(0)) } finally { await memory.close() } }
  const clearLast = ms => clearSince(Date.now() - ms, () => PlacesUtils.history.removeVisitsByFilter({ beginDate: new Date(Date.now() - ms), endDate: new Date() }))
`

test('what is deleted while somebody else has the memory for a moment is written down all the same', async t => {
  const { run, browser } = await world(t)
  const seen = await run(`${MEMORY}
    await begin()
    // As whoever closes it last: for a moment nobody else can open it.
    const alone = await Sqlite.openConnection({ path: 'moved-in.sqlite' })
    await alone.execute('PRAGMA journal_mode = DELETE'); await alone.execute('BEGIN EXCLUSIVE')
    const isShut = await Sqlite.openConnection({ path: 'moved-in.sqlite' }).then(one => one.close().then(() => false), error => error.result === Cr.NS_ERROR_STORAGE_BUSY)
    const looks = Promise.all([elsewhere(), whatCame()])
    await PlacesUtils.history.remove('https://bread.test/recipe'); await wait(500)
    await alone.execute('COMMIT'); await alone.close()
    const looked = (await looks).map(({ length }) => length)
    await until(async () => (await ask("SELECT COUNT(*) FROM cleared WHERE page <> ''"))[0])
    return { isShut, looked, marks: await ask("SELECT COUNT(*) FROM cleared WHERE page <> ''") }`)
  assert.deepEqual(seen, { isShut: true, looked: [0, 1], marks: [1] })
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('clearing the last hour takes its times out of the memory, and what came before that shows again', async t => {
  const many = (name, count, time) => Array.from({ length: count }, (_, at) => ({ address: `https://${name}${at}.test/`, time: time(count - at), device: PHONE.id }))
  const { run } = await world(t, ({ people: { Default: one } }) => one.visits([...many('before', 30, at => Date.now() - DAY - at * 60_000), ...many('lately', 130, at => Date.now() - at * 20_000)]))
  const seen = await run(`${MEMORY} await begin(); const first = await elsewhere()
    await clearLast(3600_000); await until(async () => (await ask('SELECT COUNT(*) FROM visits'))[0] === 32)
    const now = await elsewhere(); return [first.length, now.length, now.every(one => one.includes('before')), await ask('SELECT COUNT(*) FROM visits')]`)
  assert.deepEqual(seen, [10, 10, true, [32]])
})

test('while something is taken back, only what the person deletes counts as deleted by them', { timeout: 60_000 }, async t => {
  const { run } = await world(t, ({ people: { Default: one } }) => one.visits(Array.from({ length: 6000 }, (_, at) => ({ address: `https://many${at}.test/`, time: ago(5) + at * 1000 }))))
  const seen = await run(`${MEMORY}
    await bring()
    for (const [url, before] of [['https://just-now.test/', 60_000], ['https://by-hand.test/', 2 * 86400000]]) await PlacesUtils.history.insert({ url, visits: [{ date: new Date(Date.now() - before) }] })
    const work = takeBack('chrome/Default')
    await until(async () => (await visited()).length < 5500)
    await clearLast(3600_000); await PlacesUtils.history.remove('https://by-hand.test/')
    const isGoingOn = Boolean(going.work)
    await work; await until(async () => (await ask('SELECT COUNT(*) FROM cleared'))[0] === 2)
    const { history } = await bring()
    return { isGoingOn, marks: await ask("SELECT COUNT(*) FROM cleared WHERE page <> ''"), again: [history.visits, history.cleared] }`)
  assert.deepEqual(seen, { isGoingOn: true, marks: [1], again: [6001, 0] })
})

test('what somebody clears while earlier times are being brought back stays away all the same', { timeout: 60_000 }, async t => {
  const { run } = await world(t, ({ people: { Default: one } }) => one.visits(Array.from({ length: 6000 }, (_, at) => ({ address: `https://many${at % 300}.test/`, time: Date.now() - DAY + at * 10_000 }))))
  const seen = await run(`${MEMORY}
    await bring(); await PlacesUtils.history.clear(); await wait(500)
    const work = bring('Default', { withCleared: true })
    await until(() => going.work?.part === 'history' && going.work.done > 0)
    await clearLast(2 * 86400000); const { history } = await work
    return [(await sites()).filter(one => one.startsWith('many')).length, history.cleared > 0]`)
  assert.deepEqual(seen, [0, true])
})

test('when somebody else signs in there, nothing of theirs is even looked at', async t => {
  const { old, maria, run } = await world(t)
  await run(`await begin()`)
  old.names({ Default: { ...MARIA, gaia_name: 'Nikos', user_name: 'nikos@example.test', gaia_id: '2' } })
  maria.visits([{ address: 'https://nikos.test/', time: Date.now(), device: 'other-phone' }])
  maria.devices([{ id: 'other-phone', name: "Nikos' phone", pages: [{ address: 'https://nikos.test/', title: 'Private' }] }])
  assert.deepEqual(await run(`await lookNow(); return [await sites(), devicesNow(), stateOf('chrome/Default').isOther]`), [['desk'], [], true])
  old.names({ Default: MARIA })
  assert.deepEqual(await run(`await lookNow(); return [(await sites()).at(-1), Boolean(stateOf('chrome/Default').isOther)]`), ['nikos', false])
})

test('it looks by itself: every few minutes, and when somebody comes back to the window', async t => {
  const { maria, run, browser } = await world(t)
  await run(`await begin()`)
  const waits = await run(`return Cc['@mozilla.org/timer-manager;1'].getService(Ci.nsITimerManager).getTimers().map(({ delay }) => delay)`)
  assert.ok(waits.includes(180_000), waits.join())
  maria.visits([{ address: 'https://new.test/', time: Date.now() }])
  // Whoever goes back and forth does not make it look each time.
  assert.deepEqual(await run(`window.dispatchEvent(new Event('activate')); await wait(700); return sites()`), ['desk'])
  const seen = await run(`await later(20_000, async () => { window.dispatchEvent(new Event('activate')); await until(async () => (await sites()).length === 2) }); return sites()`)
  assert.deepEqual(seen, ['desk', 'new'])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('only what was opened on other devices, for whoever wants nothing else', async t => {
  const { maria, run } = await world(t)
  await run(`await bring('Default', { phone: true, isOnlyPhone: true })`)
  assert.deepEqual(await run(`return [(await visited()).map(([url]) => url).filter(url => url.includes('.test')), (await kept()).bar]`), [['https://bread.test/recipe'], []])
  await run(`await follow('chrome/Default', { phone: true })`)
  maria.visits([{ address: 'https://here.test/', time: Date.now() }, { address: 'https://there.test/', time: Date.now(), device: PHONE.id }])
  assert.deepEqual(await run(`await lookNow(); return [await sites(), (await kept()).bar]`), [['there'], []])
  // Whoever wants all of it later gets all of it, without anything having to change there first.
  assert.deepEqual(await run(`await follow('chrome/Default', { all: true }); await until(async () => (await sites()).length === 3); return [(await sites()).sort(), (await kept()).bar]`), [['desk', 'here', 'there'], ['Mail']])
  // With the phone turned off nothing there is looked at any more, when nothing else was wanted.
  assert.deepEqual(await run(`const { wantPhone } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); await follow('chrome/Default', { all: false, phone: true }); await wantPhone('chrome/Default', false); const [{ phone, goesOn }] = await whatCame(); return [phone, goesOn]`), [false, false])
})

test('everything and the phone alone are two wishes, and turning one off leaves the other', async t => {
  const { run } = await world(t)
  const now = async () => run(`const [one] = await whatCame(); return [one.phone, one.follow, one.followsPhone, one.goesOn]`)
  const want = code => run(`const M = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); await ${code}`)
  // Whoever has only moved in together with the phone, and tries the switch for everything, is where they were.
  await run(`await bring('Default', { phone: true })`)
  await want(`M.follow('chrome/Default', { all: true })`)
  await want(`M.follow('chrome/Default', { all: false })`)
  assert.deepEqual(await now(), [true, false, false, false])
  // Whoever has asked for the phone in its own window keeps that.
  await want(`M.follow('chrome/Default', { phone: true })`)
  await want(`M.follow('chrome/Default', { all: true })`)
  assert.deepEqual(await now(), [true, true, true, true])
  await want(`M.follow('chrome/Default', { all: false })`)
  assert.deepEqual(await now(), [true, false, true, true])
  // Without the phone nothing is left of it, but everything else goes on.
  await want(`M.wantPhone('chrome/Default', false)`)
  assert.deepEqual(await now(), [false, false, false, false])
  await want(`M.follow('chrome/Default', { all: true, phone: true })`)
  await want(`M.wantPhone('chrome/Default', false)`)
  assert.deepEqual(await now(), [false, true, false, true])
})

test('what did not come stays written beside its source when only the phone is wanted later', async t => {
  const { maria, run } = await world(t, ({ people: { Default: one } }) => {
    one.remove('Bookmarks')
    one.broken('EncryptedBookmarks2', 'locked')
  })
  assert.deepEqual(await run(`await bring(); return (await whatCame())[0].missing`), ['locked'])
  await run(`await bring('Default', { phone: true, isOnlyPhone: true }); await follow('chrome/Default', { phone: true }); await lookNow()`)
  maria.visits([{ address: 'https://there.test/', time: Date.now(), device: PHONE.id }])
  assert.deepEqual(await run(`await lookNow(); return [(await whatCame())[0].missing, (await sites()).includes('there')]`), [['locked'], true])
})

test('a history that was cut off in the middle of a change is copied once, and not at every look', { timeout: 60_000 }, async t => {
  const { maria, run } = await world(t)
  await run(`await begin()`)
  maria.visits([{ address: 'https://new.test/', time: Date.now() - 1000 }])
  // As after a power cut: the journal says that a change is going in, and nobody ends it.
  writeFileSync(path.join(maria.folder, 'History-journal'), Buffer.concat([Buffer.from([0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7]), Buffer.alloc(504)]))
  const took = await run(`await lookNow(); const since = performance.now(); await lookNow(); await lookNow(); return [await sites(), Math.round(performance.now() - since)]`)
  assert.deepEqual(took[0], ['desk', 'new'])
  assert.ok(took[1] < 4000, `${took[1]} ms`)
})

test('it says why nothing comes any more, and says it once', async t => {
  const { old, run } = await world(t)
  await run(`await begin(); window.told = []; Services.obs.addObserver(({ wrappedJSObject: { why } }) => window.told.push(why), 'custom-follow-stopped')`)
  old.names({ Default: { ...MARIA, user_name: '', gaia_id: '' } })
  assert.deepEqual(await run(`await lookNow(); await lookNow(); return window.told`), ['nobody'])
  assert.equal(await run(`return stateOf('chrome/Default').why`), 'nobody')
  old.names({ Default: MARIA })
  await run(`await lookNow()`)
  old.names({ Default: { ...MARIA, user_name: 'nikos@example.test', gaia_id: '2' } })
  assert.deepEqual(await run(`await lookNow(); await lookNow(); return window.told`), ['nobody', 'else'])
})

test('the other browser may write all the time', async t => {
  const { maria, run, browser } = await world(t)
  await run(`await begin()`)
  maria.visits([{ address: 'https://new.test/', time: Date.now() }])
  const stop = maria.busy()
  try {
    const took = await run(`const since = performance.now(); await lookNow(); return [await sites(), Math.round(performance.now() - since)]`)
    assert.deepEqual(took[0], ['desk', 'new'])
    assert.ok(took[1] < 1500, `${took[1]} ms`)
    // No copy of the whole history was taken for it.
    assert.deepEqual(await run(`return await IOUtils.getChildren(PathUtils.join(PathUtils.localProfileDir, 'moving'), { ignoreAbsent: true })`), [])
  } finally {
    stop()
  }
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('a history with the newer kind of journal is read too, although the newest stands beside it', async t => {
  const { maria, run, browser } = await world(t)
  await run(`await begin()`)
  let stop = maria.visitsBehind([{ address: 'https://beside.test/', title: 'Beside', time: Date.now() - 1000, device: PHONE.id }])
  try {
    assert.deepEqual(await run(`await lookNow(); return [await sites(), (await elsewhere())[0]]`), [['desk', 'beside'], 'https://beside.test/ Pixel 9 phone'])
    assert.deepEqual(await run(`return await IOUtils.getChildren(PathUtils.join(PathUtils.localProfileDir, 'moving'), { ignoreAbsent: true })`), [])
    // It takes a copy of everything, so that is not done every few minutes.
    stop()
    stop = maria.visitsBehind([{ address: 'https://second.test/', title: 'Second', time: Date.now() - 500 }])
    assert.deepEqual(await run(`await lookNow(); const now = await sites(); await later(21 * 60_000, lookNow); return [now, await sites()]`), [['desk', 'beside'], ['desk', 'beside', 'second']])
  } finally {
    stop()
  }
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('what a page was called long ago does not take the place of what it is called now', async t => {
  const { maria, run } = await world(t)
  await run(`await PlacesUtils.history.insert({ url: 'https://desk.test/', title: 'Called this now', visits: [{ date: new Date(Date.now() - 3600000) }] }); await begin()`)
  const title = () => run(`return (await PlacesUtils.history.fetch('https://desk.test/')).title`)
  assert.equal(await title(), 'Called this now')
  maria.visits([{ address: 'https://desk.test/', time: Date.now() - 1000 }])
  // In Chrome it has had one name all the time.
  await run(`await lookNow()`)
  assert.equal(await title(), 'At the desk')
})

test('a memory from an earlier version keeps everything', async t => {
  const { run, browser } = await world(t)
  const before = await run(`
    await bring('Default', { phone: true })
    await bookmarks.remove((await find('Mail')).guid)
    const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs')
    const memory = await Sqlite.openConnection({ path: 'moved-in.sqlite' })
    // As version 3 made it.
    for (const sentence of ['DROP INDEX visitsElsewhere', 'DROP INDEX visitsOf', 'DROP TABLE devices', 'DROP TABLE cleared', 'DROP TABLE locks', 'DROP TABLE back', 'ALTER TABLE sources DROP COLUMN follow', 'ALTER TABLE sources DROP COLUMN looked', 'ALTER TABLE visits DROP COLUMN device', 'PRAGMA user_version = 3']) await memory.execute(sentence)
    await memory.close()
    const [source] = await whatCame()
    return [source.visits, source.came]`)
  assert.deepEqual(before, [2, { favourites: 1, visits: 2 }])
  // What was deleted here still does not come again, and all of it can still be taken back.
  assert.deepEqual(await run(`await follow('chrome/Default', { all: true }); await lookNow(); const { favourites } = await bring(); return [favourites.added, favourites.gone, (await takeBack('chrome/Default')).visits, await sites()]`), [0, 1, 2, []])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('what somebody clears while it is on its way stays away', async t => {
  const { maria, run, browser } = await world(t, ({ people: { Default: one } }) => one.visits(Array.from({ length: 9000 }, (_, at) => ({ address: `https://many${at % 300}.test/page`, time: ago(5) + at * 1000 }))))
  const left = await run(`
    const work = bring('Default', { phone: true })
    await until(() => going.work?.part === 'history' && going.work.done > 0)
    await clearSince(Date.now() - 60 * 86400000, () => PlacesUtils.history.removeVisitsByFilter({ beginDate: new Date(Date.now() - 60 * 86400000), endDate: new Date() }))
    await work
    return (await visited()).filter(([url]) => url.includes('many')).length`)
  assert.equal(left, 0)
  maria.visits([{ address: 'https://many1.test/page', time: Date.now() + 500 }])
  assert.deepEqual(await run(`await wait(600); await bring('Default'); return (await visited()).filter(([url]) => url.includes('many')).length`), 1)
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('to look into a large history takes no longer than into a small one', { timeout: 60_000 }, async t => {
  const { maria, run } = await world(t)
  await run(`await begin()`)
  maria.many(150_000)
  maria.visits([{ address: 'https://new.test/', time: Date.now() - 2000 }])
  await run(`await lookNow()`)
  maria.visits([{ address: 'https://newer.test/', time: Date.now() - 1000 }])
  const [sites, took] = await run(`const since = performance.now(); await lookNow(); return [await sites(), Math.round(performance.now() - since)]`)
  assert.deepEqual(sites, ['desk', 'new', 'newer'])
  // Whoever goes through all of these pages needs seconds for it, every few minutes.
  assert.ok(took < 1200, `${took} ms`)
})

test('a favourite that is put into the folder beside it goes there here too', async t => {
  const cake = { title: 'Cake', address: 'https://cake.test/', added: ago(8) }
  const { maria, run } = await world(t, ({ people: { Default: one } }) => one.favourites({ bar: [{ title: 'Recipes', added: ago(9), children: [{ title: 'Bread', address: 'https://food.test/', added: ago(9) }] }, cake] }))
  // Chrome's sum over all of them says in which order they are, and not in which folder.
  const file = path.join(maria.folder, 'Bookmarks')
  const all = { ...JSON.parse(readFileSync(file, 'utf8')), checksum: '0123456789abcdef' }
  writeFileSync(file, JSON.stringify(all))
  await run(`await begin()`)
  const { children } = all.roots.bookmark_bar
  children[0].children.push(children.pop())
  writeFileSync(file, JSON.stringify(all))
  assert.deepEqual(await run(`await lookNow(); return (await kept()).bar`), [['Recipes', 'Bread', 'Cake']])
})

test('one file that cannot be read does not keep the others from coming', async t => {
  const { maria, run } = await world(t)
  await run(`await begin()`)
  maria.broken('AccountBookmarks')
  maria.broken('Sync Data/LevelDB/CURRENT', 'MANIFEST-999999\n')
  maria.broken('Sync Data/LevelDB/999998.log')
  maria.visits([{ address: 'https://new.test/', time: Date.now() - 2000 }, { address: 'https://weather.test/', time: Date.now() - 1000, device: PHONE.id }])
  const seen = () => run(`await lookNow(); const { isUnread } = stateOf('chrome/Default'); return [await sites(), (await whatCame())[0].missing, isUnread, devicesNow().length]`)
  // What was known of the phone before that still counts.
  assert.deepEqual(await seen(), [['desk', 'new', 'weather'], ['favourites'], true, 3])
  maria.remove('AccountBookmarks')
  maria.devices([PHONE])
  assert.deepEqual(await seen(), [['desk', 'new', 'weather'], [], false, 1])
})

test('what was opened here before somebody signed in anew is not from another device', async t => {
  const { maria, run } = await world(t)
  await run(`await begin()`)
  // Google sends back what this computer itself had told it, under the id from before that.
  maria.choices({ sync: { local_device_guids_with_timestamp: [{ cache_guid: 'before-1', timestamp: 1 }] } })
  maria.devices([PHONE, TABLET, LAPTOP, { id: 'before-2', name: 'DESKTOP', kind: 'computer', isAlone: true }])
  maria.visits(['before-1', 'before-2', 'this-computer', PHONE.id].map((device, at) => ({ address: `https://${device}.test/`, title: device, time: Date.now() - 5000 + at * 1000, device })))
  assert.deepEqual(await run(`await lookNow(); return elsewhere()`), ['https://phone-1.test/ Pixel 9 phone', 'https://bread.test/recipe Pixel 9 phone'])
  // They were noted, so this stays so when Chrome has forgotten those ids.
  maria.choices({})
  maria.devices([PHONE])
  assert.equal((await run(`await lookNow(); return elsewhere()`)).length, 2)
})

test('nobody hears that somebody else is there only because a list could not be read just then', async t => {
  const { old, run } = await world(t)
  await run(`await begin(); window.told = []; Services.obs.addObserver(({ wrappedJSObject: { why } }) => window.told.push(why), 'custom-follow-stopped')`)
  const list = path.join(old.folder, 'Local State')
  // Chrome puts a new one in the place of the old one, and in between there is none.
  renameSync(list, `${list}.old`)
  assert.deepEqual(await run(`await lookNow(); return [window.told, devicesNow().length]`), [[], 3])
  const soon = run(`await lookNow(); return [window.told, devicesNow().length]`)
  setTimeout(renameSync, 60, `${list}.old`, list)
  assert.deepEqual(await soon, [[], 3])
})

test('windows only hear of the other devices when something is different there', async t => {
  const { maria, run } = await world(t)
  await run(`await begin(); window.told = 0; Services.obs.addObserver((_subject, _topic, what) => what === 'devices' && window.told++, 'custom-moved-in')`)
  // Each page that somebody opens on this computer is written into the same place.
  maria.devices([PHONE, TABLET, LAPTOP], [LAPTOP])
  assert.equal(await run(`await lookNow(); return window.told`), 0)
  maria.devices([PHONE, TABLET, LAPTOP], [{ ...PHONE, pages: PHONE.pages.slice(1) }])
  assert.equal(await run(`await lookNow(); return window.told`), 1)
  // Whoever takes everything back sees nothing of the phone any more.
  assert.deepEqual(await run(`await takeBack('chrome/Default'); await until(() => !devicesNow().length); return [devicesNow().length, window.told > 1]`), [0, true])
})

test('when Windows has lost the key, what was deleted here still does not come again', async t => {
  const { maria, run, browser, key } = await world(t)
  await run(`await begin(); await PlacesUtils.history.insert({ url: 'https://secret.test/', visits: [{ date: new Date(Date.now() - 86400000) }] }); await PlacesUtils.history.remove('https://secret.test/'); await wait(300)`)
  await forgetKey(browser, key)
  maria.visits([{ address: 'https://secret.test/', time: Date.now() - 3_600_000, device: PHONE.id }])
  assert.deepEqual(await run(`await lookNow(); return sites()`), ['desk'])
  // Nobody can say any more which page it was. So all from that time stay away, until somebody wants them.
  await run(`await PlacesUtils.history.insert({ url: 'https://other.test/', visits: [{ date: new Date() }] }); await PlacesUtils.history.remove('https://other.test/'); await wait(300)`)
  maria.visits([{ address: 'https://earlier.test/', time: Date.now() - 7_200_000, device: PHONE.id }])
  const result = await run(`return (await bring()).history`)
  assert.deepEqual([result.visits, result.cleared], [0, 1])
  maria.visits([{ address: 'https://after.test/', time: Date.now() + 500, device: PHONE.id }])
  assert.deepEqual(await run(`await wait(600); await lookNow(); return sites()`), ['desk', 'after'])
})
