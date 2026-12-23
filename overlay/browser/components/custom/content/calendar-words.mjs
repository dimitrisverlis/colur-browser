/* What the calendar and the clock say: names, questions, and dates and times as a person would say them. */

const WORDS = {
  el: {
    calendar: 'Ημερολόγιο',
    clock: 'Ρολόι',
    asks: { days: 'Ποια μέρα;', months: 'Ποιος μήνας;', years: 'Ποια χρονιά;', decades: 'Ποια χρονιά;', clock: 'Τι ώρα;' },
    todayIs: day => `Σήμερα είναι ${day}`,
    monthOf: year => `του ${year}`,
    chooseDecade: 'Διαλέξτε δεκαετία ή γράψτε τη χρονιά',
    orType: 'Μπορείτε και να τη γράψετε',
    between: (from, to) => `Από ${from} έως ${to}`,
    since: from => `Από ${from} και μετά`,
    until: to => `Έως ${to}`,
    age: years => (years === 1 ? 'ενός έτους' : `${years} ετών`),
    ageMonths: months => (months === 1 ? 'ενός μηνός' : `${months} μηνών`),
    before: 'Πιο πριν',
    after: 'Πιο μετά',
    back: 'Πίσω',
    monthBefore: 'Προηγούμενος μήνας',
    monthAfter: 'Επόμενος μήνας',
    today: 'Σήμερα',
    now: 'Τώρα',
    clear: 'Καθαρισμός',
    done: 'Έτοιμο',
    hours: 'Ώρα',
    minutes: 'Λεπτά',
    minuteBefore: 'Ένα λεπτό πριν',
    minuteAfter: 'Ένα λεπτό μετά',
    /** From which hour on each part of the day begins. */
    parts: [
      [0, 'μετά τα μεσάνυχτα'],
      [3, 'τα ξημερώματα'],
      [6, 'το πρωί'],
      [12, 'το μεσημέρι'],
      [16, 'το απόγευμα'],
      [20, 'το βράδυ'],
    ],
    spoken: (hour, next, minute) =>
      ({ 0: `${hour}`, 15: `${hour} και τέταρτο`, 30: `${hour} και μισή`, 45: `${next} παρά τέταρτο` })[minute] ?? (minute < 30 ? `${hour} και ${minute}` : `${next} παρά ${60 - minute}`),
  },
  en: {
    calendar: 'Calendar',
    clock: 'Clock',
    asks: { days: 'Which day?', months: 'Which month?', years: 'Which year?', decades: 'Which year?', clock: 'What time?' },
    todayIs: day => `Today is ${day}`,
    monthOf: year => `of ${year}`,
    chooseDecade: 'Choose the decade, or type the year',
    orType: 'You can also type it',
    between: (from, to) => `From ${from} to ${to}`,
    since: from => `From ${from} on`,
    until: to => `Until ${to}`,
    age: years => (years === 1 ? '1 year old' : `${years} years old`),
    ageMonths: months => (months === 1 ? '1 month old' : `${months} months old`),
    before: 'Earlier',
    after: 'Later',
    back: 'Back',
    monthBefore: 'Previous month',
    monthAfter: 'Next month',
    today: 'Today',
    now: 'Now',
    clear: 'Clear',
    done: 'Done',
    hours: 'Hour',
    minutes: 'Minutes',
    minuteBefore: 'One minute earlier',
    minuteAfter: 'One minute later',
    parts: [
      [0, 'after midnight'],
      [3, 'early in the morning'],
      [6, 'in the morning'],
      [12, 'in the afternoon'],
      [18, 'in the evening'],
      [21, 'at night'],
    ],
    spoken: (hour, next, minute) =>
      ({ 0: `${hour} o’clock`, 15: `quarter past ${hour}`, 30: `half past ${hour}`, 45: `quarter to ${next}` })[minute] ?? (minute < 30 ? `${minute} past ${hour}` : `${60 - minute} to ${next}`),
  },
}

export const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
export const words = WORDS[language]

const inWords = options => new Intl.DateTimeFormat(language, { timeZone: 'UTC', ...options }).format
/** Alone it is «Δεκέμβριος», next to a day «Δεκεμβρίου». The engine only knows that when there is a year too. */
const withYear = new Intl.DateTimeFormat(language, { timeZone: 'UTC', month: 'long', year: 'numeric' })

export const says = {
  day: inWords({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  dayOfYear: inWords({ weekday: 'long', day: 'numeric', month: 'long' }),
  shortDay: inWords({ weekday: 'short', day: 'numeric', month: 'short' }),
  date: inWords({ day: 'numeric', month: 'short', year: 'numeric' }),
  month: moment => withYear.formatToParts(moment).find(({ type }) => type === 'month').value,
  weekday: inWords({ weekday: 'long' }),
  shortWeekday: inWords({ weekday: 'short' }),
}

/** Greeks write the time with 24 hours, although the engine's lists for their language say twelve. */
export const HALF_DAYS = language !== 'el'

export const two = number => String(number).padStart(2, '0')
const onTwelve = hour => hour % 12 || 12

export const hourName = hour => (HALF_DAYS ? String(onTwelve(hour)) : two(hour))
export const timeName = (hour, minute) => (HALF_DAYS ? `${onTwelve(hour)}:${two(minute)} ${hour < 12 ? 'AM' : 'PM'}` : `${two(hour)}:${two(minute)}`)

/** «το πρωί», «το βράδυ» */
export const partOfDay = hour => words.parts.findLast(([from]) => hour >= from)[1]
/** 15:30 is «3 και μισή το μεσημέρι». */
export const spokenTime = (hour, minute) => `${words.spoken(onTwelve(hour), onTwelve(hour + 1), minute)} ${partOfDay(hour)}`

const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })

/** How far a day is from today: «αύριο», «σε 6 ημέρες», «πριν από 3 μήνες». */
export function distance(from, to) {
  const days = Math.round((to - from) / 86_400_000)
  const [a, b] = [new Date(from), new Date(to)]
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth()
  if (Math.abs(days) < 60) return relative.format(days, 'day')
  if (Math.abs(months) < 24) return relative.format(months, 'month')
  return relative.format(Math.trunc(months / 12), 'year')
}

/** How old somebody is today who was born on this day. */
export function age(born, today) {
  const [a, b] = [new Date(born), new Date(today)]
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0)
  if (months < 0) return ''
  return months < 24 ? words.ageMonths(months) : words.age(Math.floor(months / 12))
}
