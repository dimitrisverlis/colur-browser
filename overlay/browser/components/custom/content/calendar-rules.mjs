/* Which days and times a field of a page takes. The page says from when to when, and in which steps.
 * Everything is counted in milliseconds, as the engine does it. */

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** The beginning of a day. Years below 100 are really meant, and not 19-something. */
export const dayOf = (year, month, day) => new Date(0).setUTCFullYear(year, month, day)

export const partsOf = moment => {
  const date = new Date(moment)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() }
}

// The fields have room for four digits.
const FIRST = dayOf(1, 0, 1)
const LAST = dayOf(9999, 11, 31) + DAY - 1

/** What the page allows, as a question: does the field take some moment between these two? */
export function rulesOf({ type, min, max, step, stepBase }) {
  const isTime = type === 'time'
  const first = Number.isNaN(min) ? (isTime ? 0 : FIRST) : min
  const last = Number.isNaN(max) ? (isTime ? DAY - 1 : LAST) : max

  const within = (from, to, start, end) => {
    const begin = Math.max(from, start)
    const next = step ? stepBase + Math.ceil((begin - stepBase) / step) * step : begin
    return next <= Math.min(to, end)
  }
  // From ten in the evening until six in the morning: the day ends in the middle of it.
  const isOvernight = isTime && first > last
  const takes = isOvernight
    ? (start, end) => within(first, DAY - 1, start, end) || within(0, last, start, end)
    : (start, end) => within(first, last, start, end)

  return {
    takes,
    day: moment => takes(moment, moment + DAY - 1),
    month: (year, month) => takes(dayOf(year, month, 1), dayOf(year, month + 1, 1) - 1),
    years: (from, to) => takes(dayOf(from, 0, 1), dayOf(to + 1, 0, 1) - 1),
    /** The nearest day that is not before the first or after the last one. */
    near: moment => Math.floor(Math.min(Math.max(moment, first), last) / DAY) * DAY,
    limits: { from: Number.isNaN(min) ? null : min, to: Number.isNaN(max) ? null : max },
  }
}
