/* A picture of the person behind the home page. It is made as small as any screen needs it and kept in their own folder. The file that they have
 * chosen is only read. */

import { smaller } from './file-picture.mjs'
import { say } from './toast.mjs'

const { nsIFilePicker } = Ci
export const NAME = 'home-picture.webp'
const place = () => PathUtils.join(PathUtils.profileDir, NAME)
/** In points. On a larger screen nobody would see a difference behind everything that stands there. */
const LARGEST = 2560

export const hasPicture = () => IOUtils.exists(place())

/** Something that changes with the picture, or nothing when there is none. */
export async function pictureState() {
  try {
    const { lastModified, size } = await IOUtils.stat(place())
    return `${lastModified} ${size}`
  } catch {
    return null
  }
}

export const pictureFile = () => File.createFromFileName(place())

/** Lets somebody choose one. Gives back whether there is one now. */
export async function choosePicture({ title, failed }) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(nsIFilePicker)
  picker.init(window.browsingContext, title, nsIFilePicker.modeOpen)
  picker.appendFilters(nsIFilePicker.filterImages)
  try {
    picker.displayDirectory = Services.dirsvc.get('Pict', Ci.nsIFile)
  } catch {
    // Then it opens where it was open last.
  }
  if ((await new Promise(resolve => picker.open(resolve))) !== nsIFilePicker.returnOK || !picker.file) return false
  try {
    const canvas = await smaller(picker.file.path, LARGEST)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.88))
    await IOUtils.write(place(), new Uint8Array(await blob.arrayBuffer()), { tmpPath: `${place()}.tmp` })
    return true
  } catch (error) {
    console.error(error)
    say(failed, { picture: 'info' })
    return false
  }
}
