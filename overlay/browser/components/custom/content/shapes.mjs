/* The ways a page can be shown: in the whole space, as a window over another page, or in one half. */

import { make } from './make.mjs'
import { setShape, shapeOf } from './pages.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { text } from './texts.mjs'

export const SHAPES = [
  { id: 'full', icon: 'square' },
  { id: 'window', icon: 'picture-in-picture-2' },
  { id: 'left', icon: 'panel-left' },
  { id: 'right', icon: 'panel-right' },
]

/** Four small drawings under the button. The one that is true now is lit. */
export const toggleShapes = button =>
  togglePopup(button, {
    id: 'shapes',
    label: text.shapeTitle,
    fill() {
      const tab = gBrowser.selectedTab
      const now = shapeOf(tab)
      return [
        make('h2', {}, text.shapeTitle),
        make(
          'div',
          { className: 'shape-choices', role: 'radiogroup', 'aria-label': text.shapeTitle },
          ...SHAPES.map(({ id }) =>
            make(
              'button',
              {
                type: 'button',
                role: 'radio',
                className: 'shape-choice',
                'aria-checked': String(id === now),
                on: {
                  click() {
                    closePopup()
                    setShape(tab, id)
                  },
                },
              },
              make('span', { className: 'shape-drawing', dataset: { shape: id } }),
              make('span', {}, text.shapes[id]),
            ),
          ),
        ),
      ]
    },
  })
