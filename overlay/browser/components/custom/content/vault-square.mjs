/* The square code that a site shows for one-time codes, out of a page, a file or the clipboard. A picture that comes from elsewhere is drawn in a program without
 * any rights (file-picture.mjs), and what stands in it is read in another one (keys/src/square.rs), which knows nothing of the passwords. */

import { smaller } from './file-picture.mjs'
import { openUnder, part } from './list.mjs'
import { say } from './toast.mjs'
import { words as vaultWords } from './vault-words.mjs'

const { square: words } = vaultWords

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { readSquares: 'resource://custom/vault.sys.mjs' })

/** The longer side of the picture. More would only take longer, and with less a small code in a large page would be lost. */
const MOST = 2400

/** What stands in the square codes of a picture. */
async function squaresIn(picture) {
  const size = Math.min(1, MOST / Math.max(picture.width, picture.height))
  const [width, height] = [picture.width, picture.height].map(side => Math.max(1, Math.round(side * size)))
  const canvas = new OffscreenCanvas(width, height)
  const pen = canvas.getContext('2d')
  // Behind a picture that lets something through lies paper.
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, width, height)
  pen.drawImage(picture, 0, 0, width, height)
  const { data } = pen.getImageData(0, 0, width, height)
  const grey = new Uint8Array(width * height)
  for (let at = 0; at < grey.length; at++) grey[at] = (data[at * 4] * 77 + data[at * 4 + 1] * 151 + data[at * 4 + 2] * 28) >> 8
  return lazy.readSquares(width, height, grey)
}

const SOURCES = {
  /** What is seen of it at this moment. */
  page: () => gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.drawSnapshot(null, window.devicePixelRatio, 'rgb(255,255,255)'),

  async file() {
    const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
    picker.init(window.browsingContext, words.title, Ci.nsIFilePicker.modeOpen)
    picker.appendFilters(Ci.nsIFilePicker.filterImages)
    if ((await new Promise(resolve => picker.open(resolve))) !== Ci.nsIFilePicker.returnOK) return null
    return smaller(picker.file.path, MOST)
  },

  async board() {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(one => one.startsWith('image/'))
      if (type) return smaller(await item.getType(type), MOST)
    }
    return undefined
  },
}

/** What it is called in the list, when there are several. Nothing of what is secret in it may stand there. */
function nameOf(address) {
  const url = URL.parse(address)
  let label = url?.pathname.replace(/^.*\//, '') ?? ''
  try {
    label = decodeURIComponent(label)
  } catch {
    // Somebody has written a sign in it in another way.
  }
  return label || url?.searchParams.get('issuer') || vaultWords.unnamed
}

/** Opens a list below `anchor` with where the picture is. Resolves with the address for the codes (`otpauth://…`), or with null. */
export function chooseSquare(anchor) {
  return new Promise(resolve => {
    const from = async source => {
      try {
        const picture = await SOURCES[source]()
        if (picture === null) return resolve(null)
        const found = picture ? await squaresIn(picture) : []
        const fitting = found.filter(one => /^otpauth:/i.test(one))
        if (!fitting.length) {
          say(found.length ? words.other : words.none, { picture: 'info' })
          return resolve(null)
        }
        if (fitting.length === 1) return resolve(fitting[0])
        return openUnder(anchor, [part({ id: 'accounts', lines: fitting.map(one => ({ icon: 'key-round', words: nameOf(one), press: () => resolve(one) })) })])
      } catch (error) {
        console.error(error)
        say(words.none, { picture: 'info' })
        return resolve(null)
      }
    }
    openUnder(anchor, [
      part({
        id: 'square',
        lines: [
          { icon: 'globe', words: words.page, press: () => from('page') },
          { icon: 'image', words: words.file, press: () => from('file') },
          { icon: 'clipboard-paste', words: words.board, press: () => from('board') },
        ],
      }),
    ])
  })
}
