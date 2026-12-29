// Takes the pictures of README.md and README.el.md out of the packed program, in both languages, in the light and in the dark. The websites in them are
// made up (lib/made-up-web.mjs), the browser has a folder of its own, and all of it happens on a desktop that nobody sees.
// Usage: PROGRAM=<path>/colur.exe BUILD=release node scripts/pictures.mjs [en|el] [windows|arrange|themes|box|passwords|marks]
// Without a language or a name it takes all of them. Look at them before they go anywhere: whatever the browser shows is in them.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { forNow, launch } from '../tests/lib/browser.mjs'
import { keysPath } from '../tests/lib/keys.mjs'
import { HANDS } from '../tests/lib/window.mjs'
import { brand, fill } from './lib/brand.mjs'
import { cover, village } from './lib/drawings.mjs'
import { madeUpWeb, NAMES, siteAt } from './lib/made-up-web.mjs'
import { root } from './moz.mjs'

const folder = path.join(root, 'docs', 'pictures')
const said = process.argv.slice(2)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Each point of the window is two points of the picture. On the page of the repository it is about half as wide as this. */
const [SCALE, WIDE] = [2, 1800]
/** What Windows puts behind the parts of a window that it shines through, and how round it makes the corners. */
const BEHIND = { light: '#f3f3f3', dark: '#202020' }
const CORNER = 8

/** Names in the pictures that are not on a page. */
const WORDS = {
  en: {
    files: ['Harbour maps.zip', 'Evening jazz, live.mp3', 'Naxos from the boat.jpg', 'Tickets.pdf'],
    person: 'Eleni Markou',
    user: 'eleni',
    logins: { bank: 'Harbour Bank', post: 'Post', ferries: 'Ferries', shop: 'The corner shop', books: 'The reading room' },
    note: 'The branch on the quay opens at eight.',
    tags: ['money', 'home'],
    others: ['Blue card', 'Home', 'Wi-Fi at the house', 'The computer at home'],
    street: ['Harbour street 12', 'Naxos'],
    get: 'Download for',
  },
  el: {
    files: ['Χάρτες λιμανιού.zip', 'Βραδινή τζαζ.mp3', 'Νάξος από το πλοίο.jpg', 'Εισιτήρια.pdf'],
    person: 'Ελένη Μάρκου',
    user: 'eleni',
    logins: { bank: 'Τράπεζα', post: 'Ταχυδρομείο', ferries: 'Πλοία', shop: 'Το μαγαζάκι', books: 'Αναγνωστήριο' },
    note: 'Ανοίγει στις οκτώ.',
    tags: ['χρήματα', 'σπίτι'],
    others: ['Μπλε κάρτα', 'Σπίτι', 'Wi-Fi στο σπίτι', 'Ο υπολογιστής στο σπίτι'],
    street: ['Οδός Λιμανιού 12', 'Νάξος'],
    get: 'Λήψη για',
  },
}

/* ---- The browser, with a few pages open, a history and favourites */

const HELP = `${HANDS}
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const { prefs } = Services
  /** Pulls a window by its corner and then by its bar, until it lies there: from the left and from the top of the page, how wide and how high. */
  const lay = async (root, x, y, wide, high) => {
    const { left, top } = box($('#tabbrowser-tabbox'))
    let now = box(root)
    await drag([now.right + 1, now.bottom + 1], [now.left + wide + 1, now.top + high + 1])
    now = box(root)
    const bar = [now.left + now.width * 0.45, now.top + 14]
    await drag(bar, [bar[0] + left + x - now.left, bar[1] + top + y - now.top])
  }
`

