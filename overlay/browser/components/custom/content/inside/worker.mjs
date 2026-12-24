/* Looks into files that were downloaded, for the picture that belongs to them: the logo of the program in a disk image, the
 * cover of a song or a film, or the photograph itself. It works beside the browser, so nothing has to wait for it. What it finds
 * comes from the internet. So it is never drawn here, only measured. The engine draws it in a program without any
 * rights (file-picture.mjs). */

import { coverOfSound } from './cover.mjs'
import { logoOfDiskImage } from './disk-image.mjs'
import { measuresOf } from './measures.mjs'

/** How much of a photograph is read for its measures. They stand at the beginning, but some cameras write a lot before them. */
const STARTS = [512 * 1024, 8 * 1024 ** 2]
/** A larger picture would take longer to show than somebody looks at it. In bytes, and in points. */
const LARGEST = 64 * 1024 ** 2
const MOST_POINTS = 110e6

/** Each of them gives the bytes of a picture with their kind, the picture itself, or nothing. */
const FINDERS = { disk: logoOfDiskImage, sound: coverOfSound, film: coverOfSound }

/** Icons from very old programs are only a list of colours. */
async function packed({ width, height, rgba }) {
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0)
  return canvas.convertToBlob()
}

async function measuresIn({ size, read }) {
  for (const length of STARTS) {
    const found = measuresOf(await read(0, length))
    if (found || size <= length) return found
  }
  return null
}

/** Without a blob of its own the file itself is the picture. */
async function look(path, kind) {
  const { size } = await IOUtils.stat(path)
  const read = (offset, maxBytes) => IOUtils.read(path, { offset, maxBytes })
  if (kind === 'picture') return size <= LARGEST ? { measures: await measuresIn({ size, read }) } : null
  const found = await FINDERS[kind]({ size, read })
  if (!found) return null
  if (found.rgba) return { measures: [found.width, found.height], blob: await packed(found) }
  return { measures: measuresOf(found.bytes), blob: new Blob([found.bytes], { type: found.type }) }
}

onmessage = async ({ data: { path, kind } }) => {
  let found = null
  try {
    found = await look(path, kind)
  } catch {
    // It is gone again, or somebody else is still writing it.
  }
  const points = (found?.measures ?? []).reduce((a, b) => a * b, 1)
  postMessage(found?.measures && points > 0 && points <= MOST_POINTS ? found : null)
}
