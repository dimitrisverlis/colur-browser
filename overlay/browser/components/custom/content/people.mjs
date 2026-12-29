/* Everybody who has a browser of their own here (people.sys.mjs): who they are, somebody more, another name or picture, and what counts
 * for all of them. */

import { has } from './features.mjs'
import { inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { extensionsThere, offerExtensions } from './moving-extensions.mjs'
import { openFileSteps } from './moving-file.mjs'
import { SETTINGS } from './setting-list.mjs'
import { about, choiceRow, onceRead, pressOnce, sureButton, switchRow } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { isUsedLast, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'people', () => ChromeUtils.importESModule('resource://custom/people.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  choicesIn: 'resource://custom/firefox-files.sys.mjs',
  copyExtensions: 'resource://custom/own-extensions.sys.mjs',
  copyInto: 'resource://custom/firefox-files.sys.mjs',
  copyPictures: 'resource://custom/home-pictures.sys.mjs',
  vaultOf: 'resource://custom/vault.sys.mjs',
  ownExtensions: 'resource://custom/own-extensions.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  Preferences: 'resource://gre/modules/Preferences.sys.mjs',
})

const { prefs } = Services

const WORDS = {
  el: {
    title: 'Άτομα',
    about: 'Κάθε άτομο, και κάθε λογαριασμός σας, με δικό του browser.',
    heads: {
      alone: ['Ένας browser για κάθε άτομο', 'Με δικά του αγαπημένα, ιστορικό, κωδικούς και συνδέσεις. Έτσι χωρίζετε και τη δουλειά από το σπίτι.'],
      list: ['Άτομα', 'Το καθένα έχει δικά του αγαπημένα, ιστορικό, κωδικούς και συνδέσεις.'],
      add: ['Νέο άτομο', 'Ο browser του ανοίγει σε δικό του παράθυρο, δίπλα στο δικό σας.'],
      change: ['Όνομα και εικόνα', 'Τα βλέπουν όλα τα άτομα εδώ.'],
    },
    you: 'Εσείς',
    isOpenNow: 'Ανοιχτό τώρα',
    open: 'Άνοιγμα',
    change: 'Αλλαγή',
    add: 'Νέο άτομο',
    openAs: name => `Άνοιγμα ως «${name}»`,
    found: names => `Βρήκαμε τα άτομα που είχατε εδώ: ${names}`,
    foundHint: 'Τα πράγματά τους είναι στη θέση τους.',
    findAgain: 'Φέρτε τα ξανά',
    kinds: { me: ['Για μένα, χωριστά', 'Για τη δουλειά ή για δεύτερο λογαριασμό. Όλα φαίνονται όπως εδώ.'], other: ['Για άλλο άτομο', 'Αρχίζει με δικές του ερωτήσεις και ρυθμίσεις.'] },
    kind: 'Για ποιον είναι;',
    name: 'Όνομα',
    names: { me: 'Δουλειά', other: '' },
    yourName: 'Πώς να λέμε εσάς;',
    yourNameHint: 'Για να ξεχωρίζετε. Το βλέπουν μόνο όσοι ανοίγουν αυτόν τον browser.',
    look: 'Εικόνα',
    colour: 'Χρώμα',
    colours: { blue: 'μπλε', green: 'πράσινο', amber: 'πορτοκαλί', red: 'κόκκινο', violet: 'μωβ', pink: 'ροζ', grey: 'γκρι', brown: 'καφέ' },
    pictures: { '': 'το πρώτο γράμμα', house: 'σπίτι', 'building-2': 'γραφείο', 'book-open': 'βιβλίο', music: 'μουσική', film: 'ταινία', camera: 'φωτογραφική μηχανή', palette: 'χρώματα', map: 'χάρτης', star: 'αστέρι', puzzle: 'παζλ', sun: 'ήλιος' },
    bring: 'Να έρθουν και πράγματα από άλλον browser;',
    bringHint: 'Τα πράγματα άλλου ανθρώπου μόνο αν συμφωνεί.',
    nobody: 'Όχι, να αρχίσει άδειο',
    whole: 'Με τους κωδικούς και τις συνδέσεις σας',
    extensions: ['Μαζί με τα πρόσθετά μου', 'Όπως τα έχετε εδώ. Διαχειριστές κωδικών και πορτοφόλια έρχονται χωρίς τη σύνδεσή τους.'],
    without: names => `Χωρίς τις ρυθμίσεις τους ήρθαν: ${names}`,
    came: (name, list) => `Από τον ${name} ήρθαν: ${list}`,
    nothingCame: name => `Δεν ήρθε τίποτα από τον ${name}. Δοκιμάστε με κλειστό τον ${name}`,
    favourites: ['αγαπημένο', 'αγαπημένα'],
    passwords: ['κωδικός', 'κωδικοί'],
    lacks: 'Οι κωδικοί δεν ήρθαν, γιατί αυτός ο Firefox τους κρατά με καινούριο τρόπο',
    showHow: 'Δείτε πώς',
    signIns: 'οι συνδέσεις σας',
    make: 'Φτιάξτε το',
    making: 'Φτιάχνεται…',
    save: 'Αποθήκευση',
    made: name => `Ο browser για το άτομο «${name}» ανοίγει`,
    failed: 'Δεν έγινε. Δοκιμάστε ξανά.',
    remove: 'Διαγραφή',
    removeHint: name => `Σβήνονται όλα όσα έχει εδώ το άτομο «${name}»: αγαπημένα, ιστορικό, κωδικοί και συνδέσεις. Δεν γυρίζουν πίσω.`,
    removeSure: 'Ναι, να σβηστούν όλα',
    fileStays: 'Μόνο το κλειδωμένο αρχείο με τους κωδικούς του μένει εκεί που είναι.',
    isOpen: name => `Κλείστε πρώτα τον browser για το άτομο «${name}», και δοκιμάστε ξανά`,
    removed: name => `Το άτομο «${name}» διαγράφηκε`,
    all: 'Για όλα τα άτομα',
    ask: 'Ερώτηση στο άνοιγμα',
    askHint: 'Όταν ανοίγει ο browser, ρωτά ποιος είναι.',
    usual: 'Σύνδεσμοι από άλλα προγράμματα',
    usualHint: 'Σε ποιον browser ανοίγουν, για παράδειγμα από ένα email.',
    last: 'Στον τελευταίο που χρησιμοποιήσατε',
    notLocked: 'Δεν είναι κλειδωμένα μεταξύ τους: όποιος ανοίγει αυτόν τον υπολογιστή με τον δικό σας λογαριασμό των Windows, τα ανοίγει όλα.',
    cameBack: 'Όλα είναι εδώ όπως στο αντίγραφο ασφαλείας',
  },
  en: {
    title: 'People',
    about: 'Everybody, and each of your accounts, with a browser of its own.',
    heads: {
      alone: ['A browser for everybody', 'With favourites, history, passwords and sign-ins of its own. You can also keep your work apart from your home.'],
      list: ['People', 'Each has favourites, history, passwords and sign-ins of its own.'],
      add: ['Somebody new', 'Their browser opens in a window of its own, beside yours.'],
      change: ['Name and picture', 'Everybody here sees them.'],
    },
    you: 'You',
    isOpenNow: 'Open now',
    open: 'Open',
    change: 'Change',
    add: 'Somebody new',
    openAs: name => `Open as “${name}”`,
    found: names => `We found the people you had here: ${names}`,
    foundHint: 'Their things are where they were.',
    findAgain: 'Bring them back',
    kinds: { me: ['For me, separately', 'For work, or for a second account. Everything looks as it does here.'], other: ['For somebody else', 'It begins with their own questions and settings.'] },
    kind: 'Who is it for?',
    name: 'Name',
    names: { me: 'Work', other: '' },
    yourName: 'What shall we call you?',
    yourNameHint: 'So that you can be told apart. Only whoever opens this browser sees it.',
    look: 'Picture',
    colour: 'Colour',
    colours: { blue: 'blue', green: 'green', amber: 'orange', red: 'red', violet: 'violet', pink: 'pink', grey: 'grey', brown: 'brown' },
    pictures: { '': 'the first letter', house: 'house', 'building-2': 'office', 'book-open': 'book', music: 'music', film: 'film', camera: 'camera', palette: 'colours', map: 'map', star: 'star', puzzle: 'puzzle', sun: 'sun' },
    bring: 'Shall things from another browser come too?',
    bringHint: 'Those of somebody else only if they agree.',
    nobody: 'No, let it begin empty',
    whole: 'With your passwords and sign-ins',
    extensions: ['With my extensions', 'As you have them here. Password managers and wallets come without their sign-in.'],
    without: names => `These came without their settings: ${names}`,
    came: (name, list) => `These came from ${name}: ${list}`,
    nothingCame: name => `Nothing came from ${name}. Try again with ${name} closed`,
    favourites: ['favourite', 'favourites'],
    passwords: ['password', 'passwords'],
    lacks: 'The passwords did not come, because this Firefox keeps them in a new way',
    showHow: 'Show me how',
    signIns: 'your sign-ins',
    make: 'Make it',
    making: 'Making it…',
    save: 'Save',
    made: name => `The browser for “${name}” is opening`,
    failed: 'That did not work. Please try again.',
    remove: 'Delete',
    removeHint: name => `Everything that “${name}” has here is deleted: favourites, history, passwords and sign-ins. It cannot be brought back.`,
    removeSure: 'Yes, delete all of it',
    fileStays: 'Only the locked file with their passwords stays where it is.',
    isOpen: name => `Close the browser of “${name}” first, and try again`,
    removed: name => `“${name}” was deleted`,
    all: 'For everybody',
    ask: 'Ask at the start',
    askHint: 'When the browser opens it asks who is there.',
    usual: 'Links from other programs',
    usualHint: 'In whose browser they open, for example out of an email.',
    last: 'In the one that you used last',
    notLocked: 'They are not locked from each other: whoever opens this computer with your account of Windows can open all of them.',
    cameBack: 'Everything is here as in the backup',
  },
}
const words = WORDS[language]

export { words as peopleWords }

export const canPeople = () => lazy.people.canShare()

/* ---- Faces */

const firstLetter = name => [...name.trim()][0]?.toLocaleUpperCase(language) ?? ''
const partsOf = look => {
  const [colour, picture = ''] = look.split(' ')
  return { colour, picture }
}
const colourOf = look => lazy.people.COLOURS[partsOf(look).colour] ?? lazy.people.COLOURS.blue

/** Somebody as a round picture: the first letter of their name, or a picture that they chose, on their colour. */
export function faceOf({ name, look }) {
  const { picture } = partsOf(look)
  const circle = make('span', { className: 'person-face', 'aria-hidden': 'true' }, picture ? icon(picture) : firstLetter(name))
  circle.style.setProperty('--face', colourOf(look))
  return circle
}

const SIZE = 96

/** The same picture as a file, for the list that all of them share, and for Windows. */
export async function pictureOf({ name, look }) {
  const { picture } = partsOf(look)
  const canvas = new OffscreenCanvas(SIZE, SIZE)
  const pen = canvas.getContext('2d')
  const middle = SIZE / 2
  pen.fillStyle = colourOf(look)
  pen.beginPath()
  pen.arc(middle, middle, middle, 0, 2 * Math.PI)
  pen.fill()
  if (picture) {
    const drawing = await (await fetch(import.meta.resolve(`./icons/${picture}.svg`))).text()
    const image = new Image()
    image.src = `data:image/svg+xml,${encodeURIComponent(drawing.replace(/(context-fill|context-stroke|currentColor)( #\w+)?/g, '#ffffff'))}`
    await image.decode()
    pen.drawImage(image, SIZE / 4, SIZE / 4, middle, middle)
  } else {
    pen.fillStyle = '#ffffff'
    pen.font = `600 ${middle}px "Fira Sans", sans-serif`
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    pen.fillText(firstLetter(name), middle, middle + SIZE / 24)
  }
  return new File([await canvas.convertToBlob()], 'face.png', { type: 'image/png' })
}

/* ---- What somebody gets for the beginning */

/** What the engine does not keep under a name. It is put in place when the new browser opens for the first time (beginNew). */
const LATER = ['textSize', 'searchEngine', 'adverts']

/** What goes with the settings although no switch of ours names it: how wide the list at the side is, what the menus show, somebody's own styles, how
 * the engine was before a part of the browser was switched off (setting-has.mjs), and which exceptions it makes for sites that strict protection would
 * break. */
const ALSO = ['custom.rail.narrow', 'custom.rail.width', 'custom.lists', 'custom.look.pieces', 'custom.has.noted.passwords', 'custom.has.noted.translation', ...['baseline.enabled', 'convenience.enabled', 'hasMigratedCategoryPrefs'].map(name => `privacy.trackingprotection.allow_list.${name}`)]

/** Everything that this person has changed about their browser, for one more of their own. */
async function mySettings() {
  const names = Object.values(SETTINGS)
    .flatMap(({ prefs: some = [] }) => some)
    .filter(name => lazy.Preferences.isSet(name))
  const others = Object.fromEntries(await Promise.all(LATER.map(async id => [id, await SETTINGS[id].read()])))
  return {
    ...Object.fromEntries(names.map(name => [name, lazy.Preferences.get(name)])),
    'custom.guide.done': true,
    'custom.crashes.asked': prefs.getBoolPref('custom.crashes.asked', false),
    ...Object.fromEntries(ALSO.filter(name => lazy.Preferences.isSet(name)).map(name => [name, lazy.Preferences.get(name)])),
    [NEW_SETTINGS]: JSON.stringify(others),
  }
}

/** Somebody else sees the guide first, in the language that is spoken here. */
const theirSettings = () => (prefs.prefHasUserValue('intl.locale.requested') ? { 'intl.locale.requested': prefs.getStringPref('intl.locale.requested') } : {})

const NEW_SETTINGS = 'custom.people.settings'
/** From which browser everything was put in place before this one opened for the first time, and who that was there (old-browser.sys.mjs). */
const NEW_FROM = 'custom.people.from'
const NEW_WHOSE = 'custom.people.from.person'
/** Whether the passwords had to stay there (firefox-files.sys.mjs). */
const LACKS = 'custom.people.lacks'
/** The favourites beside the address (favourites-bar.mjs). */
const BAR = 'custom.favourites.bar'
const isWhole = ({ browser }) => browser.isLikeFirefox
/** Whether somebody has heard already that there were others here before. */
const FOUND = 'custom.people.found'

const number = new Intl.NumberFormat(language)
const amount = (count, [one, many]) => `${number.format(count)} ${count === 1 ? one : many}`

/** Says what came from there, or that nothing did, and then that the extensions of this person can come too. */
async function tellWhatCame(name, whose) {
  const database = await lazy.PlacesUtils.promiseDBConnection()
  const [row] = await database.execute("SELECT COUNT(*) AS count FROM moz_bookmarks b JOIN moz_places h ON h.id = b.fk WHERE b.type = 1 AND h.url NOT GLOB 'place:*'")
  const [favourites, passwords] = [row.getResultByName('count'), await Services.logins.countLoginsAsync('', '', '')]
  const lacks = prefs.getBoolPref(LACKS, false)
  prefs.clearUserPref(LACKS)
  const list = [favourites && amount(favourites, words.favourites), passwords && amount(passwords, words.passwords), Services.cookies.cookies.length && words.signIns].filter(Boolean)
  const sentence = list.length ? words.came(name, new Intl.ListFormat(language).format(list)) : words.nothingCame(name)
  const person = (await lazy.peopleElsewhere()).find(({ id }) => id === whose)
  const count = person ? await extensionsThere(person) : 0
  const next = () => count && offerExtensions(person, count)
  const showHow = () => {
    openFileSteps('passwords', null)
    next()
  }
  say(lacks ? `${sentence}. ${words.lacks}` : sentence, { picture: list.length && !lacks ? 'circle-check' : 'triangle-alert', button: lacks ? [words.showHow, showHow] : undefined, gone: next, stays: true })
}

/** What a new browser still has to do when it opens for the first time. */
async function beginNew() {
  const [from, whose] = [NEW_FROM, NEW_WHOSE].map(name => prefs.getStringPref(name, ''))
  for (const name of [NEW_FROM, NEW_WHOSE]) prefs.clearUserPref(name)
  if (from) await tellWhatCame(from, whose).catch(console.error)
  const others = prefs.getStringPref(NEW_SETTINGS, '')
  if (!others) return
  prefs.clearUserPref(NEW_SETTINGS)
  for (const [id, value] of Object.entries(JSON.parse(others))) if ((await SETTINGS[id].read()) !== value) await Promise.resolve(SETTINGS[id].write(value)).catch(error => {
    console.error(error)
    SETTINGS[id].failed?.()
  })
}

/* ---- The window */

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons.filter(Boolean))
const hint = sentence => make('p', { className: 'set-hint' }, sentence)

