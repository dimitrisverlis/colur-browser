/* The drawing at the foot of the home page, one for each theme. Flat shapes one behind the other, in a few steps between the colour of the page and
 * that of the theme, and so quiet that whatever stands on them can be read. All of them are drawn here, out of numbers. */

const [WIDE, HIGH] = [1600, 500]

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
const disc = (fill, x, y, r) => `<circle fill="${fill}" cx="${round(x)}" cy="${round(y)}" r="${round(r)}"/>`
/** From this line down to the foot. */
const below = line => `${line}V${HIGH}H0Z`

/** A soft line across the whole width: hills when the waves are long, water when they are short. */
function swell(height, tall, long, from = 0) {
  let d = `M0 ${height}`
  for (let x = 0, up = from % 2 === 0; x < WIDE; x += long, up = !up) d += `Q${round(x + long / 2)} ${round(height + (up ? -tall : tall) * 2)} ${round(x + long)} ${height}`
  return below(d)
}

const hills = (tones, heights = [230, 300, 380]) =>
  heights.map((height, at) => path(tones[at], swell(height, 46 - at * 8, [820, 620, 900][at], at))).join('')

function ridge(fill, height, tall, step, random) {
  let d = `M0 ${height}`
  for (let x = 0, up = true; x < WIDE + step; x += random(step * 0.6, step * 1.3), up = !up) d += `L${round(x)} ${round(up ? height - random(tall * 0.5, tall) : height + random(0, tall * 0.25))}`
  return path(fill, `${d}V${HIGH}H0Z`)
}

/** Fir trees beside each other, each of them three steps wide. */
function firs(fill, foot, tall, step, random) {
  let d = ''
  for (let x = -20; x < WIDE + 40; x += random(step * 0.7, step * 1.25)) {
    const height = random(tall * 0.62, tall)
    const wide = height * 0.21
    const top = foot - height
    d += `M${round(x)} ${round(top)}l${round(wide * 0.55)} ${round(height * 0.36)}h${round(-wide * 0.2)}l${round(wide * 0.45)} ${round(height * 0.31)}h${round(-wide * 0.22)}l${round(wide * 0.5)} ${round(height * 0.33)}H${round(x - wide * 1.08)}l${round(wide * 0.5)} ${round(-height * 0.33)}h${round(-wide * 0.22)}l${round(wide * 0.45)} ${round(-height * 0.31)}h${round(-wide * 0.2)}Z`
  }
  return path(fill, `${d}M0 ${round(foot - 4)}H${WIDE}V${HIGH}H0Z`)
}

const olive = (leaves, wood, x, foot, size) =>
  path(wood, `M${round(x - size * 0.07)} ${foot}q${round(size * 0.03)} ${round(-size * 0.4)} ${round(-size * 0.08)} ${round(-size * 0.7)}h${round(size * 0.26)}q${round(-size * 0.1)} ${round(size * 0.34)} ${round(size * 0.03)} ${round(size * 0.7)}Z`) +
  [[-0.34, -0.82, 0.3], [0.02, -1.02, 0.37], [0.38, -0.84, 0.29], [0.04, -0.72, 0.33]].map(([dx, dy, r]) => disc(leaves, x + dx * size, foot + dy * size, r * size)).join('')

function comb(tones, random) {
  let all = ''
  const [r, wide, high] = [54, 54 * Math.sqrt(3), 81]
  for (let row = 0; row < 6; row++) {
    for (let at = -1; at < 19; at++) {
      const [x, y] = [at * wide + (row % 2 ? wide / 2 : 0), HIGH - row * high + 14]
      // Fewer of them the higher they are, and more of them at the sides.
      const side = Math.abs(x - WIDE / 2) / (WIDE / 2)
      if (random(0, 1) > 1.05 - row * 0.3 + side * 0.55) continue
      const points = Array.from({ length: 6 }, (_, corner) => [x + (r - 4) * Math.sin((corner * Math.PI) / 3), y + (r - 4) * Math.cos((corner * Math.PI) / 3)].map(round).join(' '))
      all += path(tones[Math.min(3, Math.floor(random(0, 3.99) * (1 - row * 0.12)))], `M${points.join('L')}Z`)
    }
  }
  return all
}

