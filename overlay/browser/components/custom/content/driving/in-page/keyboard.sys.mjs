/* The keyboard of an extension inside of a page: what a key does, what is written, put together, copied and pasted, and where Tab goes. It
 * belongs to the hands of the same document (hands.sys.mjs): they let the page hear all events, and know which documents are open to the
 * extension. */

import { refuse } from '../errors.sys.mjs'
import { canWriteIn, controllersOf, editorOf, elementOf, focusOf, isAtEnd, selectionOf } from './places.sys.mjs'

/** What is held while a key goes down, in the numbers of Chrome's protocol. */
export const [ALT, CTRL, META, SHIFT] = [1, 2, 4, 8]
const HOLDERS = [
  [ALT, 'Alt', 'AltLeft'],
  [CTRL, 'Control', 'ControlLeft'],
  [META, 'Meta', 'MetaLeft'],
  [SHIFT, 'Shift', 'ShiftLeft'],
]

/* ---- What a key is */

/** By the numbers that Windows has for them. Some extensions send nothing else. */
const NAMES = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 19: 'Pause', 20: 'CapsLock', 27: 'Escape', 32: ' ', 33: 'PageUp',
  34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 44: 'PrintScreen', 45: 'Insert',
  46: 'Delete', 91: 'Meta', 92: 'Meta', 93: 'ContextMenu', 144: 'NumLock', 145: 'ScrollLock',
}
function nameOf(number, isBig) {
  if (NAMES[number]) return NAMES[number]
  if (number >= 112 && number <= 135) return `F${number - 111}`
  // The block of numbers at the right.
  if (number >= 96 && number <= 105) return String(number - 96)
  if (!(number >= 48 && number <= 57) && !(number >= 65 && number <= 90)) return 'Unidentified'
  const sign = String.fromCharCode(number)
  return isBig ? sign : sign.toLowerCase()
}
/** Enter comes as one of these. Of the others nobody can see anything. */
const isControl = text => /^[\x00-\x1f\x7f]/.test(text)

/** A key as the engine wants it. `make` gives its event, and `send` sends it. */
function keyOf(view, keyboard, { autoRepeat, code = '', isKeypad, key, modifiers = 0, type, windowsVirtualKeyCode: keyCode = 0, ...event }) {
  const text = ['char', 'keyDown'].includes(type) ? (event.text ?? '') : ''
  const isWritten = Boolean(text) && !isControl(text)
  const name = key || (isWritten ? text : nameOf(keyCode, modifiers & SHIFT))
  // Where the key lies says the extension, and not its code.
  const location = isKeypad ? 3 : (event.location ?? 0)
  const how = location ? 0 : keyboard.KEY_KEEP_KEY_LOCATION_STANDARD
  const make = more => new view.KeyboardEvent('', { key: name, code, keyCode, location, repeat: Boolean(autoRepeat), ...more })
  const send = (what, more) => {
    try {
      return keyboard[what](make(more), how)
    } catch (error) {
      // It knows only the codes of real keys.
      if (!code) throw error
      return keyboard[what](make({ ...more, code: '' }), how)
    }
  }
  const held = modifiers & (ALT | CTRL | META)
  // On many keyboards both together make another sign out of a key.
  const isAltGr = held === (ALT | CTRL) && isWritten
  const isNamed = Boolean(keyboard.computeCodeValueOfNonPrintableKey(name)) || ['Dead', 'Process', 'Unidentified'].includes(name)
  // The engine itself writes one letter that stands on the key. Everything else is written afterwards, or not at all.
  const isUsual = name === text && text.length === 1
  const isOther = isAltGr || (!held && !isUsual && (isWritten || !isNamed))
  return { isAltGr, isEnter: name === 'Enter' || /^[\r\n]$/.test(text), isOther, keyboard, make, modifiers, send, text }
}

/* ---- What Chrome calls editing commands. They can come with a key, and then the key does this and nothing else. */

