// The link to somebody's Google account (google-link.sys.mjs), with a Google of our own on this computer.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { google, keyFile, skip } from './lib/google.mjs'
import { googleArchive } from './lib/google-archive.mjs'
import { ago, beside, DAY, forgetKey, moduleComplaints } from './lib/moving.mjs'
import { complaints } from './lib/window.mjs'

const PHONE = { id: 'phone-1', name: 'Pixel 9', pages: [] }
const VISITS = [
  { address: 'https://bread.test/', title: 'Bread', time: ago(3), device: PHONE.id },
  { address: 'https://news.test/', title: 'News', time: ago(1), device: PHONE.id },
]
const FAVOURITES = { bar: [{ title: 'Mail', address: 'https://mail.test/', added: ago(90) }] }
const LATER = [{ title: 'Read this', address: 'https://later.test/', added: ago(10) }]

const HELP = `
  const G = ChromeUtils.importESModule('resource://custom/google-link.sys.mjs')
  const { pagesElsewhere } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
  const phone = () => $('#phone'), link = () => $('#google-link')
  const openPhone = async () => {
    $('#phone .glass-close')?.click()
    all('.rail-brand').find(one => one.checkVisibility()).click()
    await press(await until(() => all('#menu .menu-line').find(one => one.textContent === 'Phone')))
    await until(() => phone()?.querySelector('.set-panel'))
  }
  const rowOf = words => [...phone().querySelectorAll('.set-row')].find(one => words.includes(one.querySelector('strong')?.textContent))
  const linkRow = () => { const row = rowOf(['Also without Chrome on this computer', 'Once a day from Google', 'The permission at Google has run out', 'The permission at Google is no longer valid', 'What Google has is here', 'Nothing came from Google', 'Not everything came from Google', 'The key for Google does not open on this computer', 'The Data Portability API is switched off in your project', 'Google wants a billing account for your project']); return row ? [row.querySelector('strong').textContent, row.querySelector('.set-hint').textContent, buttons(row)] : null }
  const isAtGoogle = () => [...gBrowser.tabs].some(({ linkedBrowser }) => /(permission|signin)/.test(linkedBrowser.currentURI.pathQueryRef))
  const agree = async () => { $('#google-link .glass-close')?.click(); await until(() => !isAtGoogle()); await openPhone(); const name = await until(() => rowOf(['Also without Chrome on this computer', 'The permission at Google has run out', 'The permission at Google is no longer valid', 'What Google has is here'])); await press([...name.querySelectorAll('button')].at(-1)); await push('I agree, open the page', link()); await until(isAtGoogle); await until(() => !gBrowser.selectedTab.hasAttribute('busy')) }
  const answered = () => until(() => { const words = link()?.querySelector('.set-panel strong')?.textContent; return words && !words.startsWith('Give the') && !words.startsWith('We are talking') ? words : null })
  const hint = () => link().querySelector('.set-panel .set-hint').textContent
  /** As if so much time had gone by. */
  const theirs = Cu.getGlobalForObject(G).Date
  const later = async (days, work) => { const { now } = theirs; const ahead = days * 86400000; theirs.now = () => Reflect.apply(now, theirs, []) + ahead; try { return await work() } finally { theirs.now = now } }
  /** So long until it has ended. Something else may just be going on. */
  const endsIn = days => later(days, () => until(async () => { await G.workNow(); return (await G.linkState()).ended }))
  const settle = async () => { for (let left = 40; left && !(await G.linkState()).came; left--) { await G.workNow(); await wait(60) } await G.workNow() }
`

