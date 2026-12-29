/* The drawings behind the home page. Flat shapes one behind the other, in a few steps between the colour of the page and that of the theme, and so
 * quiet that whatever stands on them can be read. All of them are drawn here, out of numbers, and so somebody can change everything about them: how
 * high the land goes, how large everything is, how strong the colours are, what else is there, and where. */

import { tonesOf } from './theme-colours.mjs'

/** The paper. Its foot lies on the foot of the page, and on a low page its top does not show. */
export const [WIDE, HIGH] = [1600, 800]

/* No group in here is half transparent: the engine cuts such a group off when the drawing is large. */

/** Numbers that look like chance, and are the same each time. */
function chance(seed) {
  let now = seed
  return (from, to) => {
    now = (now * 48271) % 2147483647
    return from + ((to - from) * now) / 2147483647
  }
}

const round = value => Math.round(value * 10) / 10
const path = (fill, d, more = '') => `<path fill="${fill}" d="${d}"${more}/>`
const line = (ink, wide, d) => path('none', d, ` stroke="${ink}" stroke-width="${round(wide)}" stroke-linecap="round" stroke-linejoin="round"`)
const disc = (fill, x, y, r) => `<circle fill="${fill}" cx="${round(x)}" cy="${round(y)}" r="${round(r)}"/>`
const many = (count, one) => Array.from({ length: count }, (_, at) => one(at)).join('')
const placed = (x, y, size, all) => `<g transform="translate(${round(x)} ${round(y)}) scale(${Math.round(size * 1000) / 1000})">${all}</g>`

/* ---- Land and water. Each of these goes from one side of the paper to the other, and from its line down to the foot. `on` is the paper with its
 * measures: `up()` says where something is that usually lies so high above the foot. */

const land = (on, fill, d) => path(fill, `${d}V${on.high}H0Z`)

/** A soft line: hills when the waves are long, water when they are short. */
function swell(on, fill, height, tall, long, from = 0) {
  let d = `M0 ${height}`
  for (let x = 0, isUp = from % 2 === 0; x < on.wide; x += long, isUp = !isUp) d += `Q${round(x + long / 2)} ${round(height + (isUp ? -tall : tall) * 2)} ${round(x + long)} ${height}`
  return land(on, fill, d)
}
/** Where that line is at some place. */
function swellAt(x, height, tall, long, from = 0) {
  const part = (x % long) / long
  return height + ((Math.floor(x / long) + from) % 2 === 0 ? -4 : 4) * tall * part * (1 - part)
}

function ridge(on, fill, height, tall, step, random) {
  let d = `M0 ${height}`
  for (let x = 0, isUp = true; x < on.wide + step; x += random(step * 0.6, step * 1.3), isUp = !isUp) d += `L${round(x)} ${round(isUp ? height - random(tall * 0.5, tall) : height + random(0, tall * 0.25))}`
  return land(on, fill, d)
}

/** Fir trees beside each other, each of them three steps wide. */
function firs(on, fill, foot, tall, step, random) {
  let d = ''
  for (let x = -20; x < on.wide + 40; x += random(step * 0.7, step * 1.25)) {
    const height = random(tall * 0.62, tall)
    const wide = height * 0.21
    d += `M${round(x)} ${round(foot - height)}l${round(wide * 0.55)} ${round(height * 0.36)}h${round(-wide * 0.2)}l${round(wide * 0.45)} ${round(height * 0.31)}h${round(-wide * 0.22)}l${round(wide * 0.5)} ${round(height * 0.33)}H${round(x - wide * 1.08)}l${round(wide * 0.5)} ${round(-height * 0.33)}h${round(-wide * 0.22)}l${round(wide * 0.45)} ${round(-height * 0.31)}h${round(-wide * 0.2)}Z`
  }
  return land(on, fill, `${d}M0 ${round(foot - 4)}H${on.wide}`)
}