const COLOURS = Object.keys(words.colours)
const PICTURES = Object.keys(words.pictures)

/** A row of small round choices. One of them can be reached with the keyboard, and the arrows go to the others. */
function looksRow(label, names, draw, choose) {
  const element = make('span', { className: 'person-looks', role: 'radiogroup', 'aria-label': label })
  const values = Object.keys(names)
  element.append(...values.map(value => make('button', { type: 'button', role: 'radio', className: 'person-look', title: names[value], 'aria-label': names[value], on: { click: () => choose(value) } })))
  element.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    const at = [...element.children].indexOf(event.target)
    if (!step || at < 0) return
    event.preventDefault()
    const next = (at + step + values.length) % values.length
    choose(values[next])
    element.children[next].focus()
  })
  return {
    element,
    show(chosen) {
      for (const [at, value] of values.entries()) {
        const one = element.children[at]
        one.ariaChecked = String(value === chosen)
        one.tabIndex = value === chosen ? 0 : -1
        one.replaceChildren(draw(value))
      }
    },
  }
}

/** Who somebody is, to be written and chosen: a field for the name, the pictures and the colours. `who` follows what is chosen. Enter in the
 * field does the main thing of the window. */
function whoRows(who, title, note) {
  const field = make('input', { type: 'text', value: who.name, maxlength: 40, spellcheck: 'false', 'aria-label': title })
  const shown = make('span', { className: 'person-shown' })
  const choose = change => {
    const { colour, picture } = { ...partsOf(who.look), ...change }
    who.look = [colour, picture].filter(Boolean).join(' ')
    show()
  }
  const pictures = looksRow(words.look, words.pictures, value => (value ? icon(value) : make('b', {}, firstLetter(who.name) || 'Α')), picture => choose({ picture }))
  const colours = looksRow(words.colour, words.colours, value => faceOf({ name: '', look: value }), colour => choose({ colour }))
  function show() {
    const { colour, picture } = partsOf(who.look)
    shown.replaceChildren(faceOf(who))
    pictures.show(picture)
    colours.show(colour)
  }
  field.addEventListener('input', () => {
    who.name = field.value
    show()
  })
  field.addEventListener('keydown', ({ key, repeat, isComposing }) => key === 'Enter' && !repeat && !isComposing && field.closest('.moving').querySelector('.moving-go').click())
  show()
  return panel(
    row(
      make('div', { className: 'person-who' }, shown, make('label', { className: 'person-name' }, make('strong', {}, title), note ? make('span', { className: 'set-hint' }, note) : null, make('span', { className: 'glass-search' }, field))),
      make('div', { className: 'person-choices' }, pictures.element, colours.element),
    ),
  )
}

