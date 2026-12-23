'use strict'

/* The page in which a PDF file opens. PDF.js does the work: it reads, draws, searches and prints the file, and finds
 * its elements by their names. This script puts the same elements into our order, gives them our words, and adds what
 * was missing: large tools with a sentence each, a hint when a file can be filled in, a message when it does not open.
 *
 * It is no module, because this page refuses one from here, and it runs before PDF.js looks for its elements. */

{
  // The language of the browser. What pages are told can be another one (navigator.language).
  const { own: words, buttons, sentences } = PDF_WORDS[document.documentElement.lang.startsWith('el') ? 'el' : 'en']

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

  const button = (id, word, click, { hint = word, className = 'toolbarButton', ...more } = {}) =>
    make('button', { type: 'button', ...(id && { id }), className, title: hint, on: { click }, ...more }, make('span', {}, word))

  /* ---- Our words. PDF.js gives an element the name of a sentence, at the start and while it works. What stands in our
   * list is said here, and the name goes away, so that Fluent does not say it once more in Firefox's words. */

  const BUTTON_WORD = /-label1?$/
  const said = new WeakMap()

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
    const name = element.dataset.l10nId?.replace('pdfjs-', '') ?? said.get(element)
    const found = name && wordsFor(name, element)
    if (found === undefined) return
    said.set(element, name)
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

  function keepSaying() {
    new MutationObserver(changes => {
      for (const { type, target, attributeName, addedNodes } of changes) {
        if (type === 'childList' && target.matches('dialog .row > p')) target.parentElement.hidden = target.textContent === '-'
        if (type === 'childList') for (const node of addedNodes) node.nodeType === Node.ELEMENT_NODE && (sayAll(node), node.matches('.textLayer > .editToolbar') && offerToCopy(node))
        else if (target.hasAttribute('data-l10n-id') || (attributeName === 'data-l10n-args' && said.has(target))) say(target)
      }
    }).observe(document.body, { subtree: true, childList: true, attributeFilter: ['data-l10n-id', 'data-l10n-args'] })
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

  const name = make('strong', { id: 'pdf-name' })
  const size = make('output', { id: 'pdf-size-now' })
  const find = button('pdf-find', words.find, openFind)
  const fill = button('pdf-fill', words.fill, event => showWork(work.hidden, event), { hint: words.fillHint, 'aria-expanded': 'false', 'aria-controls': 'pdf-work', disabled: '' })

  function arrangeBar() {
    const page = make('div', { id: 'pdf-page' }, byId('previous'), byId('next'), make('label', { for: 'pageNumber' }, words.page), byId('pageNumber').parentElement, byId('numPages'))
    const sizes = byId('scaleSelectContainer')
    sizes.append(size)
    const steps = make('div', { id: 'pdf-size' }, byId('zoomOutButton'), sizes, byId('zoomInButton'))
    const print = byId('printButton')
    const save = byId('downloadButton')
    // PDF.js wants to find these too, although nobody sees them any more.
    toolbar.append(card, menu, make('div', { hidden: '' }, byId('viewFindButton'), byId('secondaryPrint'), byId('secondaryDownload')))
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

  /** What gives way when the bar gets narrow, in this order. The size and the search are then found behind "More". */
  const GIVES_WAY = ['name', 'arrows', 'page-word', 'words', 'size', 'find', 'count', 'page']

  function fit() {
    const without = new Set()
    const fits = () => {
      menu.dataset.without = bar.dataset.without = [...without].join(' ')
      return bar.scrollWidth <= bar.clientWidth
    }
    for (const part of GIVES_WAY) if (!fits()) without.add(part)
    // The last one may have made room for some of the smaller ones before it.
    for (const part of [...without].reverse()) {
      without.delete(part)
      if (!fits()) without.add(part)
    }
    fits()
  }

  /* ---- Behind "More": how the pages are shown, and what is needed less often */

  function arrangeMenu() {
    const inside = byId('secondaryToolbarButtonContainer')
    const scrolling = byId('scrollModeButtons')
    scrolling.prepend(byId('scrollVertical'))
    const part = (title, ...lines) => make('section', {}, title && make('h3', {}, title), ...lines)
    const step = (id, sign) => button(`pdf-${id}`, buttons[sign][0], () => byId(id).click())
    inside.replaceChildren(
      part('', make('div', { id: 'pdf-size-line' }, make('span', {}, words.size), step('zoomOutButton', 'zoom-out-button'), make('output'), step('zoomInButton', 'zoom-in-button')), button('pdf-find-line', words.find, () => (closeMenu(), openFind()), { className: 'toolbarButton labeled' })),
      part(words.layout, scrolling),
      part(words.together, byId('spreadModeButtons')),
      part('', make('div', { className: 'pdf-pairs' }, byId('pageRotateCcw'), byId('pageRotateCw'), byId('firstPage'), byId('lastPage'))),
      part(words.mouse, byId('cursorToolButtons')),
      part('', byId('presentationMode'), byId('viewBookmark'), byId('imageAltTextSettings'), byId('documentProperties')),
    )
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
    byId('viewBookmark').addEventListener('click', async event => {
      event.preventDefault()
      await navigator.clipboard.writeText(event.currentTarget.href)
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

  let mode = 0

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
      if (!begun) return
      const { mode: before, isReading } = begun
      // The words were marked for the note. Without it they are as they were.
      if (!isKept) act('undo')()
      if (isKept || before === NOTES) switchTo(NOTES)
      else if (isReading) showWork(false)
      begun = null
      isKept = false
    })
  }

  /* ---- The paper. PDF.js puts what one goes to, a page or a chapter, at the very edge of the room. It asks each page where
   * it begins, and hears of a place a little before that. So there is always some air under the bar. */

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

  /* ---- The small windows: a picture and a title above what PDF.js asks or tells */

  const FIRST = {
    documentPropertiesDialog: '#documentPropertiesClose',
    newAltTextDialog: 'textarea',
    addSignatureDialog: '#addSignatureTypeInput',
    editSignatureDescriptionDialog: 'input',
  }

  const head = (picture, title) => make('header', { className: 'pdf-head' }, make('span', { className: 'pdf-tile', 'data-picture': picture }), make('h2', {}, title))

  function arrangeWindows() {
    byId('passwordDialog').prepend(head('lock', words.locked))
    const about = byId('documentPropertiesDialog')
    const row = field => byId(field).parentElement
    const technical = make('details', {}, make('summary', {}, words.technical), ...['creatorField', 'producerField', 'versionField', 'linearizedField', 'keywordsField'].map(row))
    about.querySelector('.buttonRow').before(technical)
    about.prepend(head('file-text', words.about))

    // The keyboard goes to what one came for, and not to the title.
    for (const title of document.querySelectorAll('dialog [role="sectionhead"]')) title.removeAttribute('tabindex')
    for (const [id, first] of Object.entries(FIRST)) {
      byId(id).addEventListener('toggle', ({ target, newState }) => newState === 'open' && target.querySelector(first).focus())
    }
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

  const line = make('div', { id: 'pdf-toast', role: 'status', hidden: '' })
  const message = make('div', { id: 'pdf-message', role: 'alert', hidden: '' })
  let timer

  function toast(text, { picture = 'circle-check', action, stays = false } = {}) {
    clearTimeout(timer)
    const close = () => (line.hidden = true)
    line.dataset.picture = picture
    line.replaceChildren(...[make('span', {}, text), action && make('button', { type: 'button', className: 'pdf-button', on: { click: () => (close(), action[1]()) } }, action[0]), button('', words.close, close, { className: 'toolbarButton pdf-close' })].filter(Boolean))
    line.hidden = false
    if (!stays) timer = setTimeout(close, 6000)
  }

  function explain({ title, hint }, picture, { reason, isWhole = true } = {}) {
    const again = make('button', { type: 'button', className: 'pdf-button primary', on: { click: () => location.reload() } }, words.again)
    const keep = isWhole && make('button', { type: 'button', className: 'pdf-button', on: { click: () => byId('downloadButton').click() } }, words.keepAnyway)
    message.replaceChildren(head(picture, title), make('p', {}, hint), make('div', { className: 'pdf-buttons' }, keep, again), reason ? make('details', {}, make('summary', {}, words.details), make('code', {}, reason)) : '')
    message.hidden = false
    again.focus()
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
    // It hangs at the end of the words and would be cut off at the edge of the paper.
    const edge = offer.parentElement.getBoundingClientRect()
    offer.classList.toggle('small', edge.width < offer.offsetWidth + 24)
    const missing = edge.left + 12 - offer.getBoundingClientRect().left
    if (missing > 0) offer.style.insetInlineEnd = `calc(${offer.style.insetInlineEnd} - ${missing}px)`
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
  leaveAir()
  arrangeWindows()
  bar.setAttribute('waiting', '')
  sayFirst()
  keepSaying()
  name.textContent = nameOf(location.pathname)
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(bar)
  document.fonts.ready.then(fit)

  function nameOf(path) {
    try {
      return decodeURIComponent(path.split('/').at(-1)).replace(/\.pdf$/i, '')
    } catch {
      return ''
    }
  }

  /* ---- Together with PDF.js */

  let app

  /** What this page cannot do on its own (actors/PdfChild.sys.mjs). */
  const tellWindow = name => document.dispatchEvent(new CustomEvent(name, { bubbles: true }))

  function openFind() {
    if (isInside) app?.findBar?.toggle()
    // The card that finds words on every page belongs to the window.
    else tellWindow('pdf:find')
  }

  /** What PDF.js asks for by name instead of writing it on an element. */
  let failed = ''
  function answerInOurWords({ l10n }) {
    const theirs = l10n.get.bind(l10n)
    l10n.get = async (id, facts, other) => {
      if (String(id).endsWith('-error')) failed = id
      const found = sentences[String(id).replace('pdfjs-', '')]
      if (found === undefined) return theirs(id, facts, other)
      return typeof found === 'function' ? found(facts) : found
    }
  }

  /** The button that saves is the one to press as soon as there is something to lose. */
  function watchChanges(eventBus) {
    // PDF.js knows whether the file is different from what was opened, but not that it was saved since then. It would ask
    // before one leaves it, although nothing can be lost.
    const isDifferent = app._hasChanges.bind(app)
    let isSaved = false
    let isSaving = false
    app._hasChanges = () => !isSaved && isDifferent()

    const show = () => {
      byId('downloadButton').classList.toggle('primary', app._hasChanges())
      reminder.hidden = !app._hasChanges()
      app.setTitle()
    }
    const change = () => {
      isSaved = isSaving = false
      show()
    }
    eventBus.on('documentinit', () => {
      const { annotationStorage } = app.pdfDocument
      annotationStorage.onSetModified = change
      // Also when the last thing that somebody added is taken away again.
      annotationStorage.onResetModified = show
      change()
    })
    // The others only prepare a change or tidy up after it.
    eventBus.on('pagesedited', ({ type }) => /copy|clean/i.test(type) || change())
    // Whoever has done something with the chosen pages is through with choosing.
    for (const event of ['pagesedited', 'saveextractedpages']) eventBus.on(event, () => list.removeAttribute('choosing'))

    eventBus.on('download', () => {
      isSaving = true
      tellWindow('pdf:saving')
    })
    document.addEventListener('pdf:saved', () => {
      // Something may have been added in the meantime.
      isSaved = isSaving
      show()
    })
  }

  /** A form looks like any other page until somebody says that one can write in it. */
  async function offerToFill() {
    const { pdfDocument } = app
    const fields = Object.values((await pdfDocument.getFieldObjects()) ?? {}).flat()
    const open = fields.filter(({ type, editable }) => editable && /^(text|checkbox|radiobutton|combobox|listbox)$/.test(type))
    if (!open.length || pdfDocument !== app.pdfDocument) return
    const first = Math.min(...open.map(({ page }) => page)) + 1
    const FIELD = '.annotationLayer section :is(input, textarea, select):not([disabled])'
    const go = async () => {
      app.page = first
      const place = () => app.pdfViewer.getPageView(first - 1).div.querySelector(FIELD)
      for (let tries = 0; !place() && tries < 40; tries++) await pause(100)
      place()?.focus()
    }
    const offer = () => toast(words.canFill, { picture: 'file-pen-line', action: [words.firstField, go], stays: true })
    advice.textContent = words.fillFields
    if (work.hidden) offer()
    paper.addEventListener('focusin', ({ target }) => target.matches(FIELD) && line.dataset.picture === 'file-pen-line' && (line.hidden = true))

    // Somebody writes, but beside the fields. PDF.js would turn the page at an "r" and leave it at an "n".
    const isLost = ({ key, ctrlKey, altKey, metaKey, target }) => key.length === 1 && key !== ' ' && !ctrlKey && !altKey && !metaKey && !target.closest('input, textarea, select, [contenteditable="true"], dialog')
    const remind = event => {
      if (!isLost(event) || pdfDocument !== app.pdfDocument) return
      event.stopPropagation()
      offer()
    }
    window.addEventListener('keydown', remind, true)
  }

  /* ---- What the window asks (actors/PageChild.sys.mjs). Only the pages in sight are really there, so nobody else can answer. */

  const AROUND = 70
  /** So many pages are read aloud in one go. That is more than an hour. */
  const FAR = 50

  window.pdfReader = {
    /** Every place of the word that was searched, with what is written around it. */
    list(most) {
      const { findController: search, pagesCount } = app
      const found = []
      for (let page = 0; page < pagesCount && found.length < most; page++) {
        const text = search._pageContents[page]
        if (!search.pageMatches?.[page]?.length) continue
        for (const { index, length } of search.match(search._normalizedQuery, text, page)) {
          const before = text.slice(Math.max(0, index - AROUND), index).replace(index > AROUND ? /^\S*\s+/ : '', '')
          const after = text.slice(index + length, index + length + AROUND).replace(text.length > index + length + AROUND ? /\s\S*$/ : '', '')
          // PDF.js takes the accents off the letters to compare them.
          found.push([...[before, text.slice(index, index + length), after].map(piece => piece.normalize('NFC').replace(/\s+/g, ' ')), `${words.page} ${page + 1}`])
        }
      }
      return JSON.stringify(found.slice(0, most))
    },
    /** Puts the start of the next search right before this place. */
    goTo(index) {
      const { findController: search } = app
      let page = 0
      while (page < app.pagesCount && index >= (search.pageMatches[page]?.length ?? 0)) index -= search.pageMatches[page++]?.length ?? 0
      Object.assign(search._offset, { pageIdx: page, matchIdx: index - 1, wrapped: false })
      // Otherwise it would begin again at the page that is in sight.
      Object.assign(search._selected, { pageIdx: app.page - 1, matchIdx: -1 })
      app.eventBus.dispatch('updatetextlayermatches', { source: search, pageIndex: -1 })
    },
    /** Where the place that is lit now lies on this page. It is lit only once its page is drawn. */
    async chosen() {
      const lit = () => paper.querySelector('.textLayer .highlight.selected')
      for (let tries = 0; !lit() && tries < 20; tries++) await pause(100)
      if (!lit()) return 'null'
      const { left, top, width, height } = lit().getBoundingClientRect()
      return JSON.stringify({ left, top, width, height })
    },
    /** What is written from the page in sight on, in pieces that belong together, for the voice that reads aloud. */
    async words() {
      const parts = []
      for (let number = app.page; number <= Math.min(app.pagesCount, app.page + FAR); number++) {
        const { items } = await (await app.pdfDocument.getPage(number)).getTextContent()
        let part = ''
        let last
        for (const { str, hasEOL, height, transform } of items) {
          // Something new begins where the step is larger than from one line to the next, unless a sentence goes on there.
          const step = height && last ? Math.abs(last.bottom - transform[5]) / Math.min(height, last.height) : 0
          if (step > 1.8 && (step > 3 || /[.:;!?]\s*$/.test(part) || !/^\p{Ll}/u.test(str))) {
            parts.push(part)
            part = ''
          }
          if (height) last = { bottom: transform[5], height }
          part += hasEOL ? str.replace(/([-‐])?$/, (_, hyphen) => (hyphen ? '' : ' ')) : str
        }
        parts.push(part)
      }
      return JSON.stringify({ parts: parts.map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean), lang: app.documentInfo?.Language ?? '' })
    },
  }

  function connect() {
    const { eventBus } = app
    answerInOurWords(app)

    eventBus.on('scalechanging', ({ scale }) => {
      const now = `${Math.round(scale * 100)}%`
      for (const output of [size, byId('pdf-size-line').querySelector('output')]) output.textContent = now
    })
    eventBus.on('pagesinit', () => bar.removeAttribute('waiting'))
    for (const event of ['pagesinit', 'pagesedited', 'metadataloaded']) eventBus.on(event, () => requestAnimationFrame(fit))
    eventBus.on('metadataloaded', () => {
      name.textContent = nameOf(app._docFilename.replaceAll('/', '')) || name.textContent
      name.title = app._docFilename
    })

    for (const [event, view] of Object.entries({ outlineloaded: 'outlinesViewMenu', attachmentsloaded: 'attachmentsViewMenu', layersloaded: 'layersViewMenu' })) {
      eventBus.on(event, () => byId(view).toggleAttribute('known', !byId(view).disabled))
    }
    eventBus.on('scalechanging', ({ presetValue }) => (paper.dataset.size = presetValue ?? ''))

    eventBus.on('annotationeditormodechanged', ({ mode: now }) => {
      mode = now
      fill.disabled = now < 0 || tools.classList.contains('hidden')
      // It can also begin on the page, with a press on something that was added before.
      if (now > 0) showWork(true)
    })
    eventBus.on('editingstateschanged', ({ details }) => {
      if ('hasSomethingToUndo' in details) undo.disabled = !details.hasSomethingToUndo
      if ('hasSomethingToRedo' in details) redo.disabled = !details.hasSomethingToRedo
    })
    watchChanges(eventBus)
    watchNotes(eventBus)
    if (isInside) {
      let waiting
      const list = facts => {
        clearTimeout(waiting)
        waiting = setTimeout(listPlaces, 80, facts)
      }
      eventBus.on('updatefindmatchescount', list)
      eventBus.on('updatefindcontrolstate', list)
      eventBus.on('findbarclose', () => paper.focus())
    }

    let isLocked = false
    byId('passwordDialog').addEventListener('close', () => (isLocked = true))
    eventBus.on('documenterror', ({ reason }) => {
      // Nothing on the bar is of any use now, except the name.
      bar.setAttribute('broken', '')
      if (isLocked) explain(words.stillLocked, 'lock')
      // A number says why the connection broke off. Nobody can do anything with it.
      else if (typeof reason === 'number') explain(words.brokenOff, 'file-x', { isWhole: false })
      else if (failed === 'pdfjs-missing-file-error') explain(words.missing, 'file-x', { reason, isWhole: false })
      else explain(words.damaged, 'file-x', { reason })
    })
    eventBus.on('documentinit', offerToFill)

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
