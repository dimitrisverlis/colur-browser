/* How each kind of setting is drawn. The settings window, the menu and the box all show the same rows,
 * so that a switch looks and works the same wherever somebody meets it. */

import { arrangeRow } from './arrange-row.mjs'
import { backdropRow } from './backdrop.mjs'
import { openUnder, part } from './list.mjs'
import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { UNCHANGED } from './setting-kinds.mjs'
import { change, isHere, SETTINGS, settingWords as words } from './setting-list.mjs'
import { text } from './texts.mjs'
import { themeRow } from './theme-row.mjs'
import { say } from './toast.mjs'
import { begins, matches } from './words.mjs'

export { words }

/** Small words such as «κάθε» and «που» say nothing about what a setting is for. */
const telling = title => title.split(' ').filter(word => word.length > 4).join(' ')

/** 2 when the name of something in the settings or another word for it begins like this, 1 when its texts have it somewhere. */
export function fits(search, section, { title, hint = '', options = {}, words: others = '' }) {
  const names = Object.values(options).join(' ')
  if (begins(search, `${telling(title)} ${names} ${others}`)) return 2
  return matches(search, [title, hint, others, names, words.sections[section]].join(' ')) ? 1 : 0
}

/** The settings with these words, the best ones first. With `onlyBest` those that merely mention them stay away. */
export const findSettings = (search, { onlyBest = false } = {}) =>
  Object.values(SETTINGS)
    .filter(isHere)
    .map(setting => [setting, fits(search, setting.section, words[setting.id])])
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

/** The names of what can be chosen for a setting: { value, title, note, image, picture }. A choice without a name of its own is called by the
 * word that its words have for it, or, when it is empty, by the one for none. */
async function optionsOf(setting) {
  const { options: names = {}, notes, none } = words[setting.id]
  const all = typeof setting.options === 'function' ? await setting.options() : setting.options.map(value => ({ value }))
  return all.map(one => ({ ...one, title: one.title ?? names[one.name ?? one.value] ?? none, note: notes?.[one.value] }))
}

/** A button that shows what is chosen, and opens all the others below it. */
export function listRow(parts, options, set, { label } = {}) {
  const shown = make('span')
  let all = options()
  let now
  const button = make('button', { type: 'button', className: 'glass-button set-list', 'aria-haspopup': 'menu', on: { click: open } }, shown, icon('chevron-down'))
  async function open() {
    all = options()
    const lines = (await all).map(({ value, title }) => ({ icon: value === now ? 'check' : null, words: title, checked: value === now, press: () => set(value) }))
    openUnder(button, [part({ id: 'choices', lines })])
  }
  return {
    element: make('div', { className: 'set-row' }, parts, button),
    async show(value) {
      now = value
      shown.textContent = (await all).find(one => one.value === value)?.title ?? (value || '–')
      button.ariaLabel = `${label}: ${shown.textContent}`
    },
  }
}

/** Several things, each of which can be there or not. `set` gets the words of all that are. */
export function checksRow(parts, options, set, { label } = {}) {
  const choices = make('span', { className: 'set-choices', role: 'group', 'aria-label': label })
  const element = make('div', { className: 'set-row' }, parts, choices)
  const isOn = one => one.ariaChecked === 'true'
  const ready = Promise.resolve(options).then(list => {
    element.toggleAttribute('many', list.length > 2)
    choices.append(
      ...list.map(({ value, title }) =>
        make('button', { type: 'button', role: 'checkbox', className: 'set-choice', dataset: { value }, on: { click: ({ currentTarget }) => set([...choices.children].filter(one => isOn(one) !== (one === currentTarget)).map(({ dataset }) => dataset.value).join(' ')) } }, title),
      ),
    )
  })
  return {
    element,
    async show(value) {
      await ready
      const wanted = value.split(' ')
      for (const one of choices.children) one.ariaChecked = String(wanted.includes(one.dataset.value))
    },
  }
}

