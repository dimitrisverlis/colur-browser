/* The list under a field of a page: what was typed there before, saved names with their passwords, a new password, one-time codes,
 * cards and addresses, and what the page itself suggests. Firefox finds all this and fills it in. From us come the lines, a
 * sentence above them that says what they are and what will happen, and a way to get rid of one of them. */

import { ask, fitTo } from './at-field.mjs'
import { icon, iconTile, make, pictureButton } from './make.mjs'
import { say } from './toast.mjs'
import { language } from './texts.mjs'
import { marks, plain } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  FormHistory: 'resource://gre/modules/FormHistory.sys.mjs',
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  notePress: 'resource://custom/offers.sys.mjs',
  offerAt: 'resource://custom/offers.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  wordIn: 'resource://custom/offers.sys.mjs',
})

const WORDS = {
  el: {
    typedBefore: 'Όσα γράψατε παλιότερα',
    fromPage: 'Προτάσεις της σελίδας',
    typedHere: 'Όσα γράψατε σε αυτή τη σελίδα',
    names: 'Τα ονόματα που έχετε κρατήσει',
    withPassword: 'Με ένα πάτημα συμπληρώνεται και ο κωδικός',
    passwords: ['Ο κωδικός σας για αυτή τη σελίδα', 'Οι κωδικοί σας για αυτή τη σελίδα'],
    noName: 'Χωρίς όνομα χρήστη',
    savedOn: day => `αποθηκεύτηκε στις ${day}`,
    from: site => `για το ${site}`,
    allPasswords: 'Όλοι οι κωδικοί σας',
    unlock: 'Ξεκλείδωμα κωδικών',
    unlockForms: { card: 'Ξεκλείδωμα, για τις κάρτες σας', address: 'Ξεκλείδωμα, για τις διευθύνσεις σας' },
    code: 'Κωδικός μίας χρήσης',
    codeFor: name => `για το ${name}`,
    gives: { 'cc-number': 'τον αριθμό', 'cc-csc': 'τα ψηφία πίσω από την κάρτα' },
    writes: list => `γράφει ${list.join(' και ')}`,
    newPassword: 'Νέος δυνατός κωδικός',
    remembered: 'Δεν χρειάζεται να τον θυμάστε. Ο browser τον κρατά σε αυτόν τον υπολογιστή και τον συμπληρώνει μόνος του.',
    willAsk: 'Ο browser θα σας ρωτήσει αν θέλετε να τον κρατήσει, για να μη χρειάζεται να τον θυμάστε.',
    noPassword: ['Είσοδος χωρίς κωδικό', 'Άλλος τρόπος χωρίς κωδικό'],
    passkey: 'Με δακτυλικό αποτύπωμα, πρόσωπο ή PIN',
    withPasskey: 'Με passkey, χωρίς κωδικό',
    bring: browser => `Φέρτε τους κωδικούς σας από το ${browser}`,
    bringHint: site => `για το ${site} και για άλλες σελίδες`,
    addresses: 'Με ένα πάτημα συμπληρώνονται και τα υπόλοιπα',
    cards: 'Οι κάρτες σας',
    allAddresses: 'Όλες οι διευθύνσεις σας',
    allCards: 'Όλες οι κάρτες σας',
    clear: 'Καθαρισμός όσων συμπληρώθηκαν',
    unsafe: 'Η σύνδεση δεν είναι ασφαλής. Μη γράψετε εδώ κωδικούς ή στοιχεία κάρτας.',
    forget: 'Να μην προτείνεται ξανά',
    forgotten: 'Δεν θα προτείνεται πια',
  },
  en: {
    typedBefore: 'What you typed before',
    fromPage: 'Suggested by the page',
    typedHere: 'What you typed on this page',
    names: 'The names you have saved',
    withPassword: 'One press fills in the password too',
    passwords: ['Your password for this page', 'Your passwords for this page'],
    noName: 'No user name',
    savedOn: day => `saved on ${day}`,
    from: site => `for ${site}`,
    allPasswords: 'All your passwords',
    unlock: 'Unlock your passwords',
    unlockForms: { card: 'Unlock, for your cards', address: 'Unlock, for your addresses' },
    code: 'One-time code',
    codeFor: name => `for ${name}`,
    gives: { 'cc-number': 'the number', 'cc-csc': 'the digits on its back' },
    writes: list => `writes ${list.join(' and ')}`,
    newPassword: 'New strong password',
    remembered: 'You do not have to remember it. The browser keeps it on this computer and fills it in by itself.',
    willAsk: 'The browser will ask whether to keep it, so that you do not have to remember it.',
    noPassword: ['Sign in without a password', 'Another way without a password'],
    passkey: 'With your fingerprint, your face or a PIN',
    withPasskey: 'With a passkey, without a password',
    bring: browser => `Bring your passwords from ${browser}`,
    bringHint: site => `for ${site} and other pages`,
    addresses: 'One press fills in the other details too',
    cards: 'Your cards',
    allAddresses: 'All your addresses',
    allCards: 'All your cards',
    clear: 'Clear what was filled in',
    unsafe: 'The connection is not safe. Do not type passwords or card details here.',
    forget: 'Do not suggest this again',
    forgotten: 'It will not be suggested any more',
  },
}
const words = WORDS[language]