/** Clouds beside each other. Each has a few round heads, the largest of them near its middle. */
function clouds(on, fill, foot, wide, high, random, from) {
  let all = ''
  for (let x = from; x < on.wide + wide; x += wide * random(0.74, 1)) {
    const [width, height] = [wide * random(0.84, 1.14), high * random(0.72, 1.1)]
    const heads = Math.round(random(4.6, 6.4))
    for (let at = 0; at < heads; at++) {
      const along = (at + 0.5) / heads
      const top = Math.sin(Math.PI * along)
      all += disc(fill, x + (along - 0.5) * width, foot - height * 0.42 * top * random(0.8, 1.1), height * (0.27 + 0.33 * top) * random(0.88, 1.12))
    }
  }
  return all + land(on, fill, `M0 ${round(foot - high * 0.14)}H${on.wide}`)
}

/** Houses beside each other, as one shape. `tell` hears of each one: its left side, its top, how wide and how high it is. */
function houses(on, fill, foot, [low, tall], [slim, broad], random, tell = () => {}) {
  let d = ''
  for (let x = -10; x < on.wide; ) {
    const [wide, high] = [random(slim, broad), random(low, tall)]
    d += `M${round(x)} ${on.high}V${round(foot - high)}h${round(wide)}V${on.high}Z`
    tell(x, foot - high, wide, high)
    x += wide + (random(0, 1) > 0.75 ? random(4, 20) : 0)
  }
  return path(fill, d)
}

/* ---- What stands or flies somewhere. Each is drawn around its own middle. */

const olive = (leaves, wood, x, foot, size) =>
  path(wood, `M${round(x - size * 0.07)} ${round(foot)}q${round(size * 0.03)} ${round(-size * 0.4)} ${round(-size * 0.08)} ${round(-size * 0.7)}h${round(size * 0.26)}q${round(-size * 0.1)} ${round(size * 0.34)} ${round(size * 0.03)} ${round(size * 0.7)}Z`) +
  [[-0.34, -0.82, 0.3], [0.02, -1.02, 0.37], [0.38, -0.84, 0.29], [0.04, -0.72, 0.33]].map(([dx, dy, r]) => disc(leaves, x + dx * size, foot + dy * size, r * size)).join('')

const cherries = (fill, x, y, r) =>
  line(fill, r * 0.12, `M${round(x - r * 0.9)} ${round(y - r * 0.8)}Q${round(x - r * 0.5)} ${round(y - r * 2.6)} ${round(x + r * 0.7)} ${round(y - r * 3.3)}Q${round(x + r * 1.1)} ${round(y - r * 2)} ${round(x + r * 1.25)} ${round(y - r * 0.55)}`) +
  disc(fill, x - r, y, r) + disc(fill, x + r * 1.3, y + r * 0.22, r)

/** A house of the islands: a white cube with a door or windows, and sometimes a round roof. */
function cube(walls, shade, openings, x, foot, wide, high, roof) {
  const top = foot - high
  const side = wide * 0.24
  const opening = (from, y, w, h) => `M${round(x + from)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}Z`
  return (
    (roof ? `${path(roof, `M${round(x + wide * 0.14)} ${round(top + 1)}a${round(wide * 0.36)} ${round(wide * 0.36)} 0 0 1 ${round(wide * 0.72)} 0Z`)}${line(roof, 2.4, `M${round(x + wide / 2)} ${round(top - wide * 0.36)}v-9m-4 3h8`)}` : '') +
    path(walls, `M${round(x)} ${round(top)}h${round(wide)}V${round(foot)}H${round(x)}Z`) + path(shade, `M${round(x + wide - side)} ${round(top)}h${round(side)}V${round(foot)}h${round(-side)}Z`) +
    path(openings, opening(wide * 0.16, top + high * 0.24, wide * 0.15, wide * 0.19) + opening(wide * 0.45, foot - high * 0.46, wide * 0.17, high * 0.46))
  )
}

