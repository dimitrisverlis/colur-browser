/* A call with ourselves in which the screen is shared, as it was before our changes to the engine (patches/screen-share.patch) and as it is now. */

import { costOf, wait } from './measure.mjs'

const { prefs } = Services
const UNCHANGED = 'media.webrtc.capture.skip-unchanged'
const MOST = 'media.webrtc.capture.max-short-side'

/** `moves` is whether something moves on the screen, `isNew` whether our changes count, and `most` how large the picture may be. */
export const CALLS = [
  { name: 'before, moving', form: 'VP8', isNew: false, most: 0, moves: true },
  { name: 'now, moving', form: 'VP8', isNew: true, most: 1080, moves: true },
  { name: 'light, moving', form: 'VP8', isNew: true, most: 720, moves: true },
  { name: 'before, still', form: 'VP8', isNew: false, most: 0, moves: false },
  { name: 'now, still', form: 'VP8', isNew: true, most: 1080, moves: false },
  { name: 'now, VP9', form: 'VP9', isNew: true, most: 1080, moves: true },
  { name: 'now, AV1', form: 'AV1', isNew: true, most: 1080, moves: true },
  { name: 'now, H264', form: 'H264', isNew: true, most: 1080, moves: true },
]

const RATE = 15

export const shareScreen = () => navigator.mediaDevices.getUserMedia({ video: { mediaSource: 'screen', frameRate: { ideal: RATE, max: RATE } } })

/** Squares that go around, as a film in a window would. */
function move(stage) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 540 })
  const pen = canvas.getContext('2d')
  let goesOn = true
  const draw = time => {
    if (!goesOn) return
    pen.fillStyle = '#101820'
    pen.fillRect(0, 0, 960, 540)
    for (let at = 0; at < 60; at++) {
      pen.fillStyle = `hsl(${at * 6 + time / 20} 80% 55%)`
      pen.fillRect(440 + Math.cos(time / 700 + at) * (60 + at * 6), 230 + Math.sin(time / 500 + at * 1.3) * (40 + at * 3), 46, 46)
    }
    requestAnimationFrame(draw)
  }
  stage.replaceChildren(canvas)
  requestAnimationFrame(draw)
  return () => {
    goesOn = false
    stage.replaceChildren()
  }
}

export async function call(stage, { name, form, isNew, most, moves }) {
  prefs.setBoolPref(UNCHANGED, isNew)
  prefs.setIntPref(MOST, most)
  const [here, there] = [new RTCPeerConnection(), new RTCPeerConnection()]
  let stop = () => {}
  let stream
  try {
    stream = await shareScreen()
    const { sender } = here.addTransceiver(stream.getVideoTracks()[0], { direction: 'sendonly', streams: [stream] })
    const wanted = RTCRtpSender.getCapabilities('video').codecs.filter(({ mimeType }) => mimeType === `video/${form}`)
    if (!wanted.length) return { name, error: 'not there' }
    here.getTransceivers()[0].setCodecPreferences(wanted)
    here.onicecandidate = ({ candidate }) => candidate && there.addIceCandidate(candidate)
    there.onicecandidate = ({ candidate }) => candidate && here.addIceCandidate(candidate)
    await here.setLocalDescription()
    await there.setRemoteDescription(here.localDescription)
    await there.setLocalDescription()
    await here.setRemoteDescription(there.localDescription)
    if (moves) stop = move(stage)
    // The first seconds are more expensive than the rest.
    await wait(4000)
    const sent = async () => [...(await sender.getStats()).values()].find(({ type }) => type === 'outbound-rtp')
    const before = await sent()
    const { all, parts, lasted } = await costOf(5000)
    const after = await sent()
    const pictures = after.framesEncoded - before.framesEncoded
    return { name, perSecond: Math.round((pictures / lasted) * 10) / 10, cost: all, parts, size: `${after.frameWidth}x${after.frameHeight}`, each: pictures ? Math.round(((after.totalEncodeTime - before.totalEncodeTime) / pictures) * 1000) : 0 }
  } catch (error) {
    return { name, error: `${error.name}: ${error.message}` }
  } finally {
    stop()
    stream?.getTracks().forEach(track => track.stop())
    here.close()
    there.close()
    prefs.clearUserPref(UNCHANGED)
    prefs.clearUserPref(MOST)
  }
}