async function world(t, files, { hasKey = true, ...options } = {}) {
  const server = await google(files)
  t.after(() => server.close())
  const one = await beside(t, undefined, { ...options, settings: { 'custom.google.test': server.url, ...options.settings } })
  const run = (code, ...args) => one.run(HELP + code, ...args)
  const given = path.join(one.documents, 'client_secret_123.apps.googleusercontent.com.json')
  writeFileSync(given, keyFile())
  if (hasKey) await run(`await G.useClient(args[0])`, given)
  /** Presses something on Google's page. */
  const pressThere = async id => {
    await one.browser.send('Marionette:SetContext', { value: 'content' })
    const handles = await one.browser.send('WebDriver:GetWindowHandles')
    await one.browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles).at(-1), focus: false })
    await one.browser.page(`document.getElementById('${id}').click()`)
    const [first] = handles.value ?? handles
    await one.browser.send('WebDriver:SwitchToWindow', { handle: first, focus: false })
  }
  return { ...one, server, run, pressThere }
}
const FILES = {
  bookmarks: () => googleArchive({ favourites: FAVOURITES }),
  history: () => googleArchive({ visits: VISITS, devices: [PHONE] }),
  reading_list: () => googleArchive({ later: LATER }),
}

test('only somebody with a key from Google sees it at all, and the key comes by downloading it', { skip, timeout: 60_000 }, async t => {
  const { server, run, documents, browser } = await world(t, { ...FILES, key: () => keyFile() }, { hasKey: false })
  assert.equal(await run(`await openPhone(); return linkRow()`), null)
  writeFileSync(path.join(documents, 'client_secret_9-x.apps.googleusercontent.com.json'), keyFile('web'))
  assert.match(await run(`return G.useClient(args[0]).then(() => 'taken', String)`, path.join(documents, 'client_secret_9-x.apps.googleusercontent.com.json')), /TypeError|No key/)

  // It is downloaded like any other file.
  const seen = await run(
    `const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
     const get = async (source, name) => { const download = await Downloads.createDownload({ source, target: PathUtils.join(await Downloads.getPreferredDownloadsDirectory(), name) }); await (await Downloads.getList(Downloads.PUBLIC)).add(download); await download.start() }
     // Any page can save a file with such a name.
     await get(PathUtils.toFileURI(args[0]), 'client_secret_9-x.apps.googleusercontent.com.json'); await wait(900); if ($('#google-key')) return ['a stranger is believed']
     await get(args[1], 'client_secret_123-abc.apps.googleusercontent.com.json')
     const offered = (await until(() => $('#google-key .set-words strong'))).textContent
     // Google gives it only once, so the question waits, whatever is said meanwhile.
     gBrowser.removeTab(gBrowser.addTrustedTab(args[1], { inBackground: true }), { isUserTriggered: true }); await wait(400)
     await push('Use it', $('#google-key')); const taken = await until(() => (said()?.includes('in place') ? said() : null))
     await openPhone(); return [offered, taken, linkRow(), await IOUtils.readUTF8(PathUtils.join(PathUtils.profileDir, 'google-link.json'))]`,
    path.join(documents, 'client_secret_123.apps.googleusercontent.com.json'),
    `${server.url}files/key`,
  )
  assert.deepEqual(seen.slice(0, 3), ['The key of your project is here from Google', 'The key is in place. In the window “Phone” you can connect with Google', ['Also without Chrome on this computer', 'Once a day, from your account at Google.', ['Connect']]])
  assert.doesNotMatch(seen[3], /program secret/)
  assert.deepEqual(await complaints(browser), [])
})