const windmill = (walls, shade, dark, x, foot, size) =>
  placed(x, foot, size, path(walls, 'M-34 0l8-104h52l8 104Z') + path(shade, 'M12-104h14l8 104h-14Z') + path(dark, 'M-32-102l32-40 32 40Z') + path(dark, 'M-9 0v-30a9 9 0 0 1 18 0V0Z') + line(dark, 3.4, many(4, at => { const [x1, y1] = [Math.cos(at * 0.785 + 0.3), Math.sin(at * 0.785 + 0.3)].map(part => part * 58); return `M${round(-6 - x1)} ${round(-108 - y1)}L${round(-6 + x1)} ${round(-108 + y1)}` })) + line(dark, 2, 'M-50-108a44 44 0 1 1 88 0a44 44 0 1 1-88 0'))

const temple = (fill, x, foot, size) => placed(x, foot, size, path(fill, `M-100 0v-9h200V0ZM-94-9v-5h188v5ZM-92-62h184v-12h-184ZM-98-74L0-108L98-74Z${many(8, at => `M${-90 + at * 24.6} -14v-48h11v48Z`)}`))

/** In the light it is a sun, and in the dark a moon. */
const sunOrMoon = (fill, isMoon) => (isMoon ? path(fill, 'M0-62a62 62 0 1 0 58 84a50 50 0 0 1-58-84Z') : disc(fill, 0, 0, 58))
const cloud = fill => path(fill, 'M-52 16a15 15 0 0 1 3-29.6a20 20 0 0 1 34-13a26 26 0 0 1 45 11a16 16 0 0 1 24 15a8.5 8.5 0 0 1 2 16.6Z')
const bird = (ink, x, y, s) => line(ink, s * 0.15, `M${x - s} ${round(y - s * 0.12)}q${round(s * 0.55)} ${round(-s * 0.5)} ${s} ${round(s * 0.2)}q${round(s * 0.45)} ${round(-s * 0.7)} ${s} ${round(-s * 0.2)}`)
const balloon = (skin, stripe) =>
  path(skin, 'M-100-44a100 100 0 0 1 200 0c0 62-62 95-74 132h-52c-12-37-74-70-74-132Z') + path(stripe, 'M0-144c-62 36-62 150-13 232h26c49-82 49-196-13-232Z') + path(skin, 'M-21 116h42l-5 28h-32Z') + line(skin, 4, 'M-24 88l5 30M24 88l-5 30')
/** With six corners and a long tail, as they go up here on Clean Monday. Its string goes down behind the land. */
function kite(one, other, x, y, high) {
  const corner = at => [Math.sin, Math.cos].map((part, side) => round((side ? -46 : 46) * part((at * Math.PI) / 3 + 0.3))).join(' ')
  const bow = (dx, dy) => `M${dx} ${dy}l-11-6v12ZM${dx} ${dy}l11-6v12Z`
  return (
    line(other, 1.6, `M0 0Q-60 ${round((high - y) * 0.6)} -190 ${round(high - y)}`) + line(one, 2.4, 'M-13 44q-34 34-4 66t-20 70') + path(one, bow(-25, 82) + bow(-13, 118) + bow(-20, 150)) +
    many(6, at => path(at % 2 ? one : other, `M0 0L${corner(at)}L${corner(at + 1)}Z`))
  )
}
const boat = fill => path(fill, 'M-59 0q8 24 30 24h58q22 0 30-24ZM-1-12v-92l58 92ZM-11-12v-70l-40 70Z')

/* ---- What somebody can put into any of them: how to draw it, and where it is at first: from the left, above the foot, and how large. */

