/* Our half of chrome.debugger in every document of a tab that an extension uses (driving/session.sys.mjs). It hands on what comes from the
 * main process, and what happens in the document, to the parts in driving/in-page/.
 *
 * A part there is a class:
 *   static hears            the names of events that it wants: DOMWindowCreated, DOMDocElementInserted, DOMContentLoaded, load, pageshow
 *   constructor(actor)      actor.doc is this document, also when the next one is here already (actor.document is always the newest)
 *   <name>(data)            answers session.ask(context, 'part.name', data)
 *   handleEvent(event)
 *   end()                   puts everything back as it was
 * A part is made when it is first asked, when the extension has written something down for it (session.note), or for an event that it wants. */

const NOTES = 'custom:driven'

/** What the browser has filled in by itself, for example a saved password. */
const FILLED = 'input:autofill'

/** The parts that listen to events, with the word under which the main process writes something down for them. A part without a word is always
 * made. */
const LISTEN = { page: null, scripts: 'scripts', focus: 'focus', device: 'device' }

const modules = {}
const classOf = name => (modules[name] ??= ChromeUtils.importESModule(`resource://custom/driving/in-page/${name}.sys.mjs`).default)

export class CustomDrivenChild extends JSWindowActorChild {
  parts = {}

  actorCreated() {
    this.doc = this.contentWindow?.document ?? null
  }

  get #name() {
    return `${NOTES}:${this.browsingContext?.top.browserId}`
  }
  /** What the main process has written down for this tab, or nothing when nobody uses it. */
  get notes() {
    return Services.cpmm.sharedData.get(this.#name) ?? null
  }

  part(name) {
    return (this.parts[name] ??= new (classOf(name))(this))
  }

  /** As long as this listener is there, the engine does not keep the page in its memory when somebody leaves it. Questions to such a page
   * would never be answered. The page itself does not see it. */
  #stayAwake = () => {}
  #take() {
    this.contentWindow?.addEventListener('unload', this.#stayAwake, { mozSystemGroup: true })
    Services.cpmm.sharedData.addEventListener('change', this.#look)
  }
  /** The extension can let go while this document is on its way. Then `end` went to the one before it. */
  #look = ({ changedKeys }) => {
    if (changedKeys.includes(this.#name) && !this.notes) this.#end()
  }

  /** Nobody uses any page any more, or the document goes away. Here it can still be reached. */
  didDestroy() {
    this.#end()
  }

  /** An extension could read what the browser has filled in before it came. Where the person has done something it stays, because then they are
   * at it themselves. The page notices this as it has noticed the filling. */
  #empty() {
    const { doc } = this
    if (!doc || doc.hasBeenUserGestureActivated) return
    // The page hears it first. The part of the engine that saves passwords would take it for something that the person has written.
    const hold = event => event.stopImmediatePropagation()
    const how = { capture: true, mozSystemGroup: true }
    for (const type of ['input', 'change']) doc.addEventListener(type, hold, how)
    for (const root of [doc, ...doc.getConnectedShadowRoots()]) {
      for (const field of root.querySelectorAll(FILLED)) {
        field.setUserInput('')
        field.autofillState = ''
      }
    }
    for (const type of ['input', 'change']) doc.removeEventListener(type, hold, how)
  }

  handleEvent(event) {
    const { target, type } = event
    // Events of frames in the same process pass here too.
    if (type !== 'DOMWindowCreated' && target !== this.contentWindow?.document) return
    const { notes } = this
    if (!notes) return this.#end()
    // In a frame of the same website the first real document can take over the window of the empty one, and this actor with it.
    if (type === 'DOMWindowCreated' || type === 'DOMDocElementInserted') this.doc = this.contentWindow.document
    // Each time: `end` can have been here already, a moment before the notes are gone.
    this.#take()
    for (const [name, word] of Object.entries(LISTEN)) if ((!word || notes[word]) && classOf(name).hears.includes(type)) this.part(name).handleEvent(event)
  }

  async receiveMessage({ name, data }) {
    if (name === 'begin') return this.#take()
    if (name === 'empty') return this.#empty()
    if (name === 'end') {
      // It takes back what was pressed in all documents of the tab.
      if (data.isPressed) this.doc?.clearUserGestureActivation()
      return this.#end()
    }
    const [part, what] = name.split('.')
    try {
      return await this.part(part)[what](data)
    } catch (error) {
      // An error of ours loses its number on the way.
      if (typeof error?.code === 'number' && error.inFull) return { refused: { message: error.message, code: error.code, data: error.data } }
      throw error
    }
  }

  #end() {
    Services.cpmm.sharedData.removeEventListener('change', this.#look)
    const parts = Object.values(this.parts)
    this.parts = {}
    for (const part of parts) {
      try {
        part.end?.()
      } catch (error) {
        Cu.reportError(error)
      }
    }
    try {
      this.contentWindow?.removeEventListener('unload', this.#stayAwake, { mozSystemGroup: true })
    } catch {
      // The document has gone before the actor, and what listened there with it.
    }
  }
}
