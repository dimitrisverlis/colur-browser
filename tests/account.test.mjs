// The account at Mozilla (account.sys.mjs, account.mjs), with a Mozilla of our own on this computer. The real one is never asked.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { mozilla } from './lib/mozilla.mjs'
import { ago, beside, moduleComplaints } from './lib/moving.mjs'
import { oldBrowser, oldFirefox } from './lib/old-browser.mjs'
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
  /** Everything that is to come or to go has come and gone. The engine also begins by itself, and whoever asks it in the middle of that gets nothing and does not hear of it. */
  const settle = async () => { await until(async () => (await state()).kind === 'on' && (await state()).last); await Weave.Service.promiseInitialized; for (let left = 2; left; left--) { await until(() => !Weave.Service.locked, 30000); await Weave.Service.sync({ why: 'test' }) } }
  const { fxAccounts } = { fxAccounts: ChromeUtils.importESModule('resource://gre/modules/FxAccounts.sys.mjs').getFxAccountsSingleton() }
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
  // This browser is the first one in the account. Another Firefox would take whatever is missing in this list for turned off.
  assert.deepEqual(['prefs', 'addons', 'bookmarks', 'passwords'].filter(name => !server.kinds.engines[name]), [])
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
  // The engine tells Mozilla a moment later, and gives back each of its keys by itself.
  let from
  for (let n = 0; n < 8 && (server.devices.length || from !== server.asked.length); n++) {
    from = server.asked.length
    await run(`await wait(1000)`)
  }
  assert.equal(server.devices.length, 0)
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
  // While one round is still on its way, the engine does not begin another.
  for (let turn = 0; turn < 40 && server.things.history === history; turn++) await wait(250)
  assert.deepEqual([server.things.history, await run(`return [Services.prefs.getStringPref('custom.account.without'), (await sites()).sort()]`)], [history + 1, ['', ['first', 'second']]])
})

test('a page that was private on the other device stays private here, and one that arrives always finds a window', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [home, work] = await Promise.all([world(t, server), world(t, server)])
  await home.signIn()
  await work.signIn()
  // This computer says that it takes pages. It does not say that it closes them, because nobody here could take that back.
  assert.deepEqual(server.devices.map(({ can }) => can), [['open-uri'], ['open-uri']])
  await work.run(`await A.lookNow(); const others = fxAccounts.device.recentDeviceList.filter(one => !one.isCurrentDevice); await fxAccounts.commands.sendTab.send(others, { url: 'https://secret.test/page', title: 'Secret', private: true })`)
  const seen = await home.run(`
    const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs')
    const hidden = () => [...Services.wm.getEnumerator('navigator:browser')].find(one => PrivateBrowsingUtils.isWindowPrivate(one))
    const addressOf = ({ linkedBrowser }) => linkedBrowser.currentURI.spec === 'about:blank' ? linkedBrowser.userTypedValue : linkedBrowser.currentURI.spec
    await A.lookNow(); await until(() => hidden()?.gBrowser?.tabs.some(tab => addressOf(tab)?.includes('secret.test'))); await wait(1500)
    const found = { there: hidden().gBrowser.tabs.some(tab => addressOf(tab)?.includes('secret.test')), here: gBrowser.tabs.some(tab => addressOf(tab)?.includes('secret.test')), said: said() ?? null, kept: Boolean(await PlacesUtils.history.fetch('https://secret.test/page')) }
    hidden().close(); return found`)
  assert.deepEqual(seen, { there: true, here: false, said: null, kept: false })

  // Somebody has only a private window open, or theirs lies somewhere else. The engine gives each page only once.
  await work.run(`await A.send((await state()).devices[0].id, [{ address: 'https://sent.test/page', title: 'Sent' }])`)
  const windows = await home.run(`
    const { BrowserWindowTracker } = ChromeUtils.importESModule('resource:///modules/BrowserWindowTracker.sys.mjs')
    const { getTopWindow } = BrowserWindowTracker
    let isGone = true
    BrowserWindowTracker.getTopWindow = options => { if (options?.private === false && isGone) { isGone = false; return null } return Reflect.apply(getTopWindow, BrowserWindowTracker, [options]) }
    const windows = () => [...Services.wm.getEnumerator('navigator:browser')]
    await A.lookNow(); await until(() => windows().length > 1)
    const other = windows().find(one => one !== window)
    const isHeard = await until(() => other.document.querySelector('#toast')?.textContent.includes('A page has arrived') && other.gBrowser.tabs.length > 1)
    BrowserWindowTracker.getTopWindow = getTopWindow; const count = windows().length; other.close(); return [count, isHeard]`)
  assert.deepEqual(windows, [2, true])
})

