/* The keys that open the small window for other programs (keys/src/windows/tray.rs): what they are called, and which ones somebody presses. As a setting
 * they are one word, such as `ctrl+shift+32`, with the number that Windows has for the last key. */

const SIDES = ['ctrl', 'alt', 'shift', 'win']
const NAMES = { 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: '←', 38: '↑', 39: '→', 40: '↓', 45: 'Insert', 46: 'Delete', 106: 'Num *', 107: 'Num +', 109: 'Num -', 110: 'Num .', 111: 'Num /', 186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'", 226: '<' }
/** The engine has numbers of its own for a few signs. */
const OF_WINDOWS = { 59: 186, 61: 187, 173: 189 }

const wordFor = keys => [...SIDES.filter(side => keys[side]), keys.code].join('+')

/** From what the program says, and back. */
export const fromProgram = wordFor
export function forProgram(word) {
  const parts = word.split('+')
  return { ...Object.fromEntries(SIDES.map(side => [side, parts.includes(side)])), code: Number(parts.at(-1)) }
}

function nameOf(code) {
  if (code >= 112 && code <= 135) return `F${code - 111}`
  if (code >= 96 && code <= 105) return `Num ${code - 96}`
  return NAMES[code] ?? String.fromCharCode(code)
}

/** As people say them: Ctrl Shift Space. */
export function namesOf(word) {
  const { code, ...sides } = forProgram(word)
  return [...SIDES.filter(side => sides[side]).map(side => side[0].toUpperCase() + side.slice(1)), nameOf(code)].join(' ')
}

/** What somebody has just pressed. With only the keys at the side it is not over yet. */
export function pressed(event) {
  if (['Control', 'Alt', 'Shift', 'AltGraph', 'Meta', 'OS'].includes(event.key)) return null
  return wordFor({ ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, win: event.metaKey, code: OF_WINDOWS[event.keyCode] ?? event.keyCode })
}
