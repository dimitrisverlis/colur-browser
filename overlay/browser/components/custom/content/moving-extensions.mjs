/* The extensions that somebody had in another browser, or that somebody else has here. The person chooses, all of them are fetched, and then
 * one question says of each what it will be able to do (several-extensions.sys.mjs). Nothing is added before that. */

import { inside } from './browser-names.mjs'
import { inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { movingWords, whoIs } from './moving.mjs'
import { faceOf } from './people.mjs'
import { about, onceRead, pressOnce, switchRow } from './setting-rows.mjs'
import { brand, language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  extensionsFor: 'resource://custom/old-extensions.sys.mjs',
  fetchSeveral: 'resource://custom/several-extensions.sys.mjs',
  peopleWithExtensions: 'resource://custom/old-extensions.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Πρόσθετα από άλλον browser',
    about: 'Από άλλον browser σε αυτόν τον υπολογιστή, ή από άλλο άτομο εδώ.',
    hint: count => (count > 1 ? `Υπάρχουν ${count} που μπορούν να έρθουν και εδώ.` : count ? 'Υπάρχει ένα που μπορεί να έρθει και εδώ.' : 'Δεν μένει κάτι να έρθει εδώ.'),
    look: count => (count === 1 ? 'Δείτε το' : 'Δείτε τα'),
    heads: {
      who: ['Από πού να έρθουν;', 'Από άλλον browser σε αυτόν τον υπολογιστή, ή από άλλο άτομο εδώ. Εκεί δεν αλλάζει τίποτα.'],
      choose: ['Ποια να έρθουν;', 'Πριν προστεθεί κάτι, θα δείτε τι θα μπορεί να κάνει το καθένα.'],
      coming: ['Έρχονται…', 'Σε λίγο θα δείτε τι θα μπορεί να κάνει το καθένα. Δεν προστίθεται τίποτα ακόμη.'],
      asks: ['Τι θα μπορούν να κάνουν', 'Κλείστε όσα δεν θέλετε. Δεν έχει προστεθεί τίποτα ακόμη.'],
      done: ['Τα πρόσθετα είναι εδώ', 'Τα βρίσκετε στο κουμπί με το παζλ.'],
      none: ['Δεν προστέθηκε κανένα', ''],
    },
    all: 'Όλα',
    nobody: 'Κανένα',
    bring: count => (count === 1 ? 'Φέρτε το' : `Φέρτε τα ${count}`),
    add: count => (count === 1 ? 'Προσθήκη' : `Προσθήκη των ${count}`),
    adding: 'Προστίθενται…',
    firefox: 'Η έκδοσή του για Firefox',
    chrome: 'Το ίδιο, από το κατάστημα του Chrome',
    mozilla: 'Το ίδιο, από το κατάστημα της Mozilla',
    none: 'Δεν γίνεται να έρθει εδώ',
    instead: name => `Εδώ υπάρχει στη θέση του το ${name}`,
    vpn: 'Εδώ δεν μπορεί να αλλάξει τη σύνδεσή σας',
    here: 'Το έχετε ήδη',
    off: 'εκεί ήταν κλειστό',
    rest: 'Αυτά δεν έρχονται',
    empty: 'Δεν υπάρχουν πρόσθετα εκεί',
    unread: 'Τα πρόσθετα δεν διαβάστηκαν. Δοκιμάστε με κλειστό τον άλλο browser.',
    progress: (done, all) => `${done} από ${all}`,
    store: 'Όσα είναι από το Chrome Web Store δεν τα έχει ελέγξει η Mozilla, και κάτι σε αυτά μπορεί να μη δουλεύει εδώ. Για τις νέες εκδόσεις τους ο browser ρωτά κάθε μέρα το κατάστημα της Google, που έτσι μπορεί να ξέρει ότι τα έχετε.',
    added: 'Προστέθηκε',
    things: 'Προστέθηκε, με τις ρυθμίσεις που είχε εκεί',
    left: 'Δεν προστέθηκε',
    apart: 'Μπορεί να χειρίζεται σελίδες στη θέση σας, γι’ αυτό ρωτά χωριστά.',
    ask: 'Δείτε τι ζητά',
    ready: 'Τα πρόσθετα περιμένουν την απάντησή σας',
    offer: (name, count) => (count === 1 ? `Έχετε και ένα πρόσθετο ${inside(name)}. Να έρθει εδώ;` : `Έχετε και ${count} πρόσθετα ${inside(name)}. Να έρθουν εδώ;`),
  },
  en: {
    title: 'Extensions from another browser',
    about: 'From another browser on this computer, or from somebody else here.',
    hint: count => (count ? `There ${count === 1 ? 'is one' : `are ${count}`} that can come here too.` : 'There is nothing left to bring.'),
    look: count => (count === 1 ? 'Look at it' : 'Look at them'),
    heads: {
      who: ['Where shall they come from?', 'From another browser on this computer, or from somebody else here. Nothing changes there.'],
      choose: ['Which ones shall come?', 'Before anything is added you will see what each of them will be able to do.'],
      coming: ['They are coming…', 'In a moment you will see what each of them will be able to do. Nothing is added yet.'],
      asks: ['What they will be able to do', 'Turn off those that you do not want. Nothing has been added yet.'],
      done: ['The extensions are here', 'You find them behind the puzzle button.'],
      none: ['None of them was added', ''],
    },
    all: 'All',
    nobody: 'None',
    bring: count => (count === 1 ? 'Bring it' : `Bring these ${count}`),
    add: count => (count === 1 ? 'Add it' : `Add these ${count}`),
    adding: 'Adding…',
    firefox: 'Its version for Firefox',
    chrome: 'The same one, from Chrome’s store',
    mozilla: 'The same one, from Mozilla’s store',
    none: 'It cannot come here',
    instead: name => `Here there is ${name} instead`,
    vpn: 'Here it cannot change your connection',
    here: 'You have it already',
    off: 'it was turned off there',
    rest: 'These do not come',
    empty: 'There are no extensions there',
    unread: 'The extensions could not be read. Try again with the other browser closed.',
    progress: (done, all) => `${done} of ${all}`,
    store: 'Mozilla has not checked those from the Chrome Web Store, and some of what they do may not work here. For their new versions the browser asks Google’s store every day, so Google can know that you have them.',
    added: 'Added',
    things: 'Added, with the settings that it had there',
    left: 'Not added',
    apart: 'It can use pages in your place, so it asks on its own.',
    ask: 'See what it asks for',
    ready: 'The extensions wait for your answer',
    offer: (name, count) => (count === 1 ? `You also have an extension ${inside(name)}. Shall it come here?` : `You also have ${count} extensions ${inside(name)}. Shall they come here?`),
  },
}
const words = WORDS[language]

