/* What scripts beside a web page find different here than in Chrome: those of an extension, and those in a world that an extension has made for
 * itself while it uses the page (driving/). It runs before them and with their rights (webstore-scripts.sys.mjs). */
;(() => {
  // Some take global names away later.
  const { Array, CustomEvent, Event, EventTarget, Iterator, Object, Promise, Proxy, WeakMap, WeakSet, window } = globalThis
  /** What only the browser itself can do. It is there for a world of driving/, and null for the scripts of an extension. */
  const { __beside: help } = globalThis
  delete globalThis.__beside

  const put = (owner, key, value) => Object.defineProperty(owner, key, { value, configurable: true, enumerable: true, writable: true })
  /** Changes a function, or something that can be read: make(self, own, given), where `own` is that of the engine. */
  const change = (owner, key, make) => {
    const { get, value, ...how } = Object.getOwnPropertyDescriptor(owner, key)
    const { [key]: ours } = { [key](...given) { return make(this, get ?? value, given) } }
    Object.defineProperty(owner, key, { ...how, ...(get ? { get: ours } : { value: ours }) })
  }
  /** These classes belong to the page. Whatever a script builds on them would lose its own functions. */
  const built = (Theirs, make = (...how) => new Theirs(...how)) =>
    new Proxy(Theirs, { construct: (_, how, Own) => Object.setPrototypeOf(make(...how), Own.prototype) })

  /* ---- Events */

  globalThis.EventTarget = built(EventTarget)
  globalThis.Event = built(Event)
  /** What a script hands over together with an event: the page gets a copy that it can read, the script itself the very same. */
  globalThis.CustomEvent = built(CustomEvent, (type, how) => {
    const { detail } = how ?? {}
    if (!detail || typeof detail !== 'object') return new CustomEvent(type, how)
    let copy = detail
    try {
      copy = cloneInto(detail, window)
    } catch {
      // Something that cannot be copied stays with the script.
    }
    return put(new CustomEvent(type, { ...how, detail: copy }), 'detail', detail)
  })

  /* ---- Texts and files that a script hands to the page. ChatGPT types by pasting, and Claude lets pictures fall onto a page */

  /** What a script puts in there the page could not read, because it comes from somebody with more rights. So it goes in once more, as if the page
   * had done that itself. */
  function fill(to, from) {
    const texts = Array.from(from.types, kind => [kind, from.getData(kind)]).filter(([kind]) => kind !== 'Files')
    const files = Array.from(from.files)
    const { wrappedJSObject: open = to } = to
    to.items.clear()
    for (const text of texts) open.setData(...text)
    for (const file of files) open.items.add(file)
  }

  /** The engine makes an event for the clipboard only with an empty hand (ClipboardEvent.webidl). So whoever makes something to hold texts and
   * files gets what is in the hand of an event, and that one waits here until the script makes its own. Then the page, the event and the script
   * all have the very same thing, as in Chrome. */
  const waiting = new WeakMap()
  function mendHands(view, owners) {
    const { ClipboardEvent, DataTransfer, DragEvent } = view
    const emptyHand = () => {
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true })
      const { clipboardData: data } = event
      data.clearData()
      data.effectAllowed = 'none'
      waiting.set(data, event)
      return data
    }
    const pasting = (type, how) => {
      const { bubbles, cancelable, clipboardData: data, composed } = how ?? {}
      const event = (composed && waiting.get(data)) || new ClipboardEvent(type, how)
      if (data) fill(event.clipboardData, data)
      // Each of them waits for one event only.
      if (waiting.delete(data)) event.initEvent(type, Boolean(bubbles), Boolean(cancelable))
      return event
    }
    const falling = (type, how) => {
      const { dataTransfer: data } = how ?? {}
      if (data) fill(data, data)
      return new DragEvent(type, how)
    }
    const classes = {
      ClipboardEvent: built(ClipboardEvent, pasting),
      DataTransfer: built(DataTransfer, emptyHand),
      DragEvent: built(DragEvent, falling),
    }
    for (const owner of owners) for (const [name, ours] of Object.entries(classes)) put(owner, name, ours)
  }

  /* ---- What functions of the page give back */

  /** What they promise belongs to the page, and so does whatever a script makes out of it with then(). Nobody could read that. */
  function mendPromises({ Promise: { prototype } }) {
    change(prototype, 'then', (promise, own, how) => new Promise((resolve, reject) => own.call(promise, resolve, reject)).then(...how))
    for (const name of ['catch', 'finally']) change(prototype, name, (promise, own, how) => promise.then()[name](...how))
  }

  /** What tells the names in a form one after the other is no list for a script here, and so [...form.keys()] fails. */
  function mendLists({ FormData, Headers, URLSearchParams }) {
    for (const Names of [FormData, Headers, URLSearchParams]) Object.setPrototypeOf(Object.getPrototypeOf(new Names().keys()), Iterator.prototype)
  }

  /* ---- For a world of driving/ alone */

  /** The extension can want the page to believe that it has the keyboard (focus.sys.mjs). What the page is told there such a world does not see. So
   * it has to hear the same, and to say when it moves the keyboard. */
  function mendFocus({ Document, HTMLElement, SVGElement }) {
    change(Document.prototype, 'hasFocus', (document, own) => help.isFeigned() || own.call(document))
    for (const { prototype } of [HTMLElement, SVGElement]) {
      for (const name of ['focus', 'blur']) {
        change(prototype, name, (element, own, how) => {
          own.apply(element, how)
          help.moved()
        })
      }
    }
  }

  /** In Chrome the selection of a document is in the field that has the keyboard. It stands at the place of the field, and tells what is marked in
   * there. ChatGPT looks at that before it types over a number, because such a field itself says nothing about it. In this engine each field has a
   * selection of its own that no script hears of. */
  function mendSelection(view) {
    const { Range, Selection: { prototype }, ShadowRoot, StaticRange } = view
    /** In Chrome a shadow tree has a selection too: the same one, as it looks from in there. Tree → what stands for it, and the way back. */
    const inTree = new WeakMap()
    const treeOf = new WeakMap()
    const realOf = selection => (treeOf.has(selection) ? view.getSelection() : selection)
    /** The field: { element, text, direction }. From outside of a shadow tree the element is the one that has the shadow. */
    const fieldOf = (selection, trees = []) => help.fieldIn(treeOf.get(selection) ?? view.document, ...trees)
    const placeOf = ({ element }) => {
      const place = new Range()
      place.selectNode(element)
      return place
    }
    const startOf = field => {
      const place = placeOf(field)
      place.collapse(true)
      return place
    }

    const answers = {
      anchorNode: field => startOf(field).startContainer,
      anchorOffset: field => startOf(field).startOffset,
      direction: ({ direction }) => direction,
      focusNode: field => startOf(field).startContainer,
      focusOffset: field => startOf(field).startOffset,
      getRangeAt: startOf,
      isCollapsed: () => true,
      rangeCount: () => 1,
      toString: ({ text }) => text,
      type: ({ text }) => (text ? 'Range' : 'Caret'),
    }
    for (const [name, answer] of Object.entries(answers)) {
      change(prototype, name, (selection, own, how) => {
        const field = fieldOf(selection)
        return field ? answer(field) : own.apply(realOf(selection), how)
      })
    }
    // The engine still gives the words of the field when nothing is marked any more.
    change(prototype, 'toString', (selection, own) => (selection.rangeCount ? own.call(selection) : ''))
    for (const name of ['containsNode', 'deleteFromDocument']) change(prototype, name, (selection, own, how) => own.apply(realOf(selection), how))
    change(prototype, 'getComposedRanges', (selection, own, how) => {
      const field = fieldOf(selection, how[0]?.shadowRoots ?? how)
      return field ? [new StaticRange(placeOf(field))] : own.apply(realOf(selection), how)
    })
    change(prototype, 'modify', (selection, own, how) => {
      if (fieldOf(selection)) help.moveInField(view.document, ...how.map(String))
      else own.apply(realOf(selection), how)
    })
    // With these a script takes it out of the field.
    const TAKE = [
      'addRange', 'collapse', 'collapseToEnd', 'collapseToStart', 'empty', 'extend', 'removeAllRanges', 'selectAllChildren', 'setBaseAndExtent',
      'setPosition',
    ]
    for (const name of TAKE) {
      change(prototype, name, (selection, own, how) => {
        help.leaveField(view.document)
        return own.apply(realOf(selection), how)
      })
    }
    put(ShadowRoot.prototype, 'getSelection', function getSelection() {
      if (!inTree.has(this)) {
        const selection = Object.create(prototype)
        inTree.set(this, selection)
        treeOf.set(selection, this)
      }
      return inTree.get(this)
    })
  }

  /** The engine gives these only to scripts with exactly the rights of the page. Playwright makes a page out of its own text with them. */
  function mendWriting({ Document: { prototype } }) {
    for (const name of ['close', 'open', 'write', 'writeln']) {
      change(prototype, name, (document, own, how) => {
        // With an address, a name and a size it opens a window.
        if (name === 'open' && how.length > 2) return own.apply(document, how)
        help.write(document, name, name.startsWith('write') ? how.join('') : '')
        return name === 'open' ? document : undefined
      })
    }
  }

  /* ---- All windows that a script gets hold of: that of the page, and those of frames in it */

  const mended = new WeakSet()
  function mend(view, owners = [view]) {
    if (mended.has(view.Document)) return
    mended.add(view.Document)
    // Chrome has none of this for scripts. Those that need it bring their own when they see that.
    put(view, 'customElements', null)
    mendHands(view, owners)
    mendPromises(view)
    mendLists(view)
    for (const { prototype } of [view.HTMLFrameElement, view.HTMLIFrameElement]) {
      change(prototype, 'contentDocument', (frame, own) => {
        const document = own.call(frame)
        if (document?.defaultView) mend(document.defaultView)
        return document
      })
      change(prototype, 'contentWindow', (frame, own) => {
        void frame.contentDocument
        return own.call(frame)
      })
    }
    if (!help) return
    mendFocus(view)
    mendSelection(view)
    mendWriting(view)
  }
  // Many look for the classes on the window of an element.
  mend(window, [globalThis, window])
})()
