// Somebody's own styles for the window, and an arrangement in a file: nothing asks for anything on the internet, nothing in a file tells about a
// person, and whatever has changed the whole look goes back by itself when nobody says that it may stay.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whatIsWrong } from '../overlay/browser/components/custom/content/own-look-check.mjs'
import { complaints, trial } from './lib/window.mjs'

test('styles that ask for something elsewhere are refused, however they write it', () => {
  const fine = ['a { color: red }', ':root { --x: 1 }', 'a { background: url("data:image/png;base64,AAAA") }', '/* url(http://evil.test) */ a { b: c }', 'a { mask: url(#here) }', '@media (width < 500px) { a { color: red } }', 'a { mask: url("chrome://custom/content/icons/x.svg") }', 'a::before { content: "see url in a word" }', '']
  for (const css of fine) assert.equal(whatIsWrong(css), null, css)
  const asks = [
    '@import "https://evil.test/a.css"; a { b: c }',
    '@IMPORT url(https://evil.test/a.css);',
    '@im\\70ort "https://evil.test/a.css"; a { b: c }',
    'a { background: url(https://evil.test/x) }',
    'a { background: URL( "//evil.test/x" ) }',
    'a { background: u\\72l(https://evil.test/x) }',
    'a { background: \\75\\72\\6c("https://evil.test/x") }',
    ':root { --x: url(http://evil.test/x) } a { background: var(--x) }',
    'a { background: ur/**/l(x) url(http://evil.test) }',
    'a { background: image-set("https://evil.test/x" 1x) }',
    'a { background: -webkit-image-set("https://evil.test/x" 1x) }',
    '@font-face { font-family: x; src: url(https://evil.test/x.woff2) }',
    'a { background: url(https://evil.test/x',
    "a { background: url('https://evil.test/x') }",
    'a { background: url(file:///C:/secret.png) }',
    'a { background: url(chrome://browser/content/x.png) }',
    'a { background: src("https://evil.test/x") }',
    'a { cursor: url(data:text/html,x), auto }',
  ]
  for (const css of asks) assert.equal(whatIsWrong(css)?.kind, 'asks', css)
  assert.equal(whatIsWrong('only words')?.kind, 'nothing')
  assert.equal(whatIsWrong('a'.repeat(200_000))?.kind, 'long')
})

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const win = () => $('#own-look')
  const open = async () => { await press('#open-settings'); await until(() => $('#settings')); $('#settings [data-section="advanced"]').click(); await wait(200); $('[data-setting="ownLook"] button').click(); await until(win); await wait(200); $('#settings .glass-close').click(); await wait(150) }
  const write = async css => { const field = win().querySelector('textarea'); field.value = css; field.dispatchEvent(new Event('input', { bubbles: true })); await wait(800) }
  const told = () => win().querySelector('.look-told').textContent
  const foot = () => win().querySelector('.look-editor > footer')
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

test('somebody writes styles of their own', { timeout: 150_000 }, async t => {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)

  await t.test('they show at once behind the window, and stay when somebody says so', async () => {
    const seen = await run(`
      await open(); const usual = colour(); win().querySelectorAll('.look-samples button')[1].click(); await wait(800)
      await write('#nav-bar { background: rgb(1, 2, 3) }'); const tried = [colour(), foot().hidden, foot().textContent.includes('15') || foot().textContent.includes('14')]
      foot().querySelector('.primary').click(); await wait(200)
      return { changed: usual !== 'rgb(1, 2, 3)', tried, kept: [colour(), foot().hidden, pieces().length, pieces()[0].isOn] }`)
    assert.deepEqual(seen, { changed: true, tried: ['rgb(1, 2, 3)', false, true], kept: ['rgb(1, 2, 3)', true, 1, true] })
  })

  await t.test('without an answer they go again, also when they have hidden everything', { timeout: 40_000 }, async () => {
    const seen = await run(`
      await write('body > * { display: none !important }'); const hidden = !$('#nav-bar').checkVisibility()
      const start = Date.now(); await until(() => $('#nav-bar').checkVisibility(), 20000)
      return { hidden, back: $('#nav-bar').checkVisibility(), after: Date.now() - start > 11000, colour: colour(), words: win().querySelector('textarea').value, told: told(), trial: prefs.prefHasUserValue('custom.trial') }`)
    assert.deepEqual(seen, { hidden: true, back: true, after: true, colour: 'rgb(1, 2, 3)', words: 'body > * { display: none !important }', told: 'You have not kept this yet.', trial: false })
  })

  await t.test('what asks for something elsewhere is never tried, and a piece can be off or go', async () => {
    const seen = await run(`
      await write('#nav-bar { background: url(https://evil.test/x) }'); const said = [told(), foot().hidden, colour()]
      await write('#nav-bar { background: rgb(4, 5, 6) }'); foot().querySelector('.primary').click(); await wait(200); said.push(colour())
      win().querySelector('[role="switch"]').click(); await wait(800); said.push(colour() === 'rgb(4, 5, 6)'); foot().querySelector('.primary').click(); await wait(200); said.push(pieces()[0].isOn)
      win().querySelector('.look-head > .glass-control').click(); await wait(200); said.push(pieces().length); win().querySelector('.glass-close').click(); return said`)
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
      await IOUtils.writeUTF8(path, '{ "kind": "something else" }'); load.click(); await until(() => $('#toast:not([hidden])')?.textContent.includes('There is no')); said.broken = $('#toast').textContent.includes('There is no arrangement') && !$('#keep-this')
      end(); return said`)
    assert.deepEqual(seen, { clean: true, parts: 'back address addons controls menu kept:tiles pages', corners: 'round', shows: 'site', home: '{"edges":{"home":[["home:clock"],["home:places"],["home:field"]]},"ways":{"home:places":{"across":3}},"wide":"narrow"}', tried: ['round', true], back: ['usual', false, false], kept: ['round', 60, true], broken: true })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