export const THINGS = {
  stars: {},
  sun: { half: 62, places: [[88, 500, 0.86]], draw: ({ light, isDark, always }) => sunOrMoon(light, always ? always === 'moon' : isDark) },
  clouds: { places: [[80, 372, 1.2], [1360, 316, 1.4], [385, 292, 0.9]], draw: ({ tones: [a] }) => cloud(a) },
  birds: { half: 70, places: [[1330, 500, 1]], draw: ({ tones: [, , , d] }) => [[0, 0, 20], [54, -22, 15], [84, 22, 13], [-50, -34, 12]].map(([x, y, s]) => bird(d, x, y, s)).join('') },
  kite: { half: 96, places: [[218, 480, 1]], draw: ({ tones: [, b, , d] }, { x, y, high }) => kite(d, b, x, y, high) },
  balloons: { half: 150, places: [[1520, 428, 0.46], [76, 316, 0.27]], draw: ({ tones: [a, b, c, d] }, { at }) => (at ? balloon(c, a) : balloon(d, b)) },
  boat: { half: 84, places: [[1514, 0, 1]], draw: ({ tones: [, , , d] }) => boat(d) },
}

/* ---- The drawings: the numbers that each begins with, what is in it as long as nobody says anything else, and its land. One with water says how high
 * that is, and gets the boat to lay it between its waves. */