test('what somebody clears here does not come back from another device, and shows nowhere', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [home, work] = await Promise.all([world(t, server), world(t, server)])
  await work.run(`for (const day of [5, 4, 3]) await PlacesUtils.history.insert({ url: 'https://often.test/', title: 'Often', visits: [{ date: new Date(Date.now() - day * 86_400_000) }] }); await PlacesUtils.history.insert({ url: 'https://once.test/', title: 'Once', visits: [{ date: new Date(Date.now() - 86_400_000) }] }); gBrowser.selectedTab = gBrowser.addTrustedTab('https://example.invalid/open'); await wait(600)`)
  await work.signIn()
  // Whatever is in front there counts as used at that moment.
  await work.run(`gBrowser.selectedTab = gBrowser.tabs[0]; await wait(300)`)
  await home.signIn()
  await work.run(`await settle()`)
  await home.run(`await settle()`)
  const visits = address => home.run(`return (await PlacesUtils.history.fetch(args[0], { includeVisits: true }))?.visits.length ?? 0`, address)
  assert.deepEqual([await visits('https://often.test/'), await visits('https://once.test/')], [3, 1])
  assert.equal(await home.run(`await A.lookNow().catch(() => A.lookNow()); return (await A.pagesThere()).flatMap(({ pages }) => pages).some(({ address }) => address.includes('example.invalid'))`), true)

  // Nothing ever came from another browser here, and what was cleared counts all the same.
  await home.run(`await wait(1100); const { clear } = await import('chrome://custom/content/clear.mjs'); await clear(['pages', 'signIns', 'cache', 'forms', 'downloads'], 'all'); await wait(1200)`)
  assert.deepEqual([await visits('https://often.test/'), await visits('https://once.test/')], [0, 0])
  await work.run(`await PlacesUtils.history.insert({ url: 'https://often.test/', title: 'Often', visits: [{}] }); await settle()`)
  await home.run(`await settle()`)
  assert.equal(await visits('https://often.test/'), 1, 'only the visit from after that')
  // Also when everything comes once more from its beginning.
  await home.run(`await A.choose('history', false); await A.choose('history', true); await wait(300); await settle()`)
  assert.deepEqual([await visits('https://often.test/'), await visits('https://once.test/')], [1, 0])

  // The pages that are open on the other one do not show either: not in the box, and in a private window none ever do.
  const box = await home.run(`
    const { UrlbarProviderRemoteTabs } = ChromeUtils.importESModule('moz-src:///browser/components/urlbar/UrlbarProviderRemoteTabs.sys.mjs')
    const { UrlbarUtils } = ChromeUtils.importESModule('moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs')
    const source = new UrlbarProviderRemoteTabs()
    const query = isPrivate => ({ isPrivate, sources: [UrlbarUtils.RESULT_SOURCE.TABS], tokens: [{ value: 'example' }], maxResults: 10 })
    const found = []; await source.startQuery(query(false), (_, result) => found.push(result.payload.url))
    return [found, Boolean(await source.isActive(query(false))), Boolean(await source.isActive(query(true)))]`)
  assert.deepEqual(box, [[], true, false])
  // Beside the button stands that the others keep theirs.
  assert.match(await home.run(`const { openSettings } = await import('chrome://custom/content/settings.mjs'); openSettings('safety'); return (await until(() => $('[data-setting="forget"]'))).textContent`), /other devices of your Mozilla account/)
})

