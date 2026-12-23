/* The list under a field of a page: what was typed there before, saved names with their passwords, a new password,
 * addresses, and what the page itself suggests. Firefox finds all this and fills it in. From us come the lines, a
 * sentence above them that says what they are and what will happen, and a way to get rid of one of them. */

import { ask, fitTo } from './at-field.mjs'
import { icon, iconTile, make, pictureButton } from './make.mjs'
import { say } from './toast.mjs'
import { language, text } from './texts.mjs'
import { marks } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  FormHistory: 'resource://gre/modules/FormHistory.sys.mjs',
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
})

const WORDS = {
  el: {
    typedBefore: 'Όσα γράψατε παλιότερα',
    fromPage: 'Προτάσεις της σελίδας',
    names: 'Τα ονόματα που έχετε κρατήσει',
    withPassword: 'Με ένα πάτημα συμπληρώνεται και ο κωδικός',
    passwords: ['Ο κωδικός σας για αυτή τη σελίδα', 'Οι κωδικοί σας για αυτή τη σελίδα'],
    noName: 'Χωρίς όνομα χρήστη',
    savedOn: day => `αποθηκεύτηκε στις ${day}`,
    from: site => `για το ${site}`,
    allPasswords: 'Όλοι οι κωδικοί σας',
    newPassword: 'Νέος δυνατός κωδικός',
    remembered: 'Δεν χρειάζεται να τον θυμάστε. Ο browser τον κρατά σε αυτόν τον υπολογιστή και τον συμπληρώνει μόνος του.',
    willAsk: 'Ο browser θα σας ρωτήσει αν θέλετε να τον κρατήσει, για να μη χρειάζεται να τον θυμάστε.',
    passkey: 'Με δαχτυλικό αποτύπωμα, πρόσωπο ή PIN',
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
    names: 'The names you have saved',
    withPassword: 'One press fills in the password too',
    passwords: ['Your password for this page', 'Your passwords for this page'],
    noName: 'No user name',
    savedOn: day => `saved on ${day}`,
    from: site => `for ${site}`,
    allPasswords: 'All your passwords',
    newPassword: 'New strong password',
    remembered: 'You do not have to remember it. The browser keeps it on this computer and fills it in by itself.',
    willAsk: 'The browser will ask whether to keep it, so that you do not have to remember it.',
    passkey: 'With your fingerprint, your face or a PIN',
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
function pictureOf({ origin, isHere }) {
  const tile = iconTile('key-round')
  const show = async () => {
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

const bold = (label, typed) => marks(label, typed).map(([piece, isTyped]) => (isTyped ? make('b', {}, piece) : piece))

/** The part of Firefox that looks for what was typed before. It also knows what stands in the field now. */
function memoryOf(popup) {
  try {
    return popup.mInput.currentActor.manager.getActor('FormHistory')
  } catch {
    // A page without such a memory.
    return {}
  }
}

const KINDS = {
  fromhistory: ({ label, typed }) => ({ group: 'typedBefore', title: bold(label, typed), canForget: true }),

  /** What the page suggests can have a name of its own for people. Then what is really written stands behind it. */
  page: ({ label, value, typed }) => ({ group: 'fromPage', title: bold(label, typed), end: value !== label ? make('small', {}, value) : null }),

  loginWithOrigin({ about }) {
    const { fillMessageData: login, isDuplicateUsername, isOriginMatched } = about
    const notes = [
      isOriginMatched && login.httpRealm === null ? null : words.from(login.displayOrigin),
      login.username && !isDuplicateUsername ? null : words.savedOn(day.format(login.timePasswordChanged)),
    ]
    return { group: 'logins', picture: pictureOf({ origin: login.origin, isHere: isOriginMatched }), title: [login.username || words.noName], note: notes.filter(Boolean).join('  ·  ') }
  },

  generatedPassword: ({ about }) => ({
    group: 'new',
    picture: iconTile('shield-check'),
    title: [words.newPassword],
    code: about.generatedPassword,
    note: about.willAutoSaveGeneratedPassword ? words.remembered : words.willAsk,
  }),

  generic: ({ label, image, about }) => ({
    group: 'new',
    picture: image.endsWith('/passkey.svg') ? iconTile('fingerprint') : iconTile('user-round'),
    title: [label],
    note: about.secondary || (image.endsWith('/passkey.svg') ? words.passkey : null),
  }),

  importableLogins: ({ label, about }) => ({ group: 'new', picture: iconTile('download'), title: [words.bring(BROWSERS[label] ?? label)], note: words.bringHint(about.hostname.replace(/^www\./, '')) }),
  // It leads to a help page of Mozilla.
  importableLearnMore: () => null,

  autofill({ label, image, about }) {
    const isCard = Boolean(about.fillMessageData?.profile?.['cc-number'])
    return {
      group: isCard ? 'cards' : 'addresses',
      picture: isCard && image ? make('img', { className: 'field-card', src: image, alt: '' }) : iconTile(isCard ? 'credit-card' : 'map-pin'),
      title: [label],
      note: about.secondary,
    }
  },

  action({ label, about }) {
    const [small, title, leads] = {
      'FormAutofill:ClearForm': ['undo-2', words.clear],
      'FormAutofill:OpenAddressPreferences': ['map-pin', words.allAddresses, true],
      'FormAutofill:OpenPaymentPreferences': ['credit-card', words.allCards, true],
    }[about.fillMessageName] ?? ['info', label]
    return { group: 'more', small, title: [title], end: leads ? icon('chevron-right') : null }
  },

  loginsFooter: () => ({ group: 'more', small: 'key-round', title: [words.allPasswords], end: icon('chevron-right') }),

  insecureWarning: () => ({ group: 'unsafe', small: 'triangle-alert', title: [words.unsafe], isNote: true }),
}
KINDS.login = KINDS.loginWithOrigin

function describe(results, index, typed) {
  const style = results.getStyleAt(index)
  const comment = results.getCommentAt(index)
  const kind = Object.hasOwn(KINDS, style) ? KINDS[style] : KINDS.page
  return kind({
    label: results.getLabelAt(index),
    value: results.getValueAt(index),
    image: results.getImageAt(index),
    about: comment.startsWith('{') ? JSON.parse(comment) : {},
    typed,
  })
}

/* ---- The list */

function rowOf(entry, popup) {
  const row = document.createXULElement('richlistitem')
  row.className = 'field-row own'
  // Pointing at a line chooses it, as in every other list of ours.
  row.selectedByMouseOver = true
  // Every entry of Firefox keeps its place, because the page counts them too.
  if (!entry) {
    row.hidden = true
    return row
  }
  const { group, picture, small, title, code, note, end, isNote, canForget } = entry
  row.dataset.group = group
  row.toggleAttribute('note', Boolean(isNote))
  row.disabled = Boolean(isNote)
  row.setAttribute('aria-label', [title.map(part => part.textContent ?? part).join(''), end?.textContent, code, note].filter(Boolean).join(', '))
  row.append(
    ...[
      picture ?? (small ? icon(small) : null),
      make('span', { className: 'field-words' }, make('span', { className: 'field-title' }, ...title), code ? make('code', {}, code) : null, note ? make('small', {}, note) : null),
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
  // Otherwise it would be there again with the next letter, because Firefox goes on from what it found last.
  memoryOf(popup).previousSearchString = ''
  say(`${words.forgotten}: ${gone.value}`, { picture: 'list-x', undo: () => lazy.FormHistory.update({ op: 'add', ...gone }) })
}

/** What a group of lines is, or what will happen. Not all of them need to say it. */
const TITLES = {
  typedBefore: () => words.typedBefore,
  fromPage: () => words.fromPage,
  logins: ({ isPassword, count }) => (isPassword ? words.passwords[count > 1 ? 1 : 0] : words.withPassword),
  addresses: () => words.addresses,
  cards: () => words.cards,
}

function draw(popup) {
  const { controller: results } = popup.mInput
  const { selectedIndex } = popup
  const typed = memoryOf(popup).previousSearchString ?? ''
  const places = [...Array(popup.matchCount).keys()]
  const entries = places.map(index => describe(results, index, typed))
  // Of all lines only the last one of a sign-in page says what kind of field this is.
  const last = places.find(index => results.getStyleAt(index) === 'loginsFooter')
  const isPassword = last !== undefined && JSON.parse(results.getCommentAt(last)).telemetryEventData.typeWasPassword
  const parts = []
  let before = null
  for (const entry of entries) {
    if (entry && entry.group !== before) {
      const title = TITLES[entry.group]?.({ isPassword, count: entries.filter(one => one?.group === entry.group).length })
      if (title) parts.push(make('div', { className: 'field-heading', dataset: { group: entry.group } }, title))
      else if (before && before !== 'unsafe') parts.push(make('hr'))
      before = entry.group
    }
    parts.push(rowOf(entry, popup))
  }
  popup.richlistbox.replaceChildren(...parts)
  if (selectedIndex >= 0) popup.selectedIndex = Math.min(selectedIndex, entries.length - 1)

  // Some pages ask for the name first and for the password on the next page.
  const heading = popup.querySelector('[data-group="logins"].field-heading')
  if (heading && !isPassword) ask('hasPassword').then(has => has === false && (heading.textContent = words.names), () => {})
}

export function buildSuggestions() {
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

  // The keyboard stays in the field of the page. Without this the list would close at once.
  popup.addEventListener('mousedown', event => event.preventDefault(), true)

  // A list that opens under a mouse that lies still has not been pointed at. Whoever goes on typing and then presses
  // Enter would send something they never chose.
  let mouse = null
  let byMouse = false
  popup.addEventListener(
    'mousemove',
    event => {
      const place = `${event.screenX} ${event.screenY}`
      if (mouse === null || mouse === place) event.stopPropagation()
      else byMouse = true
      mouse = place
    },
    true,
  )
  popup.addEventListener('mouseleave', () => {
    if (byMouse && popup.popupOpen) {
      popup.mInput.currentActor?.clearAutoCompletePreview()
      popup.selectedIndex = -1
    }
    byMouse = false
  })
  // An address shows itself in all its fields before it is chosen.
  popup.addEventListener('select', () => popup.mInput.currentActor?.previewAutoCompleteEntry())
  popup.addEventListener('popupshowing', ({ target }) => {
    if (target !== popup) return
    mouse = null
    // For all passwords Firefox opens a page of its own. Its address leads to our window (lead.mjs), but when it is
    // opened like this no page appears for a moment and goes again.
    lazy.LoginHelper.openPasswordManager = win => win.openTrustedLinkIn('about:logins', 'tab')
  })
  // Delete works as the cross does, and can be taken back in the same way.
  window.addEventListener(
    'keydown',
    event => {
      byMouse = false
      if (event.key !== 'Delete' || !popup.popupOpen) return
      const row = popup.richlistbox.selectedItem
      if (!row?.querySelector('button')) return
      event.preventDefault()
      event.stopPropagation()
      forget(row, popup)
    },
    true,
  )
}