/** Those of other browsers whose things could come along. Somebody without a name is only an empty place there. */
const elsewhere = async () => (await lazy.peopleElsewhere().catch(() => [])).filter(({ name, mail, used }) => name || mail || used)

/** With `person`, somebody of another browser whose things shall come (old-browser.sys.mjs), it begins with the question about them. */
function fill(win, person) {
  const { signal } = win.closed
  const { people } = lazy
  const head = make('div', {}, make('h3'), make('p'))
  const place = pressOnce(make('div', { className: 'moving' }))
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('users'), head), place)

  let shown = ''
  /** What the list was drawn from. When it would only say the same again it stays, with the keyboard in it, and only what counts for
   * everybody is set anew. */
  let drawn = ''
  let setShared = null
  function show(name, state, ...parts) {
    if (signal.aborted) return
    drawn = state
    shown = name
    for (const [at, line] of words.heads[name].entries()) head.children[at].textContent = line
    place.replaceChildren(...parts.filter(Boolean))
    win.body.scrollTop = 0
    if (win.isInFront) win.takeKeyboard()
  }
  const failed = error => {
    console.error(error)
    say(words.failed, { picture: 'triangle-alert' })
  }
  const back = () => list().catch(failed)
  const cancel = () => wordButton(text.cancel, back)

  async function list() {
    const all = await people.everybody()
    const more = wordButton(words.add, () => add().catch(failed), { className: 'glass-button primary moving-go', autofocus: true })
    if (all.length < 2) {
      const names = await people.lost()
      const state = JSON.stringify(names)
      if (state === drawn && shown === 'alone') return
      if (names.length) return showFound(names, state)
      return show('alone', state, more, hint(words.notLocked))
    }
    const open = new Set(all.filter(one => !one.isMe && people.isOpen(one)))
    const state = JSON.stringify([all, [...open].map(({ id }) => id)])
    if (state === drawn && shown === 'list') return setShared()
    const line = one =>
      row(
        make('span', { className: 'set-about' }, faceOf(one), make('span', { className: 'set-words' }, make('strong', {}, one.name), one.isMe || open.has(one) ? make('span', { className: 'set-hint' }, one.isMe ? words.you : words.isOpenNow) : null)),
        actions(one.isMe ? null : wordButton(words.open, () => people.open(one).catch(failed)), pictureButton('pencil', `${words.change}: ${one.name}`, () => change(one, all))),
      )
    const asking = switchRow(about('circle-help', words.ask, words.askHint), value => people.askAtStart(value), { failed: () => failed(new Error('The question at the start')) })
    const usual = choiceRow(
      about('external-link', words.usual, words.usualHint),
      [{ value: '', title: words.last }, ...all.map(({ id, name }) => ({ value: String(id), title: name }))],
      async value => {
        await people.setUsualOne(value).catch(failed)
        usual.show(people.usualOne())
      },
      { label: words.usual },
    )
    setShared = () => {
      asking.show(people.asksAtStart())
      usual.show(people.usualOne())
    }
    setShared()
    return show('list', state, panel(...all.map(line)), more, make('section', { className: 'set-group' }, make('h4', {}, words.all), panel(asking.element, usual.element), hint(words.notLocked)))
  }

  /** Whoever finds the others again also needs a name now, to be told apart from them. */
  function showFound(names, state) {
    const mine = { name: '', look: 'grey' }
    const bring = wordButton(
      words.findAgain,
      async () => {
        const field = place.querySelector('input')
        if (!field.value.trim()) return field.focus()
        try {
          await people.findAgain({ ...mine, picture: await pictureOf(mine) })
          await list()
        } catch (error) {
          failed(error)
        }
      },
      { className: 'glass-button primary moving-go' },
    )
    show('alone', state, panel(row(about('users', words.found(new Intl.ListFormat(language).format(names)), words.foundHint))), whoRows(mine, words.yourName, words.yourNameHint), make('div', { className: 'people-foot' }, wordButton(words.add, () => add().catch(failed)), bring))
  }

  async function add() {
    const [all, others, own] = await Promise.all([people.everybody(), person ? [person] : elsewhere(), lazy.ownExtensions()])
    const mine = { name: '', look: COLOURS[0] }
    // Two of them with the same name could hardly be told apart.
    const taken = new Set(all.map(({ name }) => name))
    const freeName = kind => {
      const name = words.names[kind]
      return name && taken.has(name) ? `${name} ${Array.from({ length: all.length + 1 }, (_, at) => at + 2).find(at => !taken.has(`${name} ${at}`))}` : name
    }
    const who = { name: person?.name || freeName('me'), look: COLOURS[(all.length || 1) % COLOURS.length] }
    const place = make('div', { className: 'moving-part' })
    let kind = 'me'
    let from = person?.id ?? ''
    const kinds = choiceRow(null, Object.entries(words.kinds).map(([value, [title, note]]) => ({ value, title, note })), choose, { look: 'cards', label: words.kind })
    const whose = choiceRow(
      about('folder-open', words.bring, words.bringHint),
      [{ value: '', title: words.nobody }, ...others.map(one => ({ value: one.id, title: one.name || one.browser.name, note: [one.name && one.browser.name, one.mail, isWhole(one) && words.whole].filter(Boolean).join('  ·  ') || null }))],
      value => {
        from = value
        whose.show(value)
      },
      { look: 'cards', label: words.bring },
    )
    whose.show(from)
    let isWithExtensions = own.length > 0
    const extensions = switchRow(about('puzzle', ...words.extensions), value => (isWithExtensions = value))
    extensions.show(isWithExtensions)
    const go = wordButton(
      words.make,
      onceRead(async () => {
        const field = [...place.parentElement.querySelectorAll('input')].find(one => !one.value.trim())
        if (field) return field.focus()
        // From a large Firefox this takes a while, and once it has begun nothing stops it.
        go.disabled = stop.disabled = true
        go.textContent = words.making
        try {
          const source = others.find(({ id }) => id === from)
          const isAll = source && isWhole(source)
          const wish = !source ? {} : isAll ? { [NEW_FROM]: source.browser.name, [NEW_WHOSE]: from, ...((await lazy.choicesIn(source.folder)).hasBar && { [BAR]: true }) } : { [people.WISHED]: from }
          const settings = { ...(kind === 'me' ? await mySettings() : theirSettings()), ...wish }
          const lack = []
          const fillFolder = async folder => {
            const { lacksPasswords } = isAll ? await lazy.copyInto(source.folder, folder) : {}
            const { settings: more, without = [] } = kind === 'me' && isWithExtensions ? await lazy.copyExtensions(folder) : {}
            if (kind === 'me') await lazy.copyPictures(folder)
            lack.push(...without)
            return { ...more, ...(lacksPasswords && { [LACKS]: true }) }
          }
          const one = await people.add({ ...who, picture: await pictureOf(who), settings, fill: fillFolder }, all.length ? undefined : { ...mine, picture: await pictureOf(mine) })
          const isLess = lack.length > 0
          say(isLess ? `${words.made(one.name)}. ${words.without(new Intl.ListFormat(language).format(lack))}` : words.made(one.name), { picture: isLess ? 'triangle-alert' : 'users', stays: isLess })
          await people.open(one).catch(failed)
          // Somebody may be writing something else here by now.
          if (go.isConnected) await list()
        } catch (error) {
          failed(error)
          go.disabled = stop.disabled = false
          go.textContent = words.make
        }
      }),
      { className: 'glass-button primary moving-go' },
    )
    const stop = cancel()
    function choose(value) {
      // A name that somebody has written stays.
      if (!person && ['me', 'other'].map(freeName).includes(who.name)) who.name = freeName(value)
      kind = value
      kinds.show(value)
      place.replaceChildren(...[whoRows(who, words.name), value === 'me' && own.length && panel(extensions.element)].filter(Boolean))
    }
    choose(person ? 'other' : 'me')
    show('add', '', panel(kinds.element), place, all.length ? null : whoRows(mine, words.yourName, words.yourNameHint), others.length ? panel(whose.element) : null, make('div', { className: 'people-foot' }, stop, go))
  }

  function change(one, all) {
    const who = { ...one }
    const save = wordButton(
      words.save,
      async () => {
        const field = place.querySelector('input')
        if (!field.value.trim()) return field.focus()
        try {
          await people.change({ ...who, picture: await pictureOf(who) })
          await list()
        } catch (error) {
          failed(error)
        }
      },
      { className: 'glass-button primary moving-go' },
    )
    const remove = async () => {
      if (people.isOpen(one)) {
        say(words.isOpen(one.name), { picture: 'info' })
        throw new Error('Their browser is open')
      }
      await people.remove(one)
      say(words.removed(one.name), { picture: 'trash-2' })
      setTimeout(back)
    }
    const removing = about('trash-2', words.remove, words.removeHint(one.name))
    lazy.vaultOf(one.folder).then(({ isOn }) => isOn && removing.querySelector('.set-words').append(make('span', { className: 'set-hint' }, words.fileStays)), console.error)
    changing = one.folder
    show(
      'change',
      '',
      whoRows(who, words.name),
      make('div', { className: 'people-foot' }, cancel(), save),
      one.isMe || all.length < 2 ? null : panel(row(removing, sureButton(words.remove, words.removeSure, remove))),
    )
  }

  /** Whose name and picture stand there to be changed. */
  let changing = ''
  /** Whoever is just writing a name keeps it, unless that person is not here any more. */
  async function look() {
    if (['list', 'alone'].includes(shown)) return list()
    if (shown === 'change' && !(await people.everybody()).some(({ folder }) => folder === changing)) return list()
  }
  const hear = () => look().catch(failed)
  Services.obs.addObserver(hear, people.CHANGED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, people.CHANGED))
  // Somebody's browser may have been opened or closed meanwhile.
  window.addEventListener('activate', hear, { signal })
  if (person) add().catch(failed)
  else back()
}

