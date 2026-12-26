/* Settings: the search engines. Their order, a short word for each, and new ones. Whoever types that word and a space into the box searches
 * with that engine. */

import { make, pictureButton, wordButton } from './make.mjs'
import { about, sureButton } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs' })

const WORDS = {
  el: {
    title: 'Οι μηχανές αναζήτησης',
    hint: 'Γράψτε στο κουτί τη λέξη μιας μηχανής, ένα κενό και ό,τι ψάχνετε.',
    word: name => `Λέξη για: ${name}`,
    none: 'λέξη',
    taken: name => `Αυτή τη λέξη την έχει ήδη: ${name}`,
    oneWord: 'Μία λέξη, χωρίς κενά',
    up: name => `Πιο πάνω: ${name}`,
    remove: name => `Αφαίρεση: ${name}`,
    sure: 'Ναι, αφαίρεση',
    removed: name => `Αφαιρέθηκε: ${name}`,
    usual: 'Με αυτήν ψάχνετε',
    last: 'Χρειάζεται τουλάχιστον μία μηχανή',
    add: 'Άλλη μηχανή',
    addHint: 'Ψάξτε κάτι σε μια σελίδα, αντιγράψτε τη διεύθυνση, και γράψτε %s στη θέση αυτού που ψάξατε.',
    name: 'Όνομα',
    address: 'https://…?q=%s',
    wrong: 'Η διεύθυνση χρειάζεται https:// στην αρχή και %s εκεί που μπαίνει ό,τι ψάχνετε',
    exists: 'Υπάρχει ήδη μηχανή με αυτό το όνομα',
    added: name => `Προστέθηκε: ${name}`,
    back: 'Επαναφορά όσων αφαιρέσατε',
  },
  en: {
    title: 'The search engines',
    hint: 'Type the word of an engine into the box, a space, and what you are looking for.',
    word: name => `Word for: ${name}`,
    none: 'word',
    taken: name => `This word belongs to: ${name}`,
    oneWord: 'One word, without spaces',
    up: name => `Further up: ${name}`,
    remove: name => `Remove: ${name}`,
    sure: 'Yes, remove it',
    removed: name => `Removed: ${name}`,
    usual: 'This is the one you search with',
    last: 'There has to be at least one engine',
    add: 'Another engine',
    addHint: 'Search for something on a page, copy the address, and write %s in the place of what you searched for.',
    name: 'Name',
    address: 'https://…?q=%s',
    wrong: 'The address needs https:// at the beginning, and %s where the words go that you look for',
    exists: 'There is an engine with this name already',
    added: name => `Added: ${name}`,
    back: 'Bring back those that you removed',
  },
}
const words = WORDS[language]

const CHANGED = 'browser-search-engine-modified'
const field = properties => make('input', { type: 'text', spellcheck: 'false', ...properties })
const framed = (input, className = '') => make('label', { className: `glass-search ${className}`.trim() }, input)

/** Those that came with the browser are only hidden, and can come back. */
const isOurs = async engine => (await lazy.SearchService.getAppProvidedEngines()).includes(engine)

/** What somebody has copied out of a page, as the engine wants it, or nothing. */
export function searchAddress(address) {
  const wanted = address.trim()
  return /^https?:\/\/[^\s/]+/.test(wanted) && wanted.includes('%s') && URL.canParse(wanted) ? wanted.replaceAll('%s', '{searchTerms}') : null
}

export function fillEngines(signal) {
  const { SearchService: service } = lazy
  const note = make('p', { className: 'set-hint set-wrong', role: 'status' })
  const panel = make('div', { className: 'set-panel' })

  async function setWord(engine, input) {
    const word = input.value.trim()
    const other = word && (await service.getEngines()).find(one => one !== engine && one.aliases.includes(word.toLowerCase()))
    note.textContent = /\s/.test(word) ? words.oneWord : other ? words.taken(other.name) : ''
    if (note.textContent) input.value = engine.alias
    else engine.alias = word
  }

  async function remove(engine) {
    if ((await service.getVisibleEngines()).length < 2) return void (note.textContent = words.last)
    const isHidden = await isOurs(engine)
    await service.removeEngine(engine, service.CHANGE_REASON.USER)
    say(words.removed(engine.name), { picture: 'trash-2', undo: isHidden ? () => (engine.hidden = false) : undefined })
  }

  async function row(engine, at, usual) {
    const { name } = engine
    const input = field({ value: engine.alias ?? '', placeholder: words.none, 'aria-label': words.word(name), maxlength: 20, on: { change: () => setWord(engine, input) } })
    return make(
      'div',
      { className: 'set-row', dataset: { engine: name } },
      make(
        'span',
        { className: 'set-about' },
        make('img', { src: (await engine.getIconURL(32)) ?? 'chrome://custom/content/icons/search.svg', alt: '', width: 20, height: 20 }),
        make('span', { className: 'set-words' }, make('strong', {}, name), engine === usual ? make('span', { className: 'set-hint' }, words.usual) : null),
      ),
      make(
        'span',
        { className: 'set-actions' },
        framed(input, 'set-word'),
        at ? pictureButton('arrow-up', words.up(name), () => service.moveEngine(engine, at - 1)) : null,
        (await isOurs(engine)) ? pictureButton('trash-2', words.remove(name), () => remove(engine)) : sureButton(words.remove(name), words.sure, () => remove(engine)),
      ),
    )
  }

  let turn = 0
  async function show() {
    const mine = ++turn
    const [all, usual, everything] = [await service.getVisibleEngines(), await service.getDefault(), await service.getAppProvidedEngines()]
    const rows = await Promise.all(all.map((engine, at) => row(engine, at, usual)))
    if (signal.aborted || mine !== turn) return
    // Whoever is just writing a word keeps the field.
    if (panel.contains(document.activeElement) && document.activeElement.localName === 'input') return
    back.hidden = !everything.some(({ hidden }) => hidden)
    panel.replaceChildren(...rows)
  }

  const name = field({ placeholder: words.name, 'aria-label': words.name, maxlength: 60 })
  const address = field({ placeholder: words.address, 'aria-label': words.addHint })
  const add = wordButton(text.addon.add, async () => {
    const url = searchAddress(address.value)
    const called = name.value.trim()
    if (!called) return name.focus()
    note.textContent = url ? (service.getEngineByName(called) ? words.exists : '') : words.wrong
    if (note.textContent) return undefined
    await service.addUserEngine({ name: called, url })
    say(words.added(called), { picture: 'search' })
    name.value = address.value = ''
    return undefined
  })
  for (const one of [name, address]) one.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && add.click())
  const back = wordButton(words.back, () => service.restoreDefaultEngines(), { hidden: true })

  const hear = () => show().catch(console.error)
  Services.obs.addObserver(hear, CHANGED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, CHANGED))
  hear()
  return make(
    'section',
    { className: 'set-group set-engines' },
    make('h4', {}, words.title),
    panel,
    make('p', { className: 'set-hint' }, words.hint),
    make('div', { className: 'set-panel' }, make('div', { className: 'set-row', dataset: { look: 'field' } }, about('plus', words.add, words.addHint), make('span', { className: 'set-field' }, framed(name), framed(address), add))),
    note,
    back,
  )
}
