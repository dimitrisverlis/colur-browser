// Somebody arranges their own window: with the mouse, with the keyboard alone, and with arrangements that they give a name.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const { prefs } = Services
  /** As a person opens it: with the right button on the empty room of the bar. */
  const arrange = async () => {
    const from = box($('#nav-bar'))
    await press([from.left + 3, from.top + 4], { button: 2 })
    await choose('layout-grid')
    await until(() => $('#arranging')); await wait(200)
  }
  const frame = id => $('[data-arrange="' + id + '"]')
  const edge = name => $('[data-arrange-edge="' + name + '"]')
  const chip = id => $('[data-choice="' + id + '"]')
  const layout = () => { const words = prefs.getStringPref('custom.layout', ''); return words.startsWith('{') ? JSON.parse(words) : words }
  const chosen = () => { const words = layout(); return words.edges ? 'own' : words }
  /** The edge at which a part stands, and what stands there, as the window shows it. */
  const at = id => $('.line > [data-part="' + id + '"]')?.closest('[data-edge]').dataset.edge
  const line = id => [...$('.line > [data-part="' + id + '"]').parentNode.children].filter(one => one.dataset.part).map(one => one.dataset.part).join(' ')
  const partFor = id => $('.line > [data-part="' + id + '"]')
  const near = (a, b) => ['left', 'top', 'right', 'bottom'].every(side => Math.abs(a[side] - b[side]) < 1.5)
  const under = one => { const [x, y] = middle(one); return [x, box(one).bottom + 3] }
  const page = () => { const { left, top } = box($('#tabbrowser-tabbox')); return [left + 90, top + 180] }
