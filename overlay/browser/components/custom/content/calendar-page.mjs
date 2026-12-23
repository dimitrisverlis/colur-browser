/* The calendar and the clock that open at a field of a page. Firefox opens and closes them, tells what the field
 * takes ("PickerInit"), and carries what is chosen here to the page ("PickerPopupChanged", "ClosePopup"). */

import { DAY, dayOf, HOUR, MINUTE, partsOf, rulesOf } from './calendar-rules.mjs'
import { age, distance, HALF_DAYS, hourName, language, partOfDay, says, spokenTime, timeName, two, words } from './calendar-words.mjs'
import { icon, make } from './make.mjs'

const root = document.documentElement
const card = document.getElementById('card')
/** The panel in our window that holds this page. It knows how large all of it is, and more about the field. */
const frame = window.frameElement
const panel = frame.parentNode
const tell = (name, detail) => window.postMessage({ name, detail }, '*')

const now = new Date()
const today = dayOf(now.getFullYear(), now.getMonth(), now.getDate())

/** What the page told about its field, and what it takes. */
let field
let rules
/** What was chosen: year, month, day, hour, minute. Each of them can still be missing. */
let chosen
/** The month that is open, and the day the keyboard is on. */
let shown
let at
let view
/** What it began with, and the way from there, for the way back. */
let firstView
let trail = []

const isBoth = () => field.type === 'datetime-local'
const hasDay = () => chosen.day !== undefined && chosen.month !== undefined && chosen.year !== undefined
const chosenDay = () => (hasDay() ? dayOf(chosen.year, chosen.month, chosen.day) : null)

const send = () => tell('PickerPopupChanged', { ...chosen })
const close = () => tell('ClosePopup')

/* ---- The pages of the calendar: a month, a year, ten years, and a hundred and twenty */

const decade = year => Math.floor(year / 10) * 10
/** The first of the twelve decades that are shown together. The one of today is the tenth of them, or the last one
 * when nothing is meant that is still to come. */
function firstDecade(year) {
  const present = decade(now.getFullYear())
  const start = present - (field.isBirth || !rules.takes(dayOf(present + 10, 0, 1), Infinity) ? 110 : 90)
  return start + Math.floor((year - start) / 120) * 120
}
const span = (from, to) => `${from} – ${to}`

const PAGES = {
  days: { edges: ({ year, month }) => [dayOf(year, month, 1), dayOf(year, month + 1, 1)], turn: by => dayOf(shown.year, shown.month + by, 1) },
  months: { edges: ({ year }) => [dayOf(year, 0, 1), dayOf(year + 1, 0, 1)], turn: by => dayOf(shown.year + by, shown.month, 1) },
  years: { edges: ({ year }) => [dayOf(decade(year), 0, 1), dayOf(decade(year) + 10, 0, 1)], turn: by => dayOf(shown.year + by * 10, shown.month, 1) },
  decades: { edges: ({ year }) => [dayOf(firstDecade(year), 0, 1), dayOf(firstDecade(year) + 120, 0, 1)], turn: by => dayOf(shown.year + by * 120, shown.month, 1) },
}

const canTurn = by => {
  const [start, end] = PAGES[view].edges(shown)
  return by < 0 ? rules.takes(-Infinity, start - 1) : rules.takes(end, Infinity)
}

const daysIn = ({ year, month }) => partsOf(dayOf(year, month + 1, 0)).day
/** The same day in another month, or its last one. */
const sameDay = ({ year, month }) => dayOf(year, month, Math.min(partsOf(at).day, daysIn({ year, month })))

function turn(by) {
  if (!canTurn(by)) return
  shown = partsOf(PAGES[view].turn(by))
  at = sameDay(shown)
  draw()
  // Who cannot see the names above the tiles hears them.
  document.getElementById('said').textContent = card.querySelector('.names').innerText
}

function open(next) {
  trail = next === firstView || next === 'clock' ? [] : [...trail, view]
  show(next)
}

const back = () => show(trail.pop())

function show(next) {
  view = next
  // What appears under the mouse now is not what somebody points at.
  root.setAttribute('still', '')
  draw()
  focusTile()
}

/* ---- Tiles */

