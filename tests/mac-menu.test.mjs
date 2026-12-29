// The menu at the top of a Mac's screen (mac-menu.mjs). The system draws it from what stands in the window, and that is there on every system, only that
// nobody sees it elsewhere. So its lines are looked at everywhere, and on a Mac also whether the system has taken them over.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const isMac = process.platform === 'darwin'

const MENUS = [
  ['File', ['New page', 'New window', 'New private window', '', 'Address or search', 'Open file…', '', 'Close page', 'Close window', '', 'Save page…', 'Print…']],
  ['View', ['Larger', 'Smaller', 'Usual size', '', 'Only the text', 'Favourites bar', '', 'Arrange the browser…', 'Only the page', '']],
  ['History', ['Back', 'Forward', 'Home', '', 'All of the history', 'Clear the history…', 'What was open the last time', 'Pages that were closed', 'Windows that were closed', '']],
  ['Favourites', ['Keep this page…', 'Keep all open pages…', 'All favourites', '', 'Favourites bar', 'Other favourites', '']],
  ['Tools', ['Downloads', 'Passwords', 'Extensions', 'People', '', 'What keeps the computer busy']],
  ['Help', ['Version and help', 'Keys']],
]

test('the menu at the top of the screen of a Mac', { timeout: 90_000 }, async t => {
  const browser = await trial(t)
  const { hands } = browser
  if (!isMac) await hands(`(await import('chrome://custom/content/mac-menu.mjs')).ownMenuBar(document)`)

  await t.test('it says what we call things, and nothing twice', async () => {
    const seen = await hands(`
      const isShown = one => one.getAttribute('hidden') !== 'true' && !one.hidden
      return [...document.querySelectorAll('#main-menubar > menu')].filter(isShown).map(menu => [menu.getAttribute('label') ?? menu.label, [...menu.querySelector('menupopup').children].filter(isShown).map(one => one.localName === 'menuseparator' ? '' : one.getAttribute('label') ?? '?')])`)
    const ours = seen.filter(([name]) => MENUS.some(([known]) => known === name))
    // On the whole screen and back is a line of the system, which only a Mac has.
    const known = ours.map(([name, lines]) => [name, lines.filter(line => line !== '?')])
    assert.deepEqual(known, MENUS)
  })

  await t.test('every line of ours does something that is there', async () => {
    const wrong = await hands(`
      return [...document.querySelectorAll('#main-menubar menuitem:not([hidden="true"], [data-l10n-id])')]
        .filter(one => (one.hasAttribute('command') && !document.getElementById(one.getAttribute('command'))) || (one.hasAttribute('key') && !document.getElementById(one.getAttribute('key'))))
        .map(one => one.getAttribute('label'))`)
    assert.deepEqual(wrong, [])
  })

  await t.test('and it does that', async () => {
    const seen = await hands(`
      const line = words => [...document.querySelectorAll('#main-menubar menuitem')].find(one => one.getAttribute('label') === words && one.getAttribute('hidden') !== 'true')
      const until = async test => { for (let n = 0; n < 80; n++) { const value = await test(); if (value) return value; await wait(50) } return false }
      line('Keys').doCommand(); const section = await until(() => $('#settings .set-nav [aria-selected="true"]')?.dataset.section); $('#settings .glass-close').click(); await wait(200)
      const isOn = () => Services.prefs.getBoolPref('custom.favourites.bar', false), before = isOn()
      line('Favourites bar').doCommand(); await wait(100); const after = isOn(); line('Favourites bar').doCommand(); await wait(100)
      const count = tabs().length; line('New page').doCommand(); const isNew = await until(() => tabs().length > count); if (isNew) gBrowser.removeTab(tabs().at(-1))
      return [section, before !== after, isNew]`)
    assert.deepEqual(seen, ['keys', true, true])
  })

  await t.test('what somebody can do without is not in it then', async () => {
    const seen = await hands(`
      const popup = document.getElementById('tools-menu').querySelector('menupopup'), names = () => [...popup.children].filter(one => !one.hidden && one.getAttribute('hidden') !== 'true').map(one => one.getAttribute('label') ?? '')
      const open = () => popup.dispatchEvent(new Event('popupshowing', { bubbles: true }))
      for (const name of ['passwords', 'people']) Services.prefs.setBoolPref('custom.has.' + name, false); open(); const less = names()
      for (const name of ['passwords', 'people']) Services.prefs.clearUserPref('custom.has.' + name); open(); return [less, names()]`)
    assert.deepEqual(seen, [['Downloads', 'Extensions', '', 'What keeps the computer busy'], ['Downloads', 'Passwords', 'Extensions', 'People', '', 'What keeps the computer busy']])
  })

  await t.test('the system has taken it over', { skip: !isMac && 'only a Mac has one' }, async () => {
    // The first menu belongs to the system. In ours the third line opens a private window.
    const seen = await hands(`
      const windows = () => [...Services.wm.getEnumerator('navigator:browser')], count = windows().length
      window.windowUtils.forceUpdateNativeMenuAt('0'); window.windowUtils.activateNativeMenuItemAt('0|1')
      for (let n = 0; n < 80 && windows().length === count; n++) await wait(50)
      const isThere = windows().length > count; windows().filter(one => one !== window).forEach(one => one.close()); return isThere`)
    assert.equal(seen, true)
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
