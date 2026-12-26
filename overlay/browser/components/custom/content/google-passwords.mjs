/* Passwords from the person's Google account. Google shows its own page, where they sign in and press «Export» themselves.
 * A card of ours beside it says what comes next, and brings the passwords from there without a file. */

import { named } from './browser-names.mjs'
import { firstPlace } from './geometry.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { askByItself, bringPasswords, bringPath, openFileSteps, waitForFile, workIn } from './moving-file.mjs'
import { pressOnce } from './setting-rows.mjs'
import { language } from './texts.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  GOOGLE: 'resource://custom/actors/PasswordsParent.sys.mjs',
  keepOut: 'resource://custom/driving/closed.sys.mjs',
  passwordsInFile: 'resource://custom/password-file.sys.mjs',
  waitForTable: 'resource://custom/actors/PasswordsParent.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Κωδικοί από την Google',
    before: 'Θα ανοίξει η σελίδα της Google',
    who: mail => `Συνδεθείτε εκεί με τον λογαριασμό ${mail}.`,
    whoever: 'Συνδεθείτε εκεί με τον λογαριασμό σας.',
    facts: ['Επάνω, δίπλα στο λουκέτο, πρέπει να γράφει google.com.', 'Τον κωδικό της Google τον βλέπει μόνο η Google.', 'Αν σας στείλει μήνυμα για νέα σύνδεση, είστε εσείς.'],
    open: 'Άνοιγμα της σελίδας',
    signIn: 'Συνδεθείτε στη σελίδα της Google',
    check: 'Επάνω δεξιά στη σελίδα φαίνεται ποιος λογαριασμός είναι.',
    export: 'Πατήστε εκεί',
    exportNames: ['Εξαγωγή κωδικών πρόσβασης', 'Εξαγωγή'],
    exportHint: 'Θα σας ρωτήσει μία φορά ακόμη. Πατήστε ξανά «Εξαγωγή».',
    noFile: 'Κανένα αρχείο δεν μένει στον υπολογιστή. Οι κωδικοί έρχονται κατευθείαν εδώ.',
    elsewhere: 'Η σελίδα που βλέπετε τώρα δεν είναι αυτή που ανοίξαμε',
    goThere: 'Μετάβαση στη σελίδα της Google',
    close: 'Κλείσιμο της σελίδας της Google',
    nothing: 'Αυτό που ήρθε από τη σελίδα δεν διαβάζεται σαν πίνακας με κωδικούς. Δοκιμάστε ξανά την «Εξαγωγή».',
    failed: 'Οι κωδικοί δεν μπήκαν. Δοκιμάστε ξανά την «Εξαγωγή».',
    troubles: {
      phrase: ['Ο λογαριασμός σας έχει δική του φράση κρυπτογράφησης', 'Η σελίδα της Google δεν μπορεί να δείξει τους κωδικούς.'],
      off: ['Οι κωδικοί σας δεν είναι στον λογαριασμό Google', 'Είναι μόνο στον browser όπου τους αποθηκεύσατε.'],
      refused: ['Η Google δεν δέχτηκε τη σύνδεση από εδώ', 'Δεν φταίτε εσείς. Υπάρχει και άλλος δρόμος.'],
    },
    otherWay: name => `Φέρτε τους από ${name}`,
    fromFile: 'Φέρτε τους από αρχείο',
  },
  en: {
    title: 'Passwords from Google',
    before: "Google's page will open",
    who: mail => `Sign in there with the account ${mail}.`,
    whoever: 'Sign in there with your account.',
    facts: ['At the top, beside the lock, it has to say google.com.', 'Only Google sees your Google password.', 'If it sends you a message about a new sign-in, that was you.'],
    open: 'Open the page',
    signIn: "Sign in on Google's page",
    check: 'At the top right of the page you see which account it is.',
    export: 'There, press',
    exportNames: ['Export passwords', 'Export'],
    exportHint: 'It will ask once more. Press “Export” again.',
    noFile: 'No file stays on this computer. The passwords come straight here.',
    elsewhere: 'The page that you see now is not the one that we opened',
    goThere: "Go to Google's page",
    close: "Close Google's page",
    nothing: 'What came from the page cannot be read as a table with passwords. Try “Export” again.',
    failed: 'The passwords were not taken in. Try “Export” again.',
    troubles: {
      phrase: ['Your account has an encryption phrase of its own', "Google's page cannot show the passwords."],
      off: ['Your passwords are not in your Google account', 'They are only in the browser where you saved them.'],
      refused: ['Google did not accept a sign-in from here', 'This is not your fault. There is another way.'],
    },
    otherWay: name => `Bring them from ${name}`,
    fromFile: 'Bring them from a file',
  },
}
const words = WORDS[language]

