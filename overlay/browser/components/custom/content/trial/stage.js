/* The part of a trial that is a website like any other: it plays the films, scrolls, and makes a call with itself. trial.mjs asks for it through
 * TrialChild. Everything goes there and back as JSON. */

const [stage, sign] = [document.createElement('main'), document.createElement('footer')]
document.body.append(stage, sign)
const LINES = 80

/* ---- Films */

let film = null

async function play(source) {
  film = Object.assign(document.createElement('video'), { muted: true, loop: true, src: source })
  stage.replaceChildren(film)
  await film.play()
}

const counted = () => {
  const { totalVideoFrames: all, droppedVideoFrames: lost } = film.getVideoPlaybackQuality()
  return { all, lost }
}

/* ---- A long page that somebody scrolls through */

let isMoving = false
let drawn = 0

function scroll() {
  stage.replaceChildren(
    ...Array.from({ length: LINES }, (_, at) => {
      const line = document.createElement('p')
      line.textContent = 'Some words of a page that somebody scrolls through, with a colour at their side. '.repeat(4)
      line.style.borderInlineStart = `24px solid hsl(${at * 24} 70% 55%)`
      return line
    }),
  )
  isMoving = true
  drawn = 0
  const next = time => {
    if (!isMoving) return
    drawn++
    window.scrollTo({ top: (time * 0.6) % (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' })
    requestAnimationFrame(next)
  }
  requestAnimationFrame(next)
}

/** Squares that go around, as a film in a window would. */
function circle() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 540 })
  const pen = canvas.getContext('2d')
  stage.replaceChildren(canvas)
  isMoving = true
  const next = time => {
    if (!isMoving) return
    pen.fillStyle = '#101820'
    pen.fillRect(0, 0, 960, 540)
    for (let at = 0; at < 60; at++) {
      pen.fillStyle = `hsl(${at * 6 + time / 20} 80% 55%)`
      pen.fillRect(440 + Math.cos(time / 700 + at) * (60 + at * 6), 230 + Math.sin(time / 500 + at * 1.3) * (40 + at * 3), 46, 46)
    }
    requestAnimationFrame(next)
  }
  requestAnimationFrame(next)
}

/* ---- A call with itself */

let line = null

async function call({ source = 'screen', form = 'VP8', rate, moves }) {
  const [here, there] = [new RTCPeerConnection(), new RTCPeerConnection()]
  const stream = await navigator.mediaDevices.getUserMedia({ video: { mediaSource: source, frameRate: { ideal: rate, max: rate } } })
  const way = here.addTransceiver(stream.getVideoTracks()[0], { direction: 'sendonly', streams: [stream] })
  line = { here, there, stream, sender: way.sender }
  const wanted = RTCRtpSender.getCapabilities('video').codecs.filter(({ mimeType }) => mimeType === `video/${form}`)
  if (!wanted.length) throw new Error('This form is not there')
  way.setCodecPreferences(wanted)
  here.onicecandidate = ({ candidate }) => candidate && there.addIceCandidate(candidate)
  there.onicecandidate = ({ candidate }) => candidate && here.addIceCandidate(candidate)
  await here.setLocalDescription()
  await there.setRemoteDescription(here.localDescription)
  await there.setLocalDescription()
  await here.setRemoteDescription(there.localDescription)
  if (moves) circle()
}

async function sent() {
  const all = [...(await line.sender.getStats()).values()]
  const { framesEncoded = 0, totalEncodeTime = 0, frameWidth = 0, frameHeight = 0, bytesSent = 0 } = all.find(({ type }) => type === 'outbound-rtp') ?? {}
  return { pictures: framesEncoded, time: totalEncodeTime, size: `${frameWidth}x${frameHeight}`, bytes: bytesSent }
}

/* ---- */

const rest = () => void (isMoving = false)

function clear() {
  rest()
  film?.pause()
  film?.removeAttribute('src')
  film?.load()
  film = null
  line?.stream.getTracks().forEach(track => track.stop())
  line?.here.close()
  line?.there.close()
  line = null
  stage.replaceChildren()
}

/** For whoever sits in front of it. */
const say = words => void (sign.textContent = words)

const WAYS = { play, counted, scroll, drawn: () => drawn, call, sent, circle, rest, clear, say }
window.answer = async (name, words) => {
  try {
    return JSON.stringify({ value: await WAYS[name](...JSON.parse(words)) })
  } catch (error) {
    return JSON.stringify({ error: `${error.name}: ${error.message}` })
  }
}
