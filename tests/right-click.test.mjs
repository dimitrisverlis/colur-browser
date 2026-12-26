// The right button of the mouse on a page: whether each line of our lists does what it says.
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { rightButton } from './lib/right-click.mjs'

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

test('the right button of the mouse on a page', { timeout: 150_000 }, async t => {
  const settings = { 'layout.spellcheckDefault': 2, 'spellchecker.dictionary': 'en-US', 'network.proxy.allow_hijacking_localhost': true }
  const { step, end } = await rightButton(t, { pages: PAGES, settings, more: [path.join(root, 'tests', 'lib', 'clicker')] })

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
    'the list goes away together with its page',
    `gBrowser.selectedTab = gBrowser.addTrustedTab(base + 'other'); await loaded(); const { right: x, bottom: y } = box(gBrowser.selectedBrowser); await right([x - 200, y - 120])
     const open = Boolean(list()); gBrowser.removeTab(gBrowser.selectedTab); await wait(300); return [open, Boolean(list())]`,
    [true, false],
  )
  await step(
    'in easy mode there is nothing behind a last line',
    `Services.prefs.setBoolPref('custom.easy', true); await wait(300); const { right: x, bottom: y } = box(gBrowser.selectedBrowser); await right([x - 200, y - 120])
     const more = list().querySelector('.click-more').checkVisibility(), seen = names(); Services.prefs.clearUserPref('custom.easy'); return [more, seen.includes('Back')]`,
    [false, true],
  )
  await end()
})

// The engine itself has to be another one for this (patches/spelling.patch), so the quick build cannot do it.
const skip = (process.env.BUILD ?? 'release') === 'quick' && 'only a compiled engine checks every page in all chosen languages'

test('whoever writes in two languages has both checked, whatever language a page says it has', { skip, timeout: 60_000 }, async t => {
  const field = (title, lines) => page(title, `<textarea id="area" rows="8" cols="50" spellcheck="true">${lines}</textarea>`)
  const { step, end } = await rightButton(t, { pages: { '/greek': field('greek', 'καλιμέρα'), '/right': field('right', 'θάλασσα'), '/english': field('english', 'houze') }, settings: { 'layout.spellcheckDefault': 2, 'spellchecker.dictionary': 'el,en-US' } })
  const seen = `const { left, top } = box(gBrowser.selectedBrowser), r = (at('#area'), places['#area']), word = [left + r[0] + 25, top + r[1] + 14]
    await press(word); await wait(900); await right(word); return [...list().querySelectorAll('[data-part=spelling] .click-tile')].map(line => line.label)`
  await step('a Greek word that is written wrong, on an English page', `const found = await (async () => { ${seen} })(); return found.includes('καλημέρα')`, true, { at: '/greek' })
  await step('a Greek word that is right', seen, [], { at: '/right' })
  await step('an English word that is written wrong', `const found = await (async () => { ${seen} })(); return found.includes('house')`, true, { at: '/english' })
  await end()
})
