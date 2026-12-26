/* What websites keep on this computer: sign-ins, and files that they have put here. How much room each one takes, and which ones stay when the
 * others are cleared at the end (setting-safety.mjs). */

import { inTheMiddle } from './geometry.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { addressFrom } from './setting-start.mjs'
import { sureButton } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { matches } from './words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadUtils: 'resource://gre/modules/DownloadUtils.sys.mjs',
  SiteDataManager: 'resource:///modules/SiteDataManager.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Τι κρατούν οι σελίδες εδώ',
    looking: 'Μετράμε…',
    all: (count, size) => (count === 1 ? `Μία σελίδα, ${size}` : `${count} σελίδες, ${size}`),
    search: 'Ποια σελίδα ψάχνετε;',
    signIns: count => (count === 1 ? '1 cookie' : `${count} cookies`),
    last: when => `τελευταία φορά ${when}`,
    stays: 'Μένει όταν σβήνονται οι άλλες στο κλείσιμο',
    remove: name => `Διαγραφή όσων κρατά: ${name}`,
    removeAll: 'Διαγραφή όλων',
    sure: 'Ναι, από όλες',
    none: 'Καμία σελίδα δεν κρατά κάτι εδώ',
    noneHint: 'Ό,τι αποθηκεύει μια σελίδα που ανοίγετε θα φαίνεται εδώ.',
    add: 'Σελίδα που μένει',
    addHint: 'Μένετε σε αυτήν και όταν ο browser σβήνει τις συνδέσεις στο κλείσιμο.',
    example: 'π.χ. www.gmail.com',
  },
  en: {
    title: 'What pages keep here',
    looking: 'Counting…',
    all: (count, size) => (count === 1 ? `One site, ${size}` : `${count} sites, ${size}`),
    search: 'Which site are you looking for?',
    signIns: count => (count === 1 ? '1 cookie' : `${count} cookies`),
    last: when => `last used ${when}`,
    stays: 'Stays when the others are cleared at the end',
    remove: name => `Delete what it keeps: ${name}`,
    removeAll: 'Delete all of it',
    sure: 'Yes, from every site',
    none: 'No site keeps anything here',
    noneHint: 'Whatever a page that you open stores will show here.',
    add: 'A site that stays',
    addHint: 'You stay signed in there, also when the browser clears sign-ins at the end.',
    example: 'e.g. www.gmail.com',
  },
}
const words = WORDS[language]

const COOKIE = 'cookie'
const { ACCESS_ALLOW } = Ci.nsICookiePermission
const { perms, scriptSecurityManager: made } = Services
/** One answer counts for a site and for everything below its name. */
const pagesOf = site => ['https', 'http'].map(scheme => made.createContentPrincipalFromOrigin(`${scheme}://${site}`))
const stays = site => pagesOf(site).some(page => perms.testPermissionFromPrincipal(page, COOKIE) === ACCESS_ALLOW)
const setStays = (site, yes) => pagesOf(site).forEach(page => (yes ? perms.addFromPrincipal(page, COOKIE, ACCESS_ALLOW) : perms.removeFromPrincipal(page, COOKIE)))
/** Those that stay, also when they keep nothing at this moment. */
const allThatStay = () => [...new Set(perms.all.filter(({ type, capability, principal }) => type === COOKIE && capability === ACCESS_ALLOW && /^https?:/.test(principal.origin)).map(({ principal }) => principal.host))]

const sizeOf = bytes => lazy.DownloadUtils.convertByteUnits(bytes).join(' ')
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })

async function fill(win) {
  const { signal } = win.closed
  const { SiteDataManager: manager } = lazy
  const head = make('div', { className: 'glass-note', role: 'status' }, words.looking)
  const search = make('input', { type: 'text', placeholder: words.search, 'aria-label': words.search })
  const list = make('ul', { className: 'glass-list' })
  const field = make('input', { type: 'text', placeholder: words.example, 'aria-label': words.add })
  const add = wordButton(text.addon.add, () => {
    const address = addressFrom(field.value)
    if (!address) return field.focus()
    setStays(manager.getBaseDomainFromHost(new URL(address).hostname), true)
    field.value = ''
    return show()
  })
  field.addEventListener('keydown', ({ key }) => key === 'Enter' && add.click())
  const clearAll = sureButton(words.removeAll, words.sure, async () => {
    await manager.removeAll()
    await count()
  })
  win.body.append(
    head,
    make('label', { className: 'glass-search' }, icon('search'), search),
    list,
    make('div', { className: 'site-stays' }, make('div', { className: 'set-words' }, make('strong', {}, words.add), make('span', { className: 'set-hint' }, words.addHint)), make('label', { className: 'glass-search' }, field), add),
    make('div', { className: 'people-foot' }, clearAll),
  )

  let sites = []
  /** The largest ones first. */
  const bySize = (a, b) => b.usage - a.usage || a.baseDomain.localeCompare(b.baseDomain)

  function row({ baseDomain: name, usage, cookies, lastAccessed: last }) {
    const pin = pictureButton('pin', words.stays, () => {
      setStays(name, !stays(name))
      showPin()
    })
    const showPin = () => (pin.ariaPressed = String(stays(name)))
    showPin()
    const facts = [usage && sizeOf(usage), cookies?.length && words.signIns(cookies.length), last?.getTime() > 0 && words.last(day.format(last))].filter(Boolean)
    return make(
      'li',
      { className: 'glass-row' },
      make('img', { src: `page-icon:https://${name}`, alt: '', width: 20, height: 20 }),
      make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, name), make('span', { className: 'glass-note' }, facts.join('  ·  '))),
      make(
        'div',
        { className: 'glass-actions' },
        pin,
        pictureButton('trash-2', words.remove(name), async ({ currentTarget }) => {
          currentTarget.disabled = true
          await manager.remove(name)
          await count()
        }),
      ),
    )
  }

  function show() {
    if (signal.aborted) return
    const known = new Set(sites.map(({ baseDomain }) => baseDomain))
    const all = [...sites, ...allThatStay().filter(name => !known.has(name)).map(baseDomain => ({ baseDomain, usage: 0 }))]
    const found = all.filter(({ baseDomain }) => matches(search.value, baseDomain)).sort(bySize)
    head.textContent = sites.length ? words.all(sites.length, sizeOf(sites.reduce((sum, { usage }) => sum + usage, 0))) : ''
    clearAll.querySelectorAll('button').forEach(one => (one.disabled = !sites.length))
    search.parentElement.hidden = all.length < 8 && !search.value
    list.replaceChildren(...found.map(row))
    if (!found.length) list.append(make('div', { className: 'glass-empty' }, icon(all.length ? 'search' : 'hard-drive'), make('strong', {}, all.length ? text.nothingFound : words.none), make('p', {}, all.length ? text.nothingFoundHint : words.noneHint)))
  }

  async function count() {
    await manager.updateSites()
    sites = (await manager.getSites()).filter(({ baseDomain, usage, cookies }) => baseDomain && (usage || cookies.length))
    show()
  }
  search.addEventListener('input', show)
  await count()
}

export const openSiteData = () => openWindow({ id: 'site-data', title: words.title, icon: 'hard-drive', size: { width: 620, height: 600 }, place: inTheMiddle, fill: win => fill(win).catch(console.error) }, { anew: true })
