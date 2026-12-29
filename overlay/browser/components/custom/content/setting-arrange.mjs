/* Settings: how the window is arranged. What can stand where says layout.mjs, and edges.mjs puts it there. It is a part of «Εμφάνιση»
 * (setting-look.mjs). */

import { AT_LEFT, AT_SIDE, LAYOUT, ONLY } from './edges.mjs'
import { isColumn, layoutFor, pagesAt, read, READY, write } from './layout.mjs'
import { cards, onOff, prefs, UNCHANGED } from './setting-kinds.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs' })

/** The one that somebody had made last. It is still there when they try another one. */
export const OWN = 'custom.layout.own'
/** Those that they have given a name: [{ name, layout }]. */
export const KEPT = 'custom.layout.kept'
/** So stands one of them in the setting. */
export const NAMED = 'kept:'

/** Somebody does it by hand, and `side` is where they want to begin. What that needs is only loaded then. */
export const arrangeByHand = async side => (await import('./arrange.mjs')).openArranging(typeof side === 'string' ? side : undefined)
/** A small window of a page has nothing that could be arranged. */
export const canArrange = () => toolbar.visible
/** In a private window the home page only says what is kept and what is not. */
export const canArrangeHome = () => canArrange() && !lazy.PrivateBrowsingUtils.isWindowPrivate(window)

/** The engine moves the list of pages as soon as these change. */
function movePages(place) {
  prefs.set(AT_SIDE, isColumn(place))
  if (isColumn(place)) prefs.set(AT_LEFT, place === 'left')
}

/** What somebody has made by hand counts from now on. */
export function keepOwn(layout) {
  const words = write(layout)
  movePages(pagesAt(layout))
  prefs.set(OWN, words)
  prefs.set(LAYOUT, words)
}

export function keptOnes() {
  let all
  try {
    all = JSON.parse(prefs.get(KEPT, '[]'))
  } catch {
    return []
  }
  return [all].flat().flatMap(one => {
    const layout = read(JSON.stringify(one?.layout ?? null))
    return typeof one?.name === 'string' && layout ? [{ name: one.name, layout }] : []
  })
}
const writeKept = all => prefs.set(KEPT, JSON.stringify(all))

/** One that has this name already makes way. */
export const keepAs = (name, layout) => writeKept([...keptOnes().filter(one => one.name !== name), { name, layout }])
export const forgetKept = name => writeKept(keptOnes().filter(one => one.name !== name))

const WITH_PAGES_AT = { top: 'top', line: 'top', right: 'right' }

export const settings = {
  arrangement: {
    icon: 'layout-grid',
    kind: 'arrangements',
    prefs: [LAYOUT, AT_SIDE, AT_LEFT, OWN, KEPT],
    /** What can be chosen: { value, title, layout }. Only those that somebody has given a name bring their title. */
    ready() {
      const kept = keptOnes()
      const own = read(prefs.get(OWN, ''))
      const isKept = own && kept.some(({ layout }) => write(layout) === write(own))
      return [
        ...['usual', 'side', 'top', 'line', 'right', 'page'].map(value => ({ value, layout: layoutFor({ chosen: value, place: WITH_PAGES_AT[value] }) })),
        ...kept.map(({ name, layout }) => ({ value: NAMED + name, title: name, layout })),
        ...(own && !isKept ? [{ value: 'own', layout: own }] : []),
      ]
    },
    open: arrangeByHand,
    read() {
      const chosen = prefs.get(LAYOUT)
      if (chosen?.startsWith('{')) {
        const now = read(chosen)
        const kept = now && keptOnes().find(({ layout }) => write(layout) === write(now))
        return kept ? NAMED + kept.name : 'own'
      }
      if (chosen) return chosen
      if (!prefs.get(AT_SIDE)) return 'top'
      return prefs.get(AT_LEFT) ? 'usual' : 'right'
    },
    write(value) {
      const own = value === 'own' ? read(prefs.get(OWN, '')) : keptOnes().find(({ name }) => NAMED + name === value)?.layout
      if (!own && (value === 'own' || value.startsWith(NAMED))) return UNCHANGED
      movePages(own ? pagesAt(own) : (WITH_PAGES_AT[value] ?? 'left'))
      return prefs.set(LAYOUT, own ? write(own) : Object.hasOwn(READY, value) ? value : '')
    },
    // Where the pages are has a setting of its own.
    changed: () => prefs.isSet(LAYOUT),
    reset: () => prefs.reset(LAYOUT),
  },
  onlyPage: { icon: 'maximize', ...onOff(ONLY) },
  pagesPlace: cards(['side', 'right', 'top'], {
    icon: 'panel-left',
    isRare: true,
    pictures: true,
    prefs: [AT_SIDE, AT_LEFT],
    read: () => (!prefs.get(AT_SIDE) ? 'top' : prefs.get(AT_LEFT) ? 'side' : 'right'),
    write: value => movePages(value === 'side' ? 'left' : value),
  }),
}

export const words = {
  el: {
    arrangement: {
      title: 'Στήσιμο',
      hint: 'Πού στέκεται κάθε κομμάτι του browser. Όλα αλλάζουν θέση με σύρσιμο.',
      options: { usual: 'Το συνηθισμένο', side: 'Όλα στο πλάι', top: 'Όλα επάνω', line: 'Μία γραμμή', right: 'Από δεξιά', page: 'Μόνο η σελίδα', own: 'Δικό σας' },
      byHand: 'Αλλαγή με το ποντίκι',
      words: 'διάταξη θέση κουμπιά μπάρα πλαϊνό διεύθυνση σύρσιμο layout toolbar sidebar customize drag',
    },
    onlyPage: {
      title: 'Να κρύβονται όσα είναι γύρω από τη σελίδα',
      hint: 'Έρχονται όταν πηγαίνετε το ποντίκι στην άκρη του παραθύρου.',
      words: 'κρύψιμο απόκρυψη πλήρης συμπαγές compact hide',
    },
    pagesPlace: {
      title: 'Πού είναι οι ανοιχτές σελίδες',
      hint: 'Στο πλάι χωράνε ολόκληρα τα ονόματά τους.',
      options: { side: 'Αριστερά', right: 'Δεξιά', top: 'Επάνω' },
      words: 'καρτέλες tabs μενού πλαϊνό πλάι',
    },
  },
  en: {
    arrangement: {
      title: 'Arrangement',
      hint: 'Where each part of the browser stands. All of them can be dragged elsewhere.',
      options: { usual: 'The usual one', side: 'All at the side', top: 'All at the top', line: 'One line', right: 'From the right', page: 'Only the page', own: 'Your own' },
      byHand: 'Change it with the mouse',
      words: 'layout place buttons toolbar sidebar address customize drag move',
    },
    onlyPage: {
      title: 'Hide what stands around the page',
      hint: 'It comes when you move the mouse to the side of the window.',
      words: 'compact autohide toolbar sidebar',
    },
    pagesPlace: {
      title: 'Where your open pages are',
      hint: 'At the side there is room for their whole names.',
      options: { side: 'At the left', right: 'At the right', top: 'At the top' },
      words: 'tabs menu sidebar vertical',
    },
  },
}
