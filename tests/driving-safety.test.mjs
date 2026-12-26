// What stays closed to an extension that uses pages in the place of the person, and what the person has to say about it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driver, skip, slowSite } from './lib/driver.mjs'
import { nobody } from './lib/site.mjs'
import { complaints } from './lib/window.mjs'

const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R>>`
const FORM = '<!doctype html><title>Sign in</title><form><input name="user"><input name="pass" type="password"></form>'

const WORDS = {
  browser: 'Cannot access a chrome:// URL',
  other: 'Cannot access a chrome-extension:// URL of different extension',
  store: 'The extensions gallery cannot be scripted.',
  target: 'Cannot attach to this target.',
}
const STOPPED =
  'The user has stopped this or said no to it. It can go on as soon as the user has turned to the extension again, for example with its button or in its panel.'
const NOT_ALLOWED = 'The user has not allowed this extension to use pages.'
const isRefusedPage = one => one.error?.startsWith('Cannot access contents of')

test('what stays closed', { skip, timeout: 170_000 }, async t => {
  const browser = await driver(t, {
    manifest: { permissions: ['debugger', 'scripting', 'storage', 'tabs', 'sessions'] },
    pages: { '/file.pdf': { type: 'application/pdf', body: PDF }, '/form': FORM, '/search': '<!doctype html><title>Search</title><form><input name="q"></form>' },
    settings: { 'signon.autofillForms.http': true },
  })
  const { ask, attach, detach, heard, home, run, web } = browser

  /** Opens an address behind the page in front, and gives back its number for extensions. */
  const open = address =>
    run(
      `const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
       const tab = gBrowser.addTrustedTab(args[1])
       await until(() => tab.linkedBrowser.browsingContext?.currentWindowGlobal?.documentURI?.spec !== 'about:blank' && !tab.hasAttribute('busy'))
       return ExtensionParent.apiManager.global.tabTracker.getId(tab)`,
      address,
    )
  const taken = async address => {
    const tabId = await open(address)
    const answer = await ask('attach', { tabId })
    if (!answer.error) await ask('detach', { tabId })
    return answer
  }

  await t.test('pages of the browser and of other extensions', async () => {
    assert.deepEqual(await taken('about:config'), { error: WORDS.browser })
    assert.deepEqual(await taken('about:home'), { error: WORDS.browser })
    assert.deepEqual(await taken('chrome://custom/content/icons/x.svg'), { error: WORDS.browser })
    const other = await run(`return WebExtensionPolicy.getActiveExtensions().find(({ id, mozExtensionHostname: host }) => host && id !== args[0]).getURL('manifest.json')`)
    assert.deepEqual(await taken(other), { error: WORDS.other })
    assert.ok(isRefusedPage(await taken(`view-source:${web.url}`)))
    // Its own page is open to it.
    assert.deepEqual(await taken(`${home}page.html`), { value: null })
  })

  await t.test('stores, and pages for passwords and keys', async () => {
    const refusals = await run(
      `const { refusalOfAddress } = ChromeUtils.importESModule('resource://custom/driving/closed.sys.mjs')
       return args[1].map(address => refusalOfAddress(WebExtensionPolicy.getByID(args[0]), Services.io.newURI(address)))`,
      ['https://chromewebstore.google.com/detail/x', 'https://chrome.google.com/webstore', 'https://addons.mozilla.org/firefox/', 'https://passwords.google.com/options', 'https://accounts.firefox.com/', 'https://addons.mozilla.org./', 'https://passwords.google.com./', 'https://example.com/', 'https://example.com./', 'data:text/html,x', 'about:certerror?e=x', 'about:neterror?e=x'],
    )
    assert.deepEqual(refusals, [WORDS.store, WORDS.store, WORDS.store, WORDS.store, WORDS.store, WORDS.store, WORDS.store, null, null, null, WORDS.target, null])
    // A page that the browser itself has opened for something secret. It stays closed when it sleeps, and when it has woken up.
    const [, tabId] = browser.tabs
    const seen = async () => {
      const { attached, title, url } = (await ask('targets')).find(one => one.tabId === tabId)
      return [title, url, attached, await ask('attach', { tabId })]
    }
    const closed = ['', '', false, { error: WORDS.target }]
    await run(`const { keepOut } = ChromeUtils.importESModule('resource://custom/driving/closed.sys.mjs'); window.letIn = keepOut(tabs()[1].linkedBrowser)`)
    assert.deepEqual(await seen(), closed)
    await run('await sleep(tabs()[1])')
    assert.deepEqual(await seen(), closed)
    await run('tabs()[1].linkedBrowser.reload(); await until(() => tabs()[1].linkedPanel && tabs()[1].label === "Page two" && !tabs()[1].hasAttribute("busy"))')
    assert.deepEqual(await seen(), closed)
    // So are its copies, from their first moment on, and one that comes back after it was closed.
    const isTaken = async tabId => (await ask('attach', { tabId })).error !== WORDS.target
    await run(`window.early = []; const { isOpen, refusalOf } = ChromeUtils.importESModule('resource://custom/driving/closed.sys.mjs')
      const { duplicateTab } = gBrowser; gBrowser.duplicateTab = function (...how) { const copy = duplicateTab.apply(this, how); early.push(refusalOf(WebExtensionPolicy.getByID(args[0]), copy.linkedBrowser)); return copy }`)
    const copy = await ask('api', 'tabs.duplicate', tabId)
    assert.deepEqual(await run('return window.early'), [WORDS.target])
    assert.equal(await isTaken(copy.id), false)
    await run('await until(() => gBrowser.selectedTab.label === "Page two" && !gBrowser.selectedTab.hasAttribute("busy")); await wait(300)')
    assert.equal(await isTaken(copy.id), false)
    await run('gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]; await wait(300)')
    const { tab: restored } = await ask('api', 'sessions.restore')
    await run('await until(() => gBrowser.selectedTab.label === "Page two" && !gBrowser.selectedTab.hasAttribute("busy"))')
    assert.equal(await isTaken(restored.id), false)
    await run('gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]')
    await run(`window.letIn()`)
    await attach(1)
    await detach(1)
  })

  await t.test('a website in a frame of another extension', async () => {
    const open = await run(`
      const { isOpen } = ChromeUtils.importESModule('resource://custom/driving/closed.sys.mjs')
      const policy = WebExtensionPolicy.getByID(args[0])
      const other = WebExtensionPolicy.getActiveExtensions().find(({ id, mozExtensionHostname: host }) => host && id !== args[0])
      const page = (owner, address) => ({ documentPrincipal: owner, documentURI: Services.io.newURI(address) })
      const site = page(Services.scriptSecurityManager.createContentPrincipalFromOrigin('https://example.com'), 'https://example.com/')
      const top = { currentWindowGlobal: site, parent: null, embedderElement: gBrowser.selectedBrowser }
      top.top = top
      const within = (parent, currentWindowGlobal) => ({ parent, currentWindowGlobal, top })
      const own = within(top, page(policy.extension.principal, policy.getURL('page.html')))
      const theirs = within(top, page(other.extension.principal, other.getURL('frame.html')))
      return [top, within(top, site), within(own, site), within(theirs, site), within(within(theirs, site), site)].map(one => isOpen(policy, one))`)
    assert.deepEqual(open, [true, true, true, false, false])
  })

  await t.test('a file for reading and a page that did not arrive can be taken, but nothing of it goes there', async () => {
    for (const address of [`${web.url}file.pdf`, await nobody()]) {
      const tabId = await open(address)
      assert.deepEqual(await ask('attach', { tabId }), { value: null })
      assert.equal(await run(`const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs'); const { browserId, browsingContext } = tabs().at(-1).linkedBrowser; return Session.of(browserId).inside(browsingContext)`), null)
      await ask('detach', { tabId })
    }
  })

  await t.test('a page that goes to such a place is let go', async () => {
    const [, tabId] = browser.tabs
    // That is before anything of it is there: this website does not answer.
    const slow = await slowSite(t)
    const LIST = 'extensions.webextensions.restrictedDomains'
    const before = await run(`const before = Services.prefs.getStringPref(args[1]); Services.prefs.setStringPref(args[1], before + ',localhost'); return before`, LIST)
    await attach(1)
    await run(`tabs()[1].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, slow.url.replace('127.0.0.1', 'localhost'))
    assert.deepEqual(await heard('target_closed'), [{ source: { tabId }, reason: 'target_closed' }])
    assert.equal(await run(`return tabs()[1].linkedBrowser.currentURI.spec`), `${web.url}two`)
    await run(`tabs()[1].linkedBrowser.stop(); Services.prefs.setStringPref(args[1], args[2]); await wait(100)`, LIST, before)
    await attach(1)
    await run(`tabs()[1].linkedBrowser.fixupAndLoadURIString('about:support', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`)
    assert.deepEqual(await heard('target_closed'), [{ source: { tabId }, reason: 'target_closed' }])
    await run(`await until(() => tabs()[1].linkedBrowser.currentURI.spec === 'about:support')`)
    assert.deepEqual(await ask('send', { tabId }, 'Page.enable'), { error: WORDS.browser })
    await run(`tabs()[1].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => tabs()[1].label === 'Page two')`, `${web.url}two`)
  })

  await t.test('pages in private windows', async () => {
    const tabId = await run(
      `const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
       const other = window.OpenBrowserWindow({ private: true })
       await until(() => other.gBrowser?.selectedTab && other.gBrowserInit?.delayedStartupFinished, 15000)
       window.other = other
       return ExtensionParent.apiManager.global.tabTracker.getId(other.gBrowser.selectedTab)`,
    )
    assert.deepEqual(await ask('attach', { tabId }), { error: `No tab with given id ${tabId}.` })
    assert.equal((await ask('targets')).some(one => one.tabId === tabId), false)
    await run(`window.other.close(); await until(() => window.other.closed); window.focus()`)
  })

  await t.test('the browser fills in nothing on a page that is used', async t => {
    // The engine says when it has looked at a form, also when it has nothing for it.
    await run(
      `const { LoginManagerParent } = ChromeUtils.importESModule('resource://gre/modules/LoginManagerParent.sys.mjs')
       window.forms = 0
       LoginManagerParent.setListenerForTests(name => name === 'FormProcessed' && window.forms++)
       const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo)
       login.init(args[1].slice(0, -1), '', null, 'maria', 'very secret', 'user', 'pass')
       await Services.logins.addLoginAsync(login)`,
      web.url,
    )
    const home = async () => {
      await browser.inPage('location.href = args[0]', web.url)
      await run(`await until(() => tabs()[0].label === 'Page one' && !tabs()[0].hasAttribute('busy'))`)
    }
    const looked = 'if (!(await until(() => window.forms))) throw new Error("Nobody has looked at the form")'
    const values = () => browser.inPage(`return [...document.querySelectorAll('input')].map(({ value }) => value)`)
    const goes = async () => {
      await run('window.forms = 0')
      await browser.inPage(`location.href = '/form'`)
      await run(looked)
      return values()
    }
    const letGo = async () => {
      await detach()
      await run(`await until(() => $('#driven-here').hidden, 7000)`)
    }
    const read = async expression => (await browser.send('Runtime.evaluate', { expression, returnByValue: true, userGesture: true })).result.value
    const HERE = `[...document.querySelectorAll('input')].map(({ value }) => value)`
    const THERE = `[...other.document.querySelectorAll('input')].map(({ value }) => value)`
    const [NOTHING, ALL] = [['', ''], ['maria', 'very secret']]

    await t.test('while it is used', async () => {
      assert.deepEqual(await goes(), ALL)
      await home()
      await attach()
      assert.deepEqual(await goes(), NOTHING)
    })

    await t.test('in a window that it opens', async () => {
      await run('window.forms = 0')
      await read(`other = open('/form', 'other'); 1`)
      await run(looked)
      assert.deepEqual(await read(THERE), NOTHING)
      // Nobody uses anything any more, but a script can still be there, in the one as in the other.
      await letGo()
      const other = `[...window.other.document.querySelectorAll('input')].map(({ value }) => value)`
      await run('window.forms = 0; gBrowser.selectedBrowser.reload()')
      await run(looked)
      assert.deepEqual(await browser.inPage(`return ${other}`), NOTHING)
      await run('gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]')
      // Two pages that nobody has used, and then somebody comes to the one that has opened the other.
      await home()
      await run('window.forms = 0')
      await run(`const context = gBrowser.selectedBrowser.browsingContext
        await context.currentWindowGlobal.getActor('MarionetteCommands').executeScript("document.notifyUserGestureActivation(); window.wrappedJSObject.eval(\\"other = open('/form', 'other')\\"); document.clearUserGestureActivation()", [], { sandboxName: 'system', newSandbox: true, timeout: 10_000, filename: 'test', line: 0 })`)
      await run(looked)
      assert.deepEqual(await browser.inPage(`return ${other}`), ALL)
      await attach()
      assert.deepEqual(await read(THERE), NOTHING)
      await run('gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]')
    })

    await t.test('what a script leaves behind gets nothing either', async () => {
      const LATER = 6500
      const FIELDS = '<form><input name="user"><input name="pass" type="password"></form>'
      const seen = () => browser.inPage(`return [document, ...[...document.querySelectorAll('iframe')].map(one => one.contentDocument)].flatMap(one => [...one.querySelectorAll('input')].map(({ value }) => value))`)
      const WAYS = {
        'a form in the page': `document.body.innerHTML = '${FIELDS}'`,
        'a frame with the page to sign in': `document.body.innerHTML = '<iframe src="/form"></iframe>'`,
        'a page that a script has made': `location.href = 'javascript:' + encodeURIComponent(JSON.stringify('<iframe src="/form"></iframe>'))`,
        'a page out of its memory': `location.href = URL.createObjectURL(new Blob(['<iframe src="' + location.origin + '/form"></iframe>'], { type: 'text/html' }))`,
      }
      await letGo()
      for (const [way, code] of Object.entries(WAYS)) {
        await attach()
        await home()
        await read(`setTimeout(() => { ${code} }, ${LATER}); 1`)
        await letGo()
        await run('window.forms = 0')
        await run(looked)
        await run('await wait(300)')
        assert.deepEqual([way, await seen()], [way, NOTHING])
      }
      // It opens a window and goes away itself.
      await attach()
      await home()
      await read(`other = open('/', 'other'); 1`)
      await run('gBrowser.selectedTab = tabs()[0]; await wait(300)')
      await letGo()
      await home()
      await run('window.forms = 0')
      await browser.inPage(`location.href = '/form'`)
      await run(looked)
      assert.deepEqual(await seen(), NOTHING)
      // That window could have left something in this page before it closes.
      await run('gBrowser.removeTab(tabs()[1]); await wait(300); window.forms = 0')
      await browser.inPage(`document.body.innerHTML = '${FIELDS}'`)
      await run(looked)
      assert.deepEqual(await seen(), NOTHING)
      // The next page is as any other, and the one before it is not when somebody goes back to it.
      await home()
      assert.deepEqual(await goes(), ALL)
      await attach()
      await home()
      await read('isOld = true')
      await letGo()
      assert.deepEqual(await goes(), ALL)
      await run('window.forms = 0; gBrowser.selectedBrowser.goBack(); await until(() => gBrowser.selectedTab.label === "Page one"); await wait(300)')
      assert.equal(await browser.inPage('return window.isOld'), true)
      await browser.inPage(`document.body.innerHTML = '${FIELDS}'`)
      await run(looked)
      assert.deepEqual(await seen(), NOTHING)
      await home()
      await attach()
    })

    await t.test('what was filled in before is taken out, and the page hears it', async () => {
      await letGo()
      await home()
      assert.deepEqual(await goes(), ALL)
      await browser.inPage(`window.eval("told = []; for (const type of ['input', 'change']) addEventListener(type, ({ target }) => told.push(type + ' ' + target.name + ' ' + target.value))")`)
      await attach()
      assert.deepEqual(await read(HERE), NOTHING)
      assert.deepEqual((await read('told')).filter(one => one.startsWith('input')), ['input user ', 'input pass '])
    })

    await t.test('and nothing is offered at its fields', async () => {
      await letGo()
      await browser.inPage(`location.href = '/search'`)
      await run(`const { FormHistory } = ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs')
        await FormHistory.update({ op: 'add', fieldname: 'q', value: 'my illness' })
        await until(() => tabs()[0].label === 'Search' && !tabs()[0].hasAttribute('busy')); gBrowser.selectedBrowser.focus()`)
      const popup = `const popup = document.getElementById('PopupAutoComplete'), isOpen = () => popup.state === 'open'`
      await browser.inPage(`document.querySelector('input').focus()`)
      assert.equal(await run(`${popup}; await key('KEY_ArrowDown'); return until(isOpen)`), true)
      // The list that is open goes away, and no other one comes.
      await attach()
      assert.equal(await run(`${popup}; return until(() => !isOpen())`), true)
      await browser.send('Input.insertText', { text: 'my' })
      assert.equal(await run(`${popup}; await wait(500); return isOpen()`), false)
      for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) for (const type of ['rawKeyDown', 'keyUp']) await browser.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 40 })
      assert.equal(await run(`${popup}; await wait(500); return isOpen()`), false)
      assert.deepEqual(await values(), ['my'])
      // Not even for the person: the extension could choose from what is open then.
      assert.equal(await run(`${popup}; await key('KEY_ArrowDown'); await wait(500); return isOpen()`), false)
    })

    await t.test('but not where the person has done something', async () => {
      await letGo()
      await home()
      assert.deepEqual(await goes(), ALL)
      await run('await press(tabs()[0].linkedBrowser)')
      await attach()
      assert.deepEqual(await read(HERE), ALL)
    })

    await t.test('and not what they have chosen where the extension was before', async () => {
      await goes()
      await read('1')
      await letGo()
      // As when somebody chooses it with the right mouse button. The press of the extension does not count any more.
      await run(`await gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('MarionetteCommands').executeScript("for (const [name, value] of [['user', 'maria'], ['pass', 'very secret']]) Object.assign(document.querySelector('[name=' + name + ']'), { value, autofillState: 'autofill' })", [], { sandboxName: 'system', newSandbox: true, timeout: 10_000, filename: 'test', line: 0 })`)
      await attach()
      assert.deepEqual(await read(HERE), ALL)
      await letGo()
      await home()
    })
  })

  await t.test('whoever takes the right away ends it', async () => {
    const [tabId] = browser.tabs
    await attach()
    await run(`const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs'); await ExtensionPermissions.remove(args[0], { permissions: ['debugger'], origins: [], data_collection: [] }, extension())`)
    assert.deepEqual(await heard('canceled_by_user'), [{ source: { tabId }, reason: 'canceled_by_user' }])
  })

  assert.deepEqual(await complaints(browser), [])
})

