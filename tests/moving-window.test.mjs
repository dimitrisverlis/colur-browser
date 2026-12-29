// The window for moving in, and the same as a question of the setup guide: what a person reads and presses there.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { skip } from './lib/keys.mjs'
import { beside as besideOld, DAY } from './lib/moving.mjs'
import { oldBrowser, placeOf } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

const now = Date.now()
const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long' }).format(now)
const FROM_MARIA = `From Chrome  ·  maria@mail.test  ·  ${day}`
/** Below what came a second time. */
const STAYS = 'What you delete there is not deleted here.'

const person = (name, mail, days) => ({ name: 'Person', gaia_name: name, user_name: mail, gaia_id: mail, active_time: (now - days * DAY) / 1000 })
const MARIA = person('Maria P.', 'maria@mail.test', 0)
const page = (title, days = 9) => ({ title, address: `https://${title.toLowerCase()}.test/`, added: now - days * DAY, guid: title })
const PHONE = ['Also the pages that I open on my phone', 'And on other computers with the same account.']
const FOLLOW = ['Keep bringing what is new', 'By itself, every few minutes.']
const PASSWORDS = ['Passwords', 'Only you can bring them, with a few presses.']
const ASKED = ['The account in Chrome is not the same any more. Before it was maria@mail.test.', 'Shall what is there now come here too?']

/** Our window beside a Chrome with two people and an Edge with one. */
async function beside(t, how) {
  const { old, ...rest } = await besideOld(
    t,
    data => {
      const chrome = oldBrowser(data, { Default: MARIA, 'Profile 1': person('Nikos', 'nikos@mail.test', 40) })
      const edge = oldBrowser(data, { Default: { name: 'Person 1', active_time: (now - 3 * DAY) / 1000 } }, 'Edge')
      chrome.people.Default.favourites({ bar: [page('One'), page('Two')], other: [{ title: 'Settings', address: 'chrome://settings/' }] })
      chrome.people['Profile 1'].favourites({ bar: [page('Nikos')] })
      edge.people.Default.favourites({ bar: [page('Three')] })
      chrome.people.Default.visits([1, 2, 3, 4].flatMap(days => ['bank', 'mail'].map(site => ({ address: `https://${site}.test/`, title: site, time: now - days * DAY - 1000 }))).sort((a, b) => a.time - b.time))
      chrome.people.Default.visits([{ address: 'https://once.test/', time: now - 5000 }])
      return chrome
    },
    how,
  )
  return { chrome: old, maria: old.people.Default, ...rest }
}

