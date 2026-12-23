/* What people call a colour. Whoever cannot tell red from green reads it here, and screen readers say it. */

const NAMES = {
  el: {
    greys: [
      [0.97, 'λευκό'],
      [0.82, 'πολύ ανοιχτό γκρι'],
      [0.62, 'ανοιχτό γκρι'],
      [0.4, 'γκρι'],
      [0.2, 'σκούρο γκρι'],
      [0.05, 'πολύ σκούρο γκρι'],
      [0, 'μαύρο'],
    ],
    // Each begins at this place of the colour wheel.
    hues: [
      [0, 'κόκκινο'],
      [14, 'πορτοκαλί'],
      [42, 'κίτρινο'],
      [66, 'λαχανί'],
      [92, 'πράσινο'],
      [160, 'τιρκουάζ'],
      [190, 'γαλάζιο'],
      [216, 'μπλε'],
      [252, 'μωβ'],
      [292, 'φούξια'],
      [345, 'κόκκινο'],
    ],
    pink: 'ροζ',
    brown: 'καφέ',
    olive: 'λαδί',
    paler: 'πολύ ανοιχτό',
    pale: 'ανοιχτό',
    dark: 'σκούρο',
  },
  en: {
    greys: [
      [0.97, 'white'],
      [0.82, 'very light grey'],
      [0.62, 'light grey'],
      [0.4, 'grey'],
      [0.2, 'dark grey'],
      [0.05, 'very dark grey'],
      [0, 'black'],
    ],
    hues: [
      [0, 'red'],
      [14, 'orange'],
      [42, 'yellow'],
      [66, 'lime'],
      [92, 'green'],
      [160, 'turquoise'],
      [190, 'sky blue'],
      [216, 'blue'],
      [252, 'violet'],
      [292, 'magenta'],
      [345, 'red'],
    ],
    pink: 'pink',
    brown: 'brown',
    olive: 'olive',
    paler: 'very light',
    pale: 'light',
    dark: 'dark',
  },
}

/** Red, green and blue go from 0 to 1. */
export function nameOf([red, green, blue], language) {
  const { greys, hues, pink, brown, olive, paler, pale, dark } = NAMES[language]
  const most = Math.max(red, green, blue)
  const least = Math.min(red, green, blue)
  const light = (most + least) / 2
  const colour = most - least
  if (colour < 0.09) return greys.find(([from]) => light >= from)[1]

  const turn = most === red ? (green - blue) / colour + 6 : most === green ? (blue - red) / colour + 2 : (red - green) / colour + 4
  const hue = (turn * 60) % 360
  const [, name] = hues.findLast(([from]) => hue >= from)
  if (light > 0.74 && (hue < 14 || hue >= 292)) return light > 0.88 ? `${paler} ${pink}` : pink
  if (light < 0.36 && hue >= 14 && hue < 42) return brown
  if (light < 0.34 && hue >= 42 && hue < 66) return olive
  const strength = light > 0.84 ? paler : light > 0.66 ? pale : light < 0.33 ? dark : ''
  return `${strength} ${name}`.trim()
}
