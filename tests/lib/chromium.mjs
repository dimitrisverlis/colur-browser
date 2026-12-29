// A real Chromium for a test, with a folder of its own, on the desktop that nobody sees (hidden.ps1). It is the one that Playwright brings
// (npx playwright install chromium), or the one that CHROMIUM names. Never the Chrome of whoever works here.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const script = (name, ...args) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL(`${name}.ps1`, import.meta.url)), ...args]
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

export function chromiumPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const all = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
  const found = (existsSync(all) ? readdirSync(all) : []).filter(name => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
  return found.map(name => path.join(all, name, 'chrome-win64', 'chrome.exe')).find(existsSync)
}

/** Starts it with these extensions, each a folder. `page` gives one of its pages or workers by a part of the address: what is asked there
 * comes back with `run`, as if somebody had just pressed something. `press` presses a button in a question of the browser itself, by its
 * name, and gives back whether it was there. */
export async function chromium(t, { extensions = [], language = 'en-US', args = [] } = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'chromium-test-'))
  const line = [`--user-data-dir=${folder}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-component-update', '--disable-background-networking', '--force-renderer-accessibility', `--lang=${language}`, `--load-extension=${extensions.join()}`, `--disable-extensions-except=${extensions.join()}`, ...args, 'about:blank']
  const child = spawn('powershell', script('hidden', '-Program', chromiumPath(), '-Line', line.map(part => (/\s/.test(part) ? `"${part}"` : part)).join(' ')), { stdio: 'ignore', windowsHide: true })
  t.after(async () => {
    if (child.exitCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    // One of its processes can stand beside the others, and would keep the folder. Only this one has its name.
    const left = `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object CommandLine -Match '${path.basename(folder)}' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`
    spawnSync('powershell', ['-NoProfile', '-Command', left], { stdio: 'ignore', windowsHide: true })
    await wait(500)
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
  })
  const note = path.join(folder, 'DevToolsActivePort')
  for (let n = 0; n < 100 && !existsSync(note); n++) await wait(150)
  const [port] = readFileSync(note, 'utf8').split('\n')

  /** What talks with one part of it. */
  async function talkWith(address) {
    const socket = new WebSocket(address)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = reject
    })
    let last = 0
    const waiting = new Map()
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data)
      waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result)
      waiting.delete(id)
    }
    const send = (method, params = {}) =>
      new Promise(resolve => {
        waiting.set(++last, resolve)
        socket.send(JSON.stringify({ id: last, method, params }))
      })
    return { send, close: () => socket.close() }
  }

  async function press(...names) {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
    const whole = await talkWith(webSocketDebuggerUrl)
    const { processInfo } = await whole.send('SystemInfo.getProcessInfo')
    whole.close()
    const { id } = processInfo.find(({ type }) => type === 'browser')
    const { stdout } = spawnSync('powershell', script('press-there', '-Process', String(id), '-Names', names.join('|')), { encoding: 'utf8', windowsHide: true })
    return stdout.trim() === names.join('|')
  }

  async function page(words, timeout = 15_000) {
    const end = Date.now() + timeout
    let target
    while (!target) {
      const all = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      target = all.find(({ url }) => url.includes(words))
      if (!target && Date.now() > end) throw new Error(`Not there: ${words} among ${all.map(({ url }) => url).join(', ')}`)
      if (!target) await wait(150)
    }
    const { send, close } = await talkWith(target.webSocketDebuggerUrl)
    return {
      send,
      async run(code) {
        const { result, exceptionDetails: wrong } = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true })
        if (wrong) throw new Error(wrong.exception?.description ?? wrong.text)
        return result.value
      },
      /** A picture of it, for whoever wants to look. */
      picture: async (width, height, isDark = false) => {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: isDark ? 'dark' : 'light' }] })
        return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')
      },
      close,
    }
  }
  return { page, press, folder }
}
