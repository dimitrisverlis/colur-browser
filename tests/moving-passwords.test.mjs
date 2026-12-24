// Passwords from Google's own page, without a file.
import assert from 'node:assert/strict'
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { beside } from './lib/moving.mjs'
import { begin, exportPage, TABLE, WRITING } from './lib/passwords.mjs'
import { complaints } from './lib/window.mjs'

/** From now on the card hears of an address without anybody going there. Google itself is never asked. */
const LISTEN = `let heard; const { addTabsProgressListener } = gBrowser; gBrowser.addTabsProgressListener = one => { heard = one; addTabsProgressListener.call(gBrowser, one) }; const go = spec => heard.onLocationChange(gBrowser.selectedBrowser, { isTopLevel: true }, null, Services.io.newURI(spec), 0);`

test("passwords from Google's page", { timeout: 100_000 }, async t => {
  const { downloads, browser, origin, port, turnTo, run } = await begin(t, { pages: { '/options': exportPage(TABLE) } })
  const pressExport = () => browser.page(`document.getElementById('export').click()`)
  await run(`await add('https://one.test', 'maria', 'older')`)

  await t.test('it opens beside a card that says what comes next, and our window makes room for it', async () => {
    // The same page is open in another tab from before.
    await run(`gBrowser.addTrustedTab(args[0] + '/options'); await until(() => tabs().at(-1).label === 'Page passwords')`, origin)
    const seen = await run(`
      await open()
      await push('Bring them', win())
      await push("From Google's page", win())
      const before = card().querySelector('h3').textContent, who = card().querySelector('header p').textContent
      await push('Open the page', card())
      await until(() => gBrowser.selectedTab.label === 'Page passwords')
      await wait(300)
      return { before, who, isAway: win().hasAttribute('away'), signedIn: card().querySelector('.moving-steps > li').hasAttribute('done'), steps: steps(card()).length }`)
    assert.deepEqual(seen, { before: "Google's page will open", who: 'Sign in there with the account maria@mail.test.', isAway: true, signedIn: true, steps: 2 })
  })

  await t.test('in every other tab the file is saved as usual, and offered', async () => {
    await run(`gBrowser.selectedTab = tabs().at(-2)`)
    await turnTo(-2)
    await pressExport()
    // A file with passwords is there now. The card has seen it, but takes nothing from it by itself.
    const seen = await run(`await until(() => button('Not this one', card())); const [asked] = rows(card()); await push('Not this one', card()); return { asked, kept: (await keys()).length, saved: await saved(), says: card().querySelector('.moving').textContent }`)
    assert.deepEqual(seen, { asked: ['“Google Passwords.csv” is here', '4 passwords  ·  downloads'], kept: 1, saved: 1, says: "The page that you see now is not the one that we openedGo to Google's page" })
    assert.deepEqual(readdirSync(downloads), ['Google Passwords.csv'])
    rmSync(path.join(downloads, 'Google Passwords.csv'))
    await run(`$('#downloads .glass-close')?.click(); gBrowser.selectedTab = tabs().at(-1); gBrowser.selectedBrowser.focus(); await wait(200)`)
  })

  await t.test('the passwords come straight from the page, and no file is written', async () => {
    await turnTo(-1)
    await pressExport()
    const seen = await run(`await until(() => card().querySelector('.set-panel')); await until(() => button("Close Google's page", card())); await wait(1200); return { rows: rows(card()), kept: await keys(), saved: await saved() - 1, keyboard: document.activeElement === gBrowser.selectedBrowser }`)
    assert.deepEqual(seen, {
      rows: [
        ['2 passwords came over', 'The file has a second password for: two.test. The first one counts.', 'One is for an app on a phone and is not needed here.', 'One note did not come, because we keep no notes here.'],
        ['One password is not the one that you had here', 'one.test'],
      ],
      kept: ['https://one.test maria older', 'https://shop.test  no name', 'https://two.test maria second'],
      saved: 0,
      // Whoever is in the page stays in it.
      keyboard: true,
    })
    assert.deepEqual(readdirSync(downloads), [])
  })

  await t.test('the person says which of two passwords counts, and can take that back', async () => {
    const seen = await run(`
      const main = card().querySelectorAll('.set-panel .primary').length
      await push('Use the new one', card()); await until(() => button('Undo', card())); const after = (await keys())[0]
      await push('Undo', card()); await until(() => button('Use the new one', card())); const back = (await keys())[0]
      await push('Use the new one', card()); await until(() => button('Undo', card()))
      return { main, after, back, again: (await keys())[0] }`)
    const [mine, theirs] = ['https://one.test maria older', 'https://one.test maria first, with "signs" in it']
    assert.deepEqual(seen, { main: 0, after: theirs, back: mine, again: theirs })
  })

  await t.test('taking them back leaves those that were here, and says what went', async () => {
    const seen = await run(`await push('Take them back', card()); await wait(700); await push('Yes, remove them', card()); await wait(500); return { rows: rows(card()), kept: await keys() }`)
    assert.deepEqual(seen, { rows: [['Removed: 2 passwords'], ['The new one is in use']], kept: ['https://one.test maria first, with "signs" in it'] })
  })

  await t.test('a page that only looks like it gets nothing, and no other file takes the place of what came', async () => {
    await turnTo(-1)
    await browser.goto(`http://localhost:${port}/options`)
    await pressExport()
    const seen = await run(`await until(async () => (await saved()) === 2); await wait(3000); return { kept: (await keys()).length, saved: await saved(), first: rows(card())[0] }`)
    assert.deepEqual(seen, { kept: 1, saved: 2, first: ['Removed: 2 passwords'] })
  })

  await t.test('with the card the page goes too, and our window is back', async () => {
    const seen = await run(`gBrowser.removeTab(tabs().at(-1)); await wait(400); return { card: Boolean(card()), isAway: win().hasAttribute('away'), pages: tabs().map(tab => tab.label) }`)
    assert.deepEqual(seen, { card: false, isAway: false, pages: ['Page one', 'Page two', 'Page three', 'Page passwords'] })
  })

  await t.test('afterwards nothing of ours stands in that page any more', async () => {
    await turnTo(0)
    await browser.goto(`${origin}/options`)
    await pressExport()
    const seen = await run(`await until(async () => (await saved()) === 3); return { kept: (await keys()).length, saved: await saved() }`)
    assert.deepEqual(seen, { kept: 1, saved: 3 })
  })

  await t.test('what Google refuses is said, with another way, and goes away when it works after all', async () => {
    const seen = await run(`
      $('#downloads .glass-close')?.click()
      await push("From Google's page", win()); ${LISTEN} await push('Open the page', card()); await until(() => gBrowser.selectedTab.label === 'Page passwords')
      go('https://accounts.google.com/v3/signin/rejected?x=1'); const refused = [card().querySelector('.moving-trouble strong').textContent, buttons(card())]
      go('https://accounts.google.com/v3/signin/identifier'); const back = steps(card()).length
      gBrowser.removeTab(gBrowser.selectedTab); await wait(300)
      return { refused, back }`)
    assert.deepEqual(seen, { refused: ['Google did not accept a sign-in from here', ['Bring them from Chrome']], back: 2 })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test("what comes from Google's page more than once, from another window, or too late", { timeout: 60_000 }, async t => {
  const { browser, turnTo, run } = await begin(t, { pages: { '/options': exportPage(`url,username,password\n${Array.from({ length: 200 }, (_, at) => `https://site${at}.test/,maria,secret ${at}`).join('\n')}\n`) } })
  const openPage = () => run(`if (!win()) await open(); ${LISTEN} window.goTo = go; await push("From Google's page", win()); await push('Open the page', card()); await until(() => gBrowser.selectedTab.label === 'Page passwords'); await wait(300)`)
  const pressExport = async (times = 1) => {
    await turnTo(-1)
    await browser.page(`for (let at = 0; at < ${times}; at++) document.getElementById('export').click()`)
  }

  await t.test('whoever presses twice gets them once, and the way back stays', async () => {
    await openPage()
    await pressExport(2)
    const seen = await run(`await until(() => rows(card()).length === 2, 20000); const told = rows(card()), ways = buttons(card()); await push('Take them back', card()); await wait(700); await push('Yes, remove them', card()); await until(() => rows(card())[1][0].startsWith('Removed'), 15000); return { told, ways, after: rows(card()), left: (await keys()).length }`)
    assert.deepEqual(seen, {
      told: [['You had all of them already'], ['200 passwords came over']],
      ways: ['Take them back', "Close Google's page"],
      after: [['You had all of them already'], ['Removed: 200 passwords']],
      left: 0,
    })
  })

  await t.test('beside another page the card does not speak of Google', async () => {
    await run(`gBrowser.removeTab(gBrowser.selectedTab); await until(() => !card())`)
    await openPage()
    const seen = await run(`
      const google = gBrowser.selectedTab, words = () => card().querySelector('.moving').textContent
      gBrowser.selectedTab = tabs()[0]; await wait(100); const there = [words(), steps(card()).length]
      // What Google says meanwhile is told when somebody is back there.
      await push("Go to Google's page", card()); await wait(200); return { there, back: gBrowser.selectedTab === google, then: steps(card()).length }`)
    assert.deepEqual(seen, { there: ["The page that you see now is not the one that we openedGo to Google's page", 0], back: true, then: 2 })
  })

  await t.test("as a small window Google's page is still there, until somebody puts it away", async () => {
    const seen = await run(`
      const google = gBrowser.selectedTab; google.querySelector('.tab-window').click(); await wait(300); const small = [shape(google), steps(card()).length]
      await press(panel(google).querySelector('.glass-minimise')); await wait(300); const away = [google.hasAttribute('away'), steps(card()).length]
      await push("Go to Google's page", card()); await wait(300); const back = [gBrowser.selectedTab === google, google.hasAttribute('away'), steps(card()).length]
      google.querySelector('.tab-window').click(); await wait(300); return { small, away, back, then: shape(google) }`)
    assert.deepEqual(seen, { small: ['window', 2], away: [true, 0], back: [true, false, 2], then: 'full' })
  })

  await t.test('what has come stays in sight, whatever Google says afterwards', async () => {
    await run(`gBrowser.removeTab(gBrowser.selectedTab); await until(() => !card())`)
    await openPage()
    await pressExport()
    const seen = await run(`await until(() => rows(card())[0]?.[0] === '200 passwords came over', 20000); await until(() => button('Take them back', card())); window.goTo('https://passwords.google.com/error/sync-off'); const refused = [Boolean(card().querySelector('.moving-trouble')), buttons(card())]; window.goTo('https://passwords.google.com/options'); return { refused, then: buttons(card()) }`)
    const ways = ['Take them back', "Close Google's page"]
    assert.deepEqual(seen, { refused: [false, ways], then: ways })
    await run(`await push('Take them back', card()); await push('Yes, remove them', card()); await until(() => rows(card())[0][0].startsWith('Removed'), 15000)`)
  })

  await t.test('the page can go on in a window of its own, and the card goes when it is closed there', async () => {
    const isThere = await run(`window.other = gBrowser.replaceTabWithWindow(gBrowser.selectedTab); await until(() => window.other.gBrowserInit?.delayedStartupFinished && window.other.gBrowser.selectedTab.label === 'Page passwords'); await wait(500); return Boolean(card())`)
    await pressExport()
    // The code of a test runs in the window whose page was used last.
    await turnTo(0)
    const seen = await run(`await until(() => rows(card())[0]?.[0] === '200 passwords came over', 20000); const [told] = rows(card()), here = (await keys()).length; window.other.close(); await until(() => !card()); return { told, here, isGone: !card() }`)
    assert.deepEqual([isThere, seen], [true, { told: ['200 passwords came over'], here: 200, isGone: true }])
  })

  await t.test('whoever closes the page before they are all here still sees what came', async () => {
    await run(`await Services.logins.removeAllUserFacingLoginsAsync()`)
    await openPage()
    await pressExport()
    const seen = await run(`await until(() => card().textContent.includes('Please wait') || rows(card()).length); const early = (await keys()).length < 200; gBrowser.removeTab(gBrowser.selectedTab); await until(own, 20000); return { early, isGone: !card(), told: rows(own()), ways: buttons(own()), here: (await keys()).length }`)
    assert.deepEqual(seen, { early: true, isGone: true, told: [['200 passwords came over']], ways: ['Take them back'], here: 200 })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('without any other browser there is still a way', { timeout: 60_000 }, async t => {
  const { browser, run } = await beside(t, undefined, { pages: { '/writing': WRITING }, settings: { 'browser.download.improvements_to_download_panel': true } })
  const seen = await run(`
    const { GOOGLE } = ChromeUtils.importESModule('resource://custom/actors/PasswordsParent.sys.mjs')
    Object.assign(GOOGLE, { origin: args[0], pages: 'http://127.0.0.1/*', start: args[0] + '/two' })
    await open(); const first = [lines(win())[0], buttons(win()).slice(0, 2)]
    await push("From Google's page", win()); const who = card().querySelector('header p').textContent; ${LISTEN} await push('Open the page', card()); await until(() => gBrowser.selectedTab.label === 'Page two' && heard)
    go('https://accounts.google.com/v3/signin/rejected')
    await push('Bring them from a file', card()); await until(() => $('#moving-passwords'))
    return { first, who, title: $('#moving-passwords h3').textContent }`, new URL(browser.web.url).origin)
  assert.deepEqual(seen, {
    first: [['No other browser was found on this computer'], ["From Google's page", 'From a file']],
    who: 'Sign in there with your account.',
    title: 'Choose the file with your passwords',
  })
  // The downloads do not open over the window that waits for this very file.
  await browser.goto(`${browser.web.url}writing`)
  await browser.page(`save('Mine.csv', 'url,username,password\\nhttps://mine.test/,maria,1\\n')`)
  const found = await run(`const own = $('#moving-passwords'); const one = await until(() => button('Bring it', own)); return { isFree: one.contains(document.elementFromPoint(...middle(one))), downloads: Boolean($('#downloads')) }`)
  assert.deepEqual(found, { isFree: true, downloads: false })
  assert.deepEqual(await complaints(browser), [])
})
