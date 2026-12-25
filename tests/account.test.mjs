// The account at Mozilla (account.sys.mjs, account.mjs), with a Mozilla of our own on this computer. The real one is never asked.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mozilla } from './lib/mozilla.mjs'
import { ago, beside, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser } from './lib/old-browser.mjs'
import { complaints } from './lib/window.mjs'

const HELP = `
  const A = ChromeUtils.importESModule('resource://custom/account.sys.mjs')
  const { Weave } = ChromeUtils.importESModule('resource://services-sync/main.sys.mjs')
  const account = () => $('#account')
  const head = () => account().querySelector('header h3').textContent
  const lineOf = words => [...account().querySelectorAll('.set-row')].find(one => one.querySelector('strong')?.textContent === words)
  const openIt = async () => { window.openPreferences('paneSync'); await until(() => account()?.querySelector('.moving > *')) }
  const state = () => A.accountState()
  const isThere = () => [...gBrowser.tabs].find(({ linkedBrowser }) => /entrypoint=/.test(linkedBrowser.currentURI.query) && !linkedBrowser.webProgress.isLoadingDocument)
  const beginSignIn = async (words = 'Sign in') => { await openIt(); await push(words, account()); await until(isThere) }
  /** Everything that is to come or to go has come and gone. */
  const settle = async () => { await until(async () => (await state()).kind === 'on' && (await state()).last); await Weave.Service.promiseInitialized; for (let left = 2; left; left--) await Weave.Service.sync({ why: 'test' }) }
  const password = (origin, name, words) => { const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init(origin, origin, null, name, words, '', ''); return Services.logins.addLoginAsync(one) }
`

/** A browser that knows only our own Mozilla. */
async function world(t, server, make) {
  const one = await beside(t, make)
  const point = `for (const [name, value] of Object.entries(args[0])) { const first = Services.prefs.getDefaultBranch(''); if (typeof value === 'boolean') first.setBoolPref(name, value); else first.setStringPref(name, value) }`
  await one.browser.chrome(point, server.settings)
  const run = (code, ...args) => one.run(HELP + code, ...args)
  /** Presses something on Mozilla's page. */
  const pressThere = async (id = 'yes') => {
    await one.browser.send('Marionette:SetContext', { value: 'content' })
    const all = await one.browser.send('WebDriver:GetWindowHandles')
    const handles = all.value ?? all
    await one.browser.send('WebDriver:SwitchToWindow', { handle: handles.at(-1), focus: false })
    await one.browser.page(`document.getElementById('${id}').click()`)
    await one.browser.send('WebDriver:SwitchToWindow', { handle: handles[0], focus: false })
  }
  const signIn = async words => {
    await run(`await beginSignIn(...args)`, ...(words ? [words] : []))
    await pressThere()
    await run(`await until(async () => (await state()).kind === 'on'); await settle()`)
  }
  return { ...one, run, pressThere, signIn }
}
const begin = async t => {
  const server = await mozilla()
  t.after(() => server.close())
  return server
}

