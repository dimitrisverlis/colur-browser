// The same favourites here and in Chrome on the same computer, with the real extension in a Chrome of our own.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test as usual } from 'node:test'
import { otherChrome } from './lib/bridge.mjs'
import { launch } from './lib/browser.mjs'
import { oldBrowser } from './lib/old-browser.mjs'

/** Only Windows has the program that stands between the two browsers. What we make for tests can do without it. */
const test = process.platform === 'win32' || process.env.BUILD === 'quick' ? usual : usual.skip

const HELP = `
  const Bridge = ChromeUtils.importESModule('resource://custom/bridge.sys.mjs')
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const { everythingKept } = ChromeUtils.importESModule('resource://custom/kept.sys.mjs')
  const { bookmarks } = PlacesUtils
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (test, ms = 12000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const $ = name => document.querySelector(name)
  const win = () => $('#bridge')
  const press = async (words, part = win) => { const find = () => [...part().querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && one.textContent === words); const one = await until(find); if (!one) throw new Error('No button: ' + words + ' among ' + [...part().querySelectorAll('button')].map(each => each.textContent).join(' | ')); one.click(); await wait(100) }
  const ROOTS = { bar: 'toolbarGuid', other: 'unfiledGuid', phone: 'mobileGuid' }
  const lines = async () => { const all = await everythingKept(); const walk = (one, way) => one.children.flatMap(each => (each.isFolder ? [way + each.title + '/', ...walk(each, way + each.title + '/')] : [way + each.title + ' <' + each.address + '>'])); return Object.entries(ROOTS).flatMap(([name, root]) => walk(all.get(bookmarks[root]), name + '/')).sort() }
  const find = async title => [...(await everythingKept()).values()].find(one => one.title === title)?.guid
  const add = (root, ...children) => bookmarks.insertTree({ guid: bookmarks[ROOTS[root]] ?? root, children: children.map(({ title, address, children: inside }) => ({ title, ...(address ? { url: address } : { type: bookmarks.TYPE_FOLDER, children: (inside ?? []).map(one => ({ title: one.title, url: one.address })) }) })) })
`
const page = (title, address = `https://${title.toLowerCase().replaceAll(' ', '-')}.test/`) => ({ title, address })

/** A browser with these favourites, and a Chrome beside it. `begin` goes the whole way, up to the moment in which both are the same. */
async function both(t, { here = '', chrome = {}, profile, settings: more = {} } = {}) {
  const boxes = mkdtempSync(path.join(os.tmpdir(), 'bridge-'))
  const settings = { 'custom.guide.done': true, 'intl.locale.requested': 'en-US', 'custom.bridge.test': boxes, ...more }
  const start = more => launch({ settings, ...more })
  let browser = await start({ profile })
  t.after(async () => {
    await browser.close()
    rmSync(boxes, { recursive: true, force: true })
  })
  const run = (code, ...args) => browser.chrome(HELP + code, ...args)
  await run(here)
  const other = otherChrome(boxes, chrome)
  const extension = other.extension()
  const box = () => path.join(boxes, readdirSync(boxes).find(name => existsSync(path.join(boxes, name, 'box.json'))) ?? '')
  const ours = () => run(`return lines()`)
  /** Both sides look for letters until nothing changes any more. */
  async function settle() {
    for (let n = 0; n < 8; n++) {
      await extension.look()
      const isQuiet = await run(`await Bridge.look(); await wait(150); const { waits } = await Bridge.bridgeState(); return !waits`)
      if (isQuiet && !existsSync(path.join(box(), 'in.json')) && n) break
    }
  }
  /** Something is changed here, and the browser notices that a little later. */
  const change = (code, ...args) => run(`${code}; await wait(2600)`, ...args)
  return {
    boxes,
    box,
    run,
    other,
    extension,
    ours,
    settle,
    change,
    async begin() {
      await run(`await Bridge.turnOn()`)
      await extension.begin()
      await run(`await Bridge.look(); await Bridge.join()`)
      await settle()
    },
    /** This browser is closed and opened again. `meanwhile` gets the folder of its person. */
    async again(meanwhile = async () => {}) {
      const { profile: folder } = browser
      await browser.quit()
      await browser.exited
      await meanwhile(folder)
      browser = await start({ profile: folder })
    },
  }
}

const HERE = `await add('bar', { title: 'Bread', address: 'https://bread.test/' }, { title: 'Milk', address: 'https://milk.test/' }, { title: 'Recipes', children: [{ title: 'Cake', address: 'https://cake.test/' }, { title: 'Small program', address: 'javascript:void(0)' }] })`
const THERE = {
  bar: [page('Milk'), { title: 'Recipes', children: [page('Soup')] }, { title: 'News', children: [page('Paper')] }, { title: 'Settings', address: 'chrome://settings/' }],
  other: [page('Boats')],
  phone: [page('From the phone')],
}

