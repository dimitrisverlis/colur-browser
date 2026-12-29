// Every setting: it changes with one press, it shows what it is, and it can be taken back.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** These need the internet, another program or a restart, depend on this computer, or only open something. */
const ELSEWHERE = ['homePicture', 'adverts', 'savedDetails', 'downloadFolder', 'language', 'forget', 'siteData', 'engine', 'certificates', 'ownLook', 'basics', 'homeArrange', 'startOver', 'copies', 'source', 'usualBrowser', 'withWindows', 'alwaysTranslate', 'neverTranslate', 'voice', 'vaultBegin', 'vaultLock', 'vaultHello', 'vaultKeys', 'vaultWhich', 'vaultCopies', 'vaultExport', 'vaultBeside', 'vaultBegins', 'vaultSsh', 'vaultGit', 'vaultCloud', 'vaultBring', 'vaultPassword', 'vaultSheet', 'vaultFile', 'vaultEnd']
/** What somebody writes into the fields. */
const WRITTEN = { startPage: 'www.start.test/page', dnsOwn: 'https://dns.test/query', proxyServer: 'proxy.test:8080', proxySocks: 'socks.test:1080', proxyFile: 'http://proxy.test/proxy.pac', proxyNot: 'localhost, .home.test' }

const HELP = `
  const until = async test => { for (let n = 0; n < 60; n++) { const value = await test(); if (value) return value; await wait(50) } return false }
  /** With everything in it, also what few people need. */
  const section = async id => { $('.set-nav [data-section="' + id + '"]').click(); await wait(120); const more = $('.set-pane > .set-rarer'); if (more?.ariaExpanded === 'false') { more.click(); await wait(60) } }
  const row = id => $('.set-pane [data-setting="' + id + '"]')
  const within = (one, what) => [...one.querySelectorAll(what)]
  /** What a row says about itself. */
  const state = id => {
    const one = row(id)
    if (one.role === 'switch') return one.ariaChecked
    if (one.querySelector('[role="checkbox"]')) return within(one, '[aria-checked="true"]').map(({ dataset }) => dataset.value).join(' ') || 'none'
    if (one.querySelector('.set-several')) return within(one, '.set-one').map(({ textContent }) => textContent).join(', ')
    if (one.querySelector('input')) return one.querySelector('input').value || 'empty'
    return one.querySelector('[role="radio"][aria-checked="true"]')?.dataset.value ?? one.querySelector('output')?.value ?? one.querySelector('.set-list > span')?.textContent
  }
  const use = async (id, words) => {
    const one = row(id)
    const field = one.querySelector('input')
    if (one.role === 'switch') one.click()
    else if (field) { field.value = words; field.dispatchEvent(new Event('change')) }
    else if (one.querySelector('.set-list')) {
      one.scrollIntoView({ block: 'center' }); await press(one.querySelector('.set-list')); const open = await until(() => list())
      open.activateItem([...open.querySelectorAll('menuitem')].find(line => !line.hasAttribute('lit')))
    } else (one.querySelector('[role="radio"]:not([aria-checked="true"])') ?? one.querySelector('.set-one .glass-control:last-child') ?? within(one, '[role="checkbox"]').at(-1) ?? one.querySelector('.set-steps button:last-child')).click()
  }
`