export const SCENES = {
  sky: {
    seed: 17,
    things: ['clouds', 'balloons'],
    draw: (on, [a, b, c, d]) => clouds(on, a, on.up(120), 380, 146, on.chance(0), 120) + clouds(on, b, on.up(72), 350, 116, on.chance(1), -40) + clouds(on, c, on.up(34), 320, 90, on.chance(2), 90) + clouds(on, d, on.up(2), 270, 62, on.chance(3), 10),
  },
  sea: {
    seed: 3,
    things: ['boat'],
    water: 238,
    draw(on, tones, { floating }) {
      const random = on.chance(0)
      const from = Math.floor(on.mix ? random(0, 1.99) : 0)
      return [[238, 9, 170], [182, 11, 210], [124, 12, 250], [62, 12, 300]].map(([height, tall, long], at) => (at === 1 ? floating : '') + swell(on, tones[at], on.up(height), tall, on.mix ? long * random(0.75, 1.3) : long, at + from)).join('')
    },
  },
  island: {
    seed: 5,
    things: ['boat', 'sun'],
    places: { boat: [[600, 0, 0.9]] },
    water: 76,
    draw(on, [a, b, c, d], { light, isDark, floating }) {
      const random = on.chance(0)
      const [middle, half, top] = [on.wide * (on.mix ? on.chance(6)(0.2, 0.82) : 0.79), 500, on.up(250)]
      const foot = on.up(70)
      const hill = x => { const part = Math.min(1, Math.abs(x - middle) / half); return foot - (foot - top) * (1 - part * part) ** 1.6 }
      const shape = Array.from({ length: 41 }, (_, at) => middle - half + at * (half / 20)).map(x => `L${round(x)} ${round(hill(x))}`).join('')
      const windows = isDark ? light : d
      let village = ''
      // From the top of the hill down, so that each row stands before the one above it.
      for (let row = 0; row < 5; row++) {
        const depth = (row + 0.6) / 5
        for (let x = middle - half * (0.32 + row * 0.13); x < middle + half * (0.3 + row * 0.13); x += random(50, 92)) {
          const [wide, high] = [random(38, 60), random(34, 54)]
          const ground = hill(x + wide / 2) + (foot - hill(x + wide / 2)) * depth * 0.8 + random(0, 8)
          if (random(0, 1) > 0.2) village += cube(a, b, windows, x, Math.min(foot + 2, ground + 20), wide, high, random(0, 1) > 0.76 ? d : null)
        }
      }
      return swell(on, a, on.up(118), 34, 700, 1) + path(c, `M${round(middle - half)} ${foot}${shape}V${on.high}H${round(middle - half)}Z`) + windmill(a, b, d, middle - half * 0.02, top + 6, 0.62) + village +
        swell(on, b, on.up(76), 6, 190) + floating + swell(on, c, on.up(46), 7, 230, 1) + swell(on, d, on.up(16), 7, 280)
    },
  },
  forest: {
    seed: 7,
    draw: (on, [a, b, c, d]) => swell(on, a, on.up(250), 40, 800) + firs(on, b, on.up(128), 150, 44, on.chance(1)) + firs(on, c, on.up(58), 170, 58, on.chance(2)) + firs(on, d, on.up(-12), 150, 78, on.chance(3)),
  },
  hills: {
    seed: 13,
    draw(on, tones) {
      const random = on.chance(0)
      return [[270, 46, 820], [200, 38, 620], [120, 30, 900]].map(([height, tall, long], at) => swell(on, tones[at], on.up(height), tall, on.mix ? long * random(0.7, 1.25) : long, at + (on.mix % 2))).join('')
    },
  },
  mountains: {
    seed: 43,
    draw: (on, tones) => [[170, 190, 230], [104, 140, 190], [52, 90, 160], [8, 40, 130]].map(([height, tall, step], at) => ridge(on, tones[at], on.up(height), tall, step, on.chance(at))).join(''),
  },
  night: {
    seed: 31,
    things: ['sun', 'stars'],
    places: { sun: [[1482, 392, 1]] },
    always: 'moon',
    draw: (on, tones) => [[170, 130, 150], [108, 110, 130], [54, 80, 120]].map(([height, tall, step], at) => ridge(on, tones[at], on.up(height), tall, step, on.chance(at + 1))).join('') + swell(on, tones[3], on.up(14), 8, 520),
  },
  sunset: {
    seed: 19,
    things: ['sun'],
    places: { sun: [[1330, 182, 2.55]] },
    always: 'sun',
    water: 182,
    draw(on, tones, { glow, sun, floating }) {
      const heights = [182, 148, 104, 54]
      const shine = (at, half) => (sun ? path(glow, `M${round(sun - half)} ${round(on.up(heights[at]) + 13)}h${half * 2}a5 5 0 0 1 0 10h${-half * 2}a5 5 0 0 1 0-10Z`, ' fill-opacity=".55"') : '')
      return heights.map((height, at) => path(tones[at], `M0 ${on.up(height)}H${on.wide}V${on.high}H0Z`) + shine(at, [150, 118, 90, 60][at]) + (at ? '' : floating)).join('')
    },
  },
  city: {
    seed: 29,
    draw(on, [a, b, c, d], { light, isDark }) {
      const random = on.chance(5)
      let [lit, dim] = ['', '']
      const windows = (x, top, wide, high) => {
        const [columns, rows] = [Math.floor((wide - 8) / 15), Math.min(7, Math.floor((high - 12) / 20))]
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            const one = `M${round(x + (wide - columns * 15) / 2 + column * 15 + 4)} ${round(top + 12 + row * 20)}h7v9h-7Z`
            if (random(0, 1) > 0.66) lit += one
            else dim += one
          }
        }
      }
      const rock = [on.wide * (on.mix ? on.chance(0)(0.14, 0.86) : 0.2), on.up(214)]
      const far = houses(on, a, on.up(60), [80, 236], [34, 82], on.chance(1))
      const middle = houses(on, b, on.up(44), [54, 150], [44, 92], on.chance(2))
      const near = houses(on, c, on.up(20), [44, 104], [58, 108], on.chance(3), windows)
      return (
        far + path(b, `M${round(rock[0] - 300)} ${on.high}L${round(rock[0] - 170)} ${round(rock[1] + 60)}l34-48L${round(rock[0] - 124)} ${rock[1]}H${round(rock[0] + 130)}l22 34 40 20L${round(rock[0] + 330)} ${on.high}Z`) + temple(c, rock[0], rock[1] + 1, 1.05) + middle + near +
        path(isDark ? light : a, lit, isDark ? ' fill-opacity=".75"' : '') + path(b, dim) + houses(on, d, on.up(-6), [22, 48], [70, 150], on.chance(4))
      )
    },
  },
  olives: {
    seed: 37,
    draw(on, [a, b, c, d]) {
      const random = on.chance(0)
      const [height, tall, long] = [on.up(150), 26, 620]
      let trees = ''
      // Fewer of them in the middle, where the page stands.
      for (let x = random(60, 150); x < on.wide - 40; x += random(150, 330)) trees += olive(c, d, x, swellAt(x, height, tall, long, 1) + 12, random(72, 106))
      return swell(on, a, on.up(238), 40, 760) + swell(on, b, height, tall, long, 1) + trees + swell(on, c, on.up(70), 22, 900) + swell(on, d, on.up(18), 10, 700, 1)
    },
  },
  lavender: {
    seed: 47,
    draw(on, [a, b, c, d]) {
      const [horizon, middle] = [on.up(170), on.wide * (on.mix ? on.chance(0)(0.2, 0.8) : 0.5)]
      const count = Math.ceil((on.wide / 150) * 1.3)
      const rows = many(count * 2 + 1, at => {
        const [near, far] = [middle + (at - count) * 150, middle + (at - count) * 34]
        return path((at - count) % 2 ? c : d, `M${round(far - 11)} ${horizon}L${round(far + 11)} ${horizon}L${round(near + 62)} ${on.high}L${round(near - 62)} ${on.high}Z`)
      })
      return swell(on, a, on.up(216), 44, 700, on.mix) + path(b, `M0 ${horizon}H${on.wide}V${on.high}H0Z`) + rows
    },
  },
  comb: {
    seed: 11,
    draw(on, tones) {
      const [r, wide, high] = [54, 54 * Math.sqrt(3), 81]
      const rows = Math.max(2, Math.round((480 * on.tall) / on.size / high))
      return many(rows, row => {
        const random = on.chance(row)
        return many(Math.ceil(on.wide / wide) + 2, at => {
          const [x, y] = [(at - 1) * wide + (row % 2 ? wide / 2 : 0), on.high - row * high + 14]
          // Fewer of them the higher they are, and more of them at the sides.
          const side = Math.abs(x - on.wide / 2) / (on.wide / 2)
          const [isThere, tone] = [random(0, 1) <= 1.05 - (row * 1.8) / rows + side * 0.55, random(0, 3.99)]
          if (!isThere) return ''
          const points = Array.from({ length: 6 }, (_, corner) => [x + (r - 4) * Math.sin((corner * Math.PI) / 3), y + (r - 4) * Math.cos((corner * Math.PI) / 3)].map(round).join(' '))
          return path(tones[Math.min(3, Math.floor(tone * (1 - (row * 0.72) / rows)))], `M${points.join('L')}Z`)
        })
      })
    },
  },
  cherries: {
    seed: 23,
    draw(on, [a, b, c, d]) {
      const rows = Math.max(1, Math.round((3 * on.tall) / on.size))
      const all = Array.from({ length: rows }, (_, at) => {
        const random = on.chance(at)
        const [fill, r, step] = [[c, 50, 320], [b, 42, 280], [a, 34, 250]][Math.min(2, at)]
        return many(Math.ceil(on.wide / step) + 1, one => cherries(fill, [20, 170, 60][at % 3] + one * step + random(-20, 20), on.high - 38 - at * 65 + random(-18, 18), r))
      })
      return all.reverse().join('') + swell(on, d, on.high - 6, 6, 420)
    },
  },
  petals: {
    seed: 53,
    draw(on, [a, b, c, d]) {
      const rows = Math.max(2, Math.round((4 * on.tall) / on.size))
      const random = on.chance(0)
      // Two rows of one colour would run into each other.
      const tones = [d, c, b, a]
      return Array.from({ length: rows }, (_, at) => many(Math.ceil(on.wide / 160) + 2, one => disc(tones[at] ?? (at % 2 ? a : b), (at % 2 ? 0 : 80) + one * 160, on.high + 40 - at * 70 + (on.mix ? random(-14, 14) : 0), on.mix ? random(68, 82) : 77)))
        .reverse()
        .join('')
    },
  },
  coffee: {
    seed: 59,
    draw(on, [a, b, c, d]) {
      const table = on.up(54)
      const x = on.wide * (on.mix ? on.chance(0)(0.1, 0.9) : 0.875)
      const steam = [-38, 0, 38].map((from, at) => line(b, 11, `M${from} ${at === 1 ? -210 : -196}q-20-26 0-52t0-${at === 1 ? 60 : 46}`)).join('')
      const cup = path(c, 'M-106-168h212v52a106 92 0 0 1-212 0ZM106-154h22a40 40 0 0 1 0 80h-34l10-22h22a18 18 0 0 0 0-36h-20Z') + path(d, 'M-138-22h276q-10 22-42 22h-192q-32 0-42-22Z')
      return swell(on, a, on.up(80), 18, 800, on.mix) + placed(x, table, 1, steam + cup) + path(b, `M0 ${table}H${on.wide}V${on.high}H0Z`) + path(c, `M0 ${on.up(26)}H${on.wide}V${on.high}H0Z`)
    },
  },
}

