// Printing, and the questions about files and links that belong to other programs. The printers here do not exist, so
// nothing can ever come out of a real one, and the only programs that open are pages of our own small website.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { complaints, trial } from './lib/window.mjs'

/** An article that needs this many pages of paper. */
const article = (title, pages, head = '') =>
  `<!doctype html><html lang="en"><title>${title}</title>${head}<style>section { height: 5in } section + section { break-before: page }</style><article><h1>${title}</h1>${`<section>${'<p>Some words that stand on this page, take their room on the paper, and are many enough to be an article.</p>'.repeat(6)}</section>`.repeat(pages)}</article></html>`
/** What this system can start by itself. */
const PROGRAM = process.platform === 'win32' ? 'setup.exe' : 'setup.jar'
const PAGES = {
  '/article': article('Page to print', 3),
  '/book': article('Page of a book', 43),
  '/news': article('Page of news', 3, '<meta http-equiv="refresh" content="2">'),
  '/links': `<!doctype html><title>Page with links</title><a id="boat" href="web+boat:naxos">boat</a> <a id="car" href="web+car:red">car</a>`,
  '/boats': '<title>Page of boats</title>',
  '/cars': '<title>Page of cars</title>',
  '/things.thing': { type: 'application/x-thing', body: 'things' },
  '/others.thing': { type: 'application/x-thing', body: 'others' },
  [`/${PROGRAM}`]: { type: 'application/x-msdownload', body: 'MZ' },
}

/** What stands in for the printers, for the windows of Windows, and for printing itself. */
const PRINTERS = `
  window.printed = []
  window.imitated ??= []
  // The printer's own window: it is only written down that somebody asked for it, and nobody prints from there.
  PrintUtils.handleSystemPrintDialog = async (win, hasSelection, { printerName }) => { window.itsWindow = printerName; return false }
  const imitate = (printers, { usual = printers[0]?.name ?? '', takes = 0, fails = null } = {}) => {
    for (const one of imitated.splice(0)) Services.obs.removeObserver(one, 'document-element-inserted')
    const service = Cc['@mozilla.org/gfx/printsettings-service;1'].getService(Ci.nsIPrintSettingsService)
    const begin = win => {
      const papers = Cc['@mozilla.org/gfx/printerlist;1'].createInstance(Ci.nsIPrinterList).fallbackPaperList
      const list = printers.map(({ name, colour, sides, paper = 'iso_a4', isOff }) => ({
        name,
        supportsColor: Promise.resolve(colour),
        supportsMonochrome: Promise.resolve(true),
        supportsDuplex: Promise.resolve(sides),
        QueryInterface: ChromeUtils.generateQI([Ci.nsIPrinter]),
        get printerInfo() {
          return papers.then(all => {
            if (isOff) throw new Error('switched off')
            const { id, width, height } = all.map(one => one.QueryInterface(Ci.nsIPaper)).find(one => one.id === paper)
            const defaultSettings = Object.assign(service.createNewPrintSettings(), { printerName: name, toFileName: '', outputDestination: Ci.nsIPrintSettings.kOutputDestinationPrinter, paperSizeUnit: Ci.nsIPrintSettings.kPaperSizeMillimeters, paperId: id, paperWidth: (width * 25.4) / 72, paperHeight: (height * 25.4) / 72 })
            return { paperList: all, defaultSettings, QueryInterface: ChromeUtils.generateQI([Ci.nsIPrinterInfo]) }
          })
        },
      }))
      const picker = {
        init() {},
        appendFilter() {},
        get file() { const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); file.initWithPath(window.picked); return file },
        open: answer => answer(window.picked ? 0 : 1),
      }
      const found = { get printers() { return new Promise(resolve => win.setTimeout(resolve, takes, list)) }, fallbackPaperList: papers, systemDefaultPrinterName: usual }
      const parts = { '@mozilla.org/gfx/printerlist;1': found, '@mozilla.org/filepicker;1': picker }
      const real = win.Cc
      Object.defineProperty(win, 'Cc', { value: new Proxy({}, { get: (_, name) => (parts[name] ? { createInstance: () => parts[name] } : real[name]) }) })
      const sheets = win.docShell.chromeEventHandler.parentElement.querySelector('print-preview')
      const { get } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sheets), 'currentBrowsingContext')
      Object.defineProperty(sheets, 'currentBrowsingContext', {
        get: () => ({
          async print(settings) {
            const { printerName: printer, numCopies: copies, pageRanges: pages, printInColor: colour, duplex } = settings
            printed.push({ printer, copies, pages, colour, duplex })
            if (fails) throw Components.Exception('', Cr[fails])
            if (printer === PrintUtils.SAVE_TO_PDF_PRINTER) await get.call(sheets).print(settings)
          },
        }),
      })
    }
    const watch = page => { if (page.documentURI === 'chrome://global/content/print.html') page.addEventListener('DOMContentLoaded', () => begin(page.defaultView), { once: true }) }
    imitated.push(watch)
    Services.obs.addObserver(watch, 'document-element-inserted')
  }
`