export { words as extensionWords }

const facts = (...parts) => parts.filter(Boolean).join('  ·  ')
const row = (...parts) => make('div', { className: 'set-row' }, ...parts.filter(Boolean))
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const group = (title, ...parts) => make('section', { className: 'set-group' }, title ? make('h4', {}, title) : null, ...parts)

const canCome = one => Boolean(one.from) && !one.here && !one.covered
/** One that is there for the connection does nothing here. */
const isUseless = one => one.isVpn && one.from === 'chrome'

/** Where one of them would come from, or why it does not come. */
function noteOf(one) {
  const { covered, from, here, instead, isOn, person } = one
  const why = here ? words.here : covered ? text.webstore.covered(instead) : instead ? words.instead(instead) : isUseless(one) ? words.vpn : from === 'firefox' && person.browser.isLikeFirefox ? words.mozilla : words[from ?? 'none']
  return facts(why, isOn ? '' : words.off)
}

function pictureOf({ image }) {
  if (!image) return icon('puzzle')
  const picture = make('img', { src: image, alt: '', width: 32, height: 32, on: { error: () => picture.replaceWith(icon('puzzle')) } })
  return picture
}
const named = (one, title, ...notes) => make('span', { className: 'set-about' }, pictureOf(one), make('span', { className: 'set-words' }, make('strong', {}, title), ...notes.filter(Boolean)))
const hint = sentence => (sentence ? make('span', { className: 'set-hint' }, sentence) : null)

/** Somebody else here has a face, and those of other browsers look as in the window for moving in. */
const personOf = person => (person.browser.id === 'here' ? make('span', { className: 'set-about' }, faceOf(person), make('span', { className: 'set-words' }, make('strong', {}, person.name), hint(brand))) : whoIs(person))

/** The pages that extensions open, as long as somebody wants to know which ones these are. */
let theirPages = null
let isWatching = false

function watchPages() {
  if (isWatching) return
  isWatching = true
  const { addTab } = gBrowser
  gBrowser.addTab = function (address, options, ...more) {
    const tab = addTab.call(this, address, options, ...more)
    if (options?.triggeringPrincipal?.addonId) theirPages?.add(tab)
    return tab
  }
}

/** Some take a moment before they do it. */
const SOON = 5000

