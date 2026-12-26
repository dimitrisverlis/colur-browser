/* What an extension may give to the commands of the mouse, the keyboard and fingers (hands.sys.mjs), and what Chrome says at once, in its own
 * words, when something is wrong with it (input_handler.cc there). */

import { INVALID, check, refuse } from './errors.sys.mjs'

/** What each button is worth among those that are down. */
export const BUTTONS = { none: 0, left: 1, right: 2, middle: 4, back: 8, forward: 16 }

const POINTER = { force: 'number?', tangentialPressure: 'number?', tiltX: 'number?', tiltY: 'number?', twist: 'number?' }
const MOUSE = {
  type: 'string', x: 'number', y: 'number', modifiers: 'number?', button: 'string?', buttons: 'number?', clickCount: 'number?', deltaX: 'number?',
  deltaY: 'number?', pointerType: 'string?', ...POINTER,
}
const KEY = {
  type: 'string', modifiers: 'number?', text: 'string?', unmodifiedText: 'string?', key: 'string?', code: 'string?', windowsVirtualKeyCode: 'number?',
  nativeVirtualKeyCode: 'number?', location: 'number?', autoRepeat: 'boolean?', isKeypad: 'boolean?', isSystemKey: 'boolean?', commands: 'array?',
}
const COMPOSITION = { text: 'string', selectionStart: 'number', selectionEnd: 'number', replacementStart: 'number?', replacementEnd: 'number?' }
const FINGER = { x: 'number', y: 'number', id: 'number?', radiusX: 'number?', radiusY: 'number?', rotationAngle: 'number?', ...POINTER }
const GESTURE = {
  x: 'number', y: 'number', xDistance: 'number?', yDistance: 'number?', xOverscroll: 'number?', yOverscroll: 'number?', preventFling: 'boolean?',
  speed: 'number?', gestureSourceType: 'string?', repeatCount: 'number?', repeatDelayMs: 'number?', interactionMarkerName: 'string?',
}

/** Only what is known goes on. Between the two halves there are names of our own. */
function read(params, known) {
  check(params, known)
  return Object.fromEntries(Object.keys(known).filter(name => params[name] !== undefined).map(name => [name, params[name]]))
}

export const wrong = message => refuse(message, INVALID)
const oneOf = (type, ...types) => types.includes(type) || wrong(`Unexpected event type '${type}'`)
/** Chrome keeps these as numbers of half the size. */
const fits = (...numbers) => numbers.every(number => Number.isFinite(Math.fround(number)))

function checkPointer({ force = 0, tangentialPressure = 0, tiltX = 0, tiltY = 0, twist = 0 }) {
  const within = (name, value, least, most) => (value >= least && value <= most) || wrong(`'${name}' should be in the range of [${least},${most}]`)
  within('force', force, 0, 1)
  within('tangential_pressure', tangentialPressure, -1, 1)
  within('tilt_x', tiltX, -90, 90)
  within('tilt_y', tiltY, -90, 90)
  within('twist', twist, 0, 359)
}

export function readMouse(params) {
  const event = read(params, MOUSE)
  const { button, deltaX, deltaY, type, x, y } = event
  oneOf(type, 'mousePressed', 'mouseReleased', 'mouseMoved', 'mouseWheel')
  if (button && !Object.hasOwn(BUTTONS, button)) wrong('Invalid mouse button')
  if (!fits(x, y)) wrong('Invalid coordinates')
  if (type !== 'mouseWheel') checkPointer(event)
  else if (deltaX === undefined || deltaY === undefined) wrong("'deltaX' and 'deltaY' are expected for mouseWheel event")
  else if (!fits(deltaX, deltaY)) wrong('Wheel deltas exceed the supported range')
  return { ...event, button: button || 'none' }
}

