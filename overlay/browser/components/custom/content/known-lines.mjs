/* Pictures for those lines of Firefox that still appear in a list, by what each of them does. */

import { pictureLine } from './make.mjs'

const LINES = {
  'undo-2': ['cmd_undo', 'context-undo', 'context-pdfjs-undo', 'spell-undo-add-to-dictionary'],
  'redo-2': ['cmd_redo', 'context-redo', 'context-pdfjs-redo'],
  scissors: ['cmd_cut', 'context-cut', 'context-pdfjs-cut', 'context-pdfjs-cut-page'],
  copy: ['cmd_copy', 'context-copy', 'context-copyimage-contents', 'context-pdfjs-copy', 'context-pdfjs-copy-page'],
  'clipboard-paste': ['cmd_paste', 'context-paste', 'context-paste-no-formatting', 'context-pdfjs-paste'],
  'trash-2': ['cmd_delete', 'context-delete', 'context-pdfjs-delete', 'context-pdfjs-delete-page'],
  'text-select': ['cmd_selectAll', 'context-selectall', 'context-pdfjs-select-all', 'context_selectAllTabs'],
  'volume-x': ['context_toggleMuteTab', 'context_toggleMuteSelectedTabs'],
  'arrow-up-to-line': ['context_moveToStart'],
  'arrow-down-to-line': ['context_moveToEnd'],
  eye: ['textbox-contextmenu-reveal-password', 'context-reveal-password'],
  link: [
    'context-copylink',
    'context-copyimage',
    'context-copyvideourl',
    'context-copyaudiourl',
    'context-stripOnShareLink',
    'context-copy-link-to-highlight',
    'context-copy-clean-link-to-highlight',
    'strip-on-share',
  ],
  'corner-down-left': ['paste-and-go'],
  mail: ['context-sendimage', 'context-sendvideo', 'context-sendaudio'],
  download: ['context-savepage', 'context-saveimage', 'context-savevideo', 'context-saveaudio', 'context-savelink', 'context-saveframe', 'context-pdfjs-save-page'],
  search: ['context-searchselect', 'context-visual-search', 'context-add-engine'],
  'eye-off': ['context-searchselect-private', 'context-openlinkprivate'],
  highlighter: ['context-remove-highlight'],
  printer: ['context-printframe', 'context-print-selection'],
  wallpaper: ['context-setDesktopBackground'],
  info: ['context-viewimageinfo', 'context-viewframeinfo', 'context-media-eme-learnmore'],
  'file-text': ['context-viewsource', 'context-viewpartialsource-selection', 'context-viewframesource'],
  wrench: ['context-inspect', 'context-inspect-a11y'],
  'square-dashed': ['frame'],
  maximize: ['context-showonlythisframe'],
  gauge: ['context-media-playbackrate'],
  'sliders-horizontal': ['context-media-showcontrols', 'context-media-hidecontrols'],
  'spell-check': ['spell-check-enabled'],
  languages: ['spell-dictionaries', 'spell-add-dictionaries', 'spell-add-dictionaries-main'],
  'key-round': ['fill-login', 'manage-saved-logins'],
  'rotate-cw': ['context-reloadimage', 'context-reloadframe'],
  layers: ['context-openlinkinusercontext-menu', 'context_reopenInContainer'],
  'app-window': ['context-openlink', 'context-openframe'],
  plus: ['context-openframeintab', 'context_openANewTab'],
  'external-link': ['context-viewvideo', 'context-openlinkincurrent'],
  'arrow-right': ['context_moveTabOptions'],
  'list-x': ['context_closeTabOptions', 'context_closeTabsToTheStart', 'context_closeTabsToTheEnd'],
  star: ['context-bookmarkframe'],
  play: ['context_playTab', 'context_playSelectedTabs'],
}

const pictures = new Map(Object.entries(LINES).flatMap(([picture, lines]) => lines.map(line => [line, picture])))

export function buildKnownLines() {
  document.addEventListener('popupshowing', ({ target: list }) => {
    if (list.localName !== 'menupopup') return
    for (const line of list.children) {
      const picture = pictures.get(line.id) ?? pictures.get(line.getAttribute('command')) ?? pictures.get(line.getAttribute('cmd'))
      if (!picture || line.dataset.tone) continue
      line.classList.add(line.localName === 'menu' ? 'menu-iconic' : 'menuitem-iconic')
      pictureLine(line, picture)
    }
  })
}