test('the window for moving in', { timeout: 100_000 }, async t => {
  const { browser, chrome, maria, run } = await beside(t)

  await t.test('it asks one question, with whoever was there last ready', async () => {
    const seen = await run(`await open(); return { heading: heading(win()), lines: lines(win()), buttons: buttons(win()), main: win().querySelectorAll('.primary').length }`)
    assert.deepEqual(seen, {
      heading: 'Shall we bring your things over?',
      lines: [['Maria P.', 'maria@mail.test  ·  Chrome  ·  opened today'], PHONE, PASSWORDS, ['From another account or browser']],
      buttons: [PHONE.join(''), 'Bring them', "From Google's page", 'From Chrome', 'From another account or browser'],
      main: 1,
    })
  })

  await t.test('somebody else can be chosen instead, and one without an account is not asked about a phone', async () => {
    const seen = await run(`
      await press('#moving .moving-more'); const others = lines(win()).slice(4).map(([name]) => name)
      await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Edge')))
      const chosen = lines(win()), keyboard = document.activeElement.textContent
      await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Maria')))
      return { others, chosen: chosen.map(([name]) => name), keyboard, back: lines(win())[0][0] }`)
    assert.deepEqual(seen, { others: ['Person 1', 'Nikos', 'From your Google account', 'From a Mozilla account', 'From a file with favourites'], chosen: ['Person 1', 'Passwords', 'From another account or browser'], keyboard: 'Bring them', back: 'Maria P.' })
  })

  await t.test('afterwards it says what came and what did not, and offers what is still missing', async () => {
    // Two home pages are open behind it all the time, and one of them is asleep.
    await run(`
      const [asleep, awake] = [0, 1].map(() => gBrowser.addTrustedTab('about:home')); await wait(1000)
      gBrowser.selectedTab = asleep; await wait(400); gBrowser.selectedTab = awake; await wait(400); gBrowser.discardBrowser(asleep, true); await wait(300)`)
    const seen = await run(`await push('Bring them', win()); await came(win()); await wait(300); return { heading: heading(win()), lines: lines(win()), sites: [...win().querySelectorAll('.moving-sites button')].map(one => one.textContent).sort(), heard: win().querySelector('[role="status"]').textContent, keyboard: document.activeElement.id }`)
    assert.deepEqual(seen, {
      heading: 'Your things are here',
      lines: [['2 favourites and 9 visits to pages came over', FROM_MARIA, 'One did not come, because it does not open here.'], PHONE, FOLLOW, PASSWORDS, ['From another account or browser']],
      // Where somebody was only once is not a place where they go often.
      sites: ['bank.test', 'mail.test'],
      heard: '2 favourites and 9 visits to pages came over',
      // No button has it by itself, so that a second press of Enter does nothing.
      keyboard: 'moving',
    })
  })

  await t.test('the home page shows where somebody goes, and not what they kept long ago', async () => {
    await run(`$('#moving .glass-close').click(); await wait(600)`)
    await browser.send('Marionette:SetContext', { value: 'content' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles).at(-1), focus: false })
    const names = await browser.page(`return [...document.querySelectorAll('a, button')].map(one => one.textContent.trim()).filter(name => ['One', 'Two', 'bank.test', 'mail.test'].includes(name)).sort()`)
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles)[0], focus: false })
    await run(`for (const tab of tabs().slice(-2)) gBrowser.removeTab(tab); await open()`)
    assert.deepEqual(names, ['bank.test', 'mail.test'])
  })

  await t.test('another account of the same browser has to wait and says why, and another browser has not', async () => {
    const seen = await run(`await press('#moving .moving-more'); const people = [...win().querySelectorAll('button.set-row')].filter(one => one.querySelector('.moving-face')).map(one => [one.querySelector('strong').textContent, one.disabled]); const why = win().querySelector('.moving-why').textContent; await press('#moving .moving-more'); return { people, why, keyboard: document.activeElement.classList.contains('moving-more') }`)
    assert.deepEqual(seen, {
      people: [
        ['Person 1', false],
        ['Nikos', true],
      ],
      why: 'A second account of the same browser cannot come here, because your things would get mixed up.',
      keyboard: true,
    })
  })

  await t.test('opened again it says the same, brings only what is new, and says when that was nothing', async () => {
    const first = await run(`await openAgain(); const known = lines(win())[0][0]; await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0] === 'There was nothing new'); return [known, lines(win())[0][0]]`)
    assert.deepEqual(first, ['2 favourites and 9 visits to pages came over', 'There was nothing new'])
    maria.favourites({ bar: [{ ...page('One'), title: 'One, renamed' }, page('Two'), page('Four', 0)] })
    const second = await run(`await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('1 ')); return lines(win())[0]`)
    assert.deepEqual(second, ['1 favourite came over', FROM_MARIA, '1 favourite changed here too.', STAYS])
    maria.favourites({ bar: [page('One'), page('Two'), page('Four', 0)] })
    const third = await run(`await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('1 ')); return lines(win())[0]`)
    assert.deepEqual(third, ['1 favourite changed here too', FROM_MARIA, STAYS])
  })

  await t.test('the pages of the phone come as soon as somebody turns that on, and from then on every time', async () => {
    maria.visits([{ address: 'https://phone.test/', time: now - 3000, device: 'phone' }])
    const seen = await run(`await openAgain(); const line = () => [...win().querySelectorAll('[role="switch"]')][0]; const before = line().ariaChecked; await press(line()); await until(() => lines(win())[0]?.[0].startsWith('1 visit')); return { before, first: lines(win())[0][0], after: line().ariaChecked }`)
    assert.deepEqual(seen, { before: 'false', first: '1 visit to a page came over', after: 'true' })
    maria.visits([{ address: 'https://phone.test/next', time: now - 2000, device: 'phone' }])
    const next = await run(`await openAgain(); const line = () => [...win().querySelectorAll('[role="switch"]')][0]; const isOn = line().ariaChecked; await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('1 visit')); const first = lines(win())[0][0]; await press(line()); await openAgain(); return { isOn, first, off: line().ariaChecked }`)
    assert.deepEqual(next, { isOn: 'true', first: '1 visit to a page came over', off: 'false' })
  })

  await t.test('it asks before the things of somebody else come here, and does not look into them before', async () => {
    // She signs in there while the window is open here.
    await run(`await openAgain(); await wait(300); const phone = win().querySelector('.moving [role="switch"]'); if (phone.ariaChecked !== 'true') { await press(phone); await came(win()); await openAgain() }`)
    chrome.names({ Default: person('Eleni', 'eleni@mail.test', 0) })
    const early = await run(`
      const phone = () => win().querySelector('.moving [role="switch"]'), asked = async () => { await until(() => button('Yes, bring them', win())); return [lines(win())[0][0], win().querySelector('.moving-heard').textContent, document.activeElement.textContent] }
      await push('Bring what is new', win()); const first = await asked(); await push('No', win())
      // The same for the pages of the phone. After a no the switch is off again.
      if (phone().ariaChecked !== 'true') throw new Error('It was off already')
      await press(phone()); await wait(200); const off = phone().ariaChecked; await push('Bring what is new', win()); await asked(); const meanwhile = phone().ariaChecked; await push('No', win())
      await press(phone()); const second = await asked(); await push('No', win()); return { first, second, off: [off, meanwhile], left: phone().ariaChecked }`)
    // Whoever does not see the question hears it, and Enter does not say yes.
    const question = [ASKED[0], ASKED.join(' '), 'No']
    assert.deepEqual(early, { first: question, second: question, off: ['false', 'false'], left: 'false' })
    maria.choices({ download: { prompt_for_download: true } })
    const seen = await run(`
      await openAgain(); await wait(600); const settings = Boolean(panelOf('Settings'))
      await push('Bring what is new', win()); await until(() => button('Yes, bring them', win())); const asked = lines(win())[0]
      await push('No', win()); await wait(200); const after = lines(win())[0][0]
      await push('Bring what is new', win()); await push('Yes, bring them', win()); await until(() => panelOf('Settings'))
      // The way to Google's page is hers now as well.
      await push("From Google's page", win()); const who = card().querySelector('header p').textContent; $('#google-passwords .glass-close').click(); return { settings, asked, after, who }`)
    assert.deepEqual(seen, { settings: false, asked: ASKED, after: '3 favourites and 11 visits to pages came over', who: 'Sign in there with the account eleni@mail.test.' })
    maria.choices({})
    chrome.names({ Default: MARIA, 'Profile 1': person('Nikos', 'nikos@mail.test', 40) })
    await run(`await openAgain(); await push('Bring what is new', win()); await push('Yes, bring them', win()); await came(win())`)
  })

  await t.test('a question that is open stays open when the small pictures come', async () => {
    const seen = await run(`
      await openAgain(); const yes = () => [...win().querySelectorAll('button')].find(one => one.textContent === 'Yes, remove them'); await push('Take them back', win()); const asked = yes()
      Services.obs.notifyObservers(null, 'custom-moved-in', 'pictures'); Services.obs.notifyObservers(null, 'custom-moved-in', 'done'); await wait(700)
      return { same: Boolean(asked) && asked === yes(), keyboard: document.activeElement.textContent }`)
    assert.deepEqual(seen, { same: true, keyboard: 'No' })
  })

  await t.test('taking it back asks once more, and then the question is there again', async () => {
    const seen = await run(`await push('Yes, remove them', win()); await until(() => heading(win()).startsWith('Shall')); return { said: said(), first: lines(win())[0][0] }`)
    assert.deepEqual(seen, { said: 'Removed: 3 favourites and 11 visits to pages', first: 'Maria P.' })
  })

  await t.test('locked favourites lead to what has to be pressed over there, and stay in mind until they are here', async () => {
    maria.remove('Bookmarks')
    writeFileSync(path.join(maria.folder, 'EncryptedBookmarks2'), 'v20')
    const seen = await run(`
      await push('Bring them', win()); await came(win())
      const first = [heading(win()), lines(win())[1]]
      await openAgain(); const again = [heading(win()), lines(win())[1]]
      await push('Show me', win()); await until(() => $('#moving-favourites'))
      const own = $('#moving-favourites')
      return { first, again, title: own.querySelector('h2').textContent, steps: steps(own) }`)
    const locked = ['Not everything came over', ['The favourites are locked there', 'You can get them out there yourself, with a few presses.']]
    assert.deepEqual([seen.first, seen.again, seen.title], [locked, locked, 'Favourites from a file'])
    // The first step depends on whether there is a Chrome on this computer (tests/moving-passwords.test.mjs).
    assert.deepEqual(seen.steps.slice(1), [
      'Press on the address at the top, then Ctrl V and Enter.The address is: chrome://bookmarks',
      'Press the three dots inside the page, at its top right, then Export bookmarks. Save the file where it suggests.Not the dots of the window, which are higher up.',
      'Come back hereWe will find the file as soon as it is saved.Choose the file',
    ])
  })

  await t.test('files that cannot be read are told as that, also when the window is opened again', async () => {
    maria.remove('EncryptedBookmarks2', 'History')
    for (const name of ['Bookmarks', 'History']) writeFileSync(path.join(maria.folder, name), 'nobody can read this. '.repeat(60))
    const seen = await run(`
      $('#moving-favourites .glass-close').click(); await openAgain(); await push('Take them back', win()); await wait(700); await push('Yes, remove them', win()); await until(() => heading(win()).startsWith('Shall'))
      await push('Bring them', win()); await came(win()); const first = [heading(win()), lines(win())[0]]
      await openAgain(); return { first, again: [heading(win()), lines(win())[0]], button: buttons(win())[0] }`)
    const told = ['Not everything came over', ['The favourites could not be read', FROM_MARIA, 'The history could not be read.']]
    assert.deepEqual(seen, { first: told, again: told, button: 'Try again' })
  })

  await t.test('nothing is called missing or empty that was only here before', async () => {
    maria.remove('History')
    maria.favourites({ bar: [page('One')] })
    const seen = await run(`
      await push('Try again', win()); await came(win()); await push('Take it back', win()); await wait(700); await push('Yes, remove it', win()); await until(() => heading(win()).startsWith('Shall'))
      await PlacesUtils.history.clear(); await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://one.test/', title: 'Mine' })
      await push('Bring them', win()); await came(win()); return [heading(win()), lines(win())[0][0]]`)
    assert.deepEqual(seen, ['Your things are here', 'Nothing new came from there'])
    maria.favourites({})
    const empty = await run(`await bookmarks.eraseEverything(); await IOUtils.remove(PathUtils.join(PathUtils.profileDir, 'moved-in.sqlite')); await openAgain(); await push('Bring them', win()); await came(win()); return [heading(win()), lines(win())[0][0]]`)
    assert.deepEqual(empty, ['Nothing came over', 'There was nothing there that opens here'])
  })

  await t.test('before anything goes it says how much, and that can be more than what came the last time', async () => {
    maria.favourites({ bar: [page('One'), page('Two'), page('Three')] })
    await run(`await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('3 '))`)
    maria.favourites({ bar: [page('One'), page('Two'), page('Three'), page('Four')] })
    const seen = await run(`
      await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('1 ')); const now = lines(win())[0][0]
      await bookmarks.update({ guid: (await find('Two')).guid, title: 'My two' })
      await push('Take them back', win()); await until(() => button('No', win())); const asked = lines(win())[0], heard = document.activeElement.ariaDescribedByElements?.[0].textContent.startsWith('3 favourites will go')
      await push('No', win()); const back = lines(win())[0][0]
      await push('Take them back', win()); await push('Yes, remove them', win()); await until(() => heading(win()).startsWith('Shall')); return { now, asked, heard, back, said: said(), left: (await kept()).bar }`)
    assert.deepEqual(seen, {
      now: '1 favourite came over',
      asked: ['3 favourites will go', 'That is everything from there, and not only what came the last time.', 'What you changed yourself will stay.'],
      heard: true,
      back: '1 favourite came over',
      said: 'Removed: 3 favourites  ·  What you changed yourself has stayed.',
      left: ['My two'],
    })
    maria.favourites({})
    await run(`await bookmarks.eraseEverything(); await push('Bring them', win()); await came(win())`)
  })

  await t.test('what was deleted here comes again only for whoever asks for it', async () => {
    maria.favourites({ bar: [page('One'), page('Two')] })
    const seen = await run(`
      await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[0]?.[0].startsWith('2 '))
      await bookmarks.remove((await find('One')).guid); await openAgain(); await push('Bring what is new', win()); await until(() => lines(win())[1]?.[0].startsWith('You deleted')); const told = lines(win()).slice(0, 2)
      await push('Bring it too', win()); await until(() => lines(win())[0]?.[0] === '1 favourite came over'); return { told, bar: (await kept()).bar }`)
    assert.deepEqual(seen, { told: [['There was nothing new', FROM_MARIA, STAYS], ['You deleted one of them here', 'It does not come again, unless you want it.']], bar: ['Two', 'One'] })
  })

  await t.test('two browsers each keep their way to the passwords', async () => {
    const seen = await run(`
      await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Edge')))
      const ways = () => buttons(panelOf('Passwords')); const chosen = ways(); await push('Bring them', win()); await came(win()); return { chosen, both: ways() }`)
    assert.deepEqual(seen, { chosen: ['From Edge'], both: ["From Google's page", 'From Chrome', 'From Edge'] })
  })

  await t.test('nothing else went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the window while much is coming', { timeout: 60_000 }, async t => {
  const { browser, maria, run } = await beside(t)
  maria.visits(Array.from({ length: 12_000 }, (_, at) => ({ address: `https://many-${at % 900}.test/`, title: 'Many', time: now - 9 * DAY + at * 1000 })))
  // As the engine sees a key that somebody holds down.
  const HOLD = `const hold = async (words, from) => { const one = await until(() => button(words, from)); one.focus(); const key = more => hands.synthesizeKey('VK_RETURN', more, window); key({ type: 'keydown' }); for (let at = 0; at < 25; at++) { await wait(33); key({ type: 'keydown', repeat: true }) } key({ type: 'keyup' }) };`

  await t.test('a key that is held down brings them and does not stop them again', async () => {
    const seen = await run(`${HOLD} await open(); await hold('Bring them', win()); const early = heading(win()); await wait(700); await hold('Bring them', win()); await came(win()); return [early, heading(win()), lines(win())[0][0]]`)
    // Whoever still holds it from opening the window has not read the question.
    assert.deepEqual(seen, ['Shall we bring your things over?', 'Your things are here', '2 favourites and 12,009 visits to pages came over'])
  })

  await t.test('closed and opened again on the way it shows how far it is, and what was stopped can go on', async () => {
    const seen = await run(`
      await push('Take them back', win()); await wait(700); await push('Yes, remove them', win()); await until(() => heading(win()).startsWith('Shall'), 20000)
      await push('Bring them', win()); await until(() => going.work?.done >= 1000)
      $('#moving .glass-close').click(); const started = Date.now(); await open(); const isQuick = Boolean(going.work) && Date.now() - started < 3000
      const during = [heading(win()), Boolean(win().querySelector('progress'))]
      await push('Stop', win()); await came(win())
      const stopped = [heading(win()), lines(win())[0].at(-1)]
      await openAgain(); const again = lines(win())[0].at(-1)
      await push('Bring the rest', win()); await until(() => heading(win()) === 'Your things are here', 20000)
      await openAgain(); return { isQuick, during, stopped, again, all: lines(win())[0][0] }`)
    assert.deepEqual(seen, {
      isQuick: true,
      during: ['Your things are coming over', true],
      stopped: ['Not everything came over', 'Not all of your history has come yet.'],
      again: 'Not all of your history has come yet.',
      all: '2 favourites and 12,009 visits to pages came over',
    })
  })

  await t.test('while it is taken back nobody can press any more, and another window says so too', async () => {
    const seen = await run(`
      await push('Take them back', win()); await wait(700); await push('Yes, remove them', win()); const during = [heading(win()), buttons(win())]
      await openAgain(); const again = heading(win()); const isBusy = Boolean(going.work); await until(() => heading(win()).startsWith('Shall'), 20000)
      await push('Bring them', win()); await until(() => heading(win()) === 'Your things are here', 20000); return { during, again: isBusy ? again : 'What came over is leaving' }`)
    assert.deepEqual(seen, { during: ['What came over is leaving', []], again: 'What came over is leaving' })
  })

  await t.test('whoever has closed it hears of it when all of it is here', async () => {
    const seen = await run(`await push('Take them back', win()); await wait(700); await push('Yes, remove them', win()); await until(() => heading(win()).startsWith('Shall'), 20000); await push('Bring them', win()); await wait(200); $('#moving .glass-close').click(); return until(() => said()?.includes('came over') && said(), 20000)`)
    assert.equal(seen, '2 favourites and 12,009 visits to pages came over')
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('whoever has gone on is told what is missing, and not that there was nothing', { timeout: 60_000 }, async t => {
  const { maria, run } = await beside(t)
  for (const name of ['Bookmarks', 'History']) writeFileSync(path.join(maria.folder, name), 'nobody can read this. '.repeat(60))
  // The guide stands at the same question. What comes in the one window is not asked for in the other any more.
  const seen = await run(`
    await fromSettings('Guide'); await until(() => guide()?.querySelector('.guide-button.primary')); for (let at = 0; at < 2; at++) { await push('Continue', guide()); await wait(300) } await until(() => guide().querySelector('.moving-go'))
    await open(); await push('Bring them', win()); $('#moving .glass-close').click(); const words = await until(() => said())
    await until(() => !guide().querySelector('.moving-go') && !guide().querySelector('progress') && heading(guide()).startsWith('Not')); return { words, asks: Boolean(guide().querySelector('.moving-go')), title: heading(guide()) }`)
  assert.deepEqual(seen, { words: 'The favourites could not be read  ·  The history could not be read', asks: false, title: 'Not everything came over' })
})

test('somebody with an empty account, one that is new there, and a window that is closed', { timeout: 60_000 }, async t => {
  const { browser, chrome, maria, run } = await beside(t)

  await t.test('an account in which there was nothing does not stand in the way of the others', async () => {
    maria.remove('History')
    maria.favourites({})
    maria.choices({ download: { prompt_for_download: true } })
    const seen = await run(`
      await open(); await push('Bring them', win()); await came(win()); const nothing = lines(win())[0][0]
      // Their settings can still be there.
      const settings = Boolean(await until(() => panelOf('Settings')))
      await press('#moving .moving-more'); const other = [...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Nikos')); const isFree = !other.disabled
      await press(other); await push('Bring them', win()); await came(win()); return { nothing, settings, isFree, first: lines(win())[0], ways: buttons(panelOf('Passwords')), bar: (await kept()).bar }`)
    assert.deepEqual(seen, { nothing: 'There was nothing there that opens here', settings: true, isFree: true, first: ['1 favourite came over', `From Chrome  ·  nikos@mail.test  ·  ${day}`], ways: ["From Google's page", 'From Chrome'], bar: ['Nikos'] })
  })

  await t.test('from then on it is that account which has to wait, in its own row too', async () => {
    maria.favourites({ bar: [page('One')] })
    const seen = await run(`
      await openAgain(); await wait(300); const own = [...win().querySelectorAll('.moving .set-panel')].find(one => one.textContent.includes('maria@')), rowsOf = [...own.querySelectorAll('.set-row')], at = rowsOf.findIndex(one => one.textContent.includes('maria@')), next = rowsOf.findIndex(one => one.textContent.includes('nikos@'))
      const mine = rowsOf.slice(at, next > at ? next : undefined)
      return { ways: mine.flatMap(buttons), switches: mine.filter(one => one.matches('[role="switch"]') || one.querySelector('[role="switch"]')).length, isNikos: next >= 0, bar: (await kept()).bar }`)
    assert.deepEqual(seen, { ways: [], switches: 0, isNikos: true, bar: ['Nikos'] })
    maria.favourites({})
  })

  await t.test('somebody who signs in there for the first time is not told that they were somebody else', async () => {
    const seen = await run(`
      await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Edge'))); await push('Bring them', win()); await came(win()); return lines(win())[0][0]`)
    assert.equal(seen, '1 favourite came over')
    // Edge had no account until now.
    const edge = path.join(placeOf(chrome.where, 'Edge'), 'Local State')
    writeFileSync(edge, JSON.stringify({ profile: { info_cache: { Default: person('Eleni', 'eleni@mail.test', 0) } } }))
    const asked = await run(`await openAgain(); await push('Bring what is new', win()); await until(() => button('Yes, bring them', win())); const words = lines(win())[0]; await push('No', win()); return words`)
    assert.deepEqual(asked, ['There is now an account in Edge: eleni@mail.test.', ASKED[1]])
  })

  await t.test('before one of two is taken back it says what stays for the other, and nothing contradicts itself', async () => {
    // The one that came from Edge is in Chrome too.
    chrome.people['Profile 1'].favourites({ bar: [page('Nikos'), page('Three')] })
    const seen = await run(`
      const row = name => [...win().querySelectorAll('.moving .set-row')].find(one => one.textContent.includes(name)), ask = async name => { await push('Take it back', row(name)); await until(() => button('No', win())); const words = row('will'), seen = [[...words.querySelectorAll('.set-words > *')].map(one => one.textContent), buttons(words).slice(-2)]; await push('No', win()); return seen }
      const before = await ask('From Edge'); await push('Bring what is new', row('nikos@')); await until(() => lines(win())[0][0] === 'There was nothing new' && row('From Edge')); await openAgain(); return { before, after: await ask('From Edge') }`)
    assert.deepEqual(seen, {
      before: [['1 favourite will go'], ['No', 'Yes, remove it']],
      after: [['Nothing will go', 'One will stay, because it also came from elsewhere.'], ['No', 'Yes, take it off the list']],
    })
    maria.favourites({ bar: [page('Three')] })
  })

  await t.test('whoever closes the whole browser window on the way hears in another one that everything has come', async () => {
    maria.visits(Array.from({ length: 9000 }, (_, at) => ({ address: `https://late-${at % 900}.test/`, title: 'Late', time: now - 9 * DAY + at * 1000 })))
    // An account of its own, so that it can come: the others go first.
    await run(`for (const { id } of await whatCame()) await takeBack(id); await bookmarks.eraseEverything(); window.other = OpenBrowserWindow(); await new Promise(resolve => window.other.addEventListener('load', resolve, { once: true })); await window.other.delayedStartupPromise; window.focus(); await wait(300); await openAgain(); await until(() => button('Bring them', win())); if (!lines(win())[0][0].startsWith('Maria')) { await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Maria'))) }
      await push('Bring them', win()); await until(() => going.work?.done >= 500); window.setTimeout(() => window.close(), 100)`)
    await new Promise(resolve => setTimeout(resolve, 400))
    await browser.send('Marionette:SetContext', { value: 'chrome' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles)[0], focus: true })
    const seen = await run(`const words = await until(() => said(), 20000); $('#toast .glass-button').click(); await until(() => win()?.querySelector('.moving .set-panel')); await came(win()); return { words, first: lines(win())[0][0] }`)
    assert.deepEqual(seen, { words: '1 favourite and 9,000 visits to pages came over', first: '1 favourite and 9,000 visits to pages came over' })
    // Also when it went wrong.
    const wrong = await run(`$('#toast .glass-control')?.click(); await wait(200); Services.obs.notifyObservers({ wrappedJSObject: { result: null } }, 'custom-moved-late'); await until(said); return [said(), $('#toast .glass-button').textContent]`)
    assert.deepEqual(wrong, ['That did not work', 'Open'])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('of two empty accounts of one browser the last one is asked for its passwords and settings', { timeout: 60_000 }, async t => {
  const { chrome, maria, run } = await beside(t)
  maria.remove('History')
  for (const one of Object.values(chrome.people)) {
    one.favourites({})
    one.choices({ download: { prompt_for_download: true } })
  }
  const seen = await run(`
    await open(); await push('Bring them', win()); await came(win())
    await press('#moving .moving-more'); await press([...win().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Nikos'))); await push('Bring them', win()); await came(win()); await until(() => panelOf('Settings')); await wait(500)
    return { asked: lines(win()).filter(one => one[1]?.startsWith('From Chrome')).map(one => one[1].split('  ·  ')[1]), ways: buttons(panelOf('Passwords')), settings: [...win().querySelectorAll('.set-panel strong')].filter(one => one.textContent.startsWith('Settings')).length }`)
  assert.deepEqual(seen, { asked: ['nikos@mail.test', 'maria@mail.test'], ways: ["From Google's page", 'From Chrome'], settings: 1 })
})

test('the guide and the window beside each other', { timeout: 60_000 }, async t => {
  const { browser, run } = await beside(t)

  await t.test('of one browser only one person can come, wherever somebody was chosen', async () => {
    const seen = await run(`
      await fromSettings('Guide'); await until(() => guide()?.querySelector('.guide-button.primary')); for (let at = 0; at < 2; at++) { await push('Continue', guide()); await wait(300) } await until(() => guide().querySelector('.moving-go'))
      await press('#guide .moving-more'); await press([...guide().querySelectorAll('button.set-row')].find(one => one.textContent.includes('Nikos'))); const chosen = lines(guide())[0][0]
      await open(); await push('Bring them', win()); await came(win()); await until(() => !guide().querySelector('.moving-go'))
      return { chosen, asks: Boolean(guide().querySelector('.moving-go')), title: heading(guide()), bar: (await kept()).bar }`)
    assert.deepEqual(seen, { chosen: 'Nikos', asks: false, title: 'Your things are here', bar: ['One', 'Two'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('moving in as a question of the guide', { timeout: 60_000 }, async t => {
  const { browser, maria, run } = await beside(t)
  maria.visits(Array.from({ length: 6000 }, (_, at) => ({ address: `https://many-${at % 900}.test/`, title: 'Many', time: now - 9 * DAY + at * 1000 })))
  // Without the program for passwords nobody is asked where these shall stay.
  const AFTER = skip ? 'theme' : 'passwords'
  const MAINS = `const mains = () => [...guide().querySelectorAll('.primary')].map(one => one.textContent);`

  await t.test('it comes third, its own button is the main one, and whoever presses Enter again and again does not begin it unread', async () => {
    const seen = await run(`${MAINS}
      await fromSettings('Guide'); await until(() => guide()?.querySelector('.guide-button.primary'))
      const order = []
      for (let at = 0; at < 2; at++) { order.push(guide().querySelector('.guide-page').dataset.step); await push('Continue', guide()); await wait(200) }
      await until(() => guide().querySelector('.moving .set-panel'))
      order.push(guide().querySelector('.guide-page').dataset.step)
      const keyboard = document.activeElement.textContent
      await key('VK_RETURN'); await wait(100)
      return { order, main: mains(), on: guide().querySelector('.guide-foot button:last-child').textContent, keyboard, hasBegun: Boolean(going.work) }`)
    assert.deepEqual(seen, { order: ['welcome', 'easy', 'moving'], main: ['Bring them'], on: 'Not now', keyboard: 'Bring them', hasBegun: false })
  })

  await t.test('Enter presses it, and whoever goes on and comes back on the way sees how far it is', async () => {
    const seen = await run(`${MAINS}
      await wait(1100); await key('VK_RETURN'); await until(() => going.work?.done >= 1000)
      const during = [mains(), document.activeElement.textContent]
      await key('VK_RETURN'); await wait(300); const next = guide().querySelector('.guide-page').dataset.step
      await push('Back', guide()); await until(() => guide().querySelector('.guide-page').dataset.step === 'moving'); const isBack = Boolean(going.work)
      await came(guide()); await wait(300)
      return { during, next, isBack, heading: heading(guide()), main: mains(), first: lines(guide())[0][0] }`)
    assert.deepEqual(seen, { during: [['Continue'], 'Continue'], next: AFTER, isBack: true, heading: 'Your things are here', main: ['Continue'], first: '2 favourites and 6,009 visits to pages came over' })
  })

  await t.test('whoever comes back later finds the same there, and Enter goes on', async () => {
    const seen = await run(`${MAINS} await push('Continue', guide()); await wait(300); await push('Back', guide()); await until(() => guide().querySelector('.moving .set-panel')); await wait(300); const first = lines(guide())[0][0]; guide().querySelector('.guide-foot .primary').focus(); await key('VK_RETURN'); await wait(300); return { first, main: mains(), step: guide().querySelector('.guide-page').dataset.step }`)
    assert.deepEqual(seen, { first: '2 favourites and 6,009 visits to pages came over', main: ['Continue'], step: AFTER })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
