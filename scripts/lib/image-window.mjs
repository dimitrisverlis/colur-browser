// The picture in the window that opens with the disk image for a Mac: our sky, a card for the program, one for the folder of programs, and an arrow from the one to the other.
// The two icons and their names are drawn by the Mac itself. macOS 26 writes the names in black, also in the dark, and an older one may take white there. So they stand below
// the cards, where the sky is just as dark that both can be read.
import sharp from 'sharp'

/** In points. setup/mac/window.DS_Store says the same to the Mac, and also where the icons stand and how large they are (setup/mac/window.sh). */
export const [WIDE, HIGH] = [660, 420]
const [ICONS, MIDDLE] = [[176, 484], 176]
/** A card: from its middle to its sides, up and down. Below it there has to be room for the name. */
const [ASIDE, UP, DOWN] = [74, 72, 62]

const round = value => Math.round(value * 10) / 10

/** Numbers that look like chance, and are the same each time. */
function chance(seed) {
  let now = seed
  return (from, to) => {
    now = (now * 48271) % 2147483647
    return from + ((to - from) * now) / 2147483647
  }
}

/** Clouds beside each other, as behind the home page (theme-art.mjs). One shape, or where two of them meet it would be lighter. */
function clouds(fill, foot, wide, high, random, from) {
  let d = `M0 ${HIGH}V${round(foot - high * 0.14)}H${WIDE}V${HIGH}Z`
  for (let x = from; x < WIDE + wide; x += wide * random(0.74, 1)) {
    const [width, height] = [wide * random(0.84, 1.14), high * random(0.72, 1.1)]
    const heads = Math.round(random(4.6, 6.4))
    for (let at = 0; at < heads; at++) {
      const along = (at + 0.5) / heads
      const top = Math.sin(Math.PI * along)
      const r = round(height * (0.27 + 0.33 * top) * random(0.88, 1.12))
      const [cx, cy] = [round(x + (along - 0.5) * width), round(foot - height * 0.42 * top * random(0.8, 1.1))]
      d += `M${round(cx - r)} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`
    }
  }
  return `<path fill="${fill}" d="${d}"/>`
}

const card = x => `<rect x="${x - ASIDE}" y="${MIDDLE - UP}" width="${2 * ASIDE}" height="${UP + DOWN}" rx="30" fill="#ffffff" fill-opacity="0.93"/>`

export function drawing() {
  const random = chance(29)
  const [from, to] = [ICONS[0] + ASIDE + 30, ICONS[1] - ASIDE - 30]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${HIGH}" width="${WIDE}" height="${HIGH}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c63cf"/><stop offset="0.68" stop-color="#4a80e4"/><stop offset="1" stop-color="#6f9ff2"/></linearGradient></defs>
<rect width="${WIDE}" height="${HIGH}" fill="url(#sky)"/>
${clouds('#ffffff1f', 372, 190, 78, random, -30)}
${clouds('#ffffff33', 396, 150, 62, random, 20)}
${clouds('#ffffff59', 418, 120, 46, random, -10)}
${ICONS.map(card).join('')}
<path d="M${from} ${MIDDLE - 5}H${to - 6}M${to - 24} ${MIDDLE - 25}L${to - 4} ${MIDDLE - 5}L${to - 24} ${MIDDLE + 15}" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`
}

/** Each point is two points of the picture, and the Mac hears that from its density. */
export const picture = () =>
  sharp(Buffer.from(drawing()), { density: 144 }).resize(WIDE * 2, HIGH * 2).withMetadata({ density: 144 }).png({ compressionLevel: 9, palette: false }).toBuffer()
