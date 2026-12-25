/* The same favourites here and in Chrome on this computer, and from there on the phone: the window in which somebody turns that on, says yes
 * before both are put together, and answers when very many are gone on one side. bridge.sys.mjs does the work, together with an extension of
 * ours in that browser. */

import { canAccount } from './account.mjs'
import { inside, named } from './browser-names.mjs'
import { inTheMiddle } from './geometry.mjs'
import { copy, icon, iconTile, make, wordButton } from './make.mjs'
import { askByItself } from './moving-file.mjs'
import { way } from './phone-passwords.mjs'
import { about, choiceRow, onceRead, pressOnce, sureButton } from './setting-rows.mjs'
import { canOpenOther, openInOther, openOther } from './system.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { hearLate, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'bridge', () => ChromeUtils.importESModule('resource://custom/bridge.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  accountState: 'resource://custom/account.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const capital = words => words.replace(/^./, letter => letter.toLocaleUpperCase(language))

const WORDS = {
  el: {
    title: 'Τα ίδια αγαπημένα και στο Chrome',
    about: 'Ό,τι αλλάζετε εδώ αλλάζει και εκεί, και στο κινητό σας.',
    short: {
      off: 'Ό,τι αλλάζετε εδώ αλλάζει και εκεί, άρα και στο κινητό.',
      waiting: 'Μένει να μπει το πρόσθετο στο Chrome.',
      ended: 'Στο Chrome σταμάτησε.',
      first: 'Μένει ένα ναι.',
      other: 'Περιμένουμε να μας πείτε.',
      held: 'Περιμένουμε να μας πείτε.',
      on: 'Αλλάζουν μαζί',
    },
    heads: {
      off: () => ['Τα ίδια αγαπημένα εδώ και στο κινητό', 'Μέσα από το Chrome αυτού του υπολογιστή.'],
      waiting: () => ['Βάλτε το πρόσθετο στο Chrome', 'Μετά συνεχίζουμε εδώ.'],
      ended: name => [`${capital(inside(name))} σταμάτησε`, 'Πατήθηκε «Να σταματήσει», ή βγήκε το πρόσθετο. Τα αγαπημένα έμειναν όπως ήταν.'],
      first: () => ['Να ενωθούν τα αγαπημένα;', 'Δεν σβήνεται τίποτα. Κρατάμε πρώτα ένα αντίγραφο και από τις δύο μεριές.'],
      other: name => [`${capital(inside(name))} άλλαξε ο λογαριασμός`, 'Τα αγαπημένα δεν αλλάζουν πια μαζί, ώσπου να μας πείτε.'],
      on: name => [`Τα ίδια εδώ και ${inside(name)}`, 'Και από εκεί στο κινητό σας, αν είστε συνδεδεμένοι εκεί.'],
    },
    facts: [
      'Ό,τι προσθέτετε, αλλάζετε ή σβήνετε στη μία μεριά γίνεται και στην άλλη.',
      'Την πρώτη φορά ενώνονται, και δεν σβήνεται τίποτα. Πριν γίνει, βλέπετε πόσα θα έρθουν και πόσα θα πάνε.',
      'Το Chrome χρειάζεται ένα μικρό πρόσθετο, που μιλά μόνο με αυτόν τον browser. Δεν βλέπει ούτε ιστορικό ούτε κωδικούς.',
      'Για να φτάνουν οι αλλαγές και χωρίς να το ανοίγετε, το Chrome θα ξεκινά μαζί με τα Windows, χωρίς παράθυρο. Αν το σταματήσετε, σταματά και αυτό.',
    ],
    alsoMozilla: 'Έχετε και λογαριασμό Mozilla. Αν τον έχετε σε δύο υπολογιστές, ανάψτε αυτό μόνο στον έναν. Αλλιώς κάποια μπορεί να φαίνονται δύο φορές.',
    yes: 'Ναι, να είναι τα ίδια',
    whose: 'Σε ποιον λογαριασμό του Chrome;',
    steps: 'Τι χρειάζεται',
    store: 'Προσθέστε το από το κατάστημα του Chrome',
    page: 'Άνοιγμα της σελίδας',
    byHand: 'Το πρόσθετο δεν είναι ακόμη στο κατάστημα του Chrome, οπότε μπαίνει με το χέρι.',
    extensions: 'Ανοίξτε στο Chrome τις επεκτάσεις',
    typed: 'Γράψτε εκεί, στη θέση για τη διεύθυνση:',
    openChrome: 'Άνοιγμα του Chrome',
    developer: 'Ανάψτε, επάνω δεξιά',
    developerWay: ['Λειτουργία για προγραμματιστές'],
    unpacked: 'Διαλέξτε τον φάκελο του πρόσθετου',
    unpackedWay: ['Φόρτωση ανεπτυγμένης επέκτασης'],
    unpackedHint: 'Στο παράθυρο που ανοίγει, βάλτε αυτή τη διαδρομή στη θέση «Φάκελος»:',
    copyPath: 'Αντιγραφή της διαδρομής',
    copied: 'Η διαδρομή αντιγράφηκε. Βάλτε την στη θέση «Φάκελος»',
    press: 'Στη σελίδα του πρόσθετου',
    pressWay: ['Ναι, να είναι τα ίδια'],
    pressHint: 'Ανοίγει μόνη της. Αν όχι, πατήστε την εικόνα του πρόσθετου, επάνω δεξιά στο Chrome, ή πίσω από το κομμάτι του παζλ.',
    waitingFor: 'Περιμένουμε το Chrome',
    no: 'Να μη γίνει',
    count: {
      comes: 'Θα έρθουν εδώ',
      goes: (name, hasPhone) => `Θα πάνε ${inside(name)}${hasPhone ? ', και από εκεί στο κινητό' : ''}`,
      same: 'Υπάρχουν ήδη και στις δύο μεριές',
      changesThere: name => [`Θα αλλάξουν όνομα ή φάκελο ${inside(name)}`, 'Για να είναι όπως εδώ.'],
      changesHere: name => ['Θα αλλάξουν όνομα ή φάκελο εδώ', `Για να είναι όπως ${inside(name)}.`],
      alone: name => [`${capital(inside(name))}, αλλά έξω από τον λογαριασμό σας`, 'Είναι μόνο σε αυτόν τον υπολογιστή. Όσα έχετε και εδώ μπαίνουν στον λογαριασμό. Τα άλλα μένουν όπως είναι.'],
    },
    join: 'Ναι, ενώστε τα',
    joined: 'Τα αγαπημένα σας είναι πια τα ίδια και στις δύο μεριές',
    nobody: 'Δεν είναι πια συνδεδεμένος κανείς εκεί',
    nobodyHint: 'Μόλις συνδεθείτε ξανά με τον ίδιο λογαριασμό, συνεχίζει μόνο του.',
    somebody: count => `Τα αγαπημένα εκεί είναι τώρα άλλα: ${count}`,
    somebodyHint: 'Αν είναι δικά σας, ενώνονται και αυτά με όσα έχετε εδώ. Δεν σβήνεται τίποτα.',
    goOn: 'Συνέχεια με αυτά',
    held: {
      there: (name, count, shown) => [`${capital(inside(name))} ${count === 1 ? 'σβήστηκε ένα αγαπημένο' : `σβήστηκαν ${shown} αγαπημένα`}`, count === 1 ? 'Εδώ υπάρχει ακόμη. Να σβηστεί και από εδώ;' : 'Εδώ υπάρχουν ακόμη. Να σβηστούν και από εδώ;'],
      here: (name, count, shown) => [`Εδώ ${count === 1 ? 'σβήστηκε ένα αγαπημένο' : `σβήστηκαν ${shown} αγαπημένα`}`, count === 1 ? `Υπάρχει ακόμη ${inside(name)}. Αν σβηστεί και εκεί, φεύγει και από το κινητό.` : `Υπάρχουν ακόμη ${inside(name)}. Αν σβηστούν και εκεί, φεύγουν και από το κινητό.`],
    },
    remove: ['Να σβηστεί', 'Να σβηστούν'],
    bring: ['Να ξαναμπεί', 'Να ξαναμπούν'],
    answered: name => `Θα γίνει μόλις απαντήσει ${named(name)}.`,
    seen: when => `Απάντησε τελευταία φορά ${when}.`,
    at: hour => `στις ${hour}`,
    on: date => `στις ${date}`,
    never: 'Δεν έχει απαντήσει ακόμη.',
    silent: name => `Ανοίξτε και ${named(name)}`,
    silentHint: 'Αν είναι ανοιχτό, δείτε αν το πρόσθετο είναι ακόμη εκεί.',
    waits: count => (count === 1 ? 'Μία αλλαγή δεν έχει πάει ακόμη εκεί' : `${count} αλλαγές δεν έχουν πάει ακόμη εκεί`),
    waitsHint: count => (count === 1 ? 'Πάει μόνη της, λίγα λεπτά αφού ανοίξει.' : 'Πάνε μόνες τους, λίγα λεπτά αφού ανοίξει.'),
    refused: name => `Κάποια αγαπημένα δεν μπαίνουν ${inside(name)}`,
    refusedHint: 'Μένουν μόνο εδώ.',
    copies: ['Αντίγραφα από πριν', 'Τα αγαπημένα και από τις δύο μεριές, όπως ήταν πριν ενωθούν.'],
    show: 'Δείτε τα',
    stop: ['Να σταματήσει', 'Μένουν όλα και στις δύο μεριές, όπως είναι τώρα.'],
    sure: 'Ναι, να σταματήσει',
    stopped: 'Τα αγαπημένα δεν αλλάζουν πια μαζί. Έμειναν όλα και στις δύο μεριές',
    news: {
      first: 'Το πρόσθετο στο Chrome απάντησε. Μένει ένα ναι, για να ενωθούν τα αγαπημένα',
      held: 'Σβήστηκαν πολλά αγαπημένα μαζί. Πείτε μας αν θα σβηστούν και στην άλλη μεριά',
      other: 'Στο Chrome άλλαξε ο λογαριασμός. Τα αγαπημένα δεν αλλάζουν πια μαζί, ώσπου να μας πείτε',
    },
    endsToo: name => `Σταματούν και τα ίδια αγαπημένα ${inside(name)}. Εκεί δεν σβήνεται τίποτα.`,
    failed: 'Δεν έγινε. Δοκιμάστε ξανά.',
  },
  en: {
    title: 'The same favourites in Chrome too',
    about: 'What you change here changes there too, and on your phone.',
    short: {
      off: 'What you change here changes there too, and so on your phone.',
      waiting: 'The extension still has to go into Chrome.',
      ended: 'It was stopped in Chrome.',
      first: 'It only needs your yes.',
      other: 'We are waiting for your answer.',
      held: 'We are waiting for your answer.',
      on: 'They change together',
    },
    heads: {
      off: () => ['The same favourites here and on your phone', 'By way of Chrome on this computer.'],
      waiting: () => ['Add the extension to Chrome', 'After that we go on here.'],
      ended: name => [`It was stopped in ${name}`, 'Somebody pressed “Stop this”, or the extension was removed. The favourites stayed as they were.'],
      first: () => ['Shall we put the favourites together?', 'Nothing is deleted. We keep a copy of both sides first.'],
      other: name => [`The account in ${name} has changed`, 'The favourites do not change together any more until you tell us.'],
      on: name => [`The same here and in ${name}`, 'And from there on your phone, if you are signed in there.'],
    },
    facts: [
      'What you add, change or delete on one side also happens on the other.',
      'The first time they are put together, and nothing is deleted. Before that you see how many will come and how many will go.',
      'Chrome needs a small extension that speaks only with this browser. It sees neither your history nor your passwords.',
      'So that changes arrive without you opening it, Chrome will start together with Windows, without a window. If you stop this, that stops too.',
    ],
    alsoMozilla: 'You also have a Mozilla account. If you use it on two computers, turn this on in only one of them. Otherwise some favourites can show twice.',
    yes: 'Yes, keep them the same',
    whose: 'For which account of Chrome?',
    steps: 'What is needed',
    store: 'Add it from the store of Chrome',
    page: 'Open the page',
    byHand: 'The extension is not in the store of Chrome yet, so it is added by hand.',
    extensions: 'Open the extensions in Chrome',
    typed: 'Write there, in the place for the address:',
    openChrome: 'Open Chrome',
    developer: 'Turn on, at the top right',
    developerWay: ['Developer mode'],
    unpacked: 'Choose the folder of the extension',
    unpackedWay: ['Load unpacked'],
    unpackedHint: 'In the window that opens, put this path into the place “Folder”:',
    copyPath: 'Copy the path',
    copied: 'The path was copied. Put it into the place “Folder”',
    press: "On the extension's page",
    pressWay: ['Yes, keep them the same'],
    pressHint: 'It opens by itself. If not, press the picture of the extension at the top right of Chrome, or behind the puzzle piece.',
    waitingFor: 'We are waiting for Chrome',
    no: 'Leave it',
    count: {
      comes: 'Will come here',
      goes: (name, hasPhone) => `Will go to ${name}${hasPhone ? ', and from there to your phone' : ''}`,
      same: 'Are on both sides already',
      changesThere: name => [`Will get another name or folder in ${name}`, 'So that they are as they are here.'],
      changesHere: name => ['Will get another name or folder here', `So that they are as they are in ${name}.`],
      alone: name => [`In ${name}, but not in your account`, 'They stand only on this computer. Those that you also have here go into the account. The others stay as they are.'],
    },
    join: 'Yes, put them together',
    joined: 'Your favourites are now the same on both sides',
    nobody: 'Nobody is signed in there any more',
    nobodyHint: 'As soon as you sign in with the same account again, it goes on by itself.',
    somebody: count => `The favourites there are others now: ${count}`,
    somebodyHint: 'If they are yours, they are put together with those you have here. Nothing is deleted.',
    goOn: 'Go on with these',
    held: {
      there: (name, count, shown) => [`${count === 1 ? 'One favourite was' : `${shown} favourites were`} deleted in ${name}`, count === 1 ? 'It is still here. Shall it be deleted here too?' : 'They are still here. Shall they be deleted here too?'],
      here: (name, count, shown) => [`${count === 1 ? 'One favourite was' : `${shown} favourites were`} deleted here`, count === 1 ? `It is still in ${name}. If it is deleted there too, it also leaves your phone.` : `They are still in ${name}. If they are deleted there too, they also leave your phone.`],
    },
    remove: ['Delete it', 'Delete them'],
    bring: ['Bring it back', 'Bring them back'],
    answered: name => `This happens as soon as ${name} answers.`,
    seen: when => `It last answered ${when}.`,
    at: hour => `at ${hour}`,
    on: date => `on ${date}`,
    never: 'It has not answered yet.',
    silent: name => `Open ${name} too`,
    silentHint: 'If it is open, see whether the extension is still there.',
    waits: count => (count === 1 ? 'One change has not gone there yet' : `${count} changes have not gone there yet`),
    waitsHint: count => (count === 1 ? 'It goes by itself, a few minutes after it is opened.' : 'They go by themselves, a few minutes after it is opened.'),
    refused: name => `${name} does not take some favourites`,
    refusedHint: 'They stay only here.',
    copies: ['Copies from before', 'The favourites of both sides, as they were before they were put together.'],
    show: 'Show them',
    stop: ['Stop this', 'Everything stays on both sides, as it is now.'],
    sure: 'Yes, stop it',
    stopped: 'The favourites do not change together any more. Everything stayed on both sides',
    news: {
      first: 'The extension in Chrome has answered. It only needs your yes, to put the favourites together',
      held: 'Many favourites were deleted at once. Tell us whether they shall go on the other side too',
      other: 'The account in Chrome has changed. The favourites do not change together any more until you tell us',
    },
    endsToo: name => `The same favourites in ${name} end too. Nothing is deleted there.`,
    failed: 'That did not work. Please try again.',
  },
}
const words = WORDS[language]

