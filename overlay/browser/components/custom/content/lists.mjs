/* What is inside the glass windows: downloads, history and bookmarks. */

import { filePicture } from './file-picture.mjs'
import { icon, make, pictureButton as action, siteOf as site, wordButton } from './make.mjs'
import { language, text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadHistory: 'resource://gre/modules/DownloadHistory.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  DownloadsCommon: 'moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs',
  DownloadUtils: 'resource://gre/modules/DownloadUtils.sys.mjs',
  FileUtils: 'resource://gre/modules/FileUtils.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const MOST = 300
/** Favourites have no other list than this one, so all of them have to stand here, unless there are very many. */
const MOST_KEPT = 3000
const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' })
const longDay = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' })
const dayStart = (date, back = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime()

function dayName(date) {
  const day = dayStart(date)
  if (day === dayStart(new Date())) return text.today
  if (day === dayStart(new Date(), 1)) return text.yesterday
  return longDay.format(date)
}

const facts = (...parts) => parts.filter(Boolean).join('  ·  ')

const nothing = (picture, title, hint) =>
  make('div', { className: 'glass-empty' }, icon(picture), make('strong', {}, title), make('p', {}, hint))

/* ---- Downloads */

function downloadRow(download) {
  const picture = filePicture()
  const title = make('span', { className: 'glass-title' })
  const note = make('span', { className: 'glass-note' })
  const bar = make('progress', { max: 100 })
  const actions = make('div', { className: 'glass-actions' })
  const element = make(
    'li',
    { className: 'glass-row' },
    picture.element,
    make('div', { className: 'glass-text' }, title, bar, note),
    actions,
  )
  const remove = action('x', text.remove, () => lazy.DownloadsCommon.deleteDownload(download))
  let shown

  const describe = () => {
    const { target, error } = download
    if (!download.stopped) return ['running']
    if (download.succeeded) return [target.exists === false ? 'missing' : 'ready']
    if (download.hasBlockedData || error?.becauseBlocked) return ['dangerous']
    if (error) return ['failed']
    return ['cancelled']
  }

  const update = () => {
    const [state] = describe()
    const { path, size } = download.target
    if (state !== shown) {
      shown = state
      element.dataset.state = state
      const name = path && PathUtils.filename(path)
      title.textContent = name || site(download.source.url)
      picture.show({ name: name ?? '', path, type: download.contentType, since: state === 'ready' ? new Date(download.endTime ?? download.startTime).getTime() : null })
      bar.hidden = state !== 'running'
      if (state === 'running') actions.replaceChildren(action('x', text.cancel, () => download.cancel()))
      else if (state === 'ready') {
        actions.replaceChildren(
          wordButton(text.open, () => lazy.DownloadsCommon.openDownload(download)),
          action('folder-open', text.folder, () => lazy.DownloadsCommon.showDownloadedFile(new lazy.FileUtils.File(path))),
          remove,
        )
      } else if (state === 'failed' || state === 'cancelled') {
        actions.replaceChildren(...(download.start ? [wordButton(text.retry, () => download.start().catch(() => {}))] : []), remove)
      } else actions.replaceChildren(remove)
    }

    if (state === 'running') {
      if (download.hasProgress) bar.value = download.progress
      else bar.removeAttribute('value')
      const total = download.hasProgress ? download.totalBytes : -1
      ;[note.textContent] = lazy.DownloadUtils.getDownloadStatus(download.currentBytes, total, download.speed)
    } else if (state === 'ready') {
      const when = new Date(download.endTime ?? download.startTime)
      note.textContent = facts(
        size && lazy.DownloadUtils.convertByteUnits(size).join(' '),
        site(download.source.originalUrl ?? download.source.url),
        dayStart(when) === dayStart(new Date()) ? hour.format(when) : dayName(when),
      )
    } else note.textContent = text[state]
  }

  update()
  return { element, update }
}

export async function fillDownloads({ body, closed }) {
  const list = make('ul', { className: 'glass-list' })
  const empty = nothing('download', text.noDownloads, text.noDownloadsHint)
  const rows = new Map()
  const showEmpty = () => {
    empty.hidden = rows.size > 0
  }
  body.append(empty, list)

  const type = lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? lazy.Downloads.PRIVATE : lazy.Downloads.PUBLIC
  const downloads = await lazy.DownloadHistory.getList({ type, maxHistoryResults: MOST })
  const view = {
    onDownloadAdded(download, { insertBefore } = {}) {
      const row = downloadRow(download)
      const next = rows.get(insertBefore)?.element
      rows.set(download, row)
      if (next) next.after(row.element)
      else list.prepend(row.element)
      showEmpty()
    },
    onDownloadChanged: download => rows.get(download)?.update(),
    onDownloadRemoved(download) {
      rows.get(download)?.element.remove()
      rows.delete(download)
      showEmpty()
    },
  }
  await downloads.addView(view)
  if (closed.signal.aborted) {
    downloads.removeView(view)
    return
  }
  showEmpty()
  closed.signal.addEventListener('abort', () => downloads.removeView(view))
}

/* ---- History and bookmarks */

/** `isCut` when there are more of them than these. */
function findPages(words, bookmarks) {
  const { history } = lazy.PlacesUtils
  const query = history.getNewQuery()
  const options = history.getNewQueryOptions()
  query.searchTerms = words
  options.maxResults = bookmarks ? MOST_KEPT : MOST
  options.excludeQueries = true
  if (bookmarks) {
    options.queryType = options.QUERY_TYPE_BOOKMARKS
    options.sortingMode = options.SORT_BY_DATEADDED_DESCENDING
  } else options.sortingMode = options.SORT_BY_DATE_DESCENDING

  const { root } = history.executeQuery(query, options)
  root.containerOpen = true
  const pages = Array.from({ length: root.childCount }, (_, index) => {
    const { uri, title, time } = root.getChild(index)
    return { uri, title: title || site(uri) || uri, when: new Date(time / 1000) }
  })
  root.containerOpen = false
  return { pages: pages.filter(page => /^(https?|about|file):/.test(page.uri)), isCut: pages.length === options.maxResults }
}

function pageRow({ uri, title, when }, win, remove) {
  const open = event => {
    if (event.type === 'auxclick' && event.button !== 1) return
    const where = BrowserUtils.whereToOpenLink(event)
    openWebLinkIn(uri, where)
    if (where === 'current') win.close()
  }
  return make(
    'li',
    { className: 'glass-row' },
    make(
      'button',
      { type: 'button', className: 'glass-page', title: uri, on: { click: open, auxclick: open } },
      make('img', { src: `page-icon:${uri}`, alt: '', width: 20, height: 20, loading: 'lazy' }),
      make('span', { className: 'glass-title' }, title),
      make('span', { className: 'glass-note' }, facts(site(uri), remove && hour.format(when))),
    ),
    remove ? action('x', text.remove, remove) : null,
  )
}

function fillPages(win, { bookmarks, placeholder, picture, empty, emptyHint }) {
  const list = make('ul', { className: 'glass-list' })
  const search = make('input', { type: 'text', placeholder, 'aria-label': placeholder, autofocus: true })
  const show = () => {
    const words = search.value.trim()
    const { pages, isCut } = findPages(words, bookmarks)
    let day
    list.replaceChildren(
      ...pages.flatMap(page => {
        const remove = bookmarks
          ? null
          : async () => {
              await lazy.PlacesUtils.history.remove(page.uri)
              show()
            }
        const row = pageRow(page, win, remove)
        const name = bookmarks ? undefined : dayName(page.when)
        if (name === day) return [row]
        day = name
        return [make('li', { className: 'glass-day' }, name), row]
      }),
    )
    if (isCut && !words) list.append(make('li', { className: 'glass-day' }, text.older))
    if (!pages.length) {
      list.append(
        words ? nothing('search', text.nothingFound, text.nothingFoundHint) : nothing(picture, empty, emptyHint),
      )
    }
  }
  search.addEventListener('input', show)
  win.body.append(make('label', { className: 'glass-search' }, icon('search'), search), list)
  show()
}

export const fillHistory = win =>
  fillPages(win, {
    bookmarks: false,
    placeholder: text.searchHistory,
    picture: 'history',
    empty: text.noHistory,
    emptyHint: text.noHistoryHint,
  })

export const fillBookmarks = win =>
  fillPages(win, {
    bookmarks: true,
    placeholder: text.searchBookmarks,
    picture: 'star',
    empty: text.noBookmarks,
    emptyHint: text.noBookmarksHint,
  })
