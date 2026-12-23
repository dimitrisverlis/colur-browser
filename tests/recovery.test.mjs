// What people see after something has stopped working. Here pages really stop: their processes are ended, and only
// those of the program of this test. Reports are caught inside the browser, so nothing is sent anywhere.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'
import { complaints, trial } from './lib/window.mjs'

const PARTS = `<!doctype html><title>Page parts</title><p>Note <input></p><iframe width="500" height="300"></iframe><iframe width="120" height="60"></iframe>
<script>for (const part of document.querySelectorAll('iframe')) part.src = location.origin.replace('127.0.0.1', 'localhost') + '/two'</script>`

/** A website that says nothing until it is told to. Whatever waits for it goes on loading. */
async function silentSite(t) {
  const silent = { answers: false }
  const server = http.createServer((request, response) => silent.answers && response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Late</title>'))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return Object.assign(silent, { url: `http://127.0.0.1:${server.address().port}/` })
}

/** What went wrong in our own files. Those that speak with the pages have addresses of another kind. */
const wrong = async browser => [...(await complaints(browser)), ...(await browser.chrome(`return Services.console.getMessageArray().map(one => String(one.message)).filter(one => one.includes('resource://custom/'))`))]

const SYSTEM = `{ triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }`
const CRASHES = `const { TabCrashHandler, UnsubmittedCrashHandler } = ChromeUtils.importESModule('resource:///modules/ContentCrashHandlers.sys.mjs');
  const { CrashSubmit } = ChromeUtils.importESModule('resource://gre/modules/CrashSubmit.sys.mjs');`

/** Windows gives a page in the background so little time that on a busy computer its end takes many seconds. */
const EVEN = { 'dom.ipc.processPriorityManager.enabled': false }

/** Hands for these pages. They lie in the program itself, so the window can look into them. */
function helpers(browser) {
  const inside = (code, ...args) =>
    browser.chrome(`const { contentDocument: document, contentWindow: window } = gBrowser.selectedBrowser
      const $ = selector => document?.querySelector(selector), all = selector => [...(document?.querySelectorAll(selector) ?? [])]
      const words = (...selectors) => selectors.map(selector => $(selector)?.textContent)
      ${code}`, ...args)
  const until = async (what, ask) => {
    for (const began = Date.now(); Date.now() - began < 30_000; await new Promise(resolve => setTimeout(resolve, 100))) {
      const found = await ask()
      if (found) return found
    }
    throw new Error(`Waited in vain until ${what}`)
  }
  const press = selector => inside(`$(args[0]).click()`, selector)
  const buttons = () => inside(`return all('button').filter(one => one.checkVisibility() && one.textContent.trim()).map(one => one.textContent + (one.matches('.primary') ? '!' : ''))`)
  /** The page in use is there again, in a process of its own. */
  const isBack = address => until(`${address} is back`, () => browser.chrome(`const { selectedBrowser: page } = gBrowser; return page.isRemoteBrowser && page.browsingContext.currentWindowGlobal?.documentURI.spec === args[0] && !gBrowser.selectedTab.hasAttribute('busy')`, address))
  const load = address => browser.chrome(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], ${SYSTEM})`, address)
  return {
    inside,
    until,
    press,
    buttons,
    isBack,
    /** The helper of the tests that goes to an address loses its page when that has stopped once. */
    async go(address) {
      await load(address)
      await isBack(address)
    },
    /** Opens an address of the program itself. */
    show: async address => {
      await load(address)
      await until(`${address} is open`, () => inside(`return document?.documentURI.startsWith(args[0]) && document.readyState === 'complete' && Boolean($('button'))`, address))
    },
    /** Ends the process of the page in use. With \`report\` the engine has a report of that name about it. */
    async stop(report = null) {
      const process_ = await browser.chrome(`${CRASHES}
        const { childID, remoteTab } = gBrowser.selectedBrowser.frameLoader
        if (args[0]) TabCrashHandler.childMap.set(childID, args[0])
        return remoteTab.osPid`, report)
      process.kill(process_)
      await until('the page says that it stopped', () => inside(`return Boolean($('.primary') && $('.report-line p').textContent)`))
    },
    /** Whoever asks to start the browser again is told no, once. */
    refuseRestart: () =>
      browser.chrome(`window.asked = []
        const no = (subject, topic, how) => { window.asked.push(how); subject.QueryInterface(Ci.nsISupportsPRBool).data = true; Services.obs.removeObserver(no, topic) }
        Services.obs.addObserver(no, 'quit-application-requested')`),
    openPrivately: () => browser.chrome(`window.privately = OpenBrowserWindow({ private: true }); await new Promise(resolve => privately.addEventListener('load', resolve, { once: true })); await privately.delayedStartupPromise`),
    async catchReports(isOn) {
      await browser.chrome(`${CRASHES}
        TabCrashHandler.caught = []
        CrashSubmit.submit = async (id, from, more) => { TabCrashHandler.caught.push({ id, from, ...more?.extraExtraKeyVals }) }
        Services.prefs.setBoolPref('browser.crashReports.unsubmittedCheck.autoSubmit2', args[0])`, isOn)
    },
    /** Reports with these names wait to be sent. All copies of the browser share one folder for them, so this one gets
     * its own, in its profile. */
    async leaveReports(...names) {
      await browser.chrome(`${CRASHES}
        const own = Services.dirsvc.get('ProfD', Ci.nsIFile)
        own.append('own-reports')
        TabCrashHandler.own = {
          getFile(name, isLasting) { isLasting.value = true; if (name === 'UAppData') return own.clone(); throw Components.Exception('', Cr.NS_ERROR_FAILURE) },
          QueryInterface: ChromeUtils.generateQI(['nsIDirectoryServiceProvider']),
        }
        Services.dirsvc.registerProvider(TabCrashHandler.own)
        Services.dirsvc.undefine('UAppData')
        const folder = PathUtils.join(own.path, 'Crash Reports', 'pending')
        await IOUtils.makeDirectory(folder, { createAncestors: true })
        for (const name of args) await IOUtils.writeUTF8(PathUtils.join(folder, name + '.dmp'), '')`, ...names)
    },
    waitingReports: () => browser.chrome(`${CRASHES} return CrashSubmit.pendingIDs(new Date(0))`),
    caught: () => browser.chrome(`${CRASHES} return TabCrashHandler.caught.splice(0)`),
    reportsAreOn: () => browser.chrome(`return Services.prefs.getBoolPref('browser.crashReports.unsubmittedCheck.autoSubmit2')`),
  }
}

test('a page that stops', { timeout: 120_000 }, async t => {
  const browser = await trial(t, { settings: { ...EVEN, 'browser.crashReports.unsubmittedCheck.enabled': true } })
  const { url } = browser.web
  const { inside, until, press, buttons, isBack, go, stop, refuseRestart, openPrivately, catchReports, leaveReports, waitingReports, caught, reportsAreOn } = helpers(browser)
  await catchReports(true)

  await t.test('it keeps its name, and it comes back although it was open for only a moment', async () => {
    await go(`${url}two`)
    await stop('first')
    assert.deepEqual(await inside(`return [...words('h1', 'header p', '.words strong'), gBrowser.selectedTab.label]`), [
      'This page stopped suddenly',
      'It is not lost. Open it again and carry on where you left off.',
      'Page two',
      'Page two',
    ])
    assert.deepEqual(await buttons(), ['Close', 'Open again!', 'Tell us what you were doing', 'Do not send it'])
    await press('.primary')
    await isBack(`${url}two`)
  })
  await t.test('whoever was still writing presses nothing by accident, and Enter opens it a moment later', async () => {
    await go(`${url}three`)
    await browser.hands(`gBrowser.selectedBrowser.focus()`)
    await stop()
    await browser.hands(`await key(' '); await key('KEY_Enter')`)
    assert.equal(await inside(`return $('h1').textContent`), 'This page stopped suddenly')
    await until('the main button has the keyboard', () => inside(`return document.activeElement.matches('.primary')`))
    await browser.hands(`await key('KEY_Enter')`)
    await isBack(`${url}three`)
  })
  await t.test('when it stops again there is something else to do', async () => {
    await go(`${url}two`)
    await stop()
    assert.deepEqual(await inside(`return [...words('h1', 'header p'), all('.ways .row strong').slice(1).map(one => one.textContent)]`), [
      'This page stopped again',
      'Nothing is lost. It may be the page’s own fault, not your computer’s.',
      ['Back to the page before', 'One more try'],
    ])
    await press('.primary')
    await isBack(`${url}three`)
  })
  await t.test('when several others stopped as well, the browser can be opened again, or not', async () => {
    await go(url)
    await stop()
    assert.deepEqual(await inside(`return [$('header p').textContent, $('.primary').textContent]`), ['Nothing is lost. Others stopped a moment ago too, so this one is probably not to blame.', 'Restart'])
    await refuseRestart()
    await press('.primary')
    assert.deepEqual(await until('it was asked', () => browser.chrome(`return window.asked.length && window.asked`)), ['restart'])
    await until('the button can be used again', () => inside(`return !$('.primary').disabled`))
    await press('#restoreTab')
    await isBack(url)
  })
  await t.test('with a private window open that is not offered first, because its pages would be gone', async () => {
    await openPrivately()
    await stop()
    assert.deepEqual(await inside(`return all('.ways button').map(one => one.id)`), ['restoreTab', 'back', 'restart'])
    await browser.chrome(`window.privately.close()`)
    await press('.primary')
    await isBack(url)
  })

  await t.test('a report goes out without the address, unless that is asked for this one time', async () => {
    await caught()
    await go(`${url}two?plain`)
    await stop('plain')
    await press('#restoreTab')
    await isBack(`${url}two?plain`)
    assert.deepEqual(await caught(), [{ id: 'plain', from: 'CrashedTab', URL: '' }])

    await go(`${url}two?asked`)
    await stop('asked')
    const says = await inside(`const line = () => $('.report-line p').textContent, before = line()
      $('[aria-controls="options"]').click(); $('#comments').value = 'I pressed Buy'; $('#includeURL').click()
      return [before, line()]`)
    assert.deepEqual(says, ['A technical report will be sent, with nothing from the page in it.', 'A technical report will be sent, with the address of the page.'])
    await press('#restoreTab')
    await isBack(`${url}two?asked`)
    const address = `${url}two?asked`
    assert.deepEqual(await caught(), [{ id: 'asked', from: 'CrashedTab', Comments: `I pressed Buy\n\n${address}`, URL: address }])

    await go(`${url}two?later`)
    await stop('later')
    assert.equal(await inside(`return $('#includeURL').checked`), false)
  })
  await t.test('no report goes out once they are off, and one that is sent does not turn them on', async () => {
    // Somebody turns them off in the settings while this page is open.
    await browser.chrome(`Services.prefs.setBoolPref('browser.crashReports.unsubmittedCheck.autoSubmit2', false)`)
    await until('the page says so', () => inside(`return $('.report-line p').textContent === 'No reports are sent.'`))
    await press('#restoreTab')
    await isBack(`${url}two?later`)
    await go(`${url}three?off`)
    await stop('off')
    await press('#restoreTab')
    await isBack(`${url}three?off`)
    assert.deepEqual([await caught(), await reportsAreOn()], [[], false])

    await stop('this once')
    await press('#sendReport')
    await press('#restoreTab')
    await isBack(`${url}three?off`)
    assert.deepEqual([(await caught()).map(({ id }) => id), await reportsAreOn()], [['this once'], false])
  })
  await t.test('one that somebody refused does not go out some other day either', async () => {
    const [refused, other] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']
    await leaveReports(refused, other)
    await catchReports(true)
    await go(`${url}two?refused`)
    await stop(refused)
    await press('#sendReport')
    await until('it is kept back', async () => (await waitingReports()).join() === other)
    await press('#restoreTab')
    await isBack(`${url}two?refused`)
    // The engine does this by itself ten minutes after it was opened.
    await browser.chrome(`${CRASHES} await UnsubmittedCrashHandler.checkForUnsubmittedCrashReports()`)
    assert.deepEqual((await caught()).map(({ id }) => id), [other])
  })
  await t.test('pages that wait to be loaded are left alone', async () => {
    const asleep = () => browser.chrome(`return gBrowser.tabs.filter(tab => !tab.linkedPanel).length`)
    await browser.chrome(`for (let n = 0; n < 9; n++) gBrowser.addTab(args[0], { createLazyBrowser: true, triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, url)
    assert.equal(await asleep(), 9)
    await stop()
    assert.equal(await asleep(), 9)
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})

