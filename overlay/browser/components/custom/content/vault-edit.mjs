/* Something new in the locked file, or something in it that shall be otherwise: one field below the other, and nothing is written before somebody
 * presses the button for it. */

import { make, pictureButton, wordButton } from './make.mjs'
import { icon } from './make.mjs'
import { language, text } from './texts.mjs'
import { why, words } from './vault-words.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

/** What belongs to each kind. A name with a `*` is secret. */
const FIELDS = {
  login: ['Title', 'UserName', 'Password*', 'URL', 'otp*', 'Notes'],
  card: ['Title', 'UserName', 'Number*', 'Expiry', 'CVV*', 'PIN*', 'Notes'],
  note: ['Title', 'Notes'],
}
/** These have room for several lines. */
const LONG = ['URL', 'Notes']

const linesIn = value =>
  value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

/** `item` is one of the list, or only `{ kind }` for something new. `done` hears its number when it was kept, and nothing otherwise. */
export function fillEdit(place, item, { signal, done }) {
  const { ask } = lazy.vault
  const { kind } = item
  const isNew = !item.id
  const wrong = make('p', { className: 'set-hint set-wrong', role: 'status' })
  const fields = new Map()

  const labelOf = name => words.fields[kind === 'card' && name === 'UserName' ? 'holder' : name] ?? name

  function fieldFor(wanted, value = '') {
    const [, name, star] = /^(.*?)(\*?)$/.exec(wanted)
    const label = labelOf(name)
    const isSecret = Boolean(star)
    const properties = { 'aria-label': label, spellcheck: 'false', autocomplete: 'off' }
    const field = LONG.includes(name)
      ? make('textarea', { ...properties, rows: name === 'URL' ? Math.min(4, Math.max(1, linesIn(value).length)) : 4 })
      : make('input', { ...properties, type: isSecret ? 'password' : 'text', placeholder: name === 'Expiry' ? words.expiryExample : undefined })
    field.value = value
    fields.set(name, { field, isSecret })
    const buttons = []
    if (isSecret) {
      const eye = pictureButton('eye', `${words.show}: ${label}`, () => {
        const isShown = field.type === 'text'
        field.type = isShown ? 'password' : 'text'
        eye.replaceChildren(icon(isShown ? 'eye' : 'eye-off'))
        eye.title = eye.ariaLabel = `${isShown ? words.show : words.hide}: ${label}`
      })
      buttons.push(eye)
      if (name === 'Password')
        buttons.push(
          pictureButton('wand-sparkles', words.make, async () => {
            field.value = await ask('password', { length: 20 }).catch(() => field.value)
            if (field.type === 'password') eye.click()
          }),
        )
    }
    const hint = { URL: words.sitesHint, otp: words.otpHint, Password: isNew ? words.makeHint : null }[name]
    return make(
      'label',
      { className: 'vault-field' },
      make('span', { className: 'vault-label' }, label),
      make('span', { className: 'vault-input' }, make('span', { className: 'glass-search' }, field), ...buttons),
      hint ? make('small', { className: 'set-hint' }, hint) : null,
    )
  }

  async function keep() {
    wrong.textContent = ''
    const value = name => fields.get(name)?.field.value ?? ''
    const sites = linesIn(value('URL'))
    if (!value('Title').trim() && !sites.length) {
      wrong.textContent = words.needsName
      return fields.get('Title').field.focus()
    }
    go.disabled = true
    const change = {
      fields: Object.fromEntries([...fields].filter(([name]) => name !== 'URL').map(([name, { field, isSecret }]) => [name, { value: LONG.includes(name) || isSecret ? field.value : field.value.trim(), isSecret }])),
      ...(fields.has('URL') && { sites }),
      ...(isNew && { ours: { kind } }),
    }
    try {
      const id = isNew ? (await ask('add', { all: [change] }))[0] : item.id
      if (!isNew) await ask('change', { all: [[id, change]] })
      // Only the program knows whether it can make codes out of this.
      if (value('otp') && !(await ask('code', { id }).catch(() => null))) say(words.otpWrong, { picture: 'triangle-alert' })
      if (!signal.aborted) done(id)
    } catch (error) {
      console.error(error)
      wrong.textContent = why(error.wrong)
      go.disabled = false
    }
  }

  const go = make('button', { type: 'submit', className: 'glass-button primary' }, words.save)
  const form = make('form', { className: 'vault-form', on: { submit: event => (event.preventDefault(), keep()) } })
  form.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    // Only this goes, and not the whole window.
    event.preventDefault()
    done()
  })
  const foot = make('div', { className: 'people-foot' }, wordButton(text.cancel, () => done()), go)

  async function begin() {
    const known = isNew ? {} : await ask('fields', { id: item.id })
    if (signal.aborted) return
    const usual = FIELDS[kind] ?? FIELDS.login
    const names = new Set(usual.map(name => name.replace('*', '')))
    // What other programs have added can be changed here as well.
    const more = Object.entries(known).filter(([name, { value }]) => value && !names.has(name) && !name.startsWith('KP2A_URL') && name !== 'URL')
    const valueOf = name => (name === 'URL' ? (item.sites ?? []).join('\n') : (known[name]?.value ?? ''))
    form.append(make('h3', {}, isNew ? words.new[kind] : words.edit), ...usual.map(name => fieldFor(name, valueOf(name.replace('*', '')))), ...more.map(([name, { value, isSecret }]) => fieldFor(name + (isSecret ? '*' : ''), value)), wrong, foot)
    place.replaceChildren(form)
    fields.get('Title').field.focus()
  }
  form.lang = language
  begin().catch(error => {
    console.error(error)
    done()
  })
}
