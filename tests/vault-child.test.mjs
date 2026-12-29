// What the browser does itself for the locked file on a Mac and on Linux, because the program that holds it ends with the browser there: copying something
// secret that goes from the clipboard again, locking when the computer goes to sleep, and showing nothing that only Windows can do.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skip as isMissing } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const skip = isMissing || (process.platform === 'win32' && 'there the program does it')

test('something secret that was copied goes again, unless something else was copied since', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} await vault.ask('add', { all: [{ fields: { Title: { value: 'Bank' }, UserName: { value: 'maria' }, Password: { value: 'αχλάδι 🔑', isSecret: true } } }] })
     const { clipboard } = Services, { kGlobalClipboard } = clipboard
     const there = () => { const box = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable); box.init(null); box.addDataFlavor('text/plain'); clipboard.getData(box, kGlobalClipboard, window.browsingContext.currentWindowContext); const data = {}; try { box.getTransferData('text/plain', data) } catch { return '' } return data.value.QueryInterface(Ci.nsISupportsString).data }
     window.openTrustedLinkIn('about:logins', 'tab'); await until(() => $('#vault .vault-row')); await press($('#vault .vault-row')); const thing = $('#vault .vault-thing'); await until(() => /maria/.test(thing.textContent))
     const copyIt = await until(() => [...thing.querySelectorAll('button')].find(one => /^Copy: Password/.test(one.ariaLabel ?? '')))
     await press(copyIt); const copied = await until(there), told = said(); await wait(2200); const after = there()
     await press(copyIt); await until(there); Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString('something else'); await wait(2200); return { copied, told, after, other: there() }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { copied: 'αχλάδι 🔑', told: seen.told, after: '', other: 'something else' })
  assert.match(seen.told, /[Cc]opied/)
  await sound()
})

test('it locks when the computer goes to sleep, and the settings show only what is there', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} const isOpen = vault.isOpen(); Services.obs.notifyObservers(null, 'sleep_notification'); Services.obs.notifyObservers(null, 'wake_notification'); const locks = await until(() => !vault.isOpen())
     window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await until(() => $('[data-setting="vaultLock"]')); const shown = name => Boolean($('[data-setting="' + name + '"]'))
     return { isOpen, locks, here: ['vaultLock', 'vaultCloud', 'vaultFile'].map(shown), windows: ['vaultKeys', 'vaultBeside', 'vaultBegins', 'vaultSsh', 'vaultGit', 'vaultHello'].map(shown) }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, { isOpen: true, locks: true, here: [true, true, true], windows: Array(6).fill(false) })
  await sound()
})
