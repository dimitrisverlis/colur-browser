/* The setup guide: one question at a time, in a window over the browser itself, so that every answer
 * shows at once behind it. Whoever closes it early loses nothing and finds it again in the settings. */

import { otherBrowsers } from './bring.mjs'
import { inTheMiddle } from './geometry.mjs'
import { isHome } from './home.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { SETTINGS } from './setting-list.mjs'
import { about, choiceRow, settingRow, switchRow, watch } from './setting-rows.mjs'
import { addIcon, chooseBrowser, isOnePress, lacksIcon, opensLinks } from './system.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const { prefs } = Services
const DONE = 'custom.guide.done'
/** Whether this person has said yes or no to crash reports. Nothing is sent before that. */
const ASKED = 'custom.crashes.asked'

const words = text.guide
const number = new Intl.NumberFormat(language)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows)
const rows = (ids, signal) => ids.map(id => panel(settingRow(SETTINGS[id], signal)))

/* ---- Language. The words of this window are set when it opens, so another language needs a new one. */

const LANGUAGES = [
  { value: 'el', title: 'Ελληνικά', note: 'Καλώς ήρθατε' },
  { value: 'en', title: 'English', note: 'Welcome' },
]

/** A new window takes the place of this one. Only while nothing but the home page is open in it. */
async function speak(value) {
  await SETTINGS.language.write(value)
  if (value === language || gBrowser.tabs.length > 1 || !isHome(gBrowser.selectedBrowser)) return
  const next = OpenBrowserWindow()
  await new Promise(resolve => next.addEventListener('load', resolve, { once: true }))
  if (windowState === STATE_MAXIMIZED) next.maximize()
  else {
    next.moveTo(screenX, screenY)
    next.resizeTo(outerWidth, outerHeight)
  }
  await next.delayedStartupPromise
  window.close()
}

/* ---- The questions. `fill` gives what stands under the question and may say what happens when the
 * person goes on. A question that has nothing to ask on this computer is left out. */

const STEPS = [
  {
    id: 'welcome',
    fill({ signal }) {
      const row = choiceRow(null, LANGUAGES, speak, { look: 'cards', label: words.language })
      const show = () => row.show(SETTINGS.language.read())
      watch(SETTINGS.language.prefs, show, signal)
      show()
      return { parts: [row.element] }
    },
  },
  { id: 'look', icon: 'palette', fill: ({ signal }) => ({ parts: rows(['colours', 'pagesPlace'], signal) }) },
  {
    id: 'easy',
    icon: 'user-round',
    fill({ signal }) {
      const { easy } = SETTINGS
      const options = ['normal', 'easy'].map(value => ({ value, title: words[value], picture: value }))
      const row = choiceRow(null, options, value => easy.write(value === 'easy'), { look: 'pictures', label: words.steps.easy.title })
      const show = () => row.show(easy.read() ? 'easy' : 'normal')
      watch(easy.prefs, show, signal)
      show()
      return { parts: [panel(row.element), ...rows(['textSize'], signal)] }
    },
  },
  { id: 'bring', icon: 'folder-open', ready: ({ others }) => others.then(list => list.length), fill: ({ others }) => ({ parts: [bringList(others)] }) },
  { id: 'start', icon: 'house', fill: ({ signal }) => ({ parts: rows(['startWith', 'searchEngine'], signal) }) },
  {
    id: 'adverts',
    icon: 'shield-check',
    fill({ answers }) {
      const adverts = answer(answers, 'adverts', 'shield', words.blockAdverts, words.blockAdvertsHint)
      const always = make('ul', { className: 'guide-list', dataset: { good: true } }, ...words.always.map(line => make('li', {}, icon('check'), line)))
      return {
        parts: [panel(adverts), make('h4', {}, words.alwaysTitle), always],
        async leave() {
          const isOn = await SETTINGS.adverts.read()
          if (isOn === answers.adverts) return
          // It has to be fetched from the internet. Nobody has to wait for that here.
          SETTINGS.adverts.write(answers.adverts).catch(SETTINGS.adverts.failed)
        },
      }
    },
  },
  {
    id: 'links',
    icon: 'monitor',
    ready: ({ computer }) => computer.then(({ lacks, links }) => lacks || links === 'no'),
    async fill({ answers, computer }) {
      const { lacks, links } = await computer
      return {
        parts: [
          lacks ? panel(answer(answers, 'icon', 'monitor', words.icon, words.iconHint)) : null,
          links === 'no'
            ? panel(make('div', { className: 'set-row' }, about('external-link', words.links, isOnePress ? words.linksPress : words.linksHint), wordButton(words.chooseLinks, chooseBrowser)))
            : null,
        ],
        leave: () => (lacks && answers.icon ? addIcon() : null),
      }
    },
  },
  {
    id: 'crashes',
    icon: 'bug',
    fill({ answers }) {
      const list = (title, lines, good) =>
        make(
          'div',
          {},
          make('h4', {}, title),
          make('ul', { className: 'guide-list', dataset: { good } }, ...lines.map(line => make('li', {}, icon(good ? 'check' : 'x'), line))),
        )
      return {
        parts: [
          panel(answer(answers, 'crashes', 'bug', words.sendCrashes, words.sendCrashesHint)),
          make('div', { className: 'guide-two' }, list(words.sentTitle, words.sent, true), list(words.neverTitle, words.never, false)),
        ],
        leave() {
          SETTINGS.crashReports.write(answers.crashes)
          prefs.setBoolPref(ASKED, true)
        },
      }
    },
  },
  {
    id: 'ready',
    icon: 'circle-check',
    fill: () => ({
      parts: [
        make('ul', { className: 'guide-tips' }, ...words.tips.map(([picture, title, line]) => make('li', {}, iconTile(picture), make('div', {}, make('strong', {}, title), line)))),
      ],
    }),
  },
]