/** Addresses of Google that say why it does not go on. */
const TROUBLES = [
  [/^https:\/\/passwords\.google\.com\/error\/sync-passphrase/, 'phrase'],
  [/^https:\/\/passwords\.google\.com\/error\/sync-off/, 'off'],
  [/^https:\/\/accounts\.google\.com\/v3\/signin\/rejected/, 'refused'],
]

/** Calls `hear` with every address that this page goes to. */
function follow({ linkedBrowser: browser, documentGlobal: { gBrowser: pages } }, hear, signal) {
  const listener = {
    onLocationChange(one, progress, _request, location) {
      if (one === browser && progress.isTopLevel) hear(location)
    },
  }
  pages.addTabsProgressListener(listener)
  signal.addEventListener('abort', () => pages.removeTabsProgressListener(listener))
}

function fill(win, person, after) {
  const { signal } = win.closed
  const { body } = win
  body.classList.add('moving-body')
  const header = (title, hint) => make('header', {}, iconTile('key-round'), make('div', {}, make('h3', {}, title), make('p', {}, hint)))
  signal.addEventListener('abort', () => after?.())

  const otherWay = () =>
    wordButton(
      person ? words.otherWay(named(person.browser.name)) : words.fromFile,
      () => {
        win.close()
        openFileSteps('passwords', person)
      },
      { className: 'glass-button primary', autofocus: true },
    )

  pressOnce(body, signal)
  body.append(
    header(words.before, person?.mail ? words.who(person.mail) : words.whoever),
    make('ul', { className: 'moving-facts' }, ...words.facts.map(fact => make('li', {}, fact))),
    wordButton(words.open, open, { className: 'glass-button primary moving-go', autofocus: true }),
  )

  function open() {
    const tab = gBrowser.addTrustedTab('about:blank')
    gBrowser.selectedTab = tab
    const { linkedBrowser: browser } = tab
    lazy.keepOut(browser)
    const signIn = make('li', {}, make('div', {}, make('strong', {}, words.signIn), make('p', { className: 'set-hint' }, person?.mail ? `${person.mail}. ${words.check}` : words.check)))
    const [exportAt, exportButton] = words.exportNames
    const exporting = make(
      'li',
      {},
      make('div', {}, make('p', {}, `${words.export} `, make('b', {}, exportAt), ' › ', make('b', {}, exportButton), '.'), make('p', { className: 'set-hint' }, words.exportHint)),
    )
    const problem = make('p', { className: 'moving-problem', role: 'alert', hidden: true })
    const place = make('div', { className: 'moving', role: 'status' }, make('ol', { className: 'moving-steps' }, signIn, exporting), make('p', { className: 'set-hint' }, words.noFile))
    body.replaceChildren(problem, place)

    const closePage = () => {
      if (page.isConnected) page.documentGlobal.gBrowser.removeTab(page)
      win.close()
    }

    const usual = [...place.childNodes]
    /** Why it does not go on at Google, as the name of a sentence. */
    let trouble = null
    const done = new AbortController()
    /** Somebody can press «Export» more than once. */
    const work = workIn(win, 'passwords', {
      place,
      problem,
      failed: words.failed,
      show(results) {
        done.abort()
        askByItself(win, place, ...results, wordButton(words.close, closePage, { className: 'glass-button primary moving-go' }))
      },
    })

    async function bringTable(table) {
      let found = null
      try {
        found = lazy.passwordsInFile(table)
      } catch {
        // It is no table at all.
      }
      return found ? { all: await bringPasswords(found) } : { why: words.nothing }
    }

    /** Whether somebody looks at another page now. Beside that one the steps would say that it is Google's. */
    const isElsewhere = () => page.documentGlobal !== window || !(page.selected || (page.hasAttribute('floats') && !page.hasAttribute('away')))
    function goThere() {
      const { documentGlobal: there } = page
      there.gBrowser.selectedTab = page
      there.focus()
    }

    const instead = (title, ...parts) => [make('div', { className: 'moving-trouble' }, make('strong', {}, title), ...parts)]
    function stepsFor(state) {
      if (state === 'usual') return usual
      if (state === 'elsewhere') return instead(words.elsewhere, wordButton(words.goThere, goThere, { className: 'glass-button primary' }))
      const [title, hint] = words.troubles[state]
      return instead(title, make('p', {}, hint), otherWay())
    }
    let shown = 'usual'
    /** What stands there until something has come. Then that stays in sight, whatever Google says afterwards, and a file that was
     * found does so until there is an answer (`isAnew`). As long as it would only say the same again nothing is read out. */
    function showSteps({ isAnew = false } = {}) {
      // It was closed a moment ago, and the card goes too.
      if (!page) return
      const state = isElsewhere() ? 'elsewhere' : (trouble ?? 'usual')
      if (!isAnew && (state === shown || work.isInUse() || place.querySelector('.set-panel'))) return
      shown = state
      place.replaceChildren(...stepsFor(state))
    }
    gBrowser.tabContainer.addEventListener('TabSelect', showSteps, { signal })

    /** Gives back whether something came. */
    const bring = async one => {
      const hasCome = await work.next(one)
      showSteps()
      return hasCome
    }

    // Should Google hand its file over in another way one day, it is saved like any other, and found there.
    const bringFile = path => bring(() => bringPath('passwords', path, { anew: () => bringFile(path) }))
    waitForFile(
      'passwords',
      body,
      { ask: found => askByItself(win, place, found), take: bringFile, back: () => showSteps({ isAnew: true }), isBusy: work.isBusy },
      AbortSignal.any([signal, done.signal]),
    )

    function hearAddress({ spec, prePath }) {
      signIn.toggleAttribute('done', prePath === lazy.GOOGLE.origin)
      // The next address says that it worked after all, or that they try it once more.
      trouble = TROUBLES.find(([address]) => address.test(spec))?.[1] ?? null
      showSteps()
    }

    // Whoever closes Google's page is done with it. But it can also go on in another window of the browser, and there it is another
    // page for the engine.
    let page
    let stop = () => {}
    function stayWith(one) {
      page = one
      stop()
      stop = lazy.waitForTable(one.linkedBrowser, table => bring(() => bringTable(table)))
      follow(one, hearAddress, signal)
      showSteps()
      const closed = ({ detail }) => {
        page = detail.adoptedBy
        if (page) setTimeout(() => signal.aborted || stayWith(page))
        else win.close()
      }
      one.addEventListener('TabClose', closed, { signal })
      // With a whole window it goes without another word.
      one.documentGlobal.addEventListener('unload', () => page === one && win.close(), { signal })
    }
    stayWith(tab)
    signal.addEventListener('abort', () => stop())
    browser.fixupAndLoadURIString(lazy.GOOGLE.start, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) })
    browser.focus()
  }
}

/** Opens the card. `after` is called when it is gone again. */
export const openGooglePasswords = (person, after) =>
  openWindow({ id: 'google-passwords', title: words.title, icon: 'key-round', size: { width: 400, height: 430 }, place: firstPlace, isSimple: true, fill: win => fill(win, person, after) }, { anew: true })
