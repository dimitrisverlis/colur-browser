// «Μόνο το κείμενο»: an article without everything around it, how it looks, and the voice that reads it aloud.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const TALE = 'The harbour wakes slowly. Boats leave before the sun, and people walk along the shore with nothing in their hands. Nobody is in a hurry here.'
const PARAGRAPHS = Array.from({ length: 24 }, (_, i) => `<p>Paragraph ${i + 1}. ${TALE}</p>`)
PARAGRAPHS.splice(12, 0, '<h2>The afternoon</h2>')
PARAGRAPHS.splice(6, 0, '<h2>The morning</h2>')
PARAGRAPHS.splice(3, 0, '<h2>The night</h2>')

/** A Greek title is said twice, one picture never comes, and there is something in here that must never get through. The
 * source has a lot of empty space, and the drawn formula hides the real one, as in an encyclopedia. */
const page = never => `<!doctype html><html lang="en"><head><title>Ένα πρωί στη θάλασσα | The Coast</title><meta name="author" content="Eleanor Wright"></head><body>
<nav><a href="/">Home</a></nav><article><h1>Ένα πρωί στη θάλασσα</h1>${PARAGRAPHS.join('\n'.padEnd(300))}
<table><tr><th>Boat</th><th>Leaves</th></tr><tr><td>Maria</td><td>06:10</td></tr></table><pre>const boat = 'Maria'</pre>
<p>The way is <span style="display: none;"><math><mi>s</mi><mo>=</mo><mi>v</mi><mi>t</mi></math></span><mjx-container><mjx-lazy></mjx-lazy></mjx-container> long. ${TALE}</p>
<script>window.evil = 1; addEventListener('load', () => { const picture = new Image(); picture.src = '${never}'; document.querySelector('article > p').before(picture) })</script>
<p onclick="window.evil = 2" style="color: red" tabindex="1" autofocus contenteditable data-paper="black">Press me. ${TALE}</p><img src="/no.png" onerror="window.evil = 3"><form action="/steal"><input name="password"></form><iframe src="/two"></iframe></article></body></html>`

/** A newspaper. Its headline has no room in the title, the sentence under it stands outside of the text, the author has an
 * invisible sign in the name that turns our words around, and other stories follow, which Firefox takes for the article. */