function tile(label, { press, can = true, name, isAt, isChosen, isNow, isFaint, ...more }) {
  const element = make(
    'button',
    {
      type: 'button',
      className: 'tile',
      tabindex: isAt ? '0' : '-1',
      'aria-label': name,
      'aria-disabled': can ? undefined : 'true',
      'aria-selected': String(Boolean(isChosen)),
      'aria-current': isNow ? 'date' : undefined,
      on: { click: () => can && press() },
      ...more,
    },
    label,
  )
  element.toggleAttribute('faint', Boolean(isFaint))
  return element
}

const grid = (id, name, ...tiles) => make('div', { id, className: 'grid', role: 'listbox', 'aria-label': name }, ...tiles.map(one => (one.setAttribute('role', 'option'), one)))

/* ---- Days */

function dayTile(moment) {
  const { month, day } = partsOf(moment)
  return tile(String(day), {
    role: 'gridcell',
    name: says.day(moment),
    can: rules.day(moment),
    isAt: moment === at,
    isChosen: moment === chosenDay(),
    isNow: moment === today,
    isFaint: month !== shown.month,
    press: () => chooseDay(moment),
    'data-day': moment,
  })
}

function days() {
  const { firstDayOfWeek, weekends } = field
  const [first, next] = PAGES.days.edges(shown)
  const before = (new Date(first).getUTCDay() - firstDayOfWeek + 7) % 7
  const start = first - before * DAY
  const week = from => Array.from({ length: 7 }, (_, index) => from + index * DAY)
  const weeks = Array.from({ length: Math.ceil((next - start) / DAY / 7) }, (_, index) => week(start + index * 7 * DAY))

  const free = weekends.map(day => (day - firstDayOfWeek + 7) % 7).sort((a, b) => a - b)
  const bands = free[1] === free[0] + 1 ? [[free[0], 2]] : free.map(column => [column, 1])

  const band = ([column, wide]) => {
    const element = make('span', { className: 'weekend' })
    element.style.gridArea = `1 / ${column + 1} / span ${weeks.length + 1} / span ${wide}`
    return element
  }

  const element = make(
    'div',
    { id: 'days', role: 'grid', 'aria-labelledby': 'month year' },
    ...bands.map(band),
    make('div', { role: 'row' }, ...weeks[0].map(day => make('span', { className: 'weekday', role: 'columnheader', 'aria-label': says.weekday(day) }, says.shortWeekday(day)))),
    ...weeks.map(week => make('div', { role: 'row' }, ...week.map(dayTile))),
  )
  return [element]
}

function chooseDay(moment) {
  at = moment
  Object.assign(chosen, partsOf(moment))
  send()
  if (isBoth()) open('clock')
  else close()
}

/** Goes to a day with the keyboard. The month turns when it is in another one. */
function goTo(moment) {
  at = rules.near(moment)
  const { year, month } = partsOf(at)
  if (year !== shown.year || month !== shown.month) {
    shown = { year, month }
    draw()
  } else {
    for (const one of card.querySelectorAll('[data-day]')) one.tabIndex = Number(one.dataset.day) === at ? 0 : -1
  }
  focusTile()
  showHead(at)
}

/* ---- Months, years and decades: twelve tiles each */

const twelve = tileOf => Array.from({ length: 12 }, (_, index) => tileOf(index))

const months = () => [
  grid(
    'months',
    words.asks.months,
    ...twelve(month =>
      tile(says.month(dayOf(2000, month, 1)), {
        can: rules.month(shown.year, month),
        isAt: month === shown.month,
        isChosen: month === chosen.month && shown.year === chosen.year,
        isNow: dayOf(shown.year, month, 1) === dayOf(now.getFullYear(), now.getMonth(), 1),
        press: () => goIn({ month }, 'days'),
      }),
    ),
  ),
]

/** Ten years, with the one before and the one after them. */
const years = () => [
  grid(
    'years',
    words.asks.years,
    ...twelve(index => {
      const year = decade(shown.year) - 1 + index
      return tile(String(year), {
        can: rules.years(year, year),
        isAt: year === shown.year,
        isChosen: year === chosen.year,
        isNow: year === now.getFullYear(),
        isFaint: decade(year) !== decade(shown.year),
        press: () => goIn({ year }, 'months'),
      })
    }),
  ),
]

