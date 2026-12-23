/* The page about a page that stopped. Firefox counts these pages and holds their reports, and is told exactly what its
 * own page would tell it. The rest comes from CrashedParent: the names and pictures of the pages, how often this one
 * stopped lately, and what the buttons do. */

import { icon, make } from './make.mjs'
import { badge, button, focusMain, focusMainSoon, row, shortName, showPicture, tile, two } from './recovery.mjs'

const WORDS = {
  el: {
    unnamed: 'Σελίδα χωρίς όνομα',
    one: { title: 'Αυτή η σελίδα σταμάτησε ξαφνικά', hint: 'Δεν χάθηκε. Ανοίξτε την ξανά και συνεχίστε από εκεί που είχατε μείνει.' },
    many: { title: count => `Σταμάτησαν ξαφνικά ${count} σελίδες`, hint: 'Δεν χάθηκαν. Ανοίξτε τις όλες μαζί, με ένα πάτημα.' },
    manyAgain: { title: count => `Σταμάτησαν πάλι ${count} σελίδες`, hint: 'Δεν χάθηκαν. Αυτή τη φορά ανοίξτε τις μία μία, για να δείτε ποια φταίει.' },
    again: { title: 'Αυτή η σελίδα σταμάτησε πάλι', hint: 'Δεν χάθηκε τίποτα. Ίσως φταίει η ίδια η σελίδα και όχι ο υπολογιστής σας.' },
    tired: { title: 'Αυτή η σελίδα σταμάτησε ξαφνικά', hint: 'Δεν χάθηκε τίποτα. Σταμάτησαν κι άλλες πριν από λίγο, οπότε μάλλον δεν φταίει αυτή.' },
    open: 'Άνοιγμα ξανά',
    openAll: count => `Άνοιγμα όλων (${count})`,
    onlyThis: 'Μόνο αυτή',
    close: 'Κλείσιμο',
    closeThis: 'Κλείσιμο αυτής',
    more: count => `και ${count} ακόμα`,
    wait: 'Περιμένετε…',
    thisOne: 'αυτή η σελίδα',
    times: count => `σταμάτησε ${count} φορές σε λίγα λεπτά`,
    safe: { title: 'Όλα τα άλλα είναι στη θέση τους', lines: ['Οι άλλες ανοιχτές σελίδες σας', 'Οι κωδικοί και τα αγαπημένα σας', 'Οι λήψεις σας'] },
    written: { title: 'Αν γράφατε κάτι εδώ', lines: ['Ίσως λείπει ένα μέρος του. Ρίξτε του μια ματιά πριν το στείλετε.'] },
    ways: {
      back: { title: 'Πίσω στην προηγούμενη σελίδα', button: 'Πίσω' },
      home: { title: 'Πίσω στην αρχική', hint: 'Δοκιμάστε αυτή τη σελίδα αργότερα.', button: 'Αρχική' },
      close: { title: 'Κλείσιμο αυτής της σελίδας', hint: 'Θα τη βρείτε στο ιστορικό όποτε τη θέλετε.', button: 'Κλείσιμο' },
      privately: { title: 'Δοκιμή σε ιδιωτικό παράθυρο', hint: 'Εκεί δεν δουλεύουν τα πρόσθετα, που μπορεί να φταίνε.', button: 'Άνοιγμα' },
      restart: { title: 'Κλείσιμο του browser και άνοιγμα ξανά', hint: 'Αυτό συχνά βοηθά, και όλες οι σελίδες σας επιστρέφουν.', hintPrivate: 'Αυτό συχνά βοηθά. Οι σελίδες σας επιστρέφουν, εκτός από τις ιδιωτικές.', button: 'Επανεκκίνηση' },
      restoreTab: { title: 'Άνοιγμα αυτής της σελίδας ξανά', hint: 'Συνεχίζετε από εκεί που είχατε μείνει.', button: 'Άνοιγμα ξανά' },
      oneMore: { title: 'Ακόμα μία δοκιμή', hint: 'Μερικές φορές φτιάχνει μόνη της σε λίγη ώρα.', button: 'Δοκιμή ξανά' },
    },
    report: {
      goes: 'Θα σταλεί μια τεχνική αναφορά, χωρίς τίποτα από τη σελίδα.',
      goesWithAddress: 'Θα σταλεί μια τεχνική αναφορά, μαζί με τη διεύθυνση της σελίδας.',
      nothing: 'Δεν θα σταλεί τίποτα για αυτό.',
      never: 'Δεν στέλνονται αναφορές.',
      gone: 'Η τεχνική αναφορά στάλθηκε. Ευχαριστούμε.',
      tell: 'Γράψτε μας τι κάνατε',
      stop: 'Να μη σταλεί',
      send: 'Να σταλεί',
      sendOnce: 'Να σταλεί αυτή τη φορά',
      question: 'Τι κάνατε εκείνη τη στιγμή;',
      example: 'Για παράδειγμα: πάτησα «Αγορά» και η σελίδα χάθηκε',
      secrets: 'Μη γράψετε κωδικούς ή στοιχεία κάρτας.',
      address: 'Να σταλεί και η διεύθυνση της σελίδας',
    },
  },
  en: {
    unnamed: 'Page without a name',
    one: { title: 'This page stopped suddenly', hint: 'It is not lost. Open it again and carry on where you left off.' },
    many: { title: count => `${count} pages stopped suddenly`, hint: 'They are not lost. Open them all together, with one press.' },
    manyAgain: { title: count => `${count} pages stopped again`, hint: 'They are not lost. This time open them one by one, to see which one is the cause.' },
    again: { title: 'This page stopped again', hint: 'Nothing is lost. It may be the page’s own fault, not your computer’s.' },
    tired: { title: 'This page stopped suddenly', hint: 'Nothing is lost. Others stopped a moment ago too, so this one is probably not to blame.' },
    open: 'Open again',
    openAll: count => `Open all (${count})`,
    onlyThis: 'Only this one',
    close: 'Close',
    closeThis: 'Close this one',
    more: count => `and ${count} more`,
    wait: 'Please wait…',
    thisOne: 'this page',
    times: count => `stopped ${count} times in a few minutes`,
    safe: { title: 'Everything else is in its place', lines: ['Your other open pages', 'Your passwords and favourites', 'Your downloads'] },
    written: { title: 'If you were writing here', lines: ['Part of it may be missing. Take a look at it before you send it.'] },
    ways: {
      back: { title: 'Back to the page before', button: 'Back' },
      home: { title: 'Back to the home page', hint: 'Try this page later.', button: 'Home' },
      close: { title: 'Close this page', hint: 'You will find it in your history whenever you want it.', button: 'Close' },
      privately: { title: 'Try it in a private window', hint: 'Extensions do not work there, and one of them may be the cause.', button: 'Open' },
      restart: { title: 'Close the browser and open it again', hint: 'This often helps, and all your pages come back.', hintPrivate: 'This often helps. Your pages come back, except for the private ones.', button: 'Restart' },
      restoreTab: { title: 'Open this page again', hint: 'You carry on where you left off.', button: 'Open again' },
      oneMore: { title: 'One more try', hint: 'Sometimes a page works again after a while.', button: 'Try again' },
    },
    report: {
      goes: 'A technical report will be sent, with nothing from the page in it.',
      goesWithAddress: 'A technical report will be sent, with the address of the page.',
      nothing: 'Nothing will be sent about this.',
      never: 'No reports are sent.',
      gone: 'The technical report was sent. Thank you.',
      tell: 'Tell us what you were doing',
      stop: 'Do not send it',
      send: 'Send it',
      sendOnce: 'Send it this time',
      question: 'What were you doing at that moment?',
      example: 'For example: I pressed “Buy” and the page was gone',
      secrets: 'Do not write passwords or card details.',
      address: 'Send the address of the page too',
    },
  },
}