/** Ways of the caret. The same with "AndModifySelection" at its end marks everything on the way. */
const WAYS = {
  moveBackward: 'charPrevious', moveForward: 'charNext', moveLeft: 'moveLeft', moveRight: 'moveRight', moveUp: 'moveUp', moveDown: 'moveDown',
  moveWordBackward: 'wordPrevious', moveWordForward: 'wordNext', moveWordLeft: 'moveLeft2', moveWordRight: 'moveRight2',
  moveToBeginningOfLine: 'beginLine', moveToEndOfLine: 'endLine', moveToLeftEndOfLine: 'moveLeft3', moveToRightEndOfLine: 'moveRight3',
  moveParagraphBackward: 'beginParagraph', moveParagraphForward: 'endParagraph', moveToBeginningOfParagraph: 'beginParagraph',
  moveToEndOfParagraph: 'endParagraph', movePageUp: 'movePageUp', movePageDown: 'movePageDown', moveToBeginningOfDocument: 'moveTop',
  moveToEndOfDocument: 'moveBottom',
}
const marking = way => `select${way.replace(/^move/, '').replace(/^./, first => first.toUpperCase())}`

/** By the names that Chrome has for them (editor_command_names.h there): what the engine calls the same, or the sign that is written. What does
 * not stand here never goes to the engine. It has more of them, and some would put the clipboard of the person into the page. */
const COMMANDS = new Map(
  Object.entries({
    ...WAYS, ...Object.fromEntries(Object.entries(WAYS).map(([name, way]) => [`${name}AndModifySelection`, marking(way)])),
    backwardDelete: 'deleteCharBackward', deleteBackward: 'deleteCharBackward', deleteBackwardByDecomposingPreviousCharacter: 'deleteCharBackward',
    forwardDelete: 'deleteCharForward', deleteForward: 'deleteCharForward', delete: 'delete', deleteWordBackward: 'deleteWordBackward',
    deleteWordForward: 'deleteWordForward', deleteToBeginningOfLine: 'deleteToBeginningOfLine', deleteToEndOfLine: 'deleteToEndOfLine',
    deleteToBeginningOfParagraph: 'deleteToBeginningOfLine', deleteToEndOfParagraph: 'deleteToEndOfLine',
    insertTab: '\t', insertBacktab: '\t', insertLineBreak: '\n', insertNewline: '\n', insertParagraph: '\n',
    copy: 'copy', cut: 'cut', paste: 'paste', pasteAndMatchStyle: 'pasteNoFormatting', redo: 'redo', undo: 'undo',
    selectAll: 'selectAll', unselect: 'selectNone', scrollLineUp: 'scrollLineUp', scrollLineDown: 'scrollLineDown',
    scrollPageBackward: 'scrollPageUp', scrollPageForward: 'scrollPageDown', scrollToBeginningOfDocument: 'scrollTop', scrollToEndOfDocument: 'scrollBottom',
    bold: 'bold', italic: 'italic', underline: 'underline', toggleBold: 'bold', toggleItalic: 'italic', toggleUnderline: 'underline',
    strikethrough: 'strikethrough', subscript: 'subscript', superscript: 'superscript', indent: 'indent', outdent: 'outdent',
  }).map(([name, command]) => [name.toLowerCase(), command]),
)
const commandOf = name => COMMANDS.get(name.toLowerCase().replace(/:$/, ''))

/* ---- The clipboard */

/** What the engine does with it, by the names of its commands. */
const CLIPBOARD = { cmd_copy: 'copy', cmd_cut: 'cut', cmd_cutOrDelete: 'cut', cmd_paste: 'paste', cmd_pasteNoFormatting: 'paste' }

function transferableOf(docShell, items) {
  const transferable = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable)
  transferable.init(docShell)
  for (const { data, mimeType } of items) {
    const text = Cc['@mozilla.org/supports-string;1'].createInstance(Ci.nsISupportsString)
    text.data = data
    transferable.addDataFlavor(mimeType)
    transferable.setTransferData(mimeType, text)
  }
  return transferable
}

/* ---- */

export class Keyboard {
  #hands
  /** Words that are just being put together (Input.imeSetComposition). */
  #composing = null
  /** What a key has left for the main process. */
  #rest = null
  /** Something was written since the page was drawn for the last time, as far as the wheel knows (hands.sys.mjs). */
  hasWritten = false

  constructor(hands) {
    this.#hands = hands
  }