const BROWSERS = { chrome: 'Google Chrome', chromium: 'Chromium', 'chromium-edge': 'Microsoft Edge' }
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' })

/* ---- What each line shows */

/** A key, and as soon as it is known the picture of the page to which the password belongs. */
function pictureOf(origin) {
  const tile = iconTile('key-round')
  const show = async () => {
    const isHere = gBrowser.contentPrincipal.originNoSuffix === origin
    const address = isHere ? gBrowser.selectedTab.getAttribute('image') : (await lazy.PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(origin)))?.dataURI.spec
    if (!address) return
    const picture = make('img', { src: address, alt: '', width: 18, height: 18 })
    await picture.decode()
    tile.dataset.image = ''
    tile.replaceChildren(picture)
  }
  show().catch(() => {})
  return tile
}

const cardPicture = src => make('img', { className: 'field-card', src, alt: '' })
const inALine = (...parts) => parts.filter(Boolean).join('  ·  ')

/** What lies in the locked file, in our own words: those of the page's side could say anything (offers.sys.mjs). */
const OFFERS = {
  unlock: ({ of }) => ({ group: 'new', picture: iconTile('lock'), title: of ? words.unlockForms[of] : words.unlock }),
  code: ({ name, site }) => ({ group: 'codes', picture: iconTile('key-round'), title: words.code, note: inALine(name ? words.codeFor(name) : null, site) }),
  card: ({ image, last, title, expiry, gives }) => ({
    group: 'cards',
    picture: image ? cardPicture(image) : iconTile('credit-card'),
    title: `•••• ${last}`,
    note: inALine(title, expiry, gives.length ? words.writes(gives.map(name => words.gives[name])) : null),
  }),
  address: ({ title, note }) => ({ group: 'addresses', picture: iconTile('map-pin'), title, note }),
}

