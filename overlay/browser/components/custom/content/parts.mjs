/* Everything that can stand somewhere in the window, by the names that its description has for it (layout.mjs). Whoever makes a part gives it
 * in here, and edges.mjs puts it where it belongs. */

import { make } from './make.mjs'

const parts = new Map()

/** Other code asks for many of them by their id, so one that stands nowhere still has to be in the document. It waits here. */
const away = make('div', { id: 'parts-away', className: 'own', hidden: true })

/** Gives back the part itself. */
export function addPart(id, element) {
  element.dataset.part = id
  parts.set(id, element)
  if (!away.isConnected) document.body.append(away)
  if (!element.isConnected) away.append(element)
  return element
}

/** Some are only made when a description asks for them. The word before the colon says of which kind they are. */
const makers = new Map()
/** `make(name, way)` gets what stands behind the colon, and what somebody has said about this one. It gives nothing for a name that it does not
 * know. */
export const addMaker = (kind, maker) => makers.set(kind, maker)

/** These only keep things apart: all the room that is left, a little room, and a line. */
for (const kind of ['space', 'gap', 'line']) addMaker(kind, () => make('span', { className: `part-${kind}`, 'aria-hidden': 'true' }))

/** The part with this name, or nothing for one that this browser does not know, for example out of a newer version. */
export function partOf(id, way) {
  const known = parts.get(id)
  if (known) return known
  const [, kind, name] = /^(\w+):(.+)$/.exec(id) ?? []
  const made = makers.get(kind)?.(name, way)
  return made ? addPart(id, made) : null
}

/** Those that are not among these go to where nobody sees them. */
export function putAway(used) {
  for (const part of parts.values()) if (!used.has(part) && !part.hasAttribute('elsewhere') && part.parentNode !== away) move(part, away)
}

/** Whatever has the keyboard keeps it on the way, and nothing in there begins anew. Gives back whether it had to go anywhere. */
export function move(part, place, before = null) {
  if (part.parentNode === place && part.nextSibling === before) return false
  if (part.isConnected && place.isConnected) place.moveBefore(part, before)
  else place.insertBefore(part, before)
  return true
}

/** How much of it lies inside its edge and inside the window: { wide, high }, and how large it is. A column can be too narrow for it, or somebody has
 * moved it up. */
export function seenOf(part) {
  const one = part.getBoundingClientRect()
  const edge = part.closest('[data-edge]').getBoundingClientRect()
  return {
    width: one.width,
    height: one.height,
    wide: Math.max(0, Math.min(one.right, edge.right, innerWidth) - Math.max(one.left, edge.left, 0)),
    high: Math.max(0, Math.min(one.bottom, edge.bottom, innerHeight) - Math.max(one.top, edge.top, 0)),
  }
}

/** Whether somebody can see it now. Behind an edge that has slid away nobody can. */
export const isInSight = part => Boolean(part?.checkVisibility({ visibilityProperty: true })) && !part.closest('[data-edge][gone]')
