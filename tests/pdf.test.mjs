// The reader for PDF files. The files are made here from nothing, so that none has to be kept.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex')
const md5 = (...parts) => createHash('md5').update(Buffer.concat(parts)).digest()

function rc4(key, data) {
  const box = Array.from({ length: 256 }, (_, i) => i)
  let j = 0
  const swap = (a, b) => ([box[a], box[b]] = [box[b], box[a]])
  for (let i = 0; i < 256; i++) swap(i, (j = (j + box[i] + key[i % key.length]) & 255))
  j = 0
  return Buffer.from(data).map((byte, n) => {
    const i = (n + 1) & 255
    swap(i, (j = (j + box[i]) & 255))
    return byte ^ box[(box[i] + box[j]) & 255]
  })
}

/** `pages`: the lines of each. `chapters`: [title, page]. `fields`: names of fields on the first page. `choices`: names of round
 * choices there, of which the first is already made. */
function pdf({ pages, chapters = [], fields = [], choices = [], password }) {
  const id = md5(Buffer.from('test'))
  let key
  let lock = ''
  if (password) {
    const user = Buffer.concat([Buffer.from(password), PAD]).subarray(0, 32)
    const owner = rc4(md5(user).subarray(0, 5), user)
    key = md5(user, owner, Buffer.from('fcffffff', 'hex'), id).subarray(0, 5)
    lock = `/Encrypt << /Filter /Standard /V 1 /R 2 /O <${owner.toString('hex')}> /U <${rc4(key, PAD).toString('hex')}> /P -4 >> /ID [<${id.toString('hex')}> <${id.toString('hex')}>]`
  }
  const locked = (data, number) => (key ? rc4(md5(key, Buffer.from([number & 255, number >> 8, 0, 0, 0])).subarray(0, 10), data) : data)
  const objects = []
  const put = make => objects.push(make) && objects.length
  const list = numbers => `[${numbers.map(number => `${number} 0 R`).join(' ')}]`

  const catalog = put(() => `<< /Type /Catalog /Pages 2 0 R /Outlines ${outline} 0 R /AcroForm << /Fields ${list([...boxes, group])} /NeedAppearances true /DR << /Font << /F 3 0 R >> >> >> >>`)
  put(() => `<< /Type /Pages /Count ${pages.length} /Kids ${list(sheets)} >>`)
  put(() => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const sheets = pages.map((lines, at) => {
    const text = Buffer.from(`BT /F 14 Tf 72 760 Td 24 TL ${lines.map(line => `(${line}) Tj T*`).join(' ')} ET`)
    const content = put(number => [`<< /Length ${text.length} >>`, locked(text, number)])
    return put(() => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> >> /Contents ${content} 0 R /Annots ${list(at ? [] : [...boxes, ...rounds])} >>`)
  })
  const boxes = fields.map((name, at) => put(() => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /Rect [72 ${560 - at * 40} 372 ${584 - at * 40}] /P ${sheets[0]} 0 R /F 4 /DA (/F 12 Tf 0 g) >>`))
  const group = put(() => `<< /FT /Btn /Ff 49152 /T (Way) /V /${choices[0]} /Kids ${list(rounds)} >>`)
  const picture = put(() => ['<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Length 0 >>', Buffer.alloc(0)])
  const rounds = choices.map((name, at) => put(() => `<< /Type /Annot /Subtype /Widget /Parent ${group} 0 R /Rect [72 ${420 - at * 40} 92 ${440 - at * 40}] /P ${sheets[0]} 0 R /F 4 /AS /${at ? 'Off' : name} /AP << /N << /${name} ${picture} 0 R /Off ${picture} 0 R >> >> >>`))
  const outline = put(() => (chapters.length ? `<< /Type /Outlines /First ${entries[0]} 0 R /Last ${entries.at(-1)} 0 R /Count ${chapters.length} >>` : '<< /Type /Outlines /Count 0 >>'))
  const entries = chapters.map(([title, page], at) =>
    put(number => `<< /Title (${title}) /Parent ${outline} 0 R ${at ? `/Prev ${number - 1} 0 R` : ''} ${at < chapters.length - 1 ? `/Next ${number + 1} 0 R` : ''} /Dest [${sheets[page - 1]} 0 R /XYZ 0 842 null] >>`),
  )

  const parts = [Buffer.from('%PDF-1.7\n')]
  const size = () => parts.reduce((sum, part) => sum + part.length, 0)
  const places = objects.map((make, at) => {
    const place = size()
    const body = make(at + 1)
    parts.push(Buffer.from(`${at + 1} 0 obj\n`), ...(Array.isArray(body) ? [Buffer.from(`${body[0]}\nstream\n`), body[1], Buffer.from('\nendstream')] : [Buffer.from(body)]), Buffer.from('\nendobj\n'))
    return `${String(place).padStart(10, '0')} 00000 n \n`
  })
  parts.push(Buffer.from(`xref\n0 ${places.length + 1}\n0000000000 65535 f \n${places.join('')}trailer\n<< /Size ${places.length + 1} /Root ${catalog} 0 R ${lock} >>\nstartxref\n${size()}\n%%EOF\n`))
  return Buffer.concat(parts)
}

const HARBOUR = 'The harbour of Rhodes is older than the town around it.'
const FILES = {
  guide: pdf({ pages: Array.from({ length: 12 }, (_, i) => [`Day ${i + 1}`, HARBOUR]), chapters: [['Arriving', 1], ['Boats', 5], ['Leaving', 11]] }),
  form: pdf({ pages: [['Please write your name.'], ['Second'], ['Third']], fields: ['Name', 'Town'], choices: ['Ship', 'Plane'] }),
  locked: pdf({ pages: [['A secret']], password: '1234' }),
  broken: Buffer.from('%PDF-1.7\nand nothing that follows makes any sense'),
}

/** What stands before every piece of code that runs in the page of the reader. */
const IN_READER = `
  const app = (window.wrappedJSObject ?? window).PDFViewerApplication
  const $ = selector => document.querySelector(selector)
  const until = async test => { for (let turn = 0; turn < 200; turn++) { try { if (test()) return true } catch {} await new Promise(resolve => setTimeout(resolve, 50)) } return false }
  const seen = selector => { const one = $(selector); return Boolean(one?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && one.getBoundingClientRect().width) }
  const isDrawn = () => until(() => app.pdfViewer.getPageView(app.page - 1).renderingState === 3)
`

/** A reader with a mouse and a keyboard for what is inside it. */
async function readerOn(t, settings = {}) {
  const browser = await trial(t, {
    // Nobody is here to answer when a page with something in it is closed at the end.
    settings: { 'dom.disable_beforeunload': true, ...settings },
    // The guide also has an address that does not say what it is.
    pages: Object.fromEntries([...Object.entries(FILES).map(([name, body]) => [`/${name}.pdf`, body]), ['/statement', FILES.guide]].map(([address, body]) => [address, { type: 'application/pdf', body }])),
  })
  const page = (code, ...args) => browser.page(IN_READER + code, ...args)
  const hands = (code, ...args) => browser.hands('\n' + code, ...args)
  return {
    ...browser,
    page,
    hands,
    async open(name) {
      await browser.goto(browser.web.url + name)
      assert.equal(await page('return isDrawn()'), true)
    },
    async press(selector) {
      assert.equal(await page('return until(() => seen(args[0]))', selector), true, `${selector} is there`)
      const place = await page('const { left, top, width, height } = $(args[0]).getBoundingClientRect(); return [left + width / 2, top + height / 2]', selector)
      await hands('const { left, top } = box(gBrowser.selectedBrowser); await press([left + args[0], top + args[1]])', ...place)
    },
    type: words => hands('await type(args[0])', words),
    key: name => hands('await key(args[0]); await wait(300)', name),
    step: (name, code, wanted) => t.test(name, async () => assert.deepEqual(await page(code), wanted)),
    /** The scripts of the reader have another address than those of the window. */
    complaints: async () => [...(await complaints(browser)), ...(await browser.chrome(`return Services.console.getMessageArray().map(one => one.message ?? String(one)).filter(one => /resource:\\/\\/custom\\/pdf/.test(one)).map(one => one.slice(0, 400))`))],
  }
}

test('reading a PDF file', { timeout: 180_000 }, async t => {
  const reader = await readerOn(t)
  const { page, hands, open, press, type, key, step } = reader
  await open('guide.pdf')

  await step(
    'the four things people open it for say so in words, and the name and the pages are there',
    `await until(() => $('#numPages').textContent === 'of 12')
     return [['pdf-fill', 'printButton', 'downloadButton'].map(id => $('#' + id).innerText.trim()), seen('#pdf-find'), $('#pdf-name').textContent, $('#pageNumber').value, $('#numPages').textContent]`,
    [['Fill in', 'Print', 'Save'], true, 'guide', '1', 'of 12'],
  )
  await step('nothing that can be seen or heard still waits for the words of Firefox', `return [...document.querySelectorAll('[data-l10n-id]')].filter(one => one.checkVisibility() && one.localName !== 'option').map(one => one.dataset.l10nId)`, [])

  await t.test('typing a number goes to that page, with a little air above it', async () => {
    await press('#pageNumber')
    await type('7')
    await key('KEY_Enter')
    assert.deepEqual(await page(`const top = app.pdfViewer.getPageView(6).div.getBoundingClientRect().top + 9 - $('#viewerContainer').getBoundingClientRect().top; return [app.page, Math.round(top), document.activeElement.id]`), [7, 10, 'viewerContainer'])
  })
  await t.test('it goes there also when the page is much larger than the window', async () => {
    await page(`app.pdfViewer.currentScaleValue = '3'`)
    for (const number of [3, 7]) {
      await press('#pageNumber')
      await type(String(number))
      await key('KEY_Enter')
      assert.equal(await page('return app.page'), number)
    }
    await page(`app.pdfViewer.currentScaleValue = 'auto'`)
  })
  await t.test('the size can be chosen from a list', async () => {
    await press('#scaleSelectContainer')
    await hands(`while (list()?.id !== 'ContentSelectDropdownPopup') await wait(50); list().activateItem([...list().children].find(one => one.label === '50%')); await wait(400)`)
    assert.deepEqual(await page(`return [app.pdfViewer.currentScale, $('#pdf-size-now').textContent]`), [0.5, '50%'])
  })

  await t.test('the button that finds words opens the card of the window, with every place and its page', async () => {
    await press('#pdf-find')
    await hands('while (document.activeElement !== gBrowser.getCachedFindBar()?._findField) await wait(50)')
    await type('harbour')
    const found = await hands(`const rows = () => [...gBrowser.getCachedFindBar().querySelectorAll('.find-places > button')]; for (let turn = 0; rows().length < 12 && turn < 100; turn++) await wait(50); return [rows().length, rows()[8].querySelector('small').textContent]`)
    assert.deepEqual(found, [12, 'Page 9'])
  })
  await t.test('a press on a place goes to it', async () => {
    await hands(`const row = gBrowser.getCachedFindBar().querySelectorAll('.find-places > button')[8]; row.scrollIntoView(); await press(row); await wait(600)`)
    assert.deepEqual(await page(`await until(() => $('.highlight.selected')); return [app.page, $('.highlight.selected').textContent]`), [9, 'harbour'])
    await key('KEY_Escape')
  })

  await t.test('the chapters stand at the side and lead to their pages', async () => {
    await press('#viewsManagerToggleButton')
    await press('#outlinesViewMenu')
    assert.deepEqual(await page(`await until(() => seen('#outlinesView a')); return [...document.querySelectorAll('#outlinesView a')].map(one => one.textContent)`), ['Arriving', 'Boats', 'Leaving'])
    await press('#outlinesView > .treeItem:nth-child(2) > a')
    assert.equal(await page('await until(() => app.page === 5); return app.page'), 5)
  })
  await t.test('a page is moved, none can get lost on the way, and taken back it is as before', async () => {
    await press('#thumbnailsViewMenu')
    await press('#pdf-choose')
    await press('.thumbnail:nth-child(5) > input')
    await press('#viewsManagerStatusActionCut')
    // PDF.js has a cross here that gives the page up for good.
    assert.deepEqual(await page(`await until(() => $('.thumbnailPasteButton')); return [app.pdfViewer.pagesCount, seen('#viewsManagerStatusUndoCloseButton'), seen('#viewsManagerStatusUndoButton')]`), [11, false, true])
    await press('#viewsManagerStatusUndoButton')
    assert.deepEqual(await page(`await until(() => app.pdfViewer.pagesCount === 12); return [app.pdfViewer.pagesCount, app._hasChanges()]`), [12, false])
  })
  await t.test('a damaged file that is added is not waited for without an end', async () => {
    await page(`const files = new DataTransfer(); files.items.add(new File(['nothing'], 'x.pdf', { type: 'application/pdf' })); const picker = $('#viewsManagerAddFilePicker'); picker.files = files.files; picker.dispatchEvent(new Event('change'))`)
    assert.deepEqual(await page(`await until(() => seen('#pdf-toast')); return [$('#pdf-toast > span').textContent, seen('#viewsManagerStatusWaiting'), app.pdfViewer.pagesCount, app._hasChanges()]`), ['No page was added. The file you chose is damaged or locked.', false, 12, false])
    await press('#viewsManagerToggleButton')
  })

  await t.test('the voice that reads aloud gets the words of the file, from the page in sight on', async () => {
    await page('app.page = 5')
    const { parts } = await hands(`return gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('CustomPage').sendQuery('read')`)
    assert.deepEqual([parts.length, parts[0]], [8, `Day 5 ${HARBOUR}`])
  })

  await t.test('printing leads to the window for printing', async () => {
    await press('#printButton')
    assert.equal(await hands(`for (let turn = 0; !PrintUtils.getPreviewBrowser(gBrowser.selectedBrowser) && turn < 200; turn++) await wait(50); await wait(1500); const isOpen = Boolean(PrintUtils.getPreviewBrowser(gBrowser.selectedBrowser)); gBrowser.getTabDialogBox(gBrowser.selectedBrowser).abortAllDialogs(); await wait(500); return isOpen`), true)
  })

  await t.test('letters turn no page, and a file whose address does not name it has the same name everywhere', async () => {
    await open('statement')
    // It is the guide once more, and that one was open at another page.
    await page('app.page = 1')
    await press('.page')
    await type('rn')
    assert.deepEqual(await page(`return [app.page, app.pdfViewer.pagesRotation, $('#pdf-name').textContent, document.title, app._docFilename]`), [1, 0, 'statement', 'statement.pdf', 'statement.pdf'])
    await key('KEY_ArrowRight')
    assert.equal(await page('await until(() => app.page === 2); return app.page'), 2)
  })

  await t.test('in a narrow window nothing sticks out, and what had no room stands behind "More"', async () => {
    await hands('window.resizeTo(480, 860); await wait(900)')
    await press('#secondaryToolbarToggleButton')
    assert.deepEqual(await page(`const bar = $('#toolbarViewer'); return [bar.scrollWidth <= bar.clientWidth, seen('#printButton'), seen('#zoomInButton'), seen('#toolbarViewer #scaleSelectContainer'), seen('#secondaryToolbar #scaleSelectContainer')]`), [true, true, true, false, true])
    await key('KEY_Escape')
    assert.equal(await page(`return seen('#secondaryToolbar')`), false)
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await reader.complaints(), []))
})

test('filling in a PDF file', { timeout: 180_000 }, async t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'pdf-test-'))
  const reader = await readerOn(t, { 'browser.download.folderList': 2, 'browser.download.dir': folder, 'browser.download.useDownloadDir': true })
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  const { page, hands, open, press, type, key, step } = reader
  const isUnsaved = () => page(`return [$('#downloadButton').classList.contains('primary'), document.title.startsWith('* '), app._hasChanges()]`)
  await open('form.pdf')

  await t.test('letters that somebody types beside the fields do not turn the page', async () => {
    await press('#pageNumber')
    await key('KEY_Enter')
    await type('r')
    assert.deepEqual(await page(`return [app.pdfViewer.pagesRotation, seen('#pdf-toast')]`), [0, true])
  })
  await t.test('it says that one can write in it, and leads to the first field', async () => {
    await press('#pdf-toast .pdf-button')
    assert.equal(await page(`await until(() => document.activeElement.name === 'Name'); return document.activeElement.name`), 'Name')
  })
  await t.test('as soon as there is something to lose the button that saves is the one to press', async () => {
    // PDF.js notes down which round choices are not made as soon as it draws them. Nobody changed anything.
    assert.deepEqual([await page('return app.pdfDocument.annotationStorage.size > 0'), ...(await isUnsaved())], [true, false, false, false])
    await type('Maria')
    assert.deepEqual(await isUnsaved(), [true, true, true])
  })
  await t.test('whoever closes the window that asks for a place has saved nothing', async () => {
    await hands(`
      const picker = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilters() {}, appendFilter() {}, open: ({ done }) => Services.tm.dispatchToMainThread(() => { window.wasAsked = true; done(Ci.nsIFilePicker.returnCancel) }) }
      Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { QueryInterface: ChromeUtils.generateQI(['nsIFactory']), createInstance: () => picker })
      Services.prefs.setBoolPref('browser.download.useDownloadDir', false)`)
    await press('#downloadButton')
    await hands(`while (!window.wasAsked) await wait(50); await wait(500); Services.prefs.setBoolPref('browser.download.useDownloadDir', true)`)
    assert.deepEqual([readdirSync(folder), await isUnsaved()], [[], [true, true, true]])
  })
  await t.test('it saves without a question, with what was written, and once however often somebody presses', async () => {
    const place = await page(`const { left, top, width, height } = $('#downloadButton').getBoundingClientRect(); return [left + width / 2, top + height / 2]`)
    await hands(`const { left, top } = box(gBrowser.selectedBrowser), at = [left + args[0], top + args[1]]; for (const clickCount of [1, 2]) for (const event of ['mousedown', 'mouseup']) mouse(event, at, { clickCount })`, ...place)
    await page(`return until(() => !$('#downloadButton').classList.contains('primary'))`)
    assert.deepEqual(await isUnsaved(), [false, false, false])
    assert.deepEqual(readdirSync(folder), ['form.pdf'])
    assert.ok(readFileSync(path.join(folder, 'form.pdf')).includes('(Maria)'))
    // Our window with the downloads has opened over the page.
    await hands(`$('.glass-close').click(); await wait(400)`)
  })
  await t.test('what is changed after that can be lost again', async () => {
    await press('.annotationLayer input[type="text"]')
    await type('!')
    assert.deepEqual(await isUnsaved(), [true, true, true])
    await key('KEY_Backspace')
    assert.deepEqual(await isUnsaved(), [false, false, false])
  })

  await t.test('words can be put anywhere on the page, and taken back', async () => {
    await press('#pdf-fill')
    await press('#editorFreeTextButton')
    await press('.annotationEditorLayer')
    await page(`return until(() => $('.freeTextEditor'))`)
    await type('Hello')
    // PDF.js would only know of it once it is finished.
    assert.deepEqual(await isUnsaved(), [true, true, true])
    await key('KEY_Escape')
    assert.deepEqual(await page(`return [$('.freeTextEditor').innerText.trim(), $('#pdf-undo').disabled]`), ['Hello', false])
    await press('#pdf-undo')
    assert.equal(await page(`return document.querySelectorAll('.freeTextEditor').length`), 0)
  })
  await t.test('a line counts while it is still being drawn', async () => {
    await press('#editorInkButton')
    const at = await page(`const { left, top, width } = $('.annotationEditorLayer').getBoundingClientRect(); return [left + width / 2, top + 120]`)
    await hands('const { left, top } = box(gBrowser.selectedBrowser), from = [left + args[0], top + args[1]]; await drag(from, [from[0] + 80, from[1] + 20])', ...at)
    assert.deepEqual(await isUnsaved(), [true, true, true])
    await press('#pdf-undo')
    assert.deepEqual(await isUnsaved(), [false, false, false])
  })
  await t.test('a signature is typed, and stands on the page after Enter', async () => {
    await press('#editorSignatureButton')
    await press('#editorSignatureAddSignature')
    assert.equal(await page(`await until(() => document.activeElement.id === 'addSignatureTypeInput'); return document.activeElement.id`), 'addSignatureTypeInput')
    await type('Maria')
    await key('KEY_Enter')
    assert.deepEqual(await page(`return [await until(() => $('.signatureEditor') && !$('dialog[open]')), await until(() => $('#downloadButton').classList.contains('primary'))]`), [true, true])
  })
  await t.test('a note is written about words that are selected, and stands in the list', async () => {
    await press('#editorCommentButton')
    const line = await page(`const range = document.createRange(); range.selectNodeContents($('.textLayer span')); const { left, right, top, height } = range.getBoundingClientRect(); return [left + 1, right - 1, top + height / 2]`)
    await hands('const { left, top } = box(gBrowser.selectedBrowser); await drag([left + args[0], top + args[2]], [left + args[1], top + args[2]])', ...line)
    assert.equal(await page(`return until(() => $('#commentManagerDialog').open)`), true)
    await type('Ask Maria')
    await press('#commentManagerSaveButton')
    assert.equal(await page(`await until(() => $('.sidebarComment .sidebarCommentText')); return $('.sidebarComment .sidebarCommentText').textContent`), 'Ask Maria')
    assert.deepEqual(await isUnsaved(), [true, true, true])
  })
  await step('the tools close, and the page is there to be read', `$('#pdf-work-close').click(); await until(() => !seen('#pdf-work')); return [seen('#pdf-work'), app.pdfViewer.annotationEditorMode]`, [false, 0])

  await t.test('pages are deleted, taken back and moved, and everything is saved on the page where it was seen', async () => {
    await press('#viewsManagerToggleButton')
    for (const [number, action, then] of [[2, 'Delete', '#viewsManagerStatusUndoButton'], [1, 'Cut', '.thumbnail:last-child .thumbnailPasteButton']]) {
      await press('#pdf-choose')
      await press(`.thumbnail:nth-child(${number}) > input`)
      await press(`#viewsManagerStatusAction${action}`)
      await page('$(args[0]).scrollIntoView()', then)
      await press(then)
    }
    // For the printer the page still has the place that it has in the file.
    assert.deepEqual(await page(`return [app.pdfViewer.pagesCount, ...new Set([...app.pdfDocument.annotationStorage.print.serializable.map.values()].map(one => one.pageIndex ?? 'field'))]`), [3, 'field', 0])
    await press('#downloadButton')
    await page(`return until(() => !$('#downloadButton').classList.contains('primary'))`)
    const [file] = readdirSync(folder).filter(name => name !== 'form.pdf')
    const kept = await page(
      `const file = await window.pdfjsLib.getDocument({ data: Uint8Array.from(atob(args[0]), one => one.charCodeAt()) }).promise
       const pages = await Promise.all([1, 2, 3].map(number => file.getPage(number)))
       return Promise.all(pages.map(async one => [(await one.getTextContent()).items.map(({ str }) => str).join(''), ...(await one.getAnnotations()).map(({ subtype, fieldValue }) => (typeof fieldValue === 'string' && fieldValue) || subtype).sort()]))`,
      readFileSync(path.join(folder, file)).toString('base64'),
    )
    assert.deepEqual(kept, [['Second'], ['Third'], ['Please write your name.', 'Highlight', 'Maria', 'Popup', 'Ship', 'Ship', 'Stamp', 'Widget']])
  })
  await t.test('what was written is still there when pages of another file come in between', async () => {
    // They come behind the small page that is marked. Whether that is still the one that was moved last depends on how busy the
    // computer is, so somebody goes to the first one now.
    await page(`app.page = 2; app.page = 1`)
    await page(`const files = new DataTransfer(); files.items.add(new File([Uint8Array.from(atob(args[0]), one => one.charCodeAt())], 'x.pdf', { type: 'application/pdf' })); const picker = $('#viewsManagerAddFilePicker'); picker.files = files.files; picker.dispatchEvent(new Event('change'))`, FILES.guide.toString('base64'))
    assert.deepEqual(await page(`await until(() => app.pdfViewer.pagesCount === 15)
      // The reader shows the first of the new pages by itself, also a moment after they are there.
      await until(() => ((app.page = 15), $('input[name="Name"]'))); return [app.pdfViewer.pagesCount, $('input[name="Name"]').value, app._hasChanges()]`), [15, 'Maria', true])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await reader.complaints(), []))
})