`

/** How often the first page has been loaded. Whoever moves the list of pages about must not load any of them anew. */
const COUNTED = `<!doctype html><title>Page one</title><h1>Hello</h1><script>const count = Number(sessionStorage.count ?? 0) + 1; sessionStorage.count = count; document.body.dataset.count = count</script>`

const OPENS = `<!doctype html><title>Page opens</title><button style="position:fixed;left:40px;top:40px;width:120px;height:40px" onclick="open('/two', 'small', 'width=460,height=380')">Sign in</button>`

async function begin(t, settings = {}) {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, ...settings }, pages: { '/': COUNTED, '/opens': OPENS } })
  return { ...browser, run: (code, ...args) => browser.hands(HELP + code, ...args) }
}

test('with the mouse', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('there is a frame on every part, and a place for every edge', async () => {
    const seen = await run(`
      await arrange()
      const wrong = all('[data-arrange]').filter(one => one.dataset.arrange !== 'pages' && !near(box(one), box(partFor(one.dataset.arrange)))).map(one => one.dataset.arrange)
      const parts = all('.line > [data-part]').filter(one => one.checkVisibility()).map(one => one.dataset.part)
      return { wrong, missing: parts.filter(id => !frame(id)), pages: Boolean(frame('pages')), empty: all('.arrange-edge[empty]').map(one => one.dataset.arrangeEdge).join(' '), chosen: chosen(), small: ['top', 'bar', 'left', 'right', 'bottom'].filter(name => box(edge(name)).width < 40 || box(edge(name)).height < 30) }`)
    assert.deepEqual(seen, { wrong: [], missing: [], pages: true, empty: 'float top right bottom', chosen: '', small: [] })
  })

  await t.test('a part goes from the bar into the column, and the mark says where', async () => {
    const seen = await run(`
      const from = middle(frame('star')), to = under(frame('search'))
      mouse('mousemove', from); mouse('mousedown', from)
      for (let step = 1; step <= 10; step++) { mouse('mousemove', [from[0] + (to[0] - from[0]) * step / 10, from[1] + (to[1] - from[1]) * step / 10]); await wait(16) }
      const mark = box($('#arrange-mark')), before = box(frame('search')), ghost = $('#arrange-ghost').textContent, target = $('.arrange-edge[target]').dataset.arrangeEdge
      mouse('mouseup', to); await wait(260)
      return { target, ghost, isLying: mark.width > 100 && mark.height < 6, isBelow: mark.top > before.top, edge: at('star'), alone: line('star'), rows: layout().edges.left.map(ids => ids.join(' ')), gone: !$('#arrange-ghost') && $('#arrange-mark').hidden, frame: near(box(frame('star')), box(partFor('star'))) }`)
    assert.deepEqual(seen, {
      target: 'left',
      ghost: 'Add to favourites',
      isLying: true,
      isBelow: true,
      edge: 'left',
      alone: 'star',
      rows: ['menu', 'search', 'star', 'pages', 'windows', 'downloads history bookmarks settings space:1 fold'],
      gone: true,
      frame: true,
    })
  })

  await t.test('each step can be taken back, and done again', async () => {
    const seen = await run(`
      const steps = [at('star')]
      const [undo, redo] = all('.arrange-body > footer > .glass-control')
      await press(undo); steps.push(at('star'), chosen())
      await press(redo); steps.push(at('star'))
      await key('z', { accelKey: true }); steps.push(at('star'))
      await key('z', { accelKey: true, shiftKey: true }); steps.push(at('star'))
      await key('z', { accelKey: true })
      return { steps, undo: undo.disabled, redo: redo.disabled }`)
    assert.deepEqual(seen, { steps: ['left', 'bar', '', 'left', 'bar', 'left'], undo: true, redo: false })
  })

  await t.test('whatever is dropped on the page waits in the drawer, and comes back from there', async () => {
    const seen = await run(`
      const said = []
      await drag(middle(frame('here')), page())
      said.push(at('here') ?? 'away', Boolean(chip('here')), Boolean(frame('here')), $('.arrange-told').textContent)
      const before = box(frame('back'))
      await drag(middle(chip('here')), [before.left + 4, before.top + 10])
      said.push(at('here'), line('here').split(' ').slice(0, 2).join(' '), Boolean(chip('here')))
      // A press puts it where such things usually stand.
      await drag(middle(frame('here')), page())
      await press(chip('here'))
      said.push(at('here'), line('here').split(' ').slice(-3).join(' '))
      return said`)
    assert.deepEqual(seen, ['away', true, false, 'This page: in the drawer now', 'bar', 'here back', false, 'bar', 'here addons controls'])
  })

  await t.test('an edge without anything is not there afterwards, and one with something is', async () => {
    const seen = await run(`
      await drag(middle(frame('downloads')), middle(edge('right')))
      await drag(middle(frame('history')), middle(edge('bottom')))
      const inside = [at('downloads'), at('history')]
      await press($('.arrange-body .primary'))
      const open = Boolean($('#arranging') ?? $('#arrange-cover'))
      const seen = ['top', 'right', 'bottom'].map(name => name + ' ' + Math.round($('#edge-' + name).getBoundingClientRect()[name === 'right' ? 'width' : 'height'])).join(', ')
      await press(partFor('downloads')); const isOpen = Boolean($('#downloads')); $('#downloads .glass-close').click()
      return { inside, open, seen, isOpen, arranging: document.documentElement.hasAttribute('arranging') }`)
    assert.deepEqual(seen, { inside: ['right', 'bottom'], open: false, seen: 'top 0, right 57, bottom 44', isOpen: true, arranging: false })
  })

  await t.test('the list of pages goes to the right, above and below, and no page is loaded anew', async () => {
    const seen = await run(`
      await arrange()
      const said = []
      for (const name of ['right', 'top', 'bottom', 'left']) {
        await drag(middle(frame('pages')), middle(edge(name))); await wait(500)
        const where = document.documentElement.getAttribute('pages-at')
        const list = box($('#tabbrowser-tabs')), whole = box(edge(where))
        said.push(where + (list.left >= whole.left - 1 && list.right <= whole.right + 1 && list.top >= whole.top - 1 && list.bottom <= whole.bottom + 1 ? '' : ' outside of its edge'))
      }
      // On the bar there is no place for it, and it cannot be dropped anywhere else.
      await drag(middle(frame('pages')), page()); said.push(document.documentElement.getAttribute('pages-at'), $('.arrange-told').textContent)
      return { said, tabs: tabs().length }`)
    assert.deepEqual(seen, { said: ['right', 'top', 'bottom', 'left', 'left', 'The list of pages always stays somewhere.'], tabs: 3 })
    assert.equal(await browser.page('return document.body.dataset.count'), '1')
  })

  await t.test('commands, somebody’s own pages, a clock and lines are parts too', async () => {
    const seen = await run(`
      for (const id of ['do:find', 'page', 'clock', 'line', 'space']) { chip(id).scrollIntoView(); await wait(30); await drag(middle(chip(id)), [box(frame('address')).left + 4, box(frame('address')).top + 8]) }
      const names = line('address').split(' ')
      const found = names.map(one => one.replace(/:.*/, ':')).slice(0, names.indexOf('address')).join(' ')
      await press($('.arrange-body .primary'))
      gBrowser.selectedTab = tabs()[1]; await wait(200)
      const link = $('.page-link'), count = tabs().length
      await press(link); const same = [tabs().length - count, gBrowser.selectedBrowser.currentURI.pathQueryRef]
      await press($('.do-button')); const find = await until(() => gFindBarInitialized && !gFindBar.hidden)
      await key('VK_ESCAPE')
      return { found, link: link.title, same, find: Boolean(find), clock: /^\\d\\d:\\d\\d$/.test($('.part-clock').textContent) }`)
    assert.deepEqual(seen.found.split(' ').slice(-5), ['do:', 'page:', 'clock', 'line:', 'space:'])
    assert.deepEqual({ link: seen.link, find: seen.find, clock: seen.clock }, { link: 'Page one', find: true, clock: true })
  })

  await t.test('meanwhile nothing in the window does its work, and no key leads away', async () => {
    const seen = await run(`
      gBrowser.selectedTab = tabs()[0]; await arrange()
      const count = tabs().length
      await press(frame('new') ?? middle($('.rail-heading > button')))
      await key('VK_ESCAPE'); await until(() => !$('#arrange-ways'))
      await key('t', { accelKey: true }); await key('w', { accelKey: true }); await key('l', { accelKey: true }); await key('VK_F11'); await wait(200)
      const said = { pages: tabs().length === count, box: document.documentElement.hasAttribute('box'), whole: window.fullScreen, open: Boolean($('#arranging')) }
      await key('VK_ESCAPE'); await wait(150)
      return { ...said, closed: !$('#arranging'), after: (await key('t', { accelKey: true }), await wait(400), tabs().length - count) }`)
    assert.deepEqual(seen, { pages: true, box: false, whole: false, open: true, closed: true, after: 1 })
  })

  await t.test('the inner side of an edge makes it larger, and two presses bring its size back', async () => {
    const seen = await run(`
      gBrowser.removeCurrentTab(); await wait(400); await arrange()
      const wide = name => Math.round(box(edge(name)).width)
      const side = name => middle($('.arrange-size[data-of="' + name + '"]'))
      const before = [wide('left'), wide('right')]
      await drag(side('right'), [side('right')[0] - 120, 400]); await drag(side('left'), [side('left')[0] + 60, 400])
      const after = [wide('left') - before[0], wide('right') - before[1]]
      const high = box($('#nav-bar')).height
      await drag(side('bar'), [side('bar')[0], side('bar')[1] + 16]); const bar = box($('#nav-bar')).height - high
      const near_ = $('#sidebar-container').getBoundingClientRect().width
      const at_ = side('right'); mouse('mousedown', at_, { clickCount: 1 }); mouse('mouseup', at_, { clickCount: 1 }); mouse('mousedown', at_, { clickCount: 2 }); mouse('mouseup', at_, { clickCount: 2 }); await wait(260)
      return { after, bar, kept: layout().sizes, again: wide('right') - before[1], pref: prefs.getIntPref('custom.rail.width') - before[0], near: Math.round(near_) }`)
    assert.deepEqual(seen, { after: [60, 120], bar: 16, kept: { bar: 64 }, again: 0, pref: 60, near: 300 })
  })

  await t.test('everything is as at first with one press, and as it was before with another one', async () => {
    const seen = await run(`
      const [before, first] = all('.arrange-body > footer > .glass-button')
      await press(first); const said = [chosen(), at('star'), at('downloads'), box($('#sidebar-container')).width]
      await press(before); said.push(chosen(), at('downloads'))
      await press(first)
      await press($('.arrange-body .primary'))
      return [...said, $('#edge-right').hidden, $('#edge-bottom').hidden]`)
    assert.deepEqual(seen, ['', 'bar', 'left', 240, 'own', 'right', true, true])
  })

  await t.test('somebody’s own page keeps its whole address, and one that is much too long is not offered', async () => {
    const seen = await run(`
      const visit = async words => { const to = gBrowser.currentURI.prePath + '/two?' + words; gBrowser.selectedBrowser.fixupAndLoadURIString(to, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.currentURI.spec === to && !gBrowser.selectedTab.hasAttribute('busy')); await wait(300); return to }
      const long = await visit('word='.repeat(150)); await arrange(); chip('page').click(); await wait(400); await press($('.arrange-body .primary')); const { address } = Object.values(layout().ways).find(one => one.address)
      await visit('word='.repeat(500)); await arrange(); const isOffered = Boolean(chip('page')); await press($('.arrange-body .primary')); prefs.clearUserPref('custom.layout'); await wait(300); return [address === long, isOffered]`)
    assert.deepEqual(seen, [true, false])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('with the keyboard alone, and in other windows', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('the box finds it', async () => {
    const seen = await run(`
      await key('k', { accelKey: true }); await wait(300); await type('arrange')
      const row = all('#box-list [role="option"]').find(one => /Arrange the browser/.test(one.textContent))
      row?.click(); await until(() => $('#arranging')); await wait(200)
      return { found: Boolean(row), open: Boolean($('#arranging')) }`)
    assert.deepEqual(seen, { found: true, open: true })
  })

  await t.test('arrows move a part, from line to line and from edge to edge', async () => {
    const seen = await run(`
      const said = []
      frame('reload').focus()
      await key('KEY_ArrowLeft'); said.push(line('reload').split(' ').slice(0, 3).join(' '))
      await key('KEY_ArrowRight'); await key('KEY_ArrowRight'); said.push(line('reload').split(' ').slice(0, 4).join(' '))
      const told = $('.arrange-told').textContent
      await key('KEY_ArrowDown'); said.push(at('reload'))
      await key('KEY_ArrowUp'); said.push(at('reload'))
      // It comes back at the beginning of the bar, so one more step leads into the column.
      await key('KEY_ArrowLeft'); said.push(at('reload'), layout().edges.left[0].join())
      await key('KEY_ArrowDown'); said.push(layout().edges.left.slice(0, 3).join())
      return { said, told, keeps: document.activeElement === frame('reload') }`)
    assert.deepEqual(seen, { said: ['back reload forward', 'back forward address reload', 'float', 'bar', 'left', 'reload', 'menu,reload,search'], told: 'Reload: Bar, 4 of 9', keeps: true })
  })

  await t.test('Delete takes it out, Enter in the drawer puts it back, and the keyboard goes along', async () => {
    const seen = await run(`
      await key('KEY_Delete'); const away = at('reload') ?? 'away', next = document.activeElement.dataset.arrange
      const one = chip('reload'); one.focus(); await key('KEY_Enter'); await wait(200)
      return { away, next, at: at('reload'), used: document.activeElement.dataset.arrange }`)
    assert.deepEqual(seen, { away: 'away', next: 'search', at: 'bar', used: 'reload' })
  })

  await t.test('Enter opens what there is to say about it, and Escape leads back', async () => {
    const seen = await run(`
      frame('back').focus(); await key('KEY_Enter'); await until(() => $('#arrange-ways'))
      const ways = $('#arrange-ways'); ways.querySelector('[role="switch"]').click(); await wait(200)
      const word = $('#back-button > .toolbarbutton-text'), named = word.checkVisibility() && box(word).width > 10
      await key('KEY_Escape'); await wait(100)
      const stays = document.activeElement === frame('back')
      frame('address').focus(); await key('KEY_Enter'); await until(() => $('#arrange-ways'))
      $('#arrange-ways [data-value="name"]').click(); await wait(200)
      const shown = [...$('#page-name').children].filter(one => one.checkVisibility()).map(one => one.className || one.localName).join(' ')
      await key('KEY_Escape'); await wait(100); await key('KEY_Escape'); await wait(200)
      return { named, stays, shown, closed: !$('#arranging'), ways: layout().ways }`)
    assert.deepEqual(seen, { named: true, stays: true, shown: 'img strong', closed: true, ways: { back: { named: true }, address: { shows: 'name' } } })
  })

  await t.test('whoever only sees the name of the page is told whose it is', async () => {
    const seen = await run(`
      gBrowser.selectedTab = tabs()[1]; await wait(100); gBrowser.selectedTab = tabs()[0]
      const { gBrowser: { selectedBrowser: browser } } = window
      const before = $('#whose').hidden
      browser.loadURI(Services.io.newURI(browser.currentURI.spec.replace('127.0.0.1', 'localhost')), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
      const shown = await until(() => !$('#whose').hidden && $('#whose').textContent === 'localhost' && 'localhost')
      return { shown }`)
    assert.deepEqual(seen, { shown: 'localhost' })
  })

  await t.test('one with a name can be found again, and goes when somebody deletes it', async () => {
    const seen = await run(`
      await arrange()
      $('.arrange-tabs [data-side="ready"]').click()
      const field = $('.arrange-name input'); field.focus(); await type('My work'); await key('KEY_Enter'); await wait(200)
      const cards = () => all('.arrange-side[data-look] .set-choice').map(one => one.dataset.value + (one.ariaChecked === 'true' ? '!' : '')).join(', ')
      const said = [cards()]
      $('.arrange-side [data-value="side"]').click(); await wait(400); said.push(cards(), at('address'), chosen())
      $('.arrange-side [data-value="kept:My work"]').click(); await wait(400); said.push(cards(), at('address'))
      await press($('.arrange-body .primary'))
      // The box knows it by its name.
      $('.rail-brand').focus(); await key('k', { accelKey: true }); await wait(300); await type('my work')
      said.push(all('#box-list [role="option"]').filter(one => /My work/.test(one.textContent)).length)
      await key('KEY_Escape'); await wait(200)
      return said`)
    assert.deepEqual(seen, ['usual, side, top, line, right, page, kept:My work!', 'usual, side!, top, line, right, page, kept:My work', 'left', 'side', 'usual, side, top, line, right, page, kept:My work!', 'bar', 1])
  })

  await t.test('each page in the list can be lower or higher, with two lines for its name, and with its button always there', async () => {
    const seen = await run(`
      await arrange()
      const high = () => Math.round(box(tabs()[1].querySelector('.tab-background')).height), cross = () => tabs()[1].querySelector('.tab-close-button').checkVisibility()
      const said = [high(), cross()]
      await press(frame('pages')); await until(() => $('#arrange-ways'))
      const [row, other] = all('#arrange-ways [role="radiogroup"]')
      row.querySelector('[data-value="dense"]').click(); await wait(200); said.push(high())
      other.querySelector('[data-value="always"]').click(); await wait(200); said.push(cross())
      $('#arrange-ways [role="switch"]').click(); await wait(200); said.push(high())
      await key('KEY_Escape'); await wait(100); const [undo] = all('.arrange-body > footer > .glass-control')
      for (let n = 0; n < 3; n++) await press(undo)
      said.push(high(), cross()); await press($('.arrange-body .primary')); return said`)
    assert.deepEqual(seen, [36, false, 30, true, 44, 36, false])
  })

  await t.test('what there is to say about a part lies inside the window, in every arrangement and in a small window too', { timeout: 60_000 }, async () => {
    const wrong = await run(`
      const wrong = []
      for (const layout of ['usual', 'side', 'top', 'right']) for (const [width, height] of [[1320, 860], [760, 500]]) {
        prefs.setStringPref('custom.layout', layout); window.resizeTo(width, height); await wait(400)
        await press('#rail-brand'); await until(() => $('#menu')); all('#menu .menu-line').find(one => /layout-grid/.test(one.querySelector('.glass-icon').style.getPropertyValue('--icon'))).click(); await until(() => $('#arranging')); await wait(300)
        for (const one of all('[data-arrange]').filter(one => box(one).width > 8 && box(one).height > 8 && !one.dataset.arrange.startsWith('home:'))) {
          one.click(); const ways = await until(() => $('#arrange-ways'), 1500), name = [layout, width, one.dataset.arrange].join(' ')
          if (!ways) { wrong.push(name + ' has nothing to say'); continue }
          const isWhole = () => ways.scrollHeight <= ways.clientHeight + 1
          await wait(60); await until(isWhole, 500); const { left, right, top, bottom } = box(ways)
          if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) wrong.push(name + ' reaches out of it: ' + JSON.stringify(box(ways)))
          else if (height > 600 && !isWhole()) wrong.push(name + ' is cut: ' + JSON.stringify([box(one), box(ways), ways.scrollHeight]))
          await key('KEY_Escape'); await until(() => !$('#arrange-ways'))
        }
        $('.arrange-body .primary').click(); await until(() => !$('#arranging'))
      }
      prefs.clearUserPref('custom.layout'); window.resizeTo(1320, 860); await wait(400); return wrong`)
    assert.deepEqual(wrong, [])
  })

  await t.test('a second window follows at once, and a small one of a page stays as it is', async () => {
    await browser.goto(`${browser.web.url}opens`)
    const seen = await run(`
      const other = OpenBrowserWindow(); await until(() => other.gBrowserInit?.delayedStartupFinished, 15000)
      const edgeIn = (win, id) => win.document.querySelector('.line > [data-part="' + id + '"]')?.closest('[data-edge]').dataset.edge
      const before = edgeIn(other, 'address')
      prefs.setStringPref('custom.layout', 'side'); await wait(300)
      const after = [edgeIn(other, 'address'), at('address')]
      const isArranging = other.document.documentElement.hasAttribute('arranging')
      other.close()
      const { left, top } = box(gBrowser.selectedBrowser)
      await press([left + 100, top + 60])
      const small = await until(() => [...Services.wm.getEnumerator('navigator:browser')].find(one => !one.toolbar.visible))
      if (!small) return { before, after, isArranging, small: 'none' }
      await small.delayedStartupPromise; await wait(500)
      const inSmall = [edgeIn(small, 'address'), edgeIn(small, 'controls'), small.document.querySelector('#sidebar-container').checkVisibility()]
      small.close(); prefs.clearUserPref('custom.layout'); await wait(200)
      return { before, after, isArranging, inSmall }`)
    assert.deepEqual(seen, { before: 'bar', after: ['left', 'left'], isArranging: false, inSmall: ['bar', 'bar', false] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
