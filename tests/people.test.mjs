// Several people on one computer, each with a browser of their own: how somebody is added, what they see of each other, whose browser
// opens, and what happens when the list of them is lost.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { ago } from './lib/moving.mjs'
import { oldBrowser, oldFirefox } from './lib/old-browser.mjs'
import { crowd } from './lib/people.mjs'
import { site } from './lib/site.mjs'

const WINDOW = `
  const win = () => $('#people')
  const press = async words => { const one = await until(() => [...win().querySelectorAll('button')].find(button => button.checkVisibility() && !button.disabled && [button.textContent, button.ariaLabel].includes(words))); if (!one) throw new Error('No button: ' + words + ' among ' + [...win().querySelectorAll('button')].map(button => button.textContent || button.ariaLabel).join(' | ')); one.click(); await wait(200) }
  const head = () => win().querySelector('header h3').textContent
  const fields = () => [...win().querySelectorAll('input')]
  const write = (field, words) => { field.value = words; field.dispatchEvent(new Event('input')) }
  const fromMenu = async () => { all('.rail-brand').find(one => one.checkVisibility()).click(); const line = await until(() => all('#menu .menu-line').find(one => one.textContent === 'People')); line.click(); await until(() => win()?.querySelector('.moving button')) }
  const names = () => [...win().querySelectorAll('.set-about:has(.person-face) strong')].map(one => one.textContent)
  const brand = () => all('.rail-brand strong').find(one => one.checkVisibility()).textContent
`

/** Somebody with a browser, who makes one more for \`kind\`. Gives back both. As soon as there are two, the browser asks at the start who
 * is there. Whoever has to press nothing there says no to that first, except in the tests about that question (\`asks\`). */
