// A small website on this computer for tests: site({ '/': '<p>hello</p>', '/sea.svg': { type: 'image/svg+xml', body: '<svg…' } }), also with another
// `status` and more `headers`. `asked` is what the browser has wanted from it: { path, headers } of each.
import http from 'node:http'
import { createServer } from 'node:net'

export async function site(pages) {
  const asked = []
  const server = http.createServer((request, response) => {
    asked.push({ path: request.url, headers: request.headers })
    const page = pages[new URL(request.url, 'http://localhost').pathname]
    response.writeHead(page === undefined ? 404 : (page.status ?? 200), { 'content-type': page?.type ?? 'text/html; charset=utf-8', ...page?.headers })
    response.end(page?.body ?? page ?? 'not found')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    asked,
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => {
      server.closeAllConnections()
      return new Promise(resolve => server.close(resolve))
    },
  }
}

/** An address on which nobody answers. */
export async function nobody() {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return `http://127.0.0.1:${port}/`
}
