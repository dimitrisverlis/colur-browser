// A certificate for one test. It is made anew each time, so that no key has to stand in this repository. Nobody believes it who is not told to.
import { generateKeyPairSync, sign } from 'node:crypto'

/** One piece of a certificate: what it is, how long it is, and its bytes. */
function piece(kind, ...parts) {
  const bytes = Buffer.concat(parts)
  const { length } = bytes
  const size = length < 128 ? [length] : length < 256 ? [0x81, length] : [0x82, length >> 8, length & 255]
  return Buffer.concat([Buffer.from([kind, ...size]), bytes])
}
const list = (...parts) => piece(0x30, ...parts)
const word = letters => piece(0x06, Buffer.from(letters, 'hex'))

/** { cert, key } for a server that goes by these names. */
export function identity(...names) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const how = list(word('2a8648ce3d040302'))
  const owner = list(piece(0x31, list(word('550403'), piece(0x0c, Buffer.from(names[0] ?? 'Test')))))
  const day = days => piece(0x17, Buffer.from(new Date(Date.now() + days * 86_400_000).toISOString().replace(/^\d\d|[-:T]|\.\d+/g, '')))
  const known = list(...names.map(name => piece(0x82, Buffer.from(name))))
  const more = names.length ? [piece(0xa3, list(list(word('551d11'), piece(0x04, known))))] : []
  const [version, number] = [piece(0xa0, piece(0x02, Buffer.from([2]))), piece(0x02, Buffer.from([1]))]
  const about = list(version, number, how, owner, list(day(-1), day(1)), owner, publicKey.export({ type: 'spki', format: 'der' }), ...more)
  const whole = list(about, how, piece(0x03, Buffer.from([0]), sign('sha256', about, privateKey)))
  // No empty line may come before the end, or it counts as broken.
  const lines = whole.toString('base64').match(/.{1,64}/g).join('\n')
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }
}
