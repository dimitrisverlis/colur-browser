// Somebody's own styles for the window, and an arrangement in a file: nothing asks for anything on the internet, nothing in a file tells about a
// person, and whatever has changed the whole look goes back by itself when nobody says that it may stay.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const FINE = [
  'a { color: red }',
  ':root { --x: 1 }',
  'a { background: url("data:image/png;base64,AAAA") }',
  '/* url(http://evil.test) */ a { b: c }',
  'a { mask: url(#here) }',
  '@media (width < 500px) { a { color: red } }',
  'a { mask: url("chrome://custom/content/icons/x.svg") }',
  'a::before { content: "see url(http://words.test) in a word" }',
  '@namespace url("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul"); a { color: red }',
  '@namespace html url(http://www.w3.org/1999/xhtml); a { color: red }',
  'a { mask: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' fill=\'%23fff\'/>") }',
  'a { background: image-set(url("data:image/png;base64,AAAA") type("image/png") 1x) }',
  '@font-face { font-family: x; src: url(data:font/woff2;base64,AAAA) }',
  // All of it is one word between quotation marks.
  'a { --x: "\\" ; background: url(http://words.test); --y: \\"" }',
  '',
]
/** Each of them would ask for EVIL, or could. */
const EVIL = 'http://evil.test/x'
const ASKS = [
  '@import "EVIL"; a { b: c }',
  '@IMPORT url(EVIL);',
  '@im\\70ort "EVIL"; a { b: c }',
  'a { background: url(EVIL) }',
  'a { background: URL( "EVIL" ) }',
  "a { background: url('EVIL') }",
  'a { background: u\\72l(EVIL) }',
  'a { background: \\75\\72\\6c("EVIL") }',
  ':root { --x: url(EVIL) } a { background: var(--x) }',
  'a { background: ur/**/l(x) url(EVIL) }',
  'a { background: image-set("EVIL" 1x) }',
  'a { background: -webkit-image-set("EVIL" 1x) }',
  ':root { --x: "EVIL" } a { background: image-set(var(--x) 1x) }',
  '@font-face { font-family: x; src: url(EVIL) }',
  'a { background: url(EVIL',
  'a { background: url(file:///C:/secret.png) }',
  'a { background: url(chrome://browser/content/x.png) }',
  'a { background: src("EVIL") }',
  'a { cursor: url(data:text/html,x), auto }',
  // Signs of a comment that are none, and quotation marks that end elsewhere than somebody might think.
  'a::before { content: "/*" } b { background: url(EVIL) } c::before { content: "*/" }',
  'a { --x: url("#" x); background: url("EVIL") }',
  'a { --x: \\2f* } b { background: url(EVIL) } c { --y: *\\2f }',
  "a { content: 'it\\'s /*'; background: url(EVIL) /* */ }",
  'a { --x: @namespace } b { background: url(EVIL) }',
  'a { --x: @namespace url(EVIL); } b { background: url(EVIL) }',
  'a { --x: ] image-set( ) "EVIL" ); background: image-set( ] "EVIL" 1x) }',
  // A drawing with a # is a document of its own, which can ask for more.
  'a { mask: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' style=\'background:url(EVIL)\'><mask id=\'m\'/></svg>#m") }',
  'a { background: url("data:image/png,x#y") }',
  '\uFEFF@import "EVIL"; a { b: c }',
]

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const win = () => $('#own-look')
  const open = async () => { await press('#open-settings'); await until(() => $('#settings')); $('#settings [data-section="advanced"]').click(); await wait(200); $('[data-setting="ownLook"] button').click(); await until(win); await wait(200); $('#settings .glass-close').click(); await wait(150) }
  const write = async css => { const field = win().querySelector('textarea'); field.value = css; field.dispatchEvent(new Event('input', { bubbles: true })); await wait(800) }
  const told = () => win().querySelector('.css-told').textContent
  const foot = () => win().querySelector('.css-editor > footer')
  const again = () => win().querySelector('.css-editor > footer:last-child')
  const sign = () => /([a-z-]+)\.svg/.exec(win().querySelector('.css-list .glass-icon').style.getPropertyValue('--icon'))[1]
  const colour = () => getComputedStyle($('#nav-bar')).backgroundColor
  const pieces = () => JSON.parse(prefs.getStringPref('custom.look.pieces', '[]'))
  /** A picker that answers at once, with the file that somebody would have chosen. */
  const choose_ = path => {
    const { FileUtils } = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs')
    const known = Components.manager.QueryInterface(Ci.nsIComponentRegistrar), id = '@mozilla.org/filepicker;1'
    const uuid = Services.uuid.generateUUID()
    const factory = { createInstance: () => ({ QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilter() {}, open: done => setTimeout(() => (typeof done === 'function' ? done(0) : done.done(0))), file: new FileUtils.File(path) }) }
    known.registerFactory(uuid, 'picker', id, factory)
    return () => known.unregisterFactory(uuid, factory)
  }
