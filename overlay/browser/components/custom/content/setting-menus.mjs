/* Settings: what the menu and the lists of the right button show, and in which order (list-choice.mjs). */

import { words as arranging } from './arrange-words.mjs'
import { FEATURES, has, prefOf } from './features.mjs'
import { CHOICE, choiceFor, choose, inOrder } from './list-choice.mjs'
import { make, wordButton } from './make.mjs'
import { peopleWords } from './people.mjs'
import { phoneWords } from './phone.mjs'
import { settingWords } from './setting-list.mjs'
import { choiceRow, watch } from './setting-rows.mjs'
import { sorter } from './sorter.mjs'
import { language, text } from './texts.mjs'

const WORDS = {
  el: {
    title: 'Τι δείχνουν τα μενού',
    hint: 'Σύρετε τις γραμμές στη σειρά που θέλετε, και κλείστε όσες δεν χρειάζεστε.',
    which: 'Ποιο μενού',
    lists: { menu: 'Το μενού', page: 'Σελίδα', link: 'Σύνδεσμος', picture: 'Εικόνα', words: 'Κείμενο', tab: 'Στη λίστα σελίδων', room: 'Άδειο σημείο' },
    usual: 'Όπως στην αρχή',
    devices: 'Σε άλλη συσκευή σας',
    others: 'Σε άλλο άτομο',
    places: 'Στις απαραίτητες και στις καρφιτσωμένες',
    reopen: 'Άνοιγμα ξανά της σελίδας που κλείσατε',
  },
  en: {
    title: 'What the menus show',
    hint: 'Drag the lines into the order that you want, and switch off those that you do not need.',
    which: 'Which menu',
    lists: { menu: 'The menu', page: 'A page', link: 'A link', picture: 'A picture', words: 'Words', tab: 'In the list of pages', room: 'An empty place' },
    usual: 'As at first',
    devices: 'To another device of yours',
    others: 'To somebody else here',
    places: 'To the essentials and the pinned ones',
    reopen: 'Open again what you closed last',
  },
}
const own = WORDS[language]
const { click, work } = text

/** Every line that a list can have: [name, picture, words, the feature it belongs to]. The names are those that the lists themselves use. */
const LINES = {
  menu: () => [
    ...['theme', 'colours', 'textSize', 'easy'].map(id => [id, { theme: 'palette', colours: 'moon', textSize: 'a-large-small', easy: 'user-round' }[id], settingWords[id].title]),
    ['home', 'house', text.home],
    ['reopen', 'undo-2', own.reopen],
    ['phone', 'smartphone', phoneWords.title, 'phone'],
    ['people', 'users', peopleWords.title, 'people'],
    ['passwords', 'key-round', text.passwords, 'passwords'],
    ['addons', 'puzzle', text.addons],
    ['arrange', 'layout-grid', arranging.title],
    ['settings', 'settings', text.settings],
    ['help', 'circle-help', text.help],
    ['exit', 'power', text.exit],
  ],
  page: () => [
    ['aloud', 'volume-2', work.aloud, 'reading'],
    ['reading', 'book-open', work.reading, 'reading'],
    ['translate', 'languages', work.translate, 'translation'],
    ['find', 'search', work.find],
    ['print', 'printer', work.print],
    ['picture', 'camera', work.picture],
    ['share', 'share-2', work.share],
    ['home', 'layout-grid', arranging.openHome],
    ['here', 'sliders-horizontal', text.here],
  ],
  link: () => [
    ['private', 'eye-off', click.openPrivate],
    ['devices', 'smartphone', own.devices, 'account'],
    ['others', 'user-round', own.others, 'people'],
    ['star', 'star', text.keepPage],
    ['address', 'link', work.address],
    ['save', 'download', click.saveLink],
  ],
  picture: () => [
    ['read', 'scan-text', click.wordsInPicture],
    ['describe', 'info', click.describePicture],
  ],
  words: () => [
    ['highlight', 'highlighter', click.highlight],
    ['note', 'message-square-text', click.note],
    ['print', 'printer', click.printWords],
  ],
  tab: () => [
    ['reload', 'rotate-cw', text.reload],
    ['sound', 'volume-x', click.mute],
    ['pin', 'pin', own.places],
    ['twice', 'copy-plus', click.twice],
    ['star', 'star', text.keepPage],
    ['address', 'link', work.address],
    ['share', 'share-2', work.share],
    ['devices', 'smartphone', own.devices, 'account'],
    ['others', 'user-round', own.others, 'people'],
    ['window', 'app-window', click.toNewWindow],
    ['sleep', 'moon', click.sleep],
    ['close', 'x', text.close],
    ['closeOthers', 'list-x', click.closeOthers],
    ['closeTwins', 'copy-minus', click.closeTwins],
    ['reopen', 'undo-2', text.reopen],
  ],
  room: () => [
    ['reopen', 'undo-2', own.reopen],
    ['pagesPlace', 'panel-top', settingWords.pagesPlace.title],
    ['fold', 'chevrons-left', text.foldRail],
    ['onlyPage', 'maximize', settingWords.onlyPage.title],
    ['arrange', 'layout-grid', arranging.title],
    ['settings', 'settings', text.settings],
  ],
}

let which = 'menu'

export function fillMenus(signal) {
  const list = sorter(own.title, choice => choose(which, choice))
  const lists = choiceRow(null, Object.entries(own.lists).map(([value, title]) => ({ value, title })), value => {
    which = value
    show()
  }, { label: own.which })
  const usual = wordButton(own.usual, () => choose(which, null))

  function show() {
    lists.show(which)
    const { order, hidden } = choiceFor(which)
    const lines = LINES[which]().filter(([, , , of]) => has(of)).map(([id, icon, title]) => ({ id, icon, title }))
    list.show(inOrder(lines, order), hidden)
    usual.disabled = !order.length && !hidden.length
  }
  watch([CHOICE, ...Object.keys(FEATURES).map(prefOf)], show, signal)
  show()
  return make('section', { className: 'set-group set-menus' }, make('h4', {}, own.title), make('p', { className: 'set-hint' }, own.hint), lists.element, list.element, usual)
}