/** Which one belongs to a theme, when it is not called the same. */
const OF_THEME = { blue: 'sky', olive: 'olives', sun: 'comb', cherry: 'cherries', rose: 'petals', stone: 'mountains', own: 'hills' }
export const sceneOf = name => (Object.hasOwn(SCENES, name) ? name : (OF_THEME[name] ?? 'sky'))

/* ---- What somebody has changed about it. It is kept as words in one setting, and whatever makes no sense there counts as not said. */

/** From, to, and how it is at first. All of them are parts of a hundred. */
export const MEASURES = { tall: [40, 220, 100], size: [60, 200, 100], much: [30, 200, 100] }

export function detailsOf(words) {
  let said
  try {
    said = JSON.parse(words || '{}') ?? {}
  } catch {
    said = {}
  }
  const number = (value, from, to) => (Number.isFinite(value) ? Math.min(to, Math.max(from, value)) : null)
  const spots = Object.entries(Object(said.spots)).filter(([name, spot]) => /^\w+$/.test(name) && Array.isArray(spot) && spot.length === 2 && spot.every(Number.isFinite))
  return {
    ...Object.fromEntries(Object.entries(MEASURES).map(([name, [from, to, usual]]) => [name, number(said[name], from, to) ?? usual])),
    scene: Object.hasOwn(SCENES, said.scene) ? said.scene : null,
    hue: number(said.hue, 0, 359),
    mix: Math.floor(number(said.mix, 0, 999) ?? 0),
    flip: said.flip === true,
    things: Array.isArray(said.things) ? Object.keys(THINGS).filter(name => said.things.includes(name)) : null,
    spots: Object.fromEntries(spots.map(([name, [x, y]]) => [name, [number(x, 0, WIDE), number(y, 0, HIGH)]])),
  }
}