  get #view() {
    return this.#hands.view
  }
  get #docShell() {
    return this.#hands.actor.docShell
  }

  /** Why nothing may be written now: the keyboard is in a frame of another process, or in a document that is closed. */
  get #hindrance() {
    const hindrance = this.#hands.hindranceAt(focusOf(this.#view))
    this.hasWritten ||= !hindrance
    return hindrance
  }

  /** What the engine offers to programs with which people write. A new one for each key, because it remembers which ones are held. */
  #keyboard(modifiers = 0) {
    this.settle()
    const keyboard = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor)
    // In the process of a page beginInputTransaction() ends before "keypress" with an error (TextInputProcessor.cpp).
    if (!keyboard.beginInputTransactionForTests(this.#view)) refuse('Somebody is writing with an input method in this page')
    this.#hold(keyboard, 'keydown', modifiers)
    return keyboard
  }
  /** Ctrl, Shift and so on, without an event for them. */
  #hold(keyboard, how, modifiers) {
    for (const [flag, key, code] of HOLDERS) {
      if (modifiers & flag) keyboard[how](new this.#view.KeyboardEvent('', { key, code }), keyboard.KEY_DONT_DISPATCH_MODIFIER_KEY_EVENT)
    }
  }

  /** In a page behind others a part that can be written in does not get the caret when a script gives it the focus. It stays where it was. */
  #placeCaret() {
    const { element, view } = focusOf(this.#view)
    if (!element?.isContentEditable) return
    const selection = view.getSelection()
    if (!selection.rangeCount || !element.contains(selection.focusNode)) selection.collapse(element, 0)
  }

  /* ---- Keys */

  /** Answers what is left for the main process: Tab goes out of this process ({ leaves }) or is on its way into another one ({ enters }),
   * something was copied ({ copied }), or something has to be pasted ({ pastes }). */
  key({ commands = [], ...event }) {
    const hindrance = this.#hindrance
    if (hindrance) return hindrance
    const hands = this.#hands
    const key = keyOf(this.#view, this.#keyboard(event.modifiers), event)
    this.#rest = null
    if (event.type === 'keyUp') {
      hands.act(() => key.send('keyup'))
      return null
    }
    this.#placeCaret()
    const work = () => hands.act(() => (event.type === 'char' ? this.#writeOnly(key) : this.#goDown(key, commands.map(commandOf).filter(Boolean))))
    try {
      // The focus can change until the last moment.
      hands.beforeEngine('keypress', this.#offerForKey, () => hands.afterPage('keypress', this.#goOn, work))
    } finally {
      this.#takeClipboardBack()
    }
    return this.#rest
  }

  /** The engine does what the key is for. Where the extension says that it writes something else, or nothing, it only hears that it goes down. */
  #goDown(key, commands) {
    const { isAltGr, isEnter, isOther, keyboard, modifiers, send, text } = key
    const isAlone = isOther || (isEnter && !text) || commands.length
    const consumed = isAlone ? this.#hands.whileHiding('keypress', () => send('keydown')) : send('keydown')
    if (consumed & keyboard.KEYDOWN_IS_CONSUMED) return
    for (const command of commands) this.#obey(command, keyboard)
    if (commands.length || !isOther) return
    // For the page the sign alone counts, and not the keys that were held for it.
    if (isAltGr) this.#hold(keyboard, 'keyup', modifiers)
    this.#write(key)
  }
  /** What the key writes, without the key ("char"). */
  #writeOnly(key) {
    if (key.isEnter) this.#hands.whileHushing('keydown', () => key.send('keydown', { key: 'Enter', keyCode: 13 }))
    else this.#write(key, { keyCode: 0 })
  }
  /** A letter has its "keypress". Of an emoji the engine would make two of them, with half a letter each. */
  #write({ keyboard, make, text }, more) {
    if (text === '\t' || text.length > 1) this.#insert(text)
    else if (text && !isControl(text)) keyboard.insertTextWithKeyPress(text, make(more))
  }

  /** An editing command. ChatGPT makes a new line in this way. */
  #obey(command, keyboard) {
    if (command === '\t') return this.#insert(command)
    if (command === '\n') {
      const enter = new this.#view.KeyboardEvent('', { key: 'Enter', code: 'Enter', keyCode: 13 })
      return this.#hands.whileHushing('keydown keypress', () => keyboard.keydown(enter))
    }
    this.#offerClipboard()
    try {
      return this.#docShell.doCommand(`cmd_${command}`)
    } catch {
      // It has nothing to do here.
      return null
    }
  }

  /** Tab, and F6. At the end of a page the engine would go on to the buttons of our window, also from a page behind others, and the person
   * would lose the keyboard (nsFocusManager.cpp). So it always stays in one document, and the way out of a frame is found here. */
  #goOn = event => {
    if (event.defaultPrevented || event.altKey || !['F6', 'Tab'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'F6' || event.ctrlKey) return
    const { element, view } = focusOf(this.#view)
    this.#rest = this.#goFrom(element, view, event.shiftKey)
  }
  #goFrom(start, itsView, isBack) {
    const { FLAG_BYKEY, FLAG_NOPARENTFRAME, MOVEFOCUS_BACKWARD, MOVEFOCUS_FORWARD } = Services.focus
    let from = start
    let view = itsView
    while (view.browsingContext.parent && isAtEnd(view, from, isBack)) {
      if (view === this.#view) return { leaves: true, isBack }
      from = view.browsingContext.embedderElement
      view = from.documentGlobal
    }
    const next = Services.focus.moveFocus(view, from, isBack ? MOVEFOCUS_BACKWARD : MOVEFOCUS_FORWARD, FLAG_BYKEY | FLAG_NOPARENTFRAME)
    return next ? null : { enters: true }
  }
  /** Tab has left a frame of another process. */
  goAround({ id, isBack }) {
    const element = BrowsingContext.get(id)?.embedderElement
    return element && this.#hands.act(() => this.#goFrom(element, element.documentGlobal, isBack))
  }

  /* ---- Text */

  /** Lets the editor that has the keyboard do something. This needs no event, which the engine could throw away as long as the page has not been
   * drawn a few times. When a button has the keyboard nothing happens. The engine would still take the last place that was written in. */
  #edit(command, name, value) {
    const place = focusOf(this.#view)
    if (!canWriteIn(place)) return
    const editor = controllersOf(place).getControllerForCommand(command)
    if (!editor?.isCommandEnabled(command)) return
    const params = Cu.createCommandParams()
    params[typeof value === 'string' ? 'setStringValue' : 'setISupportsValue'](name, value)
    editor.QueryInterface(Ci.nsICommandController).doCommandWithParams(command, params)
  }

  /** Any text, with one "beforeinput" and one "input". Without any, Chrome deletes what is marked. */
  #insert(text) {
    const place = focusOf(this.#view)
    if (text) this.#edit('cmd_insertText', 'state_data', text)
    else if (canWriteIn(place) && !selectionOf(place).isCollapsed) this.#docShell.doCommand('cmd_delete')
  }

  text({ text }) {
    const hindrance = this.#hindrance
    if (hindrance) return hindrance
    this.#placeCaret()
    const composing = this.#composing
    this.#composing = null
    this.#hands.act(() => (composing ? composing.commitCompositionWith(text) : this.#insert(text)))
    return null
  }

  /** Words that somebody is just putting together, as with an input method. Without any the composition ends. */
  compose({ selectionEnd, text }) {
    const hindrance = this.#hindrance
    if (hindrance) return hindrance
    this.#placeCaret()
    const composing = this.#composing ?? this.#keyboard()
    this.#composing = text ? composing : null
    this.#hands.act(() => {
      if (!text) return composing.hasComposition && composing.cancelComposition()
      composing.setPendingCompositionString(text)
      composing.appendClauseToPendingComposition(text.length, composing.ATTR_RAW_CLAUSE)
      composing.setCaretInPendingComposition(Math.max(0, Math.min(text.length, selectionEnd)))
      return composing.flushPendingComposition()
    })
    return null
  }
  /** Whoever presses another key has decided. */
  settle() {
    const composing = this.#composing
    this.#composing = null
    if (composing?.hasComposition) this.#hands.act(() => composing.commitComposition())
  }

  /* ---- Copying and pasting. The keys of an extension use a clipboard of its own. That of the person stays as it is, and what is in it is not for
   * the extension. */

  /** The engine asks whatever has the keyboard who can copy, and the first one that says yes does it. */
  #offerClipboard = () => {
    const keepers = controllersOf(focusOf(this.#view))
    keepers.insertControllerAt(0, this.#clipboard)
    this.#offered.push(keepers)
  }
  /** Before a key. When that fails the key does nothing, because the engine would take the clipboard of the person. */
  #offerForKey = event => {
    try {
      this.#offerClipboard()
    } catch (error) {
      event.preventDefault()
      throw error
    }
  }
  #offered = []
  #takeClipboardBack() {
    for (const keepers of this.#offered.splice(0)) keepers.removeController(this.#clipboard)
  }
  #clipboard = {
    QueryInterface: ChromeUtils.generateQI(['nsIController']),
    supportsCommand: name => Object.hasOwn(CLIPBOARD, name),
    isCommandEnabled: () => true,
    onEvent() {},
    doCommand: name => {
      if (CLIPBOARD[name] === 'paste') this.#rest = { pastes: true, isPlain: name !== 'cmd_paste' }
      else this.#copy(name)
    },
  }

  #copy(command) {
    const docShell = this.#docShell
    const place = focusOf(this.#view)
    const selection = selectionOf(place)
    if (command === 'cmd_cutOrDelete' && selection.isCollapsed) {
      docShell.doCommand('cmd_deleteCharForward')
      return
    }
    // The page hears of it first, and can put something else in.
    const { clipboardData: data, defaultPrevented: isTaken } = this.#tellClipboard(CLIPBOARD[command])
    if (isTaken) {
      const copied = [...data.types].map(mimeType => ({ mimeType, data: data.getData(mimeType) }))
      if (copied.length) this.#rest = { copied }
      return
    }
    if (selection.isCollapsed || place.element?.type === 'password') return
    const copied = [{ mimeType: 'text/plain', data: selection.toString() }]
    if (!editorOf(place.element)) {
      const encoder = Cu.createDocumentEncoder('text/html')
      encoder.init(place.view.document, 'text/html', Ci.nsIDocumentEncoder.OutputAbsoluteLinks)
      encoder.setSelection(selection)
      // An editor takes the first kind that it knows.
      copied.unshift({ mimeType: 'text/html', data: encoder.encodeToString() })
    }
    this.#rest = { copied }
    if (command !== 'cmd_copy' && canWriteIn(place)) docShell.doCommand('cmd_delete')
  }

  #tellClipboard(type, items = []) {
    const place = focusOf(this.#view)
    const { element, view } = place
    const { body, documentElement } = view.document
    const event = new view.ClipboardEvent(type, { bubbles: true, cancelable: true, composed: true })
    // A page can only read what has come from itself.
    const put = Cu.evalInSandbox('(all, type, text) => all.setData(type, text)', new Cu.Sandbox(view))
    for (const { data, mimeType } of items) put(event.clipboardData, mimeType, data)
    const selection = selectionOf(place)
    const marked = selection.rangeCount ? elementOf(selection.getRangeAt(0).startContainer) : (body ?? documentElement)
    const target = editorOf(element) ? element : marked
    target.dispatchEvent(event)
    return event
  }

  paste({ isPlain, items }) {
    if (this.#hindrance) return
    const kept = items.filter(({ mimeType }) => !isPlain || mimeType === 'text/plain')
    this.#hands.act(() => {
      if (this.#tellClipboard('paste', kept).defaultPrevented) return
      const { element } = focusOf(this.#view)
      // A field looks only at the first kind, and knows none but plain text.
      const isField = Boolean(editorOf(element)) || element?.contentEditable === 'plaintext-only'
      const known = kept.filter(({ mimeType }) => mimeType === 'text/plain' || (mimeType === 'text/html' && !isField))
      if (!known.length) return
      // The editor takes scripts out of it. It tells the page too, but has nothing to show.
      this.#hands.whileHushing('paste', () => this.#edit('cmd_pasteTransferable', 'transferable', transferableOf(this.#docShell, known)))
    })
  }
}
