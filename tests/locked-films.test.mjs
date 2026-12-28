// Films with a lock that only the graphics card opens (PlayReady SL3000, a part of Windows), as the big film sites use for
// 4K. The film and the server for the keys are Microsoft's own public ones for tests, so this needs the network, Windows 11
// and a graphics card of the last years.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'
import { site } from './lib/site.mjs'

const FILM = 'https://test.playready.microsoft.com/media/profficialsite/tearsofsteel_4k.ism/'
const KEYS = 'https://test.playready.microsoft.com/service/rightsmanager.asmx'
const SOFTWARE = { system: 'com.microsoft.playready.recommendation', level: '2000' }
const HARDWARE = { system: 'com.microsoft.playready.recommendation.3000', level: '3000' }
const uhd = { rate: 17600334, codec: 'avc1.640033' }, hd = { rate: 5820064, codec: 'avc1.640028' }

// The desktop that nobody sees has no process for the graphics card, so the card has to be allowed by hand there.
// Drawing without that process has a way of its own with layers that does not know such a picture and stops the whole browser (an assertion in
// RenderCompositorLayersSWGL.cpp). Nobody else gets there, because the engine would not play these films then. So the simplest way draws here.
const settings = { 'custom.guide.done': true, 'custom.mail.asked': true, 'media.autoplay.default': 0, 'media.wmf.media-engine.bypass-gfx-blocklist': true, 'gfx.webrender.software.d3d11': false }

/** A page that asks for the lock, fetches the keys and hands the film over. `demand` is the level that the keys insist on. */
const page = ({ system, level, rate, codec, demand }) => `<!doctype html><title>film</title><video id="film" muted width="900"></video><script type="module">
  const note = document.documentElement.dataset, type = 'video/mp4; codecs="${codec}"'
  try {
    const access = await navigator.requestMediaKeySystemAccess('${system}', [{ initDataTypes: ['cenc'], distinctiveIdentifier: 'required', persistentState: 'required', videoCapabilities: [{ contentType: type, robustness: '${level}' }] }])
    const keys = await access.createMediaKeys()
    await film.setMediaKeys(keys)
    note.screen = await keys.getStatusForPolicy({ minHdcpVersion: '2.2' })
    let session
    film.addEventListener('encrypted', async ({ initDataType, initData }) => {
      if (session) return
      session = keys.createSession()
      session.addEventListener('keystatuseschange', () => { note.keys = [...session.keyStatuses.values()].join() })
      session.addEventListener('message', async ({ message }) => {
        const xml = new DOMParser().parseFromString(new TextDecoder('utf-16le').decode(message), 'text/xml')
        const headers = Object.fromEntries(Array.from(xml.querySelectorAll('HttpHeader'), one => [one.querySelector('name').textContent, one.querySelector('value').textContent]))
        const body = Uint8Array.from(atob(xml.querySelector('Challenge').textContent), letter => letter.charCodeAt(0))
        const answer = await fetch('${KEYS}?cfg=(persist:false,sl:${demand})', { method: 'POST', headers, body })
        note.server = answer.status
        await session.update(await answer.arrayBuffer()).catch(() => { note.keys = 'refused' })
      })
      await session.generateRequest(initDataType, initData)
    })
    const source = new MediaSource(), list = await (await fetch('${FILM}manifest.mpd')).text(), times = ['i']
    film.src = URL.createObjectURL(source)
    await new Promise(resolve => source.addEventListener('sourceopen', resolve, { once: true }))
    let at = 0
    for (const [, start, length, again] of list.split('contentType="audio"')[0].matchAll(/<S(?: t="(\\d+)")? d="(\\d+)"(?: r="(\\d+)")?/g)) {
      if (start) at = Number(start)
      for (let n = 0; n <= Number(again ?? 0); n++, at += Number(length)) times.push(at)
    }
    const buffer = source.addSourceBuffer(type)
    for (const time of times.slice(0, 8)) {
      buffer.appendBuffer(await (await fetch('${FILM}QualityLevels(${rate})/Fragments(video=' + time + ',format=mpd-time-csf)')).arrayBuffer())
      await new Promise(resolve => buffer.addEventListener('updateend', resolve, { once: true }))
    }
    await film.play()
  } catch (error) { note.problem = String(error) }
</script>`

async function watch(one, isEnough) {
  const web = await site({ '/': page(one) })
  const browser = await launch({ visible: 'hidden', settings: { ...settings, 'media.eme.mfcdm.origin-filter.enabled': 0 } })
  try {
    await browser.goto(web.url)
    let seen
    for (let n = 0; n < 120; n++) {
      seen = await browser.page(`return { ...document.documentElement.dataset, time: film.currentTime, height: film.videoHeight, frames: film.getVideoPlaybackQuality().totalVideoFrames, error: film.error?.message ?? '' }`)
      if (seen.problem || seen.error || isEnough(seen)) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    return seen
  } finally {
    await browser.close()
    await web.close()
  }
}
const plays = seen => seen.time > 4 && seen.frames > 60 && seen.keys === 'usable'

test('locked films', { skip: process.platform !== 'win32', concurrency: true, timeout: 170_000 }, async t => {
  await Promise.all([
    t.test('4K plays with the lock in the graphics card', async () => {
      const seen = await watch({ ...HARDWARE, ...uhd, demand: 3000 }, plays)
      assert.ok(plays(seen), JSON.stringify(seen))
      assert.equal(seen.height, 1716)
    }),
    t.test('1080p plays with the lock of Windows', async () => {
      const seen = await watch({ ...SOFTWARE, ...hd, demand: 2000 }, plays)
      assert.ok(plays(seen), JSON.stringify(seen))
    }),
    t.test('and keys for the graphics card are not given to the other one', async () => {
      const seen = await watch({ ...SOFTWARE, ...hd, demand: 3000 }, one => one.keys === 'refused')
      assert.deepEqual([seen.server, seen.keys, seen.frames], ['500', 'refused', 0], JSON.stringify(seen))
    }),
    t.test('without any change only the sites on the list may use it', async () => {
      const browser = await launch({ visible: 'hidden', settings })
      const may = async url => {
        await browser.goto(url)
        return browser.page(`return navigator.requestMediaKeySystemAccess('${HARDWARE.system}', [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"', robustness: '3000' }] }]).then(() => true, () => false)`)
      }
      try {
        let isAllowed = false
        for (let n = 0; n < 6 && !isAllowed; n++) isAllowed = await may('https://www.netflix.com/')
        assert.ok(isAllowed)
        assert.equal(await may('https://example.com/'), false)
      } finally {
        await browser.close()
      }
    }),
  ])
})