const HELP = `
  const frame = () => $('.printSettingsBrowser')
  const part = selector => frame().contentDocument.querySelector(selector)
  const parts = selector => [...frame().contentDocument.querySelectorAll(selector)]
  const isIn = element => element.getClientRects().length > 0
  const view = () => frame().contentWindow.PrintEventHandler.viewSettings
  /** Until the engine has taken over the last change and drawn the sheets for it. */
  const drawn = async () => {
    const isBusy = () => {
      const work = frame()?.contentWindow.PrintEventHandler
      const tasks = [work?._delayedSettingsChangeTask, work?._updatePrintPreviewTask]
      return !tasks[1] || tasks.some(task => task.isArmed || task.isRunning) || $('.previewStack').hasAttribute('rendering')
    }
    await wait(80)
    for (let n = 0; n < 400 && isBusy(); n++) await wait(25)
    await wait(120)
  }
  const isPrintOpen = () => all('print-preview').length
  const closePrint = async () => { $('.printDialogBox .glass-close')?.click(); for (let n = 0; n < 60 && isPrintOpen(); n++) await wait(25) }
  const openPrint = async () => {
    await closePrint()
    gBrowser.selectedBrowser.focus()
    await key('p', { accelKey: true })
    await drawn()
    // The keyboard comes a moment after the sheets.
    for (let n = 0; n < 40 && !frame().contentDocument.activeElement.id; n++) await wait(25)
  }
  /** Presses a choice, a button or a switch by the words on it. */
  const click = name => {
    const found = parts('label, button, summary').find(one => isIn(one) && one.textContent.trim().startsWith(name))
    if (!found) throw new Error('Nothing says ' + name)
    found.click()
  }
  const fill = (selector, value) => { const field = part(selector); field.value = value; field.dispatchEvent(new (frame().contentWindow.Event)('input', { bubbles: true })) }
  const paper = () => part('#paper-count').textContent
  const button = () => part('#print-button').textContent
  /** A button of the bar under the sheets. */
  const bar = id => $('printpreview-pagination').shadowRoot.getElementById(id)
  /** Goes to this page with one of the buttons there. The preview says a moment later which page it shows. */
  const goTo = async (id, page) => { bar(id).click(); for (let n = 0; n < 80 && $('.printPreviewBrowser').getAttribute('current-page') !== page; n++) await wait(50); await wait(50) }
  const said = async () => { for (let n = 0; n < 60 && ($('#toast')?.hidden ?? true); n++) await wait(50); return $('#toast > span:not(.glass-icon)')?.textContent }
  const isArticle = async () => { for (let n = 0; n < 60 && !gBrowser.selectedBrowser.isArticle; n++) await wait(100) }
`

const LASER = { name: 'Laser', colour: false, sides: true }
const PHOTO = { name: 'Photo', colour: true, sides: false }

/** How many pages a PDF has, and how large its paper is in points. */
function look(file) {
  const data = readFileSync(file)
  const text = data.toString('latin1')
  const parts = [text]
  for (const { index, 0: start } of text.matchAll(/stream\r?\n/g)) {
    const from = index + start.length
    try {
      parts.push(inflateSync(data.subarray(from, text.indexOf('endstream', from))).toString('latin1'))
    } catch {
      // Not every part of it is packed.
    }
  }
  const all = parts.join('\n')
  const [, width, height] = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(all)
  return { pages: all.match(/\/Type\s*\/Page(?![s\w])/g).length, size: [Math.round(width), Math.round(height)] }
}

