// Moving in again and again: from Chrome, from the file that it writes, after somebody signed in there, after changes on both
// sides, and after it was taken back. What the person did here always counts more. The other browser is a folder made for
// this test (lib/old-browser.mjs).
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { ago, beside, DAY, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser, oldFirefox, writtenFile } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

const MARIA = { name: 'Person 1', gaia_name: 'Maria P.', user_name: 'maria@mail.test', gaia_id: '111', active_time: Date.now() / 1000 }

const page = (title, seconds = 0, more = {}) => ({ title, address: `https://${title.toLowerCase().replaceAll(' ', '-')}.test/`, added: ago(5, seconds), guid: `guid ${title}`, ...more })
const folder = (title, guid, ...children) => ({ title, guid, children, added: ago(10) })
const visit = (site, days, seconds = 0) => ({ address: `https://${site}.test/`, title: site, time: ago(days, seconds) })

test('favourites', { timeout: 100_000 }, async t => {
  const { old, data, browser, run } = await beside(t, where => oldBrowser(where, { Default: MARIA }))
  const { Default: maria } = old.people
  const SET = { bar: [page('Cake'), page('Bread')] }
  /** What Chrome has now, and what is here after it was brought. */
  const next = async (set, before = '') => {
    maria.favourites(set)
    return run(`${before} const { favourites: { added, changed } } = await bring(); const { bar, other } = await kept(); return { added, changed, bar, other }`)
  }

  await t.test('what the person changed stays, however often it is brought and taken back', async () => {
    maria.favourites(SET)
    const change = `await bookmarks.update({ guid: (await find('Cake')).guid, title: 'My cake', parentGuid: bookmarks.unfiledGuid, index: 0 });`
    const twice = await run(`await bring(); ${change} const one = await takeBack('chrome/Default'); await bring(); const two = await takeBack('chrome/Default'); return { one, two, kept: await kept() }`)
    assert.deepEqual(twice, {
      one: { favourites: 1, changed: 1, shared: 0, visits: 0 },
      two: { favourites: 1, changed: 1, shared: 0, visits: 0 },
      kept: { bar: [], other: ['My cake'], phone: [] },
    })
    const both = await run(`await anew(); await bring(); ${change} const { id } = await file('bookmarks.html', args[0]); await takeBack('chrome/Default'); await takeBack(id); return kept()`, writtenFile(SET))
    assert.deepEqual(both, { bar: [], other: ['My cake'], phone: [] })
  })

  await t.test('it also stays when somebody signs in there, and all of them get other marks', async () => {
    maria.favourites(SET)
    await run(`await anew(); await bring(); await bookmarks.update({ guid: (await find('Cake')).guid, title: 'My cake' })`)
    maria.favourites({})
    maria.favourites(SET, 'AccountBookmarks')
    assert.deepEqual(await run(`await bring(); return (await kept()).bar`), ['My cake', 'Bread'])
    maria.favourites({ bar: [{ ...page('Cake'), title: 'Cake of there' }, page('Bread')] }, 'AccountBookmarks')
    assert.deepEqual(await run(`await bring(); return (await kept()).bar`), ['My cake', 'Bread'])
    maria.remove('AccountBookmarks')
  })

  await t.test('one that got another address there right before somebody signed in is still one', async () => {
    maria.favourites(SET)
    await run(`await anew(); await bring()`)
    const both = (account, computer = account) => {
      maria.favourites({ bar: [account, page('Bread')] }, 'AccountBookmarks')
      maria.favourites({ bar: [computer, page('Bread')] })
      return run(`const { favourites: { added, changed } } = await bring(); const again = (await bring()).favourites; return [added, changed, (await kept()).bar, (await bookmarks.search('cake')).map(one => one.url.href), again.added + again.changed]`)
    }
    const cake = { ...page('Cake'), address: 'https://better-cake.test/' }
    assert.deepEqual(await both(cake), [0, 1, ['Cake', 'Bread'], ['https://better-cake.test/'], 0])
    // When it was changed in two ways, that of the account counts.
    assert.deepEqual(await both({ ...cake, title: 'One cake' }, { ...cake, title: 'Another cake' }), [0, 1, ['One cake', 'Bread'], ['https://better-cake.test/'], 0])
    maria.remove('AccountBookmarks')
  })

  await t.test('a new name there comes here, and does not count as a change of the person', async () => {
    maria.favourites(SET)
    const words = writtenFile(SET)
    await run(`await anew(); await bring(); await file('bookmarks.html', args[0])`, words)
    maria.favourites({ bar: [{ ...page('Cake'), title: 'Cake of there' }, page('Bread')] })
    const seen = await run(`await bring(); const { bar } = await kept(); await takeBack('chrome/Default'); await takeBack((await whatCame())[0].id); return { bar, after: (await kept()).bar }`)
    assert.deepEqual(seen, { bar: ['Cake of there', 'Bread'], after: [] })
  })

  await t.test('a new folder with the name of an old one is another folder', async () => {
    const [cake, train, hotel] = [page('Cake'), page('Train', 1), page('Hotel', 2)]
    await next({ bar: [folder('New folder', 'A', cake)] }, 'await anew();')
    const second = { ...folder('New folder', 'B', train), added: ago(1) }
    assert.deepEqual(await next({ bar: [folder('New folder', 'A', cake), second] }), { added: 1, changed: 0, bar: [['New folder', 'Cake'], ['New folder', 'Train']], other: [] })
    assert.deepEqual(await next({ bar: [folder('New folder', 'A', cake), { ...second, title: 'Trips', children: [train, hotel] }] }), { added: 1, changed: 1, bar: [['New folder', 'Cake'], ['Trips', 'Train', 'Hotel']], other: [] })
    // The one goes into another folder there, and a new one takes its place.
    const [older, job, work] = [page('Older'), page('Old job'), page('New job', 1)]
    await next({ bar: [folder('Work', 'A', job)], other: [folder('Archive', 'Z', older)] }, 'await anew();')
    const seen = await next({ bar: [{ ...folder('Work', 'B', work), added: ago(1) }], other: [folder('Archive', 'Z', older, folder('Work', 'A', job))] })
    assert.deepEqual(seen, { added: 1, changed: 1, bar: [['Work', 'New job']], other: [['Archive', 'Older', ['Work', 'Old job']]] })
  })

  await t.test('the same is true for files, in which nothing has a mark of its own', async () => {
    const two = (first, then) => run(`await anew(); await file('bookmarks.html', args[0]); const { favourites } = await file('bookmarks.html', args[1]); return [favourites.added, (await kept()).bar]`, writtenFile(first), writtenFile(then))
    const second = { ...folder('New folder', 'B', page('Train', 1)), added: ago(1) }
    assert.deepEqual(await two({ bar: [folder('New folder', 'A', page('Cake'))] }, { bar: [folder('New folder', 'A', page('Cake')), second] }), [1, [['New folder', 'Cake'], ['New folder', 'Train']]])
    // Several for one page, as people have them for forms at work.
    const form = (title, seconds) => ({ title, address: 'https://forms.test/app', added: ago(5, seconds) })
    assert.deepEqual(await two({ bar: [form('Holidays', 0), form('Sick leave', 60)] }, { bar: [form('Holidays', 0), form('Sick leave', 60), form('Travel costs', 120)] }), [1, ['Holidays', 'Sick leave', 'Travel costs']])
  })

  await t.test('folders that were all made in one second stay apart, whatever is deleted or moved there', async () => {
    // As Chrome takes them over from another browser.
    const made = (title, ...children) => ({ title, children, added: ago(400) })
    const [one, two, three, four] = ['Work one', 'Work two', 'Home one', 'Home two'].map((title, at) => page(title, at))
    const before = { bar: [made('Work', made('Old', one, two)), made('Home', made('Old', three))] }
    const after = { bar: [made('Work'), made('Home', made('Old', three, four))] }
    const turned = { bar: [made('Home', made('Old', three, four)), made('Work', made('Old', one, two))] }
    for (const then of [after, turned]) {
      const seen = await run(`await anew(); await file('monday.html', args[0]); const { favourites } = await file('tuesday.html', args[1]); return [favourites.added, (await kept()).bar]`, writtenFile(before), writtenFile(then))
      assert.deepEqual(seen, [1, [['Work', ['Old', 'Work one', 'Work two']], ['Home', ['Old', 'Home one', 'Home two']]]])
    }
  })

  await t.test('a folder that has another name in a later file is still the same one', async () => {
    const work = (title, ...children) => ({ ...folder(title, 'W', ...children) })
    const [a, b, c] = ['Alpha', 'Beta', 'Gamma'].map((title, at) => page(title, at))
    const seen = await run(`await anew(); await file('monday.html', args[0]); const { favourites } = await file('tuesday.html', args[1]); return [favourites.added, (await kept()).bar]`, writtenFile({ bar: [work('Work', a, b)] }), writtenFile({ bar: [work('Job', a, b, c)] }))
    assert.deepEqual(seen, [1, [['Work', 'Alpha', 'Beta', 'Gamma']]])
  })

  await t.test('two files with one name are taken back one by one', async () => {
    const many = { bar: Array.from({ length: 30 }, (_, at) => page(`Old ${at}`, at)) }
    const seen = await run(`await anew(); await file('bookmarks.html', args[0]); const { id } = await file('bookmarks.html', args[1]); const back = await takeBack(id); return [back.favourites, (await kept()).bar.length, (await whatCame()).length]`, writtenFile(many), writtenFile(SET))
    assert.deepEqual(seen, [2, 30, 1])
  })

  await t.test('what is locked there has come by a file only as long as that is not taken back', async () => {
    maria.remove('Bookmarks')
    writeFileSync(path.join(maria.folder, 'EncryptedBookmarks2'), 'v20')
    const seen = await run(`
      const about = async () => (await whatCame()).filter(({ browser }) => browser).map(({ missing, byFile }) => [missing, byFile])
      await anew(); await bring(); const before = await about()
      const { id } = await file('bookmarks.html', args[0], { person: 'chrome/Default' }); const then = await about()
      await takeBack(id); return { before, then, after: await about() }`, writtenFile(SET))
    assert.deepEqual(seen, { before: [[['locked'], false]], then: [[[], true]], after: [[['locked'], false]] })
    maria.remove('EncryptedBookmarks2')
  })

  await t.test('whoever wants back what they deleted here gets it, and is told how much that is', async () => {
    maria.favourites({ bar: [folder('Recipes', 'R', page('Cake'), page('Bread', 1)), page('Milk', 2)] })
    const seen = await run(`
      await anew(); await bring(); await bookmarks.remove((await find('Recipes')).guid); await bookmarks.remove((await find('Milk')).guid)
      const first = (await bring()).favourites, then = (await bring('Default', { again: true })).favourites
      const { bar } = await kept(), total = (await whatCame())[0].came.favourites
      await takeBack('chrome/Default'); return { first: [first.added, first.gone], then: [then.added, then.gone], bar, total, after: (await kept()).bar }`)
    assert.deepEqual(seen, { first: [0, 3], then: [3, 0], bar: [['Recipes', 'Cake', 'Bread'], 'Milk'], total: 3, after: [] })
  })

  await t.test('what both sets have is told once, also when it stays away', async () => {
    const both = { bar: [page('Cake'), { ...page('Flags'), address: 'chrome://flags/' }] }
    maria.favourites(both)
    maria.favourites(both, 'AccountBookmarks')
    const seen = await run(`await anew(); const first = (await bring()).favourites; await bookmarks.remove((await find('Cake')).guid); const then = (await bring()).favourites, back = (await bring('Default', { again: true })).favourites; return [first.leftOut, then.gone, back.added]`)
    assert.deepEqual(seen, [1, 1, 1])
    maria.remove('AccountBookmarks')
  })

  await t.test('what comes back by another way counts there, and not twice where it came from', async () => {
    maria.favourites(SET)
    const seen = await run(`
      await anew(); await bring(); for (const name of ['Cake', 'Bread']) await bookmarks.remove((await find(name)).guid)
      const first = await file('bookmarks.html', args[0]), then = await file('bookmarks.html', args[0], { again: true }), last = await file('bookmarks.html', args[0], { again: true, withPrograms: true })
      const totals = Object.fromEntries((await whatCame()).map(({ browser, came }) => [browser || 'file', came.favourites])); return { came: [first, then, last].map(({ favourites }) => favourites.added), totals }`, writtenFile({ bar: [...SET.bar, { title: 'Save it', address: 'javascript:1', added: ago(5) }] }))
    assert.deepEqual(seen, { came: [0, 2, 1], totals: { Chrome: 2, file: 3 } })
  })

  await t.test('one that comes back from one browser is not changed by the other one', async () => {
    const edge = oldBrowser(data, { Default: { name: 'Person 1', active_time: 1 } }, ['Microsoft', 'Edge', 'User Data']).people.Default
    maria.favourites({ bar: [folder('Recipes', 'R', page('Bread', 1), page('Cake'))] })
    edge.favourites({ other: [folder('From Chrome', 'C', page('Milk', 2), { ...page('Cake'), title: 'Cake of Edge' })] })
    const fromEdge = `const fromEdge = async () => { const { pictures, ...result } = await bringFrom((await peopleElsewhere()).find(one => one.id === 'edge/Default')); await pictures; return result }`
    const seen = await run(`${fromEdge}; await anew(); await bring(); await fromEdge(); await bookmarks.remove((await find('Cake')).guid); await fromEdge(); await bring('Default', { again: true }); const { favourites } = await fromEdge(); return { changed: favourites.changed, ...(await kept()) }`)
    assert.deepEqual(seen, { changed: 0, bar: [['Recipes', 'Bread', 'Cake']], other: [['From Chrome', 'Milk']], phone: [] })
    // From then on a change there counts again.
    edge.favourites({ other: [folder('From Chrome', 'C', page('Milk', 2), { ...page('Cake'), title: 'Best cake' })] })
    assert.deepEqual(await run(`${fromEdge}; await fromEdge(); return (await kept()).bar`), [['Recipes', 'Bread', 'Best cake']])
    rmSync(path.join(data, 'Microsoft'), { recursive: true })
  })

  await t.test('before it is taken back somebody can know how much will go', async () => {
    maria.favourites(SET)
    const seen = await run(`
      await anew(); await bring(); const { id } = await file('bookmarks.html', args[0]); await bookmarks.update({ guid: (await find('Cake')).guid, title: 'My cake' })
      const told = [], touched = [], went = []; for (const one of ['chrome/Default', id]) { const { isTouched, ...goes } = await whatGoes(one); told.push(goes); touched.push(isTouched); went.push(await takeBack(one)) } return { told, touched, went }`, writtenFile({ bar: [...SET.bar, page('Milk', 2)] }))
    assert.deepEqual(seen.told, seen.went)
    assert.deepEqual(seen.told, [
      { favourites: 0, changed: 0, shared: 2, visits: 0 },
      { favourites: 2, changed: 1, shared: 0, visits: 0 },
    ])
    // The favourites do not change for the first one, so nothing else has to end for it either.
    assert.deepEqual(seen.touched, [false, true])
  })

  await t.test('a file in which one stands thousands of times does not stop the browser, also not when it comes again', async () => {
    const same = { title: 'Same', address: 'https://same.test/', added: ago(5) }
    const seen = await run(`
      let longest = 0, last = performance.now(), goesOn = true; (async () => { while (goesOn) { await wait(10); const at = performance.now(); longest = Math.max(longest, at - last); last = at } })()
      await anew(); const first = await file('same.html', args[0]), then = await file('same.html', args[0]), there = (await kept()).bar.length; const stops = [longest]; longest = 0
      // Whoever deletes this rubbish here can still bring it again, and then it is the same.
      await bookmarks.eraseEverything(); const gone = await file('same.html', args[0]), back = await file('same.html', args[0], { again: true }); goesOn = false; stops.push(longest)
      return { first: first.favourites.added, then: then.favourites.added, there, gone: gone.favourites.gone, back: back.favourites.added, isStill: stops.some(one => one > 800) }`, writtenFile({ bar: Array.from({ length: 4000 }, () => same) }))
    assert.deepEqual(seen, { first: 4000, then: 0, there: 4000, gone: 4000, back: 4000, isStill: false })
    await run(`await anew()`)
  })

  await t.test('no file can stop the browser, however it is made', async () => {
    const seen = await run(`
      const beginning = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>', long = 2_000_000
      const pieces = { endless: '<DT><A HREF="https://a.test/" ADD_DATE="Infinity">x</A>', open: '<a <a ', quotes: '<a ="', letters: 'a', spaces: ' ', lists: '<dl>', bold: '<p><b><i>', comments: '<!--', folders: '<h3>x' }
      const slow = [], large = []
      const read = (name, words) => { const start = performance.now(); try { favouritesInFile(words) } catch (error) { if (error.isTooLarge) large.push(name) } if (performance.now() - start > 700) slow.push([name, Math.round(performance.now() - start)]) }
      for (const [name, piece] of Object.entries(pieces)) read(name, beginning + piece.repeat(name === 'endless' ? 1 : long / piece.length))
      read('many', beginning + '<a>'.repeat(5_000_000))
      const odd = favouritesInFile(beginning + "<!-- Don't --><DT><a href=http://x.test/ add_date=1700000000>One <b>two</b> three</a><DT><A HREF='https://y.test/' ADD_DATE='1e999'>&#39;Q&#39; &amp;lt;</A></DL>").sets[0].other
      return { slow, large, odd: odd.map(({ title, address, added }) => [title, address, added]) }`)
    assert.deepEqual(seen, {
      slow: [],
      large: ['lists', 'bold', 'folders', 'many'],
      odd: [
        ['One two three', 'http://x.test/', 1.7e12],
        ["'Q' &lt;", 'https://y.test/', 0],
      ],
    })
  })

  await t.test('what the person had here before is recognised, and never changed or removed from there', async () => {
    maria.favourites({ bar: [page('Bank'), page('Mail')] })
    const own = `await anew(); for (const [title, site] of [['MY BANK', 'bank'], ['MY MAIL', 'mail']]) await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://' + site + '.test/', title });`
    assert.deepEqual(await run(`${own} const { favourites } = await bring(); return [favourites.added, (await kept()).bar]`), [0, ['MY BANK', 'MY MAIL']])
    const seen = await next({ bar: [{ ...page('Bank'), title: 'Bank of there' }], other: [folder('Things', 'T', page('Mail'))] })
    // Nothing new lies in that folder, so it does not come either.
    assert.deepEqual(seen, { added: 0, changed: 0, bar: ['MY BANK', 'MY MAIL'], other: [] })
    assert.deepEqual(await run(`await takeBack('chrome/Default'); return (await kept()).bar`), ['MY BANK', 'MY MAIL'])
  })

  await t.test('one of those that was deleted here stays away by every other way too', async () => {
    maria.favourites(SET)
    const own = `await anew(); await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://cake.test/', title: 'Cake' }); await bring();`
    const gone = await run(`${own} for (const one of ['Cake', 'Bread']) await bookmarks.remove((await find(one)).guid); await bring(); await file('bookmarks.html', args[0]); return (await kept()).bar`, writtenFile(SET))
    assert.deepEqual(gone, [])
    const moved = await run(`${own} await bookmarks.update({ guid: (await find('Cake')).guid, parentGuid: bookmarks.unfiledGuid, index: 0 }); await file('bookmarks.html', args[0]); return kept()`, writtenFile(SET))
    assert.deepEqual(moved, { bar: ['Bread'], other: ['Cake'], phone: [] })
  })

  await t.test('what two of them brought goes with the last one', async () => {
    const seen = await run(
      `await anew()
       const first = await file('bookmarks.html', args[0]), second = await file('bookmarks (1).html', args[0])
       const before = (await whatCame()).map(({ favourites, shared }) => [favourites, shared])
       const one = await takeBack(first.id), between = (await kept()).bar, two = await takeBack(second.id)
       return { before, one, between, two, after: (await kept()).bar }`,
      writtenFile(SET),
    )
    assert.deepEqual(seen, {
      before: [
        [0, 2],
        [0, 2],
      ],
      one: { favourites: 0, changed: 0, shared: 2, visits: 0 },
      between: ['Cake', 'Bread'],
      two: { favourites: 2, changed: 0, shared: 0, visits: 0 },
      after: [],
    })
  })

  await t.test('small programs in a file wait until somebody has said yes', async () => {
    const words = writtenFile({ bar: [page('Cake'), { title: 'Save it', address: 'javascript:alert(1)', added: ago(5) }, { title: 'My letter', address: 'file:///C:/letter.txt', added: ago(5) }] })
    const seen = await run(`await anew(); const first = (await file('bookmarks.html', args[0])).favourites; const { bar } = await kept(); const then = (await file('bookmarks.html', args[0], { withPrograms: true })).favourites; return { first, bar, added: then.added, after: (await kept()).bar }`, words)
    assert.deepEqual(seen, { first: { added: 1, changed: 0, leftOut: 0, programs: ['Save it', 'My letter'], gone: 0 }, bar: ['Cake'], added: 2, after: ['Cake', 'Save it', 'My letter'] })
  })

  await t.test('one without a time is an old one, and spaces around a name do not make another one', async () => {
    maria.favourites({ bar: [page('Cake', 0, { title: ' Cake ' }), folder('Sweet ', 'S', page('Ice'))] })
    const seen = await run(
      `await anew(); await bring(); const { favourites } = await file('bookmarks.html', args[0]); await file('old.html', args[1])
       return { favourites, bar: (await kept()).bar, year: (await find('Timeless')).dateAdded.getUTCFullYear() }`,
      writtenFile({ bar: [page('Cake'), folder('Sweet', 'S', page('Ice'))] }),
      writtenFile({ bar: [{ title: 'Timeless', address: 'https://timeless.test/' }] }),
    )
    assert.deepEqual(seen, { favourites: { added: 0, changed: 0, leftOut: 0, programs: [], gone: 0 }, bar: ['Cake', ['Sweet', 'Ice'], 'Timeless'], year: 2000 })
  })

  await t.test('the bar that came with them goes with them, unless something of the person lies on it', async () => {
    maria.favourites(SET)
    maria.choices({ bookmark_bar: { show_on_all_tabs: true } })
    const isOn = `Services.prefs.getBoolPref('custom.favourites.bar', false)`
    assert.deepEqual(await run(`await anew(); await bring(); const before = ${isOn}; await takeBack('chrome/Default'); return [before, ${isOn}]`), [true, false])
    assert.deepEqual(await run(`await bring(); await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://own.example/', title: 'Own' }); await takeBack('chrome/Default'); return [${isOn}, (await kept()).bar]`), [true, ['Own']])
    // Whoever had turned it on before keeps it.
    assert.equal(await run(`await anew(); Services.prefs.setBoolPref('custom.favourites.bar', true); await bring(); await takeBack('chrome/Default'); return ${isOn}`), true)
  })

  await t.test('own favourites stay on the home page, and those that came are no news there', async () => {
    maria.favourites({ bar: [page('Cake'), page('Later', 0, { added: Date.now() - 1000 })] })
    const seen = await run(
      `await anew()
       const { newestKept } = ChromeUtils.importESModule('resource://custom/kept.sys.mjs')
       const newest = async () => (await newestKept(8)).map(({ title }) => title)
       for (const [title, days] of [['Mine one', 2], ['Mine two', 1]]) await bookmarks.insert({ parentGuid: bookmarks.unfiledGuid, url: 'https://' + days + '.example/', title, dateAdded: new Date(Date.now() - days * 864e5) })
       const before = await newest()
       await bring(); const after = await newest()
       await bookmarks.insert({ parentGuid: bookmarks.unfiledGuid, url: 'https://3.example/', title: 'Mine three' })
       const { bar } = await kept(); await takeBack('chrome/Default')
       return { before, after, bar, last: await newest() }`,
    )
    assert.deepEqual(seen, { before: ['Mine two', 'Mine one'], after: ['Mine two', 'Mine one'], bar: ['Cake', 'Later'], last: ['Mine three', 'Mine two', 'Mine one'] })
    // One that was kept there after the first ones had come is news.
    maria.favourites({ bar: [page('Fresh', 0, { added: Date.now() })] })
    const fresh = await run(`await bring(); return (await ChromeUtils.importESModule('resource://custom/kept.sys.mjs').newestKept(8))[0].title`)
    assert.equal(fresh, 'Fresh')
  })

  await t.test('how one looked that was deleted here is forgotten, and it stays away all the same', async () => {
    maria.favourites(SET)
    const seen = await run(`
      const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs')
      const looks = async () => { const memory = await Sqlite.openConnection({ path: 'moved-in.sqlite' }); try { return (await memory.execute("SELECT (SELECT COUNT(*) FROM favourites WHERE said <> '') AS there, (SELECT COUNT(*) FROM kept WHERE wrote <> '') AS here"))[0] } finally { await memory.close() } }
      const count = async () => { const row = await looks(); return [row.getResultByName('there'), row.getResultByName('here')] }
      await anew(); await bring(); const before = await count()
      await bookmarks.remove((await find('Cake')).guid); await forgetTraces(); const after = await count()
      await bring(); return { before, after, again: await count(), bar: (await kept()).bar }`)
    assert.deepEqual(seen, { before: [2, 2], after: [1, 1], again: [1, 1], bar: ['Bread'] })
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(await complaints(browser), [])
    assert.deepEqual(await moduleComplaints(browser), [])
  })
})

