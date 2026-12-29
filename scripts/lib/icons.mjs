// Draws every picture that Firefox's branding needs from one file, icon.svg.
import sharp from 'sharp'

const svg = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`

const place = (icon, x, y, size) =>
  icon.replace('<svg ', `<svg x="${x}" y="${y}" width="${size}" height="${size}" `)

const draw = (source, width, height = width) =>
  sharp(Buffer.from(source), { density: 72 * Math.ceil(Math.max(width, height) / 256) }).resize(width, height)

export const png = (source, width, height) => draw(source, width, height).png().toBuffer()

const pixels = (source, size) => draw(source, size).ensureAlpha().raw().toBuffer()

/** One small picture inside an .ico file: colours from bottom to top, then an empty mask. */
function icoBitmap(rgba, size) {
  const maskRow = Math.ceil(size / 32) * 4
  const out = Buffer.alloc(40 + size * size * 4 + maskRow * size)
  out.writeUInt32LE(40, 0)
  out.writeInt32LE(size, 4)
  out.writeInt32LE(size * 2, 8)
  out.writeUInt16LE(1, 12)
  out.writeUInt16LE(32, 14)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4
      const to = 40 + ((size - 1 - y) * size + x) * 4
      out[to] = rgba[from + 2]
      out[to + 1] = rgba[from + 1]
      out[to + 2] = rgba[from]
      out[to + 3] = rgba[from + 3]
    }
  }
  return out
}

export async function ico(source, sizes) {
  const images = await Promise.all(
    sizes.map(async size => (size > 64 ? png(source, size) : icoBitmap(await pixels(source, size), size))),
  )
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((size, i) => {
    const entry = 6 + 16 * i
    header[entry] = header[entry + 1] = size % 256
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(images[i].length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += images[i].length
  })
  return Buffer.concat([header, ...images])
}

/** The sizes in a picture for a Mac, by Apple's short names. Some are the same one, for screens with small points and with large ones. */
const APPLE = { ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 }

async function icns(source) {
  const part = (name, data) => {
    const head = Buffer.alloc(8)
    head.write(name, 'latin1')
    head.writeUInt32BE(8 + data.length, 4)
    return Buffer.concat([head, data])
  }
  const parts = await Promise.all(Object.entries(APPLE).map(async ([name, size]) => part(name, await png(source, size))))
  return part('icns', Buffer.concat(parts))
}

/** 24-bit .bmp, the only format the Windows installer accepts. */
async function bmp(source, width, height) {
  const rgb = await draw(source, width, height).flatten({ background: '#fff' }).removeAlpha().raw().toBuffer()
  const row = Math.ceil((width * 3) / 4) * 4
  const out = Buffer.alloc(54 + row * height)
  out.write('BM')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(height, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  out.writeUInt32LE(row * height, 34)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 3
      const to = 54 + (height - 1 - y) * row + x * 3
      out[to] = rgb[from + 2]
      out[to + 1] = rgb[from + 1]
      out[to + 2] = rgb[from]
    }
  }
  return out
}

/** Returns { 'path inside the branding folder': file contents }. */
export async function brandingPictures({ icon, privateIcon, pdf, accent }) {
  const tile = source => svg(300, 300, place(source, 60, 60, 180))
  const page = `<path d="M56 12h104l56 56v168a8 8 0 0 1-8 8H56a8 8 0 0 1-8-8V20a8 8 0 0 1 8-8z" fill="#fafafa" stroke="#80808e" stroke-width="6"/>
    <path d="M160 12v56h56" fill="#e4e4ea" stroke="#80808e" stroke-width="6"/>`
  const plus = `<path d="M16 5v22M5 16h22" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`
  const frame = `<rect x="4" y="6" width="24" height="20" rx="3" fill="none" stroke="${accent}" stroke-width="3"/><path d="M4 12h24" stroke="${accent}" stroke-width="3"/>`
  const night = (width, height, size) =>
    svg(
      width,
      height,
      `<rect width="${width}" height="${height}" fill="#14171a"/>${place(icon, (width - size) / 2, (height - size) / 2, size)}`,
    )

  const jobs = {
    'firefox.ico': ico(icon, [16, 32, 48, 256]),
    'firefox64.ico': ico(icon, [16, 32, 48, 64]),
    'pbmode.ico': ico(privateIcon, [256]),
    'document.ico': ico(svg(256, 256, page + place(icon, 76, 96, 104)), [16, 32, 48, 256]),
    'document_pdf.ico': ico(pdf, [256]),
    'newtab.ico': ico(svg(32, 32, plus), [16, 32]),
    'newwindow.ico': ico(svg(32, 32, frame), [16, 32]),
    'VisualElements_150.png': png(tile(icon), 300),
    'VisualElements_70.png': png(tile(icon), 142),
    'PrivateBrowsing_150.png': png(tile(privateIcon), 300),
    'PrivateBrowsing_70.png': png(tile(privateIcon), 142),
    'content/about.png': png(svg(300, 236, place(icon, 70, 38, 160)), 300, 236),
    'content/about-logo.png': png(icon, 192),
    'content/about-logo@2x.png': png(icon, 384),
    'content/about-logo-private.png': png(privateIcon, 192),
    'content/about-logo-private@2x.png': png(privateIcon, 384),
    // On a Mac there is some room around a logo.
    'firefox.icns': icns(svg(1024, 1024, place(icon, 100, 100, 824))),
    'document.icns': icns(svg(256, 256, page + place(icon, 76, 96, 104))),
    'wizHeader.bmp': bmp(svg(150, 57, place(icon, 100, 8, 41)), 150, 57),
    'wizHeaderRTL.bmp': bmp(svg(150, 57, place(icon, 9, 8, 41)), 150, 57),
    'wizWatermark.bmp': bmp(night(164, 314, 96), 164, 314),
    'stubinstaller/bgstub.jpg': draw(night(1344, 822, 160), 1344, 822).jpeg({ quality: 90 }).toBuffer(),
  }
  for (const size of [16, 22, 24, 32, 48, 64, 128, 256]) jobs[`default${size}.png`] = png(icon, size)

  const names = Object.keys(jobs)
  const files = await Promise.all(Object.values(jobs))
  return Object.fromEntries(names.map((name, i) => [name, files[i]]))
}