const decades = () => [
  grid(
    'decades',
    words.asks.decades,
    ...twelve(index => {
      const from = firstDecade(shown.year) + index * 10
      return tile(make('span', {}, String(from), make('small', {}, `–${two((from + 9) % 100)}`)), {
        name: span(from, from + 9),
        can: rules.years(from, from + 9),
        isAt: from === decade(shown.year),
        isChosen: from === decade(chosen.year ?? NaN),
        isNow: from === decade(now.getFullYear()),
        press: () => goIn({ year: from }, 'years'),
      })
    }),
  ),
]

/** One step nearer to the day. */
function goIn(part, next) {
  shown = { ...shown, ...part }
  at = rules.near(sameDay(shown))
  if (next === 'days') shown = partsOf(at)
  open(next)
}

/* ---- The clock */

/** The day to which the time belongs, because the first and the last day may be cut short. */
const base = () => (isBoth() ? (chosenDay() ?? rules.near(today)) : 0)
const canTime = (hour, minute) => rules.takes(base() + hour * HOUR + minute * MINUTE, base() + hour * HOUR + (minute + 1) * MINUTE - 1)
const minutesOf = hour => Array.from({ length: 60 }, (_, minute) => minute).filter(minute => canTime(hour, minute))
/** So many minutes have room for a tile each. Of more only every fifth has one, and two buttons lead to the others. */
const MOST = 12

const hourAt = () => chosen.hour ?? [now.getHours(), ...Array(24).keys()].find(hour => minutesOf(hour).length) ?? 0

function clock() {
  const hours = Array.from({ length: 24 }, (_, hour) =>
    tile(hourName(hour), {
      name: timeName(hour, 0),
      can: minutesOf(hour).length > 0,
      isAt: hour === hourAt(),
      isChosen: hour === chosen.hour,
      press: () => chooseHour(hour),
      'data-hour': hour,
    }),
  )
  const all = minutesOf(hourAt())
  const some = all.length > MOST ? all.filter(minute => minute % 5 === 0) : all
  const minutes = some.map(minute =>
    tile(two(minute), {
      isAt: minute === (some.includes(chosen.minute) ? chosen.minute : some[0]),
      isChosen: minute === chosen.minute,
      press: () => chooseMinute(minute),
      'data-minute': minute,
    }),
  )
  const halves = HALF_DAYS ? ['AM', 'PM'].map(half => make('span', { className: 'half' }, half)) : []
  return [
    make('h2', {}, words.hours),
    make('div', { className: 'hours' }, ...halves, grid('hours', words.hours, ...hours)),
    make('h2', {}, words.minutes, all.length > MOST && chosen.minute !== undefined ? exactly() : null),
    grid('minutes', words.minutes, ...minutes),
  ]
}

/** One minute less or more, for a time that is not on a tile. */
function exactly() {
  const beside = by => {
    const from = hourAt() * 60 + chosen.minute
    for (let minute = from + by; minute >= 0 && minute < 1440; minute += by) {
      if (canTime(Math.floor(minute / 60), minute % 60)) return [Math.floor(minute / 60), minute % 60]
    }
    return null
  }
  const button = (picture, name, by) => {
    const next = beside(by)
    return make('button', { type: 'button', className: 'step', 'aria-label': name, 'data-step': by, disabled: !next, on: { click: () => setTime(...next, `[data-step="${by}"]:not([disabled])`) } }, icon(picture))
  }
  return make('span', { className: 'exactly' }, button('minus', words.minuteBefore, -1), make('output', {}, two(chosen.minute)), button('plus', words.minuteAfter, 1))
}

function setTime(hour, minute, focus) {
  Object.assign(chosen, { hour, minute })
  send()
  draw()
  focusTile(focus)
}

function chooseHour(hour) {
  const all = minutesOf(hour)
  setTime(hour, all.includes(chosen.minute) ? chosen.minute : all[0], '#minutes [tabindex="0"]')
}

const chooseMinute = minute => setTime(chosen.hour, minute, `[data-minute="${minute}"]`)

/** This moment, or the next one that the field takes, if that is soon. Whoever has chosen another day does not want it. */
function thisMoment() {
  if (isBoth() && hasDay() && chosenDay() !== today) return null
  const day = isBoth() ? today : 0
  const first = now.getHours() * 60 + now.getMinutes()
  for (let minute = first; minute < Math.min(first + 60, 1440); minute++) {
    const from = day + minute * MINUTE
    if (rules.takes(from, from + MINUTE - 1)) return { ...(isBoth() ? partsOf(today) : {}), hour: Math.floor(minute / 60), minute: minute % 60 }
  }
  return null
}