`

test('styles that ask for something elsewhere are refused, however they write it, and nothing ever asks', { timeout: 120_000 }, async t => {
  const asked = []
  const server = http.createServer((request, response) => (asked.push(request.url), response.writeHead(404).end()))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.closeAllConnections() ?? server.close())
  const here = `http://127.0.0.1:${server.address().port}`
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true } })
  const { hands } = browser
  // So that each of them would really ask for something, they are about parts that somebody sees.
  const real = ASKS.map((css, at) => css.replaceAll('EVIL', `${here}/${at}`).replace(/(^|[} ])(?:a|b|c)(?=(::before)? \{)/g, '$1#nav-bar'))

  const seen = await hands(
    `const { whatIsWrong } = await import('chrome://custom/content/own-look-check.mjs'); const [fine, asks] = args
     return { fine: fine.filter(css => whatIsWrong(css)), asks: asks.filter(css => whatIsWrong(css)?.kind !== 'asks'), others: ['only words', 'a'.repeat(200_000), '/* nothing */'].map(css => whatIsWrong(css)?.kind) }`,
    FINE,
    real,
  )
  assert.deepEqual(seen, { fine: [], asks: [], others: ['nothing', 'long', null] })

  // Even if one of them were in the settings already.
  await hands(`for (const css of [...args[0], args[0].join('\\n')]) { Services.prefs.setStringPref('custom.look.pieces', JSON.stringify([{ name: 'x', css, isOn: true }, { name: 'y', css: '#nav-bar { color: red }', isOn: true }])); await wait(60) } await wait(500)`, real)
  // Two that are harmless alone are never read as one.
  await hands(`Services.prefs.setStringPref('custom.look.pieces', JSON.stringify([{ name: 'x', css: 'x { y: z } #nav-bar { background: \\\\75', isOn: true }, { name: 'y', css: 'rl(' + args[0] + '/two) } b { c: d }', isOn: true }])); await wait(500)`, here)
  assert.deepEqual(asked, [])

  // And this is how it would look if one came through.
  await hands(`Services.prefs.clearUserPref('custom.look.pieces'); windowUtils.loadSheetUsingURIString('data:text/css,' + encodeURIComponent('#nav-bar { background: url(' + args[0] + '/seen) }'), windowUtils.AUTHOR_SHEET); await wait(700)`, here)
  assert.deepEqual(asked, ['/seen'])
})

