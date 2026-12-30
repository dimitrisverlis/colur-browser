// The card for a new version. It comes whatever somebody is doing, from the first piece that arrives, and it is in nobody's way. What the engine would say is
// made up here. update.test.mjs has a real version that comes in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** Somebody writes here, a film can fill the screen, and the page counts how often it is pressed. */
const PAGE = `<!doctype html><title>Page form</title><style>html, body { height: 100%; margin: 0 }</style><input autofocus>
<script>let presses = 0; onclick = () => (document.body.dataset.presses = ++presses); onkeydown = ({ key }) => { if (key === 'F2') document.documentElement.requestFullscreen() }</script>`

const HELP = `
  const until = async test => { for (let n = 0; n < 100; n++) { const value = await test(); if (value) return value; await wait(50) } return false }
  const { STATUS } = ChromeUtils.importESModule('resource://gre/modules/AppUpdater.sys.mjs').AppUpdater
  const watcher = ChromeUtils.importESModule('resource://custom/update-watch.sys.mjs')
  /** What the card says in a window, or nothing when it is not there: its title, how much is here, and its buttons. */
  const saysIn = (which = window) => {
    const card = which.document.querySelector('#update')
    if (!card.checkVisibility()) return null
    const bar = card.querySelector('progress')
    return { title: card.querySelector('strong').textContent, ...(bar && { share: bar.position < 0 ? 'some' : card.querySelector('.update-share > span').textContent }), buttons: [...card.querySelectorAll('button')].map(one => one.textContent || one.ariaLabel) }
  }
  const button = words => [...$('#update').querySelectorAll('button')].find(one => [one.textContent, one.ariaLabel].includes(words))
  const page = gBrowser.selectedBrowser
  const ready = async () => { watcher.hear(STATUS.NO_UPDATES_FOUND); watcher.hear(STATUS.READY_FOR_RESTART); await wait(900) }
`

const COMING = { title: 'A new version is on its way', buttons: ['Hide'] }
const READY = { title: 'There is a new version', buttons: ['Update now', 'Later'] }

