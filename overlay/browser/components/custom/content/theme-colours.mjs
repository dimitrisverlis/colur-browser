/* The colours of a theme. Each theme is only a hue, how strong it is, and how much of it lies in what is otherwise grey. Everything else is made
 * from the usual colours: the same lightness, another hue. So whatever can be read in the usual look can be read in every theme, also in one
 * that somebody has made themselves. This knows neither windows nor pages, so that it can be tried without them. */

/* ---- From the colours of a screen to lightness, chroma and hue as the eye sees them (OKLCH), and back */

const toLinear = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
const fromLinear = value => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)
const partsOf = hex => [1, 3, 5].map(at => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255))

export function read(hex) {
  const [r, g, b] = partsOf(hex)
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt)
  const [light, x, y] = [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
  return { light, chroma: Math.hypot(x, y), hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 }
}

function linearOf({ light, chroma, hue }) {
  const [x, y] = [Math.cos, Math.sin].map(part => chroma * part((hue * Math.PI) / 180))
  const [l, m, s] = [light + 0.3963377774 * x + 0.2158037573 * y, light - 0.1055613458 * x - 0.0638541728 * y, light - 0.0894841775 * x - 1.291485548 * y].map(value => value ** 3)
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
}

/** What no screen can show gets less chroma, until one can. Its hue and its lightness stay. */
export function write(colour) {
  let { chroma } = colour
  const isShown = parts => parts.every(value => value >= -0.0005 && value <= 1.0005)
  if (!isShown(linearOf(colour))) {
    let [low, high] = [0, chroma]
    while (high - low > 0.0005) {
      const middle = (low + high) / 2
      if (isShown(linearOf({ ...colour, chroma: middle }))) low = middle
      else high = middle
    }
    chroma = low
  }
  const parts = linearOf({ ...colour, chroma }).map(value => Math.round(fromLinear(Math.min(1, Math.max(0, value))) * 255))
  return `#${parts.map(value => value.toString(16).padStart(2, '0')).join('')}`
}

