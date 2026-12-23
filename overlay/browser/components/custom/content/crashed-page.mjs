/* The page about a page that stopped. Firefox counts these pages, holds their reports and opens them again, and is
 * told exactly what its own page would tell it. The rest comes from CrashedParent: the names and pictures of the
 * pages, how often this one stopped lately, and what else can be done about it. */

import { icon, make } from './make.mjs'
import { badge, button, row, showPicture, tile, two } from './recovery.mjs'

const WORDS = {
  el: {
    unnamed: 'Σελίδα χωρίς όνομα',
    one: { title: 'Αυτή η σελίδα σταμάτησε ξαφνικά', hint: 'Δεν χάθηκε. Ανοίξτε την ξανά και θα συνεχίσετε από εκεί που ήσασταν.' },
    many: { title: count => `Σταμάτησαν ξαφνικά ${count} σελίδες`, hint: 'Δεν χάθηκαν. Ανοίξτε τις όλες μαζί, με ένα πάτημα.' },
    manyAgain: { title: count => `Σταμάτησαν πάλι ${count} σελίδες`, hint: 'Δεν χάθηκαν. Αυτή τη φορά ανοίξτε τις μία μία, για να δείτε ποια φταίει.' },
    again: { title: 'Αυτή η σελίδα σταμάτησε πάλι', hint: 'Δεν χάθηκε τίποτα. Ίσως φταίει η ίδια η σελίδα και όχι ο υπολογιστής σας.' },
    tired: { title: 'Αυτή η σελίδα σταμάτησε ξαφνικά', hint: 'Δεν χάθηκε τίποτα. Σταμάτησαν κι άλλες πριν από λίγο, οπότε μάλλον δεν φταίει αυτή.' },
    open: 'Άνοιγμα ξανά',
    openAll: count => `Άνοιγμα όλων (${count})`,
    onlyThis: 'Μόνο αυτή',
    close: 'Κλείσιμο',
    more: count => `και ${count} ακόμα`,
    wait: 'Περιμένετε…',
    thisOne: 'αυτή η σελίδα',
    times: count => `σταμάτησε ${count} φορές σε λίγα λεπτά`,
    safe: { title: 'Όλα τα άλλα είναι στη θέση τους', lines: ['Οι άλλες ανοιχτές σελίδες σας', 'Οι κωδικοί και τα αγαπημένα σας', 'Οι λήψεις σας'] },
    look: { title: 'Ρίξτε μια ματιά', lines: ['Αν γράφατε κάτι εδώ, ίσως λείπουν οι τελευταίες λέξεις. Δείτε το πριν το στείλετε.'] },
    ways: {
      back: { title: 'Πίσω στην προηγούμενη σελίδα', button: 'Πίσω' },
      home: { title: 'Πίσω στην αρχική', hint: 'Δοκιμάστε αυτή τη σελίδα αργότερα.', button: 'Αρχική' },
      close: { title: 'Κλείσιμο αυτής της σελίδας', hint: 'Θα τη βρείτε στο ιστορικό όποτε τη θέλετε.', button: 'Κλείσιμο' },
      privately: { title: 'Δοκιμή σε ιδιωτικό παράθυρο', hint: 'Εκεί δεν δουλεύουν τα πρόσθετα, που μπορεί να φταίνε.', button: 'Άνοιγμα' },
      restart: { title: 'Κλείσιμο του browser και άνοιγμα ξανά', hint: 'Αυτό συχνά βοηθά, και όλες οι σελίδες σας επιστρέφουν.', hintPrivate: 'Αυτό συχνά βοηθά. Οι σελίδες σας επιστρέφουν, εκτός από τις ιδιωτικές.', button: 'Άνοιγμα ξανά' },
      restoreTab: { title: 'Ακόμα μία δοκιμή', hint: 'Κάποιες φορές η σελίδα φτιάχνει σε λίγη ώρα.', button: 'Δοκιμή ξανά' },
    },
    report: {
      goes: 'Μόλις συνεχίσετε, στέλνεται και μια τεχνική αναφορά για να διορθωθεί.',
      stays: 'Δεν θα σταλεί αναφορά για αυτό.',
      never: 'Δεν στέλνονται αναφορές, όπως το έχετε ορίσει.',
      none: 'Δεν στέλνεται τίποτα για αυτό.',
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
    one: { title: 'This page stopped suddenly', hint: 'It is not lost. Open it again and carry on where you were.' },
    many: { title: count => `${count} pages stopped suddenly`, hint: 'They are not lost. Open them all together, with one press.' },
    manyAgain: { title: count => `${count} pages stopped again`, hint: 'They are not lost. This time open them one by one, to see which one is the cause.' },
    again: { title: 'This page stopped again', hint: 'Nothing is lost. It may be the page’s own fault, not your computer’s.' },
    tired: { title: 'This page stopped suddenly', hint: 'Nothing is lost. Others stopped a moment ago too, so this one is probably not to blame.' },
    open: 'Open again',
    openAll: count => `Open all (${count})`,
    onlyThis: 'Only this one',
    close: 'Close',
    more: count => `and ${count} more`,
    wait: 'Please wait…',
    thisOne: 'this page',
    times: count => `stopped ${count} times in a few minutes`,
    safe: { title: 'Everything else is in its place', lines: ['Your other open pages', 'Your passwords and favourites', 'Your downloads'] },
    look: { title: 'Take a look', lines: ['If you were writing something here, the last words may be missing. Check it before you send it.'] },
    ways: {
      back: { title: 'Back to the page before', button: 'Back' },
      home: { title: 'Back to the home page', hint: 'Try this page later.', button: 'Home' },
      close: { title: 'Close this page', hint: 'You will find it in your history whenever you want it.', button: 'Close' },
      privately: { title: 'Try it in a private window', hint: 'Extensions do not work there, and one of them may be the cause.', button: 'Open' },
      restart: { title: 'Close the browser and open it again', hint: 'This often helps, and all your pages come back.', hintPrivate: 'This often helps. Your pages come back, except for the private ones.', button: 'Open again' },
      restoreTab: { title: 'One more try', hint: 'Sometimes a page is repaired after a while.', button: 'Try again' },
    },
    report: {
      goes: 'When you go on, a technical report is sent to help repair this.',
      stays: 'No report will be sent about this.',
      never: 'No reports are sent, as you have set it.',
      none: 'Nothing is sent about this.',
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

/** A part of the address of this page, which names the one that stopped: `u` its address, `d` its name. */
const given = name => decodeURIComponent(new RegExp(`[?&]${name}=([^&]*)`).exec(document.documentURI)?.[1] ?? '').trim()

const address = given('u')
const site = /^https?:/.test(address) ? new URL(address).host.replace(/^www\./, '') : ''
const SHOWN = 5

document.title = given('d') || site || words.unnamed

/* ---- What is known. It arrives in pieces and can change while the page is open. */

/** How many pages are waiting to be opened again, as Firefox counts them. */
let count = 1
let facts = null
/** Whether there is a report at all, whether it goes out, and whether it went already. */
const report = { exists: false, isWanted: false, goes: false, isGone: false }

/* ---- The report */

const comments = make('textarea', { id: 'comments', rows: 3, maxlength: 2000, placeholder: words.report.example, 'aria-describedby': 'secrets' })
const withAddress = make('input', { type: 'checkbox', role: 'switch', id: 'includeURL' })
const form = make(
  'div',
  { className: 'panel', id: 'options', hidden: true },
  make('div', { className: 'question' }, make('label', { for: 'comments' }, words.report.question), comments, make('p', { className: 'note', id: 'secrets' }, words.report.secrets)),
  make('label', { className: 'row switch' }, make('span', { className: 'words' }, make('strong', {}, words.report.address), make('span', { className: 'note address' }, address)), withAddress),
)
const sentence = make('p', { role: 'status' })
const tellUs = button(words.report.tell, () => openForm(form.hidden), { className: 'quiet', 'aria-expanded': 'false', 'aria-controls': 'options' })
const change = button('', () => decide(!report.goes), { className: 'quiet', id: 'sendReport' })
const reportLine = make('footer', { className: 'report' }, make('div', { className: 'report-line' }, icon('bug'), sentence, make('span', { className: 'choices' }, tellUs, change)), form)

function openForm(isOpen) {
  form.hidden = !isOpen
  tellUs.ariaExpanded = String(isOpen)
  if (!isOpen) return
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
  sentence.textContent = isGone ? text.gone : !exists ? text.none : goes ? text.goes : isWanted ? text.stays : text.never
  change.textContent = goes ? text.stop : isWanted ? text.send : text.sendOnce
  change.hidden = isGone || !exists
  tellUs.hidden = change.hidden || !goes
  if (tellUs.hidden) openForm(false)
  // What this page says about it has to stay true after it was closed.
  if (exists && !goes) say('refuse')
}

/** What goes with every step from here on. */
function answer() {
  const { exists, goes } = report
  const includeURL = goes && withAddress.checked
  return {
    hasReport: exists,
    sendReport: goes,
    // The address stands with the words of the person as well: the list of what a report may hold has no place for
    // addresses, so that none ever leaves without being asked for.
    comments: goes ? [comments.value.trim(), includeURL && address].filter(Boolean).join('\n\n') : '',
    includeURL,
    URL: includeURL ? address : '',
    // This would turn on the reports for good. Only the settings do that.
    autoSubmit: false,
  }
}

/* ---- The pages, and what can be done */

const go = name => ({ target }) => {
  if (name === 'restart') {
    // This can take a moment. If it does not happen, the page is told, and the button is as before.
    target.disabled = true
    target.textContent = words.wait
  }
  if (['back', 'home', 'privately', 'restart'].includes(name)) say(name, answer())
  else RPMSendAsyncMessage(name, answer())
}
const step = (label, name, properties) => button(label, go(name), { id: name, ...properties })
const main = { className: 'primary' }

const nameOf = ({ name, site }) => name || site || words.unnamed
function pageRow(page, note, ...buttons) {
  page.badge = badge(page.image)
  return row(page.badge, nameOf(page), [page.site, note].filter(Boolean).join('  ·  '), ...buttons)
}
/** Whoever has only this page would close the whole window with it. */
const away = () => (!facts.isAlone ? step(words.close, 'closeTab') : facts.isHome ? null : step(words.ways.home.button, 'home'))
/** The first line is about the other pages. Whoever has none must not begin to wonder which. */
function promises() {
  const { title, lines } = words.safe
  return two([tile('circle-check'), { title, lines: facts.hasOthers ? lines : lines.slice(1) }], [tile('keyboard', 'amber'), words.look])
}

const onePage = page => make('div', { className: 'panel' }, pageRow(page, '', away(), step(words.open, 'restoreTab', main)), promises())

function manyPages(pages) {
  // This one first, then as many others as can be taken in at one look.
  const all = [...pages].sort((a, b) => b.isThis - a.isThis)
  const rest = count - Math.min(all.length, SHOWN)
  return make(
    'div',
    { className: 'panel several' },
    ...all.slice(0, SHOWN).map(page => pageRow(page, page.isThis ? words.thisOne : '')),
    rest > 0 ? make('p', { className: 'note more' }, words.more(rest)) : null,
    make('div', { className: 'row end' }, away(), make('span', { className: 'buttons' }, step(words.onlyThis, 'restoreTab', facts.isAgain ? main : {}), step(words.openAll(count), 'restoreAll', facts.isAgain ? {} : main))),
    promises(),
  )
}

const PICTURES = { back: 'arrow-left', home: 'house', close: 'x', privately: 'eye-off', restart: 'power', restoreTab: 'rotate-cw' }

/** Something else than trying again, the best way first. */
function otherWays(page, isTired) {
  const { before, isAlone, isInHistory, hasPrivate, canOpenPrivately, times } = facts
  const leave = before?.isHome ? 'home' : before ? 'back' : isAlone ? 'home' : 'close'
  // Private windows are gone after the browser was opened again, and what is offered first must not lose anything.
  const tired = hasPrivate ? ['restoreTab', leave, 'restart'] : ['restart', 'restoreTab', leave]
  const ways = isTired ? tired : [leave, canOpenPrivately && 'privately', 'restoreTab'].filter(Boolean)
  const hints = {
    back: before?.name,
    close: isInHistory ? words.ways.close.hint : words.ways.home.hint,
    restart: hasPrivate ? words.ways.restart.hintPrivate : words.ways.restart.hint,
  }
  const wayRow = (way, at) => {
    const { title, hint, button: label } = words.ways[way]
    return row(tile(PICTURES[way]), title, hints[way] ?? hint, step(label, way === 'close' ? 'closeTab' : way, at ? {} : main))
  }
  return make('div', { className: 'panel ways' }, pageRow(page, times > 1 ? words.times(times) : ''), ...ways.map(wayRow))
}

/** What this moment is: one page or several, once or again, or many different ones in a short time. */
function kindOf({ times, others, isAgain }) {
  if (count > 1) return isAgain ? 'manyAgain' : 'many'
  if (others > 1) return 'tired'
  return times > 1 ? 'again' : 'one'
}

function show() {
  if (!facts) return
  const { pages } = facts
  const own = pages.find(({ isThis }) => isThis)
  const kind = kindOf(facts)
  const { title, hint } = words[kind]
  document.title = nameOf(own)
  document.documentElement.dataset.kind = kind
  $('h1').textContent = typeof title === 'function' ? title(count) : title
  $('header p').textContent = hint
  const usedKeyboard = $('#below > .panel')?.contains(document.activeElement)
  const panel = count > 1 ? manyPages(pages) : kind === 'one' ? onePage(own) : otherWays(own, kind === 'tired')
  const before = $('#below > .panel')
  if (before) before.replaceWith(panel)
  else $('#below').append(panel, reportLine)
  if (usedKeyboard || isCalm) takeKeyboard()
}

/** Somebody may have been writing when the page stopped. The next words of that must not press a button. */
let isCalm = false
setTimeout(() => {
  isCalm = true
  takeKeyboard()
}, 700)

function takeKeyboard() {
  if (document.activeElement === document.body) $('.primary')?.focus({ focusVisible: false })
}

/* ---- */

/** What the settings say decides at first, and again whenever it changes. */
function follow(areOn) {
  report.isWanted = report.goes = report.exists && areOn
  showReport()
}

document.addEventListener('crashed:hear', ({ detail }) => {
  const { images, reportsAreOn, isRefused, ...heard } = JSON.parse(detail)
  if (reportsAreOn !== undefined) {
    follow(reportsAreOn)
    return
  }
  if (isRefused) {
    if (report.goes) decide(false)
    return
  }
  if (images) {
    for (const [id, image] of images) {
      const page = facts.pages.find(one => one.id === id)
      if (page?.badge) showPicture(page.badge, image)
    }
    return
  }
  facts = heard
  show()
})
// Nobody may be left without a way back. If nothing is heard, this page says what it knows by itself.
setTimeout(() => {
  if (facts) return
  facts = { pages: [{ name: given('d'), site, isThis: true }], times: 1, others: 0 }
  show()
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
