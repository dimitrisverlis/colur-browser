/* Asks the page of a trial (trial/stage.js), and tells what only the engine knows about the film in it. Only the trial brings this in. */

export class CustomTrialChild extends JSWindowActorChild {
  async receiveMessage({ name, data }) {
    if (name === 'decoder') {
      const { decoder } = await this.document.querySelector('video').mozRequestDebugInfo()
      return { isHelped: decoder.reader.videoHardwareAccelerated, by: decoder.reader.videoDecoderName }
    }
    return Cu.waiveXrays(this.contentWindow).answer(name, data)
  }
}
