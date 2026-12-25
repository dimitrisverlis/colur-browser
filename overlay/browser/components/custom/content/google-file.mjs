/* What Google keeps of somebody's Chrome, as a file that Google itself writes when they ask for it. This window says what to press
 * there. It can take until the next day, so nobody has to keep it open: whenever such a file has been downloaded, we ask. */

import { quoted } from './browser-names.mjs'
import { inTheMiddle } from './geometry.mjs'
import { isFromGoogle, isKeyFile, offerKey } from './google-connect.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { bringGoogleFiles } from './moving.mjs'
import { askByItself, chooseFile, waitForFile } from './moving-file.mjs'
import { about, pressOnce } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { isUsedLast, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  isArchive: 'resource://custom/google-archive.sys.mjs',
  isOfChrome: 'resource://custom/google-archive.sys.mjs',
})

/** There only Chrome is chosen already. */
const PAGE = 'https://takeout.google.com/settings/takeout/custom/chrome'

const WORDS = {
  el: {
    title: 'Από τον λογαριασμό Google',
    head: ['Ό,τι έχει το Chrome στον λογαριασμό σας', 'Αγαπημένα και ιστορικό από όλες τις συσκευές σας, και από το κινητό.'],
    open: 'Ανοίξτε τη σελίδα της Google',
    openHint: 'Συνδεθείτε με τον λογαριασμό σας. Επάνω, δίπλα στο λουκέτο, πρέπει να γράφει google.com.',
    openButton: 'Άνοιγμα της σελίδας',
    press: ['Πατήστε ', ', και μετά ', '.'],
    buttons: ['Επόμενο βήμα', 'Δημιουργία εξαγωγής'],
    pressHint: 'Αφήστε τα υπόλοιπα όπως είναι.',
    wait: 'Περιμένετε το email της Google',
    waitHint: 'Συνήθως έρχεται την ίδια μέρα, κάποτε αργεί περισσότερο. Μπορείτε να κλείσετε αυτό το παράθυρο.',
    get: ['Πατήστε στο email ', '.'],
    getButton: 'Λήψη αρχείου',
    getHint: 'Κατεβάστε το με αυτόν τον browser. Μόλις έρθει, θα σας ρωτήσουμε.',
    choose: 'Διαλέξτε το αρχείο',
    arrived: count => (count === 1 ? 'Ήρθε το αρχείο από την Google' : `Ήρθαν ${count} αρχεία από την Google`),
    bring: 'Φέρτε τα',
  },
  en: {
    title: 'From your Google account',
    head: ['What Chrome keeps in your account', 'Favourites and history from all of your devices, and from your phone.'],
    open: "Open Google's page",
    openHint: 'Sign in with your account. At the top, beside the lock, it has to say google.com.',
    openButton: 'Open the page',
    press: ['Press ', ', and then ', '.'],
    buttons: ['Next step', 'Create export'],
    pressHint: 'Leave everything else as it is.',
    wait: 'Wait for the email from Google',
    waitHint: 'Mostly it comes on the same day, sometimes later. You can close this window.',
    get: ['In the email, press ', '.'],
    getButton: 'Download archive',
    getHint: 'Download it with this browser. As soon as it is here, we will ask you.',
    choose: 'Choose the file',
    arrived: count => (count === 1 ? 'The file from Google is here' : `${count} files from Google are here`),
    bring: 'Bring them',
  },
}
const words = WORDS[language]

const hint = sentence => make('p', { className: 'set-hint' }, sentence)
const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts))
/** A sentence in which the names of buttons stand out. */
const naming = (sentence, names) => make('span', {}, ...sentence.flatMap((part, at) => [part, names[at] ? make('b', {}, names[at]) : '']))

/** What both kinds of this window have, and the place for the rest. */
function begin(win) {
  const place = pressOnce(make('div', { className: 'moving', role: 'status' }))
  const [title, hint] = words.head
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('download'), make('div', {}, make('h3', {}, title), make('p', {}, hint))), place)
  return place
}

/** The steps, until the file is here. */
function fill(win) {
  const { signal } = win.closed
  const place = begin(win)
  const take = path => {
    win.close()
    bringGoogleFiles([path])
  }
  const draw = () =>
    place.replaceChildren(
      make(
        'ol',
        { className: 'moving-steps' },
        step(words.open, hint(words.openHint), wordButton(words.openButton, () => openWebLinkIn(PAGE, 'tab'), { className: 'glass-button primary', autofocus: true })),
        step(naming(words.press, words.buttons), hint(words.pressHint)),
        step(words.wait, hint(words.waitHint)),
        step(
          naming(words.get, [words.getButton]),
          hint(words.getHint),
          wordButton(words.choose, async () => {
            const path = await chooseFile('google')
            if (path && !signal.aborted) take(path)
          }),
        ),
      ),
    )
  draw()
  waitForFile('google', win.body, { ask: found => askByItself(win, place, found), take, back: draw, isBusy: () => false }, signal)
}

const options = { id: 'google-file', title: words.title, icon: 'download', size: { width: 600, height: 640 }, place: inTheMiddle, isSimple: true, fill }

export const openGoogleFile = () => openWindow(options, { anew: true })

/* ---- Whenever such a file has been downloaded, the window that was used last asks, in the place of the steps when they are open. They
 * only find what another browser has downloaded. The same goes for the key of a project that somebody has made at Google
 * (google-connect.mjs). */

/** Asks about files that are here, by itself, in a window that nobody has to look at. Google makes several of a large one. */
function fillArrived(win, paths) {
  const place = begin(win)
  const names = paths.map(path => quoted(PathUtils.filename(path), { isFile: true })).join(', ')
  const take = () => {
    win.close()
    bringGoogleFiles(paths)
  }
  const buttons = make('span', { className: 'set-actions' }, wordButton(text.no, () => win.close()), wordButton(words.bring, take, { className: 'glass-button primary' }))
  askByItself(win, place, make('div', { className: 'set-panel google-arrived' }, make('div', { className: 'set-row' }, about('file', words.arrived(paths.length), names), buttons)))
}

/** Those about which it asks at this moment. */
let asked = []

function askAbout(path) {
  const isAsking = document.querySelector(`#${options.id} .google-arrived`)
  asked = isAsking ? [...asked, path] : [path]
  const paths = asked
  openWindow({ ...options, size: { width: 520, height: 280 }, fill: win => fillArrived(win, paths) }, { anew: true, focus: false })
}

export async function buildGoogleFile() {
  const since = Date.now()
  const known = new Set()
  const view = {
    async onDownloadChanged({ succeeded, startTime, source, target: { path } }) {
      if (!succeeded || startTime < since || known.has(path)) return
      const name = PathUtils.filename(path)
      const isKey = isKeyFile(name)
      // Any page can save a file that is called like that.
      if ((!isKey && !lazy.isArchive(name)) || !isFromGoogle(source.url, isKey ? 'key' : 'archive')) return
      known.add(path)
      if (!isUsedLast()) return
      // The engine also says that a download has ended. This says more.
      if (isKey) setTimeout(() => offerKey(path), 400)
      else if (await lazy.isOfChrome(path)) askAbout(path)
    },
  }
  const list = await lazy.Downloads.getList(lazy.Downloads.PUBLIC)
  await list.addView(view)
  window.addEventListener('unload', () => list.removeView(view))
}