/* ---- What is asked or was chosen, in words */

/** From when to when the page takes something, if it says so. */
function limits(name) {
  const { from, to } = rules.limits
  if (from !== null && to !== null) return words.between(name(from), name(to))
  if (from !== null) return words.since(name(from))
  return to !== null && to !== today ? words.until(name(to)) : null
}

function dayInWords(moment, format) {
  return [format(moment), field.isBirth ? age(moment, today) : distance(today, moment)]
}

function timeInWords(isShort) {
  const { hour, minute } = chosen
  const name = moment => timeName(Math.floor(moment / HOUR), Math.floor((moment % HOUR) / MINUTE))
  if (hour === undefined && minute === undefined) return [words.asks.clock, isShort ? null : (limits(name) ?? words.orType)]
  if (hour === undefined || minute === undefined) return [`${hour === undefined ? '––' : hourName(hour)}:${minute === undefined ? '––' : two(minute)}`, words.asks.clock]
  return [timeName(hour, minute), isShort ? partOfDay(hour, minute) : spokenTime(hour, minute)]
}

/** The question of this step, until a day is chosen or the mouse is on one. */
function dateInWords(pointed, isShort) {
  if (view === 'years' || view === 'decades') return [typed ? `${typed}…` : words.asks[view], isShort ? null : view === 'decades' ? words.chooseDecade : words.orType]
  if (view === 'months') return [words.asks.months, words.monthOf(shown.year)]
  const moment = pointed ?? chosenDay()
  // There is not enough room for the name of the day and for the year.
  const short = moment !== null && partsOf(moment).year === now.getFullYear() ? says.shortDay : says.date
  if (moment !== null) return dayInWords(moment, isShort ? short : says.day)
  return [words.asks.days, isShort ? null : (limits(says.date) ?? (field.isBirth ? null : words.todayIs(says.dayOfYear(today))))]
}

const title = ([first, second]) => [make('strong', {}, first), second ? make('span', {}, second) : null]

function showHead(pointed = null) {
  const head = document.getElementById('head')
  head.toggleAttribute('data-time', view === 'clock' && (chosen.hour ?? chosen.minute) !== undefined)
  if (!isBoth()) {
    head.replaceChildren(...title(view === 'clock' ? timeInWords() : dateInWords(pointed)).filter(Boolean))
    return
  }
  head.setAttribute('role', 'tablist')
  const tabs = [
    ['days', 'calendar', dateInWords(view === 'clock' ? null : pointed, true)],
    ['clock', 'clock', timeInWords(true)],
  ]
  head.replaceChildren(
    ...tabs.map(([name, picture, sentence]) => {
      const isOpen = (view === 'clock') === (name === 'clock')
      return make('button', { type: 'button', className: 'part', role: 'tab', 'aria-selected': String(isOpen), on: { click: () => open(name) } }, icon(picture), make('span', {}, ...title(sentence)))
    }),
  )
}

/* ---- Above the tiles: the month and the year, and the way to the ones before and after */

function nav() {
  if (view === 'clock') return []
  const arrow = (picture, by, name) => {
    const press = () => {
      turn(by)
      focusTile(`[data-turn="${by}"]:not([disabled])`)
    }
    return make('button', { type: 'button', className: 'arrow', 'aria-label': name, disabled: !canTurn(by), 'data-turn': by, on: { click: press } }, icon(picture))
  }
  const name = (id, label, next) => make('button', { type: 'button', id, className: 'name', on: { click: () => open(next) } }, label, icon('chevron-down'))
  const [first, last] = view === 'days' ? [words.monthBefore, words.monthAfter] : [words.before, words.after]
  const { year, month } = shown
  const names = {
    days: () => [name('month', says.month(dayOf(2000, month, 1)), 'months'), name('year', String(year), 'years')],
    months: () => [name('year', String(year), 'years')],
    years: () => [name('year', span(decade(year), decade(year) + 9), 'decades')],
    decades: () => [make('span', { className: 'name' }, span(firstDecade(year), firstDecade(year) + 119))],
  }
  return [make('nav', {}, arrow('chevron-left', -1, first), make('span', { className: 'names' }, ...names[view]()), arrow('chevron-right', 1, last))]
}

