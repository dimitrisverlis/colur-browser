// The right button of the mouse on a page of the list: whether each line does what it says, and whether only those are there
// that make sense for this page.
import { test } from 'node:test'
import { rightButton } from './lib/right-click.mjs'

test('the right button of the mouse on a page of the list', { timeout: 150_000 }, async t => {
  const { step, end } = await rightButton(t)

  await step(
    'what else there is for a page of the list, and what stays behind the last line',
    `gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'two'); await loaded()
     await right(tabs()[1]); const seen = names(), rest = [...list().querySelectorAll('.click-more > menupopup > :is(menu, menuitem):not([hidden], [taken])')].map(line => line.label)
     return [['Share…', 'Move to a new window', 'Put it to sleep', 'Close duplicate pages'].filter(name => !seen.includes(name)), rest]`,
    [[], ['New page after this one', 'No sound', 'Move', 'Open with separate sign-ins for', 'Select all pages', 'Close several at once']],
  )
  await step(
    'a page is put to sleep, and wakes up when it is pressed',
    `gBrowser.addTrustedTab(base + 'two'); await loaded(); await right(tabs()[1]); await pick('Put it to sleep'); const words = await until(said), slept = tabs()[1].hasAttribute('discarded')
     gBrowser.selectedTab = tabs()[1]; await arrived('/two'); await until(() => !tabs()[1].hasAttribute('pending')); return [words, slept, Boolean(tabs()[1].linkedPanel)]`,
    ['The page is asleep. It wakes up as soon as you press it.', true, true],
  )
  await step(
    'a page is shared: a square for the phone, and its address',
    `gBrowser.addTrustedTab(base + 'two'); await loaded(); await right(tabs()[1]); list().activateItem(lines().find(one => one.label === 'Share…'))
     // Many people press twice. The second press may hit neither this window, which has just opened, nor the page behind it later on.
     const copy = await until(() => $('#share .tile')); copy.click(); await wait(100); const early = $('#share .glass-body').inert; await wait(600)
     const side = (await until(() => $('#share .share-code svg'))).viewBox.baseVal.width; copy.click(); await wait(100)
     const still = Boolean($('#share')); return [side >= 27, early, still, await until(() => !$('#share')), document.activeElement === gBrowser.selectedBrowser, copied() === base + 'two', said()]`,
    [true, false, true, true, true, true, 'The address was copied'],
  )
  await step(
    'several pages are shared at once',
    `gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'three'); await loaded(); gBrowser.addToMultiSelectedTabs(tabs()[1]); gBrowser.addToMultiSelectedTabs(tabs()[2])
     await right(tabs()[2]); await pick('Share…'); const square = $('#share .share-code'); await wait(500); $('#share .tile').click(); await wait(200); return [square, copied().split('\\n').map(one => one.replace(base, '/')), said()]`,
    [null, ['/', '/two', '/three'], 'The addresses were copied'],
  )
  await step(
    'several pages are kept at once, and that can be taken back',
    `const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'), kept = async () => (await Promise.all(['two', 'three'].map(name => PlacesUtils.bookmarks.fetch({ url: base + name })))).filter(Boolean).length
     gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'three'); await loaded(); gBrowser.addToMultiSelectedTabs(tabs()[1]); gBrowser.addToMultiSelectedTabs(tabs()[2])
     await right(tabs()[2]); await pick('Add all to favourites'); await until(async () => (await kept()) === 2); const seen = [await kept(), said()]
     $('#toast .glass-button').click(); await until(async () => (await kept()) === 0); return [...seen, await kept()]`,
    [2, 'Added to favourites', 0],
  )
  await step(
    'pages that still load are no twins',
    `gBrowser.addTrustedTab(base + 'never'); gBrowser.addTrustedTab(base + 'never'); await right(tabs()[1]); return names().includes('Close duplicate pages')`,
    false,
  )
  await step(
    'pages of the browser itself cannot be shared or kept',
    `for (const address of ['about:license', 'about:blank']) gBrowser.addTrustedTab(address); await until(() => tabs()[1].linkedBrowser.currentURI.spec === 'about:license', 20000); const offered = () => ['Share…', 'Add to favourites', 'Add all to favourites', 'Copy the address'].filter(name => names().includes(name))
     await right(tabs()[1]); const one = offered(); list().hidePopup(); gBrowser.selectedTab = tabs()[1]; gBrowser.addToMultiSelectedTabs(tabs()[2]); await right(tabs()[2]); return [one, offered()]`,
    [[], []],
  )
  await step(
    'a name and a password in the address stay here',
    `gBrowser.addTrustedTab(base.replace('//', '//maria:geheim@') + 'two'); gBrowser.addTrustedTab('view-source:' + base + 'two'); await until(() => tabs()[1].label === 'Page two' && tabs()[2].linkedBrowser.currentURI.schemeIs('view-source'), 20000)
     await right(tabs()[1]); await pick('Share…'); const shown = $('#share .share-head small').textContent; await right(tabs()[1]); await pick('Copy the address')
     const address = copied(); await right(tabs()[2]); return [tabs()[1].linkedBrowser.currentURI.userPass, shown === base + 'two', address === base + 'two', names().includes('Share…')]`,
    ['maria:geheim', true, true, false],
  )
  await step(
    'the window for sharing always comes back to the middle',
    `gBrowser.addTrustedTab(base + 'two'); await loaded(); await right(tabs()[1]); await pick('Share…'); const win = $('#share'), small = win.offsetWidth
     $('#share .glass-bar').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); const large = win.offsetWidth > small
     await right(tabs()[0]); await pick('Share…'); return [large, $('#share').offsetWidth === small, $('#share').getAttribute('zone')]`,
    [true, true, null],
  )
  await step(
    'of two equal pages the one in front stays in front',
    `for (const name of ['two', 'three', 'two']) gBrowser.addTrustedTab(base + name); await loaded(); gBrowser.selectedTab = tabs()[1]; await right(tabs()[3]); const words = []
     const watcher = new MutationObserver(() => words.push(said())); watcher.observe($('#toast'), { childList: true, subtree: true, attributes: true }); await pick('Close duplicate pages'); watcher.disconnect()
     return [gBrowser.selectedTab.label, tabs().map(tab => tab.label), [...new Set(words.filter(Boolean))]]`,
    ['Page two', ['Page one', 'Page three', 'Page two'], ['Closed: Page two']],
  )
  await step(
    'the next page can be shared right after the last one',
    `gBrowser.addTrustedTab(base + 'two'); await loaded(); await right(tabs()[0]); await pick('Share…'); await wait(600)
     // The window of the last page is still there for a moment.
     await right(tabs()[1]); $('#share .tile').click(); await pick('Share…'); await wait(700); return [$('#share .share-head strong').textContent, $('#share .glass-body').inert]`,
    ['Page two', false],
  )
  await step(
    'of two equal pages the one in front goes, also when the other one sleeps',
    `for (const name of ['three', 'two', 'two']) gBrowser.addTrustedTab(base + name); await loaded(); await gBrowser.explicitUnloadTabs([tabs()[2]]); gBrowser.selectedTab = tabs()[3]; await right(tabs()[2]); await pick('Close duplicate pages'); await loaded()
     // On a busy computer the message of the step before may still stand there.
     await until(() => said()?.startsWith('Closed')); return [gBrowser.selectedTab.label, tabs().map(tab => tab.label), said()]`,
    ['Page two', ['Page one', 'Page three', 'Page two'], 'Closed: Page two'],
  )
  await step(
    'a closed page can be brought back, also after a look behind the last line',
    `await right(tabs()[0]); const more = list().querySelector('.click-more'); more.openMenu(true); await wait(300); list().hidePopup(); await wait(200)
     const two = gBrowser.addTrustedTab(base + 'two'); await loaded(); gBrowser.removeTab(two); await wait(200); await right(tabs()[0])
     const line = lines().find(one => one.label === 'Open again'); return [Boolean(line), line?.hasAttribute('disabled')]`,
    [true, false],
  )
  await step(
    'separate sign-ins, in our words',
    `const one = gBrowser.addTrustedTab(base + 'two', { userContextId: 2 }); await loaded(); await right(one); const line = $('#context_reopenInContainer')
     list().querySelector('.click-more').openMenu(true); await wait(200); line.openMenu(true); await until(() => line.menupopup.state === 'open'); await wait(200)
     return [...line.menupopup.children].map(one => one.label || one.localName)`,
    ['Without one, as usual', 'menuseparator', 'Personal', 'Banking', 'Shopping'],
  )
  await step(
    'nothing is said of pages that stayed awake',
    `gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'three'); await loaded(); await gBrowser.explicitUnloadTabs([tabs()[1]]); const { runBeforeUnloadForTabs } = gBrowser
     // Somebody presses «Stay» when the page asks.
     gBrowser.runBeforeUnloadForTabs = async () => true; gBrowser.selectedTab = tabs()[2]; gBrowser.addToMultiSelectedTabs(tabs()[1]); $('#toast').hidden = true
     await right(tabs()[1]); await pick('Put them to sleep'); delete gBrowser.runBeforeUnloadForTabs; return [said(), Boolean(tabs()[2].linkedPanel)]`,
    [null, true],
  )
  await step(
    'the list goes away together with its page',
    `const two = gBrowser.addTrustedTab(base + 'two'); await loaded(); await right(two); const open = Boolean(list()); gBrowser.removeTab(two); await wait(300); return [open, Boolean(list())]`,
    [true, false],
  )
  // The last one: it closes the page in which this test began.
  await step(
    'the list of a page in the list',
    `gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'three'); await loaded()
     await right(tabs()[1]); const seen = names().slice(0, 3); await pick('Left'); const left = shape(tabs()[1])
     await right(tabs()[1]); await pick('Whole space'); const full = shape(tabs()[1])
     await right(tabs()[1]); await pick('Close all the others'); await wait(400)
     return [seen, left, full, tabs().map(tab => tab.label)]`,
    [['As a window', 'Left', 'Right'], 'left', 'full', ['Page two']],
  )
  await end()
})