async function two(t, { kind = 'For me, separately', name = 'Work', before = '', make, letters, settings, env, asks = false } = {}) {
  const people = crowd(t, make, { letters })
  const first = await people.start({ settings: { 'custom.guide.done': true, ...settings }, env })
  await first.run(before)
  await first.run(
    `${WINDOW} await fromMenu(); await press('Somebody new'); await press(args[0])
     const [who, mine] = fields(); write(who, args[1]); write(mine, 'Maria'); if (window.chosen) [...win().querySelectorAll('.set-choice')].find(one => one.textContent.startsWith(window.chosen)).click(); await wait(1100); await press('Make it'); await until(() => names().length === 2)`,
    [...KINDS].find(one => one.startsWith(kind)),
    name,
  )
  const second = await people.reach()
  await second.run(`await until(() => People.me())`)
  // Whoever says something last also counts as the one who was there last. The other one hears of it a moment later, and until then would
  // write down that it still asks.
  if (!asks) {
    await second.run(`await People.askAtStart(false)`)
    await first.run(`const { currentProfile: mine } = Cc['@mozilla.org/toolkit/profile-service;1'].getService(Ci.nsIToolkitProfileService); await until(() => !mine.showProfileSelector)`)
  }
  return { people, first, second }
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const KINDS = ['For me, separatelyFor work, or for a second account. Everything looks as it does here.', 'For somebody elseIt begins with their own questions and settings.']

test('one more browser for the same person, beside this one and with nothing of it', { timeout: 100_000 }, async t => {
  const { people, first, second } = await two(t, { asks: true, before: `Services.prefs.setBoolPref('custom.easy', true); const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); await PlacesUtils.history.insert({ url: 'https://mine.test/', visits: [{}] })` })
  const seen = browser => browser.run(`const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); ${WINDOW}
    return { brand: brand(), easy: Services.prefs.getBoolPref('custom.easy', false), guide: Boolean($('#guide')), hasMine: Boolean(await PlacesUtils.history.fetch('https://mine.test/')), others: People.others().map(({ name }) => name), title: document.title.includes(People.me().name) }`)
  assert.deepEqual(await seen(first), { brand: 'Maria', easy: true, guide: false, hasMine: true, others: ['Work'], title: true })
  assert.deepEqual(await seen(second), { brand: 'Work', easy: true, guide: false, hasMine: false, others: ['Maria'], title: true })
  // From now on the browser asks at the start who is there, without anybody having asked for that.
  assert.equal(people.list().asks, true)
  assert.equal(await first.run(`${WINDOW} return win().querySelector('[role="switch"]').ariaChecked`), 'true')

  // What one of them changes the other one sees.
  const [{ id }] = (await first.run(`return People.everybody()`)).filter(({ name }) => name === 'Work')
  await first.run(`${WINDOW} await press('Change: Work'); write(fields()[0], 'The office'); await press('house'); await press('Save'); await until(() => names().includes('The office'))`)
  assert.deepEqual(await second.run(`${WINDOW} await until(() => brand() === 'The office'); return [brand(), Services.prefs.getStringPref('custom.person.look')]`), ['The office', 'green house'])
  assert.ok(id > 0)
})

test('a browser for somebody else begins with their own questions, and with nothing of the first one', { timeout: 100_000 }, async t => {
  const { first, second } = await two(t, { kind: 'For somebody else', name: 'Nikos', before: `Services.prefs.setBoolPref('custom.easy', true)` })
  assert.deepEqual(await second.run(`return [Boolean(await until(() => $('#guide .guide-page'))), Services.prefs.getBoolPref('custom.easy', false), People.me().name]`), [true, false, 'Nikos'])
  // Whoever opens somebody whose browser is open already only gets it in front. The menu has all of them.
  const seen = await first.run(`all('.rail-brand').find(one => one.checkVisibility()).click(); const face = await until(() => $('#menu .people-row .tile')); const name = face.textContent; face.click(); await wait(800); return [name, (await People.everybody()).length, People.isOpen(People.others()[0])]`)
  assert.deepEqual(seen, ['NNikos', 2, true])
  assert.equal(await second.run(`return [...Services.wm.getEnumerator('navigator:browser')].length`), 1)
})

test('whose browser opens for a link: whoever was used last, or the one that somebody has chosen', { timeout: 100_000 }, async t => {
  const { people, first, second } = await two(t)
  await wait(1200)
  const opened = async address => { await people.start({ address, isExpected: false }); await wait(3500); return [await first.run(`return pages()`), await second.run(`return pages()`)].map(all => all.includes(address)) }
  assert.deepEqual(await opened('https://one.test/'), [false, true])
  const [{ id }] = (await first.run(`return People.everybody()`)).filter(({ isMe }) => isMe)
  await first.run(`${WINDOW};[...win().querySelectorAll('.set-choice')].find(one => one.textContent === 'Maria').click(); await until(() => People.usualOne())`)
  assert.equal(await first.run(`return People.usualOne()`), String(id))
  assert.deepEqual(await opened('https://two.test/'), [true, false])
  // The other one hears of that too, and does not take the place of the chosen one.
  assert.equal(await second.run(`await until(() => People.usualOne()); window.dispatchEvent(new Event('activate')); await wait(900); return People.usualOne()`), String(id))
  assert.deepEqual(await opened('https://three.test/'), [true, false])
})

test('a list that is lost or spoiled is made again from the second one', { timeout: 120_000 }, async t => {
  const { people, first, second } = await two(t)
  const chosen = await first.run(`const [{ id, name }] = People.others(); await People.setUsualOne(id); await wait(500); return name`)
  assert.equal(chosen, 'Work')
  second.quit()
  await first.quit()
  await wait(3500)
  const groups = path.join(people.roaming, 'Profile Groups')
  const [list] = readdirSync(groups).filter(name => name.endsWith('.sqlite'))
  for (const [name, spoil] of [['lost', () => rmSync(path.join(groups, list))], ['spoiled', () => writeFileSync(path.join(groups, list), 'This is no list any more. '.repeat(500))]]) {
    for (const part of ['-wal', '-shm']) rmSync(path.join(groups, list + part), { force: true })
    spoil()
    const again = await people.start()
    assert.deepEqual([name, await again.run(`await until(() => People.others().length); return [People.me()?.name, People.others().map(({ name }) => name), (await People.everybody()).find(({ id }) => String(id) === People.usualOne())?.name]`)], [name, ['Work', ['Maria'], 'Work']])
    await again.quit()
    await wait(2500)
  }
  assert.ok(readdirSync(groups).some(name => name.includes('spoiled')))
})

test('the question at the start: who is there, what the engine hears, and that nobody has to be asked again', { timeout: 90_000 }, async t => {
  const { people, first } = await two(t, { asks: true })
  assert.equal(people.list().asks, true)
  const seen = await first.run(`
    const answer = Cc['@mozilla.org/embedcomp/dialogparam;1'].createInstance(Ci.nsIDialogParamBlock)
    answer.objects = Cc['@mozilla.org/array;1'].createInstance(Ci.nsIMutableArray)
    const asked = window.openDialog('chrome://browser/content/profiles/profiles.html', '_blank', 'chrome,titlebar,centerscreen', answer)
    const inside = await until(() => { const { document } = asked; return document.querySelectorAll('.people button').length === 2 && document })
    const before = [inside.title, [...inside.querySelectorAll('.people button > span:last-child')].map(one => one.textContent), inside.activeElement.textContent.endsWith('Maria')]
    inside.getElementById('again').click();[...inside.querySelectorAll('.people button')][0].click()
    await until(() => asked.closed)
    const [root, local] = [0, 1].map(at => answer.objects.queryElementAt(at, Ci.nsIFile).path)
    return [...before, answer.GetInt(0) === Ci.nsIToolkitProfileService.launchWithProfile, root === PathUtils.profileDir, local === PathUtils.localProfileDir]`)
  assert.deepEqual(seen, ['Who is there?', ['Maria', 'Work'], true, true, true, true])
  await wait(600)
  assert.equal(people.list().asks, false)
})

const SKIP = (process.env.BUILD ?? 'release') === 'quick' && 'the quick build goes on from there on the desktop that everybody sees'

test('with several people it asks at the start who is there, and that can be turned off there too', { skip: SKIP, timeout: 120_000 }, async t => {
  const { people, first, second } = await two(t, { asks: true })
  assert.equal(people.list().asks, true)
  second.quit()
  await first.quit()
  await wait(3500)

  const begin = async (...names) => {
    const { reach } = await people.start({ isExpected: false })
    assert.equal(await people.press(...names), names.join('|'))
    return reach()
  }
  const name = browser => browser.run(`return (await until(() => People.me())).name`)
  const again = await begin('Work')
  assert.equal(await name(again), 'Work')
  await again.quit()
  await wait(3000)
  // The other one, and nobody is asked any more from now on.
  const other = await begin('Ask every time the browser opens', 'Maria')
  assert.equal(await name(other), 'Maria')
  assert.equal(people.list().asks, false)
  assert.equal(await other.run(`await until(() => People.others().length); return People.asksAtStart()`), false)
  await other.quit()
  await wait(3000)
  assert.equal(await name(await people.start()), 'Maria')
})

test('after a crash everybody comes back to their own browser, also with Greek letters in the folder', { skip: SKIP, timeout: 150_000 }, async t => {
  // Nobody has agreed to send anything, and there is nobody at this address either.
  const env = { MOZ_CRASHREPORTER_DISABLE: '', MOZ_CRASHREPORTER: '1', MOZ_CRASHREPORTER_URL: 'http://127.0.0.1:9/' }
  const web = await site({ '/': '<!doctype html><title>What she was reading</title>' })
  t.after(() => web.close())
  const { people, first } = await two(t, { letters: 'Μαρία', env, settings: { 'browser.sessionstore.interval': 500 } })
  const mine = await first.run(`return PathUtils.filename(PathUtils.profileDir)`)
  assert.ok((await first.run(`return PathUtils.profileDir`)).startsWith(people.roaming))
  // Links open with the other one, so without a word about whose it is that one would come.
  await first.run(`await People.setUsualOne(People.others()[0].id); gBrowser.selectedTab = gBrowser.addTrustedTab(args[0]); await wait(3000)`, web.url)
  first.run(`const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs'); setTimeout(() => { ctypes.cast(ctypes.intptr_t(8), ctypes.PointerType(ctypes.int32_t)).contents.value = 1 }, 100)`).catch(() => {})
  await wait(1500)
  const again = await people.reach(mine, 60_000)
  assert.deepEqual(await again.run(`return [(await until(() => People.me()))?.name, Boolean(await until(() => pages().includes(args[0])))]`, web.url), ['Maria', true])
})

test('whoever closes their browser leaves the links to the one that is still open', { timeout: 100_000 }, async t => {
  const { people, first, second } = await two(t)
  const [mine, theirs] = [await first.run(`return PathUtils.filename(PathUtils.profileDir)`), await second.run(`return PathUtils.filename(PathUtils.profileDir)`)]
  await wait(1200)
  assert.equal(people.list().usual, `Profiles/${theirs}`)
  second.quit()
  await wait(4000)
  assert.equal(people.list().usual, `Profiles/${mine}`)
  await people.start({ address: 'https://one.test/', isExpected: false })
  await wait(3500)
  assert.equal(await first.run(`return pages().includes('https://one.test/')`), true)
})

test('people of whom the browser has lost every trace are found again, and nobody loses what they have now', { timeout: 120_000 }, async t => {
  const { people, first, second } = await two(t, { before: `const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://hers.test/', title: 'Hers' })` })
  second.quit()
  await first.quit()
  await wait(3500)
  for (const name of ['profiles.ini', 'installs.ini']) rmSync(path.join(people.roaming, name), { force: true })
  // The browser begins with nothing. It says so by itself, and the window has a button.
  const again = await people.start({ settings: { 'custom.guide.done': true } })
  const told = await again.run(`return (await until(() => $('#toast')?.textContent.includes('We found') && $('#toast').textContent)) ?? $('#toast')?.textContent`)
  assert.match(told, /We found the people you had here: Maria and Work/)
  const seen = await again.run(`${WINDOW} await fromMenu(); const before = head(); write(fields()[0], 'Eleni'); await press('Bring them back'); await until(() => names().length > 2); return [before, names(), People.others().map(({ name }) => name)]`)
  assert.deepEqual([seen[0], seen[2]], ['A browser for everybody', ['Maria', 'Work']])
  assert.deepEqual([seen[1].toSorted(), await again.run(`${WINDOW} return [brand(), People.me().name]`)], [['Eleni', 'Maria', 'Work'], ['Eleni', 'Eleni']])
  // Hers is as she left it.
  const folder = await again.run(`const maria = People.others().find(({ name }) => name === 'Maria'); await People.open(maria); return PathUtils.filename(maria.folder)`)
  const maria = await people.reach(folder)
  assert.deepEqual(await maria.run(`await until(() => People.others().length === 2); const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); return [People.me()?.name, Boolean(await PlacesUtils.bookmarks.fetch({ url: 'https://hers.test/' }))]`), ['Maria', true])
})

test('everybody is found again by the program in another folder, and its icon opens whoever was there last', { timeout: 150_000 }, async t => {
  const { people, first, second } = await two(t)
  second.quit()
  await first.quit()
  await wait(3500)
  // The engine knows a copy of the program by the folder in which it lies.
  const rewrite = (file, ...swaps) => existsSync(file) && writeFileSync(file, swaps.reduce((all, [from, to]) => all.replace(from, to), readFileSync(file, 'utf8')))
  for (const name of ['profiles.ini', 'installs.ini']) rewrite(path.join(people.roaming, name), [/^\[(Install)?[0-9A-F]{16}\]/m, '[$1AAAAAAAAAAAAAAAA]'])
  for (const one of readdirSync(path.join(people.roaming, 'Profiles'))) rewrite(path.join(people.roaming, 'Profiles', one, 'compatibility.ini'), [/^(Last(?:Platform|App)Dir)=.*$/gm, '$1=C:\\Elsewhere'])

  const again = await people.start({ settings: { 'custom.guide.done': true } })
  assert.match(await again.run(`return (await until(() => $('#toast')?.textContent.includes('We found') && $('#toast').textContent)) ?? $('#toast')?.textContent`), /Maria and Work/)
  await again.run(`${WINDOW} await fromMenu(); write(fields()[0], 'Eleni'); await press('Bring them back'); await until(() => names().length > 2)`)
  const folder = await again.run(`const maria = People.others().find(({ name }) => name === 'Maria'); await People.open(maria); return PathUtils.filename(maria.folder)`)
  const maria = await people.reach(folder)
  // The empty browser was only made for a moment, so whoever has their own back deletes it.
  await again.quit()
  await maria.run(`await until(() => People.others().length === 2); const eleni = People.others().find(({ name }) => name === 'Eleni'); await until(() => !People.isOpen(eleni)); await People.remove(eleni)`)
  await maria.quit()
  await wait(3500)
  assert.equal(people.list().usual, `Profiles/${folder}`)
  const last = await people.start()
  assert.deepEqual(await last.run(`return [(await until(() => People.me()))?.name, (await until(() => People.others().length && People.others())).map(({ name }) => name)]`), ['Maria', ['Work']])
})

test('two windows that show everybody do not ask each other without end', { timeout: 100_000 }, async t => {
  const { first, second } = await two(t)
  await second.run(`${WINDOW} await fromMenu(); await until(() => names().length === 2)`)
  await wait(1500)
  const told = browser => browser.run(`let count = 0; const hear = () => count++; for (const name of [People.CHANGED, 'sps-profiles-updated']) Services.obs.addObserver(hear, name); await wait(3000); for (const name of [People.CHANGED, 'sps-profiles-updated']) Services.obs.removeObserver(hear, name); return count`)
  const counts = await Promise.all([told(first), told(second)])
  assert.ok(counts.every(count => count < 4), `told ${counts.join(' and ')} times`)
})

test('what was answered in the guide is the last word about things from another browser', { timeout: 100_000 }, async t => {
  const make = data => {
    const old = oldBrowser(data, { Default: { name: 'Nikos', gaia_name: 'Nikos K.', user_name: 'nikos@mail.test', gaia_id: '2', active_time: 2 } })
    old.people.Default.favourites({ bar: [{ title: 'Boats', address: 'https://boats.test/', added: ago(3) }] })
    return old
  }
  const { second } = await two(t, { kind: 'For somebody else', name: 'Nikos', make, before: `window.chosen = 'Nikos K.'` })
  assert.equal(await second.run(`return Services.prefs.getStringPref('custom.people.wished', '')`), 'chrome/Default')
  const seen = await second.run(`
    await until(() => $('#guide .guide-page')); $('#guide .glass-close').click(); await wait(500)
    const next = OpenBrowserWindow(); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(2500)
    const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
    const { children = [] } = await PlacesUtils.promiseBookmarksTree(PlacesUtils.bookmarks.toolbarGuid)
    return [Services.prefs.prefHasUserValue('custom.people.wished'), Boolean(next.document.querySelector('#moving')), children.length]`)
  assert.deepEqual(seen, [false, false, 0])
})

test('a browser that could not be made leaves nothing behind, and nobody is taken for somebody else', { timeout: 100_000 }, async t => {
  const { people, first } = await two(t)
  const folders = () => readdirSync(path.join(people.roaming, 'Profiles')).length
  const before = folders()
  const seen = await first.run(`
    const picture = new File([new Uint8Array(4)], 'face.png', { type: 'image/png' })
    const failed = await People.add({ name: 'Nobody', look: 'red', picture, fill: () => { throw new Error('No room') } }).then(() => '', String)
    const [work] = People.others()
    // The engine gives the number of somebody who was deleted to the next one.
    const other = await People.remove({ ...work, folder: work.folder + 'x' }).then(() => 'deleted', String)
    return [failed, other, (await People.everybody()).length]`)
  assert.deepEqual(seen, ['Error: No room', 'Error: This person is not here any more', 2])
  assert.equal(folders(), before)
})

test('no browser closes for a new version while something there would be lost', { timeout: 150_000 }, async t => {
  const { first, second } = await two(t)
  // A page that asks before it closes. Nobody answers for whoever writes in it.
  await second.run(`Services.prefs.setBoolPref('dom.require_user_interaction_for_beforeunload', false); gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Letter</title><script>addEventListener("beforeunload", event => event.preventDefault())</script>'); await until(() => gBrowser.selectedTab.label === 'Letter'); await wait(500)`)
  const isClosed = first.run(`return People.closeOthers()`)
  await wait(6000)
  assert.equal(await first.run(`return People.isOpen(People.others()[0])`), true)
  assert.equal(await isClosed, false)
  // It was asked once, and that request is over.
  await first.run(`await People.comeBack()`)
  assert.equal(await second.run(`return gBrowser.tabs.some(({ label }) => label === 'Letter')`), true)
})

test('reports about crashes go only from the browser in which they happened', { timeout: 100_000 }, async t => {
  const { people, first } = await two(t)
  const mine = await first.run(`return PathUtils.profileDir`)
  const pending = path.join(people.roaming, 'Crash Reports', 'pending')
  mkdirSync(pending, { recursive: true })
  for (const [id, folder] of [['hers', mine], ['his', `${mine}x`]]) writeFileSync(path.join(pending, `${id}.extra`), JSON.stringify({ ProfileDirectory: folder }))
  const sent = await first.run(`
    const { CrashSubmit } = ChromeUtils.importESModule('resource://gre/modules/CrashSubmit.sys.mjs')
    const { UnsubmittedCrashHandler } = ChromeUtils.importESModule('resource:///modules/ContentCrashHandlers.sys.mjs')
    const sent = []; CrashSubmit.submit = async id => sent.push(id)
    await UnsubmittedCrashHandler.submitReports(['hers', 'his'], CrashSubmit.SUBMITTED_FROM_AUTO); await wait(300); return sent`)
  assert.deepEqual(sent, ['hers'])
})

test('each of them says for themselves whether reports about crashes may be sent', { timeout: 100_000 }, async t => {
  const REPORTS = 'browser.crashReports.unsubmittedCheck.autoSubmit2'
  const { first, second } = await two(t, { kind: 'For somebody else', name: 'Nikos' })
  const reports = browser => browser.run(`return Services.prefs.getBoolPref(args[0])`, REPORTS)
  const before = await reports(second)
  await first.run(`Services.prefs.setBoolPref(args[0], !args[1]); await wait(300); await People.askAtStart(true)`, REPORTS, before)
  // The other one hears of what counts for all of them, and only of that.
  assert.equal(await second.run(`return Boolean(await until(() => People.asksAtStart()))`), true)
  await wait(500)
  assert.deepEqual([await reports(first), await reports(second)], [!before, before])
})

test('all of them close for a moment when a new version comes in, and are there again afterwards', { timeout: 120_000 }, async t => {
  const { people, first, second } = await two(t)
  await second.run(`gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/plain,What I was reading'); await wait(1500); await ChromeUtils.importESModule('resource:///modules/sessionstore/TabStateFlusher.sys.mjs').TabStateFlusher.flushWindow(window)`)
  const theirs = await second.run(`return PathUtils.filename(PathUtils.profileDir)`)
  // Nobody has to press anything there.
  assert.deepEqual(await first.run(`const before = (await People.othersOpen()).map(({ name }) => name); const isDone = await People.closeOthers(); return [before, isDone, (await People.othersOpen()).length]`), [['Work'], true, 0])
  // Here the first one would start again. The quick build does that on the desktop that everybody sees, so this test only goes on with
  // what comes after that.
  const [asked] = await first.run(`return JSON.parse(Services.prefs.getStringPref('custom.people.reopen'))`)
  assert.deepEqual(asked, await first.run(`const [{ id, folder }] = People.others(); return { id, folder }`))
  await first.run(`await People.comeBack()`)
  // With what was open in it.
  const other = await people.reach(theirs)
  assert.equal(await other.run(`return Boolean(await until(() => pages().some(address => address.includes('What I was reading'))))`), true)
  assert.deepEqual(await first.run(`await until(async () => (await People.othersOpen()).length); return (await People.othersOpen()).map(({ name }) => name)`), ['Work'])
  // It closes and comes back once, and not at every start.
  assert.equal(await first.run(`return Services.prefs.prefHasUserValue('custom.people.reopen')`), false)
})

test('somebody can be deleted with everything of theirs, but not while their browser is open', { timeout: 100_000 }, async t => {
  const { people, first, second } = await two(t)
  const folder = await second.run(`return PathUtils.filename(PathUtils.profileDir)`)
  const remove = `await press('Delete'); await wait(700); await press('Yes, delete all of it'); await wait(800)`
  assert.equal(await first.run(`${WINDOW} await press('Change: Work'); ${remove}; return $('#toast').textContent.includes('Close the browser of “Work” first')`), true)
  assert.ok(people.exists(`Profiles/${folder}/prefs.js`))
  second.quit()
  await wait(4000)
  // Alone again: our own name stands there, and nothing speaks of people any more.
  assert.deepEqual(await first.run(`${WINDOW} await until(() => [...win().querySelectorAll('button')].some(one => one.textContent === 'Delete')); ${remove}; await until(() => !People.me()); return [head(), brand(), People.others().length]`), ['A browser for everybody', await first.run(`return Services.strings.createBundle('chrome://branding/locale/brand.properties').GetStringFromName('brandShortName')`), 0])
  assert.equal(people.exists(`Profiles/${folder}`), false)
})

test('after the one with whom links open was deleted the browser still opens', { timeout: 150_000 }, async t => {
  const { people, first, second } = await two(t)
  const [mine, theirs] = [await first.run(`return PathUtils.filename(PathUtils.profileDir)`), await second.run(`return PathUtils.filename(PathUtils.profileDir)`)]
  await first.run(`await People.setUsualOne(People.others()[0].id); await People.askAtStart(true); await wait(500)`)
  assert.deepEqual(people.list(), { usual: `Profiles/${theirs}`, asks: true })
  second.quit()
  await wait(4000)
  await first.run(`await People.remove(People.others()[0]); await wait(500)`)
  // Whoever is alone is not asked who they are either. With the next one that comes here the question is back.
  assert.deepEqual(people.list(), { usual: `Profiles/${mine}`, asks: false })
  assert.equal(await first.run(`return People.asksAtStart()`), true)
  await first.quit()
  await wait(3500)
  const again = await people.start()
  assert.equal(await again.run(`return PathUtils.filename(PathUtils.profileDir)`), mine)
})

test('from a Firefox everything comes into a new browser, the passwords and sign-ins too, but not its account', { timeout: 120_000 }, async t => {
  const { second } = await two(t, {
    make: data => oldFirefox(data),
    // What lies there was made by the same engine: it is what this browser has now.
    before: `
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://kept.test/', title: 'Kept there' })
      const login = (origin, name) => { const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init(origin, origin, null, name, 'very secret', '', ''); return one }
      for (const origin of ['https://bank.test', 'chrome://FirefoxAccounts']) await Services.logins.addLoginAsync(login(origin, 'maria'))
      Services.cookies.add('shop.test', '/', 'signed', 'in', true, true, false, Date.now() + 9e8, {}, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTPS)
      await PlacesUtils.withConnectionWrapper('test', database => database.execute('PRAGMA wal_checkpoint(TRUNCATE)'))
      await wait(2500)
      const { peopleElsewhere } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs')
      const root = Services.dirsvc.get('AppData', Ci.nsIFile).path
      const there = (await IOUtils.getChildren(PathUtils.join(root, 'Mozilla', 'Firefox', 'Profiles')))[0]
      for (const name of ['places.sqlite', 'favicons.sqlite', 'cookies.sqlite', 'cookies.sqlite-wal', 'cert9.db', 'key4.db', 'logins.json']) await IOUtils.copy(PathUtils.join(PathUtils.profileDir, name), PathUtils.join(there, name)).catch(() => {})
      if ((await peopleElsewhere()).map(({ browser }) => browser.id).join() !== 'firefox') throw new Error('No Firefox there')
      window.chosen = 'Firefox'`,
  })
  const seen = await second.run(`
    const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
    const logins = await Services.logins.getAllLogins()
    const said = await until(() => { const words = $('#toast:not([hidden])')?.textContent; return words?.includes('Firefox') ? words : null })
    return [(await PlacesUtils.bookmarks.search('Kept there')).length, logins.map(({ origin, password }) => origin + ' ' + password), Services.cookies.cookies.map(({ host }) => host), said]`)
  assert.deepEqual(seen.slice(0, 3), [1, ['https://bank.test very secret'], ['shop.test']])
  assert.match(seen[3], /^These came from Firefox: .*favourites?, 1 password,? and your sign-ins/)
})

test('a second account of Chrome comes into a browser of its own', { timeout: 120_000 }, async t => {
  const page = (title, days) => ({ title, address: `https://${title.toLowerCase()}.test/`, added: ago(days) })
  const people = crowd(t, data => {
    const all = oldBrowser(data, { Default: { name: 'Maria', gaia_name: 'Maria P.', user_name: 'maria@mail.test', gaia_id: '1', active_time: 3 }, 'Profile 1': { name: 'Nikos', gaia_name: 'Nikos K.', user_name: 'nikos@mail.test', gaia_id: '2', active_time: 2 } })
    all.people.Default.favourites({ bar: [page('Mail', 3)] })
    all.people['Profile 1'].favourites({ bar: [page('Boats', 3)] })
    return all
  })
  const first = await people.start({ settings: { 'custom.guide.done': true } })
  const MOVING = `
    const moving = () => $('#moving')
    const push = async words => { const one = await until(() => [...moving().querySelectorAll('button')].find(button => button.checkVisibility() && !button.disabled && button.textContent.includes(words))); if (!one) throw new Error('No button: ' + words); one.click(); await wait(300) }`
  await first.run(`${WINDOW} ${MOVING}
    window.openPreferences(); await until(() => $('#settings [data-section="help"]')); $('#settings [data-section="help"]').click(); await wait(200)
    all('#settings .set-row').find(one => one.querySelector('strong')?.textContent === 'From another browser').querySelector('button').click()
    await until(() => moving()?.querySelector('.set-panel')); await wait(1200); await push('Bring them'); await until(() => moving().textContent.includes('came over'), 20000)
    await push('From another account or browser'); await push('Nikos K.')
    await until(() => win()); await press(args[0]); write(fields()[1], 'Maria'); await wait(1100); await press('Make it'); await until(() => names().length === 2)`, KINDS[0])
  const second = await people.reach()
  const kept = browser => browser.run(`const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); return until(async () => { const { children = [] } = await PlacesUtils.promiseBookmarksTree(PlacesUtils.bookmarks.toolbarGuid); return children.length ? children.map(({ title }) => title) : null }, 20000)`)
  assert.deepEqual([await second.run(`return (await until(() => People.me())).name`), await kept(second), await kept(first)], ['Nikos K.', ['Boats'], ['Mail']])
})