test('somebody writes styles of their own', { timeout: 150_000 }, async t => {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)

  await t.test('they show at once behind the window, and stay when somebody says so', async () => {
    const seen = await run(`
      await open(); const usual = colour(); win().querySelectorAll('.css-samples button')[1].click(); await wait(800)
      await write('#nav-bar { background: rgb(1, 2, 3) }'); const tried = [colour(), foot().hidden, foot().textContent.includes('15') || foot().textContent.includes('14'), sign(), win().querySelector('[role="switch"]').ariaChecked]
      foot().querySelector('.primary').click(); await wait(200)
      return { changed: usual !== 'rgb(1, 2, 3)', tried, kept: [colour(), foot().hidden, pieces().length, pieces()[0].isOn] }`)
    assert.deepEqual(seen, { changed: true, tried: ['rgb(1, 2, 3)', false, true, 'check', 'true'], kept: ['rgb(1, 2, 3)', true, 1, true] })
  })

  await t.test('without an answer they go again, also when they have hidden everything', { timeout: 40_000 }, async () => {
    const seen = await run(`
      await write('body > * { display: none !important }'); const hidden = !$('#nav-bar').checkVisibility()
      const start = Date.now(); await until(() => $('#nav-bar').checkVisibility(), 20000)
      return { hidden, back: $('#nav-bar').checkVisibility(), after: Date.now() - start > 11000, colour: colour(), words: win().querySelector('textarea').value, told: told(), trial: prefs.prefHasUserValue('custom.trial'), again: again().textContent, draft: pieces()[0].draft }`)
    assert.deepEqual(seen, { hidden: true, back: true, after: true, colour: 'rgb(1, 2, 3)', words: 'body > * { display: none !important }', told: 'You have not kept this yet.', trial: false, again: 'Try it again', draft: 'body > * { display: none !important }' })
  })

  await t.test('nothing that somebody has written gets lost: not with the switch, not when it is refused, and not when the window closes', async () => {
    const seen = await run(`
      const field = () => win().querySelector('textarea').value, close = async () => { win().querySelector('.glass-close').click(); await until(() => !win()) }
      await write('#nav-bar { background: rgb(7, 8, 9) }'); foot().querySelector('.glass-button').click(); await wait(200); const said = [colour(), field(), again().hidden]
      win().querySelector('[role="switch"]').click(); await wait(800); foot().querySelector('.glass-button').click(); await wait(200); said.push(field())
      again().querySelector('button').click(); await wait(800); said.push(colour()); foot().querySelector('.glass-button').click(); await wait(200)
      await write('#nav-bar { background: url(https://evil.test/x) }'); await close(); await open(); said.push(field(), colour()); return said`)
    const mine = '#nav-bar { background: rgb(7, 8, 9) }'
    assert.deepEqual(seen, ['rgb(1, 2, 3)', mine, false, mine, 'rgb(7, 8, 9)', '#nav-bar { background: url(https://evil.test/x) }', 'rgb(1, 2, 3)'])
  })

  await t.test('what asks for something elsewhere is never tried, and a piece can be off or go', async () => {
    const seen = await run(`
      await write('#nav-bar { background: url(https://evil.test/x) }'); const said = [told(), foot().hidden, colour()]
      await write('#nav-bar { background: rgb(4, 5, 6) }'); foot().querySelector('.primary').click(); await wait(200); said.push(colour())
      win().querySelector('[role="switch"]').click(); await wait(800); said.push(colour() === 'rgb(4, 5, 6)'); foot().querySelector('.primary').click(); await wait(200); said.push(pieces()[0].isOn)
      win().querySelector('.css-head > .glass-control').click(); await wait(200); said.push(pieces().length); win().querySelector('.glass-close').click(); return said`)
    assert.deepEqual(seen, ['It asks for something on the internet, and is refused: url(https://evil.test/x)', true, 'rgb(1, 2, 3)', 'rgb(4, 5, 6)', false, false, 0])
  })

  await t.test('an arrangement goes into a file without anything about the person, and comes out of one for a moment first', async () => {
    const seen = await run(`
      const path = PathUtils.join(PathUtils.profileDir, 'arrangement.json')
      prefs.setStringPref('custom.layout', JSON.stringify({ edges: { left: [['menu'], ['kept:AAAAAAAAAAAA'], ['kept:tiles'], ['pages']], bar: [['back', 'page:abc', 'address', 'addon:somebody@addon', 'addons', 'controls']] }, sizes: { bar: 60 }, ways: { 'page:abc': { address: 'https://bank.test/', name: 'My bank' }, address: { shows: 'site' } } }))
      prefs.setStringPref('custom.home.layout', JSON.stringify({ edges: { home: [['home:clock'], ['home:kept:AAAAAAAAAAAA', 'home:places'], ['home:field']] }, ways: { 'home:places': { across: 3 }, 'home:kept:AAAAAAAAAAAA': { as: 'rows' } }, wide: 'narrow' }))
      prefs.setStringPref('custom.shape.corners', 'round'); await wait(300)
      let end = choose_(path)
      await press([box($('#nav-bar')).left + 3, box($('#nav-bar')).top + 4], { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); $('.arrange-tabs [data-side="ready"]').click(); await wait(100)
      const [, save, load] = all('.arrange-name > .glass-button'); save.click(); await until(() => IOUtils.exists(path)); await wait(200)
      const written = await IOUtils.readUTF8(path), file = JSON.parse(written)
      const said = { clean: !/bank|somebody|AAAA/.test(written), parts: Object.values(file.layout.edges).flat(2).join(' '), corners: file.shape.corners, shows: file.layout.ways.address.shows, home: JSON.stringify(file.home) }
      for (const name of ['custom.layout', 'custom.home.layout']) prefs.clearUserPref(name); prefs.clearUserPref('custom.shape.corners'); await wait(400)
      load.click(); await until(() => $('#keep-this')); await wait(300); said.tried = [prefs.getStringPref('custom.shape.corners'), $('.line > [data-part="kept:tiles"]') !== null]
      const [yes, no] = $('#keep-this').querySelectorAll('.note-buttons button'); no.click(); await wait(400); said.back = [prefs.getStringPref('custom.shape.corners'), prefs.prefHasUserValue('custom.layout'), prefs.prefHasUserValue('custom.home.layout')]
      load.click(); await until(() => $('#keep-this')); await wait(300); $('#keep-this').querySelector('.primary').click(); await wait(300); said.kept = [prefs.getStringPref('custom.shape.corners'), JSON.parse(prefs.getStringPref('custom.layout')).sizes.bar, prefs.getStringPref('custom.home.layout') === said.home]
      // What makes no sense in it is left out, and never breaks the next start.
      await IOUtils.writeUTF8(path, JSON.stringify({ kind: 'colur-arrangement', theme: 'constructor', layout: { edges: { right: [['address']], left: [['pages']], float: [['reload']] }, sizes: { right: 1, left: 9999 }, ways: { float: { across: 60, down: 'x' } } } }))
      load.click(); await until(() => $('#keep-this')); await wait(300); const float = box($('#edge-float')), page = box($('#tabbrowser-tabbox')); said.odd = [prefs.getStringPref('custom.theme'), float.left >= page.left && float.right <= page.right + 1, box($('#edge-right')).width > 40]
      // Nothing else is tried meanwhile.
      load.click(); await until(() => $('#toast:not([hidden])')?.textContent.includes('First say')); said.first = $('#toast').textContent.includes('First say whether'); $('#keep-this').querySelectorAll('.note-buttons button')[1].click(); await wait(400)
      await IOUtils.writeUTF8(path, '{ "kind": "something else" }'); load.click(); await until(() => $('#toast:not([hidden])')?.textContent.includes('There is no')); said.broken = $('#toast').textContent.includes('There is no arrangement') && !$('#keep-this')
      end(); return said`)
    assert.deepEqual(seen, { clean: true, parts: 'back address addons controls menu kept:tiles pages', corners: 'round', shows: 'site', home: '{"edges":{"home":[["home:clock"],["home:places"],["home:field"]]},"ways":{"home:places":{"across":3}},"wide":"narrow"}', tried: ['round', true], back: ['usual', false, false], kept: ['round', 60, true], odd: ['blue', true, true], first: true, broken: true })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