export function checkGesture(params) {
  const { gestureSourceType = 'default', repeatCount = 0, repeatDelayMs = 0, speed = 1 } = check(params, GESTURE)
  const { xDistance = 0, xOverscroll = 0, yDistance = 0, yOverscroll = 0 } = params
  if (!fits(xDistance, yDistance, xOverscroll, yOverscroll)) wrong('Invalid scroll distance')
  if (!(speed > 0)) wrong('Speed must be positive')
  if (!(repeatCount >= 0)) wrong('Repeat count must be non-negative')
  if (!(repeatDelayMs >= 0)) wrong('Repeat delay must be non-negative')
  if (!['default', 'touch', 'mouse'].includes(gestureSourceType)) wrong('Unknown gestureSourceType')
}

export function readDrag(params) {
  const event = read(params, { type: 'string', x: 'number', y: 'number', data: 'object', modifiers: 'number?' })
  const { files = [], items } = check(event.data, { items: 'array', files: 'array?', dragOperationsMask: 'number' })
  for (const item of items) check(item, { mimeType: 'string', data: 'string' })
  // Files of the person, also by their address.
  const isFile = ({ data: text, mimeType }) => mimeType === 'text/uri-list' && /^(view-source:)*file:/im.test(text)
  if (files.length || items.some(isFile)) wrong('Not allowed')
  oneOf(event.type, 'dragEnter', 'dragOver', 'drop', 'dragCancel')
  return event
}

export function readKey(params) {
  const event = read(params, KEY)
  const { commands = [], nativeVirtualKeyCode = 0, type, windowsVirtualKeyCode = 0 } = event
  for (const command of commands) check({ commands: command }, { commands: 'string' })
  oneOf(type, 'keyDown', 'keyUp', 'char', 'rawKeyDown')
  for (const name of ['text', 'unmodifiedText']) if ((event[name] ?? '').length > 3) wrong(`Invalid '${name}' parameter`)
  if (!(windowsVirtualKeyCode >= 0 && windowsVirtualKeyCode <= 0xffff)) wrong("Invalid 'windowsVirtualKeyCode' parameter")
  if (nativeVirtualKeyCode < 0) wrong("Invalid 'nativeVirtualKeyCode' parameter")
  return event
}

export const readText = params => read(params, { text: 'string' })

export function readComposition(params) {
  const event = read(params, COMPOSITION)
  const { replacementEnd, replacementStart } = event
  if ((replacementStart === undefined) !== (replacementEnd === undefined)) wrong('Either both replacement start/end are specified or neither.')
  if (replacementStart < 0 || replacementEnd < 0) wrong('Replacement start and end must be non-negative.')
  return event
}

export function readTouch(params, isTouched) {
  const event = read(params, { type: 'string', touchPoints: 'array', modifiers: 'number?' })
  const { type } = event
  const points = event.touchPoints.map(point => read(point, FINGER))
  oneOf(type, 'touchStart', 'touchEnd', 'touchMove', 'touchCancel')
  if (['touchStart', 'touchMove'].includes(type) && !points.length) wrong('TouchStart and TouchMove must have at least one touch point.')
  if (type === 'touchCancel' && points.length) wrong('TouchCancel must not have any touch points.')
  if (type !== 'touchStart' && !isTouched) wrong('Must send a TouchStart first to start a new touch.')
  for (const point of points) {
    const { id = 0, radiusX = 1, radiusY = 1, rotationAngle = 0, x, y } = point
    if (!(id >= 0 && id <= 31)) wrong(`TouchPoint id '${Math.trunc(id)}' is out of valid range.`)
    if (!fits(x, y)) wrong('Invalid coordinates')
    if (!fits(radiusX, radiusY, rotationAngle)) wrong('Invalid touch point dimensions')
    checkPointer(point)
  }
  const named = points.filter(({ id }) => id !== undefined).length
  if (named && named < points.length) wrong('All or none of the provided TouchPoints must supply ids.')
  return { ...event, touchPoints: points.map((point, n) => ({ id: n, ...point })) }
}