test('a person agrees, gives the permission at Google, and what Google writes down comes by itself', { skip, timeout: 90_000 }, async t => {
  const { server, run, pressThere, browser } = await world(t, FILES)
  server.waits = 2
  await run(`await agree()`)
  const facts = await run(`return link().querySelectorAll('.set-panel strong').length`)
  assert.equal(facts, 1)
  await pressThere('yes')
  assert.equal(await run(`return answered()`), 'You are connected')
  const seen = await run(`
    await settle(); await until(async () => (await sites()).length === 2)
    await until(async () => (await kept()).other.length)
    await openPhone(); await until(() => linkRow()?.[1].startsWith('They last came'))
    return { kept: await kept(), sites: await sites(), elsewhere: (await pagesElsewhere(5)).map(({ address, name }) => address + ' ' + name), row: linkRow(), pages: tabs().length, visited: (await visited()).map(([url]) => url), file: await IOUtils.readUTF8(PathUtils.join(PathUtils.profileDir, 'google-link.json')), copies: await IOUtils.getChildren(PathUtils.join(PathUtils.localProfileDir, 'moving'), { ignoreAbsent: true }), from: (await whatCame()).map(({ browser, came }) => [browser, came]) }`)
  assert.deepEqual(seen.kept, { bar: ['Mail'], other: [['Reading list', 'Read this']], phone: [] })
  assert.deepEqual([seen.sites, seen.elsewhere], [['bread', 'news'], ['https://news.test/ Pixel 9', 'https://bread.test/ Pixel 9']])
  assert.match(seen.row[1], /^They last came today at \d\d:\d\d\. The permission lasts until \w+ \d+, \d{4}\.$/)
  assert.deepEqual([seen.row[0], seen.row[2], seen.from], ['Once a day from Google', ['Disconnect'], [['Google', { favourites: 2, visits: 2 }]]])
  // Google's page is gone again, and nothing of it is written down: its last address held a key.
  assert.equal(seen.pages, 3)
  assert.deepEqual(seen.visited.filter(address => /permission|code/.test(address)), [])
  assert.doesNotMatch(seen.file, /person secret|program secret/)
  assert.deepEqual(seen.copies, [])

  const [permission] = server.asked
  assert.equal(permission.query.get('scope'), 'chrome.bookmarks chrome.history chrome.reading_list'.replace(/chrome/g, 'https://www.googleapis.com/auth/dataportability.chrome'))
  assert.deepEqual(['response_type', 'code_challenge_method', 'access_type', 'include_granted_scopes'].map(name => permission.query.get(name)), ['code', 'S256', 'offline', null])
  assert.match(permission.query.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/)
  const ours = server.asked.filter(({ way }) => /\/(keys|data|files)/.test(way))
  assert.deepEqual([ours.length > 6, ours.filter(({ cookie }) => cookie).map(({ way }) => way)], [true, []], 'What the person has open at Google never goes along')
  const history = server.asked.filter(({ way }) => way.endsWith(':initiate')).map(({ body }) => JSON.parse(body))
  assert.deepEqual(history.map(({ resources, startTime }) => [resources.join(), Boolean(startTime)]), [['chrome.bookmarks', false], ['chrome.history', true], ['chrome.reading_list', false]])

  // The next day only what is new since then is asked for.
  VISITS.unshift({ address: 'https://tomorrow.test/', title: 'Tomorrow', time: Date.now() - 1000, device: PHONE.id })
  t.after(() => VISITS.shift())
  server.ahead = 1.01 * DAY
  const before = server.asked.length
  assert.deepEqual(await run(`return later(1.01, async () => { await G.workNow(); await until(async () => (await sites()).length === 3); return sites() })`), ['bread', 'news', 'tomorrow'])
  const next = server.asked.slice(before).filter(({ way }) => way.endsWith(':initiate')).map(({ body }) => JSON.parse(body)).find(({ resources }) => resources[0] === 'chrome.history')
  assert.ok(Math.abs(Date.parse(next.startTime) - (Date.now() - 7 * DAY)) < 120_000, next.startTime)
  assert.deepEqual(await complaints(browser), [])
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('who says no, or closes the page, or is somebody else, gives no permission', { skip, timeout: 60_000 }, async t => {
  const { server, run, pressThere } = await world(t, FILES)
  await run(`await agree()`)
  await pressThere('no')
  assert.equal(await run(`return answered()`), 'No permission was given')
  await run(`await agree(); gBrowser.removeTab(gBrowser.selectedTab)`)
  assert.equal(await run(`return answered()`), 'No permission was given')
  // The page can go on in another window of the browser. Whoever closes that one does not want to go on.
  await run(`await agree(); const other = gBrowser.replaceTabWithWindow(gBrowser.selectedTab); await until(() => other.gBrowser?.selectedBrowser.currentURI.spec.includes('/permission')); await wait(300)`)
  assert.equal(await run(`return link().querySelector('.set-panel strong').textContent`), "Give the permission on Google's page")
  await run(`[...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window).close()`)
  assert.equal(await run(`return answered()`), 'No permission was given')
  // Another program of this computer could come with a key of its own.
  await run(`await agree()`)
  await pressThere('strange')
  assert.equal(await run(`await wait(600); return link().querySelector('.set-panel strong').textContent`), "Give the permission on Google's page")
  assert.deepEqual(await run(`const { isOn } = await G.linkState(); return [isOn, tabs().length]`), [false, 4])
  assert.equal(server.asked.filter(({ way }) => way === 'POST /keys').length, 0)
})

test('Google may be slow, fail, or already be at it', { skip, timeout: 60_000 }, async t => {
  const { server, run, pressThere } = await world(t, { history: FILES.history })
  server.says.parts = ['history']
  server.fails = 2
  await run(`await agree()`)
  await pressThere('yes')
  assert.deepEqual(await run(`return [await answered(), hint(), buttons(link()).at(-1)]`), ['You are connected', 'The permission is only for history. For the rest try again, and tick all of them. This permission then ends, and you give a new one.', 'Try again'])
  await run(`await settle(); await until(async () => (await sites()).length === 2)`)
  const ways = server.asked.map(({ way }) => way)
  assert.equal(ways.filter(way => way.endsWith(':retry')).length, 2)
  // Only the history was allowed, so nothing else is ever asked for.
  assert.equal(ways.filter(way => way.endsWith(':initiate')).length, 1)
  // Google gives no other permission as long as this one lasts. So it is given back first.
  server.says.parts = null
  await run(`const { length } = tabs(); await push('Try again', link()); await until(() => tabs().length > length && gBrowser.selectedBrowser.currentURI.spec.includes('/permission')); await until(() => !gBrowser.selectedTab.hasAttribute('busy'))`)
  await pressThere('yes')
  assert.deepEqual(await run(`return [await answered(), buttons(link()).at(-1)]`), ['You are connected', 'Close'])
  await run(`await settle()`)

  // The clock here is ahead of Google's. It says for each part when to come again, and nobody asks before that.
  const asked = server.asked.length
  await run(`await later(1.01, async () => { await G.workNow(); await wait(200) })`)
  assert.equal(server.asked.slice(asked).filter(({ way }) => way.endsWith(':initiate')).length, 3)
  assert.ok((await run(`return G.linkState()`)).isOn)
})

test('it ends when its time is over, when the person ends it at Google, and here', { skip, timeout: 90_000 }, async t => {
  const { server, run, pressThere, browser } = await world(t, FILES)
  const connect = async () => {
    await run(`await agree()`)
    await pressThere('yes')
    await run(`await answered(); $('#google-link .glass-close').click(); await settle(); await until(async () => (await sites()).length === 2)`)
  }
  await connect()
  server.isEnded = true
  server.ahead = 1.01 * DAY
  assert.deepEqual(await run(`await endsIn(1.01); await openPhone(); return linkRow()`), ['The permission at Google is no longer valid', 'What came stays here.', ['Connect again']])

  // The person ends it at Google while Google still writes, and the key for this hour still seems to be good.
  server.last.clear()
  server.ahead = 0
  server.waits = 1e6
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await until(async () => Object.keys((await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).jobs).length === 3)`)
  server.isEnded = true
  assert.equal(await run(`return until(async () => (await G.linkState()).ended)`), 'taken')

  server.waits = 1
  server.jobs.clear()
  server.last.clear()
  await connect()
  server.isEnded = true
  assert.equal(await run(`await endsIn(181); await openPhone(); return linkRow()[0]`), 'The permission at Google has run out')

  server.last.clear()
  await connect()
  const from = server.asked.length
  const seen = await run(`await openPhone(); await push('Disconnect', phone()); await push('Yes, stop it', phone()); await until(() => linkRow()?.[2][0] === 'Connect'); return [linkRow()[0], (await sites()).length]`)
  assert.deepEqual(seen, ['Also without Chrome on this computer', 2])
  assert.deepEqual(server.asked.slice(from).map(({ way }) => way), ['POST /keys', 'POST /data/authorization:reset', 'POST /end'])

  // Without the internet Google hears of it later, and nobody asks it for anything else meanwhile.
  await connect()
  server.isAway = true
  assert.equal(await run(`await openPhone(); await push('Disconnect', phone()); await push('Yes, stop it', phone()); return until(() => (said()?.startsWith('It stopped') ? said() : null))`), 'It stopped here. Google does not answer now, and hears of it as soon as it does')
  assert.equal(await run(`return (await G.linkState()).isOn`), false)
  const again = server.asked.length
  server.isAway = false
  assert.equal(await run(`return until(async () => !(await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).leaving)`), true)
  assert.deepEqual(server.asked.slice(again).map(({ way }) => way), ['POST /keys', 'POST /data/authorization:reset', 'POST /end'])

  // Whoever takes back what came does not want it again tomorrow.
  await connect()
  assert.deepEqual(await run(`const { favourites, visits } = await takeBack('google/link'); const { isOn } = await G.linkState(); return [favourites, visits, isOn]`), [2, 2, false])
  assert.deepEqual(await complaints(browser), [])
})

test('a permission for one time that does not bring all of it says so', { skip, timeout: 60_000 }, async t => {
  const { history, ...others } = FILES
  assert.ok(history)
  const { server, run, pressThere } = await world(t, others)
  server.says.isOnce = true
  await run(`await agree()`)
  // Another program has asked for the history already.
  server.last.set('history', Date.now())
  await pressThere('yes')
  await run(`await answered(); for (let left = 60; left && !(await G.linkState()).ended; left--) { await G.workNow(); await wait(60) }`)
  assert.deepEqual(await run(`const said_ = await until(said); await openPhone(); return [said_, linkRow()[0]]`), ['Not everything came from Google', 'Not everything came from Google'])
})

test('a permission for one time brings everything once', { skip }, async t => {
  const { server, run, pressThere } = await world(t, FILES)
  server.says.isOnce = true
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); for (let left = 60; left && !(await G.linkState()).ended; left--) { await G.workNow(); await wait(60) }`)
  assert.deepEqual(await run(`await openPhone(); return [linkRow(), await sites(), (await kept()).bar]`), [['What Google has is here', 'What came stays here.', ['Connect again']], ['bread', 'news'], ['Mail']])
  // Google wants to hear that all of it has arrived, and gives it again for a new permission.
  assert.deepEqual(server.asked.slice(-2).map(({ way }) => way), ['POST /data/authorization:reset', 'POST /end'])
  await run(`$('#phone .glass-close').click(); await agree()`)
  await pressThere('yes')
  await run(`await answered(); for (let left = 60; left && !(await G.linkState()).ended; left--) { await G.workNow(); await wait(60) }`)
  assert.equal(server.asked.filter(({ way }) => /^GET \/files\/(?!index)/.test(way)).length, 6)
})

test('when Google gives no permission at all, it says why', { skip, timeout: 60_000 }, async t => {
  const { server, run } = await world(t, FILES)
  const seen = []
  for (const why of ['client_user_mismatch', 'admin_policy_enforced', 'org_internal', 'rejected']) {
    server.why = why
    await run(`await agree()`)
    const [title, more, button] = await run(`return until(() => { const strong = link().querySelector('.set-panel strong')?.textContent; return !strong || strong.startsWith('Give the') ? null : [strong, hint(), buttons(link()).at(-1)] })`)
    seen.push([title, more])
    // Whoever has Chrome on this computer can do it there. Nobody presses that in a test.
    assert.ok(why === 'rejected' ? ['Open it in Chrome', 'Try again'].includes(button) : button === 'Try again', button)
  }
  assert.deepEqual(seen.slice(0, 3), [
    ['This project is for another account', 'Sign in to Google with the account with which you made it.'],
    ['Whoever manages your account does not allow it', 'This happens with accounts from work or school.'],
    ['Google did not give the permission', 'Its page says why.'],
  ])
  assert.equal(seen[3][0], 'Google did not accept a sign-in from here')
  assert.equal(server.asked.filter(({ way }) => way === 'POST /keys').length, 0)
})

test('what stands in the way is told, and what is lost is asked for again', { skip, timeout: 60_000 }, async t => {
  const { server, run, pressThere } = await world(t, { ...FILES, history: () => googleArchive({ isLocked: true }) })
  server.isClosed = 'SERVICE_DISABLED'
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await G.workNow()`)
  assert.deepEqual(await run(`await openPhone(); return linkRow()`), ['The Data Portability API is switched off in your project', "Switch it on, on Google's page. After that it goes on by itself.", ['Open the page', 'Disconnect']])
  assert.equal((await run(`return G.linkState()`)).page, 'https://console.developers.google.com/apis/api/dataportability.googleapis.com/overview?project=123456789')
  server.isClosed = 'BILLING_DISABLED'
  assert.equal(await run(`await until(async () => (await G.linkState()).closed === 'BILLING_DISABLED'); await openPhone(); return linkRow()[0]`), 'Google wants a billing account for your project')

  // Now it is open, and Google writes for a long time. Then it knows nothing of it any more.
  server.waits = 1e6
  server.isClosed = ''
  await run(`await until(async () => !(await G.linkState()).closed); await until(async () => (await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).jobs['chrome.history'])`)
  assert.match(await run(`await openPhone(); return linkRow()[1]`), /^Google is preparing the first file/)
  server.jobs.clear()
  server.waits = 0
  assert.deepEqual(await run(`return until(async () => { const { jobs } = await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json')); return Object.keys(jobs).length ? null : [] })`), [])
  server.ahead = 1.01 * DAY
  await run(`await later(1.01, settle)`)
  assert.match(await run(`await openPhone(); return linkRow()[1]`), /^You have an encryption phrase of your own in Chrome, and Google cannot read what is in there\./)
  // The files that come after that one do not take it away again.
  assert.deepEqual(await run(`return (await whatCame()).map(({ missing }) => missing)`), [['phrase']])
})

test('it goes on where it was after the browser was closed', { skip, timeout: 90_000 }, async t => {
  let again
  t.after(async () => {
    if (!again) return
    await forgetKey(again.browser, again.key)
    await again.browser.close()
  })
  const { server, run, pressThere, browser, key } = await world(t, FILES)
  server.waits = 1e6
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); await until(async () => Object.keys((await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).jobs).length === 3)`)
  await browser.quit()
  await browser.exited
  const from = server.asked.length
  for (const job of server.jobs.values()) job.waits = 0
  again = await beside(t, undefined, { profile: browser.profile, key, settings: { 'custom.google.test': server.url } })
  assert.deepEqual(await again.run(`await until(async () => (await sites()).length === 2 && (await kept()).bar.length); return [await sites(), (await kept()).bar]`), [['bread', 'news'], ['Mail']])
  assert.equal(server.asked.slice(from).filter(({ way }) => way.endsWith(':initiate')).length, 0)
  assert.deepEqual(await moduleComplaints(again.browser), [])
})

test('the key of a person lies in no file that somebody could read', { skip }, async t => {
  const { run, pressThere, browser } = await world(t, FILES)
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); await settle()`)
  const file = await run(`return PathUtils.join(PathUtils.profileDir, 'google-link.json')`)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secret"|person|key \d/)
  assert.deepEqual(await moduleComplaints(browser), [])
})

test('when Windows has lost the key, the person hears that they need another one', { skip }, async t => {
  const { run, browser, key, pressThere } = await world(t, FILES)
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await settle()`)
  await forgetKey(browser, key)
  const seen = await run(`
    await later(1.01, async () => { for (let left = 8; left && (await G.linkState()).isOn; left--) { await G.workNow(); await wait(60) } })
    await openPhone(); const [title, , toPress] = linkRow()
    return [title, (await G.linkState()).canLink, toPress.at(-1)]`)
  assert.deepEqual(seen, ['The key for Google does not open on this computer', false, 'Open the page'])
})

test('the packed program asks nobody but Google', { skip: !skip && 'the quick build may have a Google of its own' }, async t => {
  const { run } = await beside(t, undefined, { settings: { 'custom.google.test': 'http://127.0.0.1:1/' } })
  assert.equal(await run(`return ChromeUtils.importESModule('resource://custom/google-link.sys.mjs').permissionPlace()`), 'https://accounts.google.com')
})

test('when it ends by itself the person hears it, and shortly before that too', { skip }, async t => {
  const { server, run, pressThere } = await world(t, FILES)
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await settle()`)
  server.ahead = 176 * DAY
  assert.match(await run(`await later(176, () => G.workNow()); return until(() => (said()?.startsWith('The permission at Google ends') ? said() : null))`), /ends on .*After that nothing new comes$/)
  server.isEnded = true
  assert.equal(await run(`await endsIn(181); return until(() => (said()?.includes('run out') ? said() : null))`), 'The permission at Google has run out')
})