test('history', { timeout: 60_000 }, async t => {
  const { old, browser, run } = await beside(t, data => ({
    chrome: oldBrowser(data, { Default: MARIA }),
    edge: oldBrowser(data, { Default: { name: 'Person 1', active_time: 1 } }, ['Microsoft', 'Edge', 'User Data']),
  }))
  const { Default: maria } = old.chrome.people

  await t.test('what was deleted here stays away, also when the last visits are deleted there', async () => {
    maria.favourites({})
    maria.visits([visit('a', 8), visit('b', 7), visit('secret', 6), visit('c', 5), visit('last', 4)])
    assert.deepEqual(await run(`await bring(); return sites()`), ['a', 'b', 'secret', 'c', 'last'])
    await run(`await PlacesUtils.history.remove('https://secret.test/')`)
    maria.forgetNewest()
    assert.deepEqual(await run(`await bring(); return sites()`), ['a', 'b', 'c', 'last'])
    // The next one gets a number that is higher than all before.
    maria.visits([visit('later', 3)])
    assert.deepEqual(await run(`await bring(); return sites()`), ['a', 'b', 'c', 'last', 'later'])
  })

  await t.test('after all of it was cleared here only what is new comes', async () => {
    await run(`await PlacesUtils.history.clear(); await wait(500)`)
    maria.forgetNewest()
    // One from before that can still arrive there, from the phone for example. Nobody wants that one here any more.
    maria.visits([visit('older', 2), { ...visit('newest', 0), time: Date.now() }])
    assert.deepEqual(await run(`await bring(); return sites()`), ['newest'])
  })

  await t.test('whoever wanted the pages of their phone gets the new ones too, and can change their mind', async () => {
    const phone = site => ({ ...visit(site, 0), time: Date.now(), device: 'phone' })
    maria.visits([phone('phone-one')])
    assert.deepEqual(await run(`const { history } = await bring(); return [history.visits, (await whatCame())[0].phone]`), [0, false])
    assert.deepEqual(await run(`const { history } = await bring('Default', { phone: true }); return [history.visits, (await whatCame())[0].phone]`), [1, true])
    maria.visits([phone('phone-two')])
    assert.deepEqual(await run(`const { history } = await bring(); return [history.visits, (await sites()).at(-1)]`), [1, 'phone-two'])
    maria.visits([phone('phone-three')])
    // It is not what the next one wants who signs in there.
    old.chrome.names({ Default: { ...MARIA, gaia_id: '222' } })
    assert.deepEqual(await run(`const { history } = await bring(); return [history.visits, (await whatCame())[0].phone]`), [0, false])
    old.chrome.names({ Default: MARIA })
    assert.equal(await run(`const { history } = await bring('Default', { phone: true }); return history.visits`), 1)
    assert.equal(await run(`await bring('Default', { phone: false }); return (await whatCame())[0].phone`), false)
  })

  await t.test('whoever clears the whole history there and goes on loses nothing here', async () => {
    maria.favourites({})
    await run(`await anew()`)
    maria.remove('History')
    maria.visits(Array.from({ length: 100 }, (_, at) => visit(`old-${at}`, 20, at)))
    assert.equal(await run(`return (await bring()).history.visits`), 100)
    // The numbers begin with one again, and by now there are more than before.
    maria.remove('History')
    maria.visits(Array.from({ length: 130 }, (_, at) => visit(`new-${at}`, 10, at)))
    assert.equal(await run(`return (await bring()).history.visits`), 130)
    assert.equal(await run(`return (await bring()).history.visits`), 0)
    maria.remove('History')
  })

  await t.test('visits that two browsers have go with the last of them', async () => {
    // Edge takes over the history of Chrome when somebody begins with it.
    const all = [visit('x', 9), visit('y', 8)]
    maria.visits(all)
    old.edge.people.Default.favourites({})
    old.edge.people.Default.visits([...all, visit('z', 7)])
    const seen = await run(`
      await anew(); await bring()
      const { pictures } = await bringFrom((await peopleElsewhere()).find(one => one.id === 'edge/Default')); await pictures
      const before = (await whatCame()).map(({ id, visits }) => [id, visits]).sort()
      // One of them was deleted here. What is told before counts only those that will really go.
      const told = [(await whatGoes('chrome/Default')).visits], one = await takeBack('chrome/Default'), between = await sites()
      await PlacesUtils.history.remove('https://y.test/'); told.push((await whatGoes('edge/Default')).visits); const two = await takeBack('edge/Default')
      return { before: before[1], told, one: one.visits, between, two: two.visits, after: await sites() }`)
    assert.deepEqual(seen, { before: ['edge/Default', 3], told: [0, 2], one: 0, between: ['x', 'y', 'z'], two: 2, after: [] })
  })

  await t.test('also when the one came long before the other', async () => {
    const seen = await run(`
      const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs')
      await anew(); await bring()
      const memory = await Sqlite.openConnection({ path: 'moved-in.sqlite' }); await memory.execute('UPDATE sources SET latest = latest - 35 * 864e5'); await memory.close()
      const { pictures } = await bringFrom((await peopleElsewhere()).find(one => one.id === 'edge/Default')); await pictures
      const back = await takeBack('edge/Default'); return { back: back.visits, left: await sites(), chrome: (await whatCame()).map(({ came, canGo }) => [came.visits, canGo]) }`)
    assert.deepEqual(seen, { back: 1, left: ['x', 'y'], chrome: [[2, false]] })
  })

  await t.test('a folder that only holds what the other one brought too goes with that', async () => {
    const [cake, mail] = [page('Cake'), page('Mail', 1)]
    maria.favourites({ bar: [folder('Recipes', 'R', cake), folder('Work', 'W', mail)] })
    old.edge.people.Default.favourites({ other: [folder('From Chrome', 'C', cake, mail)] })
    const seen = await run(`
      await anew(); await bring(); const { pictures } = await bringFrom((await peopleElsewhere()).find(one => one.id === 'edge/Default')); await pictures
      await takeBack('chrome/Default'); const between = await kept(); await takeBack('edge/Default'); return { between: between.bar, after: await kept() }`)
    assert.deepEqual(seen, { between: [['Recipes', 'Cake'], ['Work', 'Mail']], after: { bar: [], other: [], phone: [] } })
    maria.favourites({})
  })

  await t.test('somebody who signed out there may be somebody else by now', async () => {
    old.chrome.names({ Default: MARIA })
    const signedOut = { name: 'Person 1', active_time: MARIA.active_time }
    const ask = `return wasSomebodyElse(await person('Default'))`
    await run(`await anew(); await bring()`)
    assert.equal(await run(ask), null)
    old.chrome.names({ Default: signedOut })
    assert.equal(await run(ask), 'maria@mail.test')
    // After a yes that is the one who uses it now, and whoever signs in then is asked about too.
    await run(`await bring()`)
    assert.equal(await run(ask), null)
    old.chrome.names({ Default: MARIA })
    // There was nobody before.
    assert.equal(await run(ask), '')
    await run(`await bring()`)
  })

  await t.test('whoever clears the history while it is coming gets no more of it, and what still came can go', async () => {
    maria.visits(Array.from({ length: 6000 }, (_, at) => visit(`way-${at % 50}`, 4, at)))
    const seen = await run(`
      await anew(); const coming = bring(); await until(() => going.work?.done >= 1000); await PlacesUtils.history.clear(); const { missing } = await coming
      // The memory hears of it a moment later.
      await wait(500); await whatCame(); const left = (await visited()).length, told = (await whatGoes('chrome/Default')).visits, back = (await takeBack('chrome/Default')).visits
      return { missing, isStopped: left < 5000, same: left === told && told === back, after: (await visited()).length }`)
    assert.deepEqual(seen, { missing: ['rest'], isStopped: true, same: true, after: 0 })
    maria.remove('History')
  })

  await t.test('what is written in the middle of that clearing can go too', async () => {
    maria.visits(Array.from({ length: 6000 }, (_, at) => visit(`way-${at % 50}`, 4, at)))
    const seen = await run(`
      // As the engine clears it, with a longer pause before its end. Whatever else writes there comes first.
      const say = words => PlacesUtils.withConnectionWrapper('clearing', database => database.execute(words))
      await anew(); const coming = bring(); await until(() => going.work?.done >= 1000); await until(() => say('BEGIN IMMEDIATE').then(() => true, () => false)); await say('DELETE FROM moz_historyvisits')
      const { done } = going.work; await until(() => !going.work || going.work.done >= done + 2000); await say('COMMIT'); await coming
      const left = (await visited()).length, told = (await whatGoes('chrome/Default')).visits, back = (await takeBack('chrome/Default')).visits
      return { isLeft: left > 0, same: left === told && told === back, after: (await visited()).length }`)
    assert.deepEqual(seen, { isLeft: true, same: true, after: 0 })
    maria.remove('History')
  })

  await t.test('what is stopped, or not wanted here, is told and comes the next time', async () => {
    maria.visits(Array.from({ length: 2500 }, (_, at) => visit(`many-${at % 50}`, 3, at)))
    const seen = await run(`
      await anew(); const stopped = bring(); await until(() => going.work?.done >= 1000); going.work.stop()
      const first = await stopped, remembered = (await whatCame())[0].missing
      const rest = await bring()
      return { first: [first.history.visits < 2500, first.missing], remembered, all: first.history.visits + rest.history.visits >= 2500, missing: rest.missing, after: (await whatCame())[0].missing }`)
    assert.deepEqual(seen, { first: [true, ['rest']], remembered: ['rest'], all: true, missing: [], after: [] })
    maria.visits([visit('unwanted', 0)])
    const off = await run(`Services.prefs.setBoolPref('places.history.enabled', false); const first = await bring(); Services.prefs.clearUserPref('places.history.enabled'); const then = await bring(); return [first.missing, first.history.visits, then.missing, then.history.visits]`)
    assert.deepEqual(off, [['off'], 0, [], 1])
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(await complaints(browser), [])
    assert.deepEqual(await moduleComplaints(browser), [])
  })
})