test('from the window for the phone up to the moment in which both have the same favourites', { timeout: 120_000 }, async t => {
  const { run, other, extension, ours, settle, box } = await both(t, { here: HERE, chrome: THERE })
  // Nothing of it is there before somebody has asked for it.
  assert.equal(await run(`return [Bridge.isOn(), (await Bridge.bridgeState()).kind].join()`), 'false,off')
  await run(`openPreferences; const { openPhone } = await import('chrome://custom/content/phone.mjs'); openPhone(); const row = () => [...document.querySelectorAll('#phone .set-row')].find(one => one.textContent.includes('The same favourites in Chrome too')); (await until(row)).querySelector('button').click(); await until(() => win()?.querySelector('.moving button'))`)
  assert.equal(await run(`return win().querySelectorAll('.moving-facts li').length`), 4)
  // Whoever holds Enter down has not read it yet, so a button hears the keyboard only after a second.
  await run(`await wait(1100); await press('Yes, keep them the same'); await until(() => win().querySelector('.moving-steps'))`)
  assert.equal(await run(`return win().querySelector('header h3').textContent`), 'Add the extension to Chrome')

  // In Chrome somebody says yes too, and only then does this browser know what is there.
  await extension.begin()
  assert.equal(extension.known('isJoined') ?? false, false)
  const seen = await run(`const rows = () => [...win().querySelectorAll('.bridge-count')].map(one => one.textContent); await until(() => rows().length); return [win().querySelector('header h3').textContent, ...rows()]`)
  assert.deepEqual(seen, ['Shall we put the favourites together?', '4', '2', '1'])
  // Chrome has brought this about, so for a moment nothing can be pressed there, and no button has the keyboard.
  assert.equal(await run(`return document.activeElement === win() || !win().querySelector('.moving').contains(document.activeElement)`), true)
  // Nothing has changed until now, on neither side.
  const [mine, theirs] = [await ours(), other.lines()]
  await extension.look()
  assert.deepEqual([(await ours()).length, other.lines()], [mine.length, theirs])

  await run(`await wait(2500); await press('Yes, put them together')`)
  await settle()
  const all = ['bar/Bread <https://bread.test/>', 'bar/Milk <https://milk.test/>', 'bar/News/', 'bar/News/Paper <https://paper.test/>', 'bar/Recipes/', 'bar/Recipes/Cake <https://cake.test/>', 'bar/Recipes/Soup <https://soup.test/>', 'other/Boats <https://boats.test/>', 'phone/From the phone <https://from-the-phone.test/>']
  // What opens nothing on the other side stays where it is.
  assert.deepEqual(await ours(), [...all, 'bar/Recipes/Small program <javascript:void(0)>'].sort())
  assert.deepEqual(other.lines(), [...all, 'bar/Settings <chrome://settings/>'].sort())
  assert.equal(await run(`return win().querySelector('header h3').textContent`), 'The same here and in Chrome')
  await extension.look()
  assert.equal(extension.known('isJoined'), true)
  // Letters do not lie around once they have been read.
  assert.deepEqual(readdirSync(box()).sort(), ['box.json', 'owner.json', 'seen'])
})

test('what changes on one side changes on the other one too', { timeout: 120_000 }, async t => {
  const { other, extension, ours, settle, change, begin, again } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  const { bookmarks } = other

  // There: another name, another place, a new one, and one that goes.
  await bookmarks.update(other.find('Bread'), { title: 'Fresh bread' })
  await bookmarks.move(other.find('Boats'), { parentId: other.find('Recipes') })
  await bookmarks.create({ parentId: other.find('News'), title: 'Weather', url: 'https://weather.test/' })
  await bookmarks.remove(other.find('Milk'))
  await settle()
  const now = await ours()
  assert.ok(now.includes('bar/Fresh bread <https://bread.test/>') && now.includes('bar/Recipes/Boats <https://boats.test/>') && now.includes('bar/News/Weather <https://weather.test/>'))
  assert.ok(!now.some(line => line.includes('Milk')))

  // Here the same.
  await change(`await bookmarks.update({ guid: await find('Paper'), title: 'The paper' }); await bookmarks.update({ guid: await find('Soup'), parentGuid: bookmarks.unfiledGuid, index: -1 }); await add('bar', { title: 'Trips', children: [{ title: 'Crete', address: 'https://crete.test/' }] }); await bookmarks.remove(await find('Weather')); await bookmarks.remove(await find('From the phone'))`)
  await settle()
  const there = other.lines()
  assert.ok(there.includes('bar/News/The paper <https://paper.test/>') && there.includes('other/Soup <https://soup.test/>') && there.includes('bar/Trips/Crete <https://crete.test/>'))
  assert.ok(!there.some(line => /Weather|From the phone/.test(line)))
  const shared = list => list.filter(line => !/Small program|Settings/.test(line))
  assert.deepEqual(shared(await ours()), shared(there))

  // A browser that was closed meanwhile catches up, and so does the other one.
  await bookmarks.create({ parentId: other.find('Trips'), title: 'Athens', url: 'https://athens.test/' })
  await again()
  await extension.look()
  await change(`await until(() => Bridge.isOn()); await add('bar', { title: 'Later', address: 'https://later.test/' })`)
  await settle()
  assert.ok((await ours()).includes('bar/Trips/Athens <https://athens.test/>'))
  assert.ok(other.lines().includes('bar/Later <https://later.test/>'))
  assert.deepEqual(shared(await ours()), shared(other.lines()))
})