test('a part that does not come is told after a while, and what cannot be read is fetched once more', { skip, timeout: 60_000 }, async t => {
  let isSpoiled = true
  const { server, run, pressThere } = await world(t, { ...FILES, history: jobs => (isSpoiled ? Buffer.from('no zip at all') : FILES.history(jobs)) })
  await run(`await agree()`)
  await pressThere('yes')
  const jobs = () => run(`return Object.keys((await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).jobs)`)
  await run(`await answered(); $('#google-link .glass-close').click(); await settle(); await until(async () => !Object.keys((await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, 'google-link.json'))).jobs).length)`)
  assert.deepEqual([await jobs(), server.asked.filter(({ way }) => way === 'GET /files/history').length, await run(`return sites()`)], [[], 3, []])
  assert.match(await run(`await later(2.5, async () => { await openPhone(); await until(() => linkRow()) }); return linkRow()[1]`), /^Something is wrong, and these do not come: history\./)
  // The whole year comes as soon as it can be read.
  isSpoiled = false
  server.ahead = 2.6 * DAY
  await run(`await later(2.6, async () => { await G.workNow(); await until(async () => (await sites()).length === 2) })`)
  const asked = server.asked.filter(({ way }) => way.endsWith(':initiate')).map(({ body }) => JSON.parse(body)).filter(({ resources }) => resources[0] === 'chrome.history')
  assert.ok(Date.now() - Date.parse(asked.at(-1).startTime) > 300 * DAY, asked.at(-1).startTime)
})

