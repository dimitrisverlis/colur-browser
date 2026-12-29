// What a person sees of their phone: the window for it, the home page, and what to press when nothing comes.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { ago, beside, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

const MARIA = { name: 'Maria', user_name: 'maria@example.test', gaia_name: 'Maria P.', gaia_id: '1', active_time: 2 }
const MINUTE = 60_000
const PHONE = {
  id: 'phone-1',
  name: 'Pixel 9',
  pages: Array.from({ length: 9 }, (_, at) => ({ address: `https://open${at}.test/page`, title: `Open ${at}`, when: Date.now() - (at + 1) * MINUTE })),
}
const LAPTOP = { id: 'laptop-1', name: 'LAPTOP', kind: 'computer', pages: [{ address: 'https://desk.test/sheet', title: 'Sheet', when: Date.now() - MINUTE }] }

const chrome = data => {
  const all = oldBrowser(data, { Default: MARIA })
  const { Default: maria } = all.people
  maria.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }] })
  maria.visits([
    { address: 'https://desk.test/work', title: 'At the desk', time: ago(2) },
    { address: 'https://bread.test/recipe', title: 'Bread', time: Date.now() - 20 * MINUTE, device: PHONE.id },
  ])
  return all
}

const PHONE_WINDOW = `
  const { lookNow: lookOnce } = ChromeUtils.importESModule('resource://custom/follow.sys.mjs')
  // A look that goes on already may have begun before something changed there.
  const lookNow = async () => { await lookOnce(); await lookOnce() }
  const { follow } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
  const phone = () => $('#phone')
  const openPhone = async () => {
    all('.rail-brand').find(one => one.checkVisibility()).click()
    const line = await until(() => all('#menu .menu-line').find(one => one.textContent === 'Phone'))
    await press(line)
    await until(() => phone()?.querySelector('.set-panel'))
  }
  const head = () => phone().querySelector('header h3').textContent
  const lists = () => [...phone().querySelectorAll('.phone-pages')].map(one => [one.querySelector('h4').textContent, ...[...one.querySelectorAll('.glass-title')].map(name => name.textContent)])
  const rows = () => lines(phone()).map(([title]) => title)
  const stepsNow = () => [...phone().querySelectorAll('.moving-steps > li')].map(one => [one.querySelector('strong').textContent, one.hasAttribute('done'), one.querySelector('.set-hint')?.textContent ?? ''])
`
const world = async (t, options) => {
  const one = await beside(t, chrome, options)
  return { ...one, maria: one.old.people.Default, run: (code, ...args) => one.run(PHONE_WINDOW + code, ...args) }
}

/** Only Windows can open Chrome from here, and give it our favourites (system.mjs, bridge.sys.mjs). */
const onWindows = (...rows) => (process.platform === 'win32' ? rows : [])