/** Which things are in it now, and which could be. A boat needs water. */
export function thingsIn(name, { scene, things }) {
  const { water, things: usual = [] } = SCENES[scene ?? sceneOf(name)]
  const could = Object.keys(THINGS).filter(one => one !== 'boat' || water)
  return { could, are: could.filter(one => (things ?? usual).includes(one)) }
}

/** Where each of them is, from the left and above the foot, on the whole paper: { id, name, at, x, y, size, half }, and `half` is about how far it goes
 * from its middle. */
export function spotsIn(name, details) {
  const { seed, water, places = {} } = SCENES[details.scene ?? sceneOf(name)]
  const tall = details.tall / 100
  const random = chance(seed + 909 + details.mix * 7919)
  /** In another arrangement they are somewhere else, too: at the sides, where the page leaves room for them. */
  const mixed = (one, x, height) => {
    const [side, along, up] = [random(0, 1), random(0, 1), random(-70, 70)]
    if (!details.mix) return [x, height]
    if (one === 'boat' || height === water) return [240 + along * 1120, height]
    return [side < 0.5 ? 70 + along * 270 : 1530 - along * 270, Math.max(270, height + up)]
  }
  const spots = thingsIn(name, details).are.flatMap(one => {
    // What is in the sky makes way for land that goes higher.
    const lift = height => (one === 'boat' ? water * tall : height === water ? height * tall : height + Math.max(0, tall - 1) * 220)
    return (places[one] ?? THINGS[one].places ?? []).map(([usualX, usualHeight, size], at) => {
      const id = `${one}${at || ''}`
      const [x, height] = mixed(one, usualX, usualHeight)
      const [ownX, ownY] = details.spots[id] ?? []
      return { id, name: one, at, x: ownX ?? x, y: one === 'boat' ? lift() : (ownY ?? Math.min(530, lift(height))), size, half: ((THINGS[one].half ?? 0) * size * details.size) / 100, isOwn: ownX !== undefined }
    })
  })
  // Whatever nobody has laid somewhere goes a little to the middle, as long as something else is there already. Clouds lie behind everything.
  const solid = spots.filter(({ half }) => half)
  for (const spot of solid.filter(({ isOwn }) => !isOwn)) {
    const others = solid.filter(other => other.isOwn || solid.indexOf(other) < solid.indexOf(spot))
    const step = spot.x < WIDE / 2 ? 20 : -20
    const isTaken = () => others.some(other => Math.abs(other.x - spot.x) < (other.half + spot.half) * 0.8 && Math.abs(other.y - spot.y) < (other.half + spot.half) * 0.95)
    for (let tries = 0; tries < 24 && isTaken(); tries++) spot.x += step
  }
  return spots
}

