// What the browser does itself for the locked file on a Mac and on Linux, because the program that holds it ends with the browser there: copying something
// secret that goes from the clipboard again, locking when nobody has touched the computer for a while or when it goes to sleep, and showing nothing that only
// Windows can do.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skip as isMissing } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const skip = isMissing || (process.platform === 'win32' && 'there the program does it')

test('something secret that was copied goes again, unless something else was copied since', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} await vault.ask('add', { all: [{ fields: { Title: { value: 'Bank' }, UserName: { value: 'maria' }, Password: { value: 'αχλάδι 🔑', isSecret: true } } }] })
     const { clipboard } = Services, { kGlobalClipboard, kSelectionClipboard } = clipboard, hasSelection = clipboard.isClipboardTypeSupported(kSelectionClipboard)
     const there = (which = kGlobalClipboard) => { const box = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable); box.init(null); box.addDataFlavor('text/plain'); clipboard.getData(box, which, window.browsingContext.currentWindowContext); const data = {}; try { box.getTransferData('text/plain', data) } catch { return '' } return data.value.QueryInterface(Ci.nsISupportsString).data }
     // What the middle button of the mouse would write.
     const marked = () => (hasSelection ? there(kSelectionClipboard) : '')
     window.openTrustedLinkIn('about:logins', 'tab'); await until(() => $('#vault .vault-row')); await press($('#vault .vault-row')); const thing = $('#vault .vault-thing'); await until(() => /maria/.test(thing.textContent))
     const copyIt = await until(() => [...thing.querySelectorAll('button')].find(one => /^Copy: Password/.test(one.ariaLabel ?? '')))
     await press(copyIt); const copied = await until(() => there()), byMouse = marked(), told = said(); await wait(2200); const after = there()
     await press(copyIt); await until(() => there()); Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString('something else'); await wait(2200); return { copied, byMouse, told, after, other: there() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { copied: 'αχλάδι 🔑', byMouse: '', told: seen.told, after: '', other: 'something else' })
  assert.match(seen.told, /[Cc]opied/)
  await sound()
})

test('it locks when nobody has touched the computer for as long as the settings say', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await begin(t)
  // How long that is the engine knows, and here the test says it.
  const seen = await run(
    `const hand = { QueryInterface: ChromeUtils.generateQI(['nsIUserIdleService']), idleTime: 0 }
     Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/widget/useridleservice;1', { createInstance: kind => hand.QueryInterface(kind) })
     ${MADE} await vault.ask('lockAfter', { minutes: 5 }); await until(() => vault.state().lockAfter === 5); const isOpenAfter = async ms => { hand.idleTime = ms; await new Promise(resolve => setTimeout(resolve, 11_000)); return vault.isOpen() }
     const seen = [await isOpenAfter(299_000), await isOpenAfter(300_000)]; await vault.ask('unlock', { password: args[1] }); seen.push(vault.isOpen()); await vault.ask('lockAfter', { minutes: 0 }); await until(() => vault.state().lockAfter === 0); seen.push(await isOpenAfter(9_000_000)); return seen`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, [true, false, true, true])
  await sound()
})

test('it locks when the computer goes to sleep, and the settings show only what is there', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} const isOpen = vault.isOpen(); Services.obs.notifyObservers(null, 'sleep_notification'); Services.obs.notifyObservers(null, 'wake_notification'); const locks = await until(() => !vault.isOpen())
     window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await until(() => $('[data-setting="vaultLock"]')); const shown = name => Boolean($('[data-setting="' + name + '"]'))
     const { words: { en, el } } = await import('chrome://custom/content/setting-passwords.mjs'), promises = [en, el].flatMap(({ vaultBegin, vaultLock }) => [vaultBegin.title, vaultBegin.hint, vaultLock.hint, ...Object.values(vaultLock.options)]).filter(one => /Windows|finger|δάχτυλ|whole|όλο/.test(one))
     const here = ['vaultLock', 'vaultCloud', 'vaultFile'].map(shown), windows = ['vaultKeys', 'vaultBeside', 'vaultBegins', 'vaultSsh', 'vaultGit', 'vaultHello'].map(shown)
     $('#settings .glass-close').click(); await vault.ask('unlock', { password: args[1] }); window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-find') && $('#vault')); await push('Add', card); await until(list); const add = [...list().querySelectorAll('.click-line, menuitem')].map(one => one.label ?? one.textContent); list().hidePopup()
     return { isOpen, locks, here, windows, promises, hasSsh: add.some(one => /ssh/i.test(one)), hasMore: add.length > 2 }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { isOpen: true, locks: true, here: [true, true, true], windows: Array(6).fill(false), promises: [], hasSsh: false, hasMore: true })
  await sound()
})
