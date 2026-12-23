// The right button of the mouse: whether each line of our lists does what it says. Without a real window, because
// then what is copied stays in the browser and does not replace what a person at this computer has copied.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><rect width="360" height="200" fill="#0ea5e9"/></svg>'
const page = (title, body) => `<!doctype html><html lang="en"><title>Page ${title}</title><style>body{padding:30px;font:18px Arial}</style><h1>Hello</h1>${body}`
const PAGES = {
  '/': page(
    'one',
    `<p id="words">The weather is very nice today and we are going to the beach.</p><p><a id="link" href="/other">Another page</a></p>
     <p><img id="picture" src="/sea.svg" alt="Sea"></p><p><a id="mail" href="mailto:someone@example.com?subject=Hi">Write</a></p>`,
  ),
  '/other': page('other', ''),
  '/sea.svg': { type: 'image/svg+xml', body: PICTURE },
  '/login': page('login', `<form action="/in"><p><input id="user" name="user" autocomplete="username"><p><input id="pass" name="pass" type="password" autocomplete="current-password"></form>`),
  '/write': page('write', `<textarea id="area" lang="en-US" rows="5" cols="50">hello wrld</textarea>`),
}

const HELP = `
  const [base, places, clicker] = args
  const at = selector => { const { left, top } = box(gBrowser.selectedBrowser), r = places[selector]; return [left + r[0] + r[2] / 2, top + r[1] + r[3] / 2] }
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const right = async target => { await press(target, { button: 2 }); await until(list); await wait(200) }
  const lines = () => [...list().querySelectorAll('.click-tile, .click-line')]
  const names = () => lines().map(line => line.label)
  const pick = async name => {
    const line = lines().find(one => one.label === name)
    if (!line) throw new Error('No line ' + name + ' in ' + names().join(', '))
    list().activateItem(line)
    await wait(500)
  }
  const copied = () => {
    const parcel = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable), found = {}
    parcel.init(null)
    parcel.addDataFlavor('text/plain')
    Services.clipboard.getData(parcel, Ci.nsIClipboard.kGlobalClipboard, window.browsingContext.currentWindowContext)
    parcel.getTransferData('text/plain', found)
    return found.value.QueryInterface(Ci.nsISupportsString).data
  }
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const now = () => gBrowser.currentURI.spec.replace(base, '/')
  const arrived = address => until(() => now() === address)
`

