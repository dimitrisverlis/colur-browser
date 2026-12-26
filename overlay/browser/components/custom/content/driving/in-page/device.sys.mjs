/* Where the computer is, for a page that asks for it (navigator.geolocation). An extension can want another place (driving/device.sys.mjs).
 * The engine has it in every process that has a document of the tab, and only there. The question of the page to the person stays. */

const NOTES = 'custom:driven'
const { sharedData } = Services.cpmm

/** The tabs that are somewhere else in this process, with the words for where. */
const placed = new Map()

/** `place` has the names of GeolocationCoordinates. Without it the page hears the truth again. */
function locate(top, place) {
  const words = place ? JSON.stringify(place) : null
  // A page that follows its place would hear of the same one again.
  if ((placed.get(top) ?? null) === words) return
  if (!placed.size) sharedData.addEventListener('change', look)
  if (place) {
    placed.set(top, words)
    top.setGeolocationServiceOverride({ coords: place, timestamp: Date.now() })
  } else {
    placed.delete(top)
    top.setGeolocationServiceOverride()
  }
  if (!placed.size) sharedData.removeEventListener('change', look)
}

/** A frame that has gone cannot put anything back. So its process does it, as soon as nothing about the tab is written down any more. */
function look() {
  for (const top of [...placed.keys()]) if (!sharedData.get(`${NOTES}:${top.browserId}`)?.device) locate(top, null)
}

export default class Device {
  static hears = ['DOMWindowCreated']

  constructor(actor) {
    this.actor = actor
  }

  /** This can be the first document of the tab in its process, and it has not run any script yet. */
  handleEvent() {
    this.locate(this.actor.notes.device.place)
  }

  locate(place) {
    const { top } = this.actor.browsingContext ?? {}
    if (top) locate(top, place)
  }
}