const KINDS = {
  fromhistory: ({ label }) => ({ group: 'typedBefore', title: label, canForget: true }),

  /** What the page suggests can have a name of its own for people. Then what is really written stands behind it. */
  page: ({ label, value }) => ({ group: 'fromPage', title: label, end: value !== label ? make('small', {}, value) : null }),

  // These two stand under the name in the question whether a password should be kept.
  'possible-username': ({ label }) => ({ group: 'typedHere', title: label }),
  login: ({ label }) => ({ group: 'names', title: label }),

  loginWithOrigin({ about }) {
    const { fillMessageData: login, isDuplicateUsername, isOriginMatched } = about
    const notes = [
      isOriginMatched && login.httpRealm === null ? null : words.from(login.displayOrigin),
      login.username && !isDuplicateUsername ? null : words.savedOn(day.format(login.timePasswordChanged)),
    ]
    return { group: 'logins', picture: pictureOf(login.origin), title: login.username || words.noName, note: notes.filter(Boolean).join('  ·  ') }
  },

  generatedPassword: ({ about }) => ({
    group: 'new',
    picture: iconTile('shield-check'),
    title: words.newPassword,
    code: about.generatedPassword,
    note: about.willAutoSaveGeneratedPassword ? words.remembered : words.willAsk,
  }),

  /** Signing in without a password: one line for each name that is known, and a last one for everything else. */
  generic({ label, about, isFirst }) {
    const isKnown = Boolean(about.fillMessageData?.selection?.credentialId)
    return { group: 'new', picture: iconTile('fingerprint'), title: isKnown ? label : words.noPassword[isFirst ? 0 : 1], note: isKnown ? words.withPasskey : isFirst ? words.passkey : null }
  },

  importableLogins: ({ label, about }) => ({ group: 'new', picture: iconTile('download'), title: words.bring(BROWSERS[label] ?? label), note: words.bringHint(about.hostname.replace(/^www\./, '')) }),
  // It leads to a help page of Mozilla.
  importableLearnMore: () => null,

  autofill({ label, image, about }) {
    const isCard = Boolean(about.fillMessageData?.profile?.['cc-number'])
    return { group: isCard ? 'cards' : 'addresses', picture: isCard && image?.startsWith('chrome:') ? cardPicture(image) : iconTile(isCard ? 'credit-card' : 'map-pin'), title: label, note: about.secondary }
  },

  action({ label, about }) {
    const [small, title, leads] = {
      'FormAutofill:ClearForm': ['undo-2', words.clear],
      'FormAutofill:OpenAddressPreferences': ['map-pin', words.allAddresses, true],
      'FormAutofill:OpenPaymentPreferences': ['credit-card', words.allCards, true],
    }[about.fillMessageName] ?? ['info', label]
    return { group: 'more', small, title, end: leads ? icon('chevron-right') : null }
  },

  loginsFooter: () => ({ group: 'more', small: 'key-round', title: words.allPasswords, end: icon('chevron-right') }),

  insecureWarning: () => ({ group: 'unsafe', small: 'triangle-alert', title: words.unsafe, isNote: true }),
}

/** What the page's side has written down beside a line. */
function aboutOf(comment) {
  try {
    return comment.startsWith('{') ? JSON.parse(comment) : {}
  } catch {
    return {}
  }
}

function describe(results, index, page) {
  const style = results.getStyleAt(index)
  const about = aboutOf(results.getCommentAt(index))
  const word = lazy.wordIn(about)
  if (word) {
    const offer = lazy.offerAt(page, word)
    // Without one the page's side has made it up. Nothing would come of it.
    return offer ? { ...OFFERS[offer.kind](offer), lead: { word, isHarmless: Boolean(offer.isHarmless) } } : null
  }
  const kind = Object.hasOwn(KINDS, style) ? KINDS[style] : KINDS.page
  return kind({
    label: results.getLabelAt(index),
    value: results.getValueAt(index),
    image: results.getImageAt(index),
    about,
    isFirst: !index || results.getStyleAt(index - 1) !== style,
  })
}

/* ---- What was typed until now, and where it stands in what is suggested */

/** Only these are looked for with what was typed. */
const FOUND = ['typedBefore', 'fromPage', 'logins']

/** Firefox does not say it, so the page is asked. */
let typed = ''

/** One letter alone would be found in every word. It only counts at the beginning, where Firefox looks for it too. */
function pieces(label) {
  const [first, ...rest] = label
  if (plain(typed).length === 1) return plain(first ?? '') === plain(typed) ? [make('b', {}, first), rest.join('')] : [label]
  return marks(label, typed).map(([piece, isTyped]) => (isTyped ? make('b', {}, piece) : piece))
}

async function markTyped(popup) {
  if (!popup.querySelector('.field-title[found]')) return
  const now = (await ask('typed')) ?? ''
  if (now === typed) return
  typed = now
  for (const title of popup.querySelectorAll('.field-title[found]')) title.replaceChildren(...pieces(title.textContent))
}

/* ---- The list */

/** The list that stands there now: { page, rows }. Rows that an earlier one has left behind, or one of another page, lead nowhere any more. */
let drawing = null

/** For each row to something out of the locked file: its `word` (offers.sys.mjs), in which list it is, `since` when, and since when it has been `still`, in the same `place` on
 * the screen. */
const leads = new WeakMap()

/** Where the arrows have led, as it is counted here: to which line, `when` somebody has pressed the last of them, and `since` when the light has been there. The page's side
 * moves the light, and could bring it to any line. */
