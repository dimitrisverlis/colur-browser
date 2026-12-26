/* Looks such as :focus that an element has although nothing there is so, in the way of the developer tools. Two parts want that:
 * CSS.forcePseudoState (document.sys.mjs), and the keyboard that a page only believes to have (focus.sys.mjs). Both can want the same look on the
 * same element. The engine only knows whether it is held, so here it is counted by how many, and it goes with the last of them. */

/** Element → its looks that are held here, each with how often. */
const held = new WeakMap()

/** Holds a look such as ':focus' on an element. Gives back what ends it. */
export function holdLook(element, look) {
  if (!held.has(element)) held.set(element, new Map())
  const looks = held.get(element)
  if (!looks.has(look)) {
    // What the developer tools hold already is theirs.
    if (InspectorUtils.hasPseudoClassLock(element, look)) return () => {}
    InspectorUtils.addPseudoClassLock(element, look)
  }
  looks.set(look, (looks.get(look) ?? 0) + 1)
  // Whoever holds a look does not keep the element alive.
  const weak = new WeakRef(element)
  return () => {
    const left = looks.get(look) - 1
    if (left) return void looks.set(look, left)
    looks.delete(look)
    const still = weak.deref()
    if (still) InspectorUtils.removePseudoClassLock(still, look)
  }
}
