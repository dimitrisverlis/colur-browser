/* How well the window draws while a whole page moves in it, and what glass of ours over that page costs. */

import { make } from '../make.mjs'
import { costOf, wait } from './measure.mjs'

export const DRAWINGS = [
  { name: 'a page that scrolls', hasGlass: false },
  { name: 'the same with glass over it', hasGlass: true },
]

export async function draw(stage, { name, hasGlass }) {
  const glass = make('div', { className: 'glass-over' })
  if (hasGlass) stage.place.append(glass)
  try {
    await stage.scroll()
    await wait(900)
    const before = await stage.drawn()
    const cost = await costOf(3000)
    return { ...cost, name, perSecond: Math.round(((await stage.drawn()) - before) / cost.lasted) }
  } finally {
    glass.remove()
  }
}
