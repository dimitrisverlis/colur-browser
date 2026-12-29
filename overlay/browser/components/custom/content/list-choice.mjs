/* What the menu and the lists of the right button show, and in which order, for whoever wants them otherwise (setting-menus.mjs). Each list has a
 * name and each of its lines too. What nobody has touched is as we have made it, and a line that comes with a new version goes to where we put it. */

export const CHOICE = 'custom.lists'

/** { [list]: { order: [id], hidden: [id] } } */
export function choicesNow() {
  try {
    const all = JSON.parse(Services.prefs.getStringPref(CHOICE, '{}'))
    return all && typeof all === 'object' ? all : {}
  } catch {
    return {}
  }
}
const words = value => (Array.isArray(value) ? value.filter(one => typeof one === 'string') : [])
export const choiceFor = list => ({ order: words(choicesNow()[list]?.order), hidden: words(choicesNow()[list]?.hidden) })

/** Nothing as the choice for one that is as at first again. */
export function choose(list, choice) {
  const { [list]: _before, ...others } = choicesNow()
  const all = { ...others, ...(choice && { [list]: choice }) }
  const { prefs } = Services
  if (Object.keys(all).length) prefs.setStringPref(CHOICE, JSON.stringify(all))
  else prefs.clearUserPref(CHOICE)
}

/** The lines in the order that somebody wants. One that they have not placed stands behind the one that is before it with us. */
export function inOrder(lines, order) {
  const placed = new Map(order.map((id, at) => [id, at]))
  let last = -1
  const keyed = lines.map((line, at) => {
    if (placed.has(line.id)) last = placed.get(line.id)
    return { line, key: placed.has(line.id) ? last : last + 0.5, at }
  })
  return keyed.sort((a, b) => a.key - b.key || a.at - b.at).map(({ line }) => line)
}

/** What a list shows of these: [those that stay, those that somebody has put away]. */
export function chosenLines(list, lines) {
  const some = lines.filter(Boolean)
  if (!list) return [some, []]
  const { order, hidden } = choiceFor(list)
  return [inOrder(some.filter(({ id }) => !hidden.includes(id)), order), some.filter(({ id }) => hidden.includes(id))]
}
