// Flat drawings for the made-up websites in our pictures (made-up-web.mjs). All of them are made here out of numbers, so nobody else has a right to
// them, and the same numbers always give the same drawing.

/** Numbers by chance that are the same ones each time. */
function chance(seed) {
  let state = seed >>> 0
  return (from = 0, to = 1) => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return from + (((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * (to - from)
  }
}

const many = (count, draw) => Array.from({ length: count }, (_, at) => draw(at)).join('')
const round = value => Math.round(value * 10) / 10
/** Numbers in a drawing need no more than one digit behind the point. */
const n = (parts, ...values) => String.raw({ raw: parts }, ...values.map(value => (typeof value === 'number' ? round(value) : value)))
const svg = (wide, high, inside, fits = 'xMidYMid') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} ${high}" preserveAspectRatio="${fits} slice">${inside}</svg>`
const fade = (id, ...colours) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colours.map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('')}</linearGradient>`

/* ---- An island with a white village */

const [BLUE, GREEN] = ['#2f6fb3', '#3d8a8f']
/** Nearly the same blue, so that at night no light comes on behind a dome. */
const DOME = '#2f6fb4'

/** A white house with one side in the shade. */
function house(x, foot, wide, high, { hasDome = false, hasDoor = false, windows = 1, blue = BLUE, shade = '#dfe8f0' } = {}) {
  const [top, size] = [foot - high, Math.min(15, wide * 0.16)]
  const window = (across, down) => n`<rect x="${x + across}" y="${top + high * down}" width="${size}" height="${size * 1.25}" rx="${size * 0.18}" fill="${blue}"/>`
  const parts = [n`<path d="M${x} ${foot}V${top}h${wide}V${foot}z" fill="#ffffff"/><path d="M${x + wide * 0.74} ${foot}V${top}h${wide * 0.26}V${foot}z" fill="${shade}"/>`]
  if (hasDome) {
    const [r, middle] = [wide * 0.36, x + wide / 2]
    parts.push(
      n`<path d="M${middle - r} ${top}a${r} ${r} 0 0 1 ${2 * r} 0z" fill="${DOME}"/>`,
      n`<path d="M${middle + r * 0.25} ${top - r * 0.97}a${r} ${r} 0 0 1 ${r * 0.75} ${r * 0.97}h${r * -0.62}q${r * 0.12} ${r * -0.6} ${r * -0.13} ${r * -0.97}z" fill="#23588f"/>`,
      n`<path d="M${middle} ${top - r - 15}v15M${middle - 5} ${top - r - 10}h10" stroke="#ffffff" stroke-width="3" fill="none"/>`,
    )
  }
  if (hasDoor) parts.push(n`<path d="M${x + wide * 0.45} ${foot}v${high * -0.4}a${size * 0.66} ${size * 0.66} 0 0 1 ${size * 1.32} 0v${high * 0.4}z" fill="${blue}"/>`, window(wide * 0.13, 0.3))
  else for (let at = 0; at < windows; at++) parts.push(window(wide * 0.13 + at * size * 2, 0.24))
  return parts.join('')
}

/** It climbs up the hill, from the back to the front. */
const ROWS = [
  { foot: 372, from: 1235, wide: [46, 70], high: [44, 66], dome: 1 },
  { foot: 432, from: 1150, wide: [54, 84], high: [52, 78], dome: 4 },
  { foot: 502, from: 1060, wide: [64, 98], high: [58, 88], dome: 1 },
  { foot: 584, from: 985, wide: [76, 116], high: [66, 98] },
]

function houses(random) {
  const parts = []
  ROWS.forEach(({ foot, from, wide, high, dome }, row) => {
    for (let x = from, at = 0; x < 1610; at++) {
      const [w, h] = [random(...wide), random(...high)]
      const hasDome = at === dome
      parts.push(house(x, foot + random(-7, 7), hasDome ? w * 1.18 : w, hasDome ? h * 1.12 : h, { hasDome, hasDoor: random() > 0.45, windows: random() > 0.5 ? 2 : 1, shade: row % 2 ? '#dbe5ee' : '#e2eaf2', blue: random() > 0.22 ? BLUE : GREEN }))
      x += w * random(0.86, 1.04)
    }
  })
  return parts.join('')
}

function bush(x, y, size, seed, colours) {
  const random = chance(seed)
  return many(130, () => {
    const [turn, far] = [random(0, Math.PI), Math.sqrt(random()) * size]
    return n`<circle cx="${x + Math.cos(turn) * far * 1.15}" cy="${y - Math.sin(turn) * far * 0.92}" r="${random(size * 0.07, size * 0.15)}" fill="${colours[Math.floor(random(0, colours.length))]}"/>`
  })
}

const boat = (x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-46 0h96q-8 24-26 24h-46q-18 0-24-24z" fill="#f7fafc"/><path d="M-46 0h96l-3 8h-90z" fill="#d9483b"/><path d="M2-6V-96" stroke="#7a4f2a" stroke-width="4"/><path d="M8-94q42 40 40 82H8z" fill="#ffffff"/><path d="M-4-84v72h-34q4-40 34-72z" fill="#e9f0f6"/></g>`