test('settings', { timeout: 300_000 }, async t => {
  const browser = await trial(t)
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const all = await run(`
    openPreferences(); await wait(500)
    const found = []
    for (const id of all('.set-nav [data-section]').map(one => one.dataset.section)) {
      if (id === 'overview') continue
      await section(id)
      for (const one of all('.set-pane [data-setting]')) found.push([id, one.dataset.setting, one.querySelector('strong').textContent])
    }
    return found`)
  assert.ok(all.length > 70, `only ${all.length} settings`)

  await t.test('every one of them has its words in both languages, and no two have the same name', async () => {
    const seen = await run(`
      const { SETTINGS } = await import('chrome://custom/content/setting-list.mjs')
      const shapeOf = one => (one && typeof one === 'object' ? Object.keys(one).sort().map(name => name + ':' + shapeOf(one[name])).join() : typeof one)
      const wrong = [], names = { el: [], en: [] }
      for (const file of ['look', 'start', 'pages', 'safety', 'passwords', 'downloads', 'sites', 'language', 'help', 'advanced']) {
        const { settings, words } = await import('chrome://custom/content/setting-' + file + '.mjs')
        for (const id of new Set([...Object.keys(settings), ...Object.keys(words.el), ...Object.keys(words.en)])) {
          if (!settings[id] || shapeOf(words.el[id]) !== shapeOf(words.en[id])) wrong.push(id + ': ' + shapeOf(words.el[id]) + ' and ' + shapeOf(words.en[id]))
          for (const language of ['el', 'en']) names[language].push(words[language][id]?.title)
        }
      }
      return { wrong, twice: Object.values(names).map(all => all.filter((name, at) => all.indexOf(name) !== at)), without: Object.values(SETTINGS).filter(one => !one.icon || !one.section).map(({ id }) => id) }`)
    assert.deepEqual(seen, { wrong: [], twice: [[], []], without: [] })
  })

  for (const [section, id, name] of all.filter(([, id]) => !ELSEWHERE.includes(id))) {
    await t.test(name, async () => {
      const seen = await run(
        `const [where, id, name] = args
         await section(where)
         const before = await until(() => state(id))
         await use(id, args[3])
         const after = await until(() => state(id) !== before && state(id))
         await section('overview')
         const undo = await until(() => all('.set-pane .set-row').find(one => one.querySelector('strong')?.textContent === name && one.querySelector('.glass-button')?.textContent === 'Undo'))
         undo?.querySelector('.glass-button').click()
         await wait(250)
         await section(where)
         const back = await until(() => state(id) === before && state(id))
         return { changed: Boolean(after) && after !== before, undo: Boolean(undo), back: back === before }`,
        section,
        id,
        name,
        WRITTEN[id] ?? '',
      )
      assert.deepEqual(seen, { changed: true, undo: true, back: true })
    })
  }

  await t.test('the search finds a setting by another word for it', async () => {
    const seen = await run(`const search = $('.set-nav input'); search.value = 'xylophone'; search.dispatchEvent(new Event('input')); await wait(150); const none = Boolean($('.set-pane .glass-empty')); search.value = 'banner'; search.dispatchEvent(new Event('input')); await wait(150); return [none, all('.set-pane [data-setting]').map(one => one.dataset.setting)]`)
    assert.deepEqual(seen, [true, ['cookies']])
  })

  await t.test('and also what has a window or a section of its own', async () => {
    const seen = await run(
      `await section('overview'); const field = $('.set-nav input'), found = []
       for (const words of ['shortcuts', 'iphone', 'plugins']) { field.value = words; field.dispatchEvent(new Event('input')); await wait(150); found.push(all('.set-pane .set-row strong').map(one => one.textContent)) }
       field.value = 'shortcuts'; field.dispatchEvent(new Event('input')); await wait(150); $('.set-pane .set-row button').click(); await wait(300); found.push($('.set-pane .set-title').textContent); return found`,
    )
    // What has a window of its own can also be off altogether, so that has a switch besides the way to it.
    assert.deepEqual(seen, [['Keys'], ['Phone', 'Phone'], ['Extensions'], 'Keys'])
  })

  await t.test('a change that does not work out puts the switch back and says so', async () => {
    const seen = await run(`
      Services.io.offline = true
      await section('safety')
      const adverts = row('adverts')
      adverts.click()
      const said = await until(() => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent)
      await wait(100)
      Services.io.offline = false
      return { said, on: adverts.ariaChecked, busy: adverts.hasAttribute('busy') }`)
    assert.deepEqual(seen, { said: 'uBlock Origin could not be fetched. Try again from the settings.', on: 'false', busy: false })
  })

  await t.test('it says of what the browser is made, and under which licence', async () => {
    const seen = await run(`await section('help'); const one = row('source'); return [one.querySelector('.set-hint').textContent.includes('MPL 2.0'), within(one, 'button').map(button => button.textContent)]`)
    assert.deepEqual(seen, [true, ['The code', 'The licences']])
  })

  // As in a test, so also where an office looks after the new versions (update.test.mjs has one that comes by itself).
  await t.test('where new versions do not come by themselves it says where they are', async () => {
    const seen = await run(
      `const { AppMenuNotifications: notes } = ChromeUtils.importESModule('resource://gre/modules/AppMenuNotifications.sys.mjs')
       const says = async id => { notes.showNotification(id, { callback() {} }, { callback() {} }); await wait(200); const isThere = document.documentElement.hasAttribute('update'); notes.removeNotification(id); return isThere }
       const said = [await says('update-manual'), await says('update-restart')]
       const page = Services.prefs.getStringPref('app.update.url.manual')
       Services.prefs.setStringPref('app.update.url.manual', args[0])
       await section('help')
       const words = $('.update-state p').firstChild.data, count = gBrowser.tabs.length
       $('.update-state button').click()
       const opened = await until(() => gBrowser.tabs.length > count && gBrowser.selectedTab.linkedBrowser.currentURI.spec === args[0])
       Services.prefs.clearUserPref('app.update.url.manual')
       gBrowser.removeTab(gBrowser.selectedTab); openPreferences(); await wait(300)
       return { said, page: /^https:\\/\\/github\\.com\\/[\\w.-]+\\/[\\w.-]+\\/releases\\/latest$/.test(page), words, opened }`,
      `${browser.web.url}two`,
    )
    assert.deepEqual(seen, { said: [true, true], page: true, words: 'On this computer new versions do not come by themselves. You find them on our page.', opened: true })
  })

  await t.test('a double click clears nothing', async () => {
    const seen = await run(`
      await section('safety')
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      row('forget').querySelector('button').click(); const card = await until(() => $('#clear')); await wait(200); const place = card.querySelector('.people-foot .set-actions')
      place.scrollIntoView(); await wait(100)
      const at = middle(place.querySelector('button'))
      for (const clickCount of [1, 2]) for (const type of ['mousedown', 'mouseup']) mouse(type, at, { clickCount })
      await wait(300)
      const names = [...place.querySelectorAll('button')].map(one => one.textContent), kept = await PlacesUtils.history.hasVisits(gBrowser.currentURI.spec)
      await wait(500)
      const ready = !place.querySelector('.danger').disabled
      place.querySelector('button').click()
      const back = place.querySelector('button').textContent, still = document.activeElement === place.querySelector('button'); card.querySelector('.glass-close').click(); return { names, kept, ready, back, still }`)
    assert.deepEqual(seen, { names: ['No', 'Yes, clear it'], kept: true, ready: true, back: 'Clear', still: true })
  })

  await t.test('passwords go away, and every one of them comes back', async () => {
    const seen = await run(`
      const make = (site, name) => { const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); login.init(site, site, null, name, 'secret', '', ''); return login }
      await Services.logins.addLogins([make('https://one.example', 'maria'), make('https://two.example', 'nikos')])
      await section('passwords')
      const rows = () => all('.set-pane .glass-row'), count = async () => (await Services.logins.getAllLogins()).length
      await until(() => rows().length === 2)
      const bin = one => one.querySelector('.glass-actions button:last-child').click()
      bin(rows()[0]); await wait(150); bin(rows()[1]); await wait(150)
      const gone = await count()
      const undo = one => one.querySelector('.glass-button').click()
      undo(rows()[0]); await wait(200); const one = await count()
      undo(rows()[1]); await wait(200)
      const end = { gone, one, all: await count(), names: rows().map(one => one.querySelector('.glass-title').textContent) }
      for (const login of await Services.logins.getAllLogins()) await Services.logins.removeLoginAsync(login)
      return end`)
    assert.deepEqual(seen, { gone: 0, one: 1, all: 2, names: ['one.example', 'two.example'] })
  })

  await t.test('answers from private windows do not stand among the others', async () => {
    const seen = await run(`
      const { scriptSecurityManager: made, perms } = Services
      const page = attributes => made.createContentPrincipalFromOrigin('https://map.example' + attributes)
      perms.addFromPrincipal(page('^privateBrowsingId=1'), 'geo', perms.ALLOW_ACTION, perms.EXPIRE_SESSION)
      await section('sites'); const before = all('.set-pane .glass-row').length
      perms.addFromPrincipal(page(''), 'geo', perms.ALLOW_ACTION, perms.EXPIRE_SESSION); await wait(200)
      const names = all('.set-pane .glass-row .glass-title').map(one => one.textContent)
      perms.removeAll()
      return { before, names }`)
    assert.deepEqual(seen, { before: 0, names: ['map.example'] })
  })

  await t.test('an «always» can be taken back, for programs and for files', async () => {
    const seen = await run(`
      const { perms, scriptSecurityManager: made } = Services
      const handlers = Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
      const lines = () => all('.set-pane .glass-row').map(one => [one.querySelector('.glass-title').textContent, one.querySelector('.glass-note').textContent])
      perms.addFromPrincipal(made.createContentPrincipalFromOrigin('https://meet.example'), 'open-protocol-handler^mailto', perms.ALLOW_ACTION)
      await section('sites'); const sites = lines(); all('.set-pane .glass-row .glass-button')[0].click(); await wait(200); const noSites = lines().length
      const kind = Cc['@mozilla.org/mime;1'].getService(Ci.nsIMIMEService).getFromTypeAndExtension('application/zip', 'zip')
      kind.alwaysAskBeforeHandling = false; kind.preferredAction = Ci.nsIHandlerInfo.saveToDisk; handlers.store(kind)
      await section('downloads'); const files = lines(); all('.set-pane .glass-row .glass-button')[0].click(); await wait(200)
      return { site: sites[0]?.[0], says: /^Opening .+: allowed$/.test(sites[0]?.[1]), noSites, files, noFiles: lines().length, known: handlers.exists(kind) }`)
    assert.deepEqual(seen, { site: 'meet.example', says: true, noSites: 0, files: [['Files .zip', 'They are saved']], noFiles: 0, known: false })
  })

  await t.test('so can the one for email addresses, and until somebody says it they are asked', async () => {
    const seen = await run(`
      const handlers = Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
      const mail = () => Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService).getProtocolHandlerInfo('mailto')
      for (let n = 0; n < 200 && !Services.prefs.getBoolPref('custom.mail.asked', false); n++) await wait(50)
      const lines = () => all('.set-pane .glass-row').map(one => one.querySelector('.glass-title').textContent)
      const first = mail(), asks = first.alwaysAskBeforeHandling
      first.alwaysAskBeforeHandling = false; handlers.store(first)
      await section('downloads'); const kept = lines(); all('.set-pane .glass-row .glass-button')[0].click(); await wait(200)
      return { asks, kept, left: lines(), asksAgain: mail().alwaysAskBeforeHandling }`)
    assert.deepEqual(seen, { asks: true, kept: ['Email addresses'], left: [], asksAgain: true })
  })

  await t.test('reports of a time when somebody did not want them stay here for good', async () => {
    const seen = await run(`
      const { CrashSubmit } = ChromeUtils.importESModule('resource://gre/modules/CrashSubmit.sys.mjs')
      const { SETTINGS } = await import('chrome://custom/content/setting-list.mjs')
      const { pendingIDs, ignore } = CrashSubmit, left = []
      Object.assign(CrashSubmit, { pendingIDs: async since => (since instanceof Date ? ['old-one'] : []), ignore: async id => left.push(id) })
      Services.prefs.setBoolPref('custom.crashes.asked', false); await SETTINGS.crashReports.write(false); await SETTINGS.crashReports.write(true); const inGuide = left.length
      Services.prefs.setBoolPref('custom.crashes.asked', true); await SETTINGS.crashReports.write(true); const again = left.length
      await SETTINGS.crashReports.write(false); await SETTINGS.crashReports.write(true)
      Object.assign(CrashSubmit, { pendingIDs, ignore })
      return { inGuide, again, left, isOn: SETTINGS.crashReports.read() }`)
    assert.deepEqual(seen, { inGuide: 0, again: 0, left: ['old-one'], isOn: true })
  })

  await t.test('the keyboard stays in the window when what it was on goes away', async () => {
    const seen = await run(`
      await section('overview')
      const change = [...all('.set-pane .glass-button')].find(one => one.textContent === 'Change')
      change.focus(); change.click(); await wait(200)
      const inside = $('#settings').contains(document.activeElement)
      await key('VK_ESCAPE'); await wait(200)
      return { inside, closed: !$('#settings') }`)
    assert.deepEqual(seen, { inside: true, closed: true })
  })

  await t.test('in a narrow window every setting can still be read', async () => {
    const seen = await run(`
      window.resizeTo(500, 860); await wait(500)
      openPreferences(); await wait(400); await section('safety')
      const rows = all('.set-pane .set-row').filter(one => one.checkVisibility())
      const narrow = rows.filter(one => one.querySelector('.set-words').getBoundingClientRect().width < 90).length
      const nav = Math.round($('.set-nav').getBoundingClientRect().width), hint = $('.set-nav [data-section="safety"]').title
      window.resizeTo(1320, 860); await wait(300)
      return { narrow, nav, hint }`)
    assert.deepEqual(seen, { narrow: 0, nav: 68, hint: 'Safety and privacy' })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