const STORIES = Array.from({ length: 6 }, (_, i) => `<div><article><a href="/story-${i}"></a><figure><a href="/story-${i}"><img src="/photo.svg?${i}" width="600" height="300"></a></figure><header class="card-header"><h3><a href="/story-${i}">Another story of this newspaper, number ${i}</a></h3></header><p>23.12.2026, 1${i}:30</p></article></div>`)
const NEWS = `<!doctype html><html lang="en"><head><title>The ferry to the small islands will leave an hour…</title><meta name="author" content="\u202eEleanor Wright">
<meta property="og:site_name" content="${'The most trusted newspaper of all islands '.repeat(6)}"><meta name="description" content="Whoever has a ticket does not have to change it."></head><body>
<header class="page-header"><h1>The ferry to the small islands will leave an hour earlier from Monday</h1><p>Whoever has a ticket does not have to change it.</p></header>
<main><div>${PARAGRAPHS.filter(one => one.startsWith('<p>')).slice(0, 8).join('')}<div><h2>Latest news</h2><div>${STORIES.join('')}</div></div></div></main></body></html>`
/** The same pictures and headlines, but here they are what the page is about. */
const COLLECTION = `<!doctype html><html lang="en"><head><title>Six walks for a Sunday</title></head><body><h1>Six walks for a Sunday</h1><main><div><p>All of them begin at the harbour, and none of them takes longer than two hours.</p><div>${STORIES.join('')}</div></div></main></body></html>`
const PHOTO = { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="teal"/></svg>' }

/** Speaks without a sound, and stays at a sentence until the test says that it has ended. */
const QUIET_VOICE = `
  window.said = []
  const voices = ['Microsoft David - English (United States)', 'Microsoft Zira - English (United States)', 'Microsoft Zira Desktop - English (United States)', 'Microsoft Stefanos - Greek (Greece)']
    .map(name => ({ name, lang: name.includes('Greek') ? 'el-GR' : 'en-US', voiceURI: 'urn:' + name, default: false }))
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices,
    cancel() {},
    addEventListener() {},
    speak(speech) {
      window.speech = speech
      window.said.push(speech.words)
      setTimeout(() => speech.onboundary?.({ name: 'word', charIndex: 0, charLength: speech.words.indexOf(' ') }), 40)
    },
  } })
  window.SpeechSynthesisUtterance = class { constructor(words) { this.words = words } }
`

const HELP = `
  const inPage = ([x, y]) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const player = () => $('#aloud')
  const button = at => player().querySelectorAll('button')[at]
  const setting = name => Services.prefs.getPrefType(name) === Services.prefs.PREF_INT ? Services.prefs.getIntPref(name) : Services.prefs.getStringPref(name)
`

test('only the text', { timeout: 180_000 }, async t => {
  const never = http.createServer(() => {})
  await new Promise(resolve => never.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    never.closeAllConnections()
    never.close()
  })
  const pages = { '/coast': page(`http://127.0.0.1:${never.address().port}/picture`), '/news': NEWS, '/walks': COLLECTION, '/photo.svg': PHOTO, '/picture': '<!doctype html><title>Page picture</title><canvas></canvas>' }
  const browser = await trial(t, { pages })
  const { web } = browser
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const step = (name, code, wanted, ...args) => t.test(name, async () => assert.deepEqual(await run(code, ...args), wanted))
  const seen = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.page(code), wanted))
  const until = async state => {
    for (let turn = 0; turn < 60; turn++) {
      if ((await browser.page('return document.documentElement.dataset.state').catch(() => '')) === state) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error(`It never became ${state}`)
  }
  /** The mouse on something inside the page. */
  const press = async (selector, at = 0) => {
    const spot = JSON.parse(await browser.page(`const r = document.querySelectorAll(${JSON.stringify(selector)})[${at}].getBoundingClientRect(); return JSON.stringify([r.left + Math.min(r.width / 2, 40), r.top + Math.min(r.height / 2, 14)])`))
    await run(`await press(inPage(args[0]))`, spot)
  }
  const open = path => browser.goto(`about:reader?url=${encodeURIComponent(web.url + path)}`)

  await browser.goto(`${web.url}coast`)
  await step('the bar offers it on a page with an article', `for (let n = 0; n < 40 && $('#page-reading').hidden; n++) await wait(100); return [$('#page-reading').hidden, $('#page-reading').title]`, [false, 'Only the text'])
  // Many people press everything twice. That must not lead in and out again.
  await run(`const at = middle($('#page-reading')); mouse('mousemove', at); for (const clickCount of [1, 2]) { mouse('mousedown', at, { clickCount }); mouse('mouseup', at, { clickCount }); await wait(300) }`)
  await until('ready')

  await seen(
    'the article begins quietly: whose it is, the title, who wrote it and how long it takes',
    `const facts = [...document.querySelectorAll('.facts > span')].map(one => one.textContent.replaceAll('\\u00a0', ' '))
     return [document.querySelector('.site > span').textContent, document.querySelector('.reader-title').textContent, ...facts]`,
    ['The Coast', 'Ένα πρωί στη θάλασσα', 'Eleanor Wright', 'about 5 minutes'],
  )
  await seen('the title is not said a second time', `return document.querySelector('.moz-reader-content').textContent.includes('Ένα πρωί')`, false)
  await seen(
    'nothing that runs, asks or styles came along',
    `const content = document.querySelector('.moz-reader-content')
     return [content.querySelectorAll('script, style, iframe, form, input, [onclick], [onerror], [style], [autofocus], [contenteditable], [data-paper]').length, (window.wrappedJSObject ?? window).evil ?? null, document.activeElement.localName, content.querySelectorAll('.wide > table').length, content.querySelectorAll('pre').length]`,
    [0, null, 'body', 1, 1],
  )
  await seen('a formula is the real one, and not its drawing', `return [document.querySelectorAll('p > math').length, document.querySelectorAll('mjx-container').length]`, [1, 0])
  await seen(
    "nothing of Firefox's own view is left",
    `return [[...document.styleSheets].every(({ href }) => href.startsWith('chrome://custom/')), document.querySelectorAll('.toolbar-container, .reader-controls, moz-slider, named-deck, [data-l10n-id]').length]`,
    [true, 0],
  )
  await step('the bar names the site and can keep the page', `return [$('.page-site').textContent, $('#page-star').hidden, $('#page-reading').ariaPressed, $('#page-reading').title]`, ['127.0.0.1', false, 'true', 'The whole page'])

  /* ---- How it looks */
  await press('.tools > button', 1)
  await press('.steps > button', 1)
  await press('.steps > button', 1)
  await press('.letters label', 1)
  await press('.paper label', 2)
  await seen(
    'what is chosen shows at once',
    `const style = getComputedStyle(document.querySelector('.container')); return [style.fontSize, /Constantia/.test(style.fontFamily), getComputedStyle(document.documentElement).backgroundColor, document.querySelector('.steps output').value]`,
    ['24px', true, 'rgb(246, 236, 216)', '120%'],
  )
  await step("and is kept under Firefox's names", `await wait(300); return ['reader.font_size', 'reader.font_type', 'reader.color_scheme'].map(setting)`, [7, 'serif', 'sepia'])
  await step('Escape closes the card', `await key('KEY_Escape'); await wait(200); return true`, true)
  await seen('and it is closed', `return document.querySelectorAll(':popover-open').length`, 0)
  await run(`Services.prefs.setIntPref('reader.content_width', 5); Services.prefs.setStringPref('reader.custom_colors.background', '#103020'); Services.prefs.setStringPref('reader.color_scheme', 'custom'); FullZoom.reset(); await wait(500)`)
  await seen(
    'an open article follows the settings, also those that Firefox knew and we do not offer',
    `const root = document.documentElement; return [getComputedStyle(root).backgroundColor, root.style.getPropertyValue('--column'), document.querySelector('.width input:checked').value, getComputedStyle(document.querySelector('.container')).fontSize]`,
    ['rgb(16, 48, 32)', '40', '6', '20px'],
  )
  await step('nobody changed what was not chosen', `return setting('reader.content_width')`, 5)
  await run(`for (const name of ['reader.content_width', 'reader.color_scheme', 'reader.custom_colors.background', 'reader.font_type']) Services.prefs.clearUserPref(name)`)

  /* ---- While somebody reads */
  const strip = `const go = async top => { scrollTo({ top, behavior: 'instant' }); await new Promise(r => setTimeout(r, 350)); return document.querySelector('.strip').getBoundingClientRect().top < -30 }`
  await seen('the strip steps back while somebody reads on, and returns when they turn back', `${strip}; return [await go(0), await go(900), await go(1500), await go(1300), await go(2200)]`, [false, true, true, false, true])
  await run(`gBrowser.selectedBrowser.focus(); await key('KEY_Tab'); await wait(300)`)
  await seen('it returns for the keyboard too', `return [document.activeElement.closest('.strip') !== null, document.querySelector('.strip').getBoundingClientRect().top]`, [true, 0])
  await press('.tools > button', 2)
  await press('.contents-card > .line', 1)
  await seen('the list of headings leads to one of them', `await new Promise(r => setTimeout(r, 500)); const { top } = [...document.querySelectorAll('h2')].find(one => one.textContent === 'The morning').getBoundingClientRect(); return [top > 40 && top < 140, document.querySelectorAll(':popover-open').length]`, [true, 0])

  /* ---- Aloud */
  const marked = `const marks = Object.fromEntries([...CSS.highlights].map(([name, ranges]) => [name, [...ranges].join('')])); const r = [...(CSS.highlights.get('sentence') ?? [])][0]?.getBoundingClientRect()`
  await run(QUIET_VOICE)
  await run(`gBrowser.selectedBrowser.focus(); await key('n'); await wait(700)`)
  await seen('the voice begins where somebody is, and the page marks the sentence and the word', `${marked}; return [marks.sentence, marks.word]`, ['The morning', 'The'])
  await step('there is one player, and it leaves the words to the page', `return [all('#aloud').length, player().hasAttribute('small'), player().querySelector('p').checkVisibility(), button(4).title]`, [1, true, false, 'Voice'])
  await run(`speech.onend(); await wait(200); for (let n = 0; n < 22; n++) { await key('KEY_ArrowRight') } await wait(900)`)
  await seen('it goes on, and what is said stays in view', `${marked}; return [r.top > 60, r.bottom < innerHeight - 100, scrollY > 1000, marks.sentence.length > 0]`, [true, true, true, true])
  await seen('whoever scrolls away is left alone', `scrollTo({ top: 0, behavior: 'instant' }); await new Promise(r => setTimeout(r, 400)); return scrollY`, 0)
  await run(`speech.onend(); await wait(500)`)
  await seen('also at the next sentence', `return scrollY`, 0)
  await press('.moz-reader-content > * p, .moz-reader-content > p', 1)
  await seen('a press on a sentence goes there', `await new Promise(r => setTimeout(r, 300)); ${marked}; return marks.sentence`, 'Paragraph 2.')
  await step("speed is kept under Firefox's name", `await press(button(3)); return [setting('narrate.rate'), speech.rate, button(3).innerText]`, [20, 1.2, '1.2×'])
  await step(
    'so is the voice, and none is offered twice',
    `await press(button(4)); const names = [...list().querySelectorAll('menuitem')].map(line => line.label); await choose('user-round'); return [names, JSON.parse(setting('narrate.voice')).en, speech.voice.name.includes('Zira')]`,
    [['David', 'Zira'], 'urn:Microsoft Zira - English (United States)', true],
  )
  await step('in front of another page the player shows the words itself', `gBrowser.selectedTab = tabs()[1]; await wait(200); const other = player().hasAttribute('small'); gBrowser.selectedTab = tabs()[0]; await wait(200); return [other, player().hasAttribute('small')]`, [false, true])
  await run(`gBrowser.selectedBrowser.focus(); await key('KEY_F9'); await wait(900)`)
  await step('the way back leads to the page itself, and the voice goes on', `return [gBrowser.currentURI.spec, all('#aloud').length, player().hasAttribute('small')]`, [`${web.url}coast`, 1, false])
  await browser.goto(`${web.url}two`)
  await step('on another page it is silent', `return all('#aloud').length`, 0)

  /* ---- */
  await browser.goto(`${web.url}coast`)
  const first = "Number(/\\d+/.exec([...document.querySelectorAll('p')].find(one => one.getBoundingClientRect().top > 40 && one.textContent.startsWith('Paragraph')).textContent)[0])"
  const reached = await browser.page(`scrollTo(0, 700); return ${first}`)
  await run(`for (let n = 0; n < 40 && $('#page-reading').hidden; n++) await wait(100); await press('#page-reading')`)
  await until('ready')
  await seen(
    'the text begins where somebody was on the page, although one picture never comes, and the way back is in sight',
    `await new Promise(r => setTimeout(r, 400)); return [${reached} > 5, ${first}, document.querySelector('.back').getBoundingClientRect().top > 0]`,
    [true, reached, true],
  )
  const stands = `const { top } = [...document.querySelectorAll('p')].find(one => one.getBoundingClientRect().top > 40 && one.textContent.startsWith('Paragraph')).getBoundingClientRect()`
  const height = await browser.page(`scrollBy({ top: 330, behavior: 'instant' }); await new Promise(r => setTimeout(r, 400)); ${stands}; return Math.max(top, 80)`)
  const next = await browser.page(`return ${first}`)
  await step(
    'the session knows the place, so that it is there again after a restart',
    `const { TabStateFlusher } = ChromeUtils.importESModule('resource:///modules/sessionstore/TabStateFlusher.sys.mjs')
     await TabStateFlusher.flush(gBrowser.selectedBrowser)
     const { entries, index } = JSON.parse(SessionStore.getTabState(gBrowser.selectedTab))
     return atob(entries[index - 1].structuredCloneState).replaceAll('\\0', '').includes('paragraph' + args[0])`,
    true,
    next,
  )
  await run(`gBrowser.reload(); await wait(600)`)
  await until('ready')
  await seen('and the same paragraph stands as high as before', `await new Promise(r => setTimeout(r, 400)); ${stands}; return [${first}, Math.abs(top - ${height}) < 2]`, [next, true])

  await browser.goto(`${web.url}two`)
  await step('after it an ordinary page has no such button', `await wait(300); return [$('#page-reading').hidden, $('#page-reading').ariaPressed]`, [true, 'false'])

  /* ---- Fetched by itself, as after a restart */
  await open('news')
  await until('ready')
  await seen(
    'a newspaper has its whole headline and the sentence under it, and nothing can hide whose page it is',
    `return [...document.querySelectorAll('.about > *')].map(one => one.textContent.replaceAll('\\u00a0', ' ').trim())`,
    ['127.0.0.1', 'The ferry to the small islands will leave an hour earlier from Monday', 'Whoever has a ticket does not have to change it.', 'Eleanor Wright about 2 minutes'],
  )
  await seen('its other stories stay away, and no paragraph is lost', `const content = document.querySelector('.moz-reader-content'); return [content.querySelectorAll('p').length, content.querySelectorAll('img').length, /Latest|23\\.12/.test(content.textContent)]`, [8, 0, false])

  await open('walks')
  await until('ready')
  await seen('a collection of other pages keeps them, because they are its content', `return document.querySelectorAll('.moz-reader-content img').length`, 6)

  await open('picture')
  await until('failed')
  await seen('a page without text says so, and has one way on', `return [document.querySelector('.failed h1').textContent, [...document.querySelectorAll('.failed button')].map(one => one.textContent)]`, ['There is no text to read here', ['The whole page']])
  await press('.failed button')
  await step('which leads to the whole page', `await wait(900); return gBrowser.currentURI.spec`, `${web.url}picture`)
  await open('gone')
  await until('failed')
  await seen('a page that does not come is another matter', `return [document.querySelector('.failed h1').textContent, document.querySelector('.failed .primary').textContent, document.documentElement.dataset.isError]`, ['The page did not open', 'Try again', 'true'])

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
