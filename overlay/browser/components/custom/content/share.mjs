/* Giving a page to somebody else, or to one's own telephone: as a square that the camera of a phone reads, copied, by
 * email, or through the list that the computer itself has for this. */

import { area } from './floating.mjs'
import { inTheMiddle, SMALLEST } from './geometry.mjs'
import { copy, iconTile, make, siteOf } from './make.mjs'
import { canShareWithOthers, shareWithOthers } from './system.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { uriOf } from './uri.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  QRCodeWorker: 'moz-src:///browser/components/qrcode/QRCodeWorker.sys.mjs',
})

const { share: words } = text
const GLOBE = import.meta.resolve('./icons/globe.svg')
const SVG = 'http://www.w3.org/2000/svg'

/** Free room around the squares, counted in squares. Cameras need it. */
const EDGE = 3
/** With more squares in a row than this they would be too small for the camera of a phone. */
const MOST_SQUARES = 113
/** Many people press everything twice. The second press must land neither on a button of the window that has just opened, nor
 * on the page behind the one that has just closed. */
const TWICE = 500

/** What somebody else can open of these pages. Not the pages of the browser, and no files of this computer. */
const shareable = tabs =>
  tabs.flatMap(tab => {
    const uri = uriOf(tab.linkedBrowser)
    return uri.schemeIs('http') || uri.schemeIs('https') ? [{ title: tab.label, address: uri.displaySpec, forCameras: uri.asciiSpec, image: tab.getAttribute('image') || GLOBE }] : []
  })

export const canShare = tabs => shareable(tabs).length > 0

/** The address as a drawing of squares, or nothing when it is too long. */
async function squaresOf(address) {
  const worker = new lazy.QRCodeWorker()
  try {
    const { matrix } = await worker.generateQRMatrix(address)
    return matrix.length <= MOST_SQUARES ? matrix : null
  } catch {
    return null
  } finally {
    worker.terminate()
  }
}

/** Dark on white in every theme, because cameras do not know it the other way round. Squares that touch each other in a
 * row are one shape, so no thin line shows between them. */
function drawingOf(matrix) {
  const rows = matrix.flatMap((row, y) =>
    [...row.map(dark => (dark ? '1' : '0')).join('').matchAll(/1+/g)].map(({ index, 0: run }) => `M${index} ${y}h${run.length}v1h-${run.length}z`),
  )
  const drawing = document.createElementNS(SVG, 'svg')
  const size = matrix.length + 2 * EDGE
  for (const [name, value] of Object.entries({ viewBox: `${-EDGE} ${-EDGE} ${size} ${size}`, role: 'img', 'aria-label': words.code })) drawing.setAttribute(name, value)
  const shape = document.createElementNS(SVG, 'path')
  shape.setAttribute('d', rows.join(''))
  drawing.append(shape)
  return drawing
}

/** An address as a square for the camera of a phone, or nothing when it is too long for that. */
export async function squareCode(address) {
  const matrix = await squaresOf(address)
  return matrix && make('div', { className: 'share-code' }, drawingOf(matrix))
}

function phonePart({ forCameras }, changed) {
  const square = make('div', { className: 'share-code' })
  const hint = make('p', {}, words.phoneHint)
  squareCode(forCameras).then(drawn => {
    if (drawn) square.replaceWith(drawn)
    else {
      square.remove()
      hint.textContent = words.tooLong
      changed()
    }
  })
  return make('div', { className: 'share-phone' }, square, make('div', {}, make('h3', {}, words.phone), hint))
}

function finish(win) {
  const { signal } = win.closed
  // Whoever has the keyboard when a window closes gives it back to the page.
  win.frame.focus()
  win.body.inert = true
  setTimeout(() => signal.aborted || win.close(), TWICE)
}

function fill(win, pages) {
  const since = performance.now()
  const [first] = pages
  const isOne = pages.length === 1
  const addresses = pages.map(({ address }) => address).join('\n')
  const sites = [...new Set(pages.map(({ address }) => siteOf(address)))].join(', ')
  const way = (picture, label, press, properties) =>
    make(
      'button',
      {
        type: 'button',
        className: 'tile',
        on: {
          click() {
            if (performance.now() - since < TWICE) return
            finish(win)
            press()
          },
        },
        ...properties,
      },
      iconTile(picture),
      make('span', {}, label),
    )

  win.body.classList.add('share-body')
  win.body.append(
    make(
      'header',
      { className: 'share-head' },
      make('img', { src: first.image, alt: '', width: 20, height: 20, on: { error: event => (event.target.src = GLOBE) } }),
      make('div', {}, make('strong', {}, isOne ? first.title : words.pages(pages.length)), make('small', { title: addresses }, isOne ? first.address : sites)),
    ),
    ...(isOne ? [phonePart(first, () => fit(win))] : []),
    make(
      'div',
      { className: 'tiles' },
      way(
        'copy',
        words.copy,
        () => {
          copy(addresses)
          say(isOne ? text.addressCopied : words.allCopied)
        },
        { autofocus: true },
      ),
      way('mail', words.mail, () => MailIntegration.sendMessage(addresses, isOne ? first.title : words.pages(pages.length))),
      isOne && canShareWithOthers ? way('app-window', words.others, () => shareWithOthers(first)) : null,
    ),
  )
}

const sizeNow = () => ({ width: document.documentElement.hasAttribute('easy') ? 520 : 440, height: SMALLEST.height })

/** As high as what stands in it. Large letters need more room, and several pages have no square. */
function fit(win) {
  // It may still fill a side since the last time.
  if (win.zone) win.setZone(null)
  const size = sizeNow()
  win.place(inTheMiddle(size, area()))
  const { scrollHeight, clientHeight } = win.body
  win.place(inTheMiddle({ ...size, height: size.height + scrollHeight - clientHeight }, area()))
  // The keyboard goes to the first button. In a small space that is further down.
  win.body.scrollTop = 0
}

export function openShare(tabs) {
  const pages = shareable(tabs)
  if (!pages.length) return
  fit(openWindow({ id: 'share', title: text.work.share, icon: 'share-2', size: sizeNow(), place: inTheMiddle, isSimple: true, fill: win => fill(win, pages) }, { anew: true }))
}
