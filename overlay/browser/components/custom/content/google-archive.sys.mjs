/* What Google writes about somebody's Chrome when they ask for it: their favourites, and what they opened on all of their devices.
 * It is a zip file, which the person downloads (moving-file.mjs) or which we fetch for whoever is linked to their account
 * (google-link.sys.mjs). The history of many years can be in it, so it is read beside the browser (inside/archive.mjs), and comes a
 * part at a time. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { favouritesInFile: 'resource://custom/favourites-file.sys.mjs' })

/** What such a file is called when somebody downloads it. */
const NAME = /^takeout-\d{8}T\d{6}Z.*\.zip$/i
export const isArchive = name => NAME.test(name)

/* ---- Favourites. Google writes them like every browser (favourites-file.sys.mjs), but the folders that stand for a place are
 * marked by nothing. They only have no time, and there can be two of each. */

const BAR = /\bbar\b|γραμμή/i
const PHONE = /synced|mobile|κινητ|συγχρον/i

const isGreek = () => /^el\b/.test(Services.locale.appLocaleAsBCP47)

/** Pages to be read later stand in a file of their own, without any folder. Here they get one. */
const laterFolder = children => ({ title: isGreek() ? 'Λίστα ανάγνωσης' : 'Reading list', added: 0, children })

/** With more in it than this nobody gets asked about a file. All of them would come with one press. */
const MOST = 50_000
const countIn = list => list.reduce((sum, { children }) => sum + (children ? countIn(children) : 1), 0)

export function favouritesFrom(words) {
  const found = lazy.favouritesInFile(words)
  if (!found) return null
  const [{ bar, other }] = found.sets
  if (countIn(bar) + countIn(other) > MOST) throw new Error('More favourites than anybody has')
  const isPlace = one => Boolean(one.children) && !one.added
  if (!other.some(isPlace) && !bar.length) return { sets: [{ id: 'later', bar: [], other: [laterFolder(other)], phone: [] }] }
  const set = { id: 'google', bar: [...bar], other: other.filter(one => !isPlace(one)), phone: [] }
  for (const { title, children } of other.filter(isPlace)) set[BAR.test(title) ? 'bar' : PHONE.test(title) ? 'phone' : 'other'].push(...children)
  return { sets: [set] }
}

/* ---- The devices from which the visits come. Google writes them down as Chrome does it (chrome-devices.sys.mjs), only with words in
 * the place of numbers. */

const KINDS = { PHONE: 'phone', TABLET: 'tablet', DESKTOP: 'computer' }
const kindOf = shape => Object.entries(KINDS).find(([word]) => shape.includes(word))?.[1] ?? 'computer'

/* ---- Reading it */

const reader = () => new ChromeWorker('chrome://custom/content/inside/archive.mjs', { type: 'module' })

/** Whether anything of Chrome is in this file. Whoever asks Google for their photographs gets files with the same name. */
export function isOfChrome(path) {
  const worker = reader()
  const { promise, resolve } = Promise.withResolvers()
  worker.onmessage = ({ data }) => resolve(data.is)
  worker.onerror = event => {
    event.preventDefault()
    resolve(false)
  }
  worker.postMessage({ path, isLook: true })
  return promise.finally(() => worker.terminate())
}

/** Goes through the file at `path`. `hear` gets each part as it comes, and the next one waits for it: `favourites` as in
 * favourites-file.sys.mjs, some `visits` at a time with how far it is, and the `devices`. What is older than `since` is left out.
 * Gives back whether somebody has locked all of it with a phrase of their own (`isLocked`), and how many visits were too `old`. Throws
 * when it is no such file. */
export function readArchive(path, { since, hear, signal }) {
  if (signal.aborted) return Promise.resolve({ isLocked: false, old: 0 })
  const worker = reader()
  const { promise, resolve, reject } = Promise.withResolvers()
  let isLocked = false
  let isBusy = false
  const take = {
    favourites: ({ words }) => hear.favourites(favouritesFrom(words)),
    visits: ({ visits, done, all }) => hear.visits(visits, { done, all }),
    devices: ({ devices }) => hear.devices(devices.map(({ shape, ...device }) => ({ ...device, kind: kindOf(shape) }))),
    locked: () => (isLocked = true),
  }
  worker.onmessage = async ({ data }) => {
    try {
      if (data.kind === 'failed') throw new Error(data.why)
      if (data.kind === 'end') return resolve({ isLocked, old: data.old })
      isBusy = true
      await take[data.kind](data)
      isBusy = false
      if (signal.aborted) resolve({ isLocked, old: 0 })
      else worker.postMessage('next')
    } catch (error) {
      reject(error)
    }
  }
  worker.onerror = event => {
    event.preventDefault()
    reject(new Error(event.message))
  }
  // What has been handed over already gets to its place first.
  const stop = () => isBusy || resolve({ isLocked, old: 0 })
  signal.addEventListener('abort', stop)
  worker.postMessage({ path, since })
  return promise.finally(() => {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  })
}