const words = WORDS[document.documentElement.lang] ?? WORDS.en
const $ = selector => document.querySelector(selector)
const say = (name, data = null) => document.dispatchEvent(new CustomEvent('crashed:say', { detail: JSON.stringify({ name, data }), bubbles: true }))

const SHOWN = 5

/* ---- What is known. It arrives in pieces and can change while the page is open. */

/** How many pages are waiting to be opened again, as Firefox counts them. */
let count = 1
let facts = null
/** Whether there is a report at all, whether it goes out, and whether it went already. */
const report = { exists: false, isWanted: false, goes: false, isGone: false }

/* ---- The report */

const comments = make('textarea', { id: 'comments', rows: 3, maxlength: 2000, placeholder: words.report.example, 'aria-describedby': 'secrets' })
const withAddress = make('input', { type: 'checkbox', role: 'switch', id: 'includeURL', on: { change: showReport } })
const address = make('span', { className: 'note address' })
const form = make(
  'div',
  { className: 'panel', id: 'options', hidden: true },
  make('div', { className: 'question' }, make('label', { for: 'comments' }, words.report.question), comments, make('p', { className: 'note', id: 'secrets' }, words.report.secrets)),
  make('label', { className: 'row switch' }, make('span', { className: 'words' }, make('strong', {}, words.report.address), address), withAddress),
)
const sentence = make('p', { role: 'status' })
const tellUs = button(words.report.tell, write, { className: 'quiet', 'aria-controls': 'options' })
const change = button('', () => decide(!report.goes), { className: 'quiet', id: 'sendReport' })
const reportLine = make('footer', { className: 'report' }, make('div', { className: 'report-line' }, icon('bug'), sentence, make('span', { className: 'choices' }, tellUs, change)), form)