const mill = (x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-40 0l8-92h64l8 92z" fill="#ffffff"/><path d="M14 0l-3-92h21l8 92z" fill="#dfe8f0"/><path d="M-38-92L0-134l38 42z" fill="#b98a55"/><path d="M0-134l38 42H12z" fill="#9f7342"/><rect x="-22" y="-62" width="13" height="17" rx="2" fill="${BLUE}"/><path d="M-10 0v-26a9 9 0 0 1 18 0V0z" fill="${BLUE}"/><g transform="translate(-4 -98)">${many(8, at => `<g transform="rotate(${at * 45 + 12})"><path d="M0 0V-62" stroke="#8a6a45" stroke-width="3"/><path d="M2-24l16 6v-38l-16-6z" fill="#ffffff" opacity=".95"/></g>`)}<circle r="6" fill="#8a6a45"/></g></g>`

const cloud = (x, y, size, seen) =>
  `<g transform="translate(${x} ${y}) scale(${size})" opacity="${seen}" fill="#ffffff"><circle r="28"/><circle cx="34" cy="-14" r="36"/><circle cx="76" cy="-4" r="30"/><circle cx="104" cy="8" r="20"/><rect x="-28" width="152" height="28" rx="14"/></g>`

const DAY = {
  sky: [[0, '#58b4e4'], [0.55, '#b9e2f1'], [1, '#fdebcd']],
  sea: [[0, '#4fb3d1'], [0.45, '#2289b5'], [1, '#136493']],
  light: '<circle cx="700" cy="286" r="150" fill="#fff4d8" opacity=".28"/><circle cx="700" cy="286" r="104" fill="#fff4d8" opacity=".45"/><circle cx="700" cy="286" r="64" fill="#fffaf0"/>',
  clouds: [0.85, 0.75, 0.7],
}
const NIGHT = {
  sky: [[0, '#080f2c'], [0.55, '#1c2c63'], [1, '#5a4d8c']],
  sea: [[0, '#2c4a86'], [0.45, '#17326a'], [1, '#0b1d45']],
  light:
    '<circle cx="700" cy="250" r="128" fill="#cdd8ff" opacity=".08"/><circle cx="700" cy="250" r="88" fill="#cdd8ff" opacity=".12"/><circle cx="700" cy="250" r="54" fill="#fbf6e2"/><g fill="#e6dfc4"><circle cx="682" cy="236" r="9"/><circle cx="716" cy="262" r="13"/><circle cx="722" cy="228" r="6"/></g>',
  clouds: [0.34, 0.3, 0.28],
}

/** What lies on the ground and on the water. Its colours are those of the day. */
function land() {
  const random = chance(42)
  const glitter = many(46, at => {
    const wide = 24 + at * 3.4
    return n`<path d="M${690 + random(-wide, wide) * 1.25} ${446 + at * 5.6}h${random(16, 58 + at)}" stroke="#fff6df" stroke-width="${2 + at * 0.045}" stroke-linecap="round" opacity="${0.75 - at * 0.012}"/>`
  })
  const waves = many(44, () => n`<path d="M${random(0, 1500)} ${random(470, 740)}q12-7 24 0t24 0" stroke="#ffffff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".28"/>`)
  return `${glitter}${waves}
    <path d="M1600 300q-150 20-250 74t-190 100-140 118q-40 60-20 168h600z" fill="#dfc594"/><path d="M1600 560q-240 10-380 60t-230 140h610z" fill="#c39f68" opacity=".55"/>
    ${houses(random)}
    <path d="M940 760q40-96 150-128t240-30 270 8v150z" fill="#d8bb86"/>
    <path d="M0 760V604q70-44 160-34t150 66 120 124z" fill="#dfc594"/><path d="M0 760v-86q90-26 170 6t120 80z" fill="#c39f68" opacity=".6"/>
    ${mill(118, 604, 1.12)}${mill(248, 640, 0.86)}${boat(560, 560, 1.12)}${boat(842, 492, 0.5)}
    ${bush(1130, 742, 74, 5, ['#e0457b', '#c92f69', '#f27aa6', '#3f7d4e', '#e0457b'])}${bush(1500, 744, 92, 9, ['#e0457b', '#d2386f', '#f27aa6', '#357046'])}
    ${bush(1320, 764, 56, 12, ['#3f7d4e', '#55945f', '#e0457b'])}${bush(20, 764, 60, 15, ['#5d8f55', '#477a47', '#7ba862'])}`
}

/** Everything gets darker and bluer, and there is light behind most windows. */
function atNight(words) {
  const random = chance(77)
  const dark = hex => `#${[1, 3, 5].map((at, part) => Math.round(parseInt(hex.slice(at, at + 2), 16) * [0.27, 0.33, 0.5][part] + [12, 16, 34][part]).toString(16).padStart(2, '0')).join('')}`
  return words.replace(/#[0-9a-f]{6}/g, hex => (hex !== BLUE && hex !== GREEN ? dark(hex) : random() < 0.3 ? '#2b3c66' : random() > 0.5 ? '#ffd98c' : '#ffc766'))
}

/** The same island by day or at night. */
export function village(isNight = false) {
  const { sky, sea, light, clouds } = isNight ? NIGHT : DAY
  const random = chance(77)
  const stars = isNight ? many(170, () => n`<circle cx="${random(0, 1600)}" cy="${random(0, 350)}" r="${random(0.8, 2.4)}" fill="#fdfdff" opacity="${random(0.3, 1)}"/>`) : ''
  const far = '<path d="M0 446V392q90-42 190-30t170-34 190 48 150 70z" fill="#a9cfe0"/><path d="M560 446q90-54 190-38t140-30 170 24 190 44z" fill="#8fbfd6"/><path d="M0 446V420q120-34 250-16t230 42z" fill="#76acc8"/>'
  const as = isNight ? atNight : words => words
  // Both can stand on one page, so their colours have names of their own.
  const name = isNight ? 'night' : 'day'
  return svg(
    1600,
    760,
    `<defs>${fade(`${name}-sky`, ...sky)}${fade(`${name}-sea`, ...sea)}</defs><rect width="1600" height="446" fill="url(#${name}-sky)"/>${stars}${light}
    ${as(cloud(180, 130, 1.25, clouds[0]) + cloud(960, 92, 0.95, clouds[1]) + cloud(500, 196, 0.62, clouds[2]) + far)}<rect y="444" width="1600" height="316" fill="url(#${name}-sea)"/>${as(land())}`,
    'xMidYMax',
  )
}

/** A small one for each island: a hill, the sea, and one thing that belongs there. */
const ISLANDS = {
  naxos: ['#cfeaf6', '#9cc9de', '#e6d0a4', '<path d="M150 118v-66h14v66zM192 118v-66h14v66zM144 40h68v13h-68z" fill="#ffffff"/><path d="M140 118h76v8h-76z" fill="#e3e9ef"/>'],
  hydra: ['#ffe9cf', '#f2c49a', '#d9b27c', house(120, 128, 46, 40, { hasDoor: true }) + house(162, 128, 58, 54, { windows: 2 }) + house(214, 128, 40, 34)],
  symi: [
    '#e3f0e2',
    '#a8cbb0',
    '#d9c08c',
    many(4, at => {
      const [x, top] = [98 + at * 42, 84 - (at % 2) * 9]
      return `<path d="M${x} 128V${top}h40V128z" fill="${['#f2b880', '#f7e0b0', '#e9967a', '#9cc3d5'][at]}"/><path d="M${x - 3} ${top + 1}l23-17 23 17z" fill="#b5654a"/><path d="M${x + 12} 98h8v12h-8zM${x + 25} 98h8v12h-8z" fill="#ffffff"/>`
    }),
  ],
  folegandros: ['#d5e6fb', '#9fb9dc', '#e3cfa6', `<path d="M96 128l70-64 66 64z" fill="#cfae78"/>${house(146, 74, 38, 28, { hasDome: true })}`],
}
export function island(name) {
  const [sky, far, hill, thing] = ISLANDS[name]
  return svg(320, 180, `<rect width="320" height="180" fill="${sky}"/><circle cx="262" cy="42" r="17" fill="#fff8e6"/><path d="M0 124q60-34 120-18t100-14 100 32v60H0z" fill="${far}"/><path d="M30 136q60-24 140-20t120 20z" fill="${hill}"/>${thing}<rect y="134" width="320" height="46" fill="#2b8db8"/><path d="M20 150q9-5 18 0t18 0M120 160q9-5 18 0t18 0M230 148q9-5 18 0t18 0" stroke="#ffffff" stroke-width="2" fill="none" opacity=".5"/>`)
}

/* ---- A cake with lemons, and the sky at night */

export function cake() {
  const lemon = (x, y, size, turn) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})"><ellipse rx="52" ry="40" fill="#f7cf3d"/><path d="M48-14q18 6 18 14t-18 14z" fill="#f7cf3d"/><path d="M-48-14q-14 6-14 14t14 14z" fill="#eebd2a"/><path d="M-30 22q40 22 74-6-20 26-46 24-18-2-28-18z" fill="#e3aa1c" opacity=".55"/></g>`
  const slice = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size})"><circle r="40" fill="#f7cf3d"/><circle r="34" fill="#fffbe6"/>${many(8, at => `<path transform="rotate(${at * 45 + 22})" d="M0-4L-9-27q9-6 18 0z" fill="#fbdc62"/>`)}</g>`
  return svg(
    1600,
    620,
    `<rect width="1600" height="620" fill="#fff4d6"/><circle cx="1240" cy="120" r="260" fill="#ffe9b0"/><path d="M0 470h1600v150H0z" fill="#f6d488"/><path d="M0 470h1600v12H0z" fill="#eec36a"/>
    <ellipse cx="800" cy="500" rx="370" ry="34" fill="#ffffff"/><ellipse cx="800" cy="494" rx="330" ry="24" fill="#eef2f6"/>
    <path d="M520 486V330q0-30 30-30h500q30 0 30 30v156q-280 34-560 0z" fill="#efb95a"/><path d="M880 494V300h170q30 0 30 30v156q-90 10-200 8z" fill="#e0a240"/>
    <path d="M508 336q0-60 60-60h464q60 0 60 60 0 34-30 34t-34 28-34 28-34-30-32-20-34 34-38 30-36-34-34-26-38 22-36 26-34-30-32-24-34 26-34 26-34-34q-20-26-50-26z" fill="#fffdf5"/>
    ${slice(690, 262, 1)}${slice(800, 246, 1.15)}${slice(910, 262, 1)}${lemon(330, 462, 1.25, -12)}${lemon(236, 486, 0.95, 18)}${lemon(1290, 470, 1.2, 10)}${slice(1410, 474, 1.1)}
    <path d="M330 412q30-46 78-40-16 42-78 40zM1290 424q34-40 80-26-22 38-80 26z" fill="#6aa15a"/>`,
  )
}