const keys = { goal: -1, when: -Infinity, since: Infinity, isOnTheWay: false, haveLed: false }
/** Whoever sees the light later than that after the arrow may have given up on it. So it has to stand there as long first. */
const LATE = 500
const forgetKeys = () => Object.assign(keys, { isOnTheWay: false, haveLed: false, when: -Infinity })
/** Whether somebody means the line with the light when they press Enter. */
const isMeant = () => keys.haveLed && (keys.since - keys.when < LATE || ChromeUtils.now() - keys.since >= LATE)

const placeOf = row => {
  const { left, top, width, height } = row.getBoundingClientRect()
  return [mozInnerScreenX + left, mozInnerScreenY + top, width, height].map(Math.round).join()
}

/** So often somebody looks whether these rows are where they were. */
const OFTEN = 50
/** The page's side can bring one of them under a mouse that is just pressing another line: with the light, with bold letters that need a line more, with a list
 * in another place. */
function watchPlaces(popup, mine) {
  const look = () => {
    if (drawing !== mine || !popup.popupOpen) return clearInterval(watching)
    for (const row of mine.rows) {
      const lead = leads.get(row)
      const place = placeOf(row)
      if (place !== lead.place) Object.assign(lead, { place, still: ChromeUtils.now() })
    }
    return undefined
  }
  const watching = setInterval(look, OFTEN)
}

function rowOf(entry, popup) {
  const row = document.createXULElement('richlistitem')
  row.className = 'field-row own'
  // Pointing at a line lights it, as in every other list of ours.
  row.selectedByMouseOver = true
  // Every entry of Firefox keeps its place, because the page counts them too.
  if (!entry) {
    row.hidden = true
    return row
  }
  const { group, picture, small, title, code, note, end, isNote, canForget, lead } = entry
  if (lead) {
    leads.set(row, { ...lead, drawing, since: ChromeUtils.now(), place: '', still: Infinity })
    drawing.rows.push(row)
  }
  const isFound = FOUND.includes(group)
  row.dataset.group = group
  row.toggleAttribute('note', Boolean(isNote))
  row.disabled = Boolean(isNote)
  row.setAttribute('aria-label', [title, end?.textContent, code, note].filter(Boolean).join(', '))
  row.append(
    ...[
      picture ?? (small ? icon(small) : null),
      make(
        'span',
        { className: 'field-words' },
        make('span', { className: 'field-title', found: isFound }, ...(isFound ? pieces(title) : [title])),
        code ? make('code', {}, code) : null,
        note ? make('small', {}, note) : null,
      ),
      end,
      canForget ? forgetButton(row, popup) : null,
    ].filter(Boolean),
  )
  return row
}

function forgetButton(row, popup) {
  const button = pictureButton('x', words.forget, () => forget(row, popup), { tabindex: '-1' })
  // Otherwise the press on the cross would also be one on its line.
  for (const type of ['mousedown', 'mouseup']) button.addEventListener(type, event => event.stopPropagation())
  return button
}

/** The page's side takes it out of the list and out of the memory, as Firefox does for the Delete key. */
async function forget(row, popup) {
  popup.selectedIndex = popup.richlistbox.getIndexOfItem(row)
  const gone = await ask('forget')
  if (!gone) return
  say(`${words.forgotten}: ${gone.value}`, { picture: 'list-x', undo: () => lazy.FormHistory.update({ op: 'add', ...gone }) })
}

/** What a group of lines is, or what will happen. Not all of them need to say it. */
const TITLES = {
  typedBefore: () => words.typedBefore,
  fromPage: () => words.fromPage,
  typedHere: () => words.typedHere,
  names: () => words.names,
  logins: ({ isPassword, count }) => (isPassword ? words.passwords[count > 1 ? 1 : 0] : words.withPassword),
  addresses: () => words.addresses,
  cards: () => words.cards,
}

/** A page can suggest thousands. So many are there at once, and the others follow without keeping anybody waiting. */
const AT_ONCE = 100