test('a memory that is spoiled is made anew, and nothing comes twice', { timeout: 60_000 }, async t => {
  const { old, run } = await beside(t, data => oldBrowser(data, { Default: MARIA }))
  const { Default: maria } = old.people
  maria.favourites({ bar: Array.from({ length: 300 }, (_, at) => page(`Kept ${at}`, at)) })
  maria.visits(Array.from({ length: 1000 }, (_, at) => visit(`v${at}`, 9, at)))
  const seen = await run(`
    await bring()
    // A page in the middle of the file is overwritten.
    const where = PathUtils.join(PathUtils.profileDir, 'moved-in.sqlite'), bytes = await IOUtils.read(where)
    bytes.fill(7, 5 * 32768, 5 * 32768 + 4096); await IOUtils.write(where, bytes)
    const { favourites, history, missing } = await bring()
    const back = await takeBack('chrome/Default'); return { added: favourites.added, visits: history.visits, missing, back: [back.favourites, back.visits], left: (await kept()).bar.length }`)
  assert.deepEqual(seen, { added: 0, visits: 0, missing: [], back: [300, 1000], left: 0 })
})

test('a visit of a Firefox whose clock was wrong does not hold up the others', { timeout: 60_000 }, async t => {
  const { old: folder, run } = await beside(t, where => oldFirefox(where))
  const seen = await run(`
    const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs')
    const at = (url, days) => ({ url, visits: [{ date: new Date(Date.now() - days * 864e5) }] })
    await PlacesUtils.history.insertMany([at('https://a.test/', 3), at('https://later.test/', 2)])
    await PlacesUtils.withConnectionWrapper('copy', db => db.execute('PRAGMA wal_checkpoint(TRUNCATE)'))
    const there = PathUtils.join(args[0], 'places.sqlite'); await IOUtils.copy(PathUtils.join(PathUtils.profileDir, 'places.sqlite'), there); await PlacesUtils.history.clear(); await wait(300)
    const change = async days => { const database = await Sqlite.openConnection({ path: there }); await database.execute("UPDATE moz_historyvisits SET visit_date = :date WHERE place_id = (SELECT id FROM moz_places WHERE url = 'https://later.test/')", { date: (Date.now() + days * 864e5) * 1000 }); await database.close() }
    const fromFirefox = async () => { const { pictures } = await bringFrom((await peopleElsewhere()).find(one => one.browser.id === 'firefox')); await pictures; return (await sites()).filter(site => site === 'a' || site === 'later') }
    await change(2); const first = await fromFirefox()
    await change(0); return [first, await fromFirefox()]`, folder)
  assert.deepEqual(seen, [['a'], ['a', 'later']])
})

