/* How much memory a page takes, on the card that opens while the mouse rests on it. The engine runs pages in programs
 * of their own. Pages of one site often share such a program, and what a page shows of others, such as adverts, can run
 * in further ones. */

import { has } from './features.mjs'
import { icon, make } from './make.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadUtils: 'resource://gre/modules/DownloadUtils.sys.mjs',
})

/** The card opens after half a second. By then the number is there. */
const SOON = 150
const AGAIN = 2000
/** From here on a page takes so much that it is worth a look. */
const MUCH = 1024 ** 3

const { memory: words } = text

export const inWords = bytes => lazy.DownloadUtils.convertByteUnits(bytes).join(' ')

/** A page that rests is still in the list, but not in the memory. */
export const isAsleep = tab => !tab.linkedPanel

/** The programs in which a page runs. The first one holds the page itself. */
function programsOf(tab) {
  try {
    return isAsleep(tab) ? [] : gBrowser.getTabPids(tab)
  } catch {
    // Its program has just stopped.
    return []
  }
}

const everyPage = () => [...Services.wm.getEnumerator('navigator:browser')].flatMap(win => win.gBrowser?.tabs ?? [])

/** In bytes, and with how many other pages it shares them. Nothing for pages that are a part of the browser itself. */
export async function memoryOf(tab) {
  const { children } = await ChromeUtils.requestProcInfo()
  const [own, ...others] = programsOf(tab)
  if (!own) return null
  const sizes = new Map(children.map(({ pid, memory }) => [pid, memory]))
  const neighbours = everyPage().filter(one => one !== tab).map(programsOf)
  const sharing = program => neighbours.filter(programs => programs.includes(program)).length
  // Of a program that only shows a part of this page, others may use the rest.
  const parts = others.map(program => (sizes.get(program) ?? 0) / (1 + sharing(program)))
  const bytes = parts.reduce((sum, part) => sum + part, sizes.get(own) ?? 0)
  return bytes ? { bytes, sharing: sharing(own) } : null
}

async function describe(tab) {
  if (isAsleep(tab)) return { picture: 'moon', sentence: words.asleep }
  const found = await memoryOf(tab)
  if (!found) return null
  const { bytes, sharing } = found
  return { picture: 'memory-stick', sentence: `${words.takes}: ${inWords(bytes)}`, more: sharing ? words.together(sharing) : null, isMuch: bytes >= MUCH }
}

export function buildMemory() {
  const card = document.getElementById('tab-preview-panel')
  const line = make('div', { className: 'tab-memory' })
  card.querySelector('.tab-preview-text-container').append(line)

  let tab = null
  let timer

  const show = async () => {
    const asked = tab
    const found = has('memory') ? await describe(asked) : null
    if (asked !== tab) return
    line.removeAttribute('old')
    line.toggleAttribute('much', Boolean(found?.isMuch))
    line.replaceChildren(...(found ? [icon(found.picture), make('span', {}, make('b', {}, found.sentence), found.more ? make('small', {}, found.more) : null)] : []))
    // As long as somebody looks at it, it stays true. A mouse that went away and came back has asked twice.
    clearTimeout(timer)
    timer = setTimeout(() => card.state === 'open' && show(), AGAIN)
  }

  gBrowser.tabContainer.addEventListener('TabHoverStart', ({ target }) => {
    clearTimeout(timer)
    tab = target
    const isOpen = card.state === 'open'
    // The card goes from one page to the next, and may not say of this one what is true of the last. What stood there keeps
    // its place until the new number comes, or everything below it would jump twice.
    line.setAttribute('old', '')
    if (!isOpen) line.replaceChildren()
    timer = setTimeout(show, isOpen ? 0 : SOON)
  })
  gBrowser.tabContainer.addEventListener('TabHoverEnd', ({ target }) => {
    if (target !== tab) return
    clearTimeout(timer)
    tab = null
  })
}