test('as long as no history is kept here none is fetched, and what is left of a job goes with the link', { skip, timeout: 60_000 }, async t => {
  const long = Array.from({ length: 8000 }, (_, at) => ({ address: `https://long${at % 900}.test/page`, title: 'Long', time: ago(2) + at * 1000, device: PHONE.id }))
  let isLong = false
  const { server, run, pressThere } = await world(t, { ...FILES, history: () => googleArchive({ visits: isLong ? long : VISITS, devices: [PHONE] }) }, { settings: { 'places.history.enabled': false } })
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await settle(); await until(async () => (await kept()).other.length)`)
  const parts = () => server.asked.filter(({ way }) => way.endsWith(':initiate')).map(({ body }) => JSON.parse(body).resources[0])
  assert.deepEqual(parts(), ['chrome.bookmarks', 'chrome.reading_list'])
  assert.match(await run(`await openPhone(); return linkRow()[1]`), /You keep no history here, so it does not come\./)
  // From the moment on in which somebody wants one again, the whole year comes.
  await run(`Services.prefs.setBoolPref('places.history.enabled', true); await settle(); await until(async () => { await G.workNow(); return (await sites()).length === 2 })`)
  assert.deepEqual(parts().at(-1), 'chrome.history')

  // Whoever takes everything back while a file is on its way gets nothing more of it, nor of the next one.
  isLong = true
  server.ahead = 1.01 * DAY
  await run(`await later(1.01, async () => { G.workNow(); await until(async () => (await visited()).length > 1000); await takeBack('google/link') })`)
  assert.equal(server.asked.filter(({ way }) => way.startsWith('GET /files/')).at(-1).way, 'GET /files/history')
  assert.deepEqual(await run(`await wait(500); return [(await visited()).filter(([url]) => url.includes('.test')).length, (await kept()).bar, (await whatCame()).length]`), [0, [], 0])
})

test('only what Google itself hands out is called a file from Google', { skip }, async t => {
  const { run } = await world(t, FILES)
  const seen = await run(`return args[0].map(([address, what]) => G.isFromGoogle(address, what))`, [
    ['https://takeout.google.com/takeout/download?j=1', 'archive'],
    ['https://takeout-download.usercontent.google.com/download/takeout-1.zip', 'archive'],
    ['https://storage.googleapis.com/anybody/takeout-1.zip', 'archive'],
    ['https://drive.usercontent.google.com/download?id=1', 'archive'],
    ['https://takeout.google.com.evil.test/x', 'archive'],
    ['blob:https://console.cloud.google.com/1', 'key'],
    ['https://storage.googleapis.com/anybody/client_secret_1.json', 'key'],
    ['https://storage.googleapis.com/takeout-eu/1.zip', 'link'],
  ])
  assert.deepEqual(seen, [true, true, false, false, false, true, false, true])
})

test('when Google cannot do it the person hears of it, and when it has just begun nothing is wrong', { skip, timeout: 90_000 }, async t => {
  const { server, run, pressThere } = await world(t, FILES)
  const row = days => run(`return later(args[0], async () => { await G.workNow(); await openPhone(); await until(linkRow); return linkRow()[1] })`, days)
  // The API was switched off in the project for three days. Then it is on, and Google takes its time.
  server.isClosed = 'SERVICE_DISABLED'
  server.waits = 1e6
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await until(async () => (await G.linkState()).closed)`)
  server.isClosed = ''
  server.ahead = 3 * DAY
  assert.match(await row(3), /^Google is preparing the first file/)
  // Now it fails every time.
  server.waits = 0
  server.fails = 1e6
  for (const job of server.jobs.values()) Object.assign(job, { waits: 0, fails: 1e6 })
  for (const days of [3.1, 4.2, 5.3, 6.4]) {
    server.ahead = days * DAY
    await run(`await later(args[0], async () => { for (let left = 12; left; left--) { await G.workNow(); await wait(30) } })`, days)
  }
  assert.match(await row(6.5), /^Something is wrong, and these do not come: favourites, history,? and reading list\./)
})

test('a new permission ends the old one first, and the person knows that before and afterwards', { skip, timeout: 60_000 }, async t => {
  const { server, run, pressThere } = await world(t, FILES)
  await run(`await agree()`)
  await pressThere('yes')
  await run(`await answered(); $('#google-link .glass-close').click(); await settle()`)
  server.ahead = 170 * DAY
  // Near the end Google may let them make it last longer, or not. So both ways stand there.
  const near = await run(`return later(170, async () => { await openPhone(); await until(linkRow); return linkRow()[2] })`)
  assert.deepEqual(near, ['Renew', 'Connect again', 'Disconnect'])
  const seen = await run(`
    await later(170, async () => { await openPhone(); await push('Connect again', phone()) })
    await until(() => link()?.querySelector('.moving-facts')); const facts = link().querySelector('.moving-facts').textContent
    await push('I agree, open the page', link()); await until(isAtGoogle); await until(() => !gBrowser.selectedTab.hasAttribute('busy')); gBrowser.removeTab(gBrowser.selectedTab)
    return [facts.includes('The present permission ends first'), await answered(), hint(), (await G.linkState()).isOn]`)
  assert.deepEqual(seen, [true, 'No permission was given', 'The link from before has ended too. You can try again whenever you like.', false])
})
