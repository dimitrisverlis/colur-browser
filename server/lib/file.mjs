// Hands out a file, all of it or a part. Windows fetches updates in parts, and goes on where it was interrupted.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

/** What "bytes=100-199", "bytes=100-" or "bytes=-50" asks for. Nothing for any other wish: then all of it goes out. */
function partOf(wish = '', size) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(wish) ?? []
  if (!from && !to) return null
  const start = from ? Number(from) : Math.max(0, size - Number(to))
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1
  return { start, end }
}

export async function sendFile(file, { method, headers }, response) {
  const { size, mtime } = await stat(file)
  const about = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'last-modified': mtime.toUTCString(), etag: `"${size}-${mtime.getTime()}"` }
  const part = partOf(headers.range, size)
  if (part && part.start > part.end) {
    response.writeHead(416, { 'content-range': `bytes */${size}`, 'content-length': 0 }).end()
    return
  }
  const { start, end } = part ?? { start: 0, end: size - 1 }
  response.writeHead(part ? 206 : 200, { ...about, 'content-length': end - start + 1, ...(part ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) })
  if (method === 'HEAD' || !size) {
    response.end()
    return
  }
  // Whoever goes away in the middle ends it. That is no fault.
  await pipeline(createReadStream(file, { start, end }), response).catch(() => {})
}