test('what the person says while an extension waits for a page', { skip, timeout: 120_000 }, async t => {
  const browser = await driver(t)
  const { ask, heard, run, start, tabs } = browser
  const [, tabId] = tabs
  const slow = await slowSite(t)
  await run(`tabs()[1].linkedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`, slow.url)
  await slow.asked()
  slow.answer()
  await run('await until(() => tabs()[1].label === "Late" && !tabs()[1].hasAttribute("busy")); await wait(300)')
  /** The extension takes a page that sleeps. Meanwhile something happens, and only then its website answers. */
  const meanwhile = async work => {
    await run('await until(() => tabs()[1].label === "Late" && !tabs()[1].hasAttribute("busy")); await sleep(tabs()[1])')
    const answer = await start('attach', { tabId })
    await slow.asked()
    await work()
    slow.answer()
    return answer()
  }
  const isUsed = () => run(`const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs'); return [Boolean(Session.of(tabs()[1].linkedBrowser.browserId)), Drivers.pagesOf(args[0]).length]`)

  await t.test('without anything it gets it', async () => {
    assert.deepEqual(await meanwhile(() => {}), { value: null })
    assert.deepEqual(await isUsed(), [true, 1])
    await ask('detach', { tabId })
  })

  await t.test('the stop', async () => {
    assert.deepEqual(await meanwhile(() => run(`await press('#driven-here .driven-stop')`)), { error: STOPPED })
    assert.deepEqual(await isUsed(), [false, 0])
    assert.deepEqual(await ask('attach', { tabId: tabs[0] }), { error: STOPPED })
    await run('Drivers.touch(args[0])')
    await heard()
  })

  const PERMISSION = `const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs'); const right = { permissions: ['debugger'], origins: [], data_collection: [] };`
  await t.test('it takes the right away', async () => {
    assert.deepEqual(await meanwhile(() => run(`${PERMISSION} await ExtensionPermissions.remove(args[0], right, extension())`)), { error: NOT_ALLOWED })
    assert.deepEqual(await isUsed(), [false, 0])
    await run(`${PERMISSION} await ExtensionPermissions.add(args[0], right, extension())`)
  })

  await t.test('it closes the page', async () => {
    assert.deepEqual(await meanwhile(() => run('gBrowser.removeTab(tabs()[1])')), { error: `No tab with given id ${tabId}.` })
  })

  assert.deepEqual(await complaints(browser), [])
})

