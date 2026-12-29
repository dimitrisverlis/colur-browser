/* The picture beside the name of a file. Every kind of file has a drawing. When the file has a picture of its own, that one
 * takes its place: the logo of a program, also of one for a Mac, the cover of a song or a film, or the photograph itself. */

import { drawingFor, endingOf, kindOf } from './file-kinds.mjs'
import { iconTile, make } from './make.mjs'

const isWindows = Services.appinfo.OS === 'WINNT'

/* ---- Looking into a file happens beside the browser (inside/worker.mjs). */

const KINDS_INSIDE = ['disk', 'sound', 'film', 'picture']
const PATIENCE = 8000
const REST = 20000

let worker
let resting

function stop() {
  worker?.terminate()
  worker = null
}

/** One that takes too long costs only its own picture. */
const lookInside = request =>
  new Promise(resolve => {
    clearTimeout(resting)
    worker ??= new ChromeWorker('chrome://custom/content/inside/worker.mjs', { type: 'module' })
    const answer = found => {
      clearTimeout(tooLong)
      resting = setTimeout(stop, REST)
      resolve(found)
    }
    const giveUp = () => {
      stop()
      answer(null)
    }
    const tooLong = setTimeout(giveUp, PATIENCE)
    worker.onmessage = ({ data }) => answer(data)
    worker.onerror = giveUp
    worker.postMessage(request)
  })

/* ---- The logo of a program for this computer. Windows takes it out itself. */

/** The file has to be named by its address. With a path, as Firefox writes it, all programs get the same picture. Two strokes in
 * front of it would limit how long it may be, and a few Greek words in it are too long then. What stands at the end only makes
 * the address of every download another one: the engine keeps pictures by their address, also those of a file whose place
 * another one has taken. */
const fromSystem = (path, since) => `moz-icon:${PathUtils.toFileURI(path)}?size=32&contentType=application/x-${since}`

/** As a square: all of it, or its middle. */
async function drawn(address, isWhole = true) {
  const image = make('img', { src: address })
  const tooLong = new Promise((resolve, reject) => setTimeout(reject, PATIENCE))
  await Promise.race([image.decode(), tooLong])
  const { naturalWidth: width, naturalHeight: height } = image
  const side = isWhole ? Math.max(width, height) : Math.min(width, height)
  const canvas = make('canvas', { width: side, height: side, 'aria-hidden': 'true' })
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, (side - width) / 2, (side - height) / 2)
  return canvas
}

const colours = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data

let nobodys
/** Programs without a logo get the same one from Windows. Our own drawing says more. */
async function isNobodys(logo) {
  nobodys ??= drawn('moz-icon://.exe?size=32').then(colours)
  const [mine, usual] = [colours(logo), await nobodys]
  return mine.length === usual.length && mine.every((colour, at) => colour === usual[at])
}

async function logoOf(path, since) {
  const logo = await drawn(fromSystem(path, since))
  return (await isNobodys(logo)) ? null : logo
}

/* ---- What comes from the internet. */

/** In points. It is shown much smaller, but some screens have three of them where others have one. */
const SIZE = 96
/** A picture as thin as a thread would become very long with that. It gets thinner still. */
const LONGEST = 20 * SIZE

/** The engine draws it in a program without any rights, and hands it back as small as we want it. It gets to know only where
 * the picture is. Inside of an address, a photograph would hold up the whole browser. */
async function drawnElsewhere(blob, measures, isWhole) {
  const share = Math.min(1, SIZE / (isWhole ? Math.max(...measures) : Math.min(...measures)), LONGEST / Math.max(...measures))
  const [width, height] = measures.map(length => Math.max(1, Math.round(length * share)))
  const address = URL.createObjectURL(blob)
  try {
    return await drawn(`moz-remote-image://?width=${width}&height=${height}&url=${encodeURIComponent(address)}`, isWhole)
  } finally {
    URL.revokeObjectURL(address)
  }
}

/** The picture in this file, or the one that somebody has copied, as a canvas of at most so many points, for whoever has chosen it themselves (home-picture.mjs,
 * vault-square.mjs). */
export async function smaller(from, largest) {
  const isFile = typeof from === 'string'
  const { measures } = (await lookInside({ ...(isFile ? { path: from } : { copied: from }), kind: 'picture' })) ?? {}
  if (!measures) throw new Error('No picture that can be drawn')
  const share = Math.min(1, largest / Math.max(...measures))
  const [width, height] = measures.map(length => Math.max(1, Math.round(length * share)))
  const address = URL.createObjectURL(isFile ? await File.createFromFileName(from) : from)
  try {
    const image = make('img', { src: `moz-remote-image://?width=${width}&height=${height}&url=${encodeURIComponent(address)}` })
    await image.decode()
    const canvas = make('canvas', { width: image.naturalWidth, height: image.naturalHeight })
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas
  } finally {
    URL.revokeObjectURL(address)
  }
}

/** A picture in which there is nothing to see. */
const isEmpty = canvas => colours(canvas).every((value, at) => at % 4 !== 3 || value === 0)

async function own({ path, since, kind, ending }) {
  // Only the name counts here, not what a website says about the file. Files of some other kinds can say that their picture is
  // on another computer, and Windows would sign in there to get it.
  if (kind === 'program') return isWindows && kindOf(ending) === 'program' ? logoOf(path, since) : null
  // A drawing in SVG is a small program, and one that never ends would hold up whoever draws it.
  if (!KINDS_INSIDE.includes(kind) || ending === 'svg') return null
  const inside = await lookInside({ path, kind })
  if (!inside) return null
  // A logo is there as a whole, of everything else the middle.
  const picture = await drawnElsewhere(inside.blob ?? (await File.createFromFileName(path)), inside.measures, kind === 'disk')
  return isEmpty(picture) ? null : picture
}

/* ---- A list can hold hundreds of files. Only those are read that somebody has in sight, one after the other. Whoever moves
 * on quickly does not wait for all those that went by. */

const work = new WeakMap()
const inSight = new Set()
const eyes = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) inSight.add(target)
    else inSight.delete(target)
  }
  goOn()
})

let isBusy = false
async function goOn() {
  if (isBusy) return
  isBusy = true
  for (let [next] = inSight; next; [next] = inSight) {
    forget(next)
    await work.get(next)()
  }
  isBusy = false
}

function forget(element) {
  inSight.delete(element)
  eyes.unobserve(element)
}

/** A place for the picture of a file. `show` says which one, and `since` when it was finished: without that only its kind
 * counts, because it is not there yet or not there any more. */
export function filePicture() {
  const element = make('span', { className: 'file-picture' })
  let turn = 0
  return {
    element,
    show({ name, path, type, since }) {
      const mine = ++turn
      const ending = endingOf(name)
      const kind = kindOf(ending, type ?? '')
      const { icon, tone } = drawingFor(kind)
      element.replaceChildren(iconTile(icon, tone))
      forget(element)
      if (!since) return
      work.set(element, async () => {
        const found = await own({ path, since, kind, ending }).catch(() => null)
        if (!found || mine !== turn) return
        found.dataset.kind = kind
        element.replaceChildren(found)
      })
      eyes.observe(element)
    },
  }
}