test('a page that stops while somebody is busy with it', { timeout: 120_000 }, async t => {
  const silent = await silentSite(t)
  const browser = await trial(t, {
    settings: { ...EVEN, 'browser.sessionstore.interval': 300 },
    pages: { '/form': '<!doctype html><title>Form</title><input id="note">', '/slow': `<!doctype html><title>Slow</title><img src="${silent.url}">` },
  })
  const { url } = browser.web
  const { inside, until, press, isBack, go, stop, catchReports, caught } = helpers(browser)
  await catchReports(true)
  const loading = () => browser.chrome(`return document.getElementById('reload-button').hasAttribute('displaystop')`)

  await t.test('in the list of pages it keeps its name all the time', async () => {
    await browser.chrome(`window.names = []; window.watcher = new MutationObserver(all => names.push(...all.map(({ target }) => target.label))); watcher.observe(gBrowser.tabContainer, { subtree: true, attributeFilter: ['label'] })`)
    await stop()
    await press('#restoreTab')
    await isBack(url)
    assert.deepEqual(await browser.chrome(`watcher.disconnect(); return names`), [])
  })
  await t.test('the button of the bar that loads it once more brings it back as it was, and its report goes along', async () => {
    await go(`${url}form`)
    const typed = () => browser.chrome(`return JSON.parse(SessionStore.getTabState(gBrowser.selectedTab)).formdata?.id?.note`)
    await browser.hands(`const { left, top } = box(gBrowser.selectedBrowser); await press([left + 40, top + 18]); await type('half a letter')`)
    await until('it is noted', async () => (await typed()) === 'half a letter')
    await stop('typed')
    await browser.chrome(`document.getElementById('reload-button').click()`)
    await isBack(`${url}form`)
    await browser.send('WebDriver:SwitchToWindow', { handle: (await browser.send('WebDriver:GetWindowHandles'))[0], focus: true })
    assert.equal(await until('the words are back', () => browser.page(`return document.querySelector('#note').value`)), 'half a letter')
    assert.deepEqual((await caught()).map(({ id }) => id), ['typed'])
  })
  await t.test('one that was still loading does not load for ever', async () => {
    await browser.chrome(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], ${SYSTEM})`, `${url}slow`)
    await until('it is loading', () => browser.chrome(`return gBrowser.selectedTab.label === 'Slow' && document.getElementById('reload-button').hasAttribute('displaystop')`))
    await stop()
    assert.equal(await loading(), false)
  })
  await t.test('one that had not even arrived opens where somebody wanted to go', async () => {
    await browser.chrome(`gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])`, `${silent.url}late`)
    await until('it is on its way', () => browser.chrome(`return gBrowser.selectedBrowser.isRemoteBrowser && gBrowser.selectedTab.hasAttribute('busy')`))
    await stop()
    silent.answers = true
    await press('#restoreTab')
    await isBack(`${silent.url}late`)
  })
  await t.test('one that was moved to a window of its own opens again there', async () => {
    await go(`${url}two?moved`)
    await stop()
    await browser.chrome(`window.other = gBrowser.replaceTabWithWindow(gBrowser.selectedTab); await new Promise(resolve => other.addEventListener('load', resolve, { once: true })); await other.delayedStartupPromise
      other.gBrowser.selectedBrowser.contentDocument.querySelector('#restoreTab').click()`)
    await until('it is back', () => browser.chrome(`return other.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal?.documentURI.spec === args[0]`, `${url}two?moved`))
    await browser.chrome(`other.close()`)
  })
  await t.test('one in the background comes back without a word, also for people who send no reports', async () => {
    const address = url.replace('127.0.0.1', 'localhost')
    await catchReports(false)
    await go(`${url}three`)
    process.kill(await browser.chrome(`${CRASHES}
      window.behind = gBrowser.addTrustedTab(args[0])
      while (behind.label !== 'Page one') await new Promise(resolve => setTimeout(resolve, 50))
      const { childID, remoteTab } = behind.linkedBrowser.frameLoader
      TabCrashHandler.childMap.set(childID, 'behind')
      return remoteTab.osPid`, address))
    await until('it waits', () => browser.chrome(`return behind.hasAttribute('pending')`))
    await browser.chrome(`gBrowser.selectedTab = behind`)
    await isBack(address)
    assert.deepEqual(await caught(), [])
  })
  await t.test('a name and a password in its address are neither shown nor sent', async () => {
    await catchReports(true)
    await browser.chrome(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], ${SYSTEM})`, `${url.replace('//', '//maria:secret@')}two?secret`)
    await until('it is there', () => browser.chrome(`return gBrowser.currentURI.spec.endsWith('?secret') && !gBrowser.selectedTab.hasAttribute('busy')`))
    await stop('secret')
    await inside(`$('[aria-controls="options"]').click(); $('#includeURL').click()`)
    assert.doesNotMatch(await inside(`return document.documentElement.textContent`), /secret@/)
    await press('#restoreTab')
    assert.deepEqual((await until('it was sent', async () => { const found = await caught(); return found.length && found })).map(({ URL }) => URL), [`${url}two?secret`])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})

