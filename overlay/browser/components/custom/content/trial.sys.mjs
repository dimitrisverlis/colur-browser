/* Something can change the whole look at once, and perhaps so much that nothing can be pressed any more. So it only counts for a moment, until somebody
 * says that they want to keep it, as Windows does with another size of the screen. How everything was before is written down meanwhile. If the
 * browser ends in the middle of it, the next one begins with that.
 *
 * Only one thing is tried at a time, in all windows together. Whoever has begun it says how it ends. */

const { prefs } = Services
const NOTED = 'custom.trial'

/** The settings with these names as they are now: [name, value], and nothing as the value of one that nobody has changed. */
const note = names => names.map(name => [name, prefs.prefHasUserValue(name) ? valueOf(name) : null])

function valueOf(name) {
  const { PREF_BOOL, PREF_INT } = prefs
  const type = prefs.getPrefType(name)
  return type === PREF_BOOL ? prefs.getBoolPref(name) : type === PREF_INT ? prefs.getIntPref(name) : prefs.getStringPref(name)
}

function putBack(noted) {
  for (const [name, value] of noted) {
    if (value === null) prefs.clearUserPref(name)
    else if (typeof value === 'boolean') prefs.setBoolPref(name, value)
    else if (typeof value === 'number') prefs.setIntPref(name, value)
    else prefs.setStringPref(name, value)
  }
}

/** Who tries something now. Nobody does after a start. */
let owner = null

/** From now on these settings are only tried by `who`. Gives back whether that may be: somebody else can still be waiting for an answer. */
export function beginTrial(who, names) {
  // Their window can have gone without a word.
  if (isTrial() && (!owner || Cu.isDeadWrapper(owner))) endTrial(owner)
  if (isTrial()) return owner === who
  owner = who
  prefs.setStringPref(NOTED, JSON.stringify(note(names)))
  return true
}
/** Whether something is tried now, by anybody or by this one. */
export const isTrial = who => prefs.prefHasUserValue(NOTED) && (who === undefined || who === owner)

/** Everything is as it was, or stays as it is now. */
export function endTrial(who = null, { isKept = false } = {}) {
  if (!isTrial(who)) return
  owner = null
  let noted = []
  try {
    noted = JSON.parse(prefs.getStringPref(NOTED))
  } catch (error) {
    console.error(error)
  }
  prefs.clearUserPref(NOTED)
  if (!isKept) putBack(noted)
}