export { words as bridgeWords }

/** Favourites are nothing for a private window: what is kept there is kept for everybody. */
export const canBridge = () => !lazy.PrivateBrowsingUtils.isWindowPrivate(window) && lazy.bridge.canBridge()

/** What the other browser calls itself, as people call it. */
const shortNameOf = from => /Edge|Brave|Opera|Vivaldi|Chromium/.exec(from)?.[0] ?? 'Chrome'

/** How it stands, in a few words, for the row in the window for the phone. */
export async function bridgeLine() {
  const { kind, held } = await lazy.bridge.bridgeState()
  return words.short[kind === 'on' && (held.here || held.there) ? 'held' : kind]
}

/** For whoever takes back what came from another browser: that ends this too, because it would all go there as well. */
export const whatEnds = async () => (lazy.bridge.isOn() ? words.endsToo(shortNameOf((await lazy.bridge.bridgeState()).from)) : '')

/* ---- The window */

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const hint = sentence => make('p', { className: 'set-hint' }, sentence)
const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts.filter(Boolean)))
const foot = (...buttons) => make('div', { className: 'people-foot' }, ...buttons.filter(Boolean))

const number = new Intl.NumberFormat(language)
const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const isToday = time => new Date(time).toDateString() === new Date().toDateString()
const whenOf = time => (isToday(time) ? words.at(hour.format(time)) : words.on(day.format(time)))

