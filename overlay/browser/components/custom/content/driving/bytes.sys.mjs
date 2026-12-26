/* What was sent and what came back, as bytes and as texts, and the names in the head of a request. The engine often gives bytes as a text in which
 * every letter is one byte, and wants them so. Here these are called letters. */

import { NetworkUtils } from 'resource://devtools/shared/network-observer/NetworkUtils.sys.mjs'
import { NetUtil } from 'resource://gre/modules/NetUtil.sys.mjs'

/** Much of the engine throws when it is asked for something that is not there yet. */
export const attempt = (work, otherwise) => {
  try {
    return work()
  } catch {
    return otherwise
  }
}

/* ---- Bytes and letters */

export function bytesOf(letters) {
  const bytes = new Uint8Array(letters.length)
  for (let at = 0; at < letters.length; at++) bytes[at] = letters.charCodeAt(at)
  return bytes
}
function lettersOf(bytes) {
  let letters = ''
  for (let at = 0; at < bytes.length; at += 32768) letters += String.fromCharCode(...bytes.subarray(at, at + 32768))
  return letters
}
/** The letters for a text. */
export const written = text => lettersOf(new TextEncoder().encode(text))
/** The text for such letters, or null when they are none. */
export const read = letters => attempt(() => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytesOf(letters)), null)

/** What the engine's listeners take, out of an ArrayBuffer. */
export function streamOf(piece) {
  const stream = Cc['@mozilla.org/io/arraybuffer-input-stream;1'].createInstance(Ci.nsIArrayBufferInputStream)
  stream.setData(piece, 0, piece.byteLength)
  return stream
}

/** The bytes of an answer as they were before the server packed them. */
export async function unpack(pieces, encodings = []) {
  const size = pieces.reduce((sum, { byteLength }) => sum + byteLength, 0)
  if (encodings.length) {
    // With these letters every byte stays one letter, so that pictures come through whole as well.
    const how = { charset: 'x-user-defined', compressionEncodings: encodings, encodedBodySize: size }
    return bytesOf(await NetworkUtils.decodeResponseChunks(pieces, how))
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    bytes.set(new Uint8Array(piece), at)
    at += piece.byteLength
  }
  return bytes
}

/** Takes packed pieces, and hands them on to a listener as they were before. What stands first was packed first, so it comes out last. */
const converters = Cc['@mozilla.org/streamConverters;1'].getService(Ci.nsIStreamConverterService)
export const unpackingFor = (next, encodings) =>
  encodings.reduce((listener, one) => converters.asyncConvertData(one, 'uncompressed', listener, null), next)

/** The text of an answer. Older pages say only in themselves in which alphabet they are written. */
export function textOf(bytes, { charset, type }) {
  const beginning = () => String.fromCharCode(...bytes.subarray(0, 1024))
  const named = () => /<(?:meta\b[^>]*\bcharset|\?xml\b[^>]*\bencoding)\s*=\s*["']?([\w-]+)/i.exec(beginning())?.[1]
  const decoder = attempt(() => new TextDecoder(charset || (/html|xml/.test(type) && named()) || 'utf-8')) ?? new TextDecoder()
  return decoder.decode(bytes)
}

/** What a page sends along: { size, letters }. Behind the end of a request the engine has it no more. What is very large is not read. */
const LARGE = 1 << 24
export const streamSentWith = channel => (channel instanceof Ci.nsIUploadChannel ? channel.uploadStream : null)
export function sentWith(channel) {
  const stream = streamSentWith(channel)
  if (!(stream instanceof Ci.nsISeekableStream)) return null
  return attempt(() => {
    const at = stream.tell()
    stream.seek(0, 0)
    const size = stream.available()
    const letters = size && size <= LARGE ? NetUtil.readInputStreamToString(stream, size) : null
    stream.seek(0, at)
    return size ? { size, letters } : null
  }, null)
}

/* ---- Headers, as [name, value] */

/** Whether something can be the name of a header. */
export const isToken = name => /^[!#$%&'*+.^_`|~\w-]+$/.test(name)

function visited(visit) {
  const all = []
  visit({ visitHeader: (name, value) => void all.push([name, read(value) ?? value]) })
  return all
}
export const askedHeaders = channel => visited(visitor => channel.visitRequestHeaders(visitor))
export const answeredHeaders = channel => attempt(() => visited(visitor => channel.visitOriginalResponseHeaders(visitor)), [])

/** The lines of a head as they went over the line, without the first one. */
export const linesOf = head =>
  head
    .split('\r\n')
    .slice(1)
    .filter(Boolean)
    .map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])
    .map(([name, value]) => [name, read(value) ?? value])

/** Several of one name stand in one text, with a line between them. */
export function asObject(headers) {
  const all = {}
  for (const [name, value] of headers) all[name] = Object.hasOwn(all, name) ? `${all[name]}\n${value}` : value
  return all
}

/** Chrome adds these only after it has told of a request. They are in no list that an extension gets, so whoever leaves them out does not mean to
 * remove them. */
export const isAddedLater = name => /^(accept-encoding|accept-language|connection|content-length|host|priority|sec-fetch-.*|te)$/i.test(name)
/** With these somebody could sign in as the person. */
export const isSecret = name => /^(authorization|cookie|set-cookie)$/i.test(name)
/** The password for a proxy is no matter of a page. The other two come from the engine and not from a server, when an answer has come over HTTP/2 or
 * HTTP/3. */
export const isInternal = name => /^(proxy-authorization|x-firefox-(spdy|http3))$/i.test(name)
