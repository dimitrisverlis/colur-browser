// The themes: that everything can be read in each of them, that a press changes the whole browser at once, and the picture behind the home page.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const content = path.join(root, 'overlay', 'browser', 'components', 'custom', 'content')
const { coloursOf, contrast, ownTheme, read, THEMES, tonesOf, usual, write } = await import(new URL(`file:///${path.join(content, 'theme-colours.mjs').replaceAll('\\', '/')}`))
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
  const own = Array.from({ length: 36 }, (_, at) => [0, 45, 100].map(much => `${at * 10} ${much}`)).flat()
  const all = [...Object.entries(THEMES).filter(([, theme]) => theme), ...own.map(words => [`own ${words}`, ownTheme(words)])]
  const wrong = []
  for (const [name, theme] of all) {
    const colours = coloursOf(theme)
    const of = (part, at) => hex(colours[part][at])
    for (const at of [0, 1]) {
      const pairs = [
        ...['canvas', 'surface', 'side-solid', 'bar-solid', 'menu'].flatMap(ground => [['ink', ground, 10], ['ink-soft', ground, 4.5]]),
        ['accent', 'surface', 4.4], ['accent', 'canvas', 4.4], ['tone', 'surface', 4.4], ['chosen-ink', 'canvas', 5], ['glass-ink-soft', 'glass-solid', 6],
      ]
      for (const [ink, ground, least] of pairs) if (contrast(of(ink, at), of(ground, at)) < least) wrong.push(`${name}, ${at ? 'dark' : 'light'}: ${ink} on ${ground} ${contrast(of(ink, at), of(ground, at)).toFixed(1)}`)
      for (const button of ['primary', 'primary-hover', 'select']) if (contrast('#ffffff', of(button, at)) < 4.4) wrong.push(`${name}, ${at ? 'dark' : 'light'}: white on ${button}`)
      // Words stand on the drawing, too.
      for (const tone of tonesOf(theme)[at].tones) if (contrast(of('ink', at), tone) < 7) wrong.push(`${name}, ${at ? 'dark' : 'light'}: ink on the drawing ${contrast(of('ink', at), tone).toFixed(1)}`)
    }
  }
  assert.deepEqual(wrong, [])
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
    assert.deepEqual([await inPage('--look-accent'), await browser.page(`return getComputedStyle(document.body, '::before').backgroundImage`)], ['rgb(0, 87, 245)', 'none'])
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
    assert.deepEqual(seen, { count: 13, now: 'sea', names: ['Blue', 'Sea'], colour: 'rgb(0, 87, 245)' })
  })

  /** A window of Windows for choosing a file that answers by itself with \`window.chosen\`, or with nothing. */
  const PICKER = `
    if (!window.answer) {
      window.answer = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilters() {}, appendFilter() {}, get file() { const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); file.initWithPath(window.chosen); return file }, open: heard => { window.asked = (window.asked ?? 0) + 1; (heard.done ?? heard).call(heard, window.chosen ? Ci.nsIFilePicker.returnOK : Ci.nsIFilePicker.returnCancel) } }
      Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => window.answer.QueryInterface(kind) })
    }
    const mode = () => Services.prefs.getStringPref('custom.home.picture'), place = name => PathUtils.join(PathUtils.profileDir, name)
    const paint = async (name, colour, width = 3000, height = 1800) => { const canvas = document.createElement('canvas'); Object.assign(canvas, { width, height }); const pen = canvas.getContext('2d'); pen.fillStyle = colour; pen.fillRect(0, 0, width, height); const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); await IOUtils.write(place(name), new Uint8Array(await blob.arrayBuffer())); return place(name) }
    const pressOn = value => row('homePicture').querySelector('[data-value="' + value + '"]').click();`

  await t.test('a photograph of the person stands behind the home page, as large as any screen needs it, and their file stays as it is', async () => {
    const seen = await run(`${PICKER}
      const isNoted = () => Services.prefs.getStringPref('custom.settings.changes', '[]').includes('homePicture')
      await look(); window.chosen = null; pressOn('own'); await wait(300); const without = [mode(), window.asked, isNoted()]
      await IOUtils.writeUTF8(place('letter.jpg'), 'no picture at all'); window.chosen = place('letter.jpg'); pressOn('own'); await until(() => $('#toast:not([hidden])')); const words = $('#toast > span:not(.glass-icon)').textContent, broken = mode()
      window.chosen = await paint('red.png', '#c02020'); const { size, lastModified } = await IOUtils.stat(window.chosen); pressOn('own'); await until(() => mode() === 'own')
      const after = await IOUtils.stat(window.chosen), image = new Image(); image.src = URL.createObjectURL(await File.createFromFileName(place('home-picture.webp'))); await image.decode()
      return { without, words, broken, isNoted: isNoted(), same: after.size === size && after.lastModified === lastModified, wide: [image.naturalWidth, image.naturalHeight] }`)
    assert.deepEqual(seen, { without: ['theme', 1, false], words: 'This picture does not open. Try another one.', broken: 'theme', isNoted: true, same: true, wide: [2560, 1536] })
    const behind = () => browser.page(`
      for (let n = 0; n < 60 && !getComputedStyle(document.body, '::before').backgroundImage.includes('blob:'); n++) await new Promise(resolve => setTimeout(resolve, 50))
      const address = /blob:[^"]+/.exec(getComputedStyle(document.body, '::before').backgroundImage)?.[0]; if (!address) return null
      const image = new Image(); image.src = address; await image.decode(); const pen = new OffscreenCanvas(1, 1).getContext('2d'); pen.drawImage(image, 0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].map(one => Math.round(one / 16))`)
    assert.deepEqual(await behind(), [12, 2, 2, 16])
    // Another one takes its place on the page that is open.
    await run(`${PICKER} window.chosen = await paint('green.png', '#20a020', 640, 400); await look(); const again = [...row('homePicture').querySelectorAll('button')].at(-1); await wait(1100); again.click(); await wait(1200)`)
    assert.deepEqual(await behind(), [2, 10, 2, 16])
    // Whoever does not want any has none, and the theme keeps its colours.
    await run(`${PICKER} theme('sea'); pressOn('none'); await until(() => mode() === 'none'); await wait(300)`)
    assert.deepEqual([await browser.page(`return getComputedStyle(document.body, '::before').display`), await inPage('--look-accent')], ['none', rgb(coloursOf(THEMES.sea).accent[0])])
  })

  await t.test('in a private window nothing of it is behind the page, and its line stays violet', async () => {
    const seen = await run(`
      Services.prefs.setStringPref('custom.home.picture', 'own'); theme('forest'); const next = OpenBrowserWindow({ private: true }); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(900)
      const edge = next.getComputedStyle(next.document.documentElement).outlineColor; next.close(); await wait(300); window.focus(); return edge`)
    // A window that is not in front has a grey line in each theme.
    assert.ok(['rgb(125, 100, 196)', ...coloursOf(THEMES.forest).quiet.map(rgb)].includes(seen), seen)
    await browser.goto('about:privatebrowsing')
    assert.equal(await browser.page(`return getComputedStyle(document.body, '::before').content`), 'none')
    await run(`Services.prefs.clearUserPref('custom.home.picture'); theme('blue')`)
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual((await complaints(browser)).filter(one => !one.includes('No picture that can be drawn')), []))
})