test('a PDF file that does not open at once', { timeout: 120_000 }, async t => {
  const reader = await readerOn(t)
  const { page, press, type, key } = reader
  /** The page of a file that is locked has not loaded before its password is there, so nobody can wait for that. */
  const begin = address => reader.chrome(
    `gBrowser.selectedBrowser.loadURI(Services.io.newURI(args[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
     while (gBrowser.currentURI.spec !== args[0]) await new Promise(resolve => setTimeout(resolve, 50))`,
    address,
  )

  await t.test('it asks for the password in plain words, also a second time', async () => {
    await begin(`${reader.web.url}locked.pdf`)
    assert.equal(await page(`return until(() => $('#passwordDialog').open)`), true)
    assert.equal(await page(`return $('#passwordDialog h2').textContent`), 'The file is locked')
    await type('4321')
    await key('KEY_Enter')
    assert.equal(await page(`await until(() => /not right/.test($('#passwordText').textContent)); return $('#passwordText').textContent`), 'The password is not right. Try again.')
    await type('1234')
    await key('KEY_Enter')
    assert.deepEqual(await page(`return [await until(() => app.pagesCount === 1), await isDrawn(), $('#passwordDialog').open]`), [true, true, false])
  })
  await t.test('one that breaks off on its way is not waited for without an end', async () => {
    const half = http.createServer((_, response) => {
      response.writeHead(200, { 'content-type': 'application/pdf', 'content-length': FILES.guide.length })
      response.write(FILES.guide.subarray(0, 2000), () => setTimeout(() => response.socket.destroy(), 300))
    })
    await new Promise(resolve => half.listen(0, '127.0.0.1', resolve))
    t.after(() => half.close())
    await begin(`http://127.0.0.1:${half.address().port}/half.pdf`)
    assert.deepEqual(await page(`await until(() => seen('#pdf-message')); return [$('#pdf-message h2').textContent, $('#pdf-message button').textContent]`), ['The file did not arrive completely', 'Try again'])
  })
  await t.test('a damaged one is explained, and can still be kept', async () => {
    await begin(`${reader.web.url}broken.pdf`)
    assert.deepEqual(await page(`await until(() => seen('#pdf-message')); return [$('#pdf-message h2').textContent, [...document.querySelectorAll('#pdf-message button')].map(one => one.textContent), seen('#printButton')]`), ['This file does not open', ['Save it as it is', 'Try again'], false])
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await reader.complaints(), []))
})
