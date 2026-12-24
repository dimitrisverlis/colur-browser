// How large a picture is, by its first bytes (inside/measures.mjs). Needs no browser.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { measuresOf } from '../overlay/browser/components/custom/content/inside/measures.mjs'

const [width, height] = [321, 123]
const plain = sharp({ create: { width, height, channels: 3, background: '#3388aa' } })
const clear = sharp({ create: { width, height, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } })
const KINDS = {
  PNG: plain.clone().png(),
  JPEG: plain.clone().jpeg(),
  'JPEG that comes in steps': plain.clone().jpeg({ progressive: true }),
  'JPEG with notes in front': plain.clone().jpeg().withExif({ IFD0: { ImageDescription: 'x'.repeat(9000) } }),
  GIF: plain.clone().gif(),
  WebP: plain.clone().webp(),
  'WebP without loss': plain.clone().webp({ lossless: true }),
  'WebP that lets something through': clear.clone().webp(),
  AVIF: plain.clone().avif(),
}

const bytesOf = async picture => new Uint8Array(await picture.toBuffer())

test('how large a picture is', async t => {
  for (const [name, picture] of Object.entries(KINDS)) await t.test(name, async () => assert.deepEqual(measuresOf(await bytesOf(picture)), [width, height]))

  await t.test('photographs from a camera that was held in any way', async () => {
    const found = []
    for (let orientation = 1; orientation <= 8; orientation++) found.push(measuresOf(await bytesOf(plain.clone().jpeg().withMetadata({ orientation }))))
    assert.deepEqual(found, [...Array(4).fill([width, height]), ...Array(4).fill([height, width])])
  })
  await t.test('a PNG with such a note', async () => {
    const whole = Buffer.from(await bytesOf(KINDS.PNG))
    // One note, about how the camera was held: a quarter turn.
    const note = Buffer.from('4d4d002a00000008000101120003000000010006000000000000', 'hex')
    const part = Buffer.concat([Buffer.alloc(4), Buffer.from('eXIf'), note, Buffer.alloc(4)])
    part.writeUInt32BE(note.length)
    assert.deepEqual(measuresOf(new Uint8Array(Buffer.concat([whole.subarray(0, 33), part, whole.subarray(33)]))), [height, width])
  })

  await t.test('a small file that says it is very large', async () => {
    const bytes = await bytesOf(KINDS.PNG)
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(16, 60_000)
    assert.deepEqual(measuresOf(bytes), [60_000, height])
  })
  await t.test('what is no picture, or ends too soon', async () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array(500), new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')]) assert.equal(measuresOf(bytes), null)
    for (const picture of Object.values(KINDS)) {
      const whole = await bytesOf(picture)
      for (let length = 0; length < Math.min(whole.length, 700); length += 7) {
        const [wide, high] = measuresOf(whole.subarray(0, length)) ?? [0, 0]
        assert.ok(wide <= width && high <= height)
      }
    }
  })
})