test('whoever deletes something and presses «Undo» still has it, also when Chrome was told already', { timeout: 120_000 }, async t => {
  const { run, extension, other, ours, settle, change, begin } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  const [mine, theirs] = [await ours(), other.lines()]
  const TAKE_OUT = `const { takeOut } = ChromeUtils.importESModule('resource://custom/kept.sys.mjs'); window.takeBack = await takeOut([await find(args[0])])`
  for (const title of ['Bread', 'Recipes']) {
    await change(TAKE_OUT, title)
    await run(`await window.takeBack()`)
    await settle()
    await run(`await wait(2600)`)
    await settle()
    assert.deepEqual([await ours(), other.lines()], [mine, theirs], title)
  }
  // Somebody has changed it there meanwhile, so it was here again already.
  await change(TAKE_OUT, 'Boats')
  await other.bookmarks.update(other.find('Boats'), { title: 'Ships' })
  await settle()
  await run(`await window.takeBack()`)
  await extension.look()
  await settle()
  for (const lines of [await ours(), other.lines()]) assert.deepEqual(lines.filter(line => /Boats|Ships/.test(line)), ['other/Ships <https://boats.test/>'])
})

test('what happens in Chrome while this browser is closed counts, whatever it was doing just then', { timeout: 150_000 }, async t => {
  const { other, extension, ours, settle, change, begin, again } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  const { bookmarks } = other
  // It was kept here a moment ago. Chrome has it, and on the phone it goes into a folder before anybody here hears of that.
  await change(`await add('bar', { title: 'Kept', address: 'https://kept.test/' })`)
  await again(async () => {
    await extension.look()
    await bookmarks.move(other.find('Kept'), { parentId: other.find('News') })
    await bookmarks.update(other.find('Kept'), { title: 'Kept for later' })
    await extension.look()
  })
  await settle()
  assert.ok((await ours()).includes('bar/News/Kept for later <https://kept.test/>'))

  // Chrome is ended right after it has done a letter, before it has written that down. Then something else gets the same number.
  await change(`await add('bar', { title: 'Second', address: 'https://second.test/' }); await bookmarks.update({ guid: await find('Paper'), title: 'The paper' })`)
  await extension.end(() => extension.look(), () => other.lines().includes('bar/News/The paper <https://paper.test/>'))
  assert.ok(!other.lines().some(line => line.includes('Second')))
  await bookmarks.create({ parentId: other.find('News'), title: 'From the phone again', url: 'https://again.test/' })
  await settle()
  await settle()
  const shared = list => list.filter(line => !/Small program|Settings/.test(line))
  assert.deepEqual(shared(await ours()), shared(other.lines()))
  assert.equal(['bar/Second <https://second.test/>', 'bar/News/The paper <https://paper.test/>', 'bar/News/From the phone again <https://again.test/>'].filter(line => other.lines().includes(line)).length, 3)

  // It was closed for a while, and just after it is opened what came from the phone is still on its way. This browser has it already, out of
  // the archive from Google. So for a moment nothing is made there.
  await change(`await add('phone', { title: 'New on the phone', address: 'https://new.test/' })`)
  extension.reopen()
  await extension.look()
  assert.equal(other.find('New on the phone'), undefined)
  await bookmarks.create({ parentId: (await bookmarks.getTree())[0].children[2].id, title: 'New on the phone', url: 'https://new.test/' })
  await settle()
  await settle()
  for (const lines of [await ours(), other.lines()]) assert.equal(lines.filter(line => line.includes('New on the phone')).length, 1)
})

