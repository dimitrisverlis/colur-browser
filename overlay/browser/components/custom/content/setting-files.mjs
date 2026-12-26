/* Settings: what happens with each kind of file, and with links that belong to a program. The engine keeps a list of that, and knows links by
 * the beginning of their address. Here stands whatever happens without a question, and each can be changed. */

import { openUnder, part } from './list.mjs'
import { icon, make, wordButton } from './make.mjs'
import { about } from './setting-rows.mjs'
import { language, text } from './texts.mjs'

const WORDS = {
  el: {
    save: 'Αποθήκευση',
    here: 'Άνοιγμα εδώ, στον browser',
    usual: name => (name ? `Άνοιγμα με ${name}` : 'Άνοιγμα με το συνηθισμένο πρόγραμμα'),
    opens: name => `Άνοιγμα με ${name}`,
    other: 'Άλλο πρόγραμμα…',
    add: 'Άλλο είδος αρχείου',
    addHint: 'Το τέλος του ονόματός του, για παράδειγμα zip ή docx.',
    example: 'zip',
    wrong: 'Μόνο γράμματα και αριθμοί, όπως zip',
  },
  en: {
    save: 'Save it',
    here: 'Open it here, in the browser',
    usual: name => (name ? `Open it with ${name}` : 'Open it with the usual program'),
    opens: name => `Open it with ${name}`,
    other: 'Another program…',
    add: 'Another kind of file',
    addHint: 'The end of its name, for example zip or docx.',
    example: 'zip',
    wrong: 'Letters and numbers only, such as zip',
  },
}
const words = WORDS[language]

const { handleInternally, saveToDisk, useHelperApp, useSystemDefault } = Ci.nsIHandlerInfo
/** Of these the engine can show the inside itself. */
const SHOWN = ['application/pdf', 'image/avif', 'image/svg+xml', 'image/webp', 'text/xml']

const isFile = ({ type }) => type.includes('/')
const endingOf = kind => kind.QueryInterface(Ci.nsIMIMEInfo).primaryExtension
function nameOf(kind) {
  if (!isFile(kind)) return text.linksOf[kind.type] ?? `${text.links} ${kind.type}:`
  const ending = endingOf(kind)
  return ending ? `${text.files} .${ending}` : kind.description || kind.type
}

/** Asks for a program out of the computer. */
async function findProgram() {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, words.other, Ci.nsIFilePicker.modeOpen)
  picker.appendFilters(Ci.nsIFilePicker.filterApps)
  if ((await new Promise(resolve => picker.open(resolve))) !== Ci.nsIFilePicker.returnOK) return null
  const program = Cc['@mozilla.org/uriloader/local-handler-app;1'].createInstance(Ci.nsILocalHandlerApp)
  program.name = picker.file.leafName.replace(/\.exe$/i, '')
  program.executable = picker.file
  return program
}

export function fillFiles() {
  const known = Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
  const list = make('ul', { className: 'glass-list' })

  const whatOf = kind => {
    if (kind.preferredAction === saveToDisk) return text.savedAlways
    if (kind.preferredAction === handleInternally) return words.here
    const name = (kind.preferredAction === useHelperApp && kind.preferredApplicationHandler?.name) || kind.defaultDescription
    return name ? `${text.openedWith} ${name}` : words.usual()
  }

  function decide(kind, action, program) {
    if (program) {
      kind.preferredApplicationHandler = program
      const { possibleApplicationHandlers: possible } = kind
      const isListed = Array.from({ length: possible.length }, (_, at) => possible.queryElementAt(at, Ci.nsIHandlerApp)).some(one => one.equals(program))
      if (!isListed) possible.appendElement(program)
    }
    kind.preferredAction = action
    kind.alwaysAskBeforeHandling = false
    known.store(kind)
    show()
  }

  function askAgain(kind) {
    if (isFile(kind)) known.remove(kind)
    else {
      // Without an entry the engine would take the program of the computer, and not ask.
      kind.alwaysAskBeforeHandling = true
      known.store(kind)
    }
    show()
  }

  /** Everything that can happen with one of them. */
  function choose(button, kind) {
    const { possibleApplicationHandlers: possible, preferredAction: now, preferredApplicationHandler: chosen } = kind
    const programs = Array.from({ length: possible.length }, (_, at) => possible.queryElementAt(at, Ci.nsIHandlerApp)).filter(one => one.name)
    const line = (label, isNow, press) => ({ icon: isNow ? 'check' : null, words: label, checked: isNow, press })
    openUnder(button, [
      part({
        id: 'choices',
        lines: [
          isFile(kind) && line(words.save, now === saveToDisk, () => decide(kind, saveToDisk)),
          isFile(kind) && SHOWN.includes(kind.type) && line(words.here, now === handleInternally, () => decide(kind, handleInternally)),
          kind.hasDefaultHandler && line(words.usual(kind.defaultDescription), now === useSystemDefault, () => decide(kind, useSystemDefault)),
          ...programs.map(program => line(words.opens(program.name), now === useHelperApp && Boolean(chosen?.equals(program)), () => decide(kind, useHelperApp, program))),
          line(words.other, false, async () => {
            const program = await findProgram()
            if (program) decide(kind, useHelperApp, program)
          }),
        ],
      }),
    ])
  }

  function row(kind) {
    const change = wordButton(text.change, () => choose(change, kind), { 'aria-label': `${text.change}: ${nameOf(kind)}`, 'aria-haspopup': 'menu' })
    return make(
      'li',
      { className: 'glass-row' },
      icon(isFile(kind) ? 'file' : 'link'),
      make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, nameOf(kind)), make('span', { className: 'glass-note' }, whatOf(kind))),
      make('div', { className: 'glass-actions' }, wordButton(text.askAgain, () => askAgain(kind)), change),
    )
  }

  const show = () => {
    // For PDF files there is a switch above, and it stands in the list only when it is something else.
    const kinds = [...known.enumerate()].filter(({ alwaysAskBeforeHandling: asks, preferredAction }) => !asks && preferredAction !== handleInternally)
    list.hidden = !kinds.length
    list.replaceChildren(...kinds.sort((a, b) => nameOf(a).localeCompare(nameOf(b), language)).map(row))
  }

  const field = make('input', { type: 'text', placeholder: words.example, spellcheck: 'false', maxlength: 12, 'aria-label': words.add })
  const note = make('span', { className: 'set-hint set-wrong', role: 'status' })
  const add = wordButton(text.addon.add, () => {
    const ending = field.value.trim().replace(/^\./, '').toLowerCase()
    note.textContent = /^[\p{L}\d]{1,12}$/u.test(ending) ? '' : words.wrong
    if (note.textContent) return field.focus()
    const types = Cc['@mozilla.org/mime;1'].getService(Ci.nsIMIMEService)
    let type = 'application/octet-stream'
    try {
      type = types.getTypeFromExtension(ending)
    } catch {
      // The computer has never heard of it. The engine then goes by the ending alone.
      type = `application/x-extension-${ending}`
    }
    field.value = ''
    // It begins with what harms least.
    return decide(types.getFromTypeAndExtension(type, ending), saveToDisk)
  })
  field.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && add.click())
  show()
  const parts = about('plus', words.add, words.addHint)
  parts.querySelector('.set-words').append(note)
  return make(
    'section',
    { className: 'set-group' },
    make('h4', {}, text.withoutAsking),
    list,
    make('div', { className: 'set-panel set-below' }, make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, make('label', { className: 'glass-search' }, field), add))),
  )
}