test('whoever is signed out from elsewhere hears that alone, and an unknown list of devices is not called empty', { timeout: 120_000 }, async t => {
  const server = await begin(t)
  const { run, signIn } = await world(t, server)
  // The name that somebody has in this browser is for this computer alone.
  assert.equal(await run(`Services.prefs.setStringPref('custom.person.name', 'Maria'); A.prepareAccount(); return Services.prefs.getStringPref('identity.fxaccounts.account.device.name').includes('Maria')`), false)
  // The engine turns this on by itself at every start, and would offer to send cards.
  assert.equal(await run(`Services.prefs.setBoolPref('services.sync.engine.creditcards.available', true); return Services.prefs.getBoolPref('services.sync.engine.creditcards.available')`), false)
  await signIn()
  server.isAway = true
  const text = await run(`await openIt(); fxAccounts.device._deviceListCache = null; Services.obs.notifyObservers(null, 'fxaccounts:devicelist_updated'); await wait(700); return [(await state()).devices === undefined, account().textContent.includes('No other device yet')]`)
  assert.deepEqual(text, [true, false])
  server.isAway = false

  // As the engine does it when somebody presses that on another device.
  const heard = await run(`
    const heard = []; const hear = ({ wrappedJSObject: what }) => heard.push(what.what); Services.obs.addObserver(hear, A.NEWS)
    await fxAccounts.signOut(true); Services.obs.notifyObservers(null, 'fxaccounts:device_disconnected', JSON.stringify({ isLocalDevice: true }))
    await until(async () => (await state()).kind === 'off'); await wait(1500); Services.obs.removeObserver(hear, A.NEWS); return [heard, head(), said()]`)
  assert.deepEqual(heard, [['gone'], 'The same on all of your devices', 'Your Mozilla account was signed out on this computer. Everything that came is here.'])

  // Only the page itself goes to another device, and never a password that stands in its address.
  assert.deepEqual(await run(`const { pageOf } = await import('chrome://custom/content/account.mjs'); return ['about:reader?url=https%3A%2F%2Farticle.test%2F1', 'https://maria:secret@bank.test/'].map(address => pageOf({ linkedBrowser: { currentURI: Services.io.newURI(address) }, label: '' }).address)`), ['https://article.test/1', 'https://bank.test/'])
})

test('whoever signs in from the window for moving in finds that again afterwards', { timeout: 90_000 }, async t => {
  const server = await begin(t)
  const { run, pressThere } = await world(t, server, chrome)
  const isSeen = `const isSeen = id => Boolean($(id)?.checkVisibility({ visibilityProperty: true }));`
  await run(`${isSeen} const { openMoving } = await import('chrome://custom/content/moving.mjs'); openMoving(); const more = await until(() => [...$('#moving').querySelectorAll('button')].find(one => /nother/.test(one.textContent)), 4000); if (!more) throw new Error($('#moving').textContent); more.click(); const line = await until(() => [...$('#moving').querySelectorAll('button')].find(one => one.textContent.includes('From a Mozilla account'))); line.click(); await until(() => account()?.querySelector('.moving > *'))`)
  // What has to stand beside the lock is read before the page opens.
  assert.match(await run(`return account().textContent`), /accounts\.firefox\.com/)
  assert.deepEqual(await run(`${isSeen} await push('Sign in', account()); await until(isThere); return [isSeen('#account'), isSeen('#moving')]`), [false, false])
  await pressThere()
  assert.deepEqual(await run(`${isSeen} await until(() => isSeen('#account')); await wait(300); return [isSeen('#account'), isSeen('#moving')]`), [true, true])
})