test('one of the two comes back from an older copy, and nothing counts as deleted', { timeout: 240_000 }, async t => {
  const { run, box, other, extension, ours, settle, change, begin, again } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  const shared = list => list.filter(line => !/Small program|Settings/.test(line))
  const kept = mkdtempSync(path.join(os.tmpdir(), 'copy-'))
  t.after(() => rmSync(kept, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  await run(`const { PlacesBackups } = ChromeUtils.importESModule('resource://gre/modules/PlacesBackups.sys.mjs'); await PlacesBackups.create(5, true)`)
  await again(async folder => cpSync(folder, kept, { recursive: true }))
  const back = other.copy(extension)

  const later = async word => {
    for (const each of ['One', 'Two']) await change(`await add('bar', { title: args[0], address: 'https://' + args[0].toLowerCase() + '.test/' })`, `${each}${word}`), await settle()
    await other.bookmarks.update(other.find('https://boats.test/'), { title: `Boats ${word}` })
    await settle()
    assert.ok((await ours()).includes(`other/Boats ${word} <https://boats.test/>`))
  }
  const isAll = async word => {
    assert.deepEqual(shared(await ours()), shared(other.lines()))
    for (const line of [`bar/One${word} <https://one${word}.test/>`, `bar/Two${word} <https://two${word}.test/>`, `other/Boats ${word} <https://boats.test/>`]) assert.ok(other.lines().includes(line), line)
  }

  // The whole folder of this browser is from yesterday. It asks for a letter by itself, also when nothing changes on either side.
  const fromYesterday = async folder => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    cpSync(kept, folder, { recursive: true })
  }
  await later('a')
  await again(fromYesterday)
  await run(`await until(() => Bridge.isOn()); await wait(1000)`)
  await settle()
  await isAll('a')
  // What somebody changes here before the first letter comes counts too.
  await again(fromYesterday)
  await change(`await until(() => Bridge.isOn()); await bookmarks.update({ guid: await find('Bread'), title: 'Fresh bread' })`)
  await settle()
  await isAll('a')
  assert.ok(other.lines().includes('bar/Fresh bread <https://bread.test/>'))
  // With exactly one letter since that copy the next one gets the same number, and it is another one all the same.
  const older = mkdtempSync(path.join(os.tmpdir(), 'copy-'))
  t.after(() => rmSync(older, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  await again(async folder => cpSync(folder, older, { recursive: true }))
  await change(`await until(() => Bridge.isOn()); await add('bar', { title: 'Single', address: 'https://single.test/' })`)
  await settle()
  // Chrome says once more by itself how it is there, a moment after its last change.
  await run(`await wait(1800)`)
  await settle()
  await again(async folder => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    cpSync(older, folder, { recursive: true })
  })
  await change(`await until(() => Bridge.isOn()); await bookmarks.update({ guid: await find('Fresh bread'), title: 'Dark bread' })`)
  // It is written before anything has come from there.
  assert.ok(await run(`return until(() => IOUtils.exists(args[0]))`, path.join(box(), 'out.json')))
  await settle()
  await settle()
  await isAll('a')
  for (const line of ['bar/Dark bread <https://bread.test/>', 'bar/Single <https://single.test/>']) assert.ok(other.lines().includes(line), line)

  // The whole folder of Chrome is.
  await later('b')
  back()
  await settle()
  await isAll('b')
  await other.bookmarks.update(other.find('Paper'), { title: 'The paper' })
  await settle()
  await isAll('a').catch(({ message }) => assert.match(message, /Boats a/))
  assert.ok((await ours()).includes('bar/News/The paper <https://paper.test/>') && other.lines().includes('bar/Dark bread <https://bread.test/>'))

  // The same when nothing has gone there from here since: only Chrome knows then that it was more once.
  const again2 = other.copy(extension)
  for (const title of ['Oned', 'Twod']) await other.bookmarks.create({ parentId: other.find('News'), title, url: `https://${title.toLowerCase()}.test/` })
  await settle()
  assert.ok((await ours()).includes('bar/News/Oned <https://oned.test/>'))
  again2()
  await settle()
  await settle()
  assert.deepEqual(shared(await ours()), shared(other.lines()))
  for (const title of ['Oned', 'Twod']) assert.ok(other.lines().includes(`bar/News/${title} <https://${title.toLowerCase()}.test/>`), title)

  // Only the file with the favourites was lost here, and the engine fills a new one from its last copy.
  await later('c')
  await again(async folder => {
    for (const end of ['-wal', '-shm']) rmSync(path.join(folder, `places.sqlite${end}`), { force: true })
    writeFileSync(path.join(folder, 'places.sqlite'), 'This is no file with favourites. '.repeat(3000))
  })
  await run(`await until(async () => (await lines()).length > 5); await wait(500)`)
  await settle()
  await run(`await wait(2600)`)
  await settle()
  await isAll('c')
})

test('when very many are gone at once nothing follows before somebody has said so', { timeout: 120_000 }, async t => {
  const many = Array.from({ length: 30 }, (_, n) => page(`Page ${n}`))
  const { run, other, ours, settle, begin, change } = await both(t, { chrome: { bar: [{ title: 'Many', children: many }, page('Bread')], other: [] } })
  await begin()
  assert.equal((await ours()).length, 32)
  await other.bookmarks.removeTree(other.find('Many'))
  await settle()
  assert.equal((await ours()).length, 32)
  assert.deepEqual(await run(`return (await Bridge.bridgeState()).held`), { here: 0, there: 30 })
  // Whoever opens the window reads what happened, and what comes meanwhile still goes over.
  const said = await run(`const { openBridge } = await import('chrome://custom/content/bridge.mjs'); openBridge(); return until(() => [...win().querySelectorAll('.set-about strong')].map(one => one.textContent).find(one => one.includes('30')))`)
  assert.equal(said, '30 favourites were deleted in Chrome')
  await change(`await add('bar', { title: 'New', address: 'https://new.test/' })`)
  await settle()
  assert.ok(other.lines().includes('bar/New <https://new.test/>'))
  await run(`await wait(1100); await press('Bring them back')`)
  await settle()
  assert.equal(other.lines().filter(line => line.startsWith('bar/Many/Page')).length, 30)

  // The other way round, and this time they shall go. Chrome has not taken another change yet, so the answer waits for that.
  await change(`await bookmarks.remove(await find('Many')); await bookmarks.update({ guid: await find('Bread'), title: 'Fresh bread' })`)
  await run(`await until(() => [...win().querySelectorAll('strong')].some(one => one.textContent === '30 favourites were deleted here')); await wait(1100); await press('Delete them'); await until(() => win().textContent.includes('This happens as soon as Chrome answers.'))`)
  assert.equal(other.lines().filter(line => line.startsWith('bar/Many/Page')).length, 30)
  await settle()
  assert.deepEqual(other.lines(), ['bar/Fresh bread <https://bread.test/>', 'bar/New <https://new.test/>'])
})

test('whoever deletes everything in Chrome is asked about that, and not about another account', { timeout: 90_000 }, async t => {
  const few = [page('One'), page('Two'), page('Three'), page('Four')]
  const { run, other, ours, settle, begin } = await both(t, { chrome: { bar: [...few, { title: 'Settings', address: 'chrome://settings/' }], other: [], isSignedIn: false } })
  await begin()
  for (const { title } of few) await other.bookmarks.remove(other.find(title))
  await settle()
  const { kind, held } = await run(`return Bridge.bridgeState()`)
  assert.deepEqual([kind, held.there, (await ours()).length], ['on', 4, 4])
})

test('a letter that could not be written is written a little later', { timeout: 90_000 }, async t => {
  const { run, box, other, settle, change, begin } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  // Another program can hold such a file, and for longer than anybody waits for it.
  const held = path.join(box(), 'out.json.tmp')
  mkdirSync(held)
  await change(`await add('bar', { title: 'Kept', address: 'https://kept.test/' }); await wait(3000)`)
  assert.ok(!existsSync(path.join(box(), 'out.json')))
  rmSync(held, { recursive: true })
  await run(`await until(() => IOUtils.exists(args[0]))`, path.join(box(), 'out.json'))
  await settle()
  assert.ok(other.lines().includes('bar/Kept <https://kept.test/>'))
})

test('the question about a few stays too, however many there are by then', { timeout: 90_000 }, async t => {
  const few = [page('One'), page('Two'), page('Three'), page('Four')]
  const { run, other, ours, settle, begin, change } = await both(t, { chrome: { bar: few, other: [] } })
  await begin()
  for (const { title } of few) await other.bookmarks.remove(other.find(title))
  await other.bookmarks.create({ parentId: (await other.bookmarks.getTree())[0].children[0].id, title: 'New there', url: 'https://new-there.test/' })
  await settle()
  await run(`await wait(2600)`)
  await change(`await add('bar', { title: 'New here', address: 'https://new-here.test/' })`)
  await settle()
  assert.deepEqual([(await ours()).length, await run(`return (await Bridge.bridgeState()).held.there`)], [6, 4])
  // Three of them are put back there by hand. Then the question is only about the last one.
  for (const { title, address } of few.slice(1)) await other.bookmarks.create({ parentId: (await other.bookmarks.getTree())[0].children[0].id, title, url: address })
  await settle()
  const said = await run(`const { openBridge } = await import('chrome://custom/content/bridge.mjs'); openBridge(); await until(() => win().querySelector('.danger')); await wait(1200); const [title] = [...win().querySelectorAll('.set-about strong')].map(one => one.textContent); await press('Delete it'); return title`)
  assert.equal(said, 'One favourite was deleted in Chrome')
  await settle()
  assert.deepEqual([(await ours()).length, (await ours()).some(line => line.includes('One')), other.lines().length], [5, false, 5])
})

test('whoever signs out of Chrome loses nothing here, and another account is asked about first', { timeout: 120_000 }, async t => {
  const { run, other, ours, settle, change, begin } = await both(t, { here: HERE, chrome: THERE })
  await begin()
  const before = await ours()
  const signInAgain = other.signOut()
  await settle()
  assert.deepEqual(await ours(), before)
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'other')
  signInAgain()
  await settle()
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'on')
  assert.deepEqual(await ours(), before)
  // All numbers there can be other ones by then.
  other.renumber()
  await settle()
  assert.deepEqual(await ours(), before)
  const old = other.inFile()

  // Something was just kept here, and Chrome has not taken it yet. Then somebody else signs in there, who also has one of these pages.
  // Nothing of theirs comes, nothing goes, and what was kept is not for them.
  await change(`await add('bar', { title: 'Mine', address: 'https://mine.test/' })`)
  const mine = await ours()
  other.signIn({ bar: [page('Hers'), page('Milk')], other: [] })
  const hers = other.lines()
  await settle()
  await run(`await wait(2600)`)
  await settle()
  assert.deepEqual([await ours(), other.lines()], [mine, hers])
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'other')
  // The person comes back, and it goes on by itself, with what was kept meanwhile.
  other.signIn(old)
  await settle()
  await settle()
  assert.deepEqual([await ours(), await run(`return (await Bridge.bridgeState()).kind`)], [mine, 'on'])
  assert.ok(other.lines().includes('bar/Mine <https://mine.test/>'))
  // It is the same when Chrome was closed in between, and its places have the same numbers as before.
  await change(`await add('bar', { title: 'Mine too', address: 'https://mine-too.test/' })`)
  const all = await ours()
  const numbers = async () => (await other.bookmarks.getTree())[0].children.map(({ id }) => id)
  const his = await numbers()
  other.signIn({ bar: [page('Hers'), page('Milk')], other: [], phone: [] }, { isAsBefore: his[0] })
  assert.deepEqual(await numbers(), his)
  await settle()
  await settle()
  assert.deepEqual([await ours(), other.lines(), await run(`return (await Bridge.bridgeState()).kind`)], [all, hers, 'other'])
  // Whoever says yes to the others has both, and nothing is deleted.
  await run(`await Bridge.join()`)
  await settle()
  const now = await ours()
  assert.deepEqual(mine.filter(line => !now.includes(line)), [])
  assert.ok(now.includes('bar/Hers <https://hers.test/>') && other.lines().includes('bar/Bread <https://bread.test/>'))
})