/** Many open a page of their own when they come. It waits in the list, and the person stays where they are. Gives back what ends that. */
function stayHere() {
  watchPages()
  const { selectedTab: tab, tabContainer } = gBrowser
  const pages = (theirPages = new WeakSet())
  const back = ({ target }) => {
    if (pages.has(target) && !tab.closing) gBrowser.selectedTab = tab
  }
  tabContainer.addEventListener('TabSelect', back)
  return () =>
    setTimeout(() => {
      tabContainer.removeEventListener('TabSelect', back)
      if (theirPages === pages) theirPages = null
    }, SOON)
}

/** With `person` it begins with theirs. `changed` is called when some of them have come. */
function fill(win, person, changed = () => {}) {
  const { signal } = win.closed
  const head = make('div', {}, make('h3'), make('p', { role: 'status' }))
  const place = pressOnce(make('div', { className: 'moving' }))
  // There can be many of them. What to press stays in sight.
  const foot = pressOnce(make('div', { className: 'people-foot' }))
  win.body.classList.add('moving-body', 'several')
  win.body.append(make('header', {}, iconTile('puzzle'), head), place, foot)
  let session = null
  signal.addEventListener('abort', () => session?.stop())

  function show(name, parts, buttons = []) {
    if (signal.aborted) return
    for (const [at, line] of words.heads[name].entries()) head.children[at].textContent = line
    place.replaceChildren(...parts.filter(Boolean))
    foot.replaceChildren(...buttons.filter(Boolean))
    place.scrollTop = 0
    if (win.isInFront) win.takeKeyboard()
  }
  const nothing = sentence => make('div', { className: 'glass-empty' }, icon('puzzle'), make('strong', {}, sentence))
  const failed = error => {
    console.error(error)
    show('none', [nothing(words.unread)])
  }

  /** Whose they are. With only one there is nothing to choose. */
  async function who() {
    const people = await lazy.peopleWithExtensions()
    if (signal.aborted) return
    if (!people.length) return show('who', [nothing(movingWords.nobody)])
    show('who', [panel(...people.map(one => make('button', { type: 'button', className: 'set-row', on: { click: () => choose(one).catch(failed) } }, personOf(one), icon('chevron-right'))))])
  }

  /** Which of them shall come. */
  async function choose(whose) {
    const all = await lazy.extensionsFor(whose)
    if (signal.aborted) return
    const [ready, rest] = [all.filter(canCome), all.filter(one => !canCome(one))]
    const chosen = new Set(ready.filter(one => one.isOn && !isUseless(one)))
    const go = wordButton('', onceRead(() => bring(ready.filter(one => chosen.has(one))).catch(failed)), { className: 'glass-button primary moving-go', autofocus: true })
    const every = wordButton('', () => {
      const isAll = chosen.size === ready.length
      for (const [at, one] of ready.entries()) {
        chosen[isAll ? 'delete' : 'add'](one)
        rows[at].show(!isAll)
      }
      count()
    })
    const count = () => {
      go.textContent = words.bring(chosen.size)
      go.disabled = !chosen.size
      every.textContent = chosen.size === ready.length ? words.nobody : words.all
    }
    const rows = ready.map(one =>
      switchRow(named(one, one.name, hint(noteOf(one))), yes => {
        chosen[yes ? 'add' : 'delete'](one)
        count()
      }),
    )
    for (const [at, one] of ready.entries()) rows[at].show(chosen.has(one))
    count()
    const back = person ? null : wordButton(text.guide.back, () => who().catch(failed))
    show(
      'choose',
      [
        ready.length ? panel(...rows.map(({ element }) => element)) : null,
        rest.length ? group(ready.length ? words.rest : null, panel(...rest.map(one => row(named(one, one.name, hint(noteOf(one))))))) : null,
        all.length ? null : nothing(words.empty),
      ],
      [back, ready.length > 1 ? every : null, ready.length ? go : null],
    )
  }

  /** All of them are on their way. */
  async function bring(offers) {
    const bar = make('progress', { max: offers.length, value: 0 })
    const so = make('span', { className: 'set-hint' })
    const marks = new Map()
    const lines = offers.map(offer => {
      const mark = make('span', { className: 'set-actions' })
      marks.set(offer, mark)
      return row(named(offer, offer.name), mark)
    })
    const follow = () => {
      const isThere = ({ state }) => state !== 'coming'
      for (const one of session.all) marks.get(one.offer).replaceChildren(icon(one.state === 'failed' ? 'triangle-alert' : isThere(one) ? 'circle-check' : 'hourglass'))
      bar.value = session.all.filter(isThere).length
      so.textContent = words.progress(bar.value, offers.length)
    }
    session = lazy.fetchSeveral(offers, () => follow())
    follow()
    show('coming', [make('div', { className: 'several-progress' }, bar, so), panel(...lines)], [wordButton(text.cancel, () => win.close())])
    await session.ready
    if (signal.aborted) return
    if (session.all.some(({ state }) => state === 'asks')) ask()
    else end()
  }

  /** The one question. It comes by itself, so for a moment nothing in it can be pressed. */
  function ask() {
    const all = session.all.filter(({ state }) => state === 'asks')
    const wanted = new Set(all)
    const yes = wordButton('', onceRead(() => add([...wanted]).catch(failed)), { className: 'glass-button primary moving-go' })
    const count = () => {
      yes.textContent = words.add(wanted.size)
      yes.disabled = !wanted.size
    }
    const lines = all.map(one => {
      const { lacks, may, name } = one.about
      const list = make(
        'ul',
        { className: 'several-may' },
        ...(may.length ? may : [{ sentence: `${text.addon.canNothing}.` }]).map(({ sentence, sites = [] }) => make('li', {}, icon('check'), make('span', {}, sentence, sites.length ? make('span', { className: 'several-sites' }, sites.join(', ')) : null))),
        ...lacks.map(which => make('li', { dataset: { lacks: '' } }, icon('x'), `${text.webstore.lacks.title}: ${text.webstore.lacks[which]}`)),
      )
      const { element, show: set } = switchRow(named(one.offer, name), value => {
        wanted[value ? 'add' : 'delete'](one)
        count()
      })
      set(true)
      element.ariaDescribedByElements = [list]
      return make('div', { className: 'several-one' }, element, list)
    })
    count()
    show('asks', [panel(...lines), all.some(({ offer }) => offer.from === 'chrome') ? make('p', { className: 'set-hint' }, words.store) : null], [wordButton(text.no, () => win.close()), yes])
    win.pause()
    // Whoever has put the window away meanwhile hears that it waits.
    if (win.away) say(words.ready, { picture: 'puzzle', button: [text.open, () => win.show()], stays: true, isUnasked: true })
  }

  async function add(wanted) {
    const goOn = stayHere()
    place.inert = foot.inert = true
    foot.querySelector('.moving-go').textContent = words.adding
    try {
      await session.answer(wanted)
    } finally {
      place.inert = foot.inert = false
      goOn()
    }
    end()
  }

  /** What has become of each of them. */
  function end() {
    const { all } = session
    const isAny = all.some(({ state }) => state === 'added')
    if (isAny) changed()
    const line = one => {
      const { hasThings, offer, reason, state } = one
      const said = { added: hasThings ? words.things : words.added, apart: words.apart, failed: text.webstore.failed[reason] ?? text.webstore.failed.later, left: words.left }[state]
      const mark = make('span', { className: 'set-actions' })
      if (state === 'apart') {
        const press = wordButton(words.ask, async () => {
          press.disabled = true
          await one.ask(gBrowser.selectedBrowser)
          end()
        })
        mark.append(press)
      } else mark.append(icon({ added: 'circle-check', failed: 'triangle-alert' }[state] ?? 'minus'))
      return row(named(offer, one.about?.name ?? offer.name, hint(said)), mark)
    }
    const again = all.filter(({ state }) => state === 'failed').map(({ offer }) => offer)
    show(
      isAny ? 'done' : 'none',
      [panel(...all.map(line))],
      [again.length ? wordButton(text.retry, onceRead(() => bring(again).catch(failed))) : null, wordButton(text.close, () => win.close(), { className: 'glass-button primary moving-go', autofocus: true })],
    )
  }

  ;(person ? choose(person) : who()).catch(failed)
}

/** Opens the window: with `person` for theirs, and without one it asks from where. */
export const openExtensions = (person, changed) => openWindow({ id: 'extensions', title: words.title, icon: 'puzzle', size: { width: 660, height: 640 }, place: inTheMiddle, fill: win => fill(win, person, changed) }, { anew: true })

/** How many of theirs can come here. */
export const extensionsThere = async person => (await lazy.extensionsFor(person)).filter(canCome).length

/** Says so, for whoever has got everything else from there already. */
export const offerExtensions = (person, count) => say(words.offer(person.browser.name, count), { picture: 'puzzle', button: [words.look(count), () => openExtensions(person)], stays: true, isUnasked: true })

/** A panel about them in the window for moving in, or nothing when there are none. `from` is the name of their browser, when there is more than
 * one. */
export async function extensionsPart(person, from) {
  const all = await lazy.extensionsFor(person)
  if (!all.length) return null
  const line = about('puzzle', [text.addons, from].filter(Boolean).join('  ·  '), ' ')
  const count = some => (line.querySelector('.set-hint').textContent = words.hint(some.filter(canCome).length))
  count(all)
  return panel(row(line, wordButton(words.look(all.length), () => openExtensions(person, async () => count(await lazy.extensionsFor(person))))))
}