test('when the browser broke down on the way, the bar and the small pictures come the next time', { timeout: 60_000 }, async t => {
  const { old, run } = await beside(t, data => oldBrowser(data, { Default: MARIA }))
  const { Default: maria } = old.people
  const [cake, bread] = [page('Cake'), page('Bread', 1)]
  maria.favourites({ bar: [cake, folder('Recipes', 'R', bread)] })
  maria.choices({ bookmark_bar: { show_on_all_tabs: true } })
  maria.pictures([cake, bread].map(({ address }) => ({ address, picture: `${address}icon.png` })))
  const seen = await run(`
    const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs'), { favicons } = PlacesUtils
    const isOn = () => Services.prefs.getBoolPref('custom.favourites.bar', false)
    const pictures = async () => (await Promise.all(args[0].map(address => favicons.getFaviconForPage(Services.io.newURI(address)).catch(() => null)))).filter(Boolean).length
    await bring(); const first = [isOn(), await pictures()]
    // As it is when the browser ends right after the favourites were written.
    for (const address of args[0]) await PlacesUtils.withConnectionWrapper('test', db => db.execute('DELETE FROM moz_pages_w_icons WHERE page_url = :address', { address }))
    for (const name of ['custom.favourites.bar', 'custom.favourites.bar.came']) Services.prefs.clearUserPref(name)
    const memory = await Sqlite.openConnection({ path: 'moved-in.sqlite' }); await memory.execute("UPDATE sources SET missing = 'rest'"); await memory.close()
    const gone = [isOn(), await pictures()]; const { favourites } = await bring(); return { first, gone, added: favourites.added, then: [isOn(), await pictures()] }`, [cake.address, bread.address])
  assert.deepEqual(seen, { first: [true, 2], gone: [false, 0], added: 0, then: [true, 2] })
})

