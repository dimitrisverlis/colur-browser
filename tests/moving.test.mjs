// Moving in from another browser: whose things are there, what comes over, that nothing comes twice, that what the person
// did here counts more, and that all of it can be taken back. The other browser is a folder made for this test
// (lib/old-browser.mjs); nobody's own data is touched.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { ago, beside, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser, WAY, writtenFile } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

/** The visits to the pages of the made-up sites: where to, when, and the engine's number for how. */
const THEIRS = `const theirs = async () => (await visited()).filter(([url]) => url.includes('.test/')).map(([url, title, time, type]) => [url.replace('https://', ''), time, type]);`

const MARIA = { name: 'Person 1', gaia_name: 'Maria P.', user_name: 'maria@mail.test', gaia_id: '111', active_time: ago(0) / 1000, profile_highlight_color: -14654801 }
const NIKOS = { name: 'Nikos', active_time: ago(30) / 1000 }

test('moving in from another browser', { timeout: 120_000 }, async t => {
  const { old: chrome, browser, run: ask } = await beside(t, data => oldBrowser(data, { Default: NIKOS, 'Profile 1': MARIA, 'Profile 2': { name: 'Never used' } }))
  const run = (code, ...args) => ask(THEIRS + code, ...args)
  const maria = chrome.people['Profile 1']
  chrome.people.Default.favourites({ other: [{ title: 'Of Nikos', address: 'https://nikos.test/', added: ago(5) }] })

  const cake = { title: 'Cake', address: 'https://food.test/cake', added: ago(9, 1), guid: 'cake' }
  const bread = { title: 'Bread', address: 'https://food.test/bread', added: ago(8, 2), guid: 'bread' }
  const twin = { title: 'Same', address: 'https://same.test/', added: ago(7) }
  const news = { title: 'News', address: 'https://news.test/', added: ago(6, 3), guid: 'news' }
  const folder = (title, ...children) => ({ title, children, added: ago(10), guid: `folder ${title}` })
  const account = {
    bar: [news, folder('Recipes', cake, folder('Sweet', { title: 'Ice', address: 'https://food.test/ice', added: ago(9, 5), guid: 'ice' }), bread)],
    other: [{ ...twin, guid: 'one' }, { ...twin, guid: 'two' }, { title: 'Settings', address: 'chrome://settings/' }, { title: 'Broken', address: 'http://' }],
    phone: [{ title: 'Seen on the phone', address: 'https://phone.test/kept', added: ago(4), guid: 'phone' }],
  }
  maria.favourites(account, 'AccountBookmarks')
  // The set of the computer is an old copy of it, with one more that nobody ever sent to the account. For one of them it
  // has noted another time.
  maria.favourites({ bar: [{ ...news, title: 'Old name of the news', guid: 'other' }, folder('Recipes', cake, { ...bread, added: ago(8, 40), guid: 'bread again' })], other: [{ title: 'Only here', address: 'https://here.test/', added: ago(3), guid: 'here' }] })

  const visits = [
    { address: 'https://news.test/', title: 'News', time: ago(6), way: WAY.typed },
    { address: 'https://news.test/', title: 'News', time: ago(5) },
    { address: 'https://news.test/', title: 'News of today', time: ago(2) },
    { address: 'https://shop.test/list', title: 'Shop', time: ago(2, 7) },
    { address: 'https://shop.test/part', time: ago(2, 8), way: WAY.frame, hidden: 1 },
    { address: 'https://shop.test/list', title: 'Shop', time: ago(2, 9), way: WAY.reload },
    { address: 'https://short.test/x', time: ago(2, 10), way: WAY.ledOn },
    { address: 'chrome://settings/', title: 'Settings', time: ago(2, 11) },
    { address: 'https://phone.test/read', title: 'On the phone', time: ago(1), device: 'phone' },
  ]
  maria.visits(visits)
  maria.pictures([{ address: 'https://news.test/', picture: 'https://news.test/favicon.ico' }, { address: 'https://shop.test/list', picture: 'https://cdn.test/shop.png' }])
  maria.choices({ bookmark_bar: { show_on_all_tabs: true } })

  await t.test('the people are there by name, whoever was there last first, and nobody who never was', async () => {
    const seen = await run(`return (await peopleElsewhere()).map(({ id, name, mail, colour, browser }) => [id, browser.name, name, mail, colour])`)
    assert.deepEqual(seen, [
      ['chrome/Profile 1', 'Chrome', 'Maria P.', 'maria@mail.test', '#2062af'],
      ['chrome/Default', 'Chrome', 'Nikos', '', ''],
    ])
  })

  const FIRST = {
    bar: ['News', ['Recipes', 'Cake', ['Sweet', 'Ice'], 'Bread']],
    other: ['Same', 'Same', 'Only here'],
    phone: ['Seen on the phone'],
  }

  await t.test('favourites come with their folders, both sets as one, also while the other browser is writing', async () => {
    const stop = maria.busy()
    const seen = await run(`const result = await bring('Profile 1'); return { result, kept: await kept(), added: (await find('Bread')).dateAdded.getTime() }`)
    stop()
    assert.deepEqual(seen.kept, FIRST)
    assert.deepEqual(seen.result.favourites, { added: 8, changed: 0, leftOut: 2, programs: [], gone: 0 })
    assert.equal(await run(`return Services.prefs.getBoolPref('custom.favourites.bar')`), true)
    assert.deepEqual(seen.result.missing, [])
    assert.equal(seen.added, bread.added)
  })

  await t.test('every visit comes at its own time, without parts of pages, and without the phone unless it was asked for', async () => {
    assert.deepEqual(await run(`return theirs()`), [
      ['news.test/', ago(6), 2],
      ['news.test/', ago(5), 1],
      ['news.test/', ago(2), 1],
      ['shop.test/list', ago(2, 7), 1],
    ])
  })

  await t.test('the pages have their small pictures', async () => {
    const seen = await run(`return Promise.all(['https://news.test/', 'https://shop.test/list'].map(async one => (await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(one)))?.uri.spec ?? null))`)
    assert.deepEqual(seen, ['https://news.test/favicon.ico', 'https://cdn.test/shop.png'])
  })

  await t.test('a second time brings nothing', async () => {
    const seen = await run(`const { favourites, history } = await bring('Profile 1'); return { favourites, history, kept: await kept(), visits: (await theirs()).length }`)
    assert.deepEqual(seen, { favourites: { added: 0, changed: 0, leftOut: 2, programs: [], gone: 0 }, history: { pages: 0, visits: 0, cleared: 0, from: { visit: 4 } }, kept: FIRST, visits: 4 })
  })

  await t.test('the pages of the phone come once somebody asks for them', async () => {
    const seen = await run(`const { history } = await bring('Profile 1', { phone: true }); return { history, last: (await theirs()).at(-1) }`)
    assert.deepEqual(seen, { history: { pages: 1, visits: 1, cleared: 0, from: { visit: 4, visitElsewhere: 0 } }, last: ['phone.test/read', ago(1), 1] })
  })

  await t.test('what was changed there changes here too, and what was changed or deleted here stays so', async () => {
    // Here: one gets another name, one goes, and one goes into another folder.
    await run(`
      await bookmarks.update({ guid: (await find('Cake')).guid, title: 'My cake' })
      await bookmarks.remove((await find('Only here')).guid)
      await bookmarks.update({ guid: (await find('Ice')).guid, parentGuid: bookmarks.unfiledGuid, index: 0 })`)
    // There: two get another name, one of them the one that was renamed here; one goes to another folder, one goes away, and two are new.
    const { bar, other, phone } = account
    maria.favourites(
      {
        bar: [{ ...news, title: 'News of the town' }, folder('Recipes', { ...cake, title: 'Cake of mother' }, folder('Sweet', { title: 'Ice', address: 'https://food.test/ice', added: ago(9, 5), guid: 'ice' }, bread, { title: 'Honey', address: 'https://food.test/honey', added: ago(1), guid: 'honey' }))],
        other: [other[0], { title: 'New there', address: 'https://new.test/', added: ago(1), guid: 'new' }],
        phone,
      },
      'AccountBookmarks',
    )
    assert.equal(bar.length, 2)
    maria.visits([{ address: 'https://new.test/', title: 'New there', time: ago(0) }])
    const seen = await run(`const { favourites, history } = await bring('Profile 1'); return { favourites, history, kept: await kept() }`)
    assert.deepEqual(seen, {
      // The one that was deleted here is not in Chrome's account any more, only in the set of the computer.
      favourites: { added: 2, changed: 2, leftOut: 0, programs: [], gone: 1 },
      history: { pages: 1, visits: 1, cleared: 0, from: { visit: 4, visitElsewhere: 9 } },
      kept: {
        bar: ['News of the town', ['Recipes', 'My cake', ['Sweet', 'Honey', 'Bread']]],
        // One of the two that are the same went away there, and nothing that goes away there goes away here.
        other: ['Ice', 'Same', 'Same', 'New there'],
        phone: ['Seen on the phone'],
      },
    })
  })

  await t.test('a folder that was deleted here comes back only for something new', async () => {
    const gone = await run(`await bookmarks.remove((await find('Sweet')).guid); const { favourites } = await bring('Profile 1'); return { added: favourites.added, bar: (await kept()).bar }`)
    assert.deepEqual(gone, { added: 0, bar: ['News of the town', ['Recipes', 'My cake']] })
    maria.favourites({ bar: [{ ...news, title: 'News of the town' }, folder('Recipes', cake, folder('Sweet', bread, { title: 'Jam', address: 'https://food.test/jam', added: ago(0), guid: 'jam' }))] }, 'AccountBookmarks')
    const back = await run(`const { favourites } = await bring('Profile 1'); return { added: favourites.added, bar: (await kept()).bar }`)
    assert.deepEqual(back, { added: 1, bar: ['News of the town', ['Recipes', 'My cake', ['Sweet', 'Jam']]] })
  })

  await t.test('files that are empty or gone take nothing away', async () => {
    const before = await run(`return kept()`)
    maria.favourites({}, 'AccountBookmarks')
    maria.remove('Bookmarks')
    assert.deepEqual(await run(`await bring('Profile 1'); return kept()`), before)
    maria.remove('AccountBookmarks')
    writeFileSync(path.join(maria.folder, 'EncryptedAccountBookmarks2'), 'v20 nobody can read this')
    const locked = await run(`const { missing } = await bring('Profile 1'); return { missing, remembered: (await whatCame())[0].missing, kept: await kept() }`)
    assert.deepEqual(locked, { missing: ['locked'], remembered: ['locked'], kept: before })
  })

  await t.test('the file that the other browser writes brings only what is not here yet', async () => {
    const words = writtenFile({
      bar: [news, folder('Recipes', cake, folder('Sweet', { title: 'Tart & <pie>', address: 'https://food.test/tart?a=1&b=2', added: ago(0, 4), picture: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwAEAQH/7yMK/gAAAABJRU5ErkJggg==' }))],
      other: [twin, twin, { title: 'Only here', address: 'https://here.test/', added: ago(3) }, { title: 'From the file', address: 'https://file.test/', added: ago(0, 5) }],
    })
    const seen = await run(
      `const { pictures, ...result } = await bringFile('bookmarks.html', favouritesInFile(args[0]), { person: 'chrome/Profile 1' }); await pictures
       const again = await bringFile('bookmarks.html', favouritesInFile(args[0]))
       const picture = await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI('https://food.test/tart?a=1&b=2'))
       return { added: result.favourites.added, again: again.favourites.added, kept: await kept(), picture: Boolean(picture), other: favouritesInFile('<p>A page with a <a href="/">link</a></p>'), missing: (await whatCame()).map(one => one.missing) }`,
      words,
    )
    assert.deepEqual(seen, {
      added: 2,
      again: 0,
      kept: { bar: ['News of the town', ['Recipes', 'My cake', ['Sweet', 'Jam', 'Tart & <pie>']]], other: ['Ice', 'Same', 'Same', 'New there', 'From the file'], phone: ['Seen on the phone'] },
      picture: true,
      other: null,
      // What was locked over there has come this way.
      missing: [[], []],
    })
  })

  await t.test('it says so when somebody else is signed in there now', async () => {
    chrome.names({ 'Profile 1': { ...MARIA, gaia_name: 'Eleni', user_name: 'eleni@mail.test', gaia_id: '222' } })
    assert.equal(await run(`return wasSomebodyElse(await person('Profile 1'))`), 'maria@mail.test')
    chrome.names({ Default: NIKOS, 'Profile 1': MARIA })
    assert.equal(await run(`return wasSomebodyElse(await person('Profile 1'))`), null)
  })

  await t.test('all of it can be taken back, except for what the person changed or added', async () => {
    const seen = await run(`
      // In the middle of the time from which the visits came, and one at the very moment of another.
      const own = [new Date(args[0]), new Date(args[1])]
      await PlacesUtils.history.insertMany([{ url: 'https://own.example/', title: 'Own', visits: own.map(date => ({ date })) }])
      await bookmarks.insert({ parentGuid: (await find('Recipes')).guid, url: 'https://own.example/', title: 'Own' })
      const before = (await whatCame()).map(({ id, name, favourites, changed, shared, visits, canGo }) => [id.split('/')[0], name, favourites, changed, shared, visits, canGo])
      const count = await takeBack('chrome/Profile 1')
      return { before, count, kept: await kept(), visits: await theirs(), own: (await visited()).filter(([url]) => url.includes('own.example')).length, left: (await whatCame()).map(one => one.name) }`, ago(4), ago(2, 7))
    assert.deepEqual(seen, {
      before: [
        // Four of them are in both.
        ['file', 'bookmarks.html', 2, 0, 4, 0, true],
        ['chrome', 'Maria P.', 3, 1, 4, 6, true],
      ],
      count: { favourites: 3, changed: 1, shared: 4, visits: 6 },
      kept: { bar: ['News of the town', ['Recipes', 'My cake', ['Sweet', 'Tart & <pie>'], 'Own']], other: ['Ice', 'Same', 'Same', 'From the file'], phone: [] },
      visits: [],
      own: 2,
      left: ['bookmarks.html'],
    })
  })

  await t.test('after that everything can come again', async () => {
    maria.favourites(account, 'AccountBookmarks')
    const seen = await run(`const { favourites, history } = await bring('Profile 1'); return { added: favourites.added, visits: history.visits, bar: (await kept()).bar }`)
    assert.deepEqual(seen, { added: 2, visits: 5, bar: ['News of the town', ['Recipes', 'My cake', ['Sweet', 'Tart & <pie>'], 'Own', 'Bread']] })
  })

  await t.test('nothing went wrong on the way, and no copy of a file is left', async () => {
    const left = await run(`return (await IOUtils.exists(PathUtils.join(PathUtils.localProfileDir, 'moving'))) ? IOUtils.getChildren(PathUtils.join(PathUtils.localProfileDir, 'moving')) : []`)
    assert.deepEqual(left, [])
    assert.deepEqual(await complaints(browser), [])
    assert.deepEqual(await moduleComplaints(browser), [])
  })
})