async function open(language, { pages = ['islands', 'ferries', 'kitchen', 'sky', 'garden', 'books'], high = 794, files, settings } = {}) {
  const web = await madeUpWeb(language, files)
  const browser = await launch({
    visible: 'hidden',
    settings: { 'intl.locale.requested': language === 'el' ? 'el' : 'en-US', 'custom.guide.done': true, 'layout.css.devPixelsPerPx': String(SCALE), 'ui.systemUsesDarkTheme': 0, 'sidebar.verticalTabs': true, ...web.settings, ...settings },
  }).catch(async error => {
    await web.close()
    throw error
  })
  const run = (code, ...args) => browser.chrome(HELP + code, ...args)
  // Windows can hold on to its folder for a moment longer. The pictures are good all the same.
  const close = () => browser.close().catch(error => console.warn(`Something of this browser has stayed: ${error.message}`)).finally(web.close)
  /** The window as it is on the screen, with its glass (tests/glass.test.mjs). */
  const shoot = async (scale = SCALE) => {
    const words = await run(
      `const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), scale = args[0]
       canvas.width = Math.round(innerWidth * scale); canvas.height = Math.round(innerHeight * scale)
       const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.scale(scale, scale)
       pen.drawWindow(window, 0, 0, innerWidth, innerHeight, 'transparent', pen.DRAWWINDOW_DRAW_CARET | pen.DRAWWINDOW_DRAW_VIEW | pen.DRAWWINDOW_USE_WIDGET_LAYERS)
       return canvas.toDataURL('image/png').split(',')[1]`,
      scale,
    )
    return Buffer.from(words, 'base64')
  }
  try {
    await wait(1200)
    await run(
      `document.documentElement.removeAttribute('remotecontrol')
       window.resizeTo(1200 + outerWidth - innerWidth, args[0] + outerHeight - innerHeight)
       // Only this one browser believes the made-up websites, and only until it closes.
       Cc['@mozilla.org/security/x509certdb;1'].getService(Ci.nsIX509CertDB).addCertFromBase64(args[1], 'C,,')
       const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
       const { history, bookmarks, favicons } = PlacesUtils, address = one => Services.io.newURI(one)
       await history.insertMany(args[2].map(({ url, title }, at) => ({ url, title, visits: Array.from({ length: 6 }, (_, day) => ({ date: new Date(Date.now() - (0.4 + at * 0.7 + day * 26) * 3600e3), transition: history.TRANSITIONS.TYPED })) })))
       for (const [at, { url, short, mark }] of args[2].entries()) {
         await favicons.setFaviconForPage(address(url), address(url + 'mark.svg'), address(mark))
         if (at < 8) await bookmarks.insert({ parentGuid: bookmarks.unfiledGuid, url, title: short, dateAdded: new Date(Date.now() - at * 60000) })
       }`,
      high,
      web.cert,
      NAMES.map(name => ({ url: siteAt(name), ...web.words[name], mark: web.markOf(name) })),
    )
    if (pages.length) {
      await browser.goto(siteAt(pages[0]))
      await run(`for (const one of args[0]) gBrowser.addTrustedTab(one); await until(() => tabs().every(tab => tab.hasAttribute('image') && !tab.hasAttribute('busy'))); gBrowser.selectedBrowser.focus(); await wait(400)`, pages.slice(1).map(siteAt))
    }
  } catch (error) {
    await close()
    throw error
  }
  return { run, shoot, close, words: WORDS[language] }
}

/** Puts a picture where the README looks for it. `isWindow` gives it the ground and the corners that a window has in Windows. */
async function keep(png, name, { colour = 'light', isWindow = true } = {}) {
  const file = path.join(folder, `${name}.webp`)
  mkdirSync(path.dirname(file), { recursive: true })
  const { size } = await sharp(isWindow ? await asWindow(png, colour) : png).resize({ width: WIDE, withoutEnlargement: true }).webp({ quality: 88, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(file)
  console.log(`${path.relative(root, file)}, ${Math.round(size / 1000)} KB`)
}
async function asWindow(png, colour, scale = SCALE) {
  const { width, height } = await sharp(png).metadata()
  const shape = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${CORNER * scale}"/></svg>`
  const whole = await sharp(png).flatten({ background: BEHIND[colour] }).png().toBuffer()
  return sharp(whole).ensureAlpha().composite([{ input: Buffer.from(shape), blend: 'dest-in' }]).png().toBuffer()
}

/** Calls `take(colour)` in the light and then in the dark, as soon as everything has changed. */
async function inBoth({ run }, take) {
  for (const colour of Object.keys(BEHIND)) {
    await run(`prefs.setIntPref('ui.systemUsesDarkTheme', args[0]); await wait(1100)`, colour === 'dark' ? 1 : 0)
    await take(colour)
  }
}

/* ---- What is in each picture */

/** As much of a song as is needed for its cover to be found. */
function song(picture) {
  const sized = (size, bits) => Buffer.from([3, 2, 1, 0].map(at => (size >> (at * bits)) & (2 ** bits - 1)))
  const body = Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), picture])
  const frame = Buffer.concat([Buffer.from('APIC'), sized(body.length, 8), Buffer.alloc(2), body])
  return Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), sized(frame.length, 7), frame, Buffer.alloc(6_300_000)])
}

