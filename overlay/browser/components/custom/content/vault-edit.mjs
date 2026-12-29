/* Something new in the locked file, or something in it that shall be otherwise: one field below the other, and nothing is written before somebody
 * presses the button for it. Only what they have changed is written then, so that nothing goes that has come from another device meanwhile. */

import { icon, make, pictureButton, wordButton } from './make.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { countryCode, countryName } from './vault-countries.mjs'
import { chooseSquare } from './vault-square.mjs'
import { why, words } from './vault-words.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

/** What belongs to each kind. A name with a `*` is secret. */
const FIELDS = {
  login: ['Title', 'UserName', 'Password*', 'URL', 'otp*', 'Notes', 'Tags'],
  card: ['Title', 'UserName', 'Number*', 'Expiry', 'CVV*', 'PIN*', 'Notes', 'Tags'],
  address: ['Title', 'UserName', 'Street', 'PostalCode', 'City', 'State', 'Country', 'Phone', 'Email', 'Organization', 'Notes', 'Tags'],
  note: ['Title', 'Notes', 'Tags'],
}
/** These have room for several lines, and so many are seen at first. */
const LONG = { URL: 1, Notes: 4, Street: 2 }
/** They are no fields in the file, and stand in places of their own there. */
const ELSEWHERE = ['URL', 'Tags']
/** Names that mean something to a program, so nobody can give them to a field of their own. */
const TAKEN = /^(Title|UserName|Password|URL|Tags|Notes|otp|KP2A_URL.*|KP.._.*|_etm_.*|TimeOtp-.*|HmacOtp-.*)$/i

const linesIn = value =>
  value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

/** Each of them once, however somebody has written them. */
const tagsIn = value => [...new Set(value.split(/[,;\n]/).map(tag => tag.trim()).filter(Boolean))]

/* ---- How somebody likes their new passwords */

const WISH = 'custom.vault.make'
const LENGTHS = [12, 16, 20, 24, 32, 48, 64]
function wishNow() {
  try {
    const { length, hasSigns, words: count } = JSON.parse(Services.prefs.getStringPref(WISH, '{}'))
    return { length: LENGTHS.includes(length) ? length : 20, hasSigns: hasSigns !== false, words: count ? 4 : 0, language }
  } catch {
    return { length: 20, hasSigns: true, words: 0, language }
  }
}

/** A few choices below the field, as soon as a password was made there. `again` makes another one. */
function wishes(again) {
  const change = more => {
    Services.prefs.setStringPref(WISH, JSON.stringify({ ...wishNow(), ...more }))
    show()
    again()
  }
  const length = by => () => change({ length: LENGTHS[LENGTHS.indexOf(wishNow().length) + by] })
  const [less, more] = [pictureButton('minus', words.shorter, length(-1)), pictureButton('plus', words.longer, length(1))]
  const shown = make('output')
  const steps = make('span', { className: 'set-steps' }, less, shown, more)
  const check = (label, press) => make('button', { type: 'button', role: 'checkbox', className: 'set-choice', on: { click: press } }, label)
  const signs = check(words.signs, () => change({ hasSigns: !wishNow().hasSigns }))
  const inWords = check(words.inWords, () => change({ words: wishNow().words ? 0 : 4 }))
  function show() {
    const wish = wishNow()
    shown.value = words.letters(wish.length)
    less.disabled = wish.length === LENGTHS[0]
    more.disabled = wish.length === LENGTHS.at(-1)
    signs.ariaChecked = String(wish.hasSigns)
    inWords.ariaChecked = String(Boolean(wish.words))
    steps.hidden = signs.hidden = Boolean(wish.words)
  }
  show()
  return make('span', { className: 'set-choices vault-wishes' }, steps, signs, inWords)
}

/** `item` is one of the list, or only `{ kind }` for something new. `done` hears its number when it was kept, and nothing otherwise. `draft` is what
 * somebody had written here before (see `draft()`). Gives back what whoever wants something else in this place has to know: { isChanged, askFirst, draft }. */