/* ---- Under them: the shortest way to what most people want */

/** Whoever began with the time still has to say which day. */
const isDayMissing = () => isBoth() && !hasDay()
const finish = () => (isDayMissing() ? open('days') : close())

function foot() {
  const button = (label, press, className = '') => make('button', { type: 'button', className: `button ${className}`, on: { click: press } }, label)
  const isEmpty = Object.values(chosen).every(part => part === undefined)
  const hasTime = chosen.hour !== undefined && chosen.minute !== undefined
  const moment = view === 'clock' ? thisMoment() : null
  return make(
    'footer',
    {},
    trail.length ? button(words.back, back) : null,
    view === 'days' && !field.isBirth && rules.day(today) ? button(words.today, () => chooseDay(today)) : null,
    moment ? button(words.now, () => ((chosen = { ...chosen, ...moment }), setTime(moment.hour, moment.minute, '.primary'))) : null,
    make('span', { className: 'space' }),
    isEmpty ? null : button(words.clear, () => tell('ClosePopup', true)),
    view === 'clock' && hasTime ? button(isDayMissing() ? words.asks.days : words.done, finish, 'primary') : null,
  )
}

/* ---- */

function draw() {
  card.dataset.view = view
  card.setAttribute('aria-label', view === 'clock' ? words.clock : words.calendar)
  const views = { days, months, years, decades, clock }
  card.replaceChildren(make('header', { id: 'head' }), ...nav(), make('section', { id: 'view' }, ...views[view]()), foot())
  showHead()
}

/** Whoever works with the mouse needs no line around the place where the keyboard would go on. */
let { byKeyboard } = panel
window.addEventListener('keydown', () => (byKeyboard = true), true)
window.addEventListener('mousedown', () => (byKeyboard = false), true)
const TILE = '#view [tabindex="0"]'
/** What was pressed is drawn anew. When it cannot be pressed any more the keyboard goes on among the tiles. */
const focusTile = (which = TILE) => (card.querySelector(which) ?? card.querySelector(TILE))?.focus({ focusVisible: byKeyboard })

/* ---- The mouse: the day under it is named above, as soon as it really moves */

let mouse = ''
let pointedDay = null
window.addEventListener('mousemove', ({ target, screenX, screenY }) => {
  const place = `${screenX} ${screenY}`
  if (mouse && place !== mouse) root.removeAttribute('still')
  mouse = place
  if (root.hasAttribute('still') || view !== 'days') return
  const day = Number(target.closest?.('[data-day]')?.dataset.day ?? NaN)
  const next = Number.isNaN(day) ? null : day
  if (next === pointedDay) return
  pointedDay = next
  showHead(pointedDay)
})
root.addEventListener('mouseleave', () => field && pointedDay !== null && showHead((pointedDay = null)))

/* ---- The keyboard */

const DAYS = {
  ArrowUp: () => at - 7 * DAY,
  ArrowDown: () => at + 7 * DAY,
  Home: ctrl => (ctrl ? dayOf(shown.year, shown.month, 1) : at - weekdayAt() * DAY),
  End: ctrl => (ctrl ? dayOf(shown.year, shown.month + 1, 0) : at + (6 - weekdayAt()) * DAY),
}
const weekdayAt = () => (new Date(at).getUTCDay() - field.firstDayOfWeek + 7) % 7

/** The tile next to this one, as the eye sees it. */
function beside(from, key) {
  const start = from.getBoundingClientRect()
  const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key]
  const middle = ({ left, top, width, height }) => [left + width / 2, top + height / 2]
  const [fromX, fromY] = middle(start)
  const near = [...card.querySelectorAll('#view .tile')]
    .map(one => {
      const [toX, toY] = middle(one.getBoundingClientRect())
      const along = (toX - fromX) * x + (toY - fromY) * y
      const aside = Math.abs((toX - fromX) * y) + Math.abs((toY - fromY) * x)
      return { one, along, far: along + aside * 4 }
    })
    .filter(({ one, along }) => one !== from && along > 4)
    .sort((a, b) => a.far - b.far)
  return near[0]?.one
}