/** A switch whose answer counts when the person goes on, and not before. */
function answer(answers, name, picture, title, hint) {
  const { element, show } = switchRow(about(picture, title, hint), value => (answers[name] = value))
  show(answers[name])
  return element
}

/** The other browsers, each with a button that says what came over once it is done. */
function bringList(others) {
  const list = make('div', { className: 'set-panel' })
  const row = ({ name, person, image, bring }) => {
    const end = make('span', { className: 'set-actions' })
    const note = make('span', { className: 'set-hint' }, person)
    const press = async ({ target }) => {
      target.disabled = true
      target.textContent = text.wait
      try {
        const { favourites, visited } = await bring()
        end.replaceChildren(icon('circle-check'), text.done)
        note.textContent = words.brought(number.format(favourites), number.format(visited))
      } catch (error) {
        console.error(error)
        end.replaceChildren(wordButton(words.again, press))
        note.textContent = words.notBrought(name)
      }
    }
    end.append(wordButton(words.bring, press, { className: 'glass-button primary' }))
    return make(
      'div',
      { className: 'set-row' },
      make('span', { className: 'set-about' }, make('img', { src: image, alt: '', width: 28, height: 28 }), make('span', { className: 'set-words' }, make('strong', {}, name), note)),
      end,
    )
  }
  others.then(found => list.append(...found.map(row)))
  return list
}

/* ---- The window around the questions */

async function firstAnswers(isFirst) {
  // The first time these are on, for the person to turn off. Later they show how things are.
  if (isFirst) return { adverts: true, crashes: true, icon: true }
  return { adverts: await SETTINGS.adverts.read(), crashes: SETTINGS.crashReports.read(), icon: false }
}