/** It looks once a minute. After so long something is in the way. */
const SILENT = 5 * 60_000

/** Those of Chrome and its relatives whose browser can be opened from here: only those of the browser that has answered (`from`), or else those
 * of Chrome itself first. */
async function people(from) {
  const isOf = (one, name) => one.browser.name === name
  const all = (await lazy.peopleElsewhere()).filter(one => one.browser.id !== 'firefox' && canOpenOther(one))
  return from ? all.filter(one => isOf(one, shortNameOf(from))) : all.toSorted((a, b) => isOf(b, 'Chrome') - isOf(a, 'Chrome'))
}

function fill(win) {
  const { signal } = win.closed
  const { bridge } = lazy
  const head = make('div', {}, make('h3'), make('p'))
  const place = pressOnce(make('div', { className: 'moving' }))
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('star'), head), place)

  /** What it was drawn from, and which question stood there. */
  let drawn = ''
  let question = ''
  function show(name, state, parts) {
    const isElsewhere = !drawn.startsWith(`["${name}"`)
    const asked = name === 'on' ? ['there', 'here'].filter(side => state.held[side]).join() : ['first', 'other'].includes(name) ? name : ''
    const isNew = asked && asked !== question
    question = asked
    drawn = JSON.stringify([name, state])
    for (const [at, line] of words.heads[name](shortNameOf(state.from ?? '')).entries()) head.children[at].textContent = line
    const hadKeyboard = place.contains(document.activeElement)
    const all = parts.flat().filter(Boolean)
    if (isElsewhere) win.body.scrollTop = 0
    // The other browser brings this about, while somebody may be about to press something else here.
    if (isNew) return askByItself(win, place, ...all)
    place.replaceChildren(...all)
    if ((isElsewhere || hadKeyboard) && win.isInFront) win.takeKeyboard()
  }
  const failed = error => {
    console.error(error)
    say(words.failed, { picture: 'triangle-alert' })
  }
  /** Whatever takes a moment is pressed only once. */
  const go = (label, work, options = {}) => {
    const button = wordButton(
      label,
      onceRead(async () => {
        button.disabled = true
        try {
          await work()
        } catch (error) {
          failed(error)
        }
        button.disabled = false
      }),
      options,
    )
    return button
  }
  const main = { className: 'glass-button primary moving-go' }
  const stopRow = () =>
    row(
      about('power', ...words.stop),
      sureButton(words.stop[0], words.sure, async () => {
        await bridge.turnOff()
        say(words.stopped, { picture: 'info' })
      }),
    )

  /** Somebody can have several accounts there. The extension has to go into the right one. */
  let whose = ''
  async function stepsParts() {
    const all = await people()
    const isSeveral = new Set(all.map(({ browser }) => browser.name)).size > 1
    const chosen = () => all.find(({ id }) => id === whose) ?? all[0]
    const choice = all.length > 1 ? choiceRow(about('users', words.whose), all.map(one => ({ value: one.id, title: one.name || one.mail || one.browser.name, note: isSeveral ? one.browser.name : null })), value => ((whose = value), choice.show(value)), { label: words.whose }) : null
    choice?.show(chosen().id)
    const store = bridge.storePage()
    const press = step(words.press, way(words.pressWay), hint(words.pressHint))
    const path = store ? '' : await bridge.putExtension()
    const copyPath = () => {
      copy(path)
      say(words.copied)
    }
    const steps = store
      ? [step(words.store, all.length ? wordButton(words.page, () => openInOther(chosen(), store), { className: 'glass-button primary', autofocus: true }) : hint(store)), press]
      : [
          step(words.extensions, hint(words.typed), way(['chrome://extensions']), all.length ? wordButton(words.openChrome, () => openOther(chosen()), { autofocus: true }) : null),
          step(words.developer, way(words.developerWay)),
          step(words.unpacked, way(words.unpackedWay), hint(words.unpackedHint), make('p', {}, make('code', {}, path)), wordButton(words.copyPath, copyPath)),
          press,
        ]
    return [choice && panel(choice.element), make('section', { className: 'set-group' }, make('h4', {}, words.steps), store ? null : hint(words.byHand), make('ol', { className: 'moving-steps' }, ...steps))]
  }

  const count = (picture, label, value, note) => row(about(picture, label, note), make('strong', { className: 'bridge-count' }, number.format(value)))

  function aloneRow(from, value) {
    const [title, note] = words.count.alone(shortNameOf(from))
    return value ? count('monitor', title, value, note) : null
  }

  function heldRow(side, name, { held, answers }) {
    const value = held[side]
    if (!value) return null
    const [title, asks] = words.held[side](name, value, number.format(value))
    const label = ([one, several]) => (value === 1 ? one : several)
    if (answers[side]) return panel(row(about('hourglass', title, words.answered(name))))
    const buttons = [go(label(words.bring), () => bridge.answer(side, 'bring', value)), go(label(words.remove), () => bridge.answer(side, 'remove', value), { className: 'glass-button danger' })]
    return panel(row(about('triangle-alert', title, asks), make('span', { className: 'set-actions' }, ...buttons)))
  }
  /** Only the time in it changes, every minute. Nothing else is drawn anew for that. */
  const wordsOf = seen => (seen ? words.seen(whenOf(seen)) : words.never)
  function seenRow(seen) {
    const element = row(about('circle-check', words.short.on, wordsOf(seen)))
    element.classList.add('bridge-seen')
    return element
  }
  const copiesRow = has => (has ? row(about('archive', ...words.copies), wordButton(words.show, () => bridge.showCopies().catch(failed))) : null)

  const PARTS = {
    async off({ hasCopies }) {
      const hasMozilla = canAccount() && (await lazy.accountState()).kind !== 'off'
      return [
        make('ul', { className: 'moving-facts' }, ...[...words.facts, hasMozilla && words.alsoMozilla].filter(Boolean).map(fact => make('li', {}, fact))),
        go(words.yes, () => bridge.turnOn(), { ...main, autofocus: true }),
        hasCopies ? panel(copiesRow(true)) : null,
      ]
    },
    waiting: async () => [...(await stepsParts()), panel(row(make('span', { className: 'set-about' }, icon('hourglass'), words.waitingFor), go(words.no, () => bridge.turnOff())))],
    ended: async ({ hasCopies }) => [...(await stepsParts()), panel(copiesRow(hasCopies), stopRow())],
    first: ({ from, isSignedIn, first, alone }) => [
      panel(
        count('arrow-down-to-line', words.count.comes, first.comes),
        count('arrow-up-to-line', words.count.goes(shortNameOf(from), isSignedIn), first.goes),
        count('circle-check', words.count.same, first.same),
        ...['changesThere', 'changesHere'].map(kind => {
          const [title, note] = words.count[kind](shortNameOf(from))
          return first[kind] ? count('folder-input', title, first[kind], note) : null
        }),
        aloneRow(from, alone),
      ),
      foot(
        go(words.no, () => bridge.turnOff()),
        go(
          words.join,
          async () => {
            await bridge.join()
            say(words.joined, { picture: 'star' })
          },
          { ...main, autofocus: true },
        ),
      ),
    ],
    other: ({ from, other }) =>
      other.isNobody
        ? [panel(row(about('users', words.nobody, words.nobodyHint)), stopRow())]
        : [panel(row(about('users', words.somebody(number.format(other.count)), words.somebodyHint)), aloneRow(from, other.alone), stopRow()), foot(go(words.goOn, () => bridge.join(), main))],
    async on({ from, held, answers, waits, refused, isSilent, seen, hasCopies }) {
      const name = shortNameOf(from)
      const [person] = isSilent ? await people(from) : []
      return [
        heldRow('there', name, { held, answers }),
        heldRow('here', name, { held, answers }),
        panel(
          isSilent ? row(about('info', words.silent(name), words.silentHint), person ? wordButton(words.openChrome, () => openOther(person)) : null) : seenRow(seen),
          waits ? row(about('hourglass', words.waits(waits), words.waitsHint(waits))) : null,
          refused ? row(about('triangle-alert', words.refused(name), words.refusedHint)) : null,
        ),
        panel(copiesRow(hasCopies), stopRow()),
      ]
    },
  }

  let turn = 0
  async function draw() {
    const mine = ++turn
    const { seen, ...now } = await bridge.bridgeState()
    const state = { ...now, isSilent: now.kind === 'on' && Date.now() - seen > SILENT, hasCopies: await bridge.hasCopies() }
    if (signal.aborted || mine !== turn) return
    const line = place.querySelector('.bridge-seen .set-hint')
    if (line && line.textContent !== wordsOf(seen)) line.textContent = wordsOf(seen)
    if (drawn === JSON.stringify([now.kind, state]) || place.querySelector('[asking]')) return
    const parts = await PARTS[now.kind]({ ...state, seen })
    if (!signal.aborted && mine === turn) show(now.kind, state, parts)
  }

  const hear = () => draw().catch(console.error)
  Services.obs.addObserver(hear, bridge.CHANGED)
  place.addEventListener('answered', hear)
  window.addEventListener('activate', hear, { signal })
  const again = setInterval(() => {
    bridge.look().catch(console.error)
    hear()
  }, 3000)
  signal.addEventListener('abort', () => {
    Services.obs.removeObserver(hear, bridge.CHANGED)
    clearInterval(again)
  })
  hear()
}

const options = { id: 'bridge', title: words.title, icon: 'star', size: { width: 620, height: 640 }, place: inTheMiddle, fill }

export const openBridge = () => (canBridge() ? openWindow(options) : null)

/** For the whole browser window: whoever has to say something hears it wherever they are. In our window it stands anyway. */
export const buildBridge = () =>
  hearLate(lazy.bridge.NEWS, ({ what }) => {
    if (document.getElementById(options.id)?.checkVisibility({ visibilityProperty: true })) return
    say(words.news[what], { picture: what === 'first' ? 'star' : 'triangle-alert', button: [text.open, openBridge], isUnasked: true })
  })
