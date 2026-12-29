/* Photographs of the person behind the home page. Each is made as small as any screen needs it and kept in their own folder (home-pictures.sys.mjs).
 * The files that they have chosen are only read. */

import { backdropWords as words } from './backdrop-words.mjs'
import { smaller } from './file-picture.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { albums: 'resource://custom/home-pictures.sys.mjs' })

const { nsIFilePicker } = Ci
/** In points. On a larger screen nobody would see a difference behind everything that stands there. */
const LARGEST = 2560

/** The files that somebody picks out, one or many. */
async function askForFiles() {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(nsIFilePicker)
  picker.init(window.browsingContext, words.choose, nsIFilePicker.modeOpenMultiple)
  picker.appendFilters(nsIFilePicker.filterImages)
  try {
    picker.displayDirectory = Services.dirsvc.get('Pict', Ci.nsIFile)
  } catch {
    // Then it opens where it was open last.
  }
  if ((await new Promise(resolve => picker.open(resolve))) !== nsIFilePicker.returnOK) return []
  return [...picker.files].map(file => file.QueryInterface(Ci.nsIFile).path)
}

/** Lets somebody choose some. `begin` hears how many there are. Gives back how many have become part of the album. */
export async function choosePictures(begin = () => {}) {
  const { own } = lazy.albums
  const paths = await askForFiles()
  if (!paths.length) return 0
  begin(paths.length)
  const lost = []
  let count = 0
  for (const [at, path] of paths.entries()) {
    if (!(await own.hasRoom())) {
      say(words.full, { picture: 'info' })
      return count
    }
    try {
      const canvas = await smaller(path, LARGEST)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.88))
      await own.add({ id: `p${Date.now().toString(36)}${at}`, name: PathUtils.filename(path) }, new Uint8Array(await blob.arrayBuffer()))
      count += 1
    } catch (error) {
      console.error(error)
      lost.push(PathUtils.filename(path))
    }
  }
  if (lost.length) say(words.lost(lost), { picture: 'info' })
  return count
}