async function fillGuide(win) {
  const { signal } = win.closed
  const isFirst = !prefs.getBoolPref(DONE, false)
  const facts = {
    others: otherBrowsers().catch(() => []),
    computer: Promise.all([lacksIcon(), opensLinks()]).then(([lacks, links]) => ({ lacks, links })),
  }
  let now = 0
  let leave
  let shown = new AbortController()
  signal.addEventListener('abort', () => shown.abort())

  // Each question is read out as it comes, also to somebody whose keyboard stays on the button.
  const page = make('div', { className: 'guide-page', 'aria-live': 'polite' })
  const line = make('div', { className: 'guide-line', 'aria-hidden': 'true' })
  const count = make('span', { className: 'guide-count' })
  const back = wordButton(words.back, () => go(now - 1), { className: 'glass-button guide-button' })
  const on = wordButton(words.next, next, { className: 'glass-button primary guide-button', autofocus: true })
  // A key that is held down would answer everything without anybody having read it.
  on.addEventListener('keydown', event => event.repeat && event.preventDefault())
  win.body.classList.add('guide-body')
  win.body.append(line, page, make('footer', { className: 'guide-foot' }, back, count, on))

  facts.answers = await firstAnswers(isFirst)
  const steps = [...STEPS]
  line.append(...steps.map(() => make('i')))
  // Looking at the other browsers takes a moment. By the time their question comes the answer is there.
  for (const step of STEPS.filter(({ ready }) => ready)) {
    step.ready(facts).then(isNeeded => {
      if (isNeeded || steps[now] === step) return
      const at = steps.indexOf(step)
      steps.splice(at, 1)
      line.children[at].remove()
      if (now > at) now -= 1
      count.textContent = words.of(now + 1, steps.length)
    })
  }

  async function go(to) {
    shown.abort()
    shown = new AbortController()
    const { id, icon: picture, fill } = steps[(now = to)]
    const { title, hint } = words.steps[id]
    const { signal: mine } = shown
    const content = await fill({ ...facts, signal: mine })
    if (mine.aborted) return
    leave = content.leave
    page.dataset.step = id
    page.replaceChildren(
      make(
        'header',
        {},
        picture ? iconTile(picture) : make('img', { src: 'chrome://branding/content/icon128.png', alt: '', width: 76, height: 76 }),
        make('div', {}, make('h3', {}, title), make('p', {}, hint)),
      ),
      ...content.parts.filter(Boolean),
    )
    page.scrollTop = 0
    ;[...line.children].forEach((mark, at) => mark.toggleAttribute('done', at <= now))
    count.textContent = words.of(now + 1, steps.length)
    back.hidden = now === 0
    on.textContent = now === steps.length - 1 ? words.start : words.next
  }

  async function next({ detail }) {
    // The second half of a double click belongs to the question before.
    if (detail > 1) return
    await leave?.()
    if (now < steps.length - 1) {
      await go(now + 1)
      return
    }
    prefs.setBoolPref(DONE, true)
    win.close()
  }

  signal.addEventListener('abort', () => {
    if (prefs.getBoolPref(DONE, false) || signal.reason === 'unload') return
    prefs.setBoolPref(DONE, true)
    say(words.later, { picture: 'compass', button: [text.open, openGuide] })
  })
  await go(0)
}

const guide = {
  id: 'guide',
  title: words.title,
  icon: 'compass',
  size: { width: 760, height: 720 },
  place: inTheMiddle,
  isSimple: true,
  fill: fillGuide,
}

export const openGuide = () => openWindow(guide)

/** After a reset a page asks first which pages should come back. The guide waits until somebody has answered that. */
async function pagesAreBack() {
  await SessionStore.promiseAllWindowsRestored
  // At first a page that comes back is only noted for its place in the list.
  const addressOf = tab => (tab.linkedBrowser.currentURI.spec === 'about:blank' ? JSON.parse(SessionStore.getTabState(tab)).entries.at(-1)?.url : tab.linkedBrowser.currentURI.spec)
  const isAsking = () => gBrowser.tabs.some(tab => addressOf(tab) === 'about:welcomeback')
  if (!isAsking()) return
  await new Promise(resolve => {
    const look = () => setTimeout(() => isAsking() || resolve())
    gBrowser.addTabsProgressListener({ onLocationChange: look })
    gBrowser.tabContainer.addEventListener('TabClose', look)
  })
}

/** Opens the guide by itself the very first time. It is there before the window shows itself, so its pictures do
 * not come a moment later. */
export async function welcome() {
  if (prefs.getBoolPref(DONE, false) || !toolbar.visible) return
  if (prefs.getBoolPref('browser.disableResetPrompt', false)) await pagesAreBack()
  openWindow(guide, { focus: false })
  // Firefox gives the keyboard to the address field a moment later. After that it goes to the guide.
  await delayedStartupPromise
  openGuide()
}