/** Years and days can also be typed: 1951 goes to that year, 15 to that day of the month. */
let typed = ''
let typing
function type(digit) {
  clearTimeout(typing)
  typed += digit
  const done = () => {
    typed = ''
    showHead(view === 'days' ? at : null)
  }
  typing = setTimeout(done, 2500)
  const number = Number(typed)
  if (view === 'clock') {
    typeTime()
  } else if (view === 'days') {
    if (number > daysIn(shown)) typed = digit
    if (Number(typed) > 0) goTo(dayOf(shown.year, shown.month, Number(typed)))
    if (typed.length === 2) typed = ''
  } else if (typed.length === 4) {
    typed = ''
    if (rules.years(number, number)) goIn({ year: number }, 'months')
    else showHead()
  } else {
    showHead()
  }
}

/** 1530 is half past three. The hour is chosen as soon as no other digit can belong to it. */
function typeTime() {
  if (typed.length === 1 && Number(typed) > 2) typed = `0${typed}`
  const hour = Number(typed.slice(0, 2))
  const minute = Number(typed.slice(2, 4))
  if (typed.length === 2) {
    if (hour < 24 && minutesOf(hour).length) chooseHour(hour)
    else typed = ''
  }
  if (typed.length === 3 && Number(typed[2]) > 5) typed = typed.slice(0, 2)
  if (typed.length === 4) {
    typed = ''
    if (canTime(hour, minute)) setTime(hour, minute, '#minutes [tabindex="0"]')
  }
}

/** The keyboard stays in here until it is closed. */
function keepInside(event) {
  const all = [...card.querySelectorAll('button:not([disabled], [tabindex="-1"])')]
  const edge = event.shiftKey ? all[0] : all.at(-1)
  if (document.activeElement !== edge && card.contains(document.activeElement)) return
  event.preventDefault()
  ;(event.shiftKey ? all.at(-1) : all[0]).focus()
}

window.addEventListener('keydown', event => {
  const { key, target, ctrlKey, shiftKey, altKey, metaKey } = event
  if (!field || altKey || metaKey) return
  if (key === 'Tab') return keepInside(event)
  if (key === 'Escape') {
    event.preventDefault()
    return trail.length ? back() : close()
  }
  if (/^[0-9]$/.test(key) && !ctrlKey) return type(key)
  if (!target.matches('#view .tile')) return

  if (key === 'PageUp' || key === 'PageDown') {
    event.preventDefault()
    if (view === 'clock') return
    const by = key === 'PageUp' ? -1 : 1
    for (let step = view === 'days' && shiftKey ? 12 : 1; step; step--) turn(by)
    focusTile()
    if (view === 'days') showHead(at)
  } else if (view === 'days' && /^(Arrow|Home|End)/.test(key)) {
    event.preventDefault()
    const forward = document.dir === 'rtl' ? -1 : 1
    const next = { ArrowLeft: () => at - forward * DAY, ArrowRight: () => at + forward * DAY, ...DAYS }[key]
    goTo(next(ctrlKey))
  } else if (key.startsWith('Arrow')) {
    event.preventDefault()
    beside(target, key)?.focus()
  } else if (key === 'Home' || key === 'End') {
    event.preventDefault()
    ;[...target.parentNode.children].filter(one => !one.ariaDisabled).at(key === 'Home' ? 0 : -1)?.focus()
  } else if (key === 'Enter' && target.dataset.minute) {
    // The last question is answered. With the mouse there may still be a minute to add.
    event.preventDefault()
    chooseMinute(Number(target.dataset.minute))
    if (chosen.hour !== undefined) finish()
  }
})

/* ---- */

async function begin(detail) {
  root.lang = language
  document.dir = detail.dir
  root.style.fontSize = frame.style.fontSize
  field = { ...detail, isBirth: Boolean(await panel.isBirth) }
  rules = rulesOf(field)
  const { year, month, day, hour, minute } = detail
  chosen = { year, month, day, hour, minute }
  at = rules.near(chosenDay() ?? dayOf(year ?? now.getFullYear(), month ?? now.getMonth(), day ?? now.getDate()))
  shown = partsOf(at)
  firstView = field.type === 'time' ? 'clock' : field.isBirth && !hasDay() ? 'decades' : 'days'
  show(firstView)
}

window.addEventListener('message', ({ data }) => data.name === 'PickerInit' && begin(data.detail))