const brightness = hex => partsOf(hex).reduce((sum, value, at) => sum + value * [0.2126, 0.7152, 0.0722][at], 0)
/** How well two colours can be told apart, as the rules for pages count it: 1 is not at all, 4.5 is enough for letters. */
export function contrast(one, other) {
  const [low, high] = [brightness(one), brightness(other)].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

/* ---- The usual colours, by the names under which the styles ask for others (tokens.css, window.css, windows.css): in the light and in the dark,
 * and how much of each covers what lies behind it. */

const GROUNDS = {
  canvas: ['#f1f5f9', '#0c1218'],
  surface: ['#ffffff', '#141b22'],
  menu: ['#ffffff', '#141c25'],
  hover: ['#f6f7f9', '#202831'],
  float: ['#f6f8fc', '#303b4d', 0.7, 0.45],
  'float-solid': ['#f8fafd', '#111928'],
  list: ['#f8fafd', '#0f151f', 0.7, 0.58],
  side: ['#e2e8f1', '#080d13', 0.74, 0.8],
  'side-solid': ['#e2e8f1', '#0a1017'],
  bar: ['#ffffff', '#0e151d', 0.76, 0.76],
  'bar-solid': ['#ffffff', '#0e151d'],
  'glass-bar': ['#e2e7f1', '#080d13', 0.42, 0.32],
  'glass-page-bar': ['#e8edf6', '#1a212c', 0.76, 0.55],
  'glass-solid': ['#f3f6fb', '#151d26'],
  'glass-bar-solid': ['#e4e9f2', '#0c1118'],
  'glass-panel-solid': ['#ffffff', '#1c252f'],
}
const INKS = {
  ink: ['#0f172a', '#f8fafc', 1, 0.92],
  'ink-soft': ['#475569', '#a3b0c2'],
  'glass-ink-soft': ['#334155', '#c3cddb'],
  hair: ['#64748b', '#94a3b8', 0.16, 0.13],
  rule: ['#64748b', '#94a3b8', 0.28, 0.22],
  'rule-strong': ['#64748b', '#94a3b8', 0.45, 0.34],
  quiet: ['#bbc4cf', '#37404b'],
}
const [WHITE, PAPER, NIGHT] = ['#ffffff', '#f1f5f9', '#141b22']
/** The strong ones. Behind each pair stands what has to be readable on it or below it. */
const STRONG = {
  accent: ['#0057f5', '#6298ff', 1, 1, [PAPER, 4.5], [NIGHT, 5]],
  primary: ['#0057f5', '#0057f5', 1, 1, [WHITE, 4.6], [WHITE, 4.6]],
  'primary-hover': ['#0b4ac5', '#0b4ac5', 1, 1, [WHITE, 6], [WHITE, 6]],
  select: ['#0057f5', '#2f6ff0', 1, 1, [WHITE, 4.6], [WHITE, 4.5]],
  tone: ['#0057f5', '#7aa8ff', 1, 1, [PAPER, 4.5], [NIGHT, 6]],
  chosen: ['#3679fe', '#3679fe', 0.11, 0.2],
  'chosen-edge': ['#0057f5', '#6298ff', 0.4, 0.48],
  'chosen-ink': ['#0b4ac5', '#a9c7ff', 1, 1, [PAPER, 6], [NIGHT, 7]],
  'glass-chosen-ink': ['#0a3690', '#c0d6ff', 1, 1, [PAPER, 8], [NIGHT, 9]],
  front: ['#0057f5', '#4c74be'],
  dragged: ['#e6eeff', '#16284d'],
  mark: ['#3679fe', '#3679fe'],
}
/** How strong the usual blue is. */
const USUAL = 0.254

/** The same colour a little darker or lighter, until it can be read there. */
function readable(colour, [other, least] = []) {
  if (!other) return write(colour)
  const step = brightness(other) > 0.18 ? -0.005 : 0.005
  let hex = write(colour)
  for (let { light } = colour; contrast(hex, other) < least && light > 0.05 && light < 0.98; light += step) hex = write({ ...colour, light })
  return hex
}

const withRest = (hex, rest = 1) => (rest === 1 ? hex : `rgba(${[1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).join(', ')}, ${rest})`)

/** What stands around the page: the columns and the bars. Somebody can give them a colour of their own. */
const AROUND = ['side', 'side-solid', 'bar', 'bar-solid']
/** They keep how light they are, so that all letters on them stay readable. Only pure white makes room for a colour. */
const tinted = ({ hue, much }, hex, at) => {
  const { light, chroma } = read(hex)
  return { light: at ? light : Math.min(light, 0.955), chroma: chroma + [0.075, 0.06][at] * much, hue }
}

/** Everything by its name: [in the light, in the dark]. `hue` goes from 0 to 360, `strong` says how strong its own colour is, `light` and `dark` how
 * many times as much of it lies in the grounds as usual, and `depth` how light these are in the dark. `around` is another colour for what stands
 * around the page: { hue, much }. */
export function coloursOf({ hue, strong, light, dark, depth = 1, ground = hue, around = null }) {
  const all = {}
  const turn = (hex, times, to = hue, deep = 1) => {
    const { light: how, chroma } = read(hex)
    return { light: how * deep, chroma: chroma * times, hue: to }
  }
  for (const [name, [day, night, dayRest, nightRest]] of Object.entries(GROUNDS)) {
    const both = around && AROUND.includes(name) ? [tinted(around, day, 0), tinted(around, night, 1)] : [turn(day, light, ground), turn(night, dark, ground, depth)]
    all[name] = [withRest(write(both[0]), dayRest), withRest(write(both[1]), nightRest)]
  }
  // Letters and lines keep how far they are from grey, except in a theme that is grey itself.
  const grey = Math.min(1, strong / 0.08)
  for (const [name, [day, night, dayRest, nightRest]] of Object.entries(INKS)) all[name] = [withRest(write(turn(day, grey, ground)), dayRest), withRest(write(turn(night, grey, ground)), nightRest)]
  // On a dark ground a colour that is only half as strong looks grey, so there they lose less.
  const [byDay, byNight] = [strong / USUAL, (strong / USUAL) ** 0.6]
  for (const [name, [day, night, dayRest, nightRest, dayOn, nightOn]] of Object.entries(STRONG)) {
    all[name] = [withRest(readable(turn(day, byDay), dayOn), dayRest), withRest(readable(turn(night, day === night ? byDay : byNight), nightOn), nightRest)]
  }
  return all
}

/** The usual look has no numbers of its own. Its drawing is a sky in these. */
const SKY = { hue: 262, strong: 0.2, light: 2, dark: 1.6, ground: 250 }

/** For the drawing on the home page (theme-art.mjs): four steps from the ground towards the colour of the theme, one for the moon and the stars, and
 * `glow` for a large sun. In the light, and in the dark. `much` says how strong they are, as a part of a hundred, and `hue` is one that belongs only
 * to the drawing. Soft letters can be read on each of them. */
export function tonesOf(theme, { much = 100, hue: own = null } = {}) {
  const { hue, strong, light, dark, depth = 1, ground = hue } = { ...(theme ?? SKY), ...(own !== null && { hue: own, ground: own, strong: 0.16, light: 2.4, dark: 1.5 }) }
  const share = much / 100
  // Beyond what is usual they get more colour rather than darker, or nobody could read on them any more.
  const further = share > 1 ? 1 + (share - 1) * 0.3 : share
  const [soft, deep] = [0.011 * light, 0.012 * dark].map(some => Math.min(0.06, some + strong * 0.12))
  // The weaker they are, the nearer they come to the page itself.
  const [day, night] = GROUNDS.canvas.map(read).map((colour, at) => ({ light: colour.light * [1, depth][at], chroma: colour.chroma * [light, dark][at] }))
  const steps = (from, lights, chromas, rest) =>
    lights.map((how, at) => readable({ light: from.light + (how - from.light) * further, chroma: Math.max(0, from.chroma + (chromas[at] - from.chroma) * share), hue: ground + ((hue - ground) * at) / 3 }, [rest, 4.5]))
  const shining = (how, chroma) => ({ light: how, chroma: Math.min(chroma, strong) * Math.min(1.25, share), hue: ground + 18 })
  const sun = write(shining(day.light - 0.11 * further, 0.14))
  return [
    { tones: steps(day, [0.945, 0.915, 0.88, 0.84], [0.5, 0.7, 0.9, 1.1].map(part => part * soft), INKS['ink-soft'][0]), light: sun, glow: sun },
    {
      tones: steps(night, [0.215, 0.245, 0.28, 0.315].map(how => how * (depth < 1 ? 0.86 : 1)), [0.7, 0.8, 0.9, 1].map(part => part * deep), INKS['ink-soft'][1]),
      light: write(shining(0.18 + 0.44 * Math.min(1, further), 0.13)),
      glow: readable(shining(0.18 + 0.36 * Math.min(1, further), 0.13), [INKS.ink[1], 4.5]),
    },
  ]
}

/** What the styles read. */
export const linesOf = colours =>
  Object.entries(colours)
    .map(([name, [day, night]]) => `--theme-${name}: ${day === night ? day : `light-dark(${day}, ${night})`};`)
    .join(' ')

/** For a test: the usual colours are written down in the styles too. */
export const usual = Object.fromEntries(
  Object.entries({ ...GROUNDS, ...INKS, ...STRONG }).map(([name, [day, night, dayRest, nightRest]]) => [name, [withRest(day, dayRest), withRest(night, nightRest)]]),
)

/* ---- The themes that are ready. The first one is the usual look. Its colours stand above, and in the styles. */

export const THEMES = {
  blue: null,
  sea: { hue: 208, strong: 0.13, light: 2.6, dark: 1.7 },
  forest: { hue: 153, strong: 0.13, light: 2.3, dark: 1.4 },
  olive: { hue: 118, strong: 0.12, light: 2.6, dark: 1.2 },
  sun: { hue: 76, strong: 0.14, light: 3, dark: 1.1, ground: 84 },
  sunset: { hue: 42, strong: 0.17, light: 2.8, dark: 1.4 },
  cherry: { hue: 17, strong: 0.2, light: 2.1, dark: 1.4 },
  rose: { hue: 355, strong: 0.2, light: 2.6, dark: 1.6 },
  lavender: { hue: 300, strong: 0.2, light: 2.6, dark: 1.8 },
  night: { hue: 278, strong: 0.2, light: 1.8, dark: 1.3, depth: 0.55 },
  coffee: { hue: 55, strong: 0.085, light: 2.8, dark: 1, ground: 70 },
  stone: { hue: 255, strong: 0.022, light: 0.3, dark: 0.3 },
}

/** The one that somebody makes: a hue, and from 0 to 100 how strong it is. The same two again, for whoever wants another colour around the page. */
export function ownTheme(words) {
  const [hue, much, otherHue, otherMuch] = (/^(\d{1,3}) (\d{1,3})(?: (\d{1,3}) (\d{1,3}))?$/.exec(words) ?? [0, 262, 70]).slice(1).map(one => (one === undefined ? null : Number(one)))
  const partOf = value => Math.min(100, value) / 100
  const part = partOf(much)
  const around = typeof otherHue === 'number' ? { hue: otherHue % 360, much: partOf(otherMuch) } : null
  return { hue: hue % 360, strong: 0.02 + 0.2 * part, light: 0.3 + 2.6 * part, dark: 0.3 + 1.5 * part, ...(around && { around }) }
}

/** What stands in the setting. Nothing comes back for the usual look, and for a name that nobody knows. */
export function themeOf(chosen) {
  const [name, ...own] = chosen.split(' ')
  return name === 'own' ? ownTheme(own.join(' ')) : Object.hasOwn(THEMES, name) ? THEMES[name] : undefined
}
