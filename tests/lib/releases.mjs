// A GitHub of our own, as far as updates need one. The address in a browser names no version. GitHub leads from there to the file in the newest release, and
// from there to another place that knows it only for a while. Windows fetches the large file in parts, and goes on where it was interrupted.
import http from 'node:http'

/** What "bytes=100-199", "bytes=100-" or "bytes=-50" asks for. Nothing for any other wish: then all of it goes out. */
function partOf(wish = '', size) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(wish) ?? []
  if (!from && !to) return null
  const start = from ? Number(from) : Math.max(0, size - Number(to))
  return { start, end: from && to ? Math.min(Number(to), size - 1) : size - 1 }
}

const PART = 2 ** 20

/** As it comes from far away: so many megabytes in a second. */
async function trickle(bytes, response, pace) {
  for (let at = 0; at < bytes.length && !response.destroyed; at += PART) {
    response.write(bytes.subarray(at, at + PART))
    await new Promise(resolve => setTimeout(resolve, 1000 / pace))
  }
  response.end()
}

function send(bytes, { method, headers }, response, pace) {
  const about = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'last-modified': 'Tue, 29 Dec 2026 04:02:36 GMT', etag: `"${bytes.length}"` }
  const part = partOf(headers.range, bytes.length)
  if (part && part.start > part.end) return response.writeHead(416, { 'content-range': `bytes */${bytes.length}`, 'content-length': 0 }).end()
  const { start, end } = part ?? { start: 0, end: bytes.length - 1 }
  response.writeHead(part ? 206 : 200, { ...about, 'content-length': end - start + 1, ...(part && { 'content-range': `bytes ${start}-${end}/${bytes.length}` }) })
  if (method === 'HEAD') return response.end()
  return pace ? trickle(bytes.subarray(start, end + 1), response, pace) : response.end(bytes.subarray(start, end + 1))
}

/** `files` are those of the newest release, by their names, and can change at any time. With a `pace` they come slowly. Gives back its page, the folder of its
 * files, which addresses were asked for, and its end. */
export async function openReleases(files, { pace } = {}) {
  const asked = []
  const given = new Map()
  const server = http.createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://here')
    asked.push(`${request.method} ${request.url}`)
    const lead = where => response.writeHead(302, { location: where, 'cache-control': 'no-cache', 'content-length': 0 }).end()
    const [, latest] = /^\/latest\/download\/([\w.-]+)$/.exec(pathname) ?? []
    if (latest) return lead(`${base}/download/v99.0.0/${latest}`)
    const [, name] = /^\/download\/v99\.0\.0\/([\w.-]+)$/.exec(pathname) ?? []
    if (name && files[name]) {
      const number = String(given.size + 1)
      given.set(number, name)
      return lead(`${base}/assets/${number}?sp=r&se=soon`)
    }
    const found = searchParams.get('se') === 'soon' && files[given.get(pathname.replace('/assets/', ''))]
    return found ? send(Buffer.from(found), request, response, pace) : response.writeHead(404, { 'content-length': 0 }).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return {
    page: `${base}/latest`,
    folder: `${base}/download/v99.0.0/`,
    asked,
    close: () =>
      new Promise(resolve => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
