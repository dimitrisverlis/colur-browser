/* Settings: how large, how round and how far apart everything of the window is, and in which letters. They are a part of «Εμφάνιση»
 * (setting-look.mjs), and stand in the drawer too while somebody arranges the window (arrange.mjs). Corners and letters go to all pages of ours
 * (shape.sys.mjs), the others only to the window (main.mjs). */

import { cards, list, pref, prefs } from './setting-kinds.mjs'
import { language } from './texts.mjs'

/** Those of the computer that have the letters of this language. */
export const facesHere = () => Cc['@mozilla.org/gfx/fontenumerator;1'].createInstance(Ci.nsIFontEnumerator).EnumerateFontsAsync(language === 'el' ? 'el' : 'x-western', '')

/** What the window has to know, as marks on its root: name → the setting. Without a word the usual one counts. */
export const SHAPES = { density: 'custom.shape.density', gap: 'custom.shape.gap', cover: 'custom.shape.cover' }

const choice = (name, options, icon) => cards(options, pref(name, { icon, isRare: true }))

export const settings = {
  density: choice(SHAPES.density, ['dense', 'usual', 'roomy'], 'scaling'),
  corners: choice('custom.shape.corners', ['straight', 'usual', 'round'], 'square'),
  pageGap: choice(SHAPES.gap, ['usual', 'small', 'large'], 'square-dashed'),
  windowLetters: list(async () => [{ value: '' }, ...(await facesHere()).map(value => ({ value, title: value }))], {
    ...pref('custom.shape.letters', { icon: 'type', isRare: true }),
    read: () => prefs.get('custom.shape.letters', ''),
  }),
  glassCover: { ...choice(SHAPES.cover, ['usual', 'less'], 'app-window'), isHere: () => prefs.get('custom.glass') },
}

export const words = {
  el: {
    density: {
      title: 'Πόσο μεγάλα είναι τα κουμπιά και οι γραμμές',
      options: { dense: 'Πυκνά', usual: 'Κανονικά', roomy: 'Άνετα' },
      hint: 'Μόνο στο παράθυρο, γύρω από τη σελίδα.',
      words: 'μέγεθος πυκνότητα χώρος μικρά μεγάλα compact density size',
    },
    corners: {
      title: 'Γωνίες',
      options: { straight: 'Ίσιες', usual: 'Λίγο στρογγυλές', round: 'Στρογγυλές' },
      words: 'στρογγυλά τετράγωνα corners radius',
    },
    pageGap: {
      title: 'Κενό γύρω από τη σελίδα',
      options: { usual: 'Καθόλου', small: 'Λίγο', large: 'Περισσότερο' },
      words: 'περιθώριο απόσταση πλαίσιο margin gap frame',
    },
    windowLetters: {
      title: 'Γράμματα του browser',
      hint: 'Για τα μενού, τη μπάρα και τις ρυθμίσεις. Οι σελίδες έχουν δική τους ρύθμιση.',
      none: 'Fira Sans',
      words: 'γραμματοσειρά φόντα font typeface',
    },
    glassCover: {
      title: 'Πόσο φαίνεται η σελίδα πίσω από τα παράθυρα',
      options: { usual: 'Κανονικά', less: 'Λιγότερο' },
      words: 'διαφάνεια γυαλί transparency opacity blur',
    },
  },
  en: {
    density: {
      title: 'How large buttons and lines are',
      options: { dense: 'Close together', usual: 'Usual', roomy: 'With more room' },
      hint: 'Only in the window, around the page.',
      words: 'size compact density small large',
    },
    corners: {
      title: 'Corners',
      options: { straight: 'Straight', usual: 'A little round', round: 'Round' },
      words: 'radius square rounded',
    },
    pageGap: {
      title: 'Room around the page',
      options: { usual: 'None', small: 'A little', large: 'More' },
      words: 'margin gap frame padding',
    },
    windowLetters: {
      title: 'Letters of the browser',
      hint: 'For the menus, the bar and the settings. Pages have a setting of their own.',
      none: 'Fira Sans',
      words: 'font typeface',
    },
    glassCover: {
      title: 'How much of the page shows behind the windows',
      options: { usual: 'Usual', less: 'Less' },
      words: 'transparency opacity blur glass',
    },
  },
}
