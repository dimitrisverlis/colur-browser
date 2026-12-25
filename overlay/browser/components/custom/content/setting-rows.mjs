/* How each kind of setting is drawn. The settings window, the menu and the box all show the same rows,
 * so that a switch looks and works the same wherever somebody meets it. */

import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { change, SETTINGS } from './setting-list.mjs'
import { SETTING_TEXTS } from './setting-texts.mjs'
import { language, text } from './texts.mjs'
import { begins, matches } from './words.mjs'

export const words = SETTING_TEXTS[language]

/** Small words such as «κάθε» and «που» say nothing about what a setting is for. */
const telling = title => title.split(' ').filter(word => word.length > 4).join(' ')

/** 2 when the name of a setting or another word for it begins like this, 1 when its texts have it somewhere. */
function fits(search, { id, section }) {
  const { title, hint = '', options = {}, words: others = '' } = words[id]
  const names = Object.values(options).join(' ')
  if (begins(search, `${telling(title)} ${names} ${others}`)) return 2
  return matches(search, [title, hint, others, names, words.sections[section]].join(' ')) ? 1 : 0
}

/** The settings with these words, the best ones first. With `onlyBest` those that merely mention them stay away. */
export const findSettings = (search, { onlyBest = false } = {}) =>
  Object.values(SETTINGS)
    .map(setting => [setting, fits(search, setting)])
    .filter(([, fit]) => fit > (onlyBest ? 1 : 0))
    .sort(([, a], [, b]) => b - a)
    .map(([setting]) => setting)

/** Calls `show` whenever one of these settings changes, for as long as the signal allows. */
export function watch(names, show, signal) {
  for (const name of names) {
    const seen = () => signal.aborted || show()
    Services.prefs.addObserver(name, seen)
    signal.addEventListener('abort', () => Services.prefs.removeObserver(name, seen))
  }
}

export const about = (picture, title, hint) =>
  make(
    'span',
    { className: 'set-about' },
    iconTile(picture),
    make('span', { className: 'set-words' }, make('strong', {}, title), hint ? make('span', { className: 'set-hint' }, hint) : null),
  )

/** Some settings have one more sentence, for whoever it matters to. */
const aboutSetting = ({ id, icon: picture, hasMore }) => about(picture, words[id].title, [words[id].hint, hasMore?.() && words[id].more].filter(Boolean).join(' '))

/** A whole row that works as one switch. `set(value)` may take its time. When it does not work out, the switch goes
 * back to where it was, and `failed` says so. */
export function switchRow(parts, set, { slow = false, failed } = {}) {
  const element = make(
    'button',
    {
      type: 'button',
      role: 'switch',
      className: 'set-row',
      on: {
        async click() {
          const value = element.ariaChecked !== 'true'
          element.ariaChecked = String(value)
          element.toggleAttribute('busy', slow)
          try {
            await set(value)
          } catch (error) {
            console.error(error)
            element.ariaChecked = String(!value)
            failed?.()
          } finally {
            element.removeAttribute('busy')
          }
        },
      },
    },
    parts,
    make('span', { className: 'set-track', 'aria-hidden': 'true' }),
  )
  return { element, show: value => (element.ariaChecked = String(Boolean(value))) }
}

/** One out of a few. `options` holds { value, title, note, image, picture }. */
export function choiceRow(parts, options, set, { look = 'pills', label } = {}) {
  const choices = make('span', { className: 'set-choices', role: 'radiogroup', 'aria-label': label })
  const element = make('div', { className: 'set-row', dataset: { look } }, parts, choices)
  const fill = list => {
    // So many do not fit next to the words that say what they are for.
    element.toggleAttribute('many', list.length > 3)
    choices.append(
      ...list.map(({ value, title, note, image, picture }) =>
        make(
          'button',
          { type: 'button', role: 'radio', className: 'set-choice', dataset: { value }, on: { click: () => set(value) } },
          picture ? make('span', { className: 'set-picture', dataset: { picture } }) : null,
          image ? make('img', { src: image, alt: '', width: 16, height: 16 }) : null,
          make('span', {}, title, note ? make('small', {}, note) : null),
        ),
      ),
    )
  }
  const ready = Promise.resolve(options).then(fill)
  return {
    element,
    async show(value) {
      await ready
      for (const choice of choices.children) choice.ariaChecked = String(choice.dataset.value === value)
    },
  }
}

/** Smaller and bigger. */
export function stepsRow(parts, steps, set, name = String) {
  let now
  const go = by => set(steps[steps.indexOf(now) + by])
  const less = pictureButton('minus', text.smaller, () => go(-1))
  const more = pictureButton('plus', text.bigger, () => go(1))
  const shown = make('output')
  return {
    element: make('div', { className: 'set-row' }, parts, make('span', { className: 'set-steps' }, less, shown, more)),
    show(value) {
      now = steps.reduce((near, step) => (Math.abs(step - value) < Math.abs(near - value) ? step : near))
      shown.value = name(value)
      less.disabled = now === steps[0]
      more.disabled = now === steps.at(-1)
    },
  }
}

/** What is pressed often makes way for something else in the same place. So in this part a key that is held down presses only
 * once, and the second half of a double click presses nothing. */
export function pressOnce(part, signal) {
  const first = { capture: true, signal }
  part.addEventListener('keydown', event => event.repeat && event.key === 'Enter' && event.preventDefault(), first)
  part.addEventListener('click', event => event.detail > 1 && event.stopImmediatePropagation(), first)
  return part
}