test('files of the other browser that cannot be read', { timeout: 60_000 }, async t => {
  const { old, run } = await beside(t, data => oldBrowser(data, { Default: MARIA }))
  const { Default: maria } = old.people
  writeFileSync(path.join(maria.folder, 'AccountBookmarks'), 'not a list')
  writeFileSync(path.join(maria.folder, 'History'), 'not a database, although it is long enough to look like one. '.repeat(40))
  maria.favourites({ bar: [page('Cake')] })
  const seen = await run(`const { favourites, history, missing } = await bring(); return { added: favourites.added, visits: history.visits, missing, remembered: (await whatCame())[0].missing }`)
  // One set could be read, and comes.
  assert.deepEqual(seen, { added: 1, visits: 0, missing: ['favourites', 'history'], remembered: ['favourites', 'history'] })
})

test('whoever closes the browser while it is taken back waits until that is done', { timeout: 60_000 }, async t => {
  const house = mkdtempSync(path.join(os.tmpdir(), 'moving-house-'))
  t.after(() => rmSync(house, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  const { old, browser, run } = await beside(t, data => oldBrowser(data, { Default: MARIA }))
  const { Default: maria } = old.people
  maria.favourites({ bar: Array.from({ length: 200 }, (_, at) => page(`Kept ${at}`, at)) })
  maria.visits(Array.from({ length: 9000 }, (_, at) => ({ address: `https://v${at % 1500}.test/`, title: `V ${at % 1500}`, time: ago(60) + at * 500_000 })))
  await run(`await bring(); takeBack('chrome/Default').catch(() => {}); await until(async () => !(await kept()).bar.length, 20000); window.setTimeout(() => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit), 0)`)
  await Promise.race([browser.exited, new Promise((_, reject) => setTimeout(reject, 25_000, new Error('It did not end')).unref())])

  // What stands in its files now is what the next start would find.
  const count = (name, question) => {
    for (const part of ['', '-wal']) if (existsSync(path.join(browser.profile, name + part))) copyFileSync(path.join(browser.profile, name + part), path.join(house, name + part))
    const database = new DatabaseSync(path.join(house, name))
    try {
      return Object.values(database.prepare(question).get())
    } finally {
      database.close()
    }
  }
  assert.deepEqual(count('places.sqlite', `SELECT (SELECT COUNT(*) FROM moz_bookmarks WHERE type = 1) AS kept, (SELECT COUNT(*) FROM moz_historyvisits WHERE visit_date < ${(Date.now() - DAY) * 1000}) AS visits`), [0, 0])
  assert.deepEqual(count('moved-in.sqlite', 'SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM favourites) AS favourites, (SELECT COUNT(*) FROM visits) AS visits'), [0, 0, 0])
})
