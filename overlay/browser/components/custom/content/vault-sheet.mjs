/* A sheet of paper with everything that somebody needs to open their passwords again: the main password, where the file lies, and what opens it.
 * Nobody else can help when that password is forgotten. It is only shown here and printed, and stands in no file and in no tab. */

import { inTheMiddle } from './geometry.mjs'
import { make, wordButton } from './make.mjs'
import { about, switchRow } from './setting-rows.mjs'
import { brand, language } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, { me: 'resource://custom/people.sys.mjs' })

const WORDS = {
  el: {
    title: 'Φύλλο για το συρτάρι',
    write: ['Να γραφτεί και ο κωδικός', 'Αλλιώς μένει χώρος για να τον γράψετε με το χέρι.'],
    print: 'Εκτύπωση',
    later: 'Όχι τώρα',
    printed: 'Φυλάξτε το εκεί που έχετε το διαβατήριό σας',
    failed: 'Δεν τυπώθηκε. Δείτε τον εκτυπωτή, ή γράψτε τον κωδικό σε χαρτί.',
    sheet: {
      title: 'Οι κωδικοί μου',
      warn: 'Φυλάξτε αυτό το φύλλο όπως το διαβατήριό σας. Όποιος έχει αυτό και το αρχείο ανοίγει όλους τους κωδικούς σας.',
      word: 'Κύριος κωδικός',
      wordHint: 'Με μικρά γράμματα, χωρίς τόνους.',
      file: 'Το αρχείο',
      who: 'Άτομο',
      made: 'Τυπώθηκε',
      how: 'Για να τους ανοίξετε ξανά',
      steps: [`Ανοίξτε το ${brand}. Στις Ρυθμίσεις, στους Κωδικούς, πατήστε «Ξεκινήστε» και μετά «Έχω ήδη ένα τέτοιο αρχείο».`, 'Διαλέξτε το αρχείο και γράψτε τον κύριο κωδικό.', `Χωρίς το ${brand} το ανοίγει και το KeePassXC, από το keepassxc.org. Είναι δωρεάν.`],
    },
  },
  en: {
    title: 'A sheet for the drawer',
    write: ['Print the password too', 'Otherwise there is room to write it by hand.'],
    print: 'Print',
    later: 'Not now',
    printed: 'Keep it where you keep your passport',
    failed: 'It was not printed. Look at the printer, or write the password on paper.',
    sheet: {
      title: 'My passwords',
      warn: 'Keep this sheet like your passport. Whoever has it and the file can open all of your passwords.',
      word: 'Main password',
      wordHint: 'In small letters.',
      file: 'The file',
      who: 'Person',
      made: 'Printed',
      how: 'To open them again',
      steps: [`Open ${brand}. In the settings, at Passwords, press “Begin” and then “I have such a file already”.`, 'Choose the file and type the main password.', `Without ${brand}, KeePassXC from keepassxc.org opens it too. It is free.`],
    },
  },
}
const words = WORDS[language]

const HTML = 'http://www.w3.org/1999/xhtml'
/** Black on white, whatever the window around it looks like. */
const STYLE = `
@font-face { font-family: Sheet; font-weight: 400; src: url('chrome://custom/content/fonts/fira-sans-greek-400-normal.woff2'); unicode-range: U+370-3ff, U+1f00-1fff; }
@font-face { font-family: Sheet; font-weight: 400; src: url('chrome://custom/content/fonts/fira-sans-latin-400-normal.woff2'); }
@font-face { font-family: Sheet; font-weight: 700; src: url('chrome://custom/content/fonts/fira-sans-greek-700-normal.woff2'); unicode-range: U+370-3ff, U+1f00-1fff; }
@font-face { font-family: Sheet; font-weight: 700; src: url('chrome://custom/content/fonts/fira-sans-latin-700-normal.woff2'); }
:root { color-scheme: light; background: #fff; color: #000; font: 15px/1.5 Sheet, 'Segoe UI', sans-serif; }
body { margin: 32px 36px; }
h1 { margin: 0 0 6px; font-size: 28px; }
h2 { margin: 28px 0 6px; font-size: 17px; }
p { margin: 0; }
.word { min-height: 44px; margin: 8px 0 4px; padding: 14px 16px; border: 2px solid #000; border-radius: 6px; font: 700 21px/1.45 Consolas, 'Cascadia Mono', monospace; overflow-wrap: anywhere; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 20px; margin: 22px 0 0; }
dt { font-weight: 700; }
dd { margin: 0; overflow-wrap: anywhere; }
ol { margin: 0; padding-inline-start: 22px; }
li { margin: 4px 0; }
small { font-size: 13px; }`

