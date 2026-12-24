'use strict'

/* What PDF.js itself loses when the pages of a file are moved, copied, deleted or joined with others: what was typed into the
 * fields, on which page a signature stands, and pages that somebody took back. It says nothing about it, and most of it shows
 * only when the saved file is opened again.
 *
 * With every new version try without this file: tests/pdf.test.mjs shows what is still needed. */

/** The numbers of the chosen pages, on the plan for a file that is made of them alone. */
const CHOSEN = Symbol('chosen pages')

function mendPages(app) {
  const { eventBus, pdfViewer, findController } = app
  const pagesNow = () => Array.from({ length: pdfViewer.pagesCount }, (_, at) => pdfViewer.getPageView(at))

  /* ---- While somebody works with the pages */

  /** The number of a page that is taken out. PDF.js leaves it the old one, which another page has by now. */
  const AWAY = -1
  /** On which page everything lies that was added. PDF.js counts it by numbers and loses count. */
  const homes = new WeakMap()
  let editors
  eventBus.on('annotationeditoruimanager', ({ uiManager }) => (editors = uiManager))

  const { dispatch } = eventBus
  eventBus.dispatch = (name, facts) => {
    if (name !== 'pagesedited') return dispatch.call(eventBus, name, facts)
    const before = pagesNow()
    const added = [...app.pdfDocument.annotationStorage].map(([, one]) => one).filter(one => one.pageIndex !== undefined)
    for (const one of added) if (one.pageIndex !== AWAY) homes.set(one, before[one.pageIndex])

    // It keeps the words of the pages for the search only when they are deleted. Once something was searched, pages would not
    // come back from a move. Until they are put somewhere both are the same.
    if (facts.type === 'cut') facts.type = 'delete'
    dispatch.call(eventBus, name, facts)

    const now = pagesNow()
    for (const page of before) if (!now.includes(page)) page.id = AWAY
    // Where only one page is shown at a time it forgets to count again.
    if (now.some((page, at) => page.id !== at + 1)) {
      editors?.startUpdatePages()
      now.forEach((page, at) => page.updatePageNumber(at + 1))
      editors?.endUpdatePages()
    }
    // On a page that comes back nothing could be written any more.
    for (const [pageIndex, page] of now.entries()) {
      const layer = !before.includes(page) && page.annotationEditorLayer?.annotationEditorLayer
      if (layer) editors.addLayer(Object.assign(layer, { pageIndex }))
    }
    for (const one of added) one.pageIndex = now.indexOf(homes.get(one))
    // The places that were found are those of the other pages alone.
    if (facts.type === 'cancelDelete') findController._dirtyMatch = true
  }

  /* ---- When a file is made of them, to keep it or to go on with it */

  /** What was written, with other numbers for the pages. What lies on none is left out. Fields have no such number. */
  function renumber(map, number) {
    const result = new Map()
    for (const [id, value] of map ?? []) {
      const page = value.pageIndex === AWAY ? AWAY : number(value)
      if (page !== AWAY) result.set(id, page === undefined ? value : { ...value, pageIndex: page })
    }
    return result
  }

  /** Lets PDF.js do something as if only this had been written into the file. */
  function withOnly(storage, { map, hash = '' }, work) {
    Object.defineProperty(storage, 'serializable', { configurable: true, value: { map, hash } })
    try {
      return work()
    } finally {
      delete storage.serializable
    }
  }

  /** Whoever has opened a locked file is not asked for the password again to save it. */
  let password
  document.getElementById('password').addEventListener('input', ({ target }) => (password = target.value))

  /** Opens a file that was just made, out of sight, and makes the next one of it. */
  async function goOn(data, work) {
    const task = pdfjsLib.getDocument({ ...PDFViewerApplicationOptions.getAll(), data, password })
    task.onPassword = (answer, reason) => {
      app.passwordPrompt.setUpdateCallback(answer, reason)
      app.passwordPrompt.open()
    }
    try {
      return await work(await task.promise)
    } finally {
      task.destroy()
    }
  }

  /** The place that a page had when the file came. */
  const placeInFile = ({ pagesMapper }, { pageIndex }) => (pageIndex === undefined ? pageIndex : pagesMapper.getPageId(pageIndex + 1) - 1)

  /** PDF.js would leave out what was typed into the fields, and put what was added to one of two copies on both. So the file
   * is made step by step, and each step finds everything inside the file that the last one made. */
  async function makeFile(pdfDocument, plan, extract) {
    const { annotationStorage: storage } = pdfDocument
    const own = plan.filter(part => part.document === null)
    const others = plan.filter(part => part.document !== null)
    const isMoved = own.some(part => part.includePages)

    const { map } = storage.serializable
    // Something that the file already had is changed where it lies in the file, before any page is moved.
    const isInFile = ({ pageIndex, id }) => pageIndex === undefined || !isMoved || /^\d+R/.test(id)
    const inFile = renumber(map, value => (isInFile(value) ? placeInFile(pdfDocument, value) : AWAY))
    const added = renumber(map, value => (isInFile(value) ? AWAY : (plan[CHOSEN]?.indexOf(value.pageIndex + 1) ?? value.pageIndex)))

    const add = file => {
      for (const [id, value] of added) file.annotationStorage.setValue(id, value)
      return file.saveDocument()
    }
    const steps = [
      isMoved && (file => extract.call(file, own)),
      added.size && add,
      others.length && (file => extract.call(file, [{ document: null }, ...others])),
    ]
    let data = inFile.size && (await withOnly(storage, { map: inFile }, () => pdfDocument.saveDocument()))
    for (const step of steps.filter(Boolean)) {
      data = await (data ? goOn(data, step) : withOnly(storage, { map: new Map() }, () => step(pdfDocument)))
      // This is how it says that it could not do it.
      if (!data) return null
    }
    return data
  }

  eventBus.on('documentinit', () => {
    const { pdfDocument } = app
    const { extractPages } = pdfDocument
    pdfDocument.extractPages = plan => makeFile(pdfDocument, plan, extractPages)

    const { annotationStorage: storage, pagesMapper } = pdfDocument
    const choose = pagesMapper.extractPages.bind(pagesMapper)
    pagesMapper.extractPages = numbers => Object.assign(choose(numbers), { [CHOSEN]: [...numbers].sort((a, b) => a - b) })

    // The printer gets each page by its place in the file, and what was added by the place where it is seen.
    const { get: forPrinter } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(storage), 'print')
    Object.defineProperty(storage, 'print', {
      get() {
        const { map, hash } = storage.serializable
        const print = number => withOnly(storage, { map: renumber(map, number), hash }, () => forPrinter.call(storage))
        const inFile = value => placeInFile(pdfDocument, value)
        const pages = pagesNow()
        // A page that is there twice would come out twice with what lies on either. The rest stays known, for pictures that
        // several pages share.
        if (new Set(pages.map((_, pageIndex) => inFile({ pageIndex }))).size < pages.length) {
          for (const [at, { pdfPage }] of pages.entries()) {
            const { render } = Object.getPrototypeOf(pdfPage)
            const own = value => (value.pageIndex === undefined || value.pageIndex === at ? inFile(value) : Infinity)
            pdfPage.render = how => render.call(pdfPage, how.intent === 'print' ? { ...how, printAnnotationStorage: print(own) } : how)
          }
        }
        return print(inFile)
      },
    })
  })
}
