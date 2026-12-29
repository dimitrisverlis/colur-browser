// What the browser says about a page, and the way out of a page that does not let go.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const POPS = `<!doctype html><title>Page pops</title><h1>Hello</h1><script>open('/two'); open('/three')</script>`
/** It is busy for good a moment after it has opened. */
const STUCK = `<!doctype html><title>Page stuck</title><h1>Hello</h1><script>setTimeout(() => { for (;;); }, 700)</script>`
/** What frightens people: it covers the whole screen, and it asks before it lets anybody go. */
const TRAP = `<!doctype html><title>Page trap</title><h1>Your computer is locked. Call now.</h1>
<script>addEventListener('beforeunload', event => event.preventDefault()); onclick = () => document.documentElement.requestFullscreen()</script>`

const NOTES = `
  const notes = () => all('notification-message')
  const said = async name => { for (let n = 0; n < 120 && !$(\`notification-message[value="\${name}"] .note-words\`)?.textContent; n++) await wait(100); return $(\`notification-message[value="\${name}"]\`) }
  const buttons = note => [...note.querySelectorAll('.note-buttons button')]
`

test('notes about a page', { timeout: 90_000 }, async t => {
  const browser = await trial(t, {
    pages: { '/pops': POPS, '/stuck': STUCK, '/trap': TRAP },
    settings: { 'security.notification_enable_delay': 0, 'dom.max_script_run_time': 1, 'dom.max_script_run_time.require_critical_input': false, 'dom.disable_open_during_load': true },
  })

  await t.test('two windows that a page wanted are kept out, and one press opens them', async () => {
    await browser.goto(`${browser.web.url}pops`)
    const seen = await browser.hands(`${NOTES}
      const note = await said('popup-blocked'), before = tabs().length
      for (let n = 0; n < 40 && !note.textContent.includes('2 windows'); n++) await wait(100)
      const words = note.querySelector('.note-words').textContent, names = buttons(note).map(one => one.textContent)
      const place = box(note), page = box(gBrowser.selectedBrowser)
      await press(buttons(note)[0]); await wait(1200)
      return { words, names, inside: place.top >= page.top && place.left >= page.left && place.right <= page.right, opened: tabs().length - before, left: notes().length }`)
    assert.deepEqual(seen, { words: 'The page wanted to open 2 windows. We kept them out.', names: ['Open', 'Always on this page'], inside: true, opened: 2, left: 0 })
  })

  await t.test('a page that is stuck can be stopped', async () => {
    const seen = await browser.hands(`${NOTES}
      gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])
      const note = await said('process-hang')
      const words = note.querySelector('.note-words').textContent, names = buttons(note).map(one => one.textContent)
      await press(buttons(note)[0]); await wait(1500)
      return { words, names, left: notes().length }`, `${browser.web.url}stuck`)
    assert.deepEqual(seen, { words: 'This page is stuck', names: ['Stop it', 'Wait'], left: 0 })
  })

  await t.test('when the file window of Windows does not open, in words of ours', { skip: process.platform !== 'win32' }, async () => {
    const seen = await browser.hands(`${NOTES}
      const tell = async more => {
        const bag = Cc['@mozilla.org/hash-property-bag;1'].createInstance(Ci.nsIWritablePropertyBag2)
        bag.setPropertyAsInterface('ctx', window.docShell.QueryInterface(Ci.nsILoadContext)); bag.setPropertyAsUint32('mode', more ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen); bag.setPropertyAsBool('crash', false)
        if (more) bag.setPropertyAsInterface('file', Services.dirsvc.get('ProfD', Ci.nsIFile))
        Services.obs.notifyObservers(bag, 'file-picker-crashed')
        const note = await said('file-picker-crashed'), seen = [note.querySelector('.note-words').textContent, buttons(note).map(one => one.textContent)]
        note.dismiss(); await wait(200)
        return seen
      }
      const [open, save] = [await tell(false), await tell(true)]
      return { open, save: [save[0].replace(PathUtils.profileDir, 'HERE'), save[1]], left: notes().length }`)
    assert.deepEqual(seen, { open: ['The file window of Windows did not open. Please try again.', []], save: ['The file window of Windows did not open, so the file went here: HERE', ['Folder']], left: 0 })
  })

  await t.test('nobody can be lured to press before they have read', async () => {
    const seen = await browser.hands(`${NOTES}
      const stack = new MozElements.NotificationBox(made => $('#notifications-toolbar').prepend(made), 600)
      let pressed = 0
      const note = await stack.appendNotification('test', { label: 'Read this first', priority: 1 }, [{ label: 'Yes', callback: () => { pressed++ } }])
      await wait(400)
      buttons(note)[0].click()
      // Whoever presses again and again never gets through: every press begins the wait anew.
      await wait(400)
      buttons(note)[0].click()
      const early = pressed
      await wait(800)
      buttons(note)[0].click()
      await wait(100)
      return { early, late: pressed, left: notes().length }`)
    assert.deepEqual(seen, { early: 0, late: 1, left: 0 })
  })

  await t.test('what is said about a page that is a window lies above that window', async () => {
    const seen = await browser.hands(`${NOTES}
      const small = async tab => { mouse('mousemove', middle(tab)); await wait(150); await press(tab.querySelector('.tab-window')); await wait(300) }
      await small(tabs()[1])
      const note = await gBrowser.getNotificationBox(tabs()[1].linkedBrowser).appendNotification('test', { label: 'Look here', priority: 1 }, [{ label: 'Yes', callback() {} }])
      await wait(200)
      const [x, y] = middle(buttons(note)[0]), hit = document.elementFromPoint(x, y)
      note.close(); await small(tabs()[1])
      return hit === buttons(note)[0] || note.contains(hit)`)
    assert.equal(seen, true)
  })

  await t.test('the way out of a page that does not let go', async () => {
    const seen = await browser.hands(`
      const tab = (gBrowser.selectedTab = gBrowser.addTrustedTab(args[0]))
      while (tab.label !== 'Page trap') await wait(50)
      const page = box(gBrowser.selectedBrowser)
      await press([page.left + 200, page.top + 200]); await wait(1500)
      const whole = document.fullscreenElement !== null
      key('VK_F6'); $('#page-leave').click(); await wait(1200)
      return { whole, still: document.fullscreenElement !== null, there: tabs().includes(tab), at: gBrowser.currentURI.spec, asked: gBrowser.getTabDialogBox(gBrowser.selectedBrowser).getTabDialogManager().hasDialogs, says: $('#toast').textContent }`, `${browser.web.url}trap`)
    assert.deepEqual(seen, { whole: true, still: false, there: false, at: 'about:home', asked: false, says: 'You have left the page' })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