export function nightSky() {
  const random = chance(7)
  const stars = many(260, () => n`<circle cx="${random(0, 1600)}" cy="${random(0, 560)}" r="${random(0.6, 2.3)}" fill="#ffffff" opacity="${random(0.25, 1)}"/>`)
  const figure = (points, lines) =>
    `<path d="${lines.map(([from, to]) => `M${points[from].join(' ')}L${points[to].join(' ')}`).join('')}" stroke="#9db8ff" stroke-width="1.6" opacity=".6"/>${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#ffffff"/><circle cx="${x}" cy="${y}" r="12" fill="#9db8ff" opacity=".22"/>`).join('')}`
  const plough = figure([[520, 180], [610, 150], [690, 176], [764, 210], [790, 290], [910, 300], [928, 214]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]])
  const orion = figure([[1200, 150], [1320, 170], [1236, 262], [1262, 256], [1288, 250], [1210, 372], [1336, 356]], [[0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [0, 1], [5, 6]])
  return svg(
    1600,
    760,
    `<defs>${fade('high', [0, '#0a1033'], [0.6, '#1d2a63'], [1, '#54509a'])}</defs><rect width="1600" height="760" fill="url(#high)"/>${stars}${plough}${orion}<path d="M250 190a74 74 0 1 0 74 74 58 58 0 0 1-74-74z" fill="#ffeec2"/>
    <path d="M0 760V610l170-120 130 96 150-150 190 170 130-80 170 120 180-160 170 130 150-90 160 120v114z" fill="#151a40"/><path d="M0 760v-70l220-90 190 80 230-96 210 96 240-100 230 90 280-80v170z" fill="#0b0f2b"/>`,
    'xMidYMax',
  )
}

/** The cover of a song. */
export const cover = () =>
  svg(600, 600, `<defs>${fade('warm', [0, '#0f766e'], [1, '#f59e0b'])}</defs><rect width="600" height="600" fill="url(#warm)"/><circle cx="300" cy="300" r="190" fill="#0b2f2c"/><circle cx="300" cy="300" r="120" fill="none" stroke="#17524d" stroke-width="10"/><circle cx="300" cy="300" r="58" fill="#fbbf24"/><circle cx="300" cy="300" r="12" fill="#0b2f2c"/>`)

/* ---- The small picture of each website: its colour, and what lies on it. */

export const MARKS = {
  islands: ['#1b86b8', '<circle cx="43" cy="21" r="8" fill="#ffd66b"/><path d="M8 40q12-16 24-8t24 8v8H8z" fill="#ffffff"/><path d="M8 47q8-5 16 0t16 0 16 0" stroke="#bfe6f7" stroke-width="4" fill="none" stroke-linecap="round"/>'],
  ferries: ['#0f3d75', '<path d="M12 37h40l-6 13H19z" fill="#ffffff"/><path d="M20 26h24v9H20z" fill="#8fc6ff"/><path d="M28 16h9v8h-9z" fill="#ff6b57"/>'],
  kitchen: ['#f4b927', '<circle cx="32" cy="32" r="18" fill="#fffbe6"/><path d="M32 32V16M32 32l14 8M32 32l-14 8" stroke="#f4b927" stroke-width="4" stroke-linecap="round"/>'],
  sky: ['#232a63', '<path d="M31 14a18 18 0 1 0 18 23 15 15 0 0 1-18-23z" fill="#ffe7a8"/><circle cx="47" cy="19" r="3" fill="#ffffff"/>'],
  garden: ['#d9472f', '<circle cx="32" cy="37" r="16" fill="#ff8a73"/><path d="M32 24q-2-10 8-13M22 21q10-4 20 0-10 10-20 0z" fill="#2f7d46" stroke="#2f7d46" stroke-width="3" stroke-linecap="round"/>'],
  books: ['#7c2d12', '<path d="M14 17q10-4 18 2 8-6 18-2v29q-10-4-18 2-8-6-18-2z" fill="#fde8d3"/><path d="M32 19v29" stroke="#7c2d12" stroke-width="3"/>'],
  radio: ['#0f766e', '<path d="M25 44V20l22-5v24" stroke="#ffffff" stroke-width="5" fill="none" stroke-linejoin="round"/><circle cx="20" cy="45" r="7" fill="#ffffff"/><circle cx="42" cy="40" r="7" fill="#ffffff"/>'],
  walks: ['#15803d', '<path d="M10 48l15-26 10 16 6-9 13 19z" fill="#d9f5e0"/><circle cx="45" cy="19" r="5" fill="#fde68a"/>'],
  post: ['#4f46e5', '<rect x="13" y="19" width="38" height="27" rx="5" fill="#ffffff"/><path d="M15 22l17 13 17-13" stroke="#4f46e5" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'],
  bank: ['#0f766e', '<path d="M12 27l20-12 20 12z" fill="#ffffff"/><path d="M18 30v14M28 30v14M37 30v14M46 30v14M12 48h40" stroke="#ffffff" stroke-width="4"/>'],
  shop: ['#be185d', '<path d="M17 27h30l3 22H14z" fill="#ffffff"/><path d="M24 27v-3a8 8 0 0 1 16 0v3" stroke="#ffffff" stroke-width="4" fill="none"/>'],
}
export const markOf = name => svg(64, 64, `<rect width="64" height="64" rx="15" fill="${MARKS[name][0]}"/>${MARKS[name][1]}`)