async function draw(popup) {
  const { richlistbox: list, selectedIndex, matchCount } = popup
  const { controller: results, currentActor } = popup.mInput
  const mine = (drawing = { page: currentActor?.manager, rows: [] })
  const wasLocked = Boolean(list.querySelector('.field-row[disabled]:not([note])'))
  // First of all: when the page's side has written something that nobody can draw, nothing may be left of the list before.
  list.replaceChildren()
  forgetKeys()
  const places = [...Array(matchCount).keys()]
  const entries = places.map(index => describe(results, index, mine.page))
  // Of all lines only the last one of a sign-in page says what kind of field this is.
  const last = places.find(index => results.getStyleAt(index) === 'loginsFooter')
  const isPassword = last !== undefined && JSON.parse(results.getCommentAt(last)).telemetryEventData.typeWasPassword
  // Cards cannot be pressed for a moment, because a page could lure somebody to press just where they appear. That
  // counts for new lines too (AutoCompleteParent.sys.mjs), and for everything out of the locked file.
  const isLocked = wasLocked || entries.some(entry => entry?.lead && !entry.lead.isHarmless)

  let before = null
  const linesOf = entry => {
    const lines = []
    if (entry && entry.group !== before) {
      const title = TITLES[entry.group]?.({ isPassword, count: entries.filter(one => one?.group === entry.group).length })
      if (title) lines.push(make('div', { className: 'field-heading', dataset: { group: entry.group } }, title))
      else if (before && before !== 'unsafe') lines.push(make('hr'))
      before = entry.group
    }
    return [...lines, rowOf(entry, popup)]
  }
  list.replaceChildren(...entries.slice(0, AT_ONCE).flatMap(linesOf))
  if (selectedIndex >= 0) popup.selectedIndex = Math.min(selectedIndex, matchCount - 1)
  if (isLocked) currentActor.delayPopupInput()
  if (entries.some(entry => entry?.lead)) watchPlaces(popup, mine)
  markTyped(popup).catch(() => {})

  // Some pages ask for the name first and for the password on the next page.
  const heading = popup.querySelector('[data-group="logins"].field-heading')
  if (heading && !isPassword) ask('hasPassword').then(has => has === false && (heading.textContent = words.names), () => {})

  for (let from = AT_ONCE; from < matchCount; from += AT_ONCE) {
    await new Promise(resolve => setTimeout(resolve))
    if (drawing !== mine || !popup.popupOpen) return
    list.append(...entries.slice(from, from + AT_ONCE).flatMap(linesOf))
  }
}

/** With these keys somebody goes through the list. All others mean what stands in the field. */
const MOVES = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']