const SCENES = {
  /** One page is a window over another one, and the downloads are a window of glass. */
  async windows(language) {
    const draw = (words, ...size) => sharp(Buffer.from(words)).resize(...size, { fit: 'cover' })
    const photo = Buffer.concat([await draw(village(), 1600, 1000).jpeg({ quality: 95 }).toBuffer(), Buffer.alloc(2_100_000)])
    const files = {
      '/0': { type: 'application/zip', body: Buffer.alloc(96_000_000), begins: 0.3 },
      '/1': { type: 'audio/mpeg', body: song(await draw(cover(), 300, 300).png().toBuffer()) },
      '/2': { type: 'image/jpeg', body: photo },
      '/3': { type: 'application/pdf', body: Buffer.alloc(412_000, '%PDF-1.7\n') },
    }
    const browser = await open(language, { files })
    const { run, shoot, close, words } = browser
    try {
      await run(`const [, tab] = tabs(); mouse('mousemove', middle(tab)); await wait(200); await press(tab.querySelector('.tab-window')); await until(() => tab.hasAttribute('floats')); await wait(400); await lay(document.getElementById(tab.linkedPanel), 526, 340, 424, 386)`)
      await run(
        `const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
         const shown = await Downloads.getList(Downloads.PUBLIC), where = PathUtils.join(PathUtils.profileDir, 'files'); await IOUtils.makeDirectory(where)
         for (const at of [3, 2, 1, 0]) { const one = await Downloads.createDownload({ source: args[0] + at, target: PathUtils.join(where, args[1][at]) }); await shown.add(one); const ends = one.start().catch(() => {}); if (at) await ends }
         await press('#open-downloads'); await wait(900); await lay($('#downloads'), 28, 392, 474, 334); mouse('mousemove', [innerWidth - 2, 200])`,
        siteAt('radio'),
        words.files,
      )
      await inBoth(browser, async colour => keep(await shoot(), `${language}/windows-${colour}`, { colour }))
    } finally {
      await close()
    }
  },

  /** One window in all of its themes. Each has a strip of it that leans to the right, and everything in it stands in the same place. */
  async themes(language) {
    const THEMES = ['stone', 'coffee', 'blue', 'sea', 'forest', 'olive', 'sun', 'sunset', 'cherry', 'rose', 'lavender', 'night']
    const home = { edges: { home: [['home:hello', 'home:clock'], ['home:field'], ['home:places']] }, ways: { 'home:places': { many: 4 } } }
    const browser = await open(language, { settings: { 'custom.home.layout': JSON.stringify(home), 'custom.home.drawing': JSON.stringify({ tall: 135, much: 135 }) } })
    const { run, shoot, close } = browser
    try {
      await run(`gBrowser.selectedTab = gBrowser.addTrustedTab('about:home'); await press('#rail-fold'); await wait(1200); mouse('mousemove', [innerWidth - 2, 200])`)
      await inBoth(browser, async colour => {
        const all = []
        for (const theme of THEMES) {
          await run(`prefs.setStringPref('custom.theme', args[0]); await wait(300)`, theme)
          all.push(await shoot())
        }
        const { width, height } = await sharp(all[0]).metadata()
        const lean = height * 0.32
        // Each one lies over the end of the one before, so nothing shows between them.
        const strips = all.slice(1).map(async (png, at) => {
          const from = ((at + 1) * (width + lean)) / all.length
          const shape = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="M${from} 0H${width + lean}V${height}H${from - lean}z"/></svg>`
          return { input: await sharp(png).flatten({ background: BEHIND[colour] }).ensureAlpha().composite([{ input: Buffer.from(shape), blend: 'dest-in' }]).png().toBuffer() }
        })
        await keep(await sharp(all[0]).composite(await Promise.all(strips)).png().toBuffer(), `${language}/themes-${colour}`, { colour })
      })
    } finally {
      await close()
    }
  },

  /** The box with all pages that are open, before anybody has typed anything. */
  async box(language) {
    const browser = await open(language, { pages: ['islands', 'walks', 'radio', 'garden', 'sky', 'kitchen', 'ferries', 'books'] })
    const { run, shoot, close } = browser
    try {
      await inBoth(browser, async colour => {
        // Pages behind the one in front are only drawn anew when somebody looks at them.
        await run(`for (const tab of tabs().slice(1)) { gBrowser.selectedTab = tab; await wait(350) } gBrowser.selectedTab = tabs()[0]; await wait(300); await key('k', { accelKey: true }); await wait(1500)`)
        await keep(await shoot(), `${language}/box-${colour}`, { colour })
        await run(`await key('KEY_Escape'); await key('KEY_Escape'); await wait(300)`)
      })
    } finally {
      await close()
    }
  },

  /** The window for passwords, with a locked file of its own. */
  async passwords(language) {
    const place = mkdtempSync(path.join(forNow, 'pictures-'))
    const home = path.join(place, 'home')
    const browser = await open(language, { settings: { 'custom.vault.test': home } })
    const { run, shoot, close, words } = browser
    const { logins, others, person, user, street } = words
    const [plain, secret] = [value => ({ value }), value => ({ value, isSecret: true })]
    const things = [
      ...Object.entries(logins).map(([name, title]) => ({
        fields: { Title: plain(title), UserName: plain(name === 'bank' ? `${user}@post.example` : user), Password: secret(`${name} velvet otter lantern 42`), ...(name === 'bank' && { otp: secret('otpauth://totp/bank?secret=JBSWY3DPEHPK3PXP'), Notes: plain(words.note) }) },
        sites: [siteAt(name).slice(0, -1)],
        tags: name === 'bank' ? words.tags : [],
        ours: { kind: 'login' },
      })),
      { fields: { Title: plain(others[0]), UserName: plain(person), Number: secret('4111 1111 1111 1111'), Expiry: plain('07/29') }, ours: { kind: 'card' } },
      { fields: { Title: plain(others[1]), UserName: plain(person), Street: plain(street[0]), City: plain(street[1]), Country: plain('GR') }, ours: { kind: 'address' } },
      { fields: { Title: plain(others[2]), Notes: plain('…') }, ours: { kind: 'note' } },
    ]
    try {
      await run(
        `const { ask } = ChromeUtils.importESModule('resource://custom/vault.sys.mjs')
         await ask('lockAfter', { minutes: 0 }); await ask('create', { file: args[0], password: 'pears on a warm roof', name: 'Passwords' }); await ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs').moveIn(); await ask('add', { all: args[1] }); await ask('sshNew', { title: args[3] })
         window.openTrustedLinkIn('about:logins', 'tab'); const row = await until(() => all('#vault .vault-row').find(one => one.textContent.includes(args[2]))); await press(row); await until(() => $('#vault .vault-line')); await wait(400)
         await press('#vault .vault-star'); await until(() => $('#vault .vault-star[aria-pressed="true"]')); await wait(500); mouse('mousemove', [innerWidth - 2, 200])`,
        path.join(place, 'Passwords.kdbx'),
        things,
        logins.bank,
        others[3],
      )
      // The code that changes every half minute shall have some time left.
      while (30 - ((Date.now() / 1000) % 30) < 14) await wait(200)
      await inBoth(browser, async colour => keep(await shoot(), `${language}/passwords-${colour}`, { colour }))
    } finally {
      await close()
      spawnSync(keysPath(), ['--end', '--home', home])
      rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
  },

  /** A short film: somebody drags the address into the column, tries three arrangements that are ready, and keeps the last one. */
  arrange: language => Promise.all(Object.keys(BEHIND).map(colour => film(language, colour))),
}

async function film(language, colour) {
  const { run, shoot, close } = await open(language, { high: 760, settings: { 'layout.css.devPixelsPerPx': '1', 'ui.systemUsesDarkTheme': colour === 'dark' ? 1 : 0 } })
  const frames = []
  let hand = [760, 420]
  const show = async ms => frames.push({ png: await shoot(1), at: hand, ms })
  /** Moves the mouse there, a little slower at both ends. */
  const go = async (to, steps) => {
    const from = hand
    for (let step = 1; step <= steps; step++) {
      const part = (1 - Math.cos((Math.PI * step) / steps)) / 2
      hand = from.map((value, at) => value + (to[at] - value) * part)
      await run(`mouse('mousemove', args[0]); await wait(20)`, hand)
      await show(45)
    }
  }
  const down = () => run(`mouse('mousedown', args[0])`, hand)
  const up = () => run(`mouse('mouseup', args[0]); await wait(350)`, hand)
  const middleOf = selector => run(`return middle(await until(() => $(args[0])))`, selector)
  const push = async (selector, ms) => {
    await go(await middleOf(selector), 6)
    await down()
    await up()
    await show(ms)
  }
  try {
    await run(`mouse('mousemove', args[0]); await wait(300)`, hand)
    await show(1100)
    await run(`const { left, top } = box($('#nav-bar')); await press([left + 3, top + 4], { button: 2 }); await until(() => list()?.querySelector('menuitem')); await wait(300); await choose('layout-grid'); await until(() => $('#arranging')); await wait(700); mouse('mousemove', args[0])`, hand)
    await show(800)
    await go(await middleOf('[data-arrange="address"]'), 7)
    await down()
    await go(await run(`const { left, width, bottom } = box($('[data-arrange="search"]')); return [left + width * 0.55, bottom + 3]`), 12)
    const still = frames.push({ png: await shoot(1), at: hand, ms: 350 }) - 1
    await up()
    await show(700)
    await push('.arrange-tabs [data-side="ready"]', 500)
    for (const name of ['line', 'right', 'side']) await push(`.arrange-body .set-choice[data-value="${name}"]`, 900)
    await push('.arrange-body .glass-button.primary', 1700)
    const mouse = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="34"><path d="M3 2v23l5.6-5 3.6 9.2 4.6-1.9-3.7-8.8H21z" fill="#0f172a" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>')
    const drawn = await Promise.all(frames.map(async ({ png, at: [x, y] }) => sharp(await asWindow(png, colour, 1)).composite([{ input: mouse, left: Math.round(x) - 3, top: Math.round(y) - 2 }]).png().toBuffer()))
    // For whoever wants no motion.
    if (colour === 'light') await keep(drawn[still], `${language}/arrange-still`, { isWindow: false })
    // With less, traces stay of what was there before.
    const { size } = await sharp(drawn, { join: { animated: true } }).webp({ quality: 88, effort: 6, loop: 0, mixed: true, delay: frames.map(({ ms }) => ms) }).toFile(path.join(folder, language, `arrange-${colour}.webp`))
    console.log(`docs/pictures/${language}/arrange-${colour}.webp, ${Math.round(size / 1000)} KB, ${frames.length} pictures`)
  } finally {
    await close()
  }
}

/* ---- The logo, the small pictures and the buttons */

const TONES = { blue: '#2f7bff', green: '#0f9f6e', amber: '#d97706', violet: '#8b5cf6', red: '#e5484d', plain: '#64748b' }
/** The small pictures beside the words, each on a tile of its tone as in the browser (docs/design.md). They have to be seen on white and on black. */
const TILES = {
  'folder-open': 'green', smartphone: 'blue', users: 'violet', 'a-large-small': 'blue', cookie: 'amber', 'shield-check': 'green', languages: 'blue', 'book-open': 'violet', 'file-pen-line': 'red',
  camera: 'green', film: 'violet', 'memory-stick': 'blue', puzzle: 'green', hand: 'amber', 'eye-off': 'violet', 'file-lock': 'green', keyboard: 'plain', 'refresh-cw': 'blue', 'message-square-text': 'blue', gauge: 'amber',
  'list-checks': 'green', star: 'amber', download: 'blue', 'spell-check': 'violet',
}

async function marks() {
  const content = path.join(root, 'overlay', 'browser')
  writeFileSync(path.join(folder, 'logo.svg'), fill(readFileSync(path.join(content, 'branding', 'custom', 'icon.svg'), 'utf8')))
  mkdirSync(path.join(folder, 'tiles'), { recursive: true })
  for (const [name, tone] of Object.entries(TILES)) {
    const [, inside] = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(readFileSync(path.join(content, 'components', 'custom', 'content', 'icons', `${name}.svg`), 'utf8'))
    const colour = TONES[tone]
    writeFileSync(
      path.join(folder, 'tiles', `${name}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><rect x=".75" y=".75" width="46.5" height="46.5" rx="11" fill="${colour}" fill-opacity=".13" stroke="${colour}" stroke-opacity=".45" stroke-width="1.5"/><g transform="translate(12 12)" fill="none" stroke="${colour}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" color="${colour}">${inside.replace(/\s*\n\s*/g, '')}</g></svg>\n`,
    )
  }
  // The letters of the browser are only there inside of its window, so that draws the buttons too.
  const { run, close } = await open('en', { pages: [] })
  try {
    for (const [language, system] of Object.keys(WORDS).flatMap(one => ['Windows', 'Mac', 'Linux'].map(system => [one, system]))) {
      const words = await run(
        `const [words, colour, arrow] = args, canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), pen = canvas.getContext('2d'), font = '700 19px "Fira Sans"'
         await document.fonts.load(font, words); pen.font = font; const wide = Math.ceil(pen.measureText(words).width) + 84
         canvas.width = wide * 3; canvas.height = 56 * 3; pen.scale(3, 3); pen.font = font
         pen.fillStyle = colour; pen.beginPath(); pen.roundRect(0, 0, wide, 56, 8); pen.fill()
         pen.fillStyle = pen.strokeStyle = '#ffffff'; pen.textBaseline = 'middle'; pen.fillText(words, 58, 29)
         pen.translate(24, 16); pen.lineWidth = 2.2; pen.lineCap = pen.lineJoin = 'round'; for (const one of arrow) pen.stroke(new Path2D(one))
         return canvas.toDataURL('image/png').split(',')[1]`,
        `${WORDS[language].get} ${system}`,
        brand.accent,
        ['M12 15V3', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5'],
      )
      await keep(Buffer.from(words, 'base64'), `${language}/get-${system.toLowerCase()}`, { isWindow: false })
    }
  } finally {
    await close()
  }
}

/* ---- Three of them at a time */

const languages = Object.keys(WORDS).filter(one => said.includes(one) || !said.some(word => word in WORDS))
const names = said.filter(word => !(word in WORDS))
const unknown = names.find(name => name !== 'marks' && !(name in SCENES))
if (unknown) throw new Error(`There is no picture called "${unknown}". Those that there are: ${Object.keys(SCENES).join(', ')}, marks`)
const isWanted = name => !names.length || names.includes(name)

const work = [...languages.flatMap(language => Object.entries(SCENES).filter(([name]) => isWanted(name)).map(([, take]) => () => take(language))), ...(isWanted('marks') ? [marks] : [])]
await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (work.length) await work.shift()()
  }),
)