function draw(doc, { password, file, isPlain }) {
  const { sheet } = words
  const part = (tag, text, ...inside) => {
    const element = doc.createElementNS(HTML, tag)
    if (text) element.textContent = text
    element.append(...inside.filter(Boolean))
    return element
  }
  const box = part('div', password)
  box.className = 'word'
  const facts = [
    [sheet.file, file],
    [sheet.who, lazy.me()?.name],
    [sheet.made, new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date())],
  ].filter(([, value]) => value)
  doc.documentElement.lang = language
  doc.head.replaceChildren(part('style', STYLE))
  doc.title = words.title
  doc.body.replaceChildren(
    part('h1', sheet.title),
    part('p', sheet.warn),
    part('h2', sheet.word),
    box,
    password && isPlain ? part('small', sheet.wordHint) : '',
    part('dl', '', ...facts.flatMap(([name, value]) => [part('dt', name), part('dd', value)])),
    part('h2', sheet.how),
    part('ol', '', ...sheet.steps.map(step => part('li', step))),
  )
}

async function print(browser) {
  const settings = PrintUtils.getPrintSettings('', false, false)
  // Nothing of ours stands above and below it, and the window of Windows says which printer it is.
  for (const place of ['Left', 'Center', 'Right']) for (const line of ['header', 'footer']) settings[`${line}Str${place}`] = ''
  if (!(await PrintUtils.handleSystemPrintDialog(window, false, settings))) return false
  await browser.browsingContext.print(settings)
  return true
}

/** Six words as the program makes them, which nobody would write with a capital. */
const isPlain = password => /^[\p{Ll} ]+$/u.test(password)

/** Shows the sheet with this main password on it. `after` is called when the window is gone. */
export async function openSheet(password, after = () => {}) {
  const { file } = await lazy.vault.ask('state')
  const fill = win => {
    const browser = document.createXULElement('browser')
    for (const [name, value] of Object.entries({ type: 'content', disableglobalhistory: 'true', nodefaultsrc: 'true', class: 'vault-sheet' })) browser.setAttribute(name, value)
    let isWritten = true
    const show = () => draw(browser.contentDocument, { password: isWritten ? password : '', file, isPlain: isPlain(password) })
    const write = switchRow(about('key-round', ...words.write), value => {
      isWritten = value
      write.show(value)
      show()
    })
    write.show(isWritten)
    const go = wordButton(
      words.print,
      async () => {
        go.disabled = true
        try {
          if (await print(browser)) {
            say(words.printed, { picture: 'printer' })
            return win.close()
          }
        } catch (error) {
          console.error(error)
          say(words.failed, { picture: 'triangle-alert' })
        }
        go.disabled = false
      },
      { className: 'glass-button primary moving-go' },
    )
    win.body.classList.add('moving-body', 'vault-sheet-body')
    win.body.append(browser, make('div', { className: 'set-panel' }, write.element), make('div', { className: 'people-foot' }, wordButton(words.later, () => win.close()), go))
    show()
    win.closed.signal.addEventListener('abort', after)
  }
  openWindow({ id: 'vault-sheet', title: words.title, icon: 'printer', size: { width: 620, height: 700 }, place: inTheMiddle, isSimple: true, fill }, { anew: true })
}