test('what is taken back here stays in Chrome, and so does everything when somebody ends it', { timeout: 120_000 }, async t => {
  const { run, other, extension, ours, settle, begin, boxes } = await both(t, { here: HERE, chrome: THERE })
  // Before that somebody has brought a file with others.
  const FILE = `const M = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); const { favouritesInFile } = ChromeUtils.importESModule('resource://custom/favourites-file.sys.mjs'); const words = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>' + Array.from({ length: 12 }, (_, n) => '<DT><A HREF="https://file' + n + '.test/" ADD_DATE="17000000' + (10 + n) + '">File ' + n + '</A>').join('') + '</DL><p>'; const bring = async () => { const { pictures, ...result } = await M.bringFile('old.html', favouritesInFile(words)); await pictures; return result }`
  const { id, favourites } = await run(`${FILE}; return bring()`)
  assert.equal(favourites.added, 12)
  await begin()
  assert.equal(other.lines().filter(line => line.includes('/File ')).length, 12)
  // Those that came over the bridge belong to no file, also when one has them too.
  const same = await run(`${FILE}; const { pictures, ...result } = await M.bringFile('other.html', favouritesInFile('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="https://boats.test/" ADD_DATE="' + args[0] + '">Boats</A><DT><A HREF="https://only.test/" ADD_DATE="1700000099">Only there</A></DL><p>')); await pictures; return [result.favourites.added, await M.whatGoes(result.id)]`, Math.floor(other.inFile().other[0].added / 1000))
  assert.deepEqual(same, [1, { favourites: 1, changed: 0, shared: 1, visits: 0, isTouched: true }])
  await settle()
  // Nothing of it goes when there is nothing to take back, and then it goes on.
  await run(`await M.takeBack('anywhere')`.replace('M.', `ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs').`))
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'on')
  const there = other.lines()
  // A copy of both sides from before is kept, and any browser can read it.
  const files = await run(`const [folder] = await IOUtils.getChildren(PathUtils.join(PathUtils.profileDir, 'favourites-before')); return Promise.all((await IOUtils.getChildren(folder)).toSorted().map(async one => [PathUtils.filename(one), await IOUtils.readUTF8(one)]))`)
  assert.equal(files.length, 2)
  const [, chrome] = files.find(([name]) => name === 'Google Chrome.html')
  assert.match(chrome, /<H3 PERSONAL_TOOLBAR_FOLDER="true">[\s\S]*<A HREF="https:\/\/milk\.test\/" ADD_DATE="\d{10}">Milk<\/A>/)
  assert.doesNotMatch(chrome, /Bread/)
  const taken = await run(`${FILE}; const goes = await M.whatGoes(args[0]); const { favourites } = await M.takeBack(args[0]); return [goes.favourites, goes.shared, goes.isTouched, favourites, (await lines()).filter(line => line.includes('/File ')).length]`, id)
  assert.deepEqual(taken, [12, 0, true, 12, 0])
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'off')
  // All of it can come again.
  assert.equal((await run(`${FILE}; return bring()`)).favourites.added, 12)
  await run(`await bookmarks.remove(await find('Recipes'))`)
  await extension.look()
  await extension.look()
  assert.deepEqual(other.lines(), there)
  assert.equal(extension.known('box'), '')
  assert.ok(!existsSync(boxes) || !readdirSync(boxes).length)
  assert.ok((await ours()).length > 3)
})

