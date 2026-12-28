'use strict'

/* The page in which a PDF file opens. PDF.js does the work: it reads, draws, searches and prints the file, and finds
 * its elements by their names. This script puts the same elements into our order, gives them our words, and adds what
 * was missing: large tools with a sentence each, a hint when a file can be filled in, a message when it does not open.
 *
 * It is no module, because this page refuses one from here, and it runs before PDF.js looks for its elements. */

{
  const { own: words, buttons, sentences } = PDF_WORDS

  /** What this page cannot do on its own (actors/PdfChild.sys.mjs). */
  const tellWindow = name => document.dispatchEvent(new CustomEvent(name, { bubbles: true }))
  // Before anything can be seen, for the colours.
  tellWindow('pdf:begins')

  /** Inside another page, for example in the page of a bank. */
  const isInside = window.parent !== window
  const byId = id => document.getElementById(id)
  const pause = time => new Promise(resolve => setTimeout(resolve, time))

  function make(tag, { className, on = {}, ...attributes } = {}, ...children) {
    const element = document.createElement(tag)
    if (className) element.className = className
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
    for (const [name, listener] of Object.entries(on)) element.addEventListener(name, listener)
    element.append(...children.filter(Boolean))
    return element
  }

  const button = (id, word, click, { hint = word, className = 'toolbarButton', ...more } = {}) =>
    make('button', { type: 'button', ...(id && { id }), className, title: hint, on: { click }, ...more }, make('span', {}, word))

  /** The arrow keys go from one of these to the next. PDF.js would turn pages with them. */
  function walk(part, which, keys) {
    const go = event => {
      const step = [-1, 1][keys.indexOf(event.key)]
      const all = step ? [...part.querySelectorAll(which)].filter(one => !one.disabled && one.checkVisibility()) : []
      const at = all.indexOf(document.activeElement)
      if (at < 0) return
      event.preventDefault()
      event.stopPropagation()
      all[(at + step + all.length) % all.length].focus()
    }
    part.addEventListener('keydown', go, true)
  }

  /** Also inside a page that is not allowed to use the newer way (navigator.clipboard). */
  function copyText(text) {
    const give = event => {
      event.preventDefault()
      event.stopImmediatePropagation()
      event.clipboardData.setData('text/plain', text)
    }
    window.addEventListener('copy', give, { capture: true, once: true })
    document.execCommand('copy')
  }

  /* ---- Our words. PDF.js gives an element the name of a sentence, at the start and while it works. What stands in our
   * list is said here, and the name moves to `data-said`, so that Fluent does not say it once more in Firefox's words. */

  const BUTTON_WORD = /-label1?$/

  /** The words for one name: the text of an element, or its attributes. */
  function wordsFor(name, element) {
    if (Object.hasOwn(sentences, name)) return sentences[name]
    if (Object.hasOwn(buttons, name)) {
      const [word, hint] = buttons[name]
      // Whoever can read the word on a button does not need it a second time.
      return hint || !element.matches('.labeled, #editorModeButtons button') ? { title: hint ?? word } : {}
    }
    return buttons[name.replace(BUTTON_WORD, '')]?.[0]
  }

  function say(element) {
    const name = element.dataset.l10nId?.replace('pdfjs-', '') ?? element.dataset.said
    const found = name && wordsFor(name, element)
    if (found === undefined) return
    element.dataset.said = name
    element.removeAttribute('data-l10n-id')
    const facts = JSON.parse(element.dataset.l10nArgs ?? '{}')
    const speak = value => (typeof value === 'function' ? value(facts) : value)
    const { text, ...attributes } = typeof found === 'object' ? found : { text: found }
    if (text !== undefined) element.textContent = speak(text)
    for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, speak(value))
  }

  const sayAll = part => [part, ...part.querySelectorAll('[data-l10n-id]')].forEach(element => element.hasAttribute('data-l10n-id') && say(element))

  /** At the start Firefox's words stand there already, also as hints. */
  function sayFirst() {
    for (const element of document.querySelectorAll('[data-l10n-id]')) {
      if (wordsFor(element.dataset.l10nId.replace('pdfjs-', ''), element) !== undefined) for (const hint of ['title', 'aria-label']) element.removeAttribute(hint)
      say(element)
    }
  }

  /** What PDF.js puts on the page while it works. */
  function addNew(element) {
    sayAll(element)
    if (element.matches('.textLayer > .editToolbar')) offerToCopy(element)
  }

  function keepSaying() {
    new MutationObserver(changes => {
      for (const { type, target, attributeName, addedNodes } of changes) {
        // What nobody wrote into the file is left out of what is known about it.
        if (type === 'childList' && target.matches('dialog .row > p')) target.parentElement.hidden = target.textContent === '-'
        if (type === 'childList') for (const node of addedNodes) node.nodeType === Node.ELEMENT_NODE && addNew(node)
        else if (target.hasAttribute('data-l10n-id') || (attributeName === 'data-l10n-args' && target.dataset.said)) say(target)
      }
    }).observe(document.body, { subtree: true, childList: true, attributeFilter: ['data-l10n-id', 'data-l10n-args'] })
  }

  /** What PDF.js asks for by name instead of writing it on an element. */
  function answerInOurWords({ l10n }) {
    const theirs = l10n.get.bind(l10n)
    l10n.get = async (id, facts, other) => {
      const found = sentences[String(id).replace('pdfjs-', '')]
      if (found === undefined) return theirs(id, facts, other)
      return typeof found === 'function' ? found(facts) : found
    }
  }

  /* ---- The bar: what the file is called, where in it one is, and the four things people open a PDF for */

  const toolbar = document.querySelector('.toolbar')
  const bar = byId('toolbarViewer')
  const list = byId('viewsManager')
  const paper = byId('viewerContainer')
  const contents = byId('viewsManagerToggleButton')
  const more = byId('secondaryToolbarToggleButton')
  const menu = byId('secondaryToolbar')
  const card = byId('findbar')
  const tools = byId('editorModeButtons')
  const save = byId('downloadButton')
  const sizes = byId('scaleSelectContainer')

  const name = make('strong', { id: 'pdf-name', dir: 'auto' })
  const size = make('output', { id: 'pdf-size-now' })
  const find = button('pdf-find', words.find, openFind)
  const fill = button('pdf-fill', words.fill, event => showWork(work.hidden, event), { hint: words.fillHint, 'aria-expanded': 'false', 'aria-controls': 'pdf-work', disabled: '' })

  function arrangeBar() {
    const page = make('div', { id: 'pdf-page' }, byId('previous'), byId('next'), make('label', { for: 'pageNumber' }, words.page), byId('pageNumber').parentElement, byId('numPages'))
    sizes.append(size)
    const steps = make('div', { id: 'pdf-size' }, byId('zoomOutButton'), sizes, byId('zoomInButton'))
    const print = byId('printButton')
    // PDF.js wants to find these too, although nobody sees them any more. The last one is for descriptions of pictures that a
    // model from Mozilla writes, and only in English.
    toolbar.append(card, menu, make('div', { hidden: '' }, byId('viewFindButton'), byId('secondaryPrint'), byId('secondaryDownload'), byId('imageAltTextSettings')))
    byId('toolbarViewerLeft').replaceChildren(contents, name)
    byId('toolbarViewerMiddle').replaceChildren(page, steps)
    byId('toolbarViewerRight').replaceChildren(find, fill, print, save, more.parentElement)
    for (const one of [fill, print, save]) one.classList.add('pdf-main')
    // Whoever has typed a number goes there and reads on. The same number would not be heard a second time otherwise.
    byId('pageNumber').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return
      event.stopPropagation()
      paper.focus({ preventScroll: true })
    })
  }

  /** What gives way when the bar gets narrow, in this order. The sizes and the search are then found behind "More". */
  const GIVES_WAY = ['name', 'arrows', 'page-word', 'percent', 'find', 'words', 'size', 'count', 'page']

  function fit() {
    const without = new Set()
    const show = () => (menu.dataset.without = bar.dataset.without = [...without].join(' '))
    const fits = () => {
      show()
      return bar.scrollWidth <= bar.clientWidth
    }
    const putSizes = id => byId(id).nextElementSibling !== sizes && byId(id).after(sizes)
    putSizes('zoomOutButton')
    for (const part of GIVES_WAY) if (!fits()) without.add(part)
    // The last one may have made room for some of the smaller ones before it.
    for (const part of [...without].reverse()) {
      without.delete(part)
      if (!fits()) without.add(part)
    }
    if (without.has('size')) without.add('percent')
    if (without.has('percent')) putSizes('pdf-zoomOutButton')
    show()
  }

  /** Many people press everything twice. The second press would close again what the first one opened, save the file once
   * more, or put a second signature on top of the first. */
  function takeDoublePresses() {
    const isOnce = '.pdf-main, [aria-expanded], .toolbarAddSignatureButton'
    byId('outerContainer').addEventListener('click', event => event.detail > 1 && event.target.closest(isOnce) && event.stopImmediatePropagation(), true)
  }

  /* ---- Behind "More": how the pages are shown, and what is needed less often */

  function arrangeMenu() {
    const scrolling = byId('scrollModeButtons')
    scrolling.prepend(byId('scrollVertical'))
    const part = (title, ...lines) => make('section', {}, title && make('h3', {}, title), ...lines)
    const step = (id, sign) => button(`pdf-${id}`, buttons[sign][0], () => byId(id).click())
    byId('secondaryToolbarButtonContainer').replaceChildren(
      part('', make('div', { id: 'pdf-size-line' }, make('span', {}, words.size), step('zoomOutButton', 'zoom-out-button'), step('zoomInButton', 'zoom-in-button')), button('pdf-find-line', words.find, () => (closeMenu(), openFind()), { className: 'toolbarButton labeled' })),
      part('', make('div', { className: 'pdf-pairs' }, byId('pageRotateCcw'), byId('pageRotateCw'), byId('firstPage'), byId('lastPage'))),
      part(words.layout, scrolling),
      part(words.together, byId('spreadModeButtons')),
      part(words.mouse, byId('cursorToolButtons')),
      part('', byId('presentationMode'), byId('viewBookmark'), byId('documentProperties')),
    )
    // A link to a file of this computer leads nowhere for whoever gets it.
    if (location.protocol === 'file:') byId('viewBookmark').classList.add('hidden')
  }

  const closeMenu = () => more.ariaExpanded === 'true' && more.click()

  function watchMenu() {
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closeMenu()
      more.focus()
    })
    walk(menu, '.toolbarButton', ['ArrowUp', 'ArrowDown'])
    // Whoever presses or goes somewhere else is done with it.
    const leave = ({ target, relatedTarget = target }) => relatedTarget && !menu.contains(relatedTarget) && !more.contains(relatedTarget) && closeMenu()
    menu.addEventListener('focusout', leave)
    window.addEventListener('pointerdown', ({ target }) => leave({ target }))
    byId('viewBookmark').addEventListener('click', event => {
      event.preventDefault()
      copyText(event.currentTarget.href)
      toast(words.linkCopied)
    })
  }

  /* ---- The card that finds a word when the file lies inside another page. Otherwise the one of the window does. */

  /** More than this nobody reads. */
  const MOST = 200
  const places = make('div', { id: 'pdf-find-places', role: 'listbox', 'aria-label': words.places })

  function arrangeFind() {
    const options = button('pdf-find-options', words.howExact, () => (options.ariaPressed = String(card.toggleAttribute('options'))))
    card.append(options, button('pdf-find-close', words.close, () => app.findBar.close()), places)
    byId('findHighlightAll').checked = true
    // A press on something in the card does not take the keyboard away from the word.
    card.addEventListener('mousedown', event => event.target.closest('button') && event.preventDefault())
    byId('findInput').addEventListener('keydown', event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      app.findBar.dispatchEvent('again', event.key === 'ArrowUp')
    })
  }

  function listPlaces({ matchesCount: { current = 0, total = 0 } = {} }) {
    const goTo = index => () => {
      pdfReader.goTo(index)
      app.findBar.dispatchEvent('again')
    }
    const found = total > 1 ? JSON.parse(pdfReader.list(MOST)) : []
    places.replaceChildren(...found.map(([before, word, after, page], index) => make('button', { type: 'button', tabindex: '-1', role: 'option', on: { click: goTo(index) } }, make('small', {}, page), before, make('b', {}, word), after)))
    const now = places.children[current - 1]
    now?.setAttribute('aria-selected', 'true')
    now?.scrollIntoView({ block: 'nearest' })
  }

  function watchFind(eventBus) {
    let waiting
    const list = facts => {
      clearTimeout(waiting)
      waiting = setTimeout(listPlaces, 80, facts)
    }
    eventBus.on('updatefindmatchescount', list)
    eventBus.on('updatefindcontrolstate', list)
    eventBus.on('findbarclose', () => paper.focus())
  }

  function openFind() {
    if (isInside) app?.findBar?.toggle()
    // The card that finds words on every page belongs to the window.
    else tellWindow('pdf:find')
  }

  /* ---- The contents at the side: small pages, chapters, attached files, layers */

  const status = byId('viewsManagerStatus')
  const deselect = byId('viewsManagerStatusActionDeselectButton')
  const choose = isOn => {
    list.toggleAttribute('choosing', isOn)
    if (!isOn && !deselect.classList.contains('hidden')) deselect.click()
  }

  function arrangeList() {
    // Everything that this file has stands next to each other instead of behind one button.
    const views = byId('viewsManagerSelectorOptions')
    views.setAttribute('role', 'tablist')
    for (const view of views.children) {
      view.setAttribute('role', 'tab')
      view.tabIndex = 0
    }
    walk(views, '[role="tab"]', ['ArrowLeft', 'ArrowRight'])
    byId('viewsManagerSelectorButton').hidden = true

    // What changes the pages themselves stands under them, and opens only for whoever asks for it.
    const add = byId('viewsManagerAddFileButton')
    add.classList.add('labeled')
    const here = byId('viewsManagerCurrentOutlineButton')
    here.classList.add('labeled')
    const foot = make('footer', { id: 'pdf-pages-foot' }, button('pdf-choose', words.choose, () => choose(true), { hint: words.choosePages, className: 'toolbarButton labeled' }), add, here)
    byId('viewsManagerStatusActionLabelContainer').append(button('pdf-choose-done', words.done, () => choose(false), { className: 'pdf-button' }))
    byId('actionSelector').before(make('p', { id: 'pdf-choose-hint' }, words.chooseHint))
    byId('viewsManagerStatusActionButton').tabIndex = -1
    for (const action of byId('viewsManagerStatusActionOptions').children) action.tabIndex = 0
    byId('viewsManagerContent').after(foot, status)

    const action = byId('viewsManagerStatusAction')
    const isShown = element => !element.classList.contains('hidden')
    new MutationObserver(() => {
      list.toggleAttribute('chosen', isShown(action) && isShown(deselect))
      list.toggleAttribute('done', !isShown(action))
    }).observe(action, { subtree: true, attributeFilter: ['class'] })
  }

  /** Whoever opens the contents with the keyboard is taken there, and back with Escape. */
  function watchList() {
    contents.addEventListener('click', ({ detail }) => {
      if (detail || contents.ariaExpanded !== 'true') return
      const places = list.querySelectorAll('[role="tab"].selected, .thumbnailImageContainer[aria-current="page"]')
      ;[...places].find(place => place.checkVisibility())?.focus()
    })
    list.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.stopPropagation()
      if (list.hasAttribute('choosing')) return choose(false)
      contents.click()
      contents.focus()
    })
    // The arrow in front of a chapter, which unfolds it, hears only the mouse.
    walk(list, '.treeItem > a', ['ArrowUp', 'ArrowDown'])
    list.addEventListener('keydown', event => {
      const which = { ArrowLeft: ':not(.treeItemsHidden)', ArrowRight: '.treeItemsHidden' }[event.key]
      if (!which || !event.target.matches('.treeItem > a')) return
      event.preventDefault()
      event.stopPropagation()
      event.target.parentElement.querySelector(`:scope > .treeItemToggler${which}`)?.click()
    })
    // In a narrow window it lies over the paper (pdf-list.css). Whoever has chosen a place wants to see it.
    const isOver = matchMedia('(width < 720px)')
    const leave = async ({ target }) => {
      if (!isOver.matches || list.matches('[choosing], [chosen]') || !target.closest('#outlinesView a, .thumbnailImageContainer')) return
      // PDF.js hears of it only after this, and keeps some of it for itself.
      await pause(0)
      contents.click()
      paper.focus({ preventScroll: true })
    }
    list.addEventListener('click', leave, true)
  }

  /* ---- Filling in: every tool with a sentence about it, and under the one in use what can be chosen for it */

  const TOOLS = ['editorFreeText', 'editorSignature', 'editorHighlight', 'editorInk', 'editorStamp', 'editorComment']
  const act = name => () => app.eventBus.dispatch('editingaction', { source: work, name })
  const undo = button('pdf-undo', words.undo, act('undo'), { disabled: '' })
  const redo = button('pdf-redo', words.redo, act('redo'), { disabled: '' })
  const advice = make('p', { id: 'pdf-first' }, words.fillFirst)
  const reminder = make('p', { id: 'pdf-keep', hidden: '' }, words.keepIt)
  const work = make('aside', { id: 'pdf-work', hidden: '', 'aria-label': words.fill })

  /** Which tool is in use. 0 is none of them, and with -1 this file cannot be changed. */
  let mode = 0

  function arrangeWork() {
    for (const id of TOOLS) {
      tools.append(byId(id))
      byId(`${id}Button`).append(make('small', {}, words.tools[id]))
    }
    work.append(
      make('header', {}, make('h2', {}, words.fill), undo, redo, button('pdf-work-close', words.close, event => showWork(false, event))),
      make('div', { id: 'pdf-tools' }, advice, tools),
      reminder,
    )
    walk(tools, '.toolbarButtonWithContainer > .toolbarButton', ['ArrowUp', 'ArrowDown'])
    work.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.stopPropagation()
      showWork(false, event)
    })
  }

  function showWork(isOpen, event) {
    if (isOpen === !work.hidden) return
    const hadKeyboard = work.contains(document.activeElement)
    work.hidden = !isOpen
    fill.ariaExpanded = String(isOpen)
    if (isOpen) line.hidden = true
    if (!isOpen && mode > 0) app.eventBus.dispatch('switchannotationeditormode', { source: work, mode: 0 })
    // Only whoever uses the keyboard is taken there and back.
    if (isOpen && event?.detail === 0) tools.querySelector('button')?.focus()
    if (!isOpen && hadKeyboard) fill.focus()
  }

  function watchWork(eventBus) {
    eventBus.on('annotationeditormodechanged', ({ mode: now }) => {
      mode = now
      fill.disabled = now < 0 || tools.classList.contains('hidden')
      // It can also begin on the page, with a press on something that was added before.
      if (now > 0) showWork(true)
      // In a low window what can be chosen for the tool would stay out of sight.
      requestAnimationFrame(() => tools.querySelector('.editorParamsToolbar:not(.hidden)')?.scrollIntoView({ block: 'nearest' }))
    })
    eventBus.on('editingstateschanged', ({ details }) => {
      if ('hasSomethingToUndo' in details) undo.disabled = !details.hasSomethingToUndo
      if ('hasSomethingToRedo' in details) redo.disabled = !details.hasSomethingToRedo
    })
  }

  /* ---- Notes. PDF.js writes one about words that are selected, but where it lists the notes nothing can be selected, and
   * after a new one it shows the tool that marks words. Here words are selected in the list too, and every new note is seen
   * in it. */

  const NOTES = 16

  function watchNotes(eventBus) {
    const note = byId('commentManagerDialog')
    const switchTo = mode => eventBus.dispatch('switchannotationeditormode', { source: work, mode })
    /** What was open when somebody began to write about words that were not marked before. */
    let begun = null
    let isKept = false
    const begin = () => {
      if (begun) return
      const now = (begun = { mode, isReading: work.hidden })
      // Sometimes nothing comes of it, for example when only empty room was selected.
      setTimeout(() => begun === now && !now.isOpen && (begun = null), 1500)
    }
    note.addEventListener('toggle', ({ newState }) => begun && newState === 'open' && (begun.isOpen = true))

    let editors
    eventBus.on('annotationeditoruimanager', ({ uiManager }) => (editors = uiManager))
    paper.addEventListener('pointerup', ({ target }) => {
      if (mode !== NOTES || !target.closest('.textLayer')) return
      // A press beside a note that is open closes it.
      if (getSelection().isCollapsed) return editors.unselectAll()
      begin()
      eventBus.on('annotationeditormodechanged', act('commentSelection'), { once: true })
      switchTo(0)
    })
    paper.addEventListener('click', ({ target }) => target.matches('.textLayer .commentButton') && begin(), true)
    eventBus.on('editingaction', ({ name }) => name === 'commentSelection' && begin())

    byId('commentManagerSaveButton').addEventListener('click', () => (isKept = true), true)
    note.addEventListener('close', () => {
      const wasKept = isKept
      isKept = false
      // A note that was there before was only changed.
      if (!begun) return
      const { mode: before, isReading } = begun
      // The words were marked for the note. Without it they are as they were.
      if (!wasKept) act('undo')()
      if (wasKept || before === NOTES) switchTo(NOTES)
      else if (isReading) showWork(false)
      begun = null
    })
  }

  /* ---- The paper */

  /** PDF.js puts what one goes to, a page or a chapter, at the very edge of the room. It asks each page where it begins, and
   * hears of a place a little before that. So there is always some air under the bar. */
  function leaveAir() {
    const air = () => (paper.classList.contains('pdfPresentationMode') ? 0 : paper.dataset.size === 'page-fit' ? 2 : 10)
    for (const edge of ['clientTop', 'clientLeft']) {
      const { get } = Object.getOwnPropertyDescriptor(Element.prototype, edge)
      Object.defineProperty(Element.prototype, edge, {
        configurable: true,
        get() {
          return get.call(this) - (this.classList.contains('page') ? air() : 0)
        },
      })
    }
  }

  /** The small bar under selected words, or under something that was added, hangs at the right end. Near the left or the lower
   * edge of a page it would be cut off, because it belongs to the page. */
  function keepInSight() {
    requestAnimationFrame(() => {
      const start = paper.getBoundingClientRect().left - paper.scrollLeft
      for (const offer of paper.querySelectorAll('.editToolbar:not(.hidden)')) {
        offer.style.translate = ''
        const { left, bottom } = offer.getBoundingClientRect()
        const layer = offer.closest('[data-main-rotation]')
        const page = layer.getBoundingClientRect()
        // Something that was added stays free. Of words the last ones are covered.
        const end = offer.parentElement.matches('.textLayer') ? page.bottom : offer.parentElement.getBoundingClientRect().top
        const way = new DOMPoint(Math.max(0, Math.max(start, page.left) + 8 - left), bottom > page.bottom ? end - 6 - bottom : 0)
        // On a page that is turned, left and down are other directions.
        const { x, y } = new DOMMatrix().rotate(-layer.dataset.mainRotation).transformPoint(way)
        offer.style.translate = `${x}px ${y}px`
      }
    })
  }

  /** Under words that were just selected PDF.js offers to mark them. What most people want is to have them somewhere else. */
  function offerToCopy(offer) {
    const choices = offer.firstElementChild
    if (!choices.querySelector('.copyButton')) {
      const copy = () => {
        document.execCommand('copy')
        toast(words.copied)
      }
      choices.prepend(make('button', { type: 'button', className: 'basic copyButton', on: { click: copy } }, make('span', {}, words.copy)))
      // The rarest comes last.
      choices.append(...choices.querySelectorAll('.commentButton'))
    }
    offer.classList.toggle('small', offer.parentElement.clientWidth < offer.offsetWidth + 24)
    keepInSight()
  }

  /* ---- The small windows: a picture and a title above what PDF.js asks or tells */

  const FIRST = {
    documentPropertiesDialog: '#documentPropertiesClose',
    newAltTextDialog: 'textarea',
    addSignatureDialog: '#addSignatureTypeInput',
    editSignatureDescriptionDialog: 'input',
  }

  const head = (picture, title, id = '') => make('header', { className: 'pdf-head' }, make('span', { className: 'pdf-tile', 'data-picture': picture }), make('h2', { ...(id && { id }) }, title))

  function arrangeWindows() {
    for (const [id, picture, title] of [
      ['passwordDialog', 'lock', words.locked],
      ['documentPropertiesDialog', 'file-text', words.about],
    ]) {
      byId(id).prepend(head(picture, title, `${id}-title`))
      byId(id).setAttribute('aria-labelledby', `${id}-title`)
    }
    const row = field => byId(field).parentElement
    const technical = make('details', {}, make('summary', {}, words.technical), ...['creatorField', 'producerField', 'versionField', 'linearizedField', 'keywordsField'].map(row))
    byId('documentPropertiesDialog').querySelector('.buttonRow').before(technical)

    // The keyboard goes to what one came for, and not to the title.
    for (const title of document.querySelectorAll('dialog [role="sectionhead"]')) title.removeAttribute('tabindex')
    for (const [id, first] of Object.entries(FIRST)) {
      byId(id).addEventListener('toggle', ({ target, newState }) => newState === 'open' && target.querySelector(first).focus())
    }
    byId('addSignatureTypeButton').addEventListener('click', async ({ detail }) => {
      // PDF.js shows the field only after this.
      await pause(0)
      if (detail) byId('addSignatureTypeInput').focus()
    })
    // Enter in a field of one line means yes.
    for (const dialog of document.querySelectorAll('dialog')) {
      dialog.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !event.target.matches('[type="text"]')) return
        // Otherwise the button that gets the keyboard back is pressed too.
        event.preventDefault()
        dialog.querySelector('.primaryButton:enabled')?.click()
      })
    }
  }

  /* ---- What the page itself says: a line at its bottom, or a card in the middle when there is nothing else to show */

  let timer
  let shownFor = 0
  const stay = () => clearTimeout(timer)
  const closeLine = () => (line.hidden = true)
  const closeSoon = () => {
    stay()
    timer = setTimeout(closeLine, shownFor)
  }
  // Whoever reads slowly points at it, or goes to its button with the keyboard, and it stays.
  const line = make('div', { id: 'pdf-toast', role: 'status', hidden: '', on: { mouseenter: stay, focusin: stay, mouseleave: closeSoon, focusout: closeSoon } })
  const message = make('div', { id: 'pdf-message', role: 'alert', hidden: '' })

  function toast(text, { picture = 'circle-check', action: [label, press] = [], time = 6000 } = {}) {
    const choice = label && make('button', { type: 'button', className: 'pdf-button', on: { click: event => (closeLine(), press(event)) } }, label)
    line.dataset.picture = picture
    line.replaceChildren(...[make('span', {}, text), choice, button('', words.close, closeLine, { className: 'toolbarButton pdf-close' })].filter(Boolean))
    line.hidden = false
    shownFor = time
    closeSoon()
  }

  function explain({ title, hint }, picture, { reason, isWhole = true } = {}) {
    const again = make('button', { type: 'button', className: 'pdf-button primary', on: { click: () => location.reload() } }, words.again)
    const keep = isWhole && make('button', { type: 'button', className: 'pdf-button', on: { click: () => save.click() } }, words.keepAnyway)
    message.replaceChildren(head(picture, title), make('p', {}, hint), make('div', { className: 'pdf-buttons' }, keep, again), reason ? make('details', {}, make('summary', {}, words.details), make('code', {}, reason)) : '')
    message.hidden = false
    again.focus()
  }

  /* ---- Everything in its place, before PDF.js starts */

  work.append(tools)
  toolbar.after(list, work)
  paper.after(message, line, byId('editorUndoBar'))
  arrangeBar()
  arrangeMenu()
  if (isInside) arrangeFind()
  arrangeList()
  arrangeWork()
  arrangeWindows()
  takeDoublePresses()
  leaveAir()
  bar.setAttribute('waiting', '')
  sayFirst()
  keepSaying()
  showName(lastPart())
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(bar)
  document.fonts.ready.then(fit)

  /* ---- What the file is called */

  /** The end of the address. An address that holds the file itself has none. */
  function lastPart() {
    try {
      return /^(https?|file):$/.test(location.protocol) ? decodeURIComponent(location.pathname.split('/').at(-1)) : ''
    } catch {
      return ''
    }
  }

  function showName(whole) {
    name.textContent = whole.replace(/\.pdf$/i, '')
    name.title = whole
  }

  /** When an address does not say what the file is called, PDF.js calls it "document.pdf", also in the downloads. What its
   * writer called it, or the end of the address, says more. */
  function nameBetter(eventBus) {
    const given = () => app._contentDispositionFilename || pdfjsLib.getPdfFilenameFromUrl(app.url, '')
    const better = () => `${((app.documentInfo && app._docTitle)?.trim() || lastPart() || words.nameless).replace(/\.pdf$/i, '')}.pdf`
    Object.defineProperty(app, '_docFilename', { get: () => given() || better() })
    eventBus.on('metadataloaded', () => {
      showName(app._docFilename)
      // In the list of open pages PDF.js would show a long number for some of them.
      if (!given()) app.setTitle(app._docFilename)
    })
  }

  /* ---- Together with PDF.js */

  let app

  /** What was in the file when somebody began to save it, until it is on its way. Something can be added meanwhile. */
  let begunWith = null

  /** The button that saves is the one to press as soon as there is something to lose. PDF.js only knows whether something was
   * put into the file at all. It does not know whether that was saved, and also counts what nobody touched. */
  function watchChanges(eventBus) {
    /** One more when pages of another file were added, because PDF.js makes a new file of both. */
    let files = 0
    /** What the fields of the file held when it came. */
    let came = new Map()
    /** Which page stands where, and all that is different from what came. After any change it is something else. */
    const now = () => {
      if (!app.pdfDocument) return ''
      const { annotationStorage, pagesMapper } = app.pdfDocument
      const pages = Array.from({ length: pagesMapper.pagesNumber }, (_, index) => pagesMapper.getPageId(index + 1))
      const changed = [...annotationStorage].map(([id, value]) => [id, describe(id, value)]).filter(([, value]) => value)
      return JSON.stringify([files, pages, changed], (key, value) => (key === 'page' ? undefined : value))
    }
    // PDF.js also keeps the notes of others as soon as it lists them, and of a group of round choices those that are not chosen.
    const describe = (id, value) => {
      // Its page was deleted.
      if (value.pageIndex < 0) return null
      if (!value.serialize) return value.value !== undefined && value.value === came.get(id) ? null : value
      try {
        return value.serialize()
      } catch {
        // A signature that is still being made cannot be described yet.
        return null
      }
    }
    /** The same for what is safe: the file as it came, then what lies on the disk. And for every file on its way there, by its address. */
    let saved = null
    const onTheWay = new Map()
    // What a script inside the file writes before anybody has touched anything is nobody's loss.
    for (const type of ['pointerdown', 'keydown', 'input', 'drop']) window.addEventListener(type, () => files && (saved ??= now()), true)
    // Words that are just being written count too, and lines that are being drawn. PDF.js hears of them once they are finished.
    const isWriting = () => Boolean(paper.querySelector('.freeTextEditor .internal[contenteditable="true"]')?.textContent.trim())
    const isDrawing = () => byId('viewer').classList.contains('noUserSelect')
    app._hasChanges = () => isWriting() || isDrawing() || (saved !== null && saved !== now())

    const show = () => {
      const isUnsaved = app._hasChanges()
      if (isUnsaved === !reminder.hidden) return
      save.classList.toggle('primary', isUnsaved)
      reminder.hidden = !isUnsaved
      app.setTitle()
    }
    let waiting
    const soon = () => {
      clearTimeout(waiting)
      waiting = setTimeout(show, 50)
    }
    eventBus.on('documentinit', async () => {
      const { pdfDocument } = app
      const { annotationStorage: storage } = pdfDocument
      files++
      // It only tells of the first change.
      for (const name of ['setValue', 'remove']) {
        const theirs = storage[name].bind(storage)
        storage[name] = (...what) => {
          theirs(...what)
          soon()
        }
      }
      came = new Map((await fieldsOf(pdfDocument)).map(({ id, value, exportValues: chosen }) => [id, chosen === undefined ? value : value === chosen]))
      show()
    })
    eventBus.on('pagesedited', soon)
    // Something that was there before is moved or changed without a word from PDF.js.
    for (const type of ['pointerup', 'keyup', 'change']) window.addEventListener(type, soon, true)

    const { downloadManager } = app
    if (!downloadManager) return
    eventBus.on('download', () => {
      begunWith ??= now()
      tellWindow('pdf:saving')
    })
    const send = downloadManager._triggerDownload.bind(downloadManager)
    downloadManager._triggerDownload = (address, ...more) => {
      onTheWay.set(address, begunWith)
      begunWith = null
      send(address, ...more)
    }
    // Where the additions cannot be put into the file, PDF.js hands out the file without them and says nothing.
    const handOut = app.download.bind(app)
    app.download = () => {
      if (app._saveInProgress) {
        begunWith = null
        toast(words.savedWithout, { picture: 'triangle-alert', time: 20_000 })
      }
      return handOut()
    }
    // It does not come when somebody changed their mind about the place, or when the disk is full.
    document.addEventListener('pdf:saved', ({ detail: address }) => {
      saved = onTheWay.get(address) ?? saved
      show()
    })
  }

  /** A file that is made of other pages is not always possible. PDF.js tells that only to whoever builds it. */
  function watchPages(eventBus) {
    const waiting = byId('viewsManagerStatusWaiting')
    eventBus.on('documentinit', () => {
      const { pdfDocument } = app
      const theirs = pdfDocument.extractPages.bind(pdfDocument)
      pdfDocument.extractPages = async pages => {
        const file = await theirs(pages).catch(() => null)
        if (file) return file
        const isAdding = !waiting.classList.contains('hidden')
        if (isAdding) byId('viewsManagerStatusWaitingCloseButton').click()
        else begunWith = null
        toast(isAdding ? words.notAdded : words.notSaved, { picture: 'triangle-alert' })
        return null
      }
    })
    // Whoever has done something with the chosen pages is through with choosing.
    for (const event of ['pagesedited', 'saveextractedpages']) eventBus.on(event, () => list.removeAttribute('choosing'))
  }

  /* ---- Writing on the paper. A form looks like any other page until somebody says that one can write in it. */

  const FIELD = '.annotationLayer section :is(input, textarea, select):not([disabled])'
  const fieldsOf = async file => Object.values((await file.getFieldObjects()) ?? {}).flat()
  /** The page with the first field, or 0 when there is none. */
  let firstField = 0
  let isNew = true

  async function lookForFields() {
    const { pdfDocument } = app
    const fields = await fieldsOf(pdfDocument)
    if (pdfDocument !== app.pdfDocument) return
    const open = fields.filter(({ type, editable, hidden }) => editable && !hidden && /^(text|checkbox|radiobutton|combobox|listbox)$/.test(type))
    firstField = open.length ? Math.min(...open.map(({ page }) => page)) + 1 : 0
    advice.textContent = firstField ? words.fillFields : words.fillFirst
    // Not once more when pages of another file were added.
    if (isNew && firstField && work.hidden) offerToWrite()
    isNew = false
  }

  async function goToFirstField() {
    app.page = firstField
    const place = () => app.pdfViewer.getPageView(firstField - 1).div.querySelector(FIELD)
    for (let tries = 0; !place() && tries < 40; tries++) await pause(100)
    place()?.focus()
  }

  function offerToWrite() {
    if (firstField) toast(words.canFill, { picture: 'file-pen-line', action: [words.firstField, goToFirstField], time: 20_000 })
    else if (!fill.disabled) toast(words.canWrite, { picture: 'file-pen-line', action: [words.fill, event => showWork(true, event)] })
  }

  /** Letters that are typed beside the fields. PDF.js would turn the paper at an "r" and go to another page at an "n". */
  function catchLetters() {
    const catchOne = event => {
      const { key, ctrlKey, altKey, metaKey, target } = event
      if (!/^[\p{L}\p{N}]$/u.test(key) || ctrlKey || altKey || metaKey || app.pdfViewer.isInPresentationMode) return
      if (target.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      event.stopPropagation()
      if (work.hidden) offerToWrite()
    }
    window.addEventListener('keydown', catchOne, true)
    paper.addEventListener('focusin', ({ target }) => target.matches(FIELD) && line.dataset.picture === 'file-pen-line' && closeLine())
  }

  function connect() {
    const { eventBus } = app
    answerInOurWords(app)
    nameBetter(eventBus)

    eventBus.on('scalechanging', ({ scale, presetValue }) => {
      size.textContent = `${Math.round(scale * 100)}%`
      paper.dataset.size = presetValue ?? ''
      keepInSight()
    })
    // It also comes back when something is chosen again, and moves with it.
    for (const type of ['pointerup', 'keyup']) paper.addEventListener(type, keepInSight)
    new MutationObserver(changes => changes.some(({ target }) => target.matches('.editToolbar')) && keepInSight()).observe(paper, { subtree: true, attributeFilter: ['class'] })
    eventBus.on('pagesinit', () => bar.removeAttribute('waiting'))
    for (const event of ['pagesinit', 'pagesedited', 'metadataloaded']) eventBus.on(event, () => requestAnimationFrame(fit))
    for (const [event, view] of Object.entries({ outlineloaded: 'outlinesViewMenu', attachmentsloaded: 'attachmentsViewMenu', layersloaded: 'layersViewMenu' })) {
      eventBus.on(event, () => byId(view).toggleAttribute('known', !byId(view).disabled))
    }

    watchWork(eventBus)
    watchNotes(eventBus)
    watchChanges(eventBus)
    mendPages(app)
    watchPages(eventBus)
    if (isInside) watchFind(eventBus)
    catchLetters()
    eventBus.on('documentinit', lookForFields)
    // PDF.js says this way that a file cannot be printed yet, because it is still coming in, and prints an empty sheet.
    window.alert = text => toast(text, { picture: 'printer' })
    const printNow = event => {
      if (app.pdfViewer.pageViewsReady) return
      event.stopImmediatePropagation()
      window.alert(sentences['printing-not-ready'])
    }
    byId('printButton').addEventListener('click', printNow, true)

    eventBus.on('documenterror', ({ reason }) => {
      // Nothing on the bar is of any use now, except the name.
      bar.setAttribute('broken', '')
      if (/password/i.test(reason)) explain(words.stillLocked, 'lock')
      // A number says why the connection broke off. Nobody can do anything with it.
      else if (typeof reason === 'number') explain(words.brokenOff, 'file-x', { isWhole: false })
      else explain(words.damaged, 'file-x', { reason })
    })

    // PDF.js measures the paper again only when the whole window changes, not when something opens beside it.
    new ResizeObserver(() => byId('outerContainer').classList.contains('viewsManagerResizing') || eventBus.dispatch('resize', { source: app.viewsManager })).observe(paper, { box: 'border-box' })
  }

  document.addEventListener('DOMContentLoaded', async () => {
    app = window.PDFViewerApplication
    await app.initializedPromise
    connect()
    watchMenu()
    watchList()
  })
}
