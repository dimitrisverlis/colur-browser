// Moving in: the settings, the addresses and the extensions of the other browser, and favourites and history from a Firefox.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { beside, DAY } from './lib/moving.mjs'
import { oldBrowser, oldFirefox, PICTURE } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

const FORM = `<!doctype html><title>Page form</title><form style="display: grid; gap: 12px; width: 320px"><input id="name" autocomplete="name"><input id="street" autocomplete="street-address"><input id="town" autocomplete="address-level2"><input id="code" autocomplete="postal-code"><button>Send</button></form>`

test('settings, addresses and extensions of the other browser', { timeout: 60_000 }, async t => {
  const { old, data, browser, run } = await beside(t, where => oldBrowser(where, { Default: { name: 'Maria', active_time: Date.now() / 1000 } }), { pages: { '/form': FORM } })
  const files = path.join(data, 'My files')
  mkdirSync(files)
  const maria = old.people.Default
  maria.favourites({ bar: [{ title: 'One', address: 'https://one.test/', added: 1.7e12 }] })
  maria.addresses([
    { name: 'Μαρία Παπαδοπούλου', street: 'Ερμού 5\n2ος όροφος', town: 'Αθήνα', code: '105 63', country: 'GR', phone: '+302101234567', email: 'maria@mail.test' },
    // Without a street it fills in nothing.
    { name: 'Nobody', email: 'nobody@mail.test' },
  ])
  const [blocker, other, theme, own] = ['a', 'b', 'c', 'd'].map(letter => letter.repeat(32))
  const extensions = {
    [blocker]: maria.extension(blocker, '1.2.3_0', { 'manifest.json': { name: '__MSG_appName__', default_locale: 'en', icons: { 16: 'small.png', 48: 'icons/large.png' } }, '_locales/en/messages.json': { appname: { message: 'Block it' } }, 'icons/large.png': PICTURE }),
    [other]: { ...maria.extension(other, '2_0', { 'manifest.json': { name: 'Other thing' } }), state: 0 },
    [theme]: maria.extension(theme, '1_0', { 'manifest.json': { name: 'Green', theme: {} } }),
    // Chrome brings this one itself.
    [own]: { ...maria.extension(own, '1_0', { 'manifest.json': { name: 'Offline' } }), was_installed_by_default: true },
  }
  maria.choices(
    { partition: { default_zoom_level: { x: Math.log(1.25) / Math.log(1.2) }, per_host_zoom_levels: { x: { 'www.news.test': { zoom_level: Math.log(1.5) / Math.log(1.2) } } } }, download: { default_directory: files, prompt_for_download: true } },
    { session: { restore_on_startup: 5 }, account_values: { session: { restore_on_startup: 1 } }, extensions: { settings: extensions } },
  )

  await t.test('their extensions are there as soon as the favourites have come, and no store is asked before a press', async () => {
    const seen = await run(`
      const asked = [], hear = one => asked.push(one.QueryInterface(Ci.nsIHttpChannel).URI.host); Services.obs.addObserver(hear, 'http-on-modify-request')
      await open(); await push('Bring them', win()); await came(win()); await until(() => panelOf('Settings') && panelOf('Extensions'))
      await push('Look at them', panelOf('Extensions')); await wait(500); Services.obs.removeObserver(hear, 'http-on-modify-request')
      return { hint: panelOf('Extensions').querySelector('.set-hint').textContent, names: [...panelOf('Extensions').querySelectorAll('.set-row strong')].slice(1).map(one => one.textContent), asked: asked.filter(host => /google|addons/.test(host)) }`)
    assert.deepEqual(seen, { hint: 'There are 2 that you can ask for here too.', names: ['Block it', 'Other thing'], asked: [] })
  })

  await t.test('what was different there stands line by line, and nothing changes before the person says so', async () => {
    const seen = await run(`
      const { ZoomUI } = ChromeUtils.importESModule('resource:///modules/ZoomUI.sys.mjs')
      const hint = panelOf('Settings').querySelector('.set-hint').textContent
      await push('Look at them', panelOf('Settings'))
      return { hint, lines: [...panelOf('Settings').querySelectorAll('li')].map(one => one.textContent), size: await ZoomUI.getGlobalValue() }`)
    assert.deepEqual(seen, {
      hint: '6 things were different there.',
      lines: ['Size on pages120%', `Downloads folder${files}`, 'Ask for every file', 'When you open the browserThe pages you had open', 'The size of one pagenews.test 150%', 'Address for formsΜαρία Παπαδοπούλου, Ερμού 5, 2ος όροφος, Αθήνα'],
      size: 1,
    })
  })

  const state = `
    const { ZoomUI } = ChromeUtils.importESModule('resource:///modules/ZoomUI.sys.mjs')
    const { formAutofillStorage } = ChromeUtils.importESModule('resource://autofill/FormAutofillStorage.sys.mjs')
    const sizeOf = host => new Promise(resolve => { let size = null; Cc['@mozilla.org/content-pref/service;1'].getService(Ci.nsIContentPrefService2).getByDomainAndName(host, FullZoom.name, Cu.createLoadContext(), { handleResult: one => (size = one.value), handleCompletion: () => resolve(size), handleError() {} }) })
    const now = async () => ({ size: await ZoomUI.getGlobalValue(), folder: Services.prefs.getStringPref('browser.download.dir', ''), asks: !Services.prefs.getBoolPref('browser.download.useDownloadDir'), page: Services.prefs.getIntPref('browser.startup.page'), news: await sizeOf('www.news.test'), addresses: (await formAutofillStorage.addresses.getAll()).map(one => [one.name, one['street-address'], one['address-level2'], one['postal-code'], one.country, one.tel, one.email]) })
  `
  await t.test('they all come with one press, and go again with another', async () => {
    const seen = await run(`${state}
      await push('Use them here too', panelOf('Settings')); await until(() => panelOf('They are here too'))
      const after = await now()
      await push('Undo', panelOf('They are here too')); await until(() => panelOf('Settings'))
      return { after, back: await now() }`)
    assert.deepEqual(seen, {
      after: { size: 1.2, folder: files, asks: true, page: 3, news: 1.5, addresses: [['Μαρία Παπαδοπούλου', 'Ερμού 5\n2ος όροφος', 'Αθήνα', '105 63', 'GR', '+302101234567', 'maria@mail.test']] },
      back: { size: 1, folder: seen.back.folder, asks: false, page: 1, news: null, addresses: [] },
    })
    assert.notEqual(seen.back.folder, files)
  })

  await t.test('taken back, everything is as it was right before, also what the person had changed here themselves', async () => {
    // They make the letters larger, three times, in our settings.
    const seen = await run(`${state}
      window.openPreferences(); await until(() => $('#settings [data-section="look"]')); await press('#settings [data-section="look"]')
      for (let at = 0; at < 3; at++) { const plus = [...(await until(() => $('#settings [data-setting="textSize"]'))).querySelectorAll('button')].at(-1); plus.scrollIntoView({ block: 'center' }); await press(plus) }
      $('#settings .glass-close').click()
      const before = (await now()).size
      await openAgain(); await until(() => panelOf('Settings')); await push('Look at them', panelOf('Settings')); await push('Use them here too', panelOf('Settings')); await until(() => panelOf('They are here too')); const after = (await now()).size
      await push('Undo', panelOf('They are here too')); await until(() => panelOf('Settings'))
      const back = (await now()).size
      const { ZoomUI: { getGlobalValue } } = ChromeUtils.importESModule('resource:///modules/ZoomUI.sys.mjs')
      return { before, after, back, same: back === await getGlobalValue() }`)
    assert.deepEqual(seen, { before: 1.33, after: 1.2, back: 1.33, same: true })
  })

  await t.test('the settings lead to the addresses that came', async () => {
    const seen = await run(`
      await push('Look at them', panelOf('Settings')); await push('Use them here too', panelOf('Settings')); const done = await until(() => panelOf('They are here too')); const hint = done.querySelector('.set-hint').textContent
      window.openPreferences(); await until(() => $('#settings [data-section="passwords"]')); await press('#settings [data-section="passwords"]')
      await push('Addresses', $('#settings [data-setting="savedDetails"]')); await until(() => $('#addresses .glass-row'))
      const row = $('#addresses .glass-title').textContent; $('#addresses .glass-close').click(); $('#settings .glass-close').click()
      await push('Undo', panelOf('They are here too')); await until(() => panelOf('Settings'))
      return { hint, row }`)
    assert.deepEqual(seen, { hint: 'You can change the settings any time. The size of a page changes in the page itself, with Ctrl + and Ctrl −. You find the addresses in the settings, at “Passwords”.', row: 'Μαρία Παπαδοπούλου' })
  })

  await t.test('such an address is filled into a form, also where Mozilla has not turned that on', async () => {
    await run(`await push('Look at them', panelOf('Settings')); await push('Use them here too', panelOf('Settings')); await until(() => panelOf('They are here too')); $('#moving .glass-close').click()`)
    await browser.goto(browser.web.url + 'form')
    await browser.page(`document.getElementById('name').focus()`)
    const seen = await run(`
      gBrowser.selectedBrowser.focus(); await wait(400)
      const popup = $('#PopupAutoComplete')
      await key('VK_DOWN'); await until(() => popup.state === 'open')
      const offered = popup.richlistbox.itemChildren.map(one => one.textContent)
      await key('VK_DOWN'); await key('VK_RETURN'); await wait(800)
      return offered[0]`)
    assert.match(seen, /Μαρία Παπαδοπούλου/)
    assert.deepEqual(await browser.page(`return ['name', 'street', 'town', 'code'].map(id => document.getElementById(id).value)`), ['Μαρία Παπαδοπούλου', 'Ερμού 5 2ος όροφος', 'Αθήνα', '105 63'])
  })

  await t.test('extensions come one by one, each with a button of its own', async () => {
    const seen = await run(
      `const { Store } = ChromeUtils.importESModule('resource://custom/old-extensions.sys.mjs')
       const added = window.added = []
       Store.open = () => ({ offersFor: async ids => ids.map(id => id.startsWith('a') ? { id, from: 'firefox', here: false, name: 'Block it for Firefox', add: async browser => { added.push([id[0], browser === gBrowser.selectedBrowser]); if (added.length === 1) throw Object.assign(new Error('Not now'), { reason: 'gone' }); return true } } : { id, from: null, here: false, name: null, add() {} }) })
       $('#moving .glass-close')?.click(); await open(); await until(() => panelOf('Extensions'))
       const hint = panelOf('Extensions').querySelector('.set-hint').textContent
       await push('Look at them', panelOf('Extensions'))
       const shown = [...panelOf('Extensions').querySelectorAll('.set-row')].slice(1).map(one => [one.querySelector('strong').textContent, one.querySelector('.set-hint').textContent, one.querySelector('button')?.textContent ?? null, Boolean(one.querySelector('img'))])
       // The first time the store says no, and why.
       await push('Add', panelOf('Extensions')); await wait(200); const no = panelOf('Extensions').querySelectorAll('.set-hint')[1].textContent
       await push('Add', panelOf('Extensions')); await wait(200)
       return { hint, lines: shown, no, added, after: panelOf('Extensions').querySelectorAll('.set-row')[1].textContent }`,
    )
    assert.deepEqual(seen, {
      hint: 'There is one that you can ask for here too.',
      lines: [
        ['Block it for Firefox', 'Its version for Firefox', 'Add', true],
        ['Other thing', 'It cannot come here  ·  it was turned off there', null, false],
      ],
      no: 'The Chrome Web Store does not offer this extension at the moment.',
      added: [['a', true], ['a', true]],
      after: 'Block it for FirefoxYou have it alreadyDone',
    })
  })

  await t.test('those of a second browser come too, also when somebody presses something meanwhile', async () => {
    const edge = oldBrowser(data, { Default: { name: 'Person 1', active_time: Date.now() / 1000 } }, ['Microsoft', 'Edge', 'User Data']).people.Default
    edge.favourites({ bar: [{ title: 'Two', address: 'https://two.test/', added: 1.7e12 }] })
    edge.choices({ partition: { default_zoom_level: { x: Math.log(1.5) / Math.log(1.2) } } })
    // Somebody else, so that there is something to press.
    oldBrowser(data, { Default: { name: 'Maria', active_time: Date.now() / 1000 }, 'Profile 1': { name: 'Nikos', active_time: 1 } }).people['Profile 1'].favourites({ bar: [] })
    const seen = await run(`
      // A store on the internet takes a moment to answer.
      const { Store } = ChromeUtils.importESModule('resource://custom/old-extensions.sys.mjs'); Store.open = () => ({ offersFor: async ids => { await wait(800); return ids.map(id => ({ id, from: null, here: false, name: null, add() {} })) } })
      const titles = () => [...win().querySelectorAll('.set-panel strong')].map(one => one.textContent).filter(one => /^(Settings|Extensions)/.test(one))
      await openAgain(); await until(() => titles().length); await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Edge')))
      await push('Bring them', win()); await until(() => lines(win())[0]?.[1]?.startsWith('From Edge')); await press('#moving .moving-more'); const early = titles(); await until(() => titles().some(one => one.includes('Edge')), 4000); return { early, now: titles() }`)
    // Those of the first one do not stand there under a wrong name meanwhile.
    assert.deepEqual(seen, { early: [], now: ['Extensions  ·  Chrome', 'Settings  ·  Edge'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !one.includes('Not now')), []))
})

test('favourites and history from a Firefox', { timeout: 60_000 }, async t => {
  const { old: folder, browser, run } = await beside(t, where => oldFirefox(where))

  // The engine is the same, so this browser itself makes the files of the other one: it fills its own and copies them.
  const seenBefore = await run(
    `const { history } = PlacesUtils
     const page = (title, days) => ({ title, url: 'https://' + title.toLowerCase() + '.test/', dateAdded: new Date(args[1] - days * 864e5) })
     await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: [page('Bank', 5)] })
     await bookmarks.insertTree({ guid: bookmarks.menuGuid, children: [{ type: bookmarks.TYPE_FOLDER, title: 'Trips', children: [page('Train', 4)] }] })
     await bookmarks.insertTree({ guid: bookmarks.unfiledGuid, children: [page('Later', 3)] })
     await bookmarks.insertTree({ guid: bookmarks.mobileGuid, children: [page('Phone', 2)] })
     await history.insertMany([{ url: 'https://bank.test/', title: 'Bank', visits: [3, 2, 1].map(day => ({ date: new Date(args[1] - day * 864e5), transition: history.TRANSITIONS.TYPED })) }, { url: 'https://part.test/', visits: [{ date: new Date(args[1]), transition: history.TRANSITIONS.EMBED }] }])
     await PlacesUtils.favicons.setFaviconForPage(Services.io.newURI('https://bank.test/'), Services.io.newURI('https://bank.test/favicon.ico'), Services.io.newURI('data:image/png;base64,' + args[2]))
     await PlacesUtils.withConnectionWrapper('copy', db => db.execute('PRAGMA wal_checkpoint(TRUNCATE)'))
     for (const name of ['places.sqlite', 'favicons.sqlite']) await IOUtils.copy(PathUtils.join(PathUtils.profileDir, name), PathUtils.join(args[0], name))
     await history.clear()
     for (const guid of [bookmarks.toolbarGuid, bookmarks.menuGuid, bookmarks.unfiledGuid, bookmarks.mobileGuid]) for (const one of (await PlacesUtils.promiseBookmarksTree(guid)).children ?? []) await bookmarks.remove(one.guid)
     return true`,
    folder,
    Date.now() - 1000,
    PICTURE.toString('base64'),
  )
  assert.equal(seenBefore, true)
  writeFileSync(path.join(folder, 'prefs.js'), 'user_pref("browser.toolbars.bookmarks.visibility", "always");\n')

  await t.test('it is there without a name, because there is only one person', async () => {
    const seen = await run(`await open(); return [...win().querySelectorAll('.set-words')].map(one => one.textContent)`)
    assert.deepEqual(seen, ['FirefoxFirefox  ·  opened today', 'PasswordsOnly you can bring them, with a few presses.', 'From your Google accountWhat it keeps for Chrome from all of your devices, in a file from Google.', 'From a Mozilla accountWhat your Firefox has on your phone or on another computer.', 'From a file with favouritesEvery browser can write such a file.'])
  })

  await t.test('favourites come with their folders, and every visit at its own time', async () => {
    const seen = await run(`
      await push('Bring them', win()); await came(win()); await wait(300)
      const visits = async () => (await (await PlacesUtils.promiseDBConnection()).execute("SELECT h.url AS url, v.visit_type AS type FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id WHERE h.url GLOB '*.test/' ORDER BY v.visit_date")).map(row => [row.getResultByName('url'), row.getResultByName('type')])
      const first = win().querySelector('strong').textContent
      const icon = (await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI('https://bank.test/')))?.uri.spec
      const seen = await visits(), everything = { ...await kept(), menu: await inside(bookmarks.menuGuid) }
      await openAgain(); await push('Bring what is new', win()); await until(() => win().querySelector('strong').textContent === 'There was nothing new')
      return { first, icon, kept: everything, seen, again: win().querySelector('strong').textContent, bar: Services.prefs.getBoolPref('custom.favourites.bar') }`)
    assert.deepEqual(seen, {
      // Three more are the pages that this test itself has open.
      first: '4 favourites and 6 visits to pages came over',
      icon: 'https://bank.test/favicon.ico',
      // What lies in its menu stays there, or somebody who signs in to the account of that Firefox would have it twice.
      kept: { bar: ['Bank'], other: ['Later'], phone: ['Phone'], menu: [['Trips', 'Train']] },
      seen: Array(3).fill(['https://bank.test/', 2]),
      again: 'There was nothing new',
      bar: true,
    })
  })

  await t.test('its passwords come from the file that it writes, and its button leads right there', async () => {
    const seen = await run(`await push('From Firefox', win()); await until(() => $('#moving-passwords')); return [...$('#moving-passwords').querySelectorAll('.moving-steps > li')].map(one => one.textContent)`)
    assert.equal(seen.at(-1), 'Come back hereWe will find the file as soon as it is saved.Choose the file')
    assert.ok(seen.some(step => step.startsWith('Press the three dots inside the page, at its top right, then Export passwords.')))
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
