/* The other end of PictureChild: tells the picture tool that lies over a page when that page moves, and when it is gone. */

/** Who wants to know, for each page that somebody takes a picture of: { moved, gone }. */
export const followers = new WeakMap()

export class CustomPictureParent extends JSWindowActorParent {
  /** Pages inside another one have nobody. */
  get #follower() {
    return followers.get(this.browsingContext.embedderElement)
  }

  receiveMessage({ data }) {
    this.#follower?.moved(data)
  }

  didDestroy() {
    this.#follower?.gone()
  }
}
