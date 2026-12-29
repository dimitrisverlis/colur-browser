// What the browser can do besides showing pages, each with a switch: whatever is off is seen nowhere, nothing of somebody's is deleted, and the menus
// show what somebody wants, in their own order.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chosenLines, inOrder } from '../overlay/browser/components/custom/content/list-choice.mjs'
import { complaints, trial } from './lib/window.mjs'

test('lines go where somebody has put them, and new ones to where we put them', () => {
  const lines = ids => ids.split(' ').map(id => ({ id }))
  const said = (all, order) => inOrder(lines(all), order.split(' ').filter(Boolean)).map(({ id }) => id).join(' ')
  assert.equal(said('a b c d', ''), 'a b c d')
  assert.equal(said('a b c d', 'd c b a'), 'd c b a')
  // One that somebody has never seen stands behind its neighbour.
  assert.equal(said('a b new c', 'c b a'), 'c b new a')
  assert.equal(said('new a b', 'b a'), 'new b a')
  assert.equal(typeof chosenLines, 'function')
})

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const turn = async (name, value) => { const setting = 'has' + name[0].toUpperCase() + name.slice(1); await section('has'); $('[data-setting="' + setting + '"]').click(); await wait(250) }
  const section = async id => { if (!$('#settings')) { await press('#open-settings'); await until(() => $('#settings')) } $('#settings [data-section="' + id + '"]').click(); await wait(150) }
  const shut = async () => { $('#settings .glass-close')?.click(); await wait(150) }
  const menu = async () => { await press('#rail-brand'); await until(() => $('#menu')); const lines = all('#menu .menu-line').map(one => one.textContent.replace(/Ctrl.*|Alt.*|: Page.*/, '')); await key('VK_ESCAPE'); await wait(100); return lines }
  const listOn = async target => { await press(target, { button: 2 }); await until(list); await wait(200); const own = [...list().querySelectorAll(':scope > .click-part')].flatMap(one => [...one.querySelectorAll('menuitem')]).map(one => one.label); list().hidePopup(); await wait(200); return own }

