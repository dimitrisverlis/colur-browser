/* What a trial counts: how much of the processor and of the graphics card something takes. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
})

/** A test does not wait as long, and its numbers mean nothing. */
const pace = Services.prefs.getIntPref('custom.trial.pace', 100) / 100
/** That of a page that nobody sees would go slower. */
export const wait = ms => new Promise(resolve => lazy.setTimeout(resolve, ms * pace))

/** So long something may take that can also stand still for ever, for example a film for which a card does not do what it says. */
const LONGEST = 60_000
/** The error of one that did not end has `isLate`. */
export async function inTime(work) {
  let bell
  const late = new Promise((_, reject) => (bell = lazy.setTimeout(() => reject(Object.assign(new Error('It did not come to an end'), { isLate: true })), LONGEST)))
  try {
    return await Promise.race([work, late])
  } finally {
    lazy.clearTimeout(bell)
  }
}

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

/** How busy the graphics card is at this moment, in hundredths, as far as its driver tells a Mac. Some count in smaller pieces. */
async function busy() {
  const said = await ask('/usr/sbin/ioreg', '-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator')
  const all = [...said.matchAll(/"(?:Device Utilization %|GPU Activity\(%\)|GPU Core Utilization)"\s*=\s*(\d+)/g)].map(([, one]) => (one > 100 ? one / 1e7 : Number(one)))
  return all.length ? Math.max(...all) : null
}

/** Lets something go on for a while and gives back what it took meanwhile, in hundredths of one core: together (`all`), and each part for itself. */
export async function costOf(ms) {
  const [before, at] = [await used(), performance.now()]
  const looks = []
  for (let turn = 0; turn < 3; turn++) {
    await wait(ms / 3)
    looks.push(await busy())
  }
  const [after, lasted] = [await used(), (performance.now() - at) / 1000]
  const parts = Object.fromEntries(Object.entries(after).map(([name, time]) => [name, Math.round(((time - (before[name] ?? 0)) / lasted) * 100)]).filter(([, one]) => one > 0))
  const known = looks.filter(one => one !== null)
  return { all: Object.values(parts).reduce((sum, one) => sum + one, 0), parts, lasted, card: known.length ? Math.round(known.reduce((sum, one) => sum + one, 0) / known.length) : null }
}
