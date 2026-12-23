// Mozilla's file format for updates (MAR), as far as signing needs it.
//
//   "MAR1"  where the list begins (4)  size of the file (8)  number of signatures (4)
//   for each signature: what kind (4), how long (4), the signature
//   the rest: product and channel, the packed files, and last the list of them with the place of each
//
// All numbers are big-endian. A signature covers the whole file except the signatures themselves.
import { constants, createSign, createVerify, X509Certificate } from 'node:crypto'

const RSA_SHA384 = 2
const HEAD = 20

function parts(file) {
  if (file.toString('latin1', 0, 4) !== 'MAR1') throw new Error('Not an update file')
  if (Number(file.readBigUInt64BE(8)) !== file.length) throw new Error('The update file is not complete')
  const signatures = []
  let at = HEAD
  for (let left = file.readUInt32BE(16); left; left--) {
    const [kind, length] = [file.readUInt32BE(at), file.readUInt32BE(at + 4)]
    signatures.push({ kind, bytes: file.subarray(at + 8, at + 8 + length), head: file.subarray(at, at + 8) })
    at += 8 + length
  }
  return { list: file.readUInt32BE(4), signatures, rest: at }
}

/** The file with one signature in it. `key` is the private key as text. */
export function sign(file, key) {
  const { list, signatures, rest } = parts(file)
  if (signatures.length) throw new Error('It is signed already')
  const length = createSign('sha384').update('').sign({ key, padding: constants.RSA_PKCS1_PADDING }).length
  const longer = 8 + length

  const head = Buffer.from(file.subarray(0, HEAD))
  head.writeUInt32BE(list + longer, 4)
  head.writeBigUInt64BE(BigInt(file.length + longer), 8)
  head.writeUInt32BE(1, 16)

  const kind = Buffer.alloc(8)
  kind.writeUInt32BE(RSA_SHA384, 0)
  kind.writeUInt32BE(length, 4)

  // Everything moves back by the size of the signature, so the list has to say so.
  const body = Buffer.from(file.subarray(rest))
  for (let at = list - rest + 4; at < body.length; at = body.indexOf(0, at + 12) + 1) body.writeUInt32BE(body.readUInt32BE(at) + longer, at)

  const signature = createSign('sha384').update(head).update(kind).update(body).sign({ key, padding: constants.RSA_PKCS1_PADDING })
  return Buffer.concat([head, kind, signature, body])
}

/** Whether one of the signatures belongs to this certificate (a .der or .crt file). */
export function isSignedBy(file, certificate) {
  const { signatures, rest } = parts(file)
  const key = new X509Certificate(certificate).publicKey
  return signatures.some(({ kind, bytes }) => {
    if (kind !== RSA_SHA384) return false
    const check = createVerify('sha384').update(file.subarray(0, HEAD))
    for (const { head } of signatures) check.update(head)
    return check.update(file.subarray(rest)).verify({ key, padding: constants.RSA_PKCS1_PADDING }, bytes)
  })
}
