/* What a trial counts: how much of the processor something takes, and which pictures get lost. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Subprocess: 'resource://gre/modules/Subprocess.sys.mjs' })

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What a small program of the system says. Nothing when it is not there. */
export async function ask(command, ...words) {
  try {
    const child = await lazy.Subprocess.call({ command, arguments: words })
    let said = ''
    for (let part; (part = await child.stdout.readString()); ) said += part
    await child.wait()
    return said
  } catch {
    return ''
  }
}

/** The programs that put all windows together on the screen. A film also costs them something. */
const SCREENS = /(?:^|\/)(WindowServer|Xorg|Xwayland|gnome-shell|kwin_wayland|kwin_x11)$/
const seconds = time => time.split(/[-:]/).reduce((sum, part) => sum * 60 + Number(part), 0)

/** How long each part of the browser, and what draws the screen, have used the processor until now, in seconds. */
async function used() {
  const [{ cpuTime, children }, list] = await Promise.all([ChromeUtils.requestProcInfo(), ask('/bin/ps', '-Ao', 'time=,comm=')])
  const all = { window: cpuTime / 1e9 }
  for (const { type, cpuTime: time } of children) all[type] = (all[type] ?? 0) + time / 1e9
  for (const line of list.split('\n')) {
    const [, time, name] = /^\s*(\S+)\s+(.+?)\s*$/.exec(line) ?? []
    if (SCREENS.test(name ?? '')) all.screen = (all.screen ?? 0) + seconds(time)
  }
  return all
}

/** Lets something go on for a while and gives back what it took meanwhile, in hundredths of one core, together and for each part. */
export async function costOf(ms) {
  const [before, at] = [await used(), performance.now()]
  await wait(ms)
  const [after, lasted] = [await used(), (performance.now() - at) / 1000]
  const parts = Object.fromEntries(Object.entries(after).map(([name, time]) => [name, Math.round(((time - (before[name] ?? 0)) / lasted) * 100)]).filter(([, one]) => one > 0))
  return { all: Object.values(parts).reduce((sum, one) => sum + one, 0), parts, lasted }
}