test('an extension that was here before asks, and after a no only when the person has turned to it', { skip, timeout: 120_000 }, async t => {
  const browser = await driver(t, { isAllowed: false })
  const { ask, run, start, tabs } = browser
  const [tabId] = tabs
  const isAsking = () => run(`await wait(300); return Boolean($('#addon-webext-permissions-notification')?.checkVisibility())`)
  const question = `await until(() => $('#addon-webext-permissions-notification')?.checkVisibility()); await wait(300); const about = $('#addon-webext-permissions-notification')`

  await t.test('no is no', async () => {
    const answer = await start('attach', { tabId })
    const said = await run(`${question}; const said = about.textContent.replace(/\\s+/g, ' '); about.secondaryButton.click(); return said`)
    assert.match(said, /May Driver use pages in your place\?/)
    assert.match(said, /Use pages in your place, also where you are signed in/)
    assert.match(said, /See and change everything on every page/)
    assert.match(said, /A page can trick it\./)
    assert.deepEqual(await answer(), { error: NOT_ALLOWED })
    assert.equal(await run(`return $('#driven-here').hidden`), true)
    for (let time = 0; time < 3; time++) assert.deepEqual(await ask('attach', { tabId }), { error: STOPPED })
    assert.equal(await isAsking(), false)
    await run('Drivers.touch(args[0])')
  })

  await t.test('whoever is writing goes on writing', async () => {
    await browser.inPage(`document.body.innerHTML = '<input>'; document.querySelector('input').focus()`)
    await run('gBrowser.selectedBrowser.focus(); await type("Hello ")')
    const answer = await start('attach', { tabId })
    await run(`${question}; await type('my friend ')`)
    assert.equal(await browser.inPage(`return document.querySelector('input').value`), 'Hello my friend ')
    assert.equal(await isAsking(), true)
    await run(`${question}; about.secondaryButton.click()`)
    await answer()
    await run('Drivers.touch(args[0])')
  })

  await t.test('it stays when the page behind it goes on', async () => {
    const answer = await start('attach', { tabId })
    await run(question)
    for (const [address, label] of [['two', 'Page two'], ['', 'Page one']]) {
      await run(`gBrowser.selectedBrowser.fixupAndLoadURIString(args[1], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === args[2] && !gBrowser.selectedTab.hasAttribute('busy'))`, browser.web.url + address, label)
      assert.equal(await isAsking(), true)
    }
    await run(`${question}; about.secondaryButton.click()`)
    assert.deepEqual(await answer(), { error: NOT_ALLOWED })
    await run('Drivers.touch(args[0])')
  })

  await t.test('a question whose window or page has gone was not answered', async () => {
    const inOther = `const about = () => window.other.document.getElementById('addon-webext-permissions-notification')`
    await run(`const other = OpenBrowserWindow(); await until(() => other.gBrowserInit?.delayedStartupFinished, 15000); other.focus(); await wait(300); window.other = other`)
    const first = await start('attach', { tabId })
    await run(`${inOther}; if (!(await until(() => about()?.checkVisibility()))) throw new Error('No question'); window.other.close(); await until(() => window.other.closed); window.focus(); await wait(300)`)
    assert.deepEqual(await first(), { error: NOT_ALLOWED })
    await run('gBrowser.selectedTab = gBrowser.addTrustedTab("about:blank"); await wait(200)')
    const second = await start('attach', { tabId })
    await run(`${question}; gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]`)
    assert.deepEqual(await second(), { error: NOT_ALLOWED })
  })

  await t.test('yes counts from then on', async () => {
    // Two pages at the same time are one question.
    const answers = [await start('attach', { tabId }), await start('attach', { tabId: tabs[1] })]
    await run(`${question}; about.button.click()`)
    for (const answer of answers) assert.deepEqual(await answer(), { value: null })
    for (const one of tabs.slice(0, 2)) await ask('detach', { tabId: one })
    assert.deepEqual(await ask('attach', { tabId }), { value: null })
  })

  assert.deepEqual(await complaints(browser), [])
})
