// The bar above the page: it always tells whose page this is, and the keyboard always goes where people can see it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { patience } from './lib/marionette.mjs'
import { complaints, trial } from './lib/window.mjs'

/** A page that dresses up as a bank, made by the site itself without an address of its own. */
const MAKER = `<!doctype html><title>Page maker</title><script>
  const page = '<title>Your Bank</title><h1>Sign in</h1><input type=password>'
  addEventListener('hashchange', () => {
    if (location.hash === '#blob') open(URL.createObjectURL(new Blob([page], { type: 'text/html' })))
    else open('about:blank').document.documentElement.innerHTML = page
  })
</script>`

const BAR = `
  const said = () => ({ title: $('#page-name strong').textContent, site: $('.page-site').textContent, lock: $('.page-lock').dataset.safety })
  const inBox = () => ({ box: document.documentElement.getAttribute('box'), field: gURLBar.focused, page: document.activeElement === gBrowser.selectedBrowser })
`

test('whose page this is', { timeout: 90_000 }, async t => {
  const browser = await trial(t, { pages: { '/maker': MAKER }, settings: { 'dom.disable_open_during_load': false } })
  const run = (code, ...args) => browser.hands(BAR + code, ...args)

  for (const [kind, name] of [['blob', 'a page that a site makes out of nothing'], ['empty', 'an empty window that a site fills']]) {
    await t.test(`${name} belongs to that site`, async () => {
      await browser.goto(`${browser.web.url}maker`)
      const before = await run('return tabs().length')
      await browser.page(`location.hash = '#${kind}'`)
      const seen = await run(`while (tabs().length === args[0]) await wait(50); gBrowser.selectedTab = tabs().at(-1); await wait(700); return said()`, before)
      assert.deepEqual([seen.site, seen.lock], ['127.0.0.1', ''])
    })
  }

  await t.test('of a long name its end stays in sight, because only that belongs to somebody', async () => {
    const seen = await run(`
      // The window asks the page for its address, so another one can stand in for it.
      const uri = Services.io.newURI('https://eurobank.gr.' + (('a'.repeat(38) + '.').repeat(3)) + 'example.com/')
      const { currentURI } = gBrowser.selectedBrowser
      Object.defineProperty(gBrowser.selectedBrowser, 'currentURI', { configurable: true, get: () => uri })
      window.resizeTo(700, 860); await wait(400)
      gBrowser.selectedTab.dispatchEvent(new CustomEvent('TabAttrModified', { bubbles: true, detail: { changed: ['label'] } })); await wait(100)
      const owned = $('.page-site b'), at = box(owned), name = box($('#page-name')), next = box($('#page-star'))
      delete gBrowser.selectedBrowser.currentURI
      window.resizeTo(1320, 860); await wait(300)
      return { words: owned.textContent, whole: owned.scrollWidth <= owned.clientWidth + 1, inside: at.right <= name.right + 0.5 && name.right <= next.left + 0.5 }`)
    assert.deepEqual(seen, { words: 'example.com', whole: true, inside: true })
  })

  await t.test('and when even that is too long, its end stays', async () => {
    const seen = await run(`
      const uri = Services.io.newURI('https://eurobank-gr-sign-in-for-everybody-who-has-an-account-there-and-elsewhere.example/')
      const { currentURI } = gBrowser.selectedBrowser
      Object.defineProperty(gBrowser.selectedBrowser, 'currentURI', { configurable: true, get: () => uri })
      window.resizeTo(700, 860); await wait(400)
      gBrowser.selectedTab.dispatchEvent(new CustomEvent('TabAttrModified', { bubbles: true, detail: { changed: ['label'] } })); await wait(100)
      const owned = $('.page-site b'), words = owned.querySelector('bdi').firstChild, range = document.createRange(), at = box(owned)
      const isSeen = (from, to) => { range.setStart(words, from); range.setEnd(words, to); const { left, right } = range.getBoundingClientRect(); return left >= at.left - 1 && right <= at.right + 1 }
      const seen = [isSeen(0, 8), isSeen(words.length - 17, words.length)]
      delete gBrowser.selectedBrowser.currentURI
      window.resizeTo(1320, 860); await wait(300)
      return seen`)
    assert.deepEqual(seen, [false, true])
  })

  await t.test('in a narrow window nothing lies on anything else, and the extensions are always there', async () => {
    const seen = await run(`
      const wrong = [], { PlacesUtils: { bookmarks } } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      const made = await bookmarks.insertTree({ guid: bookmarks.toolbarGuid, children: Array.from({ length: 12 }, (_, at) => ({ title: 'Favourite number ' + at, url: 'https://favourite.test/' + at })) })
      for (const [width, easy, kept] of [[480, false], [640, false], [480, true], [640, true], [1050, true], ...[480, 560, 700, 900, 1050, 1320, 1700].flatMap(width => [[width, false, true], [width, true, true]])]) {
        Services.prefs.setBoolPref('custom.easy', easy)
        Services.prefs.setBoolPref('custom.favourites.bar', Boolean(kept))
        window.resizeTo(width, 860); await wait(400)
        if (!$('#unified-extensions-button').checkVisibility()) wrong.push(width + ': no extensions')
        if (kept && !$('.page-site b').checkVisibility()) wrong.push(width + ': whose page is it')
        const parts = [...$('#page-bar').children, ...$('#nav-bar-customization-target').children].filter(one => !['urlbar-container', 'page-bar'].includes(one.id) && one.checkVisibility() && box(one).width).sort((a, b) => box(a).left - box(b).left)
        parts.forEach((one, at) => { const next = parts[at + 1]; if (next && box(one).right > box(next).left + 0.5) wrong.push(width + ': ' + one.id + ' over ' + next.id) })
        for (const one of $('#page-name').children) if (box(one).width && box(one).right > box($('#page-name')).right + 0.5) wrong.push(width + ': ' + one.className + ' reaches out of the name')
      }
      for (const name of ['custom.easy', 'custom.favourites.bar']) Services.prefs.clearUserPref(name)
      await bookmarks.remove(made.map(({ guid }) => ({ guid })))
      window.resizeTo(1320, 860); await wait(300)
      return wrong`)
    assert.deepEqual(seen, [])
  })

  await t.test('of the title either some letters can be read or nothing is seen of it', async () => {
    await browser.goto(`${browser.web.url}two`)
    await browser.page("document.title = 'A page with a name that is rather long for a small window'")
    const seen = await run(`
      gBrowser.selectedTab = tabs()[0]; await wait(300)
      const found = {}
      for (let width = 460; width <= 760; width += 20) {
        window.resizeTo(width, 860); await wait(300)
        const line = box($('#page-name strong')), words = box($('#page-name strong > span'))
        if (words.top < line.bottom - 2) found[width] = Math.round(Math.min(words.right, line.right) - words.left)
      }
      window.resizeTo(1320, 860); await wait(300)
      return found`)
    assert.deepEqual(Object.values(seen).filter(wide => wide < 40), [], JSON.stringify(seen))
    assert.ok(seen[760] > 100, JSON.stringify(seen))
  })

  await t.test('a camera that is on shows, also on the page in front', async () => {
    const seen = await run(`
      const sign = () => { const one = $('.page-uses'); return [one.checkVisibility(), one.title] }
      const inList = () => { const one = gBrowser.selectedTab.querySelector('.tab-sharing-icon-overlay'); return one.checkVisibility() }
      const before = sign()
      gBrowser.updateBrowserSharing(gBrowser.selectedBrowser, { webRTC: { sharing: 'camera', camera: 'active' } }); await wait(150)
      const during = [...sign(), inList()]
      gBrowser.updateBrowserSharing(gBrowser.selectedBrowser, { webRTC: null }); await wait(150)
      return [before, during, sign()]`)
    assert.deepEqual(seen, [[false, ''], [true, 'The camera is on', true], [false, '']])
  })

  await t.test('«add to favourites» never takes a page out', async () => {
    const seen = await run(`
      const two = tabs().find(tab => tab.label === 'Page two')
      gBrowser.selectedTab = two; await wait(300)
      const { PlacesUtils: { bookmarks } } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      const kept = async () => { let n = 0; await bookmarks.fetch({ url: gBrowser.currentURI.spec }, () => n++); return n }
      await press('#page-star'); await wait(400); const first = await kept()
      await press(two, { button: 2 }); await wait(400); await choose('star'); await wait(500); const second = await kept(), told = $('#toast span:not(.glass-icon)').textContent
      await press('#page-star'); await wait(400)
      return { first, second, told, last: await kept() }`)
    assert.deepEqual(seen, { first: 1, second: 1, told: 'Added to favourites', last: 0 })
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('where the keyboard is', { timeout: 90_000 }, async t => {
  const browser = await trial(t)
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(BAR + code), wanted))

  await step('F6 opens the box, and once more leads back to the page', `await key('VK_F6'); await wait(300); const open = inBox(); await key('VK_F6'); await wait(300); return [open, inBox()]`, [
    { box: 'here', field: true, page: false },
    { box: null, field: false, page: true },
  ])
  await step(
    'after something was done from the box the page has it again',
    `await key('k', { accelKey: true }); await type('downloads'); await wait(300); await key('VK_ESCAPE'); await key('k', { accelKey: true }); await type('12*12'); await key('VK_RETURN'); await wait(400); return inBox()`,
    { box: null, field: false, page: true },
  )
  await step(
    'what was typed and not used is not waiting there when somebody comes back',
    `await key('k', { accelKey: true }); await type('abc'); await press(tabs()[2]); await wait(400); await press(tabs()[0]); await wait(400); return [inBox(), gURLBar.value.includes('abc')]`,
    [{ box: null, field: false, page: true }, false],
  )
  await step('nobody gets lost on the way with Tab', `
    $('#page-name').focus()
    const lost = []
    for (let n = 0; n < 8; n++) { await key('VK_TAB'); const at = document.activeElement; if (at === gURLBar.inputField) lost.push(n) }
    return lost`, [])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('downloads that nobody asked to see', { timeout: 60_000 }, async t => {
  const browser = await trial(t)
  const run = code => browser.hands(code)

  await t.test('the window that opens by itself waits before it can be pressed', async () => {
    const seen = await run(`
      // First so long that no computer is too slow to press in time, then so short that it passes.
      const open = async ms => { Services.prefs.setIntPref('security.dialog_enable_delay', ms); DownloadsPanel.showPanel(); await wait(100); return $('#downloads .glass-body') }
      const body = await open(60000), first = body.inert
      await wait(250); await press(middle(body)); const early = body.inert
      $('#downloads .glass-close').click(); await wait(300)
      const next = await open(500); await wait(${900 * patience}); const late = next.inert
      await wait(400); const end = next.inert
      $('#downloads .glass-close').click()
      return { first, early, late, end }`)
    assert.deepEqual(seen, { first: true, early: true, late: false, end: false })
  })
  await t.test('while a page asks something, only a message tells of a download', async () => {
    const seen = await run(`
      const isAsked = () => all('.dialogOverlay[topmost]').some(one => one.checkVisibility({ visibilityProperty: true }))
      const { dialog } = gBrowser.getTabDialogBox(gBrowser.selectedBrowser).open('chrome://custom/content/empty.html')
      for (let n = 0; n < 80 && !isAsked(); n++) await wait(50)
      DownloadsPanel.showPanel(); await wait(200)
      const seen = [isAsked(), $('#downloads')?.checkVisibility() ?? false, $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent]
      dialog.close(); await wait(300)
      return [...seen, isAsked()]`)
    assert.deepEqual(seen, [true, false, 'The download has started', false])
  })
  await t.test('and without it a message tells that one began and that it ended', async () => {
    const seen = await run(`
      const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent
      DownloadsIndicatorView.showEventNotification('start'); const first = said()
      DownloadsIndicatorView.showEventNotification('finish'); const second = said()
      $('#toast .glass-button').click(); await wait(300)
      return { first, second, open: Boolean($('#downloads')) }`)
    assert.deepEqual(seen, { first: 'The download has started', second: 'The download has ended', open: true })
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