export function buildSuggestions() {
  requestIdleCallback(() => ChromeUtils.importESModule('resource://custom/typed-before.sys.mjs'))

  const popup = document.getElementById('PopupAutoComplete')
  popup._invalidate = () => draw(popup)
  // The name of the cross, drawn like those of all our buttons (hints.mjs).
  popup.setAttribute('tooltip', 'aHTMLTooltip')
  // The styles say how many lines are seen at once.
  popup.adjustHeight = () => {}

  const { openPopupAtScreenRect } = popup
  popup.openPopupAtScreenRect = function (place, left, top, width, ...more) {
    fitTo(popup, { left, width })
    return openPopupAtScreenRect.call(popup, place, left, top, width, ...more)
  }

  // What comes out of the locked file goes to a page only after a press on its line (offers.sys.mjs). A line that has only just come, or that has just moved, is none that
  // somebody means.
  const canBeTaken = (row, isByMouse) => {
    const lead = leads.get(row)
    if (!lead || row.disabled || lead.drawing !== drawing || drawing.page !== popup.mInput.currentActor?.manager) return false
    const isRipe = since => ChromeUtils.now() - since >= Services.prefs.getIntPref('security.notification_enable_delay')
    return lead.isHarmless || (isRipe(lead.since) && (!isByMouse || (isRipe(lead.still) && lead.place === placeOf(row))))
  }
  const take = row => lazy.notePress(window, drawing.page, leads.get(row).word)
  popup.addEventListener('popuphidden', ({ target }) => target === popup && (drawing = null))
  let held = null
  popup.addEventListener(
    'mousedown',
    event => {
      // The keyboard stays in the field of the page. Without this the list would close at once.
      event.preventDefault()
      const row = event.target.closest('.field-row')
      held = event.button === 0 && canBeTaken(row, true) ? row : null
    },
    true,
  )
  popup.addEventListener(
    'mouseup',
    event => {
      const row = event.target.closest('.field-row')
      const isTaken = Boolean(row) && row === held && canBeTaken(row, true)
      held = null
      if (!leads.has(row)) return
      // A press that does not count leaves the list open, and the next one can.
      if (!isTaken) return event.stopPropagation()
      // Whoever is quick presses before the light is there.
      popup.selectedIndex = popup.richlistbox.getIndexOfItem(row)
      take(row)
    },
    true,
  )

  // The line under the mouse is lit, and a press takes it. The keys have nothing to do with it: whoever goes on typing
  // and presses Enter, Tab or Delete would otherwise send, or lose, something they never chose. A list that opens under
  // a mouse that lies still has not even been pointed at.
  let mouse = null
  let isPointed = false
  // Enter takes nothing from a line on which the light is for another reason than the arrows.
  const goOn = key => {
    const now = ChromeUtils.now()
    // Several arrows can be on their way at once. One that has led nowhere is forgotten after a while.
    const from = keys.isOnTheWay && now - keys.when < LATE ? keys.goal : popup.selectedIndex
    const goal = popup.getNextIndex(key.endsWith('Up'), key.startsWith('Page') ? 5 : 1, from, popup.matchCount - 1)
    Object.assign(keys, { goal, when: now, isOnTheWay: true })
  }
  const arrive = () => {
    const isThere = keys.isOnTheWay && popup.selectedIndex === keys.goal
    Object.assign(keys, { haveLed: isThere && !isPointed, since: ChromeUtils.now(), isOnTheWay: keys.isOnTheWay && !isThere })
  }
  /** Somebody has chosen with the arrows and presses Enter a moment too early for it to count. The page would take that for its own, and maybe send the form. */
  const isTooEarly = () => keys.when > -Infinity && Boolean(drawing?.rows.length) && (drawing.rows.some(row => row.disabled) || leads.has(popup.richlistbox.selectedItem))
  const lift = () => {
    isPointed = false
    popup.mInput.currentActor?.clearAutoCompletePreview()
    popup.selectedIndex = -1
  }
  popup.addEventListener(
    'mousemove',
    event => {
      const place = `${event.screenX} ${event.screenY}`
      if (mouse === null || mouse === place) event.stopPropagation()
      else isPointed = true
      mouse = place
    },
    true,
  )
  popup.addEventListener('mouseleave', () => isPointed && popup.popupOpen && lift())
  const pressKey = event => {
    if (!popup.popupOpen) return
    const { key } = event
    if (MOVES.includes(key)) {
      isPointed = false
      goOn(key)
    } else if (isPointed || key.length === 1 || key === 'Backspace') lift()
    const { selectedItem: lit } = popup.richlistbox
    if (['Enter', 'Tab'].includes(key) && isMeant() && canBeTaken(lit)) take(lit)
    else if (key === 'Enter' && isTooEarly()) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (key !== 'Delete') return
    // It works as the cross does, and can be taken back in the same way.
    const row = popup.richlistbox.selectedItem
    if (!row?.querySelector('button')) return
    event.preventDefault()
    event.stopPropagation()
    forget(row, popup)
  }
  window.addEventListener('keydown', pressKey, true)

  // What an extension shows at the side lies in a document of its own. Firefox keeps a second list there, but without
  // any style.
  const side = document.getElementById('sidebar')
  side.addEventListener(
    'load',
    () => {
      if (side.contentDocument.documentURI !== 'chrome://browser/content/webext-panels.xhtml') return
      const { prototype } = side.contentDocument.createXULElement('browser').constructor
      Object.defineProperty(prototype, 'autoCompletePopup', { get: () => popup })
      side.contentWindow.addEventListener('keydown', pressKey, true)
    },
    true,
  )

  // An address of the engine's own shows itself in all its fields before it is chosen.
  popup.addEventListener('select', () => {
    arrive()
    popup.mInput.currentActor?.previewAutoCompleteEntry()
  })
  popup.addEventListener('popupshowing', ({ target }) => {
    if (target !== popup) return
    mouse = null
    held = null
    forgetKeys()
    // In the question whether a password should be kept it belongs to a field of our own window.
    if (popup.anchorNode) {
      const { left, width } = popup.anchorNode.getBoundingClientRect()
      fitTo(popup, { left: left + mozInnerScreenX, width })
    }
    // For all passwords Firefox opens a page of its own. Its address leads to our window (lead.mjs), but when it is
    // opened like this no page appears for a moment and goes again.
    lazy.LoginHelper.openPasswordManager = win => win.openTrustedLinkIn('about:logins', 'tab')
  })
}
