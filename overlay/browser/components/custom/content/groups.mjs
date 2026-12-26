/* Pages that an extension has put together (chrome.tabs.group), such as those that Claude works with. In the list there stands a line in the
 * colour of the group beside each of them (strip.css), and the card that opens over an entry says what the group is called. */

import { make } from './make.mjs'
import { language } from './texts.mjs'

const GROUP = { el: 'Ομάδα', en: 'Group' }[language]

export function buildGroups() {
  const line = make('div', { className: 'tab-group-name', hidden: true })
  document.querySelector('#tab-preview-panel .tab-preview-text-container').append(line)
  gBrowser.tabContainer.addEventListener('TabHoverStart', ({ target: { group } }) => {
    line.hidden = !group?.label
    line.textContent = group?.label ? `${GROUP}: ${group.label}` : ''
  })
}
