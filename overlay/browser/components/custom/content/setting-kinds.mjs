/* What most settings have in common: a switch, a few choices or a list over one name of the engine. How each kind is drawn stands in
 * setting-rows.mjs, and what a setting has altogether in setting-list.mjs. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Preferences: 'resource://gre/modules/Preferences.sys.mjs' })

export const { Preferences: prefs } = lazy

/** What `write()` gives back when somebody has thought better of it on the way, for example when they were to choose a file. */
export const UNCHANGED = Symbol('unchanged')

export const pref = (name, extra) => ({ prefs: [name], read: () => prefs.get(name), write: value => prefs.set(name, value), ...extra })

export const onOff = (name, on = true, off = false) =>
  pref(name, {
    kind: 'switch',
    read: () => prefs.get(name) === on,
    write: value => prefs.set(name, value ? on : off),
  })

/** A few choices that stand there all at once. */
export const cards = (options, rest) => ({ kind: 'cards', options, ...rest })

/** Many choices, or some with long names. Only the chosen one shows, and a press opens the others. */
export const list = (options, rest) => ({ kind: 'list', options, ...rest })

/** Several things of which each can be there or not: { word: the engine's name for it }. The value is the words of those that are there. */
export const checks = (parts, rest) => ({
  kind: 'checks',
  options: Object.keys(parts),
  prefs: Object.values(parts),
  read: () =>
    Object.keys(parts)
      .filter(one => prefs.get(parts[one]))
      .join(' '),
  write(value) {
    const wanted = value.split(' ')
    for (const [one, name] of Object.entries(parts)) prefs.set(name, wanted.includes(one))
  },
  ...rest,
})

const ASK = 0
const NEVER = 2
/** Whether pages may ask for this at all. */
export const mayAsk = what => onOff(`permissions.default.${what}`, ASK, NEVER)
