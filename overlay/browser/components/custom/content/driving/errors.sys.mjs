/* What goes wrong, in Chrome's own words and with its numbers. Extensions compare both. */

export class ProtocolError extends Error {
  constructor(message, code = -32000, data) {
    super(message)
    Object.assign(this, { code, data })
  }

  /** As an extension reads it, in lastError or in the error of a promise. */
  get inFull() {
    const { code, data, message } = this
    return JSON.stringify({ code, data, message })
  }
}

/** The number for wrong parameters. -32000 is "it could not be done", and -32601 an unknown command. */
export const INVALID = -32602
/** What a command hears when the page has gone while it was asked. */
export const GONE = 'Inspected target navigated or closed'

/** Ends a command. */
export function refuse(message, code, data) {
  throw new ProtocolError(message, code, data)
}

const EXPECTED = { array: 'array expected', boolean: 'bool value expected', number: 'double value expected', object: 'map start expected', string: 'string value expected' }

/** What a command was given: check(params, { url: 'string', timeout: 'number?' }), with a question mark for what may be missing. Whatever
 * else stands there is ignored, as in Chrome. */
export function check(params, wanted) {
  for (const [name, how] of Object.entries(wanted)) {
    const [, type, isOptional] = /^(\w+)(\?)?$/.exec(how)
    const value = params[name]
    if (value === undefined && isOptional) continue
    if ((Array.isArray(value) ? 'array' : typeof value) === type) continue
    refuse('Invalid parameters', INVALID, `Failed to deserialize params.${name} - BINDINGS: ${value === undefined ? 'mandatory field missing' : EXPECTED[type]} at position 8`)
  }
  return params
}