/** A field for words. `understand` makes a value out of them, or nothing when they make no sense. `ready` gives what a button puts there. */
export function fieldRow(parts, { label, example, wrong, button: named }, { understand, ready }, set) {
  const field = make('input', { type: 'text', placeholder: example, spellcheck: 'false', 'aria-label': label })
  const note = make('span', { className: 'set-hint set-wrong', role: 'status' })
  let shown = ''
  let isSaving = false
  const save = async () => {
    const written = field.value.trim()
    const value = written && understand(written)
    const isWrong = Boolean(written) && !value
    note.textContent = isWrong ? wrong : ''
    if (isWrong) return
    isSaving = true
    try {
      await set(value)
    } finally {
      isSaving = false
    }
  }
  field.addEventListener('change', save)
  const fill = named
    ? wordButton(named, () => {
        const value = ready()
        if (!value) return
        field.value = value
        save()
      })
    : null
  parts.querySelector('.set-words').append(note)
  return {
    element: make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, make('span', { className: 'glass-search' }, field), fill)),
    show(value) {
      // Whoever is just writing something else there keeps it.
      if (field === document.activeElement && field.value !== shown && !isSaving) return
      field.value = shown = value
    },
  }
}

/** Some out of many, perhaps in an order. `set` gets the words of all of them. */
export function severalRow(parts, options, set, { label, add, isOrdered, nameOf = String }) {
  const chosen = make('span', { className: 'set-choices', role: 'list', 'aria-label': label })
  let all = null
  let now = []
  const save = list => set(list.join(' '))
  const more = wordButton(add, async () => {
    all ??= await options()
    const lines = all.filter(({ value }) => !now.includes(value)).map(({ value, title }) => ({ words: title, press: () => save([...now, value]) }))
    openUnder(more, [part({ id: 'choices', lines })])
  })
  more.prepend(icon('plus'))
  return {
    element: make('div', { className: 'set-row', many: true }, parts, make('span', { className: 'set-several' }, chosen, more)),
    async show(value) {
      now = value.split(' ').filter(Boolean)
      if (now.length) all ??= await options()
      const titleOf = one => all.find(other => other.value === one)?.title ?? nameOf(one)
      chosen.replaceChildren(
        ...now.map((one, at) =>
          make(
            'span',
            { className: 'set-one', role: 'listitem' },
            isOrdered && now.length > 1 ? make('b', {}, String(at + 1)) : null,
            titleOf(one),
            isOrdered && at ? pictureButton('arrow-left', `${text.earlier}: ${titleOf(one)}`, () => save(now.with(at, now[at - 1]).with(at - 1, one))) : null,
            pictureButton('x', `${text.remove}: ${titleOf(one)}`, () => save(now.filter(other => other !== one))),
          ),
        ),
      )
    },
  }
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

/** What to say when one did not work out. */
const failedOf = ({ id, failed }) => failed ?? (words[id].failed ? () => say(words[id].failed, { picture: 'info' }) : undefined)

/** Whatever could not be changed is shown again as it is. */
const changing = (setting, row) => async value => {
  await change(setting, value)
  row().show(await setting.read())
}

const KINDS = {
  switch(setting) {
    // Somebody can have thought better of it on the way, and then the switch goes back. Otherwise it stays as they have pressed it: some programs take a
    // moment before they say the same.
    const set = async value => (await change(setting, value)) === UNCHANGED && row.show(!value)
    const row = switchRow(aboutSetting(setting), set, { slow: setting.slow, failed: failedOf(setting) })
    return row
  },

  cards(setting, { small, isAsked }) {
    const { title, notes } = words[setting.id]
    const options = optionsOf(setting).then(all => all.map(one => ({ ...one, note: small ? null : one.note, picture: setting.pictures && !small ? one.value : null })))
    const look = small ? 'pills' : setting.pictures ? 'pictures' : notes ? 'cards' : 'pills'
    return choiceRow(isAsked ? null : aboutSetting(setting), options, value => change(setting, value), { look, label: title })
  },

  themes: (setting, { small, isAsked }) => themeRow(isAsked ? null : aboutSetting(setting), words[setting.id], value => change(setting, value), { small, lastOwn: setting.lastOwn }),

  arrangements: (setting, { small, isAsked }) => arrangeRow(isAsked ? null : aboutSetting(setting), words[setting.id], setting, value => change(setting, value), { small }),

  backdrop: (setting, { isAsked }) => backdropRow(isAsked ? null : aboutSetting(setting)),

  list: setting => listRow(aboutSetting(setting), () => optionsOf(setting), value => change(setting, value), { label: words[setting.id].title }),

  checks(setting) {
    const row = checksRow(aboutSetting(setting), optionsOf(setting), changing(setting, () => row), { label: words[setting.id].title })
    return row
  },

  field(setting) {
    const { title, example, wrong, ready } = words[setting.id]
    const row = fieldRow(aboutSetting(setting), { label: title, example, wrong, button: ready }, setting, changing(setting, () => row))
    return row
  },

  several(setting) {
    const { title, add } = words[setting.id]
    const row = severalRow(aboutSetting(setting), () => optionsOf(setting), changing(setting, () => row), { label: title, add, isOrdered: setting.isOrdered, nameOf: setting.nameOf })
    return row
  },

  /** How something is that only another program can change, and a way there. */
  state(setting) {
    const { states, press } = words[setting.id]
    const now = make('span', { className: 'set-hint' })
    const parts = aboutSetting(setting)
    parts.querySelector('.set-words').append(now)
    const button = wordButton(press, setting.press)
    const element = make('div', { className: 'set-row', hidden: true }, parts, button)
    return {
      element,
      show(value) {
        element.hidden = !value
        button.hidden = value === 'yes'
        now.textContent = states[value] ?? ''
      },
    }
  },

  /** Keys that are pressed together. `names` says them for people, and `pressed` makes the value out of what somebody has pressed. */
  keys(setting) {
    const { press, wrong, back: asAtFirst } = words[setting.id]
    const parts = aboutSetting(setting)
    const note = make('span', { className: 'set-hint set-wrong', role: 'status' })
    parts.querySelector('.set-words').append(note)
    let now = ''
    const show = () => {
      field.textContent = setting.names(now)
      field.removeAttribute('listening')
      back.hidden = now === setting.usual
    }
    const set = async value => {
      note.textContent = ''
      try {
        await change(setting, value)
        now = value
      } catch (error) {
        console.error(error)
        note.textContent = wrong
      }
      show()
    }
    const field = make('button', {
      type: 'button',
      className: 'glass-button set-keys',
      on: {
        click() {
          field.toggleAttribute('listening', true)
          field.textContent = press
        },
        blur: show,
        keydown(event) {
          if (!field.hasAttribute('listening') || (event.key === 'Tab' && !event.ctrlKey && !event.altKey)) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Escape') return show()
          const value = setting.pressed(event)
          return value ? set(value) : undefined
        },
      },
    })
    const back = pictureButton('rotate-ccw', asAtFirst, () => set(setting.usual))
    return {
      element: make('div', { className: 'set-row' }, parts, make('span', { className: 'set-actions' }, field, back)),
      show(value) {
        now = value
        show()
      },
    }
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
    const { actions, sure } = words[setting.id]
    const buttons = Object.entries(actions).map(([name, label]) => (setting.sure ? sureButton(label, sure, setting.actions[name]) : wordButton(label, () => setting.actions[name]())))
    return { element: make('div', { className: 'set-row' }, aboutSetting(setting), make('span', { className: 'set-actions' }, ...buttons)), show() {} }
  },
}

const restart = () => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart)

/** The row of one setting. It follows the setting, wherever that is changed, until the signal ends it. A choice can stand without its name below a
 * question that `isAsked` about it. */
export function settingRow(setting, signal, { small = false, isAsked = false } = {}) {
  const { element, show } = KINDS[setting.kind](setting, { small, isAsked })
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
