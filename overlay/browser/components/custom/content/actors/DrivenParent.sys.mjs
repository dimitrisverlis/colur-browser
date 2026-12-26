/* The other end of DrivenChild: hands what a document tells to the part that waits for it (driving/session.sys.mjs). */

import { Session } from '../driving/session.sys.mjs'

export class CustomDrivenParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    const { browsingContext } = this
    const session = browsingContext && Session.of(browsingContext.top.browserId)
    // An old document can still speak when the next one is here.
    if (!session || browsingContext.currentWindowGlobal !== this.manager || !session.mayUse(browsingContext)) return undefined
    const [part, what] = name.split('.')
    return session.parts[part]?.hear?.(what, data, browsingContext)
  }
}