test('somebody signs in on the page of Mozilla, and what is here goes there, locked', { timeout: 90_000 }, async t => {
  const server = await begin(t)
  const { run, pressThere, browser } = await world(t, server)
  const before = await run(`
    await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://mail.test/', title: 'Mail' })
    await PlacesUtils.history.insert({ url: 'https://read.test/', title: 'Read', visits: [{}] })
    await password('https://mail.test', 'maria', 'very secret')
    await openIt(); return [head(), account().querySelectorAll('.moving-facts li').length, buttons(account())]`)
  assert.deepEqual(before, ['The same on all of your devices', 6, ['Sign in']])
  assert.deepEqual(server.asked, [], 'Nobody is asked anything before that')

  assert.equal(await run(`await push('Sign in', account()); await until(isThere); return account().checkVisibility({ visibilityProperty: true })`), false)
  await pressThere()
  // The page goes by itself, and our window is back.
  const seen = await run(`
    await until(() => account().checkVisibility({ visibilityProperty: true }) && head() === 'Together with your other devices'); await settle()
    await until(() => lineOf('maria@example.test')?.textContent.includes('Last time'))
    return { page: Boolean(isThere()), who: lineOf('maria@example.test').querySelector('.set-hint').textContent, switches: [...account().querySelectorAll('[role="switch"]')].map(one => [one.querySelector('strong').textContent, one.ariaChecked]), firefox: [...document.querySelectorAll('.sync-ui-item')].filter(one => one.checkVisibility()).length, state: await state() }`)
  assert.equal(seen.page, false)
  assert.match(seen.who, /^Last time today at \d\d:\d\d\.$/)
  assert.deepEqual(seen.switches, ['Favourites', 'History', 'Passwords', 'Addresses for forms', 'Open pages'].map(name => [name, 'true']))
  assert.equal(seen.firefox, 0, 'Nothing of the engine shows')

  // Mozilla turns on what a browser says it has. There are no settings, no extensions and no cards among it.
  assert.deepEqual(server.status.capabilities.engines.sort(), ['addresses', 'bookmarks', 'history', 'passwords', 'tabs'])
  const { things } = server
  assert.deepEqual(['bookmarks', 'history', 'passwords', 'clients', 'prefs', 'addons', 'creditcards'].map(name => Boolean(things[name])), [true, true, true, true, false, false, false])
  assert.doesNotMatch(JSON.stringify(server.asked.map(({ body }) => body)), /mail\.test|read\.test|very secret/)
  // Nobody hears the name of this person in Windows, or that of the computer.
  assert.equal(server.devices.length, 1)
  assert.doesNotMatch(server.devices[0].name, new RegExp(`${process.env.USERNAME}|${process.env.COMPUTERNAME}`, 'i'))
  assert.deepEqual([await complaints(browser), await moduleComplaints(browser)], [[], []])
})

const chrome = data => {
  const all = oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@mail.test', gaia_id: '1', active_time: 2 } })
  all.people.Default.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'Recipes', added: ago(8), children: [{ title: 'Bread', address: 'https://bread.test/', added: ago(7) }] }] })
  return all
}

test('two computers of one person: nothing comes twice, and a page goes from one to the other', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [home, work] = await Promise.all([world(t, server, chrome), world(t, server, chrome)])
  // Both have brought the same things from Chrome before.
  for (const one of [home, work]) await one.run(`await bring()`)
  await home.signIn()
  await work.signIn()
  assert.deepEqual(await work.run(`return kept()`), { bar: ['Mail', ['Recipes', 'Bread']], other: [], phone: [] })
  await home.run(`await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://new.test/', title: 'New' }); await A.rename('At home'); gBrowser.selectedTab = gBrowser.addTrustedTab('https://example.invalid/open'); await wait(1500); await settle()`)
  await work.run(`await A.rename('At work'); await settle()`)
  assert.deepEqual((await work.run(`return kept()`)).bar, ['Mail', ['Recipes', 'Bread'], 'New'])
  await home.run(`await A.lookNow()`)
  await work.run(`await A.lookNow()`)
  assert.deepEqual(await work.run(`return (await state()).devices.map(({ name, kind, canReceive }) => [name, kind, canReceive])`), [['At home', 'computer', true]])

  // From here it is sent with the right button, or from the windows. There it lies in the background, and a message says so.
  assert.equal(await work.run(`await openIt(); gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>x'); await wait(300); const [one] = (await state()).devices; await A.send(one.id, [{ address: 'https://sent.test/page', title: 'Sent' }]); return one.name`), 'At home')
  const arrived = await home.run(`const before = gBrowser.selectedTab; await A.lookNow(); await until(() => said()?.includes('arrived')); return [said(), gBrowser.selectedTab === before, gBrowser.tabs.at(-1).linkedBrowser.currentURI.spec || gBrowser.tabs.at(-1).linkedBrowser.userTypedValue]`)
  assert.equal(arrived[0], 'A page has arrived from “At work”')
  assert.equal(arrived[1], true)

  // What somebody deletes on one computer goes on the other one too.
  await work.run(`await bookmarks.remove((await find('New')).guid); await settle()`)
  await home.run(`await settle()`)
  assert.deepEqual((await home.run(`return kept()`)).bar, ['Mail', ['Recipes', 'Bread']])
})