test('the card for a new version', { timeout: 180_000 }, async t => {
  const browser = await trial(t, { pages: { '/form': PAGE }, settings: { 'security.dialog_enable_delay': 500, 'full-screen-api.warning.timeout': 0, 'full-screen-api.transition-duration.enter': '0 0', 'full-screen-api.transition-duration.leave': '0 0' } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const inPage = code => browser.page(code)
  await browser.goto(`${browser.web.url}form`)
  await run(`page.focus()`)
  await inPage(`document.querySelector('input').focus()`)

  await t.test('it comes while somebody writes and something plays, and the keyboard stays where it is', async () => {
    const seen = await run(`
      gBrowser.selectedTab.setAttribute('soundplaying', 'true')
      await type('good '); watcher.hear(STATUS.DOWNLOADING); await until(() => saysIn()); const first = saysIn()
      await type('morn'); watcher.hear(STATUS.DOWNLOADING, 42, 100); await wait(60); const second = saysIn(); await type('ing')
      const card = box($('#update')), around = box($('#tabbrowser-tabbox'))
      gBrowser.selectedTab.removeAttribute('soundplaying')
      return { first, second, keyboard: document.activeElement === page, below: Math.round(around.bottom - card.bottom), middle: Math.abs((card.left + card.right) / 2 - (around.left + around.right) / 2) < 1, dot: document.documentElement.hasAttribute('update') }`)
    assert.deepEqual(seen, { first: { ...COMING, share: 'some' }, second: { ...COMING, share: '42%' }, keyboard: true, below: 20, middle: true, dot: false })
    assert.equal(await inPage(`return document.querySelector('input').value`), 'good morning')
  })

  await t.test('when the browser fills the screen it is there too', async () => {
    const seen = await run(`
      window.fullScreen = true; await until(() => document.documentElement.hasAttribute('inFullscreen')); await wait(400); const whole = saysIn()
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(400); return whole`)
    assert.deepEqual(seen, { ...COMING, share: '42%' })
  })

  await t.test('whoever puts it aside sees it again when there is a question', async () => {
    const seen = await run(`
      button('Hide').click(); await wait(100); const hidden = saysIn()
      watcher.hear(STATUS.DOWNLOADING, 90, 100); watcher.hear(STATUS.STAGING); await wait(100); const still = saysIn()
      watcher.hear(STATUS.READY_FOR_RESTART); await wait(100)
      return { hidden, still, then: saysIn(), dot: document.documentElement.hasAttribute('update') }`)
    assert.deepEqual(seen, { hidden: null, still: null, then: READY, dot: true })
  })

  await t.test('nobody presses a button that has just appeared under their mouse, and the page behind it hears nothing', async () => {
    const seen = await run(`
      watcher.hear(STATUS.NO_UPDATES_FOUND); await wait(100)
      watcher.hear(STATUS.READY_FOR_RESTART); await wait(60)
      const at = middle(button('Later')); for (const type of ['mousemove', 'mousedown', 'mouseup']) mouse(type, at)
      await wait(100); const early = saysIn(); await wait(600)
      await press(button('Later')); return { at, early, then: saysIn(), keyboard: document.activeElement === page }`)
    const { at, ...rest } = seen
    assert.deepEqual(rest, { early: READY, then: null, keyboard: true })
    const presses = () => inPage(`return Number(document.body.dataset.presses ?? 0)`)
    assert.equal(await presses(), 0)
    // Without the card the page does hear a press there.
    await run(`await press(args[0])`, at)
    assert.equal(await presses(), 1)
  })

  await t.test('after «later» it is quiet for four hours, and the menu still has it', async () => {
    const seen = await run(`
      const { Date: clock } = Cu.getGlobalForObject(watcher), real = clock.now
      const after = async hours => { clock.now = () => real() + hours * 3_600_000; watcher.tell(); await wait(50); const says = saysIn(); clock.now = real; watcher.tell(); return says }
      const said = [await after(0), await after(3.9), await after(4.1)]
      const { updateLine } = await import('chrome://custom/content/updates.mjs')
      return { said, line: updateLine().label, dot: document.documentElement.hasAttribute('update') }`)
    assert.deepEqual(seen, { said: [null, null, READY], line: 'Update now', dot: true })
  })

  await t.test('the dot stands on the corner of our picture, wherever somebody has that', async () => {
    const seen = await run(`
      await ready()
      /** How far the dot goes over the right edge of the picture, and over the upper one. */
      const dot = () => {
        const brand = $('#rail-brand'), [picture, mark] = [brand.firstElementChild, InspectorUtils.getChildrenForNode(brand, true, false).at(-1)].map(box)
        return [mark.right - picture.right, picture.top - mark.top].map(Math.round)
      }
      const lay = async edges => { Services.prefs.setStringPref('custom.layout', edges && JSON.stringify({ edges })); await wait(400); return dot() }
      const said = { usual: dot(), beside: await lay({ left: [['menu', 'search'], ['pages']] }), line: await lay({ top: [['menu', 'pages']] }) }
      await lay(''); $('#rail-fold').click(); await until(() => document.documentElement.hasAttribute('narrow')); await wait(400); said.folded = dot()
      $('#rail-fold').click(); await until(() => !document.documentElement.hasAttribute('narrow')); await wait(400); return said`)
    assert.deepEqual(seen, { usual: [1, 3], beside: [1, 3], line: [1, 3], folded: [1, 3] })
  })

  await t.test('something else that is there to say comes all the same', async () => {
    const seen = await run(`
      watcher.hear(STATUS.MANUAL_UPDATE); await wait(100); const one = saysIn()
      // While it looks once more the card does not go and come again.
      watcher.hear(STATUS.CHECKING); await wait(60); const looking = saysIn(); watcher.hear(STATUS.CHECKING_FAILED); await wait(60)
      return [one, looking, saysIn()]`)
    const byHand = { title: 'There is a new version', buttons: ['Open the page', 'Later'] }
    assert.deepEqual(seen, [byHand, byHand, byHand])
  })

  await t.test('a note of the engine about what went wrong is said here too', async () => {
    const seen = await run(`
      const { AppMenuNotifications: notes } = ChromeUtils.importESModule('resource://gre/modules/AppMenuNotifications.sys.mjs')
      watcher.hear(STATUS.DOWNLOAD_FAILED); notes.showNotification('update-manual', { callback() {} }, { callback() {} }); await wait(700)
      const said = saysIn(); await press(button('Later')); const then = saysIn(); notes.removeNotification('update-manual'); return [said, then]`)
    assert.deepEqual(seen, [{ title: 'The new version did not arrive', buttons: ['Open the page', 'Later'] }, null])
  })

  await t.test('other messages go above it', async () => {
    const seen = await run(`
      const { say } = await import('chrome://custom/content/toast.mjs')
      await ready(); const end = say('Something else', { stays: true }); await wait(100)
      const [toast, card] = [box($('#toast')), box($('#update'))]; end(); return { gap: Math.round(card.top - toast.bottom), whole: toast.top > 0 }`)
    assert.deepEqual(seen, { gap: 10, whole: true })
  })

  await t.test('a film has the whole screen for itself, and after it nobody presses by mistake', async () => {
    const seen = await run(`
      await ready(); page.focus(); await key('KEY_F2'); await until(() => document.documentElement.hasAttribute('inDOMFullscreen')); await wait(300); const film = saysIn()
      document.exitFullscreen?.(); await until(() => !document.documentElement.hasAttribute('inDOMFullscreen')); await until(() => saysIn())
      await wait(60); const early = $('#update .note-buttons').inert; await wait(700); return { film, early, late: $('#update .note-buttons').inert, then: saysIn() }`)
    assert.deepEqual(seen, { film: null, early: true, late: false, then: READY })
  })

  await t.test('the key that leads to what waits leads to it, and Escape is «later»', async () => {
    const seen = await run(`
      await ready(); $('#key_waiting').doCommand(); const there = document.activeElement.textContent
      await key('KEY_Escape'); await wait(100); return { there, then: saysIn(), keyboard: document.activeElement === page }`)
    assert.deepEqual(seen, { there: 'Update now', then: null, keyboard: true })
  })

  await t.test('of several windows the one in front has it, and private ones are not promised to come back', async () => {
    const seen = await run(`
      const other = OpenBrowserWindow({ private: true }); await until(() => other.gBrowserInit?.delayedStartupFinished); other.focus(); await until(() => Services.focus.activeWindow === other)
      watcher.hear(STATUS.NO_UPDATES_FOUND); watcher.hear(STATUS.MANUAL_UPDATE); watcher.hear(STATUS.DOWNLOADING, 7, 100); await wait(200); const there = [saysIn(), saysIn(other)?.share]
      window.focus(); await until(() => Services.focus.activeWindow === window); await wait(200); const here = [saysIn()?.share, saysIn(other)]
      const { Date: clock } = Cu.getGlobalForObject(watcher), real = clock.now; clock.now = () => real() + 5 * 3_600_000
      watcher.hear(STATUS.READY_FOR_RESTART); await wait(100); const words = $('#update p').textContent; clock.now = real
      other.close(); await wait(500); window.focus(); return { there, here, words }`)
    assert.deepEqual(seen, { there: [null, '7%'], here: ['7%', null], words: 'The browser closes and opens again, with all your pages. Only private pages do not open again.' })
  })

  await t.test('with private pages open the menu shows the card first, because it says what would be lost', async () => {
    const seen = await run(`
      const other = OpenBrowserWindow({ private: true }); await until(() => other.gBrowserInit?.delayedStartupFinished); window.focus(); await until(() => Services.focus.activeWindow === window)
      watcher.hear(STATUS.READY_FOR_RESTART); watcher.later('update-restart', 4); await wait(50); const before = saysIn()
      const { updateLine } = await import('chrome://custom/content/updates.mjs')
      let asked = 0; const count = () => asked++; Services.obs.addObserver(count, 'quit-application-requested')
      updateLine().press(); await wait(300); const after = saysIn(), words = $('#update p').textContent; Services.obs.removeObserver(count, 'quit-application-requested')
      other.close(); await wait(500); window.focus(); return { before, after, words, asked }`)
    assert.deepEqual(seen, { before: null, after: READY, words: 'The browser closes and opens again, with all your pages. Only private pages do not open again.', asked: 0 })
  })

  await t.test('one press asks the engine to begin anew, and when something here wants to stay the question is back', async () => {
    const seen = await run(`
      const { Date: clock } = Cu.getGlobalForObject(watcher), real = clock.now; clock.now = () => real() + 5 * 3_600_000; watcher.tell(); await wait(700)
      const lock = Cc['@mozilla.org/updates/update-sync-manager;1'].getService(Ci.nsIUpdateSyncManager), isAlone = !lock.isOtherInstanceRunning()
      const asked = [], no = (subject, topic, how) => { asked.push(how); subject.QueryInterface(Ci.nsISupportsPRBool).data = true }
      Services.obs.addObserver(no, 'quit-application-requested')
      button('Update now').click(); await wait(20); const during = saysIn()
      for (let n = 0; n < 500 && saysIn()?.title === during.title; n++) await wait(50)
      Services.obs.removeObserver(no, 'quit-application-requested'); const then = saysIn(); clock.now = real; watcher.hear(STATUS.NO_UPDATES_FOUND)
      return { during, then, asked, isAlone }`)
    // Other tests can have the same program open, and then it only says so.
    const { isAlone, asked, ...rest } = seen
    assert.deepEqual(rest, { during: { title: 'Updating', share: 'some', buttons: [] }, then: READY })
    assert.ok(asked.length === 1 || !isAlone, `${asked}`)
    if (asked.length) assert.deepEqual(asked, ['restart'])
  })

  await t.test('the settings say the same', async () => {
    const seen = await run(`
      openPreferences(); await until(() => $('.set-nav')); $('.set-nav [data-section="help"]').click(); await until(() => $('.update-state p')?.textContent); await wait(200)
      const says = () => [$('.update-state p').firstChild.data, $('.update-state progress').checkVisibility() && $('.update-state progress').value, $('.update-state button')?.textContent]
      const said = []
      for (const now of [[STATUS.CHECKING], [STATUS.DOWNLOADING, 42, 100], [STATUS.READY_FOR_RESTART], [STATUS.CHECKING_FAILED], [STATUS.NO_UPDATES_FOUND]]) { watcher.hear(...now); await wait(30); said.push(says()) }
      $('#settings .glass-close').click(); return said`)
    assert.deepEqual(seen, [
      ['Looking for a new version…', false, null],
      ['A new version is on its way', 42, null],
      ['There is a new version. The browser closes and opens again, with all your pages.', false, 'Update now'],
      ['We could not look for a new version', false, 'Try again'],
      ['You have the latest version. The next ones come by themselves.', false, null],
    ])
  })

  assert.deepEqual(await complaints(browser), [])
})