const DRAWINGS = {
  hills: tones => hills(tones),

  sea([a, b, c, d]) {
    const boat = path(d, 'M1500 262l-46 0q8 24 30 24h58q22 0 30-24zM1512 250v-92l58 92zM1502 250v-70l-40 70z')
    return path(a, swell(262, 9, 170)) + boat + path(b, swell(318, 11, 210, 1)) + path(c, swell(376, 12, 250)) + path(d, swell(438, 12, 300, 1))
  },

  forest([a, b, c, d]) {
    const random = chance(7)
    return path(a, swell(250, 40, 800)) + firs(b, 372, 150, 44, random) + firs(c, 442, 170, 58, random) + firs(d, 512, 150, 78, random)
  },

  olive([a, b, c, d]) {
    const trees = [[150, 372, 92], [430, 354, 78], [1130, 356, 84], [1420, 378, 104]].map(([x, foot, size]) => olive(c, d, x, foot, size)).join('')
    return path(a, swell(262, 40, 760)) + path(b, swell(350, 26, 620, 1)) + trees + path(c, swell(430, 22, 900)) + path(d, swell(482, 10, 700, 1))
  },

  sun: tones => comb(tones, chance(11)),

  sunset([a, b, c, d], sun) {
    const bands = [[318, a], [352, b], [396, c], [446, d]].map(([y, fill]) => path(fill, `M0 ${y}H${WIDE}V${HIGH}H0Z`)).join('')
    const shine = [[330, 150], [366, 118], [408, 90], [458, 60]].map(([y, half]) => path(sun, `M${1330 - half} ${y}h${half * 2}a5 5 0 0 1 0 10h${-half * 2}a5 5 0 0 1 0-10Z`, ' fill-opacity=".55"')).join('')
    return `${path(sun, 'M1180 318a150 150 0 0 1 300 0Z', ' fill-opacity=".8"')}${bands}${shine}`
  },

  cherry([a, b, c, d]) {
    const random = chance(23)
    const pair = (x, y, r, fill) =>
      `<path fill="none" stroke="${fill}" stroke-width="${round(r * 0.12)}" stroke-linecap="round" d="M${round(x - r * 0.9)} ${round(y - r * 0.8)}Q${round(x - r * 0.5)} ${round(y - r * 2.6)} ${round(x + r * 0.7)} ${round(y - r * 3.3)}Q${round(x + r * 1.1)} ${round(y - r * 2)} ${round(x + r * 1.25)} ${round(y - r * 0.55)}"/>` + disc(fill, x - r, y, r) + disc(fill, x + r * 1.3, y + r * 0.22, r)
    const row = (fill, y, r, step, from) => Array.from({ length: Math.ceil(WIDE / step) + 1 }, (_, at) => pair(from + at * step + random(-20, 20), y + random(-18, 18), r, fill)).join('')
    return row(a, 330, 34, 250, 60) + row(b, 400, 42, 280, 170) + row(c, 462, 50, 320, 20) + path(d, swell(494, 6, 420))
  },

  rose([a, b, c, d]) {
    const scales = (fill, y, r, from) => Array.from({ length: Math.ceil(WIDE / r / 2) + 2 }, (_, at) => disc(fill, from + at * r * 2, y, r - 3)).join('')
    return scales(a, 330, 80, 0) + scales(b, 396, 80, 80) + scales(a, 462, 80, 0) + scales(c, 470, 80, 0) + scales(d, 540, 80, 80)
  },

  lavender([a, b, c, d]) {
    const rows = []
    for (let at = -13; at <= 13; at++) {
      const [near, far] = [800 + at * 150, 800 + at * 34]
      rows.push(path(at % 2 ? c : d, `M${round(far - 11)} 330L${round(far + 11)} 330L${near + 62} ${HIGH}L${near - 62} ${HIGH}Z`))
    }
    return path(a, swell(284, 44, 700)) + path(b, `M0 330H${WIDE}V${HIGH}H0Z`) + rows.join('')
  },

  night([a, b, c, d], moon) {
    const random = chance(31)
    const stars = Array.from({ length: 34 }, () => disc(moon, random(20, WIDE - 20), random(8, 230), random(1.3, 3.4))).join('')
    return `${stars}${path(moon, 'M1480 60a62 62 0 1 0 58 84a50 50 0 0 1 -58 -84Z')}${ridge(a, 330, 130, 150, random)}${ridge(b, 392, 110, 130, random)}${ridge(c, 446, 80, 120, random)}${path(d, swell(486, 8, 520))}`
  },

  coffee([a, b, c, d]) {
    const steam = [1348, 1386, 1424].map((x, at) => `<path fill="none" stroke="${b}" stroke-width="11" stroke-linecap="round" d="M${x} ${at === 1 ? 236 : 250}q-20 -26 0 -52t0 -${at === 1 ? 60 : 46}"/>`).join('')
    const cup = path(c, 'M1280 278h212v52a106 92 0 0 1-212 0ZM1492 292h22a40 40 0 0 1 0 80h-34l10-22h22a18 18 0 0 0 0-36h-20Z') + path(d, 'M1248 424h276q-10 22-42 22h-192q-32 0-42-22Z')
    return path(a, swell(420, 18, 800)) + steam + cup + path(b, `M0 446H${WIDE}V${HIGH}H0Z`) + path(c, `M0 474H${WIDE}V${HIGH}H0Z`)
  },

  stone([a, b, c, d]) {
    const random = chance(43)
    return ridge(a, 330, 190, 230, random) + ridge(b, 396, 140, 190, random) + ridge(c, 448, 90, 160, random) + ridge(d, 492, 40, 130, random)
  },
}

/** One of them, for a style. `tones` are four colours from the one of the page to a stronger one, and `light` is for the sun, the moon and the stars. */
export function drawingOf(name, tones, light) {
  const draw = DRAWINGS[name] ?? DRAWINGS.hills
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${HIGH}" preserveAspectRatio="xMidYMax slice">${draw(tones, light)}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
