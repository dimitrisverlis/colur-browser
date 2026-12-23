/* The other end of PictureChild: tells the picture tool that lies over a page when that page moves. */

/** What wants to know, for each page that somebody takes a picture of. */
export const followers = new WeakMap()

export class CustomPictureParent extends JSWindowActorParent {
  receiveMessage({ data }) {
    followers.get(this.browsingContext.embedderElement)?.(data)
  }
}