test('printing', { timeout: 180_000 }, async t => {
  const browser = await trial(t, { pages: PAGES })
  const folder = path.join(browser.profile, 'made')
  mkdirSync(folder)
  /** Opens the window with these printers. */
  const start = (printers, code, how = {}, ...args) => browser.hands(`${PRINTERS}${HELP} imitate(args.shift(), args.shift()); await openPrint(); ${code}`, printers, how, ...args)
  const go = (code, ...args) => browser.hands(HELP + code, ...args)
  const step = (name, run, wanted) => t.test(name, async () => assert.deepEqual(await run(), wanted))

  await browser.goto(`${browser.web.url}article`)
  await step('it says what will happen before it does', () => start([LASER, PHOTO], `return [$('.printDialogBox h2').firstChild.data, button(), paper(), frame().contentDocument.activeElement.id, part('#printer-note').textContent]`), ['Print', 'Print 3 pages', 'Needs 3 sheets of paper', 'print-button', 'The main printer of this computer'])
  await step('copies and both sides of the paper are counted', () => go(`part('[data-step="1"]').click(); click('More'); await wait(200); click('Both, like a book'); await drawn(); return [button(), paper()]`), ['Print 3 pages, 2 times', 'Needs 4 sheets of paper'])
  await step('only the page in view, wherever one has gone', () => go(`await goTo('navigateNext', '2'); click('Only page 2'); await drawn(); return [button(), view().pageRanges]`), ['Print 1 page, 2 times', [2, 2]])
  await step('of several pages on one sheet, those are the ones', () => go(`click('All'); click('2'); await drawn(); const both = [button(), paper()]; await goTo('navigateHome', '1'); click('Only pages 1-2'); await drawn(); return [...both, view().pageRanges]`), ['Print 3 pages, 2 times', 'Needs 2 sheets of paper', [1, 2]])
  await step('a page that is not needed is left out, and one goes on from there', () => go(`click('All'); click('1'); await drawn(); await goTo('navigateNext', '2'); bar('without').click(); await drawn(); await wait(400); return [button(), view().pageRanges, part('#custom-range').value, $('.printPreviewBrowser').getAttribute('current-page')]`), ['Print 2 pages, 2 times', [1, 1, 3, 3], '1,3', '2'])
  await step('every second page, also when a change makes more pages', () => go(`click('Odd'); await drawn(); const before = [part('#every-second').textContent, view().pageRanges]; click('My own'); await wait(100); fill('#percent-scale', '200'); fill('#paper-size-picker', 'iso_a5'); await drawn(); await drawn(); const now = view().pageRanges; click('As it fits'); fill('#paper-size-picker', 'iso_a4'); click('All'); await drawn(); return [...before, now.length > before[1].length, now.every(page => page % 2)]`), ['1, 3, 5…', [1, 1, 3, 3], true, true])
  await step('Enter sends it to the chosen printer, and one hears of it', () => go(`fill('#printer-picker', 'Photo'); await drawn(); click('Black and white'); await drawn(); part('#print-button').focus(); await key('VK_RETURN'); return [await said(), printed, isPrintOpen(), Services.prefs.getStringPref('print_printer')]`), ['Sent to the printer “Photo”', [{ printer: 'Photo', copies: 2, pages: [], colour: false, duplex: 0 }], 0, 'Photo'])

  await t.test('every setting of the engine can be reached', async () => {
    const changes = [
      [`click('Sideways')`, `view().orientation`, 1],
      [`fill('#paper-size-picker', 'iso_a5')`, `view().paperId`, 'iso_a5'],
      [`click('4')`, `view().numPagesPerSheet`, 4],
      [`click('My own'); await wait(200); part('#scale [data-step="-10"]').click()`, `[view().shrinkToFit, Math.round(view().scaling * 100)]`, [false, 90]],
      [`parts('[data-list="margins-picker"] label').at(-1).click(); await wait(200); fill('#custom-margin-top', '20')`, `[view().margins, view().marginTop.toFixed(2)]`, ['custom', '0.79']],
      [`click('Title and date')`, `view().printFootersHeaders`, false],
      [`click('Background of the page')`, `view().printBackgrounds`, true],
      [`click('Only the text')`, `[view().sourceVersion, $('.previewStack').getAttribute('previewtype'), $('.previewStack').hasAttribute('rendering')]`, ['simplified', 'simplified', false]],
    ]
    await browser.hands(`${HELP} await isArticle()`)
    await start([LASER, PHOTO], '')
    for (const [change, now, wanted] of changes) assert.deepEqual(await go(`${change}; await drawn(); return ${now}`), wanted, change)
    const asked = await go(`part('#open-its-window').click(); await wait(500); return [window.itsWindow, getComputedStyle($('.printDialogBox')).visibility, frame().contentDocument.activeElement.id, part('#print-button').disabled]`)
    assert.deepEqual(asked, ['Photo', 'visible', 'open-its-window', false], 'the printer’s own window, and back from it')
  })

  await step('what stayed changed since the last time is said, and can be put back', () => start([PHOTO], `const before = part('#more-note').textContent; part('#more-settings').open = true; await wait(200); part('#reset').click(); await drawn(); await drawn(); const { orientation, paperId, scaling, margins, printBackgrounds, printFootersHeaders } = view(); return [before.startsWith('Changed: sideways, paper A5, size 90%'), part('#more-note').textContent.startsWith('Changed'), orientation, paperId, scaling, margins, printBackgrounds, printFootersHeaders]`), [true, false, 0, 'iso_a4', 1, 'default', false, true])
  await step('the main button stays in sight while the keyboard goes through everything', () => go(`const places = new Set(); let steps = 0; for (const one of parts('input, select, button, summary')) if (isIn(one) && !one.disabled) { one.focus(); await wait(10); steps++; places.add(Math.round(part('#print-button').getBoundingClientRect().top)) } return [steps > 20, places.size]`), [true, 1])
  await step('a wrong number is explained, and nothing can be printed', () => start([LASER], `click('Some'); await wait(200); fill('#custom-range', '2-9'); await wait(900); const wrong = [parts('.mistake').find(isIn)?.textContent.startsWith('Type numbers from 1 to'), part('#print-button').disabled]; fill('#custom-range', '2'); await drawn(); return [...wrong, parts('.mistake').some(isIn), part('#print-button').disabled, button()]`), [true, true, false, false, 'Print 1 page'])
  await step('Escape closes it', () => go(`await key('VK_ESCAPE'); await wait(600); return [isPrintOpen(), printed.length]`), [0, 0])

  await t.test('a PDF of the same pages, and the printer stays', async () => {
    const file = path.join(folder, 'pages.pdf')
    const seen = await start([LASER], `window.picked = null; click('Some'); await wait(200); fill('#custom-range', '1'); await drawn(); click('Save as PDF'); await wait(500); const not = [isPrintOpen(), part('#print-button').disabled]; window.picked = args[0]; fill('#custom-range', '2-3'); click('Save as PDF'); const words = await said(); return [...not, words, $('#toast button').textContent, Services.prefs.getStringPref('print_printer')]`, {}, file)
    assert.deepEqual(seen, [1, false, 'The PDF is saved', 'Open', 'Photo'])
    assert.deepEqual(look(file), { pages: 2, size: [596, 842] }, 'also with what was typed just before')
    const opened = await go(`$('#toast button').click(); const now = () => gBrowser.selectedBrowser.currentURI.spec; for (let n = 0; n < 60 && !now().endsWith('pages.pdf'); n++) await wait(50); await wait(900); return [now().split('/').at(-1), gBrowser.contentPrincipal.originNoSuffix]`)
    assert.deepEqual(opened, ['pages.pdf', 'resource://pdf.js'], 'it opens as a page of this browser')
    const again = await start([LASER], `const seen = [button(), $('.previewStack').hasAttribute('rendering'), isIn(part('#margins')), isIn(part('#headers-footers'))]; await closePrint(); gBrowser.removeTab(gBrowser.selectedTab); return seen`)
    assert.deepEqual(again, ['Print 2 pages', false, true, false], 'it can be printed too, without a switch that would do nothing')
  })

  await step('the printer of last time is gone', () => start([LASER], `return [part('#printer-note').textContent, button()]`), ['“Photo” was not found. This one is chosen in its place.', 'Print 3 pages'])
  await step('the printer of last time does not answer', () => start([LASER, { ...PHOTO, isOff: true }], `return [part('#printer-note').textContent, view().printerName, part('#print-button').disabled]`), ['“Photo” does not answer. See if it is switched on. This one is chosen in its place.', 'Laser', false])
  await step('neither does the one that is chosen now, and the last one stays', () => go(`fill('#printer-picker', 'Photo'); await drawn(); await drawn(); return [part('#printer-note').textContent.startsWith('“Photo” does not answer'), part('#printer-picker').value, view().printerName, part('#print-button').disabled]`), [true, 'Laser', 'Laser', false])
  await step('paper of another country', () => start([{ ...LASER, name: 'Office', paper: 'na_letter' }], `const now = part('#advice p')?.textContent; click('Change to A4'); await drawn(); return [now, view().paperId, part('#advice').textContent]`), ['The paper is set to US Letter. The usual one here is A4.', 'iso_a4', ''])
  await step('without a printer it becomes a file', () => start([], `return [part('#printer-note').textContent.startsWith('No printer was found'), part('#printer-picker').selectedOptions[0].textContent, button(), isIn(part('#save-pdf'))]`), [true, 'PDF file', 'Save as PDF', false])
  await step('whoever closes the window of Windows is not told that something is broken', () => start([LASER], `$('#toast').hidden = true; click('Print 3 pages'); await wait(900); const quiet = $('#toast').hidden; return [printed.length, isPrintOpen(), quiet]`, { fails: 'NS_ERROR_ABORT' }), [1, 0, true])
  await step('but a printer that fails is', () => start([LASER], `click('Print 3 pages'); return [(await said()).startsWith('It was not printed.'), isPrintOpen()]`, { fails: 'NS_ERROR_GFX_PRINTER_STARTDOC' }), [true, 0])
  await step('the cross works while the printers are still being looked for', () => browser.hands(`${PRINTERS}${HELP} imitate(args[0], { takes: 4000 }); gBrowser.selectedBrowser.focus(); await key('p', { accelKey: true }); await wait(800); const before = isPrintOpen(); await closePrint(); return [before, isPrintOpen()]`, [LASER]), [1, 0])
  await step('Ctrl P pressed again and again opens only one', () => browser.hands(`${PRINTERS}${HELP} imitate(args[0]); gBrowser.selectedBrowser.focus(); for (let n = 0; n < 4; n++) hands.synthesizeKey('p', { accelKey: true }, window); await drawn(); await wait(500); const open = [isPrintOpen(), button(), frame().contentDocument.activeElement.id]; await closePrint(); return [...open, isPrintOpen()]`, [LASER]), [1, 'Print 3 pages', 'print-button', 0])

  await browser.goto(`${browser.web.url}news`)
  await step('a page that loads itself anew does not take it away', () => start([LASER], `let loaded = 0; gBrowser.addTabsProgressListener({ onLocationChange: () => loaded++ }); for (let n = 0; n < 60 && !loaded; n++) await wait(100); await wait(300); click('Only page 1'); await drawn(); const seen = [loaded > 0, isPrintOpen(), button()]; await closePrint(); return seen`), [true, 1, 'Print 1 page'])

  await browser.goto(`${browser.web.url}book`)
  await step('very many sheets are asked about, with ways out', async () => {
    await go('await isArticle()')
    return start([PHOTO], `const { textContent } = part('#advice p'); const ways = parts('#advice button').map(one => one.textContent); part('#advice button').click(); await drawn(); return [textContent, ways, button(), part('#advice').textContent]`)
  }, ['This is 43 sheets of paper. Do you want them all?', ['Only page 1', 'Only the text'], 'Print 1 page', ''])
  await step('the text of a page has the address of that page on the paper', async () => {
    await browser.goto(`${browser.web.url}article`)
    await go(`await isArticle(); gBrowser.selectedBrowser.sendMessageToActor('Reader:ToggleReaderMode', {}, 'AboutReader'); for (let n = 0; n < 80 && !gBrowser.selectedBrowser.currentURI.spec.startsWith('about:reader'); n++) await wait(50); await wait(800)`)
    return start([LASER], `return [gBrowser.selectedBrowser.currentURI.spec.startsWith('about:reader'), new URL(frame().contentWindow.PrintEventHandler.settings.docURL).pathname]`)
  }, [true, '/article'])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

const ASKED = `
  const cards = () => all('.dialogFrame').map(one => one.contentDocument).filter(one => one?.getElementById('yes')?.textContent)
  /** The question that has the keyboard, as soon as it can be answered. */
  const question = async (isReady = card => !card.getElementById('yes').disabled) => {
    const found = () => cards().find(card => card.hasFocus() && isReady(card))
    for (let n = 0; n < 160 && !found(); n++) await wait(25)
    if (!found()) throw new Error('Nobody asked')
    return found()
  }
  const ways = card => [...card.querySelectorAll('.way')].filter(one => one.getClientRects().length).map(one => one.querySelector('strong').textContent)
  const has = (card, id) => card.getElementById(id).getClientRects().length > 0
  const words = (card, ...ids) => ids.map(id => card.getElementById(id).textContent)
  const isAsked = () => cards().length > 0
  const answer = async (card, id) => { card.getElementById(id).click(); await wait(900) }
  /** Escape as soon as the question has the keyboard, long before anybody can say yes. */
  const escape = async () => {
    const isLocked = (await question(() => true)).getElementById('yes').disabled
    await key('VK_ESCAPE')
    await wait(900)
    return [isLocked, isAsked()]
  }
  const here = () => gBrowser.selectedBrowser.currentURI.pathQueryRef
`

test('links and files that belong to other programs', { timeout: 120_000 }, async t => {
  const browser = await trial(t, { pages: PAGES, settings: { 'browser.download.always_ask_before_handling_new_types': true } })
  const folder = path.join(browser.profile, 'files')
  mkdirSync(folder)
  await browser.hands(
    `Services.prefs.setStringPref('browser.download.dir', args[1]); Services.prefs.setIntPref('browser.download.folderList', 2)
     const service = Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
     for (const [type, name, isKnown] of [['web+boat', 'Boats', true], ['web+car', 'Cars', false]]) {
       const info = Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService).getProtocolHandlerInfo(type)
       const program = Cc['@mozilla.org/uriloader/web-handler-app;1'].createInstance(Ci.nsIWebHandlerApp)
       Object.assign(program, { name, uriTemplate: args[0] + name.toLowerCase() + '?%s' })
       info.possibleApplicationHandlers.appendElement(program)
       if (isKnown) Object.assign(info, { preferredApplicationHandler: program, preferredAction: Ci.nsIHandlerInfo.useHelperApp })
       info.alwaysAskBeforeHandling = !isKnown
       service.store(info)
     }`,
    browser.web.url,
    folder,
  )
  const ask = async (link, code) => {
    await browser.goto(`${browser.web.url}links`)
    await browser.page(`document.getElementById('${link}').click()`)
    return browser.hands(ASKED + code)
  }
  const step = (name, run, wanted) => t.test(name, async () => assert.deepEqual(await run(), wanted))
  const boats = '/boats?web%2Bboat%3Anaxos'

  await step('no means no', () => ask('boat', `const card = await question(); const said = [...words(card, 'who', 'question', 'remember-note'), has(card, 'ways')]; await answer(card, 'no'); return [...said, here()]`), ['127.0.0.1', 'Open Boats?', 'Only when 127.0.0.1 asks', false, '/links'])
  await step('Escape means no, and does not have to wait', () => ask('boat', `return [...await escape(), here()]`), [true, false, '/links'])
  await step('Enter pressed again and again opens nothing, and once on purpose does', () => ask('boat', `await question(() => true); for (let n = 0; n < 9; n++) { hands.synthesizeKey('VK_RETURN', {}, window); await wait(250) } const during = [isAsked(), here()]; await question(); await key('VK_RETURN'); await wait(900); return [...during, isAsked(), here()]`), [true, '/links', false, boats])
  await step('the next time one is asked again', () => ask('boat', `const card = await question(); card.getElementById('remember').click(); await answer(card, 'yes'); return here()`), boats)
  await step('«always» means without a question', () => ask('boat', `await wait(1200); return [isAsked(), here()]`), [false, boats])
  await step('which program is asked together with whether it may, and Enter is enough', () => ask('car', `const card = await question(); const said = [...words(card, 'question'), ways(card)]; await key('VK_RETURN'); await wait(900); return [...said, isAsked(), here()]`), ['With which program?', ['Cars', 'Another program'], false, '/cars?web%2Bcar%3Ared'])
  await step('it is known from then on, and can be changed', () => ask('car', `const card = await question(); const [first] = words(card, 'question'); card.getElementById('other').click(); await wait(200); const then = ways(card); await answer(card, 'no'); return [first, then]`), ['Open Cars?', ['Cars', 'Another program']])

  const fetch = async (file, code) => {
    await browser.page(`location.href = '/${file}'`)
    return browser.hands(ASKED + code)
  }
  const kept = () => readdirSync(folder).filter(name => !name.endsWith('.part'))
  await step('a file: what it is, and what can be done with it', () => fetch('things.thing', `const card = await question(); const said = words(card, 'name', 'kind', 'from', 'question'); const can = ways(card); await answer(card, 'no'); return [...said, can.includes('Save'), can.at(-1), has(card, 'warning')]`), ['things.thing', 'File (.thing)', 'from 127.0.0.1', 'What should happen with this file?', true, 'Open with another program', false])
  assert.deepEqual(readdirSync(folder), [], 'no means that nothing is kept')
  await step('Escape leaves nothing of a file behind', async () => [await fetch('things.thing', `return escape()`), readdirSync(folder)], [[true, false], []])
  await t.test('of two questions only the one that is seen has the keyboard, and one answer is for one of them', async () => {
    await browser.page(`for (const name of ['things', 'others']) { const part = document.createElement('iframe'); part.src = '/' + name + '.thing'; document.body.append(part); await new Promise(resolve => setTimeout(resolve, 500)) }`)
    const seen = await browser.hands(`${ASKED} for (let n = 0; n < 80 && cards().length < 2; n++) await wait(25); await wait(1300)
      const before = words(await question(), 'name'); hands.synthesizeKey('VK_RETURN', {}, window); await wait(300); hands.synthesizeKey('VK_RETURN', {}, window); await wait(500)
      const after = cards().map(card => words(card, 'name')[0]); await escape(); return [...before, after, isAsked()]`)
    assert.deepEqual(seen, ['things.thing', ['others.thing'], false])
    assert.deepEqual(kept(), ['things.thing'])
  })
  await step('the question stays when the page goes on', () => fetch('others.thing', `await question(); gBrowser.selectedBrowser.loadURI(Services.io.newURI(${JSON.stringify(browser.web.url.replace('127.0.0.1', 'localhost'))}), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await wait(1200); const card = await question(); card.getElementById('remember').click(); await answer(card, 'yes'); await wait(600); return [here(), isAsked()]`), ['/', false])
  assert.ok(existsSync(path.join(folder, 'others.thing')), 'it is in the downloads')
  await step('«always» means without a question here too', () => fetch('things.thing', `await wait(1800); return isAsked()`), false)
  assert.equal(kept().length, 3)
  await step('a program can only be kept, and comes with a warning', () => fetch(PROGRAM, `const card = await question(); const said = [...words(card, 'question'), has(card, 'ways'), has(card, 'remember-row'), words(card, 'warning')[0].startsWith('This file is a program'), card.activeElement.id]; await answer(card, 'no'); return said`), ['Save it?', false, false, true, 'no'])
  assert.equal(kept().length, 3)
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