/** Nothing may go along that cannot be seen, so the form stays in sight for as long as a report goes out. */
let isWriting = false

function write() {
  isWriting = true
  showReport()
  comments.focus({ preventScroll: true })
  form.scrollIntoView({ block: 'nearest' })
}

function decide(goes) {
  report.goes = goes
  showReport()
}

function showReport() {
  const { exists, isWanted, goes, isGone } = report
  const { report: text } = words
  const going = withAddress.checked ? text.goesWithAddress : text.goes
  sentence.textContent = isGone ? text.gone : goes ? going : exists && !isWanted ? text.never : text.nothing
  change.textContent = goes ? text.stop : isWanted ? text.send : text.sendOnce
  change.hidden = !exists
  tellUs.hidden = !goes || isWriting
  form.hidden = !goes || !isWriting
  // What this page says about it has to stay true after it was closed.
  if (exists && !goes) say('refuse')
}

/** What goes with every step from here on. */
function answer() {
  const { exists, goes } = report
  const agreed = (goes && withAddress.checked && facts.address) || ''
  return {
    hasReport: exists,
    sendReport: goes,
    // The address stands with the words of the person as well: the list of what a report may hold has no place for
    // addresses, so that none ever leaves without being asked for.
    comments: goes ? [comments.value.trim(), agreed].filter(Boolean).join('\n\n') : '',
    includeURL: Boolean(agreed),
    URL: agreed,
    // This would turn on the reports for good. Only the settings do that.
    autoSubmit: false,
  }
}

/* ---- The pages, and what can be done */

/** Several quick presses count once. Should this page still be here a moment later, its buttons work again. */
let isTaken = false
function take(name) {
  if (isTaken) return
  isTaken = true
  setTimeout(() => (isTaken = false), 1500)
  say(name, answer())
}

const go = name => ({ target }) => {
  if (name === 'restart') {
    // This can take a moment. If it does not happen, the page is told, and the button is as before.
    target.disabled = true
    target.textContent = words.wait
  }
  take(name)
}
const step = (label, name, properties) => button(label, go(name), { id: name, ...properties })
const main = { className: 'primary' }

const nameOf = ({ name, site }) => name || site || words.unnamed
function pageRow(page, note, ...buttons) {
  const name = nameOf(page)
  page.badge = badge(page.image)
  return row(page.badge, name, [page.site === name ? '' : page.site, note].filter(Boolean).join('  ·  '), ...buttons)
}
/** Whoever has only this page would close the whole window with it. */
const away = label => (!facts.isAlone ? step(label, 'closeTab') : facts.isHome ? null : step(words.ways.home.button, 'home'))
/** The first line is about the other pages. Whoever has none must not begin to wonder which. */
function promises() {
  const { title, lines } = words.safe
  return two([tile('circle-check'), { title, lines: facts.hasOthers ? lines : lines.slice(1) }], [tile('keyboard', 'amber'), words.written])
}

const onePage = page => make('div', { className: 'panel' }, pageRow(page, '', away(words.close), step(words.open, 'restoreTab', main)), promises())

function manyPages(pages) {
  // This one first, then as many others as can be taken in at one look.
  const all = [...pages].sort((a, b) => b.isThis - a.isThis)
  const rest = count - Math.min(all.length, SHOWN)
  const onlyThis = isMain => step(words.onlyThis, 'restoreTab', isMain && main)
  const openAll = isMain => step(words.openAll(count), 'restoreAll', isMain && main)
  return make(
    'div',
    { className: 'panel several' },
    ...all.slice(0, SHOWN).map(page => pageRow(page, page.isThis ? words.thisOne : '')),
    rest > 0 ? make('p', { className: 'note more' }, words.more(rest)) : null,
    make('div', { className: 'row end' }, away(words.closeThis), make('span', { className: 'buttons' }, ...(facts.isAgain ? [openAll(false), onlyThis(true)] : [onlyThis(false), openAll(true)]))),
    promises(),
  )
}

const PICTURES = { back: ['arrow-left'], home: ['house'], close: ['x'], privately: ['eye-off'], restart: ['power', 'blue'], restoreTab: ['rotate-cw'] }