test('an old password out of a table takes the place of no newer one in the account, and somebody is asked', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [phone, home] = await Promise.all([world(t, server), world(t, server)])
  const MONTH = 30 * 86_400_000
  await phone.run(`const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init('https://shop.test', 'https://shop.test', null, 'maria', 'changed on the phone', '', ''); one.QueryInterface(Ci.nsILoginMetaInfo).timePasswordChanged = Date.now() - args[0]; await Services.logins.addLoginAsync(one)`, MONTH)
  await phone.signIn()
  const wordsOf = `const wordsOf = async origin => (await Services.logins.searchLoginsAsync({ origin })).map(({ password }) => password);`
  await home.run(`const { keepPasswords } = ChromeUtils.importESModule('resource://custom/password-file.sys.mjs'); await keepPasswords(['shop', 'bank'].map(name => ({ origin: 'https://' + name + '.test', username: 'maria', password: 'from Chrome', httpRealm: null, formActionOrigin: '' })))`)
  await home.signIn()
  const seen = await home.run(`${wordsOf} await until(() => $('#moving-passwords')); const days = (await Services.logins.searchLoginsAsync({ origin: 'https://bank.test' })).map(one => (Date.now() - one.QueryInterface(Ci.nsILoginMetaInfo).timePasswordChanged) / 86_400_000 | 0)
    return [await wordsOf('https://shop.test'), await wordsOf('https://bank.test'), days, $('#moving-passwords').querySelector('.set-words').textContent, await IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'undated-passwords.json'))]`)
  assert.deepEqual(seen, [['changed on the phone'], ['from Chrome'], [0], 'For one site your Mozilla account had another password, and that one countsshop.test', false])
  await phone.run(`await settle()`)
  assert.deepEqual(await phone.run(`${wordsOf} return [await wordsOf('https://shop.test'), await wordsOf('https://bank.test')]`), [['changed on the phone'], ['from Chrome']])
  // Only the person knows which one is right.
  await home.run(`await wait(1200); await push('Use the one that I brought', $('#moving-passwords')); await wait(500); await settle()`)
  await phone.run(`await settle()`)
  assert.deepEqual(await phone.run(`${wordsOf} return wordsOf('https://shop.test')`), ['from Chrome'])
})

test('what was deleted on one computer does not come back from another one with the same Chrome', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [home, work] = await Promise.all([world(t, server, chrome), world(t, server, chrome)])
  await home.run(`await bring()`)
  await home.signIn()
  await home.run(`await bookmarks.remove((await find('Recipes')).guid); await settle()`)
  // The other computer is set up later, and brings the same things from the same Chrome.
  await work.run(`await bring()`)
  await work.signIn()
  await home.run(`await settle()`)
  for (const one of [home, work]) assert.deepEqual((await one.run(`return kept()`)).bar, ['Mail'])
  // Later something new comes at home, and goes again before the other one looks.
  home.old.people.Default.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'News', address: 'https://news.test/', added: ago(1) }] })
  work.old.people.Default.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'News', address: 'https://news.test/', added: ago(1) }] })
  await home.run(`await bring(); await settle(); await bookmarks.remove((await find('News')).guid); await settle()`)
  await work.run(`await settle()`)
  const { favourites } = await work.run(`return bring()`)
  assert.deepEqual([favourites.added ?? favourites, (await work.run(`return kept()`)).bar].at(-1), ['Mail'])
  await work.run(`await settle()`)
  await home.run(`await settle()`)
  assert.deepEqual((await home.run(`return kept()`)).bar, ['Mail'])
})

