/* What can be done with the page in front: read it aloud, translate it, print it, keep it as a file, get away
 * from it. The window about the page and the box offer the same list. */

import { has } from './features.mjs'
import { isHome } from './home.mjs'
import { leavePage } from './leave-page.mjs'
import { copy, iconTile, make } from './make.mjs'
import { takePicture } from './picture.mjs'
import { readAloud } from './player.mjs'
import { canShare, openShare } from './share.mjs'
import { hasEdge, openInEdge } from './system.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { translatePage } from './translate-page.mjs'
import { uriOf } from './uri.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadPaths: 'resource://gre/modules/DownloadPaths.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  FileUtils: 'resource://gre/modules/FileUtils.sys.mjs',
})

const page = () => gBrowser.selectedBrowser
const isWeb = () => /^(https?|file)$/.test(page().currentURI.scheme)

/** A file in the downloads folder named after the page. If the name is taken it gets a number. */
async function fileFor(ending) {
  const file = new lazy.FileUtils.File(await lazy.Downloads.getPreferredDownloadsDirectory())
  file.append(`${lazy.DownloadPaths.sanitize(gBrowser.selectedTab.label).slice(0, 80) || text.here}.${ending}`)
  return lazy.DownloadPaths.createNiceUniqueFile(file)
}

const saved = (words, file) => say(words, { button: [text.open, () => file.launch()] })

async function savePdf() {
  const browser = page()
  say(text.savingPdf, { picture: 'file-down' })
  const file = await fileFor('pdf')
  const paper = Cc['@mozilla.org/gfx/printsettings-service;1'].getService(Ci.nsIPrintSettingsService).createNewPrintSettings()
  Object.assign(paper, {
    isInitializedFromPrinter: true,
    isInitializedFromPrefs: true,
    outputFormat: Ci.nsIPrintSettings.kOutputFormatPDF,
    outputDestination: Ci.nsIPrintSettings.kOutputDestinationFile,
    toFileName: file.path,
    printSilent: true,
    // A4
    paperSizeUnit: Ci.nsIPrintSettings.kPaperSizeMillimeters,
    paperWidth: 210,
    paperHeight: 297,
    printBGColors: true,
    printBGImages: true,
    shrinkToFit: true,
  })
  for (const place of ['Left', 'Center', 'Right']) paper[`headerStr${place}`] = paper[`footerStr${place}`] = ''
  await browser.browsingContext.print(paper)
  saved(text.pdfSaved, file)
}

const readOnly = () => page().browsingContext.currentWindowGlobal.getActor('AboutReader').sendAsyncMessage('Reader:ToggleReaderMode', {})

export const isReading = () => page().currentURI.spec.startsWith('about:reader')
const isWebOrText = () => isWeb() || isReading()

export const PAGE_WORK = [
  { id: 'aloud', of: 'reading', icon: 'volume-2', can: isWebOrText, press: () => readAloud() },
  { id: 'reading', of: 'reading', icon: 'book-open', can: () => page().isArticle && !isReading(), press: readOnly },
  { id: 'whole', icon: 'book-open', can: isReading, press: readOnly },
  { id: 'translate', of: 'translation', icon: 'languages', can: isWeb, press: translatePage },
  { id: 'find', icon: 'search', can: () => true, press: () => gLazyFindCommand('onFindCommand') },
  { id: 'print', icon: 'printer', can: () => true, press: () => PrintUtils.startPrintWindow(page().browsingContext) },
  { id: 'pdf', icon: 'file-down', can: isWebOrText, press: savePdf },
  { id: 'picture', icon: 'camera', can: () => true, press: takePicture },
  {
    id: 'address',
    icon: 'link',
    can: isWebOrText,
    press() {
      copy(uriOf(page()).displaySpec)
      say(text.addressCopied)
    },
  },
  { id: 'share', icon: 'share-2', can: () => canShare([gBrowser.selectedTab]), press: () => openShare([gBrowser.selectedTab]) },
  { id: 'edge', icon: 'external-link', can: () => isWeb() && hasEdge(), press: () => openInEdge(page()) },
  { id: 'leave', icon: 'log-out', can: () => !isHome(page()), press: () => leavePage() },
]

/** The same work as large buttons with a picture and its name. Of a page that can be shared the address alone is not among
 * them, because the window for that copies it too. */
export const workTiles = (after = () => {}) =>
  PAGE_WORK.filter(({ id, of }) => has(of) && ![isReading() ? 'reading' : 'whole', canShare([gBrowser.selectedTab]) ? 'address' : 'share'].includes(id)).map(({ id, icon: picture, can, press }) =>
    make(
      'button',
      {
        type: 'button',
        className: 'tile',
        disabled: !can(),
        on: {
          click() {
            after()
            press()
          },
        },
      },
      iconTile(picture),
      make('span', {}, text.work[id]),
    ),
  )