test('several pages that can be seen, and one process for all of them', { timeout: 120_000 }, async t => {
  const browser = await trial(t, { settings: { ...EVEN, 'dom.ipc.processCount.webIsolated': 1 } })
  const { inside, until, press, stop } = helpers(browser)
  const state = () => browser.hands(`return tabs().map(tab => tab.label + (tab.hasAttribute('crashed') ? ' stopped' : tab.linkedBrowser.browsingContext.currentWindowGlobal?.documentURI.scheme === 'http' ? ' open' : ' waits'))`)

  await browser.hands(`tabs()[1].querySelector('.tab-window').click(); await wait(600)`)
  await t.test('each of them says that it stopped, and no other', async () => {
    await stop()
    await until('both know of each other', () => inside(`return $('.primary').textContent === 'Open all (2)'`))
    assert.deepEqual(await state(), ['Page one stopped', 'Page two stopped', 'Page three waits'])
    assert.deepEqual(await inside(`return [$('h1').textContent, all('.several .badge + .words > strong').map(one => one.textContent)]`), ['2 pages stopped suddenly', ['Page two', 'Page one']])
  })
  await t.test('the keyboard stays with the one in use', async () => {
    await until('its main button has it', () => inside(`return document.activeElement.matches('.primary')`))
    assert.equal(await browser.chrome(`return gBrowser.tabs[0].linkedBrowser.contentDocument.activeElement.localName`), 'body')
  })
  await t.test('one press brings all of them back at once', async () => {
    await press('.primary')
    await until('both are open', async () => (await state()).filter(one => one.endsWith(' open')).length === 2)
    assert.deepEqual(await state(), ['Page one open', 'Page two open', 'Page three waits'])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})

test('a part of a page that stops', { timeout: 90_000 }, async t => {
  const browser = await trial(t, { settings: { ...EVEN, 'dom.ipc.processCount.webIsolated': 1 }, pages: { '/parts': PARTS } })
  const { until, press, isBack, stop, catchReports, caught } = helpers(browser)
  const parts = () => browser.chrome(`return gBrowser.selectedBrowser.browsingContext.children.map(part => part.currentWindowGlobal?.documentURI.spec.split('?')[0].replace(/:[0-9]+/, ''))`)
  await catchReports(true)
  await browser.goto(`${browser.web.url}parts`)
  await until('the parts are open', async () => (await parts()).every(one => one === 'http://localhost/two'))

  await t.test('it says so in its own place, and nothing else asks', async () => {
    await browser.page(`document.querySelector('input').value = 'half a letter'; const [part] = document.querySelectorAll('iframe'); part.contentWindow.location = part.src.replace('two', 'three')`)
    await until('somebody went on in the first part', async () => (await parts())[0] === 'http://localhost/three')
    process.kill(await browser.chrome(`${CRASHES}
      const { contentParentId, osPid } = gBrowser.selectedBrowser.browsingContext.children[0].currentWindowGlobal
      TabCrashHandler.childMap.set(contentParentId, 'part')
      return osPid`))
    await until('both parts say it', async () => (await parts()).every(one => one === 'about:framecrashed'))
    assert.equal(await browser.hands(`return all('notification-message').length`), 0)
    assert.deepEqual(await until('the report went out', async () => { const found = await caught(); return found.length && found }), [{ id: 'part', from: 'Auto' }])
  })
  await t.test('its button brings only this part back, where it was, and what was written stays', async () => {
    const spot = await browser.page(`const { left, top, width, height } = document.querySelector('iframe').getBoundingClientRect(); return [left + width / 2, top + height / 2 + 46]`)
    await browser.hands(`const { left, top } = box(gBrowser.selectedBrowser); await press([left + args[0][0], top + args[0][1]])`, spot)
    await until('the first part is open', async () => (await parts())[0] === 'http://localhost/three')
    assert.deepEqual([await parts(), await browser.page(`return document.querySelector('input').value`)], [['http://localhost/three', 'about:framecrashed'], 'half a letter'])
  })
  await t.test('when a whole page stops with it, that page asks, and a no counts for the part as well', async () => {
    const same = browser.web.url.replace('127.0.0.1', 'localhost')
    const part = await browser.chrome(`const { osPid } = gBrowser.selectedBrowser.browsingContext.children[0].currentWindowGlobal
      gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])
      return osPid`, same)
    await isBack(same)
    assert.equal(await browser.chrome(`return gBrowser.selectedBrowser.frameLoader.remoteTab.osPid`), part)
    await stop('both')
    await press('#sendReport')
    await press('#restoreTab')
    await isBack(same)
    await new Promise(resolve => setTimeout(resolve, 1500))
    assert.deepEqual(await caught(), [])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})

test('the pages of the last time', { timeout: 120_000 }, async t => {
  const browser = await trial(t, { settings: EVEN })
  const { url } = browser.web
  const { inside, until, press, buttons, isBack } = helpers(browser)
  const pageAt = (path, title) => ({ entries: [{ url: url + path, title, triggeringPrincipal_base64: '{"3":{}}' }], index: 1 })
  const state = (windows, recentCrashes = 0) => ({
    version: ['sessionrestore', 1],
    windows: windows.map(tabs => ({ tabs, selected: Math.min(2, tabs.length), _closedTabs: [] })),
    selectedWindow: 1,
    _closedWindows: [],
    session: { lastUpdate: Date.now() - 60_000, recentCrashes },
    global: {},
  })
  const three = [pageAt('', 'Page one'), pageAt('two', 'Page two'), pageAt('three', 'Page three')]
  /** As the engine does it when it starts after a sudden end. */
  const open = async (last, address = 'about:sessionrestore') => {
    await browser.chrome(`const [sessionData, url] = args
      const { SessionStore } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStore.sys.mjs')
      const own = gBrowser.tabs.at(-1); gBrowser.removeAllTabsBut(own, { animate: false, skipPermitUnload: true })
      SessionStore.setTabState(own, JSON.stringify({ entries: [{ url, triggeringPrincipal_base64: '{"3":{}}' }], index: 1, formdata: { id: { sessionData }, url } }))`, last, address)
    await until('the list is there', () => inside(`return document?.documentURI === args[0] && Boolean($('.primary'))`, address))
  }
  const tabs = () => browser.hands(`return tabs().map(tab => tab.label + (tab.selected ? '*' : ''))`)

  await t.test('all of them are chosen, and the one that may be to blame can stay out', async () => {
    await open(state([three], 1))
    assert.deepEqual(await inside(`return words('h1', '.panel strong', '.panel .note', '.primary')`), [
      'Your pages are not lost',
      'It closed suddenly 2 times in a row',
      'You were looking at “Page two” at that moment. It may be the cause.',
      'Open all (3)',
    ])
    await press('.panel button')
    assert.deepEqual(await inside(`return [all('.page').map(one => one.ariaChecked), $('.primary').textContent]`), [['true', 'false', 'true'], 'Open 2 pages'])
    await press('.primary')
    await isBack(url)
    assert.deepEqual(await tabs(), ['Page one*', 'Page three'])
  })
  await t.test('the one that was in front is in front again', async () => {
    await open(state([three]))
    await inside(`all('.page')[0].click()`)
    await press('.primary')
    await isBack(`${url}two`)
    assert.deepEqual(await tabs(), ['Page two*', 'Page three'])
  })
  await t.test('whoever had only one page open hears of one, and may leave it behind', async () => {
    await open(state([[three[1]]], 2))
    assert.deepEqual(await inside(`return words('h1', '.panel strong', 'h2')`), ['Your page is not lost', 'It closed suddenly 3 times in a row', 'The page you had open'])
    assert.deepEqual(await buttons(), ['Page two127.0.0.1', 'Start without it', 'Open again!'])
    await press('.primary')
    await isBack(`${url}two`)
  })
  await t.test('they are not lost when somebody loads the page anew or goes away from it', async () => {
    await open(state([three]))
    await browser.chrome(`BrowserCommands.reloadSkipCache()`)
    await until('the list is there again', () => inside(`return document?.readyState === 'complete' && all('.page').length === 3`))
    await press('#errorCancel')
    await until('the home page is there', () => browser.chrome(`return gBrowser.currentURI.spec === 'about:home' && !gBrowser.selectedTab.hasAttribute('busy')`))
    await browser.send('WebDriver:SwitchToWindow', { handle: (await browser.send('WebDriver:GetWindowHandles')).at(-1), focus: true })
    const offer = await until('the home page offers them', () => browser.page(`return document.querySelector('.restore')?.textContent.trim()`))
    assert.equal(offer, 'Open everything you had open')
    await browser.page(`document.querySelector('.restore').click()`)
    await until('they are open', async () => (await tabs()).join() === 'Page one,Page two*,Page three')
  })
  await t.test('with 200 of them, whoever looks for one can leave all others out', async () => {
    await open(state([Array.from({ length: 150 }, (_, at) => pageAt(`?${at}`, `Recipe ${at}`)), Array.from({ length: 50 }, (_, at) => pageAt(`?w${at}`, `Weather ${at}`))]))
    const seen = await inside(`const looks = words => { $('[type=search]').value = words; $('[type=search]').dispatchEvent(new window.Event('input')) }
      const say = name => all('.look button').find(one => one.textContent === name).click()
      const first = $('.primary').textContent, inSight = $('.primary').getBoundingClientRect().bottom <= window.innerHeight
      say('None'); looks('weather'); say('All'); const found = all('.pages > li:not([hidden])').length; looks('')
      return [first, inSight, found, $('.primary').textContent]`)
    assert.deepEqual(seen, ['Open all (200)', true, 50, 'Open 50 pages'])
  })
  await t.test('after a reset, people hear first what is still there', async () => {
    await open(state([three]), 'about:welcomeback')
    assert.deepEqual(await inside(`return [$('h1').textContent, all('.two h2').map(one => one.textContent), $('.primary').textContent]`), ['The browser is as good as new', ['Still as they were', 'Started afresh'], 'Open all (3)'])
  })
  await t.test('without any, there is still a way on', async () => {
    await browser.chrome(`gBrowser.selectedTab = gBrowser.addTrustedTab('about:sessionrestore')`)
    await until('it is open', () => inside(`return Boolean($('.primary'))`))
    assert.deepEqual([await inside(`return $('h1').textContent`), await buttons()], ['There are no pages to open', ['To the home page!']])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})

test('the last seconds are noted before Windows ends the browser', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { settings: EVEN, pages: { '/form': '<!doctype html><title>Page form</title><input id="note">' } })
  await browser.goto(`${browser.web.url}form`)
  await browser.page("document.querySelector('#note').value = 'half a letter'; document.querySelector('#note').dispatchEvent(new Event('input', { bubbles: true }))")
  const noted = () => browser.chrome('return SessionStore.getBrowserState().includes("half a letter")')
  assert.equal(await noted(), false, 'it is noted later')
  // The engine tells this when Windows asks whether it may end the browser.
  await browser.chrome("Services.obs.notifyObservers(Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool), 'quit-application-requested', 'os-restart'); await new Promise(resolve => setTimeout(resolve, 600))")
  assert.equal(await noted(), true)
})

test('after a reset the guide waits until the pages are back', { timeout: 60_000 }, async t => {
  const entry = { url: 'about:welcomeback', triggeringPrincipal_base64: '{"3":{}}' }
  const last = { windows: [{ tabs: [{ entries: [{ url: 'https://example.com/', title: 'Example' }] }], selected: 1 }] }
  const state = { windows: [{ tabs: [{ entries: [entry], formdata: { id: { sessionData: last }, url: entry.url } }], selected: 1 }], selectedWindow: 1, session: { lastUpdate: Date.now(), startTime: Date.now(), recentCrashes: 0 } }
  const browser = await launch({
    visible: 'hidden',
    settings: { ...EVEN, 'intl.locale.requested': 'en-US', 'custom.guide.done': false, 'browser.disableResetPrompt': true, 'browser.sessionstore.resume_session_once': true },
    prepare: profile => writeFileSync(path.join(profile, 'sessionstore.js'), JSON.stringify(state)),
  })
  t.after(() => browser.close())
  const look = () => browser.chrome(`await SessionStore.promiseAllWindowsRestored; await new Promise(resolve => setTimeout(resolve, 800)); return [gBrowser.currentURI.spec, Boolean(document.getElementById('guide'))]`)
  assert.deepEqual(await look(), ['about:welcomeback', false])
  await browser.chrome(`gBrowser.selectedBrowser.loadURI(Services.io.newURI('about:home'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`)
  assert.equal((await look())[1], true)
})

test('a new version that waits for the browser to start again', { timeout: 60_000 }, async t => {
  const silent = await silentSite(t)
  const browser = await trial(t, { settings: EVEN })
  const { inside, until, press, show, refuseRestart, openPrivately } = helpers(browser)

  await t.test('it says that all pages come back, and which do not', async () => {
    await openPrivately()
    await show('about:restartrequired')
    assert.deepEqual(await inside(`return [$('h1').textContent, all('.row strong').map(one => one.textContent), all('.strip .badge').length, $('.primary').textContent]`), [
      'The new version is ready',
      ['All 3 of your pages open again by themselves', 'Private windows do not open again'],
      3,
      'Restart now',
    ])
  })
  await t.test('whoever was still writing does not start it again by accident', async () => {
    await refuseRestart()
    await browser.hands(`privately.close(); await wait(300); window.focus(); gBrowser.selectedBrowser.focus()`)
    await until('the window is in front', () => browser.chrome(`return Services.focus.activeWindow === window`))
    await show('about:restartrequired')
    await browser.hands(`for (let n = 0; n < 3; n++) { await key('KEY_Enter'); await key(' ') }`)
    assert.deepEqual(await browser.chrome(`return window.asked`), [])
  })
  await t.test('its button starts the browser again, and asks first', async () => {
    await press('#restart')
    assert.equal(await inside(`return $('#restart').textContent`), 'Please wait…')
    assert.deepEqual(await until('it was asked', () => browser.chrome(`return window.asked.length && window.asked`)), ['restart'])
    await until('the button can be used again', () => inside(`return $('#restart').textContent === 'Restart now'`))
  })
  await t.test('the page that could not open because of it is kept for afterwards', async () => {
    process.kill(await browser.chrome(`${CRASHES}
      TabCrashHandler.testBuildIDMismatch = true
      gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])
      while (!gBrowser.selectedBrowser.browsingContext.mostRecentLoadingSessionHistoryEntry) await new Promise(resolve => setTimeout(resolve, 50))
      return gBrowser.selectedBrowser.frameLoader.remoteTab.osPid`, silent.url))
    await until('it says why', () => inside(`return document?.documentURI.startsWith('about:restartrequired?')`))
    assert.deepEqual(await browser.chrome(`return JSON.parse(SessionStore.getTabState(gBrowser.selectedTab)).entries.map(({ url }) => url)`), [silent.url])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await wrong(browser), []))
})
