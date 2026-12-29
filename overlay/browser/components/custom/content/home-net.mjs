/* New photographs for the home page, by themselves, as on the lock screen of Windows. They come from Wikimedia Commons, where people give theirs away
 * for everybody, and only from those that others there have voted among the best. It wants no account, no key and no money. It wants that the name of
 * whoever has taken a photograph stands beside it, and the licence. Nobody is asked for anything before somebody has chosen this. Then they get to
 * see no more than anybody whose pages somebody opens: no cookies go there, and nothing about this person. */

import { smaller } from './file-picture.mjs'
import { lookNow } from './home-look.mjs'
import { language } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  albums: 'resource://custom/home-pictures.sys.mjs',
  AppConstants: 'resource://gre/modules/AppConstants.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const { prefs } = Services
const SECOND = 1000
const MINUTE = 60 * SECOND

/** Only a test has a place of its own for this. Never in what people get. */
const forTests = () => (lazy.AppConstants.MOZ_REQUIRE_SIGNING ? '' : prefs.getStringPref('custom.home.net.test', ''))
const addressOfAll = () => forTests() || 'https://commons.wikimedia.org/w/api.php'
const isTheirs = address => (forTests() ? address.startsWith(new URL(forTests()).origin) : /^https:\/\/(?:[\w-]+\.)+wikimedia\.org\//.test(address))

/** Which collections there belong to a word of ours. They are called so there. */
const best = names => `incategory:"${names.split(', ').map(name => `Featured pictures of ${name}`).join('|')}"`
const SEARCHES = {
  nature: [best('landscapes, mountains, lakes, forests, waterfalls, trees, volcanoes')],
  sea: [best('beaches, coasts, lighthouses, islands')],
  sky: [best('sunsets, sunrises, twilights, clouds, the Milky Way')],
  greece: ['deepcat:"Featured pictures of Greece" -deepcat:"Featured pictures of paintings from Greece" -museum -NAMA -species'],
  cities: [best('cityscapes, skylines, bridges, castles, palaces')],
  animals: [`deepcat:"Featured pictures of mammals" -${best('mammals (bones and fossils)')}`, best('horses, Felidae, Cervidae, Canidae, Cetacea, birds in flight')],
  flowers: [best('flowers, gardens')],
  space: [`deepcat:"Featured pictures of astronomy" -deepcat:"Featured pictures of telescopes" -${best('sunsets, sunrises, twilights, landscapes, space posters')}`, best('the Milky Way, galaxies, the Moon')],
}
/** Also among the best ones there are some that nobody wants to see each morning. */
const UNWANTED = /\b(dead|death|corpse|carcass|skull|skeleton|copulat\w*|mating|nude|naked|blood\w*|kill\w*|prey|war|execution|surgery|wound\w*|slaughter\w*|parasit\w*|larva\w*|spider\w*)\b/i
const FREE = /^(cc|public domain|pd|fal|no restrictions)/i
/** So wide, compared with how high they are, that they fill a page. */
const [NARROW, BROAD] = [1.25, 2.5]
const LEAST_WIDE = 2400

/** In points. On a larger screen nobody would see a difference behind everything that stands there. */
const LARGEST = 2560
/** The widths in which one can have them there. Others are refused. */
const WIDTHS = [1920, 3840]
const HEAVIEST = 16 * 1024 * 1024
/** They ask that nobody fetches many at the same time. */
const BETWEEN = 1500

const going = new AbortController()
window.addEventListener('unload', () => going.abort(), { once: true })

/** Somebody there wants to be left in peace for a while. */
class Later extends Error {
  constructor(seconds) {
    super('Wikimedia Commons does not answer now')
    this.wait = Math.min(24 * 60, Math.max(10, Math.ceil(Number(seconds) / 60) || 0)) * MINUTE
  }
}

async function ask(address, patience) {
  const late = AbortSignal.timeout(patience)
  const answer = await fetch(address, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.any([going.signal, late]) })
  if (answer.status === 429 || answer.status === 503) throw new Later(answer.headers.get('Retry-After'))
  if (!answer.ok) throw new Error(`Wikimedia Commons: ${answer.status}`)
  return answer
}

const parser = Cc['@mozilla.org/parserutils;1'].getService(Ci.nsIParserUtils)
/** What they write is made for a page. Here only its words count, line by line. */
const linesOf = html =>
  parser
    .convertToPlainText(String(html ?? '').slice(0, 20_000), Ci.nsIDocumentEncoder.OutputLFLineBreak | Ci.nsIDocumentEncoder.OutputNoScriptContent, 0)
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').replace(/ ([.,;:)])/g, '$1').trim())
    .filter(Boolean)
const plain = html => linesOf(html).join(' ')
const short = (words, most) => (words.length > most ? `${words.slice(0, most).replace(/[\s,;:.]+\S*$/, '')}…` : words)