test('another account asks first, and signing out leaves everything where it is', { timeout: 120_000 }, async t => {
  const server = await begin(t)
  const { run, pressThere, signIn } = await world(t, server)
  await run(`await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://mail.test/', title: 'Mail' })`)
  await signIn()
  const left = await run(`await openIt(); await push('Sign out', account()); await push('Yes, sign out', account()); await until(() => head() === 'The same on all of your devices'); return [(await kept()).bar, (await state()).kind]`)
  assert.deepEqual(left, [['Mail'], 'off'])
  assert.equal(server.devices.length, 0)
  const from = server.asked.length
  await run(`await wait(2500)`)
  assert.deepEqual(server.asked.slice(from), [], 'Nobody asks Mozilla anything any more')

  server.person = { email: 'nikos@example.test', uid: 'b'.repeat(32) }
  await run(`await beginSignIn()`)
  await pressThere()
  const asked = await run(`const one = await until(() => $('#account-asks')); const words = lines(one)[0]; await push('No', one); await until(() => isThere()?.label === 'Not signed in'); return [words, (await state()).kind]`)
  assert.deepEqual(asked, [['The things of two accounts would be mixed', 'There was another account here before. If you go on with nikos@example.test, what is here goes to that one too, and what it has comes here.'], 'off'])
  assert.equal(server.things.bookmarks, undefined)
  await pressThere()
  assert.equal(await run(`await push('Yes, all together', await until(() => $('#account-asks'))); await until(async () => (await state()).kind === 'on'); return (await state()).mail`), 'nikos@example.test')
})

test('when Mozilla wants a new sign-in somebody hears it once, and goes on with one press', { timeout: 90_000 }, async t => {
  const server = await begin(t)
  const { run, pressThere, signIn } = await world(t, server)
  await signIn()
  server.isEnded = true
  const seen = await run(`$('#account .glass-close').click(); await Weave.Service.sync().catch(() => {}); await until(() => said()?.includes('sign in')); const words = said(); await openIt(); return [words, (await state()).kind, head(), buttons(account())]`)
  assert.deepEqual(seen, ['Mozilla asks you to sign in to your account again', 'again', 'You need to sign in again', ['Sign in again', 'Sign out']])
  await run(`await push('Sign in again', account()); await until(isThere)`)
  await pressThere()
  assert.equal(await run(`await until(() => head() === 'Together with your other devices'); return (await state()).kind`), 'on')
})

test('what somebody turns off on this computer stays in the account, and comes back when they want it', { timeout: 120_000 }, async t => {
  const server = await begin(t)
  const { run, signIn } = await world(t, server)
  await run(`await PlacesUtils.history.insert({ url: 'https://first.test/', visits: [{}] })`)
  await signIn()
  // The page of Mozilla itself is among them.
  const { history } = server.things
  assert.ok(history > 0)
  await run(`await openIt(); await press(lineOf('History')); await wait(600); await PlacesUtils.history.insert({ url: 'https://second.test/', visits: [{}] }); await settle()`)
  assert.deepEqual([server.things.history, await run(`return Services.prefs.getStringPref('custom.account.without')`)], [history, 'history'])
  await run(`await press(lineOf('History')); await wait(600); await settle()`)
  assert.deepEqual([server.things.history, await run(`return [Services.prefs.getStringPref('custom.account.without'), (await sites()).sort()]`)], [history + 1, ['', ['first', 'second']]])
})
