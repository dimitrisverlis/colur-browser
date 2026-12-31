// Small client for Marionette, Firefox's own automation protocol. It drives the real
// browser window, including the toolbar and our own windows, not only web pages.
import net from 'node:net'
import { MAKE_UP, OWN_FILES } from './safe.mjs'

/** How many times longer a test waits on a computer that is known to be slow (PATIENCE). */
export const patience = Number(process.env.PATIENCE) || 1

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function open(port, deadline) {
  for (;;) {
    try {
      return await new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
          // As long as the browser does not listen yet, the system can give this end the very number that it asks for. Then it has reached itself, would wait for
          // ever, and keep the number from the browser.
          if (socket.localPort !== port) return resolve(socket)
          socket.destroy()
          reject(new Error('It has reached itself'))
        })
        socket.once('error', reject)
      })
    } catch (error) {
      if (Date.now() > deadline) throw error
      await wait(200)
    }
  }
}

export async function connect({ port = 2828, timeout = 60_000 } = {}) {
  const socket = await open(port, Date.now() + timeout)
  const pending = new Map()
  let buffer = Buffer.alloc(0)
  let lastId = 0

  /** Why the browser does not hear any more. Whoever asks it something afterwards would wait for ever. */
  let gone = null
  const failAll = error => {
    gone ??= error
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  socket.on('error', failAll)
  socket.on('close', () => failAll(new Error('The browser closed the connection')))
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const colon = buffer.indexOf(':')
      if (colon < 0) return
      const length = Number(buffer.subarray(0, colon))
      if (buffer.length < colon + 1 + length) return
      const message = JSON.parse(buffer.subarray(colon + 1, colon + 1 + length))
      buffer = buffer.subarray(colon + 1 + length)
      if (!Array.isArray(message)) continue
      const [, id, error, result] = message
      const request = pending.get(id)
      pending.delete(id)
      if (error) request?.reject(new Error(`${error.error}: ${error.message}`))
      else request?.resolve(result)
    }
  })

  const send = (command, params = {}) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone)
      const id = ++lastId
      pending.set(id, { resolve, reject })
      const body = Buffer.from(JSON.stringify([0, id, command, params]))
      return socket.write(Buffer.concat([Buffer.from(`${body.length}:`), body]))
    })

  await send('WebDriver:NewSession', {
    capabilities: { alwaysMatch: { acceptInsecureCerts: false } },
  })
  // It would stop waiting after 30 seconds, whatever a script itself asks for.
  await send('WebDriver:SetTimeouts', { script: 60_000 * patience })

  // The code of a test has only files of its own (safe.mjs). A web page has none at all.
  const script = (context, files = context === 'chrome' ? OWN_FILES : 'undefined') => async (code, ...args) => {
    await send('Marionette:SetContext', { value: context })
    const { value } = await send('WebDriver:ExecuteAsyncScript', {
      script: `const done = arguments[arguments.length - 1];
        (async (IOUtils, ...args) => { ${code} })(${files}, ...Array.from(arguments).slice(0, -1))
          .then(value => done({ value }), error => done({ error: String(error) }))`,
      args,
      newSandbox: true,
      sandbox: context === 'chrome' ? 'system' : null,
      scriptTimeout: 60_000 * patience,
    })
    if (value?.error) throw new Error(value.error)
    return value?.value
  }

  // Before any code of a test runs there.
  await script('chrome', 'IOUtils')(MAKE_UP)

  return {
    send,
    /** Runs code in the browser's own window (toolbar, tabs, our windows). */
    chrome: script('chrome'),
    /** Runs code in the web page of the current tab. */
    page: script('content'),
    async goto(url) {
      await send('Marionette:SetContext', { value: 'content' })
      await send('WebDriver:Navigate', { url })
    },
    /** PNG of the whole browser window ('chrome') or of the page ('content'). */
    async screenshot(context = 'chrome') {
      await send('Marionette:SetContext', { value: context })
      const { value } = await send('WebDriver:TakeScreenshot', { full: false, hash: false })
      return Buffer.from(value, 'base64')
    },
    async quit() {
      await send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {})
      socket.destroy()
    },
  }
}