/** Whoever presses Enter again and again, as in every installer, has not read what comes next. So for a moment after it was
 * drawn a button that begins something large hears only the mouse. */
const LOOKING = 1000
export function onceRead(press) {
  const since = performance.now()
  return event => (event.detail || performance.now() - since > LOOKING ? press(event) : undefined)
}

/** How long a question has to stand there before somebody can say yes to it. */
const READING = 600

/** A button that asks once more, in the same place, before it does what cannot be undone. When the question alone does not say
 * enough, `tell` gives a part that does and perhaps a better question: [part, question]. Until there is an answer that part takes
 * the place of `line`. Meanwhile it is marked as `asking`, so that nobody draws it anew, and says afterwards that it was `answered`. */
export function sureButton(label, question, work, { danger = true, line, tell } = {}) {
  const place = pressOnce(make('span', { className: 'set-actions' }))
  const first = wordButton(label, ask)
  let isAsking = false
  let told = null
  const usual = () => {
    told?.replaceWith(line)
    told = null
    isAsking = false
    place.replaceChildren(first)
    place.removeAttribute('asking')
    place.dispatchEvent(new CustomEvent('answered', { bubbles: true }))
  }
  const no = wordButton(text.no, () => {
    usual()
    first.focus()
  })
  async function ask() {
    if (isAsking) return
    isAsking = true
    place.setAttribute('asking', '')
    let words = question
    if (tell) {
      try {
        ;[told, words = question] = await tell()
      } catch (error) {
        console.error(error)
        place.replaceChildren(icon('triangle-alert'), text.failed)
        setTimeout(usual, 2500)
        return
      }
      line.replaceWith(told)
    }
    const yes = wordButton(
      words,
      async () => {
        yes.disabled = true
        no.disabled = true
        let end = [icon('circle-check'), text.done]
        try {
          await work()
        } catch (error) {
          console.error(error)
          end = [icon('triangle-alert'), text.failed]
        }
        place.replaceChildren(...end)
        setTimeout(usual, 2500)
      },
      { className: danger ? 'glass-button danger' : 'glass-button primary', disabled: true },
    )
    // It lies where the first button was, so the second half of a double click would land on it.
    setTimeout(() => (yes.disabled = false), READING)
    no.disabled = false
    for (const button of told ? [no, yes] : []) button.ariaDescribedByElements = [told]
    // Whoever has gone on to something else meanwhile stays there.
    const isHere = !tell || place.closest('.glass-window')?.matches(':focus-within')
    place.replaceChildren(no, yes)
    if (isHere) no.focus()
  }
  usual()
  return place
}

const KINDS = {
  switch: setting => switchRow(aboutSetting(setting), value => change(setting, value), setting),

  cards(setting, { small }) {
    const { title, options: names, notes } = words[setting.id]
    const options =
      typeof setting.options === 'function'
        ? setting.options()
        : setting.options.map(value => ({
            value,
            title: names[value],
            note: small ? null : notes?.[value],
            picture: setting.pictures && !small ? value : null,
          }))
    const look = small ? 'pills' : setting.pictures ? 'pictures' : notes ? 'cards' : 'pills'
    return choiceRow(aboutSetting(setting), options, value => change(setting, value), { look, label: title })
  },

  steps: setting => stepsRow(aboutSetting(setting), setting.steps, value => change(setting, value), setting.show),

  folder(setting) {
    const path = make('span', { className: 'set-hint' })
    const parts = aboutSetting(setting)
    parts.querySelector('.set-words').append(path)
    const choose = wordButton(text.choose, async () => {
      const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
      picker.init(window.browsingContext, words[setting.id].title, Ci.nsIFilePicker.modeGetFolder)
      if ((await new Promise(resolve => picker.open(resolve))) === Ci.nsIFilePicker.returnOK) change(setting, picker.file.path)
    })
    return { element: make('div', { className: 'set-row' }, parts, choose), show: value => (path.textContent = value) }
  },

  actions(setting) {
    const buttons = Object.entries(words[setting.id].actions).map(([name, label]) =>
      setting.sure ? sureButton(label, `${text.yesForget}: ${label}`, setting.actions[name]) : wordButton(label, setting.actions[name]),
    )
    return { element: make('div', { className: 'set-row' }, aboutSetting(setting), make('span', { className: 'set-actions' }, ...buttons)), show() {} }
  },
}

const restart = () => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart)

/** The row of one setting. It follows the setting, wherever that is changed, until the signal ends it. */
export function settingRow(setting, signal, { small = false } = {}) {
  const { element, show } = KINDS[setting.kind](setting, { small })
  element.dataset.setting = setting.id
  if (!setting.read) return element

  const needsRestart = setting.restart
    ? make('div', { className: 'set-restart', hidden: true }, text.needsRestart, wordButton(text.restartNow, restart, { className: 'glass-button primary' }))
    : null
  const first = setting.read()
  const refresh = async () => {
    const value = await setting.read()
    if (signal.aborted) return
    show(value)
    if (needsRestart) needsRestart.hidden = value === (await first)
  }
  watch(setting.prefs ?? ['custom.settings.changes'], refresh, signal)
  refresh()
  return needsRestart ? make('div', { className: 'set-with-restart' }, element, needsRestart) : element
}