/** What we want to know about one of them, or nothing when it is not for us. */
function understand({ pageid, title = '', imageinfo: [info] = [] }, topic) {
  if (!Number.isInteger(pageid) || !info) return null
  const { width, height, mime, thumburl, descriptionurl, extmetadata: about = {} } = info
  const said = name => plain(about[name]?.value)
  const name = title.replace(/^[^:]+:/, '').replace(/\.\w+$/, '').replaceAll('_', ' ')
  const words = said('ImageDescription')
  const [first = ''] = linesOf(about.ImageDescription?.value)
  const licence = said('LicenseShortName')
  const licenceAddress = said('LicenseUrl').replace(/^http:/, 'https:')
  const share = width / height
  const isFit = mime === 'image/jpeg' && width >= LEAST_WIDE && share >= NARROW && share <= BROAD
  const isForAll = FREE.test(licence) && !said('Restrictions') && !UNWANTED.test(`${name} ${words}`)
  if (!isFit || !isForAll || ![thumburl, descriptionurl].every(address => typeof address === 'string' && isTheirs(address))) return null
  return {
    id: `c${pageid}`,
    topic,
    address: thumburl,
    page: descriptionurl,
    title: short(first.split(/(?<=[^\d\s.]{3}\.) /)[0] || name, 140),
    // Behind some names stand the ways to the pages of that person.
    maker: short(said('Artist').replace(/\((?:talk|συζήτηση)[^)]*\)/g, '').replace(/\s*\((?:photographer|φωτογράφος)\)/gi, '').trim() || '–', 60),
    licence: short(licence, 30),
    licenceAddress: /^https:\/\/[\w.-]+\//.test(licenceAddress) ? licenceAddress : null,
  }
}

const mixed = all => all.map(one => [Math.random(), one]).sort(([a], [b]) => a - b).map(([, one]) => one)

/** Some of the best about one of the things that they want to see, by chance. */
async function findSome() {
  const { topics } = lookNow().photos
  const [topic] = mixed(topics)
  const [search] = mixed(SEARCHES[topic])
  const wanted = screen.width * devicePixelRatio > 2000 ? WIDTHS[1] : WIDTHS[0]
  const words = {
    action: 'query',
    format: 'json',
    formatversion: 2,
    generator: 'search',
    gsrsearch: `${search} filemime:image/jpeg filew:>${LEAST_WIDE}`,
    gsrnamespace: 6,
    gsrsort: 'random',
    gsrlimit: 16,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: wanted,
    iiextmetadatalanguage: language,
    iiextmetadatafilter: 'Artist|ImageDescription|LicenseShortName|LicenseUrl|Restrictions',
  }
  const { query } = await (await ask(`${addressOfAll()}?${new URLSearchParams(words)}`, MINUTE)).json()
  const all = Array.isArray(query?.pages) ? query.pages : []
  // Not too many about the same thing.
  return mixed(all.map(one => understand(one, topic)).filter(Boolean)).slice(0, 4)
}

/** The engine draws it in a program without any rights, and only what comes back as points is kept. */
async function fetchOne({ address, ...one }) {
  const { net } = lazy.albums
  const answer = await ask(address, 2 * MINUTE)
  if (Number(answer.headers.get('Content-Length')) > HEAVIEST) throw new Error('Too large')
  const bytes = new Uint8Array(await answer.arrayBuffer())
  if (bytes.length > HEAVIEST) throw new Error('Too large')
  const raw = PathUtils.join(net.folder, `${one.id}.part`)
  await IOUtils.makeDirectory(net.folder)
  try {
    await IOUtils.write(raw, bytes)
    const canvas = await smaller(raw, LARGEST)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.86))
    await net.add(one, new Uint8Array(await blob.arrayBuffer()))
  } finally {
    await IOUtils.remove(raw, { ignoreAbsent: true })
  }
}

const rest = () => new Promise(resolve => setTimeout(resolve, forTests() ? 0 : BETWEEN))

/** Fetches as many as should be here, one after the other. Whoever shows the home page calls this, and most of the time there is nothing to do. */
export async function fetchMore() {
  const { net } = lazy.albums
  if (lookNow().kind !== 'net' || Services.io.offline || lazy.PrivateBrowsingUtils.isWindowPrivate(window)) return
  if (!(await net.lacks()) || !net.begin(window)) return
  let quiet = 0
  try {
    let isEmpty = 0
    // A photograph that cannot be drawn costs nobody the others.
    let failed = 0
    while (lookNow().kind === 'net' && (await net.lacks())) {
      const one = await net.nextFound()
      if (!one) {
        if (isEmpty++ > 3) throw new Error('Nothing found')
        await net.found(await findSome())
      } else {
        isEmpty = 0
        await fetchOne(one).catch(error => {
          if (error instanceof Later || ++failed > 2) throw error
          console.warn(error)
        })
      }
      await rest()
    }
  } catch (error) {
    if (going.signal.aborted) return net.end()
    console.warn(error)
    quiet = error.wait ?? 2 * MINUTE
  }
  net.end(quiet)
}
