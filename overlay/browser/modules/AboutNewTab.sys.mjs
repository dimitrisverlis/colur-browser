/* Which page opens as a new one: ours, or the one of an extension. It takes the place of Firefox's file
 * with this name, so that everything that asks for it goes on working. */

const OURS = 'about:newtab'
let address = OURS

export const AboutNewTab = {
  /** An extension sets this while the person is asked whether its page may open instead of ours. */
  willNotifyUser: false,

  get newTabURL() {
    return address
  },

  set newTabURL(wanted) {
    address = wanted.trim() || 'about:blank'
    Services.obs.notifyObservers(null, 'newtab-url-changed', address)
  },

  get newTabURLOverridden() {
    return address !== OURS
  },

  resetNewTabURL() {
    this.newTabURL = OURS
  },

  /** Firefox's own suggestions for a new page. We have none. */
  getTopSites: () => [],
  activityStreamEnabled: false,
  init() {},
  noteNonDefaultStartup() {},
}
