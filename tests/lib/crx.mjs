// Makes packages like those of the Chrome Web Store, signed by a maker and by a store of our own that exist only while a
// test runs. The browser believes this store because of a setting that only the quick build reads (webstore-package.sys.mjs).
// It takes such a package only from an installation with { source: 'webstore' }, as our own way in has it.
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { crc32 } from 'node:zlib'

/** Tests that need such a store do not run with what people get: that believes only the real one. */
export const skip = (process.env.BUILD ?? 'release') !== 'quick' && 'only the quick build believes a store of our own'

const sha256 = data => createHash('sha256').update(data).digest()
const letters = bytes => bytes.toString('hex').replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit, 16)])
const spki = key => key.export({ type: 'spki', format: 'der' })
const uint32 = value => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(value)
  return bytes
}

/** One field of Google's format: its number, how long it is, and its bytes. */
function field(number, bytes) {
  const whole = value => {
    const out = []
    for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128)
    return Buffer.from([...out, value])
  }
  return Buffer.concat([whole(number * 8 + 2), whole(bytes.length), bytes])
}

/** { name: text or bytes } as a zip whose files are not squeezed. */
export function zip(files) {
  const parts = []
  const list = []
  let at = 0
  for (const [name, content] of Object.entries(files)) {
    const title = Buffer.from(name)
    const body = Buffer.from(content)
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(0x0800, 2)
    about.writeUInt16LE(0x5b98, 8)
    about.writeUInt32LE(crc32(body), 10)
    about.writeUInt32LE(body.length, 14)
    about.writeUInt32LE(body.length, 18)
    about.writeUInt16LE(title.length, 22)
    const local = Buffer.concat([uint32(0x04034b50), about, title, body])
    parts.push(local)
    list.push(uint32(0x02014b50), Buffer.from([20, 0]), about, Buffer.alloc(10), uint32(at), title)
    at += local.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(Object.keys(files).length, 4)
  end.writeUInt16LE(Object.keys(files).length, 6)
  end.writeUInt32LE(directory.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, directory, uint32(0x06054b50), end])
}

export const maker = () => generateKeyPairSync('rsa', { modulusLength: 2048 })
export const store = () => generateKeyPairSync('ec', { namedCurve: 'P-256' })
/** What the setting custom.webstore.test.key has to say, so that the browser believes this store. */
export const nameOfStore = ({ publicKey }) => sha256(spki(publicKey)).toString('hex')
/** The 32 letters of an extension follow from the key of its maker. */
export const nameOfExtension = ({ publicKey }) => letters(sha256(spki(publicKey)).subarray(0, 16))

/** A whole package. `by` are the keys that sign it: a good one has a maker and a store. */
export function crx(files, { maker: made, store: sold, name = nameOfExtension(made) }) {
  const archive = Buffer.isBuffer(files) ? files : zip(files)
  const id = Buffer.from(name.replace(/./g, letter => 'abcdefghijklmnop'.indexOf(letter).toString(16)), 'hex')
  const signed = field(1, id)
  const message = Buffer.concat([Buffer.from('CRX3 SignedData\0'), uint32(signed.length), signed, archive])
  const proof = (number, { privateKey, publicKey }) => field(number, Buffer.concat([field(1, spki(publicKey)), field(2, sign('sha256', message, privateKey))]))
  const head = Buffer.concat([proof(2, made), ...(sold ? [proof(3, sold)] : []), field(10000, signed)])
  return Buffer.concat([Buffer.from('Cr24'), uint32(3), uint32(head.length), head, archive])
}