test('the window for the phone', { timeout: 120_000 }, async t => {
  const { old, maria, run, browser } = await world(t)
  maria.devices([PHONE, LAPTOP])

  await t.test('at first it leads to moving in', async () => {
    const seen = await run(`await openPhone(); const before = [head(), rows()]; await push('Open', phone()); await until(() => win()); return [...before, heading(win())]`)
    assert.deepEqual(seen, ['Together with your phone', ['Bring your things first', 'Is Firefox on your phone?', 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone'], 'Shall we bring your things over?'])
  })

  await t.test('one switch brings what is open on the phone, and what was seen there', async () => {
    const seen = await run(`
      await bring(); $('#moving .glass-close').click(); await openPhone()
      const before = [head(), rows()]
      await press(phone().querySelector('[role="switch"]'))
      await until(() => lists().length === 3)
      return { before, head: head(), lists: lists(), on: phone().querySelector('[role="switch"]').ariaChecked, rows: rows(), followed: Services.prefs.getBoolPref('custom.follow') }`)
    assert.deepEqual(seen, {
      before: ['Together with your phone', ['Bring what I open on my phone', 'Is Firefox on your phone?', 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone']],
      head: 'From your phone',
      lists: [
        ['Open now: Pixel 9', 'Open 0', 'Open 1', 'Open 2', 'Open 3', 'Open 4', 'Open 5'],
        ['Open now: LAPTOP', 'Sheet'],
        ['What you looked at last', 'Bread'],
      ],
      on: 'true',
      // Chrome does not run here.
      rows: ['Bring what I open on my phone', ...onWindows('Open Chrome too'), 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone'],
      followed: true,
    })
  })

  await t.test('the others are one press away, and a page opens beside what is open', async () => {
    const seen = await run(`
      await push('See the other 3', phone())
      const count = phone().querySelectorAll('.phone-pages .glass-row').length
      const before = tabs().length
      const bread = [...phone().querySelectorAll('.glass-page')].find(one => one.textContent.startsWith('Bread'))
      bread.scrollIntoView({ block: 'center' })
      await press(bread)
      await wait(300)
      return [count, tabs().length - before, gBrowser.selectedBrowser.currentURI.spec, gBrowser.userTypedValue].map(String)`)
    assert.deepEqual(seen.slice(0, 2), ['11', '1'])
    assert.ok(seen.slice(2).some(address => address.startsWith('https://bread.test/recipe')), seen.join(' '))
  })

  await t.test('what is new shows by itself in a window that is open', async () => {
    writeFileSync(path.join(old.folder, 'lockfile'), '')
    maria.visits([
      { address: 'https://new.test/one', title: 'Just now', time: Date.now(), device: PHONE.id },
      { address: 'https://desk.test/later', title: 'At the desk later', time: Date.now() },
    ])
    maria.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'New one', address: 'https://one.test/', added: Date.now() }] })
    maria.devices([{ ...PHONE, pages: PHONE.pages.slice(0, 1) }])
    const seen = await run(`gBrowser.removeTab(gBrowser.selectedTab); await openPhone(); await lookNow(); await until(() => lists().length === 2); return [lists(), rows(), (await kept()).bar, (await visited()).map(([url]) => url).filter(url => url.includes('later'))]`)
    assert.deepEqual(seen, [
      [['Open now: Pixel 9', 'Open 0'], ['What you looked at last', 'Just now', 'Bread']],
      ['Bring what I open on my phone', 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone'],
      // Nobody has asked for anything else than the phone.
      ['Mail'],
      [],
    ])
  })

  await t.test('turned off, nothing new comes, and what came stays', async () => {
    const seen = await run(`await press(phone().querySelector('[role="switch"]')); await wait(300); return [phone().querySelector('[role="switch"]').ariaChecked, lists(), (await whatCame())[0].phone]`)
    assert.deepEqual(seen, ['false', [['What you looked at last', 'Just now', 'Bread']], false])
    maria.visits([{ address: 'https://after.test/one', title: 'After that', time: Date.now(), device: PHONE.id }])
    assert.deepEqual(await run(`await lookNow(); return [lists(), (await whatCame())[0].goesOn, Services.prefs.prefHasUserValue('custom.follow')]`), [[['What you looked at last', 'Just now', 'Bread']], false, false])
  })
  assert.deepEqual(await complaints(browser), [])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('when nothing comes from the phone it says what is needed', async t => {
  const { maria, run, browser } = await world(t)
  maria.forgetNewest()
  maria.devices([], [], { hears: false })
  const seen = await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); await openPhone(); return [head(), stepsNow()]`)
  assert.deepEqual(seen, [
    'Nothing has come from your phone yet',
    [
      ['In Chrome on this computer', false, 'Or write there, in the place for the address: chrome://settings/account'],
      ['In Chrome on the phone, with the same account', false, 'No phone with this account can be seen yet.'],
      ['Open a page on the phone', false, 'It will show up here in a few minutes. Those that you open from now on will come.'],
    ],
  ])
  // The computer hears of the phone by now, but there the switch is off.
  maria.choices({ sync: { cached_passphrase_type: 4 }, google: { services: { consented_to_sync: true } } })
  maria.devices([{ ...PHONE, wishes: [1, 2], isAlone: true }])
  const later = await run(`await lookNow(); await until(() => stepsNow()[0][1]); return [stepsNow().slice(0, 2), [...phone().querySelectorAll('.phone-way')][0].textContent, rows()]`)
  assert.deepEqual(later, [
    [
      ['In Chrome on this computer', true, 'Or write there, in the place for the address: chrome://settings/syncSetup/advanced'],
      ['In Chrome on the phone, with the same account', false, 'On “Pixel 9” it is turned off now.'],
    ],
    'three dotsSettingsYou and GoogleSync and Google servicesManage what you syncHistory, and Open tabs',
    ['Bring what I open on my phone', ...onWindows('Open Chrome too'), 'You have an encryption phrase of your own', 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone'],
  ])
  assert.deepEqual(await complaints(browser), [])
})

test('what stands in the way in Chrome itself is told, each in its own way', async t => {
  const { maria, run, browser } = await world(t)
  maria.devices([PHONE])
  // As Chrome writes it: which account it is stands in the other of its two files.
  const settings = ({ history = true, sync = {}, work = 'NO_HOSTED_DOMAIN' }) =>
    maria.choices(
      { account_info: [{ account_id: '9', hd: 'elsewhere.test' }, { account_id: '1', hd: work }], sync: { selected_types_per_account: { [createHash('sha256').update('1').digest('base64')]: { 'sync.tabs': true, ...(history ? { 'sync.typed_urls': true } : {}) } }, ...sync } },
      { google: { services: { account_id: '1' } } },
    )
  const seen = () => run(`await lookNow(); await openPhone(); await wait(100); const more = [rows()[1], [...phone().querySelectorAll('.set-group h4')].map(one => one.textContent).at(-2), stepsNow()]; $('#phone .glass-close').click(); return more`)
  writeFileSync(path.join(maria.folder, '..', 'lockfile'), '')
  settings({})
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true })`)
  const fine = await seen()
  assert.deepEqual([fine[0], fine[2]], ['This page on your phone', []])
  settings({ history: false })
  assert.deepEqual((await seen()).slice(1), ['So that what you looked at and closed comes too', [['In Chrome on this computer', false, 'If it seems to be on already, turn it off and on again.']]])
  settings({ history: false, work: 'school.test' })
  assert.deepEqual((await seen())[0], 'Your account is from work or school')
  settings({ sync: { cached_passphrase_type: 3 } })
  assert.deepEqual((await seen())[0], 'You have an encryption phrase of your own')
  settings({ sync: { cached_persistent_auth_error: true } })
  assert.deepEqual((await seen())[0], 'Chrome asks you to sign in again')
  assert.deepEqual(await complaints(browser), [])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('the home page shows the last pages of the phone beside where somebody stopped', async t => {
  const { maria, run, browser } = await world(t)
  maria.devices([{ ...PHONE, pages: PHONE.pages.slice(0, 2) }])
  maria.visits([
    { address: 'https://desk.test/letter', title: 'A letter', time: ago(1) },
    { address: 'https://search.test/', title: 'A front page', time: Date.now() - MINUTE, device: PHONE.id },
    { address: 'https://www.google.com/search?q=bread', title: 'bread - Google', time: Date.now() - MINUTE, device: PHONE.id },
  ])
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); gBrowser.selectedTab = gBrowser.addTrustedTab('about:home'); await wait(1200)`)
  const parts = async () => {
    await browser.send('Marionette:SetContext', { value: 'content' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles).at(-1), focus: false })
    return browser.page(`return [...document.querySelectorAll('.two > section')].map(one => [one.querySelector('h2').textContent, ...[...one.querySelectorAll('.name')].map(name => name.textContent)])`)
  }
  const [stopped, phone] = await parts()
  // One of the two stands among the places already.
  assert.equal(stopped[0], 'Where you stopped')
  assert.ok(stopped.length === 2 && ['At the desk', 'A letter'].includes(stopped[1]), stopped.join())
  assert.deepEqual(phone, ['From your phone', 'Open 0', 'Open 1', 'Bread'])
  // What comes later is there without anybody asking, and the whole list is one press away.
  maria.visits([{ address: 'https://new.test/one', title: 'Just now', time: Date.now(), device: PHONE.id }])
  await run(`await lookNow(); await wait(500)`)
  assert.deepEqual((await parts())[1], ['From your phone', 'Just now', 'Open 0', 'Open 1', 'Bread'])
  // Whatever somebody looks at on the phone, they stopped here where they stopped here.
  maria.visits(Array.from({ length: 12 }, (_, at) => ({ address: `https://evening${at}.test/page`, title: `Evening ${at}`, time: Date.now() - at * 10, device: PHONE.id })))
  await run(`await lookNow(); await wait(500)`)
  assert.deepEqual([(await parts())[0], (await parts())[1].slice(1).every(name => name.startsWith('Evening'))], [stopped, true])
  await browser.page(`[...document.querySelectorAll('.two button')].at(-1).click()`)
  assert.equal(await run(`await until(() => phone()?.querySelector('.phone-pages')); return head()`), 'From your phone')
  // What somebody clears here does not stand here any more, although it is still open on the phone.
  await run(`$('#phone .glass-close').click(); await PlacesUtils.history.clear(); await wait(900)`)
  assert.equal((await parts()).some(([title]) => title === 'From your phone'), false)
  assert.deepEqual(await run(`await openPhone(); await wait(300); return lists()`), [])
  assert.deepEqual(await complaints(browser), [])
})

test('the home page says once that nothing comes from the phone', async t => {
  const { maria, run, browser } = await world(t)
  maria.forgetNewest()
  maria.devices([], [], { hears: false })
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); gBrowser.selectedTab = gBrowser.addTrustedTab('about:home'); await wait(1200)`)
  const part = async () => {
    await browser.send('Marionette:SetContext', { value: 'content' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles).at(-1), focus: false })
    return browser.page(`return document.querySelector('.no-phone')?.textContent ?? null`)
  }
  assert.equal(await part(), 'From your phoneSee what is neededNothing has come from there yet.')
  await browser.page(`document.querySelector('.no-phone .restore').click()`)
  assert.equal(await run(`await until(() => phone()?.querySelector('.moving-steps')); await wait(300); return head()`), 'Nothing has come from your phone yet')
  assert.equal(await part(), null)
  // Whoever does not want to hear it can put it away.
  await run(`$('#phone .glass-close').click(); Services.prefs.clearUserPref('custom.phone.told'); gBrowser.reload(); await wait(1200)`)
  assert.ok(await part())
  await browser.page(`document.querySelector('.no-phone .remove').click()`)
  await run(`await wait(300)`)
  assert.equal(await part(), null)
  assert.deepEqual(await complaints(browser), [])
})

test('the same passwords on both sides: what to press on each kind of phone', async t => {
  const { run, browser } = await world(t)
  const seen = await run(`
    await openPhone(); await push('Show me how', phone())
    const theirs = () => $('#phone-passwords')
    await until(() => theirs()?.querySelector('.share-code svg'))
    const titles = () => [...theirs().querySelectorAll('.moving-steps > li > div > strong')].map(one => one.textContent)
    const ways = () => [...theirs().querySelectorAll('.phone-way')].map(one => [...one.querySelectorAll('b')].map(name => name.textContent))
    const android = { steps: titles(), ways: ways().length, warning: Boolean(theirs().querySelector('.phone-warning')), code: theirs().querySelector('.share-code path').getAttribute('d').length > 500 }
    await press(theirs().querySelector('[data-value="iphone"]')); await wait(200)
    return { android, iphone: { steps: titles().length, first: ways()[0], warning: Boolean(theirs().querySelector('.phone-warning')) } }`)
  assert.deepEqual(seen, {
    android: { steps: ['Here: add Bitwarden', 'On the phone: get the app', 'On the phone: let it fill in passwords', 'On the phone: bring the passwords that you have at Google'], ways: 3, warning: true, code: true },
    iphone: { steps: 4, first: ['Settings', 'General', 'AutoFill & Passwords', 'Bitwarden'], warning: false },
  })
  assert.deepEqual(await complaints(browser), [])
})

test('when somebody else signs in there, whoever uses this browser hears that nothing comes any more', async t => {
  const { old, run } = await world(t)
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow()`)
  old.names({ Default: { ...MARIA, gaia_name: 'Nikos', user_name: 'nikos@example.test', gaia_id: '2' } })
  const gone = 'Another account is signed in to Chrome now. Nothing comes from there any more.'
  assert.equal(await run(`await lookNow(); return until(said)`), gone)
  // It says so once, and in the window for the phone for as long as it is so.
  assert.deepEqual(await run(`$('#toast .glass-control').click(); await lookNow(); await wait(200); const again = said(); await openPhone(); return [again, rows()[0], Boolean(phone().querySelector('[role="switch"]'))]`), [null, gone, false])
  await run(`$('#phone .glass-close').click(); Services.obs.notifyObservers({ wrappedJSObject: { browser: 'Chrome', why: 'else' } }, 'custom-follow-stopped'); await until(said)`)
  // Whoever does not want theirs is not asked again.
  const seen = await run(`
    await push('Open', $('#toast')); await until(() => win()?.querySelector('.moving .set-panel strong'))
    const asked = lines(win())[0]
    await push('No', win()); await wait(300)
    return [asked, (await whatCame())[0].follow]`)
  assert.deepEqual(seen, [['The account in Chrome is not the same any more. Before it was maria@example.test.', 'Shall what is there now come here too?'], false])
})

test('the switch for the phone asks first when somebody else is signed in there by now', async t => {
  const { old, maria, run, browser } = await world(t)
  maria.devices([PHONE])
  await run(`await bring()`)
  old.names({ Default: { ...MARIA, gaia_name: 'Nikos', user_name: 'nikos@example.test', gaia_id: '2' } })
  maria.visits([{ address: 'https://nikos.test/', time: Date.now(), device: 'other-phone' }])
  const seen = await run(`await openPhone(); await press(phone().querySelector('[role="switch"]')); await until(() => win() && button('Yes, bring them', win())); return [lines(win())[0], (await visited()).some(([url]) => url.includes('nikos')), (await whatCame())[0].phone, (await whatCame())[0].goesOn]`)
  assert.deepEqual(seen, [['The account in Chrome is not the same any more. Before it was maria@example.test.', 'Shall what is there now come here too?'], false, false, false])
  // After a yes it goes on with just what was wanted.
  const after = await run(`await push('Yes, bring them', win()); await until(async () => (await whatCame())[0].goesOn); const [one] = await whatCame(); return [one.phone, one.follow, one.goesOn, (await visited()).some(([url]) => url.includes('nikos'))]`)
  assert.deepEqual(after, [true, false, true, true])
  assert.deepEqual(await complaints(browser), [])
})

test('after everything was cleared here nobody hears that nothing has ever come from the phone', async t => {
  const { maria, run } = await world(t)
  maria.devices([{ ...PHONE, pages: [] }])
  const seen = await run(`
    await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); await openPhone(); const before = [head(), lists().length]
    $('#phone .glass-close').click(); await PlacesUtils.history.clear(); await wait(500); await openPhone(); await until(() => head() !== 'Together with your phone')
    const { lastElsewhere } = await import('chrome://custom/content/places.mjs')
    return [...before, head(), phone().querySelector('header p').textContent, lists().length, stepsNow().length, await lastElsewhere(5)]`)
  assert.deepEqual(seen, ['From your phone', 1, 'From your phone', 'There is nothing new from there.', 0, 0, { pages: [], isAny: true }])
})

test('whoever signs in there while the window is open is not taken for the one from before', async t => {
  const { old, maria, run } = await world(t)
  maria.devices([PHONE])
  await run(`await bring(); await openPhone()`)
  old.names({ Default: { ...MARIA, gaia_name: 'Nikos', user_name: 'nikos@example.test', gaia_id: '2' } })
  maria.visits([{ address: 'https://nikos.test/', time: Date.now(), device: 'other-phone' }])
  assert.equal(await run(`await press(phone().querySelector('[role="switch"]')); await until(() => win() && button('Yes, bring them', win())); return (await visited()).some(([url]) => url.includes('nikos'))`), false)
})

test('whoever signs in to Chrome after moving in can turn it on, and signing out only makes it wait', { timeout: 60_000 }, async t => {
  const { old, maria, run, browser } = await world(t)
  old.names({ Default: { name: 'Person 1', active_time: 2 } })
  maria.devices([PHONE])
  await run(`await bring()`)
  old.names({ Default: MARIA })
  const seen = await run(`await openPhone(); await press(phone().querySelector('[role="switch"]')); await until(() => win() && button('Yes, bring them', win())); const asked = lines(win())[0][0]; await push('Yes, bring them', win()); await until(async () => (await whatCame())[0].goesOn); win().querySelector('.glass-close').click(); await until(() => lists().length); return [asked, head()]`)
  assert.deepEqual(seen, ['There is now an account in Chrome: maria@example.test.', 'From your phone'])
  // Signed out: nobody asks anything, and it goes on by itself afterwards.
  old.names({ Default: { name: 'Maria', active_time: 2 } })
  const out = await run(`await lookNow(); await until(() => rows()[0].startsWith('Nobody is signed in')); return [rows()[0], Boolean(said()?.includes('As soon as you sign in again')), (await whatCame())[0].goesOn]`)
  assert.deepEqual(out, ['Nobody is signed in to Chrome any more. As soon as you sign in again, we go on.', true, true])
  old.names({ Default: MARIA })
  assert.equal(await run(`await lookNow(); return Boolean(await until(() => phone().querySelector('[role="switch"][aria-checked="true"]')))`), true)
  assert.deepEqual(await complaints(browser), [])
})

test('what says the same stays where it is: the keyboard, and a question that is open', async t => {
  const { maria, run } = await world(t)
  maria.devices([PHONE])
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); await openPhone(); await until(() => lists().length === 2)`)
  maria.visits([{ address: 'https://desk.test/more', title: 'More', time: Date.now() - 1000 }])
  maria.devices([{ ...PHONE, pages: PHONE.pages.slice(0, 8) }])
  const seen = await run(`
    const one = phone().querySelector('[role="switch"]'); one.focus()
    const code = [...phone().querySelectorAll('.set-row')].find(row => row.textContent.includes('This page on your phone'))
    await lookNow(); await until(() => lists()[0].length === 9 || !phone().querySelector('.phone-pages .glass-button')); await wait(400)
    gBrowser.selectedTab.setAttribute('label', 'Another title'); gBrowser.selectedTab.dispatchEvent(new CustomEvent('TabAttrModified', { bubbles: true, detail: { changed: ['label'] } })); await wait(100)
    return [one.isConnected, document.activeElement === one, code.isConnected]`)
  assert.deepEqual(seen, [true, true, true])
})

test('nobody has to wait while something is being brought', async t => {
  const { maria, run } = await world(t)
  await run(`await bring('Default', { phone: true })`)
  maria.visits(Array.from({ length: 15_000 }, (_, at) => ({ address: `https://many${at % 900}.test/page`, title: 'Many', time: ago(5) + at * 1000 })))
  const seen = await run(`
    let isOver = false; const work = bring().finally(() => (isOver = true)); await until(() => going.work?.done > 0)
    const { pagesElsewhere, notCleared } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
    const answers = [(await pagesElsewhere(5)).length, (await whatCame()).length, (await whatGoes('chrome/Default')).visits > 2, (await notCleared([{ address: 'https://a.test/', when: 5 }])).length]
    await openPhone(); await until(() => lists().length)
    const during = [isOver, lists()]; await work; return [answers, ...during]`)
  assert.deepEqual(seen, [[1, 1, true, 1], false, [['What you looked at last', 'Bread']]])
})

test('when something in Chrome cannot be read, the window for the phone says so', async t => {
  const { old, maria, run, browser } = await world(t)
  maria.forgetNewest()
  maria.devices([PHONE])
  maria.broken('Sync Data/LevelDB/CURRENT', 'MANIFEST-999999\n')
  writeFileSync(path.join(old.folder, 'lockfile'), '')
  const seen = await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); await openPhone(); await until(() => rows().length > ${3 + onWindows('one more').length}); return [head(), rows(), stepsNow()]`)
  assert.deepEqual(seen, ['Nothing has come from your phone yet', ['Bring what I open on my phone', 'Something in Chrome cannot be read just now', 'This page on your phone', ...onWindows('The same favourites in Chrome too'), 'The same passwords here and on your phone'], []])
  // As soon as it can be read again, all of it is there.
  maria.devices([PHONE])
  assert.deepEqual(await run(`await lookNow(); await until(() => lists().length); return [head(), rows().length]`), ['From your phone', 3 + onWindows('one more').length])
  assert.deepEqual(await complaints(browser), [])
})

test('what is new does not take away what somebody has opened, and a private window shows none of it', async t => {
  const { old, maria, run, browser } = await world(t)
  maria.devices([PHONE, LAPTOP])
  writeFileSync(path.join(old.folder, 'lockfile'), '')
  await run(`await bring('Default', { phone: true }); await follow('chrome/Default', { all: true }); await lookNow(); await openPhone(); await until(() => lists().length === 3)`)
  const seen = await run(`
    await push('See the other 3', phone())
    const [first] = lists(); const row = [...phone().querySelectorAll('.glass-page')].find(({ title }) => title.includes('open7'))
    row.focus(); phone().querySelector('.glass-body').scrollTop = 200
    return [first.length, row.isConnected]`)
  assert.deepEqual(seen, [10, true])
  maria.devices([{ ...PHONE, pages: [{ address: 'https://newest.test/page', title: 'Newest', when: Date.now() }, ...PHONE.pages] }, LAPTOP])
  const after = await run(`await lookNow(); await until(() => lists()[0].includes('Newest')); return [lists()[0].length, document.activeElement.title, phone().querySelector('.glass-body').scrollTop > 100]`)
  assert.deepEqual(after, [11, 'https://open7.test/page', true])
  const away = await run(`
    const other = OpenBrowserWindow({ private: true }); await new Promise(resolve => other.addEventListener('load', resolve, { once: true })); await other.delayedStartupPromise; await wait(800)
    other.document.querySelector('.rail-brand').click(); await wait(600)
    const there = [...other.document.querySelectorAll('#menu .menu-line')].map(one => one.textContent)
    other.close(); return [there.length > 3, there.includes('Phone')]`)
  assert.deepEqual(away, [true, false])
  assert.deepEqual(await complaints(browser), [])
})