function stars(on, fill) {
  const random = on.chance(9)
  // More of them lower down, where the page leaves more room.
  return many(46, () => disc(fill, random(16, on.wide - 16), on.high - (random(240, 420) + random(0, 330) * random(0, 1)) / on.size, random(1.3, 3.3)))
}

/** The drawing as words of SVG. */
function draw(name, details, { tones, light, glow }, isDark) {
  const { seed, always, draw: drawLand } = SCENES[details.scene ?? sceneOf(name)]
  const [tall, size] = [details.tall / 100, details.size / 100]
  const [wide, high] = [round(WIDE / size), round(HIGH / size)]
  // Each part has numbers of its own, so that nothing jumps about while somebody makes everything larger.
  const on = { wide, high, tall, size, mix: details.mix, up: height => round(high - (height * tall) / size), chance: part => chance(seed + part * 101 + details.mix * 7919) }
  const spots = spotsIn(name, details)
  const colours = { tones, light: always === 'sun' ? glow : light, isDark, always }
  const thing = ({ name: one, at, x, y, size: large }) => {
    const place = { x: x / size, y: high - y / size, high, at }
    return placed(place.x, place.y, large, THINGS[one].draw(colours, place))
  }
  const [floating, flying] = [spots.filter(one => one.name === 'boat'), spots.filter(one => one.name !== 'boat')].map(all => all.map(thing).join(''))
  const sky = thingsIn(name, details).are.includes('stars') ? stars(on, light) : ''
  const all = sky + flying + drawLand(on, tones, { light, glow, isDark, floating, sun: spots.find(one => one.name === 'sun')?.x / size })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} ${high}" preserveAspectRatio="xMidYMax slice">${details.flip ? `<g transform="translate(${wide} 0) scale(-1 1)">${all}</g>` : all}</svg>`
}

/** What a theme has behind the home page, for a style: in the light, and in the dark. */
export const drawingsOf = (name, theme, details = detailsOf('')) =>
  tonesOf(theme, details).map((colours, at) => `url("data:image/svg+xml,${encodeURIComponent(draw(name, details, colours, at === 1))}")`)