`

const ARTICLE = `<!doctype html><title>An article</title><article><h1>A morning at the sea</h1>${'<p>The boats had left before anybody was awake, and the water lay so still that you could count the stones on the ground, one after the other, as far as the old pier.</p>'.repeat(12)}</article>`

async function begin(t, settings = {}) {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, ...settings }, pages: { '/article': ARTICLE } })
  return { ...browser, run: (code, ...args) => browser.hands(HELP + code, ...args) }
}

test('what somebody does not want is seen nowhere', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('only the basics, with one press, and everything again with another one', async () => {
    const seen = await run(`
      const before = await menu(), listBefore = await listOn(tabs()[1]), isOn = () => all('[data-setting^="has"]').map(one => one.ariaChecked).filter((one, at, every) => every.indexOf(one) === at).join()
      await section('has'); const atFirst = isOn(), [only, everything] = $('[data-setting="basics"]').querySelectorAll('button'); only.click(); await wait(500)
      const off = isOn(), sections = all('#settings [role="tab"]').filter(one => one.checkVisibility()).map(one => one.dataset.section)
      await section('help'); const doors = $('#settings .set-pane').textContent; await shut()
      const now = await menu(), listNow = await listOn(tabs()[1]), pageNow = await listOn([box($('#tabbrowser-tabbox')).left + 400, 400])
      const said = { atFirst, off, passwords: sections.includes('passwords'), doors: /People|Phone|account/.test(doors), menu: now.filter(one => /Phone|People|Passwords/.test(one)), still: ['Home', 'Extensions', 'Settings', 'Exit'].every(one => now.includes(one)), shape: $('#page-shape').checkVisibility(), window: listNow.includes('As a window'), page: pageNow.filter(one => /aloud|Translate|text/.test(one)) }
      // The box finds nothing of it either, only the switch that brings it back.
      await key('k', { accelKey: true }); await wait(300); const found = async words => { gURLBar.value = ''; await type(words); return all('#box-list [role="option"]').map(one => one.textContent).join('|') }
      said.box = [(await found('phone')).split('|').filter(one => one.startsWith('Phone')).join(), /Translate/.test(await found('translate'))]; await key('VK_ESCAPE'); await wait(200)
      await press([box($('#nav-bar')).left + 3, box($('#nav-bar')).top + 4], { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); await wait(200)
      said.chips = ['do:phone', 'do:people', 'do:translate', 'do:aloud', 'do:passwords', 'shape'].filter(id => $('[data-choice="' + id + '"]')); await press($('.arrange-body .primary')); await wait(200)
      await section('has'); $('[data-setting="basics"]').querySelectorAll('button')[1].click(); await wait(500); await shut()
      said.again = [JSON.stringify(await menu()) === JSON.stringify(before), JSON.stringify(await listOn(tabs()[1])) === JSON.stringify(listBefore), $('#page-shape').checkVisibility()]
      return said`)
    assert.deepEqual(seen, { atFirst: 'true', off: 'false', passwords: false, doors: false, menu: [], still: true, shape: false, window: false, page: [], box: ['PhonePages from the phone and to it.', false], chips: [], again: [true, true, true] })
  })

  await t.test('whoever has something there reads first what becomes of it, and nothing is deleted', async () => {
    const seen = await run(`
      const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); login.init('https://shop.test', 'https://shop.test', null, 'maria', 'secret', '', ''); await Services.logins.addLoginAsync(login)
      const count = () => Services.logins.countLoginsAsync('', '', ''), engine = () => ['signon.rememberSignons', 'signon.autofillForms'].map(name => prefs.getBoolPref(name)).join(), isOn = () => $('[data-setting="hasPasswords"]').ariaChecked
      await turn('passwords'); const card = await until(() => $('#ask-first')); const words = card.textContent.includes('You have one password here')
      const [yes, no] = card.querySelectorAll('.note-buttons button'); no.click(); await wait(300); const said = [words, isOn(), engine()]
      await turn('passwords'); await until(() => $('#ask-first')); $('#ask-first .primary').click(); await wait(400); said.push(isOn(), engine(), await count(), $('#settings [data-section="passwords"]').checkVisibility())
      await turn('passwords'); await wait(200); said.push(isOn(), engine(), await count(), Boolean($('#ask-first')), $('#settings [data-section="passwords"]').checkVisibility()); await shut(); return said`)
    assert.deepEqual(seen, [true, 'true', 'true,true', 'false', 'false,false', 1, false, 'true', 'true,true', 1, false, true])
  })

  await t.test('neither a key nor a page that is pulled out of the list brings it back', async () => {
    const seen = await run(`
      gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => !$('#page-reading').hidden)
      const isReading = () => gBrowser.selectedBrowser.currentURI.spec.startsWith('about:reader'), without = name => prefs.setBoolPref('custom.has.' + name, false), again = name => prefs.clearUserPref('custom.has.' + name)
      const f9 = async () => { gBrowser.selectedBrowser.focus(); await key('KEY_F9'); await wait(900); return isReading() }
      without('reading'); const said = [await f9()]; again('reading'); said.push(await f9()); await f9()
      const { left, top } = box(gBrowser.selectedBrowser), over = async type => { const data = new DataTransfer(); data.mozSetDataAt('application/x-moz-tabbrowser-tab', tabs()[1], 0); const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: left + 400, clientY: top + 300 }); gBrowser.selectedBrowser.dispatchEvent(event); await wait(300); return event.defaultPrevented }
      without('windows'); said.push(await over('dragover')); again('windows'); return said`, `${browser.web.url}article`)
    assert.deepEqual(seen, [false, true, false])
  })

  await t.test('the home page shows nothing of the phone, and its setting does not name it', async () => {
    const options = `await section('start'); if (!$('[data-setting="homeShows"]')) $('.set-rarer').click(); await until(() => $('[data-setting="homeShows"] [role="checkbox"]')); const names = all('[data-setting="homeShows"] [role="checkbox"]').map(one => one.dataset.value); await shut()`
    const seen = await run(`${options}; const before = names.includes('phone'); prefs.setBoolPref('custom.has.phone', false); return before`)
    const after = await run(`${options}; $('body').dataset.names = names.join(' '); return names.join(' ')`)
    assert.deepEqual([seen, after], [true, 'favourites clock places last'])
    // Whoever changes something else there keeps what they had for the phone.
    const kept = await run(`await section('start'); $('[data-setting="homeShows"] [data-value="clock"]').click(); await wait(200); const said = ['clock', 'phone'].map(name => prefs.getBoolPref('custom.home.' + name)); for (const name of ['custom.has.phone', 'custom.home.clock']) prefs.clearUserPref(name); await shut(); return said`)
    assert.deepEqual(kept, [false, true])
  })

  await t.test('what somebody has set of the engine themselves is as they had it, afterwards', async () => {
    const seen = await run(`
      prefs.setBoolPref('browser.translations.automaticallyPopup', false); await turn('translation'); await turn('translation')
      const said = [prefs.getBoolPref('browser.translations.automaticallyPopup'), prefs.prefHasUserValue('custom.has.noted.translation')]; prefs.clearUserPref('browser.translations.automaticallyPopup'); await shut(); return said`)
    assert.deepEqual(seen, [false, false])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the menus show what somebody wants, in their order', { timeout: 150_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('lines go up and down with two buttons and with the mouse, and each can be off', async () => {
    const seen = await run(`
      await section('has'); const line = id => $('.sorter > [data-id="' + id + '"]'), order = () => all('.sorter > li').map(one => one.dataset.id)
      const first = order()
      line('exit').scrollIntoView({ block: 'center' }); await wait(100); line('exit').querySelector('[data-what="up"]').click(); await wait(150); const up = order().slice(-2)
      line('home').scrollIntoView({ block: 'center' }); await wait(100)
      const from = box(line('home')), to = box(line('addons')); await drag([from.left + 20, from.top + 10], [from.left + 20, to.bottom - 4]); const home = order().indexOf('home') === order().indexOf('addons') + 1
      line('help').querySelector('[role="switch"]').click(); await wait(150); line('colours').querySelector('[role="switch"]').click(); await wait(150)
      await shut(); const now = await menu(); await press('#rail-brand'); await until(() => $('#menu')); const rows = all('#menu [data-setting]').map(one => one.dataset.setting); await key('VK_ESCAPE'); await wait(100)
      return { first: first.slice(0, 5), up, home, last: now.at(-1), help: now.some(one => one.includes('elp')), rows, behind: now.indexOf('Home') > now.indexOf('Extensions') }`)
    assert.deepEqual(seen, { first: ['theme', 'colours', 'textSize', 'easy', 'home'], up: ['exit', 'help'], home: true, last: 'Exit', help: false, rows: ['theme', 'textSize', 'easy'], behind: true })
  })

  await t.test('the same for the list of a page, where the engine shows nothing in its place', async () => {
    const seen = await run(`
      const before = await listOn(tabs()[1]); await section('has'); $('.set-menus [data-value="tab"]').click(); await wait(150)
      const line = id => $('.sorter > [data-id="' + id + '"]'); for (const id of ['twice', 'address']) { line(id).querySelector('[role="switch"]').click(); await wait(120) }
      await shut(); const now = await listOn(tabs()[1])
      await press(tabs()[1], { button: 2 }); await until(list); await wait(200); const twice = document.getElementById('context_duplicateTab').hasAttribute('taken'); list().hidePopup(); await wait(200)
      await section('has'); $('.set-menus [data-value="tab"]').click(); await wait(100); $('.set-menus > .glass-button').click(); await wait(150); await shut(); const again = await listOn(tabs()[1])
      return { gone: before.filter(one => !now.includes(one)), twice, again: JSON.stringify(again) === JSON.stringify(before) }`)
    assert.deepEqual(seen, { gone: ['Open it a second time', 'Copy the address'], twice: true, again: true })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
