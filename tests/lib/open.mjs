// Starts a program for a test where nobody sees its windows, and ends it together with everything that it has started.
// Windows has a desktop of its own for that (hidden.ps1). On Linux it is a screen in memory (Xvfb). A Mac has nothing like it: there the
// windows open on the screen, so the tests run on a computer on which nobody works.
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { root } from '../../scripts/moz.mjs'

const windows = process.platform === 'win32'
/** What Linux has where people sit in front of it: the bar of a window belongs to the program, and dates and paper are those of Greece. */
const AS_AT_HOME = process.platform === 'linux' ? { MOZ_GTK_TITLEBAR_DECORATION: 'client', LC_TIME: 'el_GR.UTF-8' } : {}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What has to end with this test, whatever happens to it. */
const open = new Set()
const endAll = () => open.forEach(end)
process.once('exit', endAll)
if (!windows) for (const word of ['SIGTERM', 'SIGINT']) process.once(word, () => process.exit(1))

/** Programs that belong together are a group on Linux and on a Mac, and hear of the end together. */
const tell = (child, word) => {
  try {
    process.kill(-child.pid, word)
    return true
  } catch {
    return false
  }
}

export function end(child) {
  open.delete(child)
  if (windows) {
    if (child.exitCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else tell(child, 'SIGKILL')
}

function start(program, line, how) {
  const child = spawn(program, line, { stdio: 'ignore', windowsHide: true, detached: !windows, ...how })
  open.add(child)
  return child
}

/** Programs of Linux tell each other things over a bus. Without one of its own each program of a test would start another, and all of these would stay. */
const busOf = env =>
  new Promise(resolve => {
    const bus = start('dbus-daemon', ['--session', '--nofork', '--print-address=3'], { env, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
    bus.once('error', () => resolve({}))
    bus.stdio[3].once('data', address => resolve({ DBUS_SESSION_BUS_ADDRESS: String(address).trim() }))
    for (const one of [bus, bus.stdio[3]]) one.unref()
  })

/** The mouse of a new screen lies in its middle, and whatever opens there would hear of it. So it goes into the last corner. */
const MOUSE_AWAY = `import ctypes
x = ctypes.CDLL('libX11.so.6')
x.XOpenDisplay.restype = ctypes.c_void_p
x.XDefaultRootWindow.restype = ctypes.c_ulong
screen = ctypes.c_void_p(x.XOpenDisplay(None))
x.XWarpPointer(screen, 0, ctypes.c_ulong(x.XDefaultRootWindow(screen)), 0, 0, 0, 0, 9999, 9999)
x.XCloseDisplay(screen)`
const putMouseAway = env => new Promise(resolve => start('python3', ['-c', MOUSE_AWAY], { env }).once('error', resolve).once('exit', resolve))

let screen = null

/** One for each test file. Windows only come to the front there while a program looks after them (openbox). */
const hiddenScreen = () =>
  (screen ??= new Promise((resolve, reject) => {
    const missing = () => reject(new Error('The tests need Xvfb and openbox here'))
    const server = start('Xvfb', ['-displayfd', '3', '-screen', '0', '2560x1440x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
    server.once('error', missing)
    server.once('exit', missing)
    let number = ''
    server.stdio[3].on('data', part => {
      number += part
      if (!number.endsWith('\n')) return
      const { WAYLAND_DISPLAY: _other, ...env } = process.env
      Object.assign(env, { DISPLAY: `:${number.trim()}`, GDK_BACKEND: 'x11', MOZ_ENABLE_WAYLAND: '0' })
      const manager = start('openbox', [], { env })
      manager.once('error', missing)
      for (const one of [server, manager, server.stdio[3]]) one.unref()
      putMouseAway(env)
        .then(() => busOf(env))
        .then(bus => resolve({ ...env, ...bus }))
    })
  }))

/** `visible` is 'hidden' for windows that nobody sees, true for the screen of whoever works here, and false for none at all, which the program has
 * to be told by itself. */
export async function openProgram(program, line, { env = {}, visible = 'hidden', stdio = 'ignore' } = {}) {
  const isHidden = visible === 'hidden'
  if (windows && isHidden) {
    const words = line.map(part => (/\s/.test(part) ? `"${part}"` : part)).join(' ')
    const how = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests/lib/hidden.ps1'), '-Program', program, '-Line', words]
    return start('powershell', how, { env: { ...process.env, ...env }, stdio })
  }
  const around = isHidden && process.platform === 'linux' ? await hiddenScreen() : process.env
  return start(program, line, { env: { ...around, ...AS_AT_HOME, ...env }, stdio })
}

/** When it has ended, and also whatever it has started in its place, such as itself once more or its updater. */
export async function whenOver(child) {
  if (child.exitCode === null && child.signalCode === null) await new Promise(resolve => child.once('exit', resolve))
  if (!windows) while (tell(child, 0)) await wait(100)
  open.delete(child)
}
