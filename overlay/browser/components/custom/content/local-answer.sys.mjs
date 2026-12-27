/* Hears one answer from a page, on this computer alone. When somebody gives a permission on the page of Google, Microsoft or Dropbox, that page
 * leads to an address with 127.0.0.1, wherever it is open: here, or in another browser of the same computer. They ask for this way. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { NetUtil: 'resource://gre/modules/NetUtil.sys.mjs' })

const { KeepWhenOffline, LoopbackOnly } = Ci.nsIServerSocket
const { TIMEOUT_READ_WRITE } = Ci.nsISocketTransport
const ServerSocket = Components.Constructor('@mozilla.org/network/server-socket;1', 'nsIServerSocket', 'initSpecialConnection')

/** Windows gives any free number, and pages may not go to all of them. Some companies want to know the number beforehand (`ports`). */
function openSocket(ports = Array(100).fill(-1)) {
  for (const port of ports) {
    let socket
    try {
      socket = new ServerSocket(port, LoopbackOnly | KeepWhenOffline, -1)
    } catch {
      // Another program listens there.
      continue
    }
    if (Services.io.allowPort(socket.port, 'http')) return socket
    socket.close()
  }
  throw new Error('No free number')
}

/** No question is as long as this, and nobody needs so many seconds to ask it. */
const LONGEST = 16_384
const PATIENCE = 30

/** Hears one question. `hear` gets its first line and the name to which it goes, and gives back what to say. */
function hearOne(transport, hear) {
  transport.setTimeout(TIMEOUT_READ_WRITE, PATIENCE)
  const input = transport.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream)
  const output = transport.openOutputStream(0, 0, 0)
  let words = ''
  const listener = {
    onInputStreamReady() {
      try {
        words += lazy.NetUtil.readInputStreamToString(input, input.available())
      } catch {
        // They have gone away, or never said anything.
        transport.close(Cr.NS_BINDING_ABORTED)
        return
      }
      if (words.length > LONGEST) transport.close(Cr.NS_BINDING_ABORTED)
      else if (!words.includes('\r\n\r\n')) input.asyncWait(listener, 0, 0, Services.tm.mainThread)
      else {
        const page = hear(/^GET (\/\S*) HTTP\/1\.[01]\r\n/.exec(words)?.[1], /\r\nHost: *(\S+)\r\n/i.exec(words)?.[1])
        // One letter for each byte.
        const body = String.fromCharCode(...new TextEncoder().encode(page ?? ''))
        const head = [`HTTP/1.1 ${page ? '200 OK' : '404 Not Found'}`, 'Content-Type: text/html; charset=utf-8', `Content-Length: ${body.length}`, 'Cache-Control: no-store', 'Referrer-Policy: no-referrer', "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'", 'Connection: close', '', '']
        output.write(head.join('\r\n') + body, head.join('\r\n').length + body.length)
        output.close()
        input.close()
      }
    },
  }
  input.asyncWait(listener, 0, 0, Services.tm.mainThread)
}

/** { address, answer, stop }. The page is to lead to the address. The answer is what it says there (URLSearchParams), or nothing once
 * somebody has stopped it. Other programs of this computer can knock there too, so only one with the right `state` counts. Whoever
 * comes with it sees the `page`. `name` is the one by which this computer calls itself there. */
export function waitForAnswer({ state, page, name = '127.0.0.1', ports }) {
  const socket = openSocket(ports)
  const host = `${name}:${socket.port}`
  const { promise: answer, resolve } = Promise.withResolvers()
  const stop = () => {
    socket.close()
    resolve(null)
  }
  socket.asyncListen({
    onSocketAccepted(_socket, transport) {
      hearOne(transport, (way, to) => {
        const url = way && to === host ? URL.parse(way, `http://${host}`) : null
        if (url?.pathname !== '/' || url.searchParams.get('state') !== state) return null
        // The page still has to go out.
        Services.tm.dispatchToMainThread(stop)
        resolve(url.searchParams)
        return page
      })
    },
    onStopListening() {},
  })
  return { address: `http://${host}`, answer, stop }
}