test('what somebody takes back can come again, and stays on a computer that has brought it itself', { timeout: 180_000 }, async t => {
  const server = await begin(t)
  const many = data => {
    const all = oldBrowser(data, { Default: { name: 'Maria', user_name: 'maria@mail.test', gaia_id: '1', active_time: 2 } })
    all.people.Default.favourites({ bar: Array.from({ length: 12 }, (_, n) => ({ title: `Page ${n}`, address: `https://page${n}.test/`, added: ago(9, n) })) })
    return all
  }
  const [home, work] = await Promise.all([world(t, server, many), world(t, server, many)])
  assert.equal((await home.run(`return bring()`)).favourites.added, 12)
  // Nobody hears of an account as long as there is none.
  const ASK = `await openAgain(); await push('Take them back', win()); await wait(300); return [...win().querySelectorAll('.set-hint')].map(one => one.textContent).filter(one => one.includes('Mozilla'))`
  assert.deepEqual(await home.run(ASK.replace('openAgain', 'open')), [])
  await home.signIn()
  assert.deepEqual(await home.run(ASK), ['With your Mozilla account they also leave your other devices.'])

  await home.run(`await takeBack('chrome/Default'); await settle()`)
  assert.deepEqual((await home.run(`return kept()`)).bar, [])
  const { favourites } = await home.run(`return bring()`)
  assert.deepEqual([favourites.added, favourites.gone], [12, 0])
  await home.run(`await settle(); await takeBack('chrome/Default'); await settle()`)

  // The other computer is set up later. Nobody has meant what it has brought itself.
  await work.run(`await bring()`)
  await work.signIn()
  await work.run(`await settle()`)
  assert.equal((await work.run(`return kept()`)).bar.length, 12)
})

test('whoever closes the browser before an account was looked at is asked about its passwords all the same', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [phone, home] = await Promise.all([world(t, server), world(t, server)])
  await phone.run(`for (const name of ['shop', 'bank']) await password('https://' + name + '.test', 'maria', 'changed on the phone')`)
  await phone.signIn()
  // Here is a third one, and somebody has said that the one out of the table counts. How old that is nobody knows either.
  const count = await home.run(`const { changePasswords, keepPasswords } = ChromeUtils.importESModule('resource://custom/password-file.sys.mjs'); await password('https://shop.test', 'maria', 'here before'); const { different } = await keepPasswords([{ origin: 'https://shop.test', username: 'maria', password: 'from Chrome', httpRealm: null, formActionOrigin: '' }]); return (await changePasswords(different)).count`)
  assert.equal(count, 1)
  server.isShut = true
  await home.run(`await beginSignIn()`)
  await home.pressThere()
  await home.run(`await until(async () => (await state()).kind === 'on'); await wait(1500)`)
  const { profile } = home.browser
  await home.browser.quit()
  await home.browser.exited
  // It has to know our own Mozilla from its first moment.
  const again = await beside(t, undefined, { profile, settings: server.settings })
  try {
    // As long as nothing has come from the account yet, another table counts as old too.
    await again.run(`${HELP}; await until(async () => (await state()).kind === 'on'); await wait(1500); const { keepPasswords } = ChromeUtils.importESModule('resource://custom/password-file.sys.mjs'); await keepPasswords([{ origin: 'https://bank.test', username: 'maria', password: 'from Chrome', httpRealm: null, formActionOrigin: '' }])`)
    server.isShut = false
    const seen = await again.run(`${HELP}; await settle(); await until(() => $('#moving-passwords')); return [(await Services.logins.getAllLogins()).filter(({ origin }) => origin.endsWith('.test')).map(({ password }) => password), ['shop.test', 'bank.test'].filter(one => $('#moving-passwords').textContent.includes(one))]`)
    assert.deepEqual(seen, [['changed on the phone', 'changed on the phone'], ['shop.test', 'bank.test']])
  } finally {
    // Both have the same folder, and the first one takes it away.
    await again.browser.quit()
    await again.browser.exited
  }
})

