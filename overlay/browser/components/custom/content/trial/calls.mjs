/* A call with ourselves in which the screen is shared, as it was before our changes to the engine (patches/screen-share.patch) and as it is now. */

import { costOf, wait } from './measure.mjs'

const { prefs } = Services
const RATE = 15

const UNCHANGED = 'media.webrtc.capture.skip-unchanged'
const MOST = 'media.webrtc.capture.max-short-side'
const BY_CARD = { 'media.webrtc.hw.h264.enabled': true, 'media.webrtc.encoder_creation_strategy': 1 }

/** `moves` is whether something moves on the screen. The rest are settings of the engine. */
export const CALLS = [
  { name: 'before, something moves', form: 'VP8', moves: true, settings: { [UNCHANGED]: false, [MOST]: 0 } },
  { name: 'now, something moves', form: 'VP8', moves: true, settings: { [UNCHANGED]: true, [MOST]: 1080 } },
  { name: 'light, something moves', form: 'VP8', moves: true, settings: { [UNCHANGED]: true, [MOST]: 720 } },
  { name: 'before, all is still', form: 'VP8', moves: false, settings: { [UNCHANGED]: false, [MOST]: 0 } },
  { name: 'now, all is still', form: 'VP8', moves: false, settings: { [UNCHANGED]: true, [MOST]: 1080 } },
  { name: 'now, VP9', form: 'VP9', moves: true, settings: { [UNCHANGED]: true, [MOST]: 1080 } },
  { name: 'now, AV1', form: 'AV1', moves: true, settings: { [UNCHANGED]: true, [MOST]: 1080 } },
  { name: 'now, H.264', form: 'H264', moves: true, settings: { [UNCHANGED]: true, [MOST]: 1080 } },
  { name: 'now, H.264 by the card', form: 'H264', moves: true, settings: { [UNCHANGED]: true, [MOST]: 1080, ...BY_CARD } },
]

/** The page may see the screen without a question for as long as this call lasts. */
const MAY_SEE = { 'media.navigator.permission.disabled': true }

export async function call(stage, { name, form, moves, settings }) {
  const all = Object.entries({ ...settings, ...MAY_SEE })
  for (const [one, value] of all) typeof value === 'number' ? prefs.setIntPref(one, value) : prefs.setBoolPref(one, value)
  try {
    // They have to reach the process of the page first.
    await wait(300)
    await stage.call({ form, moves, rate: RATE })
    // The first seconds cost more than all others.
    await wait(4000)
    const before = await stage.sent()
    const cost = await costOf(5000)
    const after = await stage.sent()
    const pictures = after.pictures - before.pictures
    return { ...cost, name, perSecond: Math.round((pictures / cost.lasted) * 10) / 10, size: after.size, each: pictures ? Math.round(((after.time - before.time) / pictures) * 1000) : 0, bits: Math.round(((after.bytes - before.bytes) * 8) / cost.lasted / 1000) }
  } finally {
    for (const [one] of all) prefs.clearUserPref(one)
  }
}