export function fillEdit(place, item, { signal, done, draft }) {
  const { ask } = lazy.vault
  const { kind } = item
  const isNew = !item.id
  const wrong = make('p', { className: 'set-hint set-wrong', role: 'status' })
  /** Each field with what stood in it at the beginning. */
  const fields = new Map()
  /** Fields with a name that somebody has just given them. */
  const own = []

  const labelOf = name => words.fields[name === 'UserName' ? ({ card: 'holder', address: 'person' }[kind] ?? name) : name] ?? name

  function fieldFor(wanted, value = '') {
    const [, name, star] = /^(.*?)(\*?)$/.exec(wanted)
    const label = labelOf(name)
    const isSecret = Boolean(star)
    const properties = { 'aria-label': label, spellcheck: 'false', autocomplete: 'off' }
    // A field for one line would throw the ends of all others away.
    const isLong = name in LONG || value.includes('\n')
    const rows = Math.min(8, Math.max(LONG[name] ?? 1, linesIn(value).length))
    const field = isLong
      ? make('textarea', { ...properties, rows, className: isSecret ? 'vault-hidden' : undefined })
      : make('input', { ...properties, type: isSecret ? 'password' : 'text', placeholder: name === 'Expiry' ? words.expiryExample : undefined })
    field.value = value
    // What the field makes of it, such as another end of a line, is no change.
    fields.set(name, { field, isSecret, before: field.value })
    const line = make('label', { className: 'vault-field' }, make('span', { className: 'vault-label' }, label))
    // The eye in a secret field comes from the engine.
    const makeOne = async () => {
      field.value = await ask('password', wishNow()).catch(() => field.value)
      field.revealPassword = true
    }
    let choices = null
    const maker = pictureButton('wand-sparkles', words.make, () => {
      makeOne()
      if (!choices) line.after((choices = wishes(makeOne)))
    })
    const hint = { URL: words.sitesHint, otp: words.otpHint, Tags: words.tagsHint, Password: isNew ? words.makeHint : null }[name]
    // Most sites show a picture first, for the camera of a phone.
    const square = pictureButton('scan-text', words.square.title, async () => {
      const found = await chooseSquare(square)
      if (!found || signal.aborted) return
      field.value = found
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.focus()
    })
    line.append(make('span', { className: 'vault-input' }, make('span', { className: 'glass-search' }, field), { Password: maker, otp: square }[name] ?? ''), ...(hint ? [make('small', { className: 'set-hint' }, hint)] : []))
    return line
  }

  /** One more, with a name of theirs. */
  function ownField({ name = '', value = '', isSecret = false } = {}) {
    const title = make('input', { type: 'text', 'aria-label': words.ownName, placeholder: words.ownName, spellcheck: 'false', autocomplete: 'off' })
    const field = make('textarea', { rows: 1, 'aria-label': words.ownValue, placeholder: words.ownValue, spellcheck: 'false', autocomplete: 'off' })
    const secret = make('button', { type: 'button', role: 'checkbox', className: 'set-choice', 'aria-checked': String(isSecret), on: { click: () => (secret.ariaChecked = String(secret.ariaChecked !== 'true')) } }, words.ownSecret)
    title.value = name
    field.value = value
    const one = { title, field, isSecret: () => secret.ariaChecked === 'true' }
    own.push(one)
    const line = make('div', { className: 'vault-field vault-own' }, make('span', { className: 'glass-search' }, title), make('span', { className: 'vault-input' }, make('span', { className: 'glass-search' }, field), make('span', { className: 'set-choices' }, secret)))
    moreFields.before(line)
    return title
  }

  const isOther = ({ field, before }) => field.value !== before
  const ownNow = () => own.map(({ title, field, isSecret }) => ({ name: title.value.trim(), value: field.value, isSecret: isSecret() })).filter(({ value }) => value.trim())
  const isChanged = () => [...fields.values()].some(isOther) || ownNow().length > 0

  /** Resolves with whether it was kept. */
  async function keep() {
    wrong.textContent = ''
    const value = name => fields.get(name)?.field.value ?? ''
    const sites = linesIn(value('URL'))
    const complain = (sentence, field) => {
      wrong.textContent = sentence
      field.focus()
      return false
    }
    if (!value('Title').trim() && !sites.length) return complain(words.needsName, fields.get('Title').field)
    const more = ownNow()
    const isTaken = ({ name }, at) => !name || TAKEN.test(name) || fields.has(name) || more.findIndex(one => one.name === name) !== at
    const bad = more.findIndex(isTaken)
    if (bad >= 0) return complain(more[bad].name ? words.ownTaken(more[bad].name) : words.ownNeedsName, own.filter(({ field }) => field.value.trim())[bad].title)

    const wanted = [...fields].filter(([name, one]) => !ELSEWHERE.includes(name) && (isNew ? one.field.value : isOther(one)))
    const hasOther = name => fields.has(name) && (isNew || isOther(fields.get(name)))
    const [hasOtherSites, hasOtherTags] = ELSEWHERE.map(hasOther)
    const tags = tagsIn(value('Tags'))
    if (!isNew && !wanted.length && !more.length && !hasOtherSites && !hasOtherTags) return over(item.id)
    go.disabled = true
    const valueIn = (name, { field, isSecret }) => {
      if (kind === 'address' && name === 'Country') return countryCode(field.value)
      return field.localName === 'textarea' || isSecret ? field.value : field.value.trim()
    }
    const written = some =>
      Object.fromEntries([
        ...some.map(([name, one]) => [name, { value: valueIn(name, one), isSecret: one.isSecret }]),
        ...more.map(({ name, value: words_, isSecret }) => [name, { value: words_, isSecret }]),
      ])
    const change = { fields: written(wanted), ...(hasOtherSites && { sites }), ...(hasOtherTags && { tags }), ...(isNew && { ours: { kind } }) }
    /** Everything that stands here, as if it were new. */
    const whole = () => ({ fields: written([...fields].filter(([name, one]) => !ELSEWHERE.includes(name) && one.field.value)), sites, tags, ours: { kind } })
    try {
      if (item.ours?.login && 'Password' in change.fields) {
        // As it stands there now: meanwhile somebody can have taken a program its permission.
        const { ours } = (await lazy.vault.items()).find(({ id }) => id === item.id) ?? item
        change.ours = { ...ours, login: { ...ours.login, changed: Date.now() } }
      }
      let { id } = item
      if (isNew) [id] = await ask('add', { all: [change] })
      else if (!(await ask('change', { all: [[id, change]] }))) {
        // Another device has deleted it for good while somebody was writing here. Theirs is the later word about it.
        ;[id] = await ask('add', { all: [whole()] })
        say(words.keptAnew, { picture: 'info' })
        // And this one lies in the bin since.
      } else if ((await lazy.vault.items()).find(one => one.id === id)?.isGone) await ask('bringBack', { ids: [id] })
      // Only the program knows whether it can make codes out of this.
      if (value('otp') && !(await ask('code', { id }).catch(() => null))) say(words.otpWrong, { picture: 'triangle-alert' })
      return over(id)
    } catch (error) {
      console.error(error)
      wrong.textContent = why(error.wrong)
      go.disabled = false
      return false
    }
  }
  function over(id) {
    if (!signal.aborted) done(id)
    return true
  }

  const go = make('button', { type: 'submit', className: 'glass-button primary' }, words.save)
  const form = make('form', { className: 'vault-form', on: { submit: event => (event.preventDefault(), keep()) } })
  const moreFields = wordButton(words.ownAdd, () => ownField().focus(), { className: 'glass-button vault-more' })
  moreFields.prepend(icon('plus'))
  const usualFoot = [wordButton(text.cancel, () => done()), go]
  const foot = make('div', { className: 'people-foot' }, ...usualFoot)

  /** Somebody turns to something else and has not kept what they wrote. Nothing of it goes before they have answered. */
  function askFirst(next) {
    if (!isChanged()) return next()
    const yes = wordButton(words.save, async () => (foot.replaceChildren(...usualFoot), (await keep()) && next()), { className: 'glass-button primary' })
    foot.replaceChildren(make('strong', { className: 'vault-question', role: 'alert' }, words.keepIt), wordButton(text.no, next), yes)
    foot.scrollIntoView({ block: 'nearest' })
    return yes.focus()
  }
  // Whoever goes on writing has answered, too.
  form.addEventListener('input', () => foot.contains(go) || foot.replaceChildren(...usualFoot))
  form.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    // Only this goes, and not the whole window.
    event.preventDefault()
    askFirst(() => done())
  })

  async function begin() {
    const known = isNew ? {} : await ask('fields', { id: item.id })
    if (signal.aborted) return
    const usual = FIELDS[kind] ?? FIELDS.login
    const names = new Set(usual.map(name => name.replace('*', '')))
    // What other programs have added can be changed here as well.
    const more = Object.entries(known).filter(([name, { value }]) => value && !names.has(name) && !/^(KP2A_URL|KP.._PASSKEY_)/.test(name) && !ELSEWHERE.includes(name))
    const valueOf = name => {
      if (name === 'URL') return (item.sites ?? []).join('\n')
      if (name === 'Tags') return (item.tags ?? []).join(', ')
      const value = known[name]?.value ?? ''
      return kind === 'address' && name === 'Country' ? countryName(value) : value
    }
    form.append(make('h3', {}, isNew ? words.new[kind] : words.edit), ...usual.map(name => fieldFor(name, valueOf(name.replace('*', '')))), ...more.map(([name, { value, isSecret }]) => fieldFor(name + (isSecret ? '*' : ''), value)), moreFields, wrong, foot)
    for (const [name, value] of draft?.fields ?? []) if (fields.has(name)) fields.get(name).field.value = value
    draft?.own.forEach(ownField)
    place.replaceChildren(form)
    fields.get('Title').field.focus()
  }
  form.lang = language
  begin().catch(error => {
    console.error(error)
    done()
  })
  return { isChanged, askFirst, draft: () => ({ item, fields: [...fields].filter(([, one]) => isOther(one)).map(([name, { field }]) => [name, field.value]), own: ownNow() }) }
}