test('the right button of the mouse', { timeout: 200_000 }, async t => {
  const browser = await trial(t, {
    visible: false,
    pages: PAGES,
    settings: { 'layout.spellcheckDefault': 2, 'spellchecker.dictionary': 'en-US', 'network.proxy.allow_hijacking_localhost': true },
  })
  const base = browser.web.url
  await browser.hands(`for (const tab of tabs().slice(1)) gBrowser.removeTab(tab, { animate: false })`)

  const step = (name, code, wanted, { at = '/', select } = {}) =>
    t.test(name, async () => {
      await browser.goto(base + at.slice(1))
      if (select) await browser.page(`getSelection().selectAllChildren(document.querySelector(${JSON.stringify(select)}))`)
      const places = {}
      for (const [, selector] of code.matchAll(/at\('([^']+)'\)/g)) {
        places[selector] = JSON.parse(await browser.page(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify([r.left, r.top, r.width, r.height])`))
      }
      try {
        assert.deepEqual(await browser.hands(HELP + code, base, places, path.join(root, 'tests', 'lib', 'clicker')), wanted)
      } finally {
        await browser.hands(
          `for (const open of all('menupopup')) if (open.state === 'open') open.hidePopup()
           for (const tab of tabs().slice(1)) gBrowser.removeTab(tab, { animate: false })
           for (const close of all('.glass-window .glass-close')) close.click()
           await wait(100)`,
        )
      }
    })

  await step('a link as a window over the page', `await right(at('#link')); await pick('As a window'); await arrived('/other'); return [tabs().length, now(), shape(gBrowser.selectedTab)]`, [2, '/other', 'window'])
  await step('a link beside the page', `await right(at('#link')); await pick('Beside'); await arrived('/other'); return [tabs().length, now(), shape(gBrowser.selectedTab)]`, [2, '/other', 'right'])
  await step('a link as a new page', `await right(at('#link')); await pick('New page'); const other = () => tabs()[1]?.linkedBrowser.currentURI.spec.replace(base, '/'); await until(() => other() === '/other'); return [tabs().length, other()]`, [2, '/other'])
  await step(
    'a link into the favourites',
    `await right(at('#link')); await pick('Add to favourites'); const words = said()
     const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
     return [words, (await PlacesUtils.bookmarks.fetch({ url: base + 'other' }))?.title]`,
    ['Added to favourites', 'Another page'],
  )
  await step('the address of a link', `await right(at('#link')); await pick('Copy the address'); return [copied() === base + 'other', said()]`, [true, 'The address was copied'])
  await step('an email link', `await right(at('#mail')); const head = list().querySelector('.click-head strong').textContent, seen = names(); await pick('Copy'); return [head, seen, copied()]`, ['someone@example.com', ['Write an email', 'Copy'], 'someone@example.com'])
  await step(
    'a picture larger, as a window',
    `await right(at('#picture')); const note = () => list().querySelector('.click-head small')?.textContent; await until(() => /×/.test(note())); const size = note(); await pick('Larger'); await arrived('/sea.svg'); return [size, now(), shape(gBrowser.selectedTab)]`,
    ['360 × 200', '/sea.svg', 'window'],
  )
  await step('selected words are copied', `await right(at('#words')); const seen = names().slice(0, 4); await pick('Copy'); return [seen, copied(), said()]`, [['Copy', 'Search', 'Read aloud', 'Translate'], 'The weather is very nice today and we are going to the beach.', 'Copied'], { select: '#words' })
  await step('selected words are searched', `await right(at('#words')); await pick('Search'); await wait(300); return tabs().length`, 2, { select: '#words' })
  await step(
    'selected words are translated in a window of ours',
    `await right(at('#words')); await pick('Translate'); const win = $('#translation'), answer = win.querySelector('.translation-answer')
     const done = await until(() => !/wait/i.test(answer.textContent) && !win.querySelector('.translation-actions button').disabled, 60000)
     return [Boolean(done), answer.textContent.length > 10, win.querySelector('select').value]`,
    [true, true, 'en'],
    { select: '#words' },
  )
  await step(
    'a word written wrong is put right',
    `const { left, top } = box(gBrowser.selectedBrowser), r = (at('#area'), places['#area']), word = [left + r[0] + 60, top + r[1] + 14]
     await press(word); await wait(900); await right(word)
     const head = list().querySelector('.click-head')?.textContent, seen = names(), first = list().querySelector('[data-part=spelling] .click-tile')
     if (first) list().activateItem(first)
     return [head, Boolean(first), seen.includes('Paste')]`,
    ['Did you mean this?', true, true],
    { at: '/write' },
  )
  await step(
    'a saved password from the list',
    `const Login = new Components.Constructor('@mozilla.org/login-manager/loginInfo;1', Ci.nsILoginInfo, 'init'), site = base.slice(0, -1)
     for (const name of ['maria', 'nikos']) await Services.logins.addLoginAsync(new Login(site, site, null, name, 'secret-' + name, 'user', 'pass'))
     await right(at('#pass')); await until(() => names().some(name => /nikos/.test(name))); const seen = names(); await pick('Sign in as nikos'); await wait(300)
     return ['Sign in as maria', 'Sign in as nikos', 'Show the password'].map(name => seen.includes(name))`,
    [true, true, true],
    { at: '/login' },
  )
  await step(
    'an extension adds its line',
    `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'), folder = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
     folder.initWithPath(clicker); await AddonManager.installTemporaryAddon(folder); await wait(1200)
     const { right: x, bottom: y } = box(gBrowser.selectedBrowser); await right([x - 200, y - 120])
     const open = list(), seen = [...open.children].filter(line => !line.hidden && !line.hasAttribute('taken')).map(line => line.label || line.localName)
     open.activateItem([...open.children].find(line => line.label === 'Clicker works here')); await wait(700)
     return [seen.slice(-2), tabs().at(-1).linkedBrowser.currentURI.spec]`,
    [['Clicker works here', 'More'], 'about:blank#one'],
  )
  await step(
    'in easy mode there is nothing behind a last line',
    `Services.prefs.setBoolPref('custom.easy', true); await wait(300); const { right: x, bottom: y } = box(gBrowser.selectedBrowser); await right([x - 200, y - 120])
     const more = list().querySelector('.click-more').checkVisibility(), seen = names(); Services.prefs.clearUserPref('custom.easy'); return [more, seen.includes('Back')]`,
    [false, true],
  )
  await step(
    'the list of a page in the list',
    `gBrowser.addTrustedTab(base + 'two'); gBrowser.addTrustedTab(base + 'three'); await wait(700)
     await right(tabs()[1]); const seen = names().slice(0, 3); await pick('Left'); const left = shape(tabs()[1])
     await right(tabs()[1]); await pick('Whole space'); const full = shape(tabs()[1])
     await right(tabs()[1]); await pick('Close all the others'); await wait(400)
     return [seen, left, full, tabs().map(tab => tab.label)]`,
    [['As a window', 'Left', 'Right'], 'left', 'full', ['Page two']],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
