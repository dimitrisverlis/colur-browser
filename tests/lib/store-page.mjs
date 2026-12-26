// A small Chrome Web Store on this computer: pages that are built like the real ones, and the packages behind them. The real
// one gives its parts other class names from time to time, and goes from one extension to the next without loading a page.
import http from 'node:http'
import { zip } from './crx.mjs'

/** Runs in the page. `items` is { id: { name, kind, bare } }. */
function build(items) {
  const make = (tag, properties = {}, ...children) => {
    const element = document.createElement(tag)
    for (const [name, value] of Object.entries(properties)) element.setAttribute(name, value)
    // Nothing may depend on these.
    element.className = `${element.className} x${Math.random().toString(36).slice(2, 8)}`.trim()
    element.append(...children)
    return element
  }
  const button = (words, properties) => make('button', properties, make('span'), make('span', {}, words), make('span'))
  let times = 0

  const page = () => {
    const [, id] = /^\/detail\/(?:[^/]+\/)?([a-p]{32})/.exec(location.pathname) ?? []
    if (!id) return make('main', {}, make('h1', {}, 'Discover'), ...Object.entries(items).map(([one, { name }]) => make('p', {}, make('a', { href: `/detail/x/${one}` }, name))))
    const { name, kind = 'Extension', bare } = items[id]
    const line = make('div', { id: `c${++times}` })
    // Comes a moment later, as in the real one.
    setTimeout(() => {
      const words = 'Switch to Chrome to install extensions and themes'
      line.append(make('div', { class: 'line' }, make('div', {}, make('i', { role: 'img', 'aria-label': 'Info' }, 'i'), make('div', {}, words)), make('div', {}, button('Install Chrome', { 'aria-label': `${words} Install Chrome` }))))
    }, 60)
    // The real one names its line, but by a name that the line has lost by the time somebody looks.
    const add = button('Add to Chrome', { class: 'main', disabled: '', 'aria-describedby': `i${times}` })
    document.title = `${name} - Chrome Web Store`
    return make(
      'main',
      {},
      make(
        'section',
        {},
        line,
        make('section', { class: 'head' }, make('div', {}, make('div', {}, make('img', { alt: '', src: '/picture.svg' }), make('h1', {}, name)), make('div', {}, make('div', {}, ...(bare ? [] : [add]))))),
        make('div', {}, make('a', { href: `/category/${kind.toLowerCase()}s`, class: 'chip' }, kind), button('Share')),
      ),
      make('section', {}, make('h2', {}, 'Overview'), make('p', {}, `What ${name} can do. `.repeat(12)), button('Send', { class: 'main', disabled: '' })),
    )
  }

  /** The old page stays for a moment, hidden, in front of the new one. */
  const show = () => {
    for (const old of document.querySelectorAll('c-wiz')) old.style.display = 'none'
    document.body.append(make('c-wiz', {}, page()))
    setTimeout(() => document.querySelectorAll('c-wiz:has(~ c-wiz)').forEach(old => old.remove()), 1500)
  }
  window.go = path => {
    history.pushState(null, '', path)
    show()
  }
  window.addEventListener('popstate', show)
  document.body.append(make('header', {}, 'chrome web store', button('Sign in', { class: 'main' })), make('nav', {}, ...['Discover', 'Extensions', 'Themes'].map(words => button(words, { role: 'tab' }))))
  show()
}

const STYLE = `
  :root { color-scheme: light } body { margin: 0 16px; font: 15px/1.5 "Google Sans", Arial, sans-serif; color: #1f1f1f; background: #fff }
  header { display: flex; justify-content: space-between; align-items: center; height: 64px; font-size: 21px }
  button { border: 0; border-radius: 99px; padding: 9px 16px; background: none; font: 500 14px Arial; color: #0b57d0 } nav button { color: #444746 }
  .main { padding: 11px 24px; background: #0b57d0; color: #fff } .main:disabled { background: #e3e3e3; color: #9a9a9a }
  .line { display: flex; justify-content: space-between; align-items: center; margin: 24px 0; padding: 12px 18px; border-radius: 8px; background: #d3e3fd } .line > div { display: flex; gap: 24px; align-items: center }
  .head > div { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin: 32px 0 } .head img { width: 56px; height: 56px; vertical-align: middle; margin-right: 18px } h1 { display: inline; font-size: 30px; font-weight: 500 }
  .chip { padding: 9px 14px; border-radius: 8px; background: #f0f4f9; color: #1f1f1f; text-decoration: none }`

/** One that comes from anywhere else. */
const UNSIGNED = zip({ 'manifest.json': '{ "manifest_version": 2, "name": "Unsigned", "version": "1", "browser_specific_settings": { "gecko": { "id": "unsigned@custom.invalid" } } }' })
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#0d9488"/></svg>'

/** Stands where the internet would be and says no at once, so that nothing leaves this computer. */
export async function noInternet(t) {
  const asked = []
  const no = (request, socket) => {
    asked.push(request.url)
    socket.end('HTTP/1.1 502 No\r\n\r\n')
  }
  const server = http.createServer((request, response) => no(request, response.socket)).on('connect', no)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { port } = server.address()
  return { asked, settings: { 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': port, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': port } }
}

/** `items` is { id: { name, kind, bare, answer } }. A bare page has no button to add it. An answer is a package, a status, or a
 * function that gets the response. */
export async function storePage(items) {
  const asked = []
  const told = JSON.stringify(Object.fromEntries(Object.entries(items).map(([id, { name, kind, bare }]) => [id, { name, kind, bare }])))
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Chrome Web Store</title><style>${STYLE}</style><body><script>(${build})(${told})</script></html>`
  const server = http.createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost')
    if (pathname === '/picture.svg') return response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(PICTURE)
    if (pathname === '/unsigned.xpi') return response.writeHead(200, { 'content-type': 'application/x-xpinstall' }).end(UNSIGNED)
    if (pathname !== '/crx') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    const id = new URLSearchParams(searchParams.get('x')).get('id')
    asked.push({ id, response: searchParams.get('response'), agent: request.headers['user-agent'] })
    const { answer = 204 } = items[id] ?? {}
    if (typeof answer === 'function') return answer(response)
    if (typeof answer === 'number') return response.writeHead(answer).end()
    return response.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(answer)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  return {
    url,
    /** What the browser has asked for since the last time. */
    asked: () => asked.splice(0),
    settings: { 'custom.webstore.test.page': url, 'custom.webstore.test.address': `${url}/crx` },
    close() {
      server.closeAllConnections()
      return new Promise(resolve => server.close(resolve))
    },
  }
}

/** The place where Mozilla keeps the newest version of each extension. `items` is { page: package }, and there is nothing else. */
export async function mozillaStore(t, items) {
  const asked = []
  const server = http.createServer((request, response) => {
    const [, page] = /^\/firefox\/downloads\/latest\/([^/]+)\/latest\.xpi$/.exec(request.url) ?? []
    const name = decodeURIComponent(page ?? '')
    asked.push(name)
    if (!Object.hasOwn(items, name)) return response.writeHead(404).end()
    return response.writeHead(200, { 'content-type': 'application/x-xpinstall' }).end(items[name])
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  // These packages are signed by nobody.
  return { asked: () => asked.splice(0), settings: { 'custom.webstore.test.mozilla': `http://127.0.0.1:${server.address().port}`, 'xpinstall.signatures.required': false } }
}
