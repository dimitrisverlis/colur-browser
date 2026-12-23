// Moves the real mouse of the test browser over its own window (not the one on the screen of the computer).
export const mouse = browser => {
  const act = actions => browser.send('WebDriver:PerformActions', {
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }],
  })
  const move = (x, y, duration = 0) => ({ type: 'pointerMove', duration, x: Math.round(x), y: Math.round(y), origin: 'viewport' })
  const down = { type: 'pointerDown', button: 0 }
  const up = { type: 'pointerUp', button: 0 }
  return {
    click: (x, y) => act([move(x, y), down, up]),
    doubleClick: (x, y) => act([move(x, y), down, up, down, up]),
    drag: (from, to) => act([move(...from), down, move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 60), move(...to, 60), up]),
  }
}
