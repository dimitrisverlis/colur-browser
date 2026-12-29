// The themes: that everything can be read in each of them, that a press changes the whole browser at once, and the drawings behind the home page, about
// which somebody can change everything. For photographs there is home-pictures.test.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'
import { skip } from './lib/keys.mjs'
import { complaints, trial } from './lib/window.mjs'

const content = path.join(root, 'overlay', 'browser', 'components', 'custom', 'content')
const ours = name => import(new URL(`file:///${path.join(content, name).replaceAll('\\', '/')}`))
const { coloursOf, contrast, ownTheme, read, THEMES, tonesOf, usual, write } = await ours('theme-colours.mjs')
const { detailsOf, drawingsOf, SCENES, spotsIn, THINGS, thingsIn } = await ours('theme-art.mjs')
const hex = colour => {
  const parts = /^rgba\((\d+), (\d+), (\d+), [\d.]+\)$/.exec(colour)
  return parts ? `#${parts.slice(1).map(part => Number(part).toString(16).padStart(2, '0')).join('')}` : colour
}

test('the usual colours are the same ones here and in the styles', () => {
  const styles = ['tokens', 'window', 'windows', 'box', 'strip', 'settings'].map(name => readFileSync(path.join(content, `${name}.css`), 'utf8')).join('\n')
  const short = colour => colour.replace(/#(\w)\1(\w)\2(\w)\3\b/g, '#$1$2$3')
  const wrong = []
  for (const [name, both] of Object.entries(usual)) {
    const found = [...styles.matchAll(new RegExp(`var\\(--theme-${name}, (light-dark\\((?:[^()]|\\([^()]*\\))*\\)|#\\w+)\\)`, 'g'))].map(([, one]) => one)
    const wanted = both[0] === both[1] ? [both[0], `light-dark(${both.join(', ')})`] : [`light-dark(${both.join(', ')})`]
    // The lists beside a page in the settings have a little less of this one.
    if (!found.length || !found.some(one => wanted.map(short).includes(short(one)))) wrong.push(`${name}: ${found[0]} and ${wanted[0]}`)
  }
  assert.deepEqual(wrong, [])
})

test('a colour comes back as it was, and what no screen can show keeps its hue', () => {
  for (const one of ['#0057f5', '#ffffff', '#000000', '#e11d48', '#0c1218', '#fbbf24']) assert.equal(write(read(one)), one)
  const loud = read(write({ light: 0.6, chroma: 0.4, hue: 150 }))
  assert.ok(Math.abs(loud.hue - 150) < 4 && Math.abs(loud.light - 0.6) < 0.02, JSON.stringify(loud))
})

test('everything can be read in every theme, also in one that somebody has made', () => {
  // Also with another colour around the page.
  const own = Array.from({ length: 36 }, (_, at) => [...[0, 45, 100].map(much => `${at * 10} ${much}`), ...[60, 100].map(much => `${at * 10} ${much} ${(at * 70) % 360} ${much}`)]).flat()
  const all = [...Object.entries(THEMES), ...own.map(words => [`own ${words}`, ownTheme(words)])]
  const wrong = []
  for (const [name, theme] of all) {
    const colours = theme ? coloursOf(theme) : usual
    const of = (part, at) => hex(colours[part][at])
    for (const at of [0, 1]) {
      const pairs = [
        ...['canvas', 'surface', 'side-solid', 'bar-solid', 'menu'].flatMap(ground => [['ink', ground, 10], ['ink-soft', ground, 4.5]]),
        ['accent', 'surface', 4.4], ['accent', 'canvas', 4.4], ['tone', 'surface', 4.4], ['chosen-ink', 'canvas', 5], ['glass-ink-soft', 'glass-solid', 6],
      ]
      for (const [ink, ground, least] of pairs) if (contrast(of(ink, at), of(ground, at)) < least) wrong.push(`${name}, ${at ? 'dark' : 'light'}: ${ink} on ${ground} ${contrast(of(ink, at), of(ground, at)).toFixed(1)}`)
      for (const button of ['primary', 'primary-hover', 'select']) if (contrast('#ffffff', of(button, at)) < 4.4) wrong.push(`${name}, ${at ? 'dark' : 'light'}: white on ${button}`)
      // Words stand on the drawing, too, however strong somebody has made it and in whichever colour.
      for (const how of [{}, { much: 30 }, { much: 200 }, { much: 200, hue: 40 }, { much: 200, hue: 110 }, { much: 200, hue: 265 }]) {
        const { tones, glow } = tonesOf(theme, how)[at]
        for (const [part, tone, inks] of [...tones.map((tone, step) => [`step ${step}`, tone, [['ink', 7], ['ink-soft', 4.3]]]), ['a large sun', glow, [['ink', 4.3]]]]) {
          for (const [ink, least] of inks) if (contrast(of(ink, at), tone) < least) wrong.push(`${name}, ${at ? 'dark' : 'light'}, ${JSON.stringify(how)}: ${ink} on ${part} ${contrast(of(ink, at), tone).toFixed(1)}`)
        }
      }
    }
  }
  assert.deepEqual(wrong, [])
})

test('each drawing can be drawn in every way that somebody can ask for', () => {
  const ways = [{}, { tall: 40 }, { tall: 220, size: 60 }, { tall: 220, size: 200 }, { size: 200, mix: 998, flip: true }, { much: 200, hue: 359, things: Object.keys(THINGS) }, { things: [] }]
  const wrong = []
  for (const scene of Object.keys(SCENES)) {
    for (const way of ways) {
      const details = detailsOf(JSON.stringify({ ...way, scene }))
      for (const drawing of drawingsOf('blue', null, details)) {
        const svg = decodeURIComponent(drawing.slice('url("data:image/svg+xml,'.length, -2))
        if (/NaN|undefined|null|Infinity/.test(svg)) wrong.push(`${scene} ${JSON.stringify(way)}: something is missing`)
        if (drawing.length > 120_000) wrong.push(`${scene} ${JSON.stringify(way)}: ${drawing.length} letters`)
      }
      for (const { id, x, y } of spotsIn('blue', details)) if (!(x >= 0 && x <= 1600 && y >= 0 && y <= 800)) wrong.push(`${scene} ${JSON.stringify(way)}: ${id} at ${x}, ${y}`)
    }
  }
  assert.deepEqual(wrong, [])
  // Another arrangement is really another one, and the same number is always the same.
  const drawn = (scene, mix) => drawingsOf('blue', null, detailsOf(JSON.stringify({ scene, mix })))[0]
  assert.deepEqual(Object.keys(SCENES).filter(scene => drawn(scene, 1) === drawn(scene, 0) || drawn(scene, 1) !== drawn(scene, 1)), [])
})

test('whatever makes no sense counts as not said', () => {
  const usually = detailsOf('')
  for (const words of ['{', 'null', '[]', '7', '"x"', '{"tall":"high","size":null,"scene":"constructor","things":"sun","spots":{"sun":[1]},"hue":"red","mix":-4,"flip":1}']) assert.deepEqual(detailsOf(words), usually, words)
  const far = detailsOf('{"tall":9999,"size":-3,"much":1e9,"mix":5000.7,"hue":720,"things":["boat","rocket","sun"],"spots":{"sun":[-50,99999],"a b":[1,2]}}')
  assert.deepEqual(far, { ...usually, tall: 220, size: 60, much: 200, mix: 999, hue: 359, things: ['sun', 'boat'], spots: { sun: [0, 800] } })
  // A boat needs water, and what somebody has chosen stays chosen until there is some.
  assert.deepEqual([thingsIn('blue', detailsOf('{"things":["boat","sun"]}')).are, thingsIn('sea', detailsOf('{"things":["boat","sun"]}')).are], [['sun'], ['sun', 'boat']])
})

const HELP = `
  const until = async (test, ms = 6000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const theme = value => value === undefined ? Services.prefs.getStringPref('custom.theme') : Services.prefs.setStringPref('custom.theme', value)
  const shown = (name, here = document) => { const one = here.createElement('i'); one.style.color = 'var(' + name + ')'; here.documentElement.append(one); const { color } = here.defaultView.getComputedStyle(one); one.remove(); return color }
  const row = id => $('.set-pane [data-setting="' + id + '"]')
  const look = async () => { if (!$('#settings')) openPreferences(); await until(() => $('.set-nav [data-section="look"]')); $('.set-nav [data-section="look"]').click(); await until(() => row('theme')) }
`

/** A sheet of paper with nothing on it. */
const LEAF = '%PDF-1.4\n1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj\n2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj\n3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF\n'

test('themes', { timeout: 110_000 }, async t => {
  const browser = await trial(t, { settings: { 'ui.systemUsesDarkTheme': 0 } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const inPage = name => browser.page(`const one = document.createElement('i'); one.style.color = 'var(' + args[0] + ', rgb(1, 2, 3))'; document.documentElement.append(one); const { color } = getComputedStyle(one); one.remove(); return color`, name)
  const rgb = one => `rgb(${[1, 3, 5].map(at => parseInt(one.slice(at, at + 2), 16)).join(', ')})`
  /** What the home page has behind it, as words. */
  const behind = async () => decodeURIComponent(await browser.page(`return getComputedStyle(document.body, '::before').backgroundImage`))

  await t.test('a press on one changes this window, every other one and the home page at once, and no page of the internet hears of it', async () => {
    const seen = await run(`
      const next = OpenBrowserWindow(); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise
      window.focus(); await look(); const before = shown('--look-accent'); await press(row('theme').querySelector('[data-value="forest"]')); await until(() => theme() === 'forest')
      const seen = { before, here: shown('--look-accent'), there: shown('--look-accent', next.document), edge: getComputedStyle(document.documentElement).outlineColor, checked: row('theme').querySelector('[aria-checked="true"]').dataset.value }
      next.close(); await wait(300); window.focus(); return seen`)
    const { accent, front } = coloursOf(THEMES.forest)
    assert.deepEqual(seen, { before: 'rgb(0, 87, 245)', here: rgb(accent[0]), there: rgb(accent[0]), edge: rgb(front[0]), checked: 'forest' })
    assert.equal(await inPage('--theme-accent'), 'rgb(1, 2, 3)')
    // Nor through frames of its own, in which it can read everything.
    const frames = await browser.page(`
      const seen = []
      for (const words of ['', '<p>Words</p>']) {
        const frame = document.createElement('iframe'), isThere = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }))
        if (words) frame.srcdoc = words
        document.body.append(frame); await isThere
        seen.push(frame.contentDocument.URL, frame.contentWindow.getComputedStyle(frame.contentDocument.documentElement).getPropertyValue('--theme-accent')); frame.remove()
      }
      return seen`)
    assert.deepEqual(frames, ['about:blank', '', 'about:srcdoc', ''])
    await browser.goto('about:home')
    assert.equal(await inPage('--look-accent'), rgb(accent[0]))
    assert.match(await browser.page(`return getComputedStyle(document.body, '::before').backgroundImage.slice(0, 40)`), /data:image\/svg/)
    // The one that is open changes too.
    await run(`theme('cherry'); await wait(300)`)
    assert.equal(await inPage('--look-accent'), rgb(coloursOf(THEMES.cherry).accent[0]))
    await run(`Services.prefs.setIntPref('ui.systemUsesDarkTheme', 1); await wait(400)`)
    assert.equal(await inPage('--look-accent'), rgb(coloursOf(THEMES.cherry).accent[1]))
    await run(`Services.prefs.setIntPref('ui.systemUsesDarkTheme', 0); theme('blue'); await wait(300)`)
    // The usual look has everything that the others have: a drawing of its own.
    assert.equal(await inPage('--look-accent'), 'rgb(0, 87, 245)')
    assert.equal(await behind(), decodeURIComponent(drawingsOf('blue', null)[0]))
  })

  await t.test('the drawing can be another one, with other measures, colours and things in it, and all of it comes back with one press', async () => {
    const seen = await run(`
      Services.prefs.clearUserPref('custom.settings.changes'); await look(); row('homePicture').querySelector('.look-actions button').click(); const win = await until(() => $('#backdrop')); $('#settings .glass-close').click(); await wait(200)
      const chosen = () => win.querySelector('.look-gallery [aria-checked="true"]').dataset.value, details = () => JSON.parse(Services.prefs.getStringPref('custom.home.drawing') || '{}'), button = words => [...win.querySelectorAll('button')].find(one => one.textContent === words)
      const first = [chosen(), button('As it was').checkVisibility(), win.querySelectorAll('.look-gallery .set-choice').length, [...win.querySelectorAll('.look-part [role="checkbox"]')].filter(one => one.checkVisibility()).map(one => one.textContent + one.ariaChecked).join(' ')]
      win.querySelector('.look-gallery [data-value="sea"]').click(); await wait(150); const boat = [...win.querySelectorAll('.look-part [role="checkbox"]')].find(one => one.textContent === 'Boat'), hasBoat = [boat.checkVisibility(), boat.ariaChecked]
      const rules = [...win.querySelectorAll('.look-parts input')]; rules[0].focus(); await key('VK_END'); await wait(80); rules[1].focus(); await key('VK_HOME'); await wait(80); rules[2].focus(); await key('VK_RIGHT'); await wait(80)
      button('Its own').click(); await wait(120); const hue = win.querySelectorAll('.look-mixer')[1].querySelector('input'); hue.focus(); await key('VK_HOME'); await wait(80); [...win.querySelectorAll('.look-part [role="checkbox"]')].find(one => one.textContent === 'Birds').click(); await wait(80); button('Arrange anew').click(); await wait(80); button('Mirror it').click(); await wait(150)
      return { first, hasBoat, details: details(), again: button('As it was').checkVisibility(), names: [...win.querySelectorAll('.look-handle')].map(one => one.title) }`)
    assert.deepEqual(seen, {
      first: ['theme', false, 16, 'Starsfalse Sun or moonfalse Cloudstrue Birdsfalse Kitefalse Balloonstrue'],
      hasBoat: [true, 'true'],
      details: { tall: 220, size: 60, much: 101, scene: 'sea', hue: 0, mix: 1, flip: true, things: ['birds', 'boat'] },
      again: true,
      names: ['Boat', 'Birds'],
    })
    assert.equal(await behind(), decodeURIComponent(drawingsOf('blue', null, detailsOf(JSON.stringify(seen.details)))[0]))
    const back = await run(`openPreferences('overview'); const undo = await until(() => all('.set-pane .set-row').find(one => one.querySelector('strong')?.textContent === 'Picture on the home page' && one.querySelector('.glass-button')?.textContent === 'Undo')); undo.querySelector('.glass-button').click(); await wait(300); $('#settings .glass-close').click(); return Services.prefs.getStringPref('custom.home.drawing')`)
    assert.equal(back, '')
    assert.equal(await behind(), decodeURIComponent(drawingsOf('blue', null)[0]))
  })

  await t.test('whatever is in the drawing can be pulled to another place, with the mouse and with the arrows', async () => {
    const seen = await run(`
      const win = $('#backdrop'), spots = () => JSON.parse(Services.prefs.getStringPref('custom.home.drawing') || '{}').spots, handle = name => [...win.querySelectorAll('.look-handle')].find(one => one.title === name), sheet = win.querySelector('.look-page').getBoundingClientRect()
      win.querySelector('.look-top [data-value="theme"]').focus(); const from = middle(handle('Balloons')); await drag(from, [sheet.left + sheet.width / 4, sheet.bottom - sheet.height / 2]); const { balloons } = spots()
      handle('Balloons').focus(); await key('VK_RIGHT'); await wait(60); await key('VK_UP', { shiftKey: true }); await wait(100); const moved = spots().balloons, stays = document.activeElement === handle('Balloons');
      [...win.querySelectorAll('button')].find(one => one.textContent === 'As it was').click(); await wait(200); const back = middle(handle('Balloons')); return { balloons, moved, stays, back: back.every((value, at) => Math.abs(value - from[at]) < 2), left: Services.prefs.getStringPref('custom.home.drawing') }`)
    assert.ok(Math.abs(seen.balloons[0] - 400) < 12 && Math.abs(seen.balloons[1] - 280) < 12, String(seen.balloons))
    assert.deepEqual([seen.moved, seen.stays, seen.back, seen.left], [[seen.balloons[0] + 20, seen.balloons[1] + 4], true, true, ''])
  })

  await t.test('without a picture the page has only the colours', async () => {
    await run(`$('#backdrop .look-top [data-value="none"]').click(); await wait(300)`)
    assert.equal(await behind(), 'none')
    await run(`$('#backdrop .look-top [data-value="theme"]').click(); await wait(200); $('#backdrop .glass-close').click(); await wait(200)`)
  })

  await t.test('the reader for PDF files has the same colours, also when they change', async () => {
    const of = async name => [await inPage('--look-accent'), rgb(coloursOf(THEMES[name]).accent[0])]
    const address = await run(`theme('olive'); const place = PathUtils.join(PathUtils.profileDir, 'leaf.pdf'); await IOUtils.writeUTF8(place, args[0]); return PathUtils.toFileURI(place)`, LEAF)
    await browser.goto(address)
    const [first, olive] = await of('olive')
    assert.equal(first, olive)
    await run(`theme('rose'); await wait(400)`)
    const [second, rose] = await of('rose')
    assert.equal(second, rose)
    // Somebody can go back to one that they have left before.
    await browser.goto('about:home')
    await run(`theme('stone'); await wait(300); gBrowser.goBack(); await wait(1500)`)
    const [third, stone] = await of('stone')
    assert.equal(third, stone)
    await run(`theme('blue'); await wait(400)`)
    assert.equal(await inPage('--look-accent'), 'rgb(0, 87, 245)')
    await browser.goto('about:home')
  })

  await t.test('whoever makes one of their own pulls two rules, also with the keyboard, and gets the same one again later', async () => {
    const seen = await run(`
      await look(); await press(row('theme').querySelector('[data-value="own"]')); await until(() => theme().startsWith('own ')); const first = theme(), rules = await until(() => { const all = [...row('theme').querySelectorAll('input')]; return all.length === 2 && all })
      rules[0].focus(); for (let n = 0; n < 5; n++) await key('VK_RIGHT'); await until(() => theme() === 'own 195 60'); const second = theme()
      rules[1].focus(); await key('VK_HOME'); await until(() => theme().endsWith(' 0')); const grey = theme(), colour = shown('--look-primary')
      await key('VK_END'); await until(() => theme().endsWith(' 100')); const strong = theme()
      theme('sea'); await wait(200); const without = row('theme').querySelectorAll('input').length; await press(row('theme').querySelector('[data-value="own"]')); await wait(200); return { first, second, grey, colour, strong, without, again: theme() }`)
    assert.deepEqual(seen, { first: 'own 190 60', second: 'own 195 60', grey: 'own 195 0', colour: rgb(coloursOf(ownTheme('195 0')).primary[0]), strong: 'own 195 100', without: 0, again: 'own 195 100' })
  })

  await t.test('another colour around the page has two rules of its own, and goes again with one press', async () => {
    const seen = await run(`
      await look(); Services.prefs.setStringPref('custom.theme.own', '190 60'); theme('own 190 60'); await until(() => row('theme').querySelectorAll('input').length === 2)
      const button = row('theme').querySelector('.set-mixer button'), before = shown('--look-bar'); button.click(); await until(() => theme().split(' ').length === 5); await wait(200); const two = theme(), rules = row('theme').querySelectorAll('input').length, side = shown('--look-bar') !== before
      const [,, hue] = row('theme').querySelectorAll('input'); hue.focus(); await key('VK_RIGHT'); await until(() => theme() !== two); const pulled = theme()
      button.click(); await until(() => theme().split(' ').length === 3); await wait(200); return { two, rules, side, pulled, one: theme(), left: row('theme').querySelectorAll('input').length, same: shown('--look-bar') === before }`)
    assert.deepEqual(seen, { two: 'own 190 60 350 60', rules: 4, side: true, pulled: 'own 190 60 351 60', one: 'own 190 60', left: 2, same: true })
  })

  await t.test('the arrows lead from one to the next, and what was there before comes back with one press', async () => {
    const seen = await run(`
      theme('blue'); Services.prefs.clearUserPref('custom.settings.changes'); await look(); const cards = [...row('theme').querySelectorAll('[role="radio"]')]; await until(() => cards[0].tabIndex === 0)
      cards[0].focus(); await key('VK_RIGHT'); await key('VK_RIGHT'); const at = document.activeElement.dataset.value; await key('VK_RETURN'); await wait(300); const now = theme(), stops = cards.filter(one => one.tabIndex === 0).length
      $('.set-nav [data-section="overview"]').click(); const undo = await until(() => all('.set-pane .set-row').find(one => one.querySelector('strong')?.textContent === 'Theme' && one.querySelector('.glass-button')?.textContent === 'Undo')); undo.querySelector('.glass-button').click(); await wait(300); return { at, now, stops, back: theme(), count: cards.length }`)
    assert.deepEqual(seen, { at: 'forest', now: 'forest', stops: 1, back: 'blue', count: 13 })
  })

  await t.test('the menu has them as dots, and a name that nobody knows is the usual look', async () => {
    const seen = await run(`
      $('#settings .glass-close').click(); await press('#rail-brand'); await until(() => $('#menu [data-setting="theme"]')); const dots = [...document.querySelectorAll('#menu .set-dot')]; dots[1].click(); await wait(200); const now = theme(), names = dots.slice(0, 2).map(one => one.ariaLabel)
      await key('VK_ESCAPE'); await wait(200); theme('nothing like it'); await wait(200); const colour = shown('--look-accent'); theme('blue'); return { count: dots.length, now, names, colour }`)
    assert.deepEqual(seen, { count: 13, now: 'sea', names: ['Sky', 'Sea'], colour: 'rgb(0, 87, 245)' })
  })

  await t.test('in a private window the line stays violet', async () => {
    const seen = await run(`
      theme('forest'); const next = OpenBrowserWindow({ private: true }); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(900)
      const edge = next.getComputedStyle(next.document.documentElement).outlineColor; next.close(); await wait(300); window.focus(); theme('blue'); return edge`)
    // A window that is not in front has a grey line in each theme.
    assert.ok(['rgb(125, 100, 196)', 'rgb(109, 40, 217)', ...coloursOf(THEMES.forest).quiet.map(rgb)].includes(seen), seen)
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('a setting that makes no sense does not keep the rest of the browser from beginning', { timeout: 60_000 }, async t => {
  // Every object has something of that name.
  const browser = await trial(t, { settings: { 'custom.theme': 'constructor', 'custom.shape.corners': 'toString', 'custom.layout': 'valueOf' } })
  await browser.goto('about:home')
  // The page gets its places only from a part of the browser that begins after the themes.
  assert.equal(await browser.page(`for (let n = 0; n < 80 && !document.querySelector('.places'); n++) await new Promise(resolve => setTimeout(resolve, 50)); return Boolean(document.querySelector('.places'))`), true)
  assert.equal(await browser.hands("return $('#page-name').checkVisibility()"), true)
  assert.deepEqual(await complaints(browser), [])
})

test('the guide asks for the theme and for the picture, and shows both at once behind itself', { timeout: 60_000 }, async t => {
  const browser = await launch({ visible: 'hidden', settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': false, 'ui.prefersReducedMotion': 1, 'ui.systemUsesDarkTheme': 0 } })
  t.after(() => browser.close())
  const run = code => browser.chrome(`const $ = name => document.querySelector(name), wait = ms => new Promise(resolve => setTimeout(resolve, ms)), until = async (test, ms = 9000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }, step = () => $('#guide .guide-page')?.dataset.step, on = async () => { const before = step(); $('#guide .guide-foot button:last-child').click(); await until(() => step() !== before); await wait(60) }; ${code}`)
  const seen = await run(`
    await until(step); window.resizeTo(1320, 860); await wait(300); const steps = {}
    while (step() !== 'start') { const page = $('#guide .guide-page'); steps[step()] = page.scrollHeight - page.clientHeight; if (step() === 'theme') { $('#guide [data-value="sunset"]').click(); $('#guide [data-value="dark"]').click(); await wait(200) } if (step() === 'picture') { $('#guide .look-actions button').click(); await until(() => $('#backdrop')); $('#backdrop .look-gallery [data-value="island"]').click(); await wait(150); $('#backdrop .glass-close').click(); await wait(150) } await on() }
    return { steps, theme: Services.prefs.getStringPref('custom.theme'), dark: Services.prefs.getIntPref('ui.systemUsesDarkTheme'), drawing: Services.prefs.getStringPref('custom.home.drawing') }`)
  // Whether there is another browser depends on the computer.
  delete seen.steps.moving
  assert.deepEqual(seen, { steps: { welcome: 0, easy: 0, ...(!skip && { passwords: 0 }), theme: 0, picture: 0, arrangement: 0 }, theme: 'sunset', dark: 1, drawing: '{"scene":"island"}' })
  assert.deepEqual(await complaints(browser), [])
})