/** Something else than trying again, the best way first. */
function otherWays(page, isTired) {
  const { before, isAlone, isHome, isInHistory, hasPrivate, canTryPrivately, times } = facts
  const leave = before ? (before.isHome ? 'home' : 'back') : !isAlone ? 'close' : isHome ? null : 'home'
  // Private windows are gone after the browser was opened again, and what is offered first must not lose anything.
  const tired = hasPrivate ? ['restoreTab', leave, 'restart'] : ['restart', 'restoreTab', leave]
  const ways = isTired ? tired : [leave, canTryPrivately && 'privately', 'restoreTab', isHome && 'restart']
  const hints = {
    back: before && shortName(before.name),
    close: isInHistory ? words.ways.close.hint : words.ways.home.hint,
    restart: hasPrivate ? words.ways.restart.hintPrivate : words.ways.restart.hint,
  }
  const wayRow = (way, at) => {
    const { title, hint, button: label } = words.ways[way === 'restoreTab' && times > 1 ? 'oneMore' : way]
    return row(tile(...PICTURES[way]), title, hints[way] ?? hint, step(label, way === 'close' ? 'closeTab' : way, at ? {} : main))
  }
  return make('div', { className: 'panel ways' }, pageRow(page, times > 1 ? words.times(times) : ''), ...ways.filter(Boolean).map(wayRow))
}

/** What this moment is: one page or several, once or again, or many different ones in a short time. */
function kindOf({ times, others, isAgain }) {
  if (count > 1) return isAgain ? 'manyAgain' : 'many'
  if (others > 1) return 'tired'
  return times > 1 ? 'again' : 'one'
}

function show(heard) {
  facts = heard
  isTaken = false
  address.textContent = facts.address
  const { pages } = facts
  const own = pages.find(({ isThis }) => isThis)
  const kind = kindOf(facts)
  const { title, hint } = words[kind]
  // In the list of pages nothing changes.
  document.title = facts.label
  document.documentElement.dataset.kind = kind
  $('h1').textContent = typeof title === 'function' ? title(count) : title
  $('header p').textContent = hint
  const panel = count > 1 ? manyPages(pages) : kind === 'one' ? onePage(own) : otherWays(own, kind === 'tired')
  const before = $('#below > .panel')
  if (!before) {
    $('#below').append(panel, reportLine)
    // Several pages can stop at once. The keyboard belongs to the one in use, and to another when somebody turns to it.
    if (facts.isInUse) focusMainSoon()
    window.addEventListener('focus', () => focusMainSoon())
    return
  }
  const hadKeyboard = before.contains(document.activeElement)
  before.replaceWith(panel)
  if (hadKeyboard) focusMain()
}

/* ---- */

/** What the settings say decides at first, and again whenever it changes. */
function follow(areOn) {
  report.isWanted = report.goes = report.exists && areOn
  showReport()
}

/** What CrashedParent tells. */
const HEARD = {
  facts: show,
  images(images) {
    for (const [id, image] of images) {
      const page = facts.pages.find(one => one.id === id)
      if (page?.badge) showPicture(page.badge, image)
    }
  },
  /** Somebody pressed the button of the bar that loads a page once more. */
  again: () => take('restoreTab'),
  /** Somebody turned reports on or off in the settings. */
  reports: follow,
  /** The report about another page was refused, and it is the same one. */
  refused: () => report.goes && decide(false),
}
document.addEventListener('crashed:hear', ({ detail }) => {
  const { name, data } = JSON.parse(detail)
  HEARD[name](data)
})
// Nobody may be left without a way back. If nothing is heard, this page knows only the address, which stands in its own.
setTimeout(() => {
  if (facts) return
  const { host = '' } = URL.parse(new URLSearchParams(document.documentURI.split('?')[1]).get('u')) ?? {}
  show({ pages: [{ site: host, isThis: true }], label: host || words.unnamed, isInUse: true, times: 1, others: 0 })
}, 600)
RPMAddMessageListener('UpdateCount', ({ data }) => {
  count = data.count
  // Others came or went, and they are shown by their names.
  say('ready')
})
RPMAddMessageListener('SetCrashReportAvailable', ({ data }) => {
  report.exists = data.hasReport
  // Firefox also remembers what was chosen for another page some day. That does not count for this one.
  follow(!data.requestAutoSubmit)
  document.dispatchEvent(new CustomEvent('AboutTabCrashedReady', { bubbles: true }))
})
RPMAddMessageListener('CrashReportSent', () => {
  report.exists = report.isWanted = report.goes = false
  report.isGone = true
  showReport()
})

showReport()
document.dispatchEvent(new CustomEvent('AboutTabCrashedLoad', { bubbles: true }))
RPMSendAsyncMessage('Load')
