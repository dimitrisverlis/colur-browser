// A small Wikimedia Commons of our own: it answers like the real one (home-net.mjs), with pictures of one colour, and writes down what it is asked.
import http from 'node:http'
import { crc32, deflateSync } from 'node:zlib'

const part = (name, data) => {
  const all = Buffer.concat([Buffer.from(name), data])
  const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)]
  size.writeUInt32BE(data.length)
  check.writeUInt32BE(crc32(all))
  return Buffer.concat([size, all, check])
}
/** A picture of one colour, as a file. */
export function paper(width, height, [red, green, blue]) {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const line = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) line.set([red, green, blue], 1 + x * 3)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array(height).fill(line)))), part('IEND', Buffer.alloc(0))])
}

const value = words => ({ value: words })

/** `mood` is how it answers: "fine", "busy" (come later) or "odd" (something else than was asked for). */
export async function commons() {
  const there = { mood: 'fine', asked: [], pictures: [], headers: [] }
  let next = 1
  /** What it has besides good ones. Each of these has to be left out. */
  const others = address => [
    { title: 'File:Too high.jpg', imageinfo: [{ width: 2600, height: 4000 }] },
    { title: 'File:A strip.jpg', imageinfo: [{ width: 12000, height: 1500 }] },
    { title: 'File:Too small.jpg', imageinfo: [{ width: 1200, height: 800 }] },
    { title: 'File:Somebodys mark.jpg', imageinfo: [{ extmetadata: { Restrictions: value('trademarked') } }] },
    { title: 'File:Not for all.jpg', imageinfo: [{ extmetadata: { LicenseShortName: value('Fair use') } }] },
    { title: 'File:A skull.jpg', imageinfo: [{ extmetadata: { ImageDescription: value('The <b>skull</b> of a bear.') } }] },
    { title: 'File:Elsewhere.jpg', imageinfo: [{ thumburl: 'http://127.0.0.1:9/picture.png' }] },
    { title: 'File:A film.webm', imageinfo: [{ mime: 'video/webm' }] },
    { title: 'File:Nothing known.jpg', imageinfo: undefined },
  ].map(({ title, imageinfo }, at) => ({ pageid: 900 + at, title, ...(imageinfo && { imageinfo: [{ ...good(address, 900 + at).imageinfo[0], ...imageinfo[0], extmetadata: { ...good(address, 900 + at).imageinfo[0].extmetadata, ...imageinfo[0].extmetadata } }] }) }))
  const good = (address, id) => ({
    pageid: id,
    ns: 6,
    title: `File:Hill number ${id}.jpg`,
    imageinfo: [
      {
        size: 1000,
        width: 4800,
        height: 3000,
        mime: 'image/jpeg',
        thumburl: `${address}/pictures/${id}.png?utm=x`,
        url: `${address}/pictures/${id}.png`,
        descriptionurl: `${address}/wiki/File:Hill_number_${id}.jpg`,
        extmetadata: {
          Artist: value(`<a href="//commons.wikimedia.org/wiki/User:Maria" title="User:Maria">Maria P. &amp; Co</a> (<a href="/talk">talk</a> · <a href="/more">contribs</a>)`),
          ImageDescription: value(`<div class="description"><p>Hill <i>number</i> ${id} by the sea.  The road goes on for 3.5 km.</p><p>Second line</p><script>window.gone = 1</script></div>`),
          LicenseShortName: value('CC BY-SA 4.0'),
          LicenseUrl: value('http://creativecommons.org/licenses/by-sa/4.0'),
          Restrictions: value(''),
        },
      },
    ],
  })
  const server = http.createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, there.address)
    there.headers.push(request.headers)
    if (there.mood === 'busy') return response.writeHead(429, { 'Retry-After': '7200' }).end('Too many')
    if (there.mood === 'odd') return response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>Please sign in to this network')
    if (pathname === '/w/api.php') {
      there.asked.push(Object.fromEntries(searchParams))
      const pages = [...others(there.address), ...Array.from({ length: 4 }, () => good(there.address, next++))]
      return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ batchcomplete: true, query: { pages } }))
    }
    const id = Number(/^\/pictures\/(\d+)\.png$/.exec(pathname)?.[1])
    if (!id) return response.writeHead(404).end()
    there.pictures.push(id)
    // The second one is broken.
    response.writeHead(200, { 'content-type': 'image/jpeg' }).end(id === 2 ? Buffer.from('no picture at all') : paper(1920, 1200, colourOf(id)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  there.address = `http://127.0.0.1:${server.address().port}`
  there.close = () => new Promise(resolve => (server.close(resolve), server.closeAllConnections()))
  return there
}

/** Which colour the picture with this number has. */
export const colourOf = id => [(id * 67) % 256, (id * 131) % 256, (id * 29) % 256]