test('an account that has the same favourites under other names doubles nothing', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [phone, home] = await Promise.all([world(t, server), world(t, server, chrome)])
  // Their Firefox has once taken them over from Chrome by itself.
  await phone.run(`await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: [{ title: 'Mail', url: 'https://mail.test/' }, { title: 'Recipes', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Bread', url: 'https://bread.test/' }] }] })`)
  await phone.signIn()
  await home.run(`await bring()`)
  await home.signIn()
  assert.deepEqual((await home.run(`return kept()`)).bar, ['Mail', ['Recipes', 'Bread']])
  home.old.people.Default.favourites({ bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(9) }, { title: 'Recipes', added: ago(8), children: [{ title: 'Bread', address: 'https://bread.test/', added: ago(7) }, { title: 'Soup', address: 'https://soup.test/', added: ago(1) }] }] })
  const gone = await home.run(`const result = await bring(); return JSON.stringify(result)`)
  assert.deepEqual((await home.run(`return kept()`)).bar, ['Mail', ['Recipes', 'Bread', 'Soup']])
  assert.doesNotMatch(gone, /"gone":[1-9]/)
  await home.run(`await settle()`)
  await phone.run(`await settle()`)
  assert.deepEqual((await phone.run(`return kept()`)).bar, ['Mail', ['Recipes', 'Bread', 'Soup']])
})

test('whoever comes from Firefox and signs in to its account has what lay in its menu once', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [there, home] = await Promise.all([world(t, server), world(t, server, where => oldFirefox(where))])
  const MENU = `await bookmarks.insertTree({ guid: bookmarks.menuGuid, children: [{ title: 'Trips', type: bookmarks.TYPE_FOLDER, children: [{ title: 'Train', url: 'https://train.test/' }] }, { title: 'Bank', url: 'https://bank.test/' }] });`
  await there.run(MENU)
  await there.signIn()
  // The same favourites, in the files of the Firefox on this computer. The engine is the same, so this browser makes them itself.
  await home.run(`${MENU} await PlacesUtils.withConnectionWrapper('copy', db => db.execute('PRAGMA wal_checkpoint(TRUNCATE)')); await IOUtils.copy(PathUtils.join(PathUtils.profileDir, 'places.sqlite'), PathUtils.join(args[0], 'places.sqlite')); await bookmarks.eraseEverything(); await wait(300)
    const { pictures } = await bringFrom((await peopleElsewhere()).find(one => one.browser.id === 'firefox')); await pictures`, home.old)
  await home.signIn()
  await there.run(`await settle()`)
  for (const one of [home, there]) assert.deepEqual(await one.run(`return [await inside(bookmarks.menuGuid), await inside(bookmarks.unfiledGuid)]`), [[['Trips', 'Train'], 'Bank'], []])
})

test('a kind that is off in the account shows as off, and one press turns it on for all', { timeout: 150_000 }, async t => {
  const server = await begin(t)
  const [home, other] = await Promise.all([world(t, server), world(t, server)])
  await home.signIn()
  await other.signIn()
  await other.run(`Weave.Service.engineManager.get('passwords').enabled = false; await settle()`)
  await home.run(`await settle()`)
  const seen = await home.run(`await openIt(); await until(() => lineOf('Passwords')?.ariaChecked === 'false'); return [(await state()).offThere, lineOf('Passwords').ariaChecked, lineOf('Passwords').textContent.includes('off in your account'), lineOf('Favourites').ariaChecked]`)
  assert.deepEqual(seen, [['passwords'], 'false', true, 'true'])
  await home.run(`await press(lineOf('Passwords')); await wait(600); await password('https://mail.test', 'maria', 'very secret'); await settle()`)
  assert.deepEqual(await home.run(`await until(() => lineOf('Passwords')?.ariaChecked === 'true'); return [(await state()).offThere, lineOf('Passwords').ariaChecked]`), [[], 'true'])
  assert.ok(server.kinds.engines.passwords)
  await other.run(`await settle()`)
  assert.equal(await other.run(`return Weave.Service.engineManager.get('passwords').enabled`), true)
})