const people = { id: 'people', title: words.title, icon: 'users', size: { width: 640, height: 640 }, place: inTheMiddle, fill: win => fill(win) }

export const openPeople = () => openWindow(people)

export const openAs = (person, addresses) =>
  lazy.people.open(person, addresses).catch(error => {
    console.error(error)
    say(words.failed, { picture: 'triangle-alert' })
  })

/** Opens it to make a browser for somebody of another browser, with their things. */
export const openPeopleFor = person => openWindow({ ...people, fill: win => fill(win, person) }, { anew: true })

/* ---- For the whole window */

/** The others as a row of faces, each of which opens their browser, and nothing for whoever is alone here. */
export function othersRow(after) {
  const others = lazy.people.others()
  if (!others.length) return null
  return make('div', { className: 'people-row' }, ...others.map(one => make('button', { type: 'button', className: 'tile', title: `${words.open}: ${one.name}`, on: { click: after(() => openAs(one)) } }, faceOf(one), make('span', {}, one.name))))
}

/** So many of them have a line of their own in a list. */
const LINES = 3

/** The lines that open these addresses as somebody else, for the lists of the right button. */
export const asOthers = addresses => (has('people') && addresses.length ? lazy.people.others().slice(0, LINES) : []).map(one => ({ icon: 'user-round', words: words.openAs(one.name), press: () => openAs(one, addresses) }))

/** Calls `show` with this person, or with nothing as long as nobody else is here, now and whenever that changes. */
export function followMe(show) {
  const tell = () => show(lazy.people.me())
  Services.obs.addObserver(tell, lazy.people.CHANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(tell, lazy.people.CHANGED))
  tell()
}

/** Looks who else is here. That can wait until everything else is in its place. */
export async function buildPeople() {
  if (!canPeople()) return
  await delayedStartupPromise
  await beginNew()
  await lazy.people.wake()
  // In every window, but only one of them says so.
  if ((await lazy.people.takePlace()) && isUsedLast()) say(words.cameBack, { picture: 'archive' })
  const names = prefs.getBoolPref(FOUND, false) ? [] : await lazy.people.lost()
  if (!names.length) return
  prefs.setBoolPref(FOUND, true)
  say(words.found(new Intl.ListFormat(language).format(names)), { picture: 'users', button: [words.open, openPeople], stays: true, isUnasked: true })
}
