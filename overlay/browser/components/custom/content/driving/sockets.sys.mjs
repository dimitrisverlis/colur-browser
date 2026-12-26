/* The web sockets of a page, as Chrome tells of them. The engine tells the main process of every piece that goes through one, but only the process of
 * the page is told that one was opened or closed. So it is open when the server has said yes, and closed when one of the two has said goodbye.
 * That the line was cut nobody hears here. */

import { NetworkUtils } from 'resource://devtools/shared/network-observer/NetworkUtils.sys.mjs'
import { attempt, read } from './bytes.sys.mjs'
import { now } from './ids.sys.mjs'

const service = Cc['@mozilla.org/websocketevent/service;1'].getService(Ci.nsIWebSocketEventService)
const GOODBYE = 8
const TEXT = 1

export class Sockets {
  QueryInterface = ChromeUtils.generateQI(['nsIWebSocketEventListener'])
  /** Those that are open, by the number that the engine gives them. */
  #open = new Map()
  /** The documents that are listened to. */
  #heard = new Set()

  constructor(session) {
    this.session = session
  }

  #say(event, { id }, params = {}) {
    this.session.say(`Network.${event}`, { requestId: id, ...params })
  }

  begin(request) {
    const { channel } = request
    const socket = NetworkUtils.getWebSocketChannel(channel)
    request.serial = socket?.serial
    this.#open.set(request.serial, request)
    this.#say('webSocketCreated', request, { url: request.address.replace(/^http/, 'ws'), initiator: { type: 'script' } })
    const { innerWindowID: document } = channel.loadInfo
    if (this.#heard.has(document)) return
    this.#heard.add(document)
    service.addListener(document, this)
  }

  ask(request, headers) {
    this.#say('webSocketWillSendHandshakeRequest', request, { timestamp: now(), wallTime: Date.now() / 1000, request: { headers } })
  }

  answer(request) {
    const { headers, status, statusText } = request.response
    this.#say('webSocketHandshakeResponseReceived', request, { timestamp: now(), response: { status, statusText, headers } })
  }

  fail(request, errorText) {
    this.#say('webSocketFrameError', request, { timestamp: now(), errorMessage: `Error in connection establishment: ${errorText}` })
    this.#close(request.serial)
  }

  #close(serial) {
    const request = this.#open.get(serial)
    this.#open.delete(serial)
    if (request) this.#say('webSocketClosed', request, { timestamp: now() })
  }

  #pass(event, serial, { maskBit: mask, opCode: opcode, payload }) {
    const request = this.#open.get(serial)
    if (!request) return
    if (opcode === GOODBYE) return this.#close(serial)
    const payloadData = opcode === TEXT ? (read(payload) ?? payload) : btoa(payload)
    this.#say(event, request, { timestamp: now(), response: { opcode, mask, payloadData } })
  }

  frameReceived(serial, frame) {
    this.#pass('webSocketFrameReceived', serial, frame)
  }
  frameSent(serial, frame) {
    this.#pass('webSocketFrameSent', serial, frame)
  }
  webSocketClosed() {}
  webSocketCreated() {}
  webSocketMessageAvailable() {}
  webSocketOpened() {}

  end() {
    for (const document of this.#heard) if (attempt(() => service.hasListenerFor(document))) service.removeListener(document, this)
    this.#heard.clear()
    this.#open.clear()
  }
}