test('whoever also brings what is new from the file of that Chrome has nothing twice', { timeout: 120_000 }, async t => {
  const data = mkdtempSync(path.join(os.tmpdir(), 'elsewhere-'))
  t.after(() => rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  const old = oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@mail.test', gaia_id: '1', active_time: 2 } })
  const { run, other, ours, settle, change, begin } = await both(t, { chrome: THERE, settings: { 'custom.elsewhere.test': data } })
  const BRING = `const { bringFrom } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); const { peopleElsewhere } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs'); const bring = async () => { const { pictures, ...result } = await bringFrom((await peopleElsewhere())[0]); await pictures; return result.favourites.added }`
  const bring = () => (old.people.Default.favourites(other.inFile()), run(`${BRING}; return bring()`))
  // Everything came from the file before, and something was changed there since that nobody has brought.
  assert.equal(await bring(), 5)
  await other.bookmarks.update(other.find('Paper'), { title: 'The paper' })
  await begin()
  const same = ours => ours.filter(line => !/Settings|Small/.test(line))
  assert.deepEqual(same(await ours()), same(other.lines()))
  assert.ok(other.lines().includes('bar/News/The paper <https://paper.test/>'), 'the newer name counts, because nobody has touched that one here')

  // One from here is in that file too by now, with another time and under another number. Here it lies in another folder already.
  await change(`await add('bar', { title: 'New here', address: 'https://new-here.test/' })`)
  await settle()
  const file = other.inFile()
  await change(`await bookmarks.update({ guid: await find('New here'), parentGuid: bookmarks.unfiledGuid, index: -1 })`)
  old.people.Default.favourites(file)
  assert.equal(await run(`${BRING}; return bring()`), 0)
  await settle()
  assert.equal(await bring(), 0)
  assert.deepEqual(same(await ours()), same(other.lines()))
  assert.equal((await ours()).filter(line => line.includes('new-here')).length, 1)

  // One that was deleted there goes here, and one that was deleted here does not come back out of an old file.
  await other.bookmarks.remove(other.find('Milk'))
  await change(`await bookmarks.remove(await find('Boats'))`)
  assert.equal(await run(`${BRING}; return bring()`), 0)
  await settle()
  assert.equal(await bring(), 0)
  assert.deepEqual(same(await ours()), same(other.lines()))
  assert.ok(!(await ours()).some(line => /Milk|Boats/.test(line)))
})

test('what somebody has changed here stays theirs, and what came from elsewhere can still be taken back', { timeout: 120_000 }, async t => {
  const data = mkdtempSync(path.join(os.tmpdir(), 'elsewhere-'))
  t.after(() => rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  const old = oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@mail.test', gaia_id: '1', active_time: 2 } })
  const { run, other, ours, settle, change, begin } = await both(t, { chrome: THERE, settings: { 'custom.elsewhere.test': data } })
  const MOVE = `const M = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); const { peopleElsewhere } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs'); const { favouritesInFile } = ChromeUtils.importESModule('resource://custom/favourites-file.sys.mjs'); const bring = async () => { const { pictures, ...result } = await M.bringFrom((await peopleElsewhere())[0]); await pictures; return result }; const file = async (name, ...titles) => { const { pictures, ...result } = await M.bringFile(name, favouritesInFile('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>' + titles.map((one, at) => '<DT><A HREF="https://' + one.toLowerCase() + '.test/" ADD_DATE="17000001' + (10 + at) + '">' + one + '</A>').join('') + '</DL><p>')); await pictures; return result };`
  const read = () => old.people.Default.favourites(other.inFile())
  read()
  await run(`${MOVE} await bring()`)
  await begin()
  // They put it into a folder of their own here, and it gets another name there.
  await change(`await add('bar', { title: 'Money', children: [] }); await bookmarks.update({ guid: await find('Milk'), parentGuid: await find('Money'), index: 0 })`)
  await settle()
  await other.bookmarks.update(other.find('Milk'), { title: 'Goat milk' })
  await settle()
  assert.ok((await ours()).includes('bar/Money/Goat milk <https://milk.test/>'))
  assert.deepEqual(await run(`${MOVE} const { favourites, changed } = await M.whatGoes('chrome/Default'); return [favourites, changed]`), [4, 1])

  // A file goes over the bridge too, and then it stands in the files of Chrome. It still came from here.
  const { id } = await run(`${MOVE} return file('old.html', 'Alpha', 'Beta')`)
  await run(`await wait(2600)`)
  await settle()
  assert.ok(other.lines().includes('other/Alpha <https://alpha.test/>'))
  read()
  await run(`${MOVE} await bring()`)
  assert.deepEqual(await run(`${MOVE} const { favourites, shared } = await M.whatGoes(args[0]); return [favourites, shared]`, id), [2, 0])
  // Chrome still has them after that, and what is new there comes here by itself. These do not come back with it, but one press brings them.
  const after = await run(`${MOVE} await M.follow('chrome/Default', { all: true }); const { favourites } = await M.takeBack(args[0]); const by = (await bring()).favourites, once = (await file('old.html', 'Alpha', 'Beta')).favourites; await M.follow('chrome/Default', { all: false }); return [favourites, by.added, once.added, once.gone]`, id)
  assert.deepEqual(after, [2, 0, 0, 2])
  assert.equal(await run(`return (await Bridge.bridgeState()).kind`), 'off')

  // What stays when Chrome is taken back belongs to the person from then on, and goes with nothing else.
  await run(`${MOVE} await M.takeBack('chrome/Default')`)
  assert.ok((await ours()).includes('bar/Money/Goat milk <https://milk.test/>'))
  await run(`await bookmarks.update({ guid: await find('Goat milk'), parentGuid: bookmarks.toolbarGuid, index: 0 })`)
  const goes = await run(`${MOVE} const { id } = await file('other.html', 'Gamma'); const { favourites } = await M.whatGoes(id); await M.takeBack(id); return favourites`)
  assert.equal(goes, 1)
  assert.ok((await ours()).includes('bar/Goat milk <https://milk.test/>'))
})

test('what came over the bridge and was deleted does not come back with an older file', { timeout: 120_000 }, async t => {
  const data = mkdtempSync(path.join(os.tmpdir(), 'elsewhere-'))
  t.after(() => rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  const old = oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@mail.test', gaia_id: '1', active_time: 2 } })
  const { run, other, ours, settle, change, begin } = await both(t, { here: HERE, chrome: THERE, settings: { 'custom.elsewhere.test': data } })
  old.people.Default.favourites(other.inFile())
  await begin()
  // One of these came over the bridge, and the other one was on both sides from the beginning. One goes here, and one there.
  await change(`await bookmarks.remove(await find('Boats'))`)
  await settle()
  await other.bookmarks.remove(other.find('Milk'))
  await settle()
  const mine = await ours()
  const result = await run(`const { bringFrom } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'); const { peopleElsewhere } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs'); const { pictures, ...result } = await bringFrom((await peopleElsewhere())[0]); await pictures; return [result.favourites.added, result.favourites.gone]`)
  assert.deepEqual(result, [0, 2])
  await settle()
  assert.deepEqual(await ours(), mine)
  assert.ok(!other.lines().some(line => /Milk|Boats/.test(line)))
})

test('what Chrome has only on this computer goes into the account, and it says so before', { timeout: 120_000 }, async t => {
  const recipes = { title: 'Recipes', children: [page('Cake')] }
  // One of them stands in the account too.
  const { run, other, extension, ours, settle } = await both(t, { here: HERE, chrome: { bar: [page('From the phone')], other: [], beside: { bar: [page('Milk'), recipes, page('Bank'), page('From the phone')], other: [] } } })
  await run(`await Bridge.turnOn()`)
  await extension.begin()
  const seen = await run(`await Bridge.look(); const { openBridge } = await import('chrome://custom/content/bridge.mjs'); openBridge(); await until(() => win().querySelector('.bridge-count')); return [...win().querySelectorAll('.set-row')].filter(one => one.querySelector('.bridge-count')).map(one => [one.querySelector('strong').textContent, one.querySelector('.bridge-count').textContent])`)
  assert.deepEqual(seen, [['Will come here', '1'], ['Will go to Chrome, and from there to your phone', '3'], ['Are on both sides already', '0'], ['In Chrome, but not in your account', '3']])
  await run(`await Bridge.join()`)
  await settle()
  assert.deepEqual(other.lines(), ['bar/Bread <https://bread.test/>', 'bar/From the phone <https://from-the-phone.test/>', 'bar/Milk <https://milk.test/>', 'bar/Recipes/', 'bar/Recipes/Cake <https://cake.test/>'])
  assert.deepEqual(other.lines(false), ['bar/Bank <https://bank.test/>', 'bar/From the phone <https://from-the-phone.test/>'])
  assert.ok(!(await ours()).some(line => line.includes('Bank')))
})

test('whoever signs in to Chrome before the last yes hears the numbers for that account, and later what goes into another one', { timeout: 120_000 }, async t => {
  const { run, other, extension } = await both(t, { here: HERE, chrome: { bar: [page('Milk'), page('Bank')], other: [], isSignedIn: false } })
  await run(`await Bridge.turnOn()`)
  await extension.begin()
  await run(`await Bridge.look()`)
  other.signIn({ bar: [page('One'), page('Two')], other: [], phone: [] }, { stays: true })
  await extension.look()
  const state = await run(`await Bridge.look(); return Bridge.bridgeState()`)
  assert.deepEqual([state.kind, state.isSignedIn, state.first.comes, state.first.goes, state.alone], ['first', true, 2, 3, 2])

  // After the yes another account is a question of its own, with the same numbers in it.
  await run(`await Bridge.join()`)
  for (let n = 0; n < 3; n++) await extension.look(), await run(`await Bridge.look()`)
  other.signIn({ bar: [page('Three')], other: [], phone: [] }, { stays: true })
  await extension.look()
  const seen = await run(`await Bridge.look(); const { openBridge } = await import('chrome://custom/content/bridge.mjs'); openBridge(); await until(() => win().querySelector('.bridge-count')); return [(await Bridge.bridgeState()).other, [...win().querySelectorAll('.set-row strong')].map(one => one.textContent)]`)
  assert.deepEqual(seen, [{ isNobody: false, count: 1, alone: 1 }, ['The favourites there are others now: 1', 'In Chrome, but not in your account', '1', 'Stop this']])
})

test('a letter that comes while the last one is still being read is not lost', { timeout: 120_000 }, async t => {
  const { run, box, other, extension, ours, settle, begin } = await both(t, { chrome: THERE })
  await begin()
  await other.bookmarks.update(other.find('Paper'), { title: 'The paper' })
  await extension.look()
  const first = readFileSync(path.join(box(), 'in.json'), 'utf8')
  rmSync(path.join(box(), 'in.json'))
  await other.bookmarks.update(other.find('Milk'), { title: 'Goat milk' })
  await extension.look()
  // The second one arrives as soon as this browser has the first one in its hands.
  const seen = await run(`const [first, second] = ['in.json', 'reading.json'].map(name => PathUtils.join(args[0], name)); const later = await IOUtils.readUTF8(first); await IOUtils.writeUTF8(first, args[1]); const read = Bridge.look(); await until(() => IOUtils.exists(second), 1); let wasThere = await IOUtils.exists(second); await IOUtils.writeUTF8(first, later); await read; const isLeft = await IOUtils.exists(first); await Bridge.look(); return [isLeft, await IOUtils.exists(first), await IOUtils.exists(second)]`, box(), first)
  assert.deepEqual(seen, [true, false, false])
  await settle()
  for (const line of ['bar/News/The paper <https://paper.test/>', 'bar/Goat milk <https://milk.test/>']) assert.ok((await ours()).includes(line), line)
})

test('it says before how many will get another name or place, and whoever begins again loses nothing meanwhile', { timeout: 120_000 }, async t => {
  const PLACES = { bar: [page('Milk'), page('Bread'), page('Soup')], other: [] }
  const { run, other, extension, ours, settle } = await both(t, {
    here: `await add('bar', { title: 'Milk from here', address: 'https://milk.test/' }, { title: 'Bread', address: 'https://bread.test/' })`,
    chrome: { ...PLACES, isSignedIn: false },
  })
  await run(`await Bridge.turnOn()`)
  await extension.begin()
  const seen = await run(`await Bridge.look(); const { openBridge } = await import('chrome://custom/content/bridge.mjs'); openBridge(); await until(() => win().querySelector('.bridge-count')); return [(await Bridge.bridgeState()).first, [...win().querySelectorAll('.set-row strong:not(.bridge-count)')].map(one => one.textContent)]`)
  // Nobody is signed in there, so nothing goes to a phone either.
  assert.deepEqual(seen, [{ comes: 1, goes: 0, same: 2, changesHere: 0, changesThere: 1 }, ['Will come here', 'Will go to Chrome', 'Are on both sides already', 'Will get another name or folder in Chrome']])
  await run(`await Bridge.join()`)
  await settle()
  assert.deepEqual(other.lines(), ['bar/Bread <https://bread.test/>', 'bar/Milk from here <https://milk.test/>', 'bar/Soup <https://soup.test/>'])

  // The extension was added anew. Before somebody has said yes again, something is deleted there.
  await extension.press({ do: 'stop' })
  await extension.begin()
  await run(`await Bridge.look()`)
  await other.bookmarks.remove(other.find('Soup'))
  await extension.look()
  await run(`await Bridge.look(); await Bridge.join()`)
  await settle()
  assert.equal((await ours()).length, 3)
  assert.equal(other.lines().length, 3)
})
