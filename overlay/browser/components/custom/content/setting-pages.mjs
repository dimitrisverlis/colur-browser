/* Settings: the open pages, how one goes from one to another, and how one moves inside them. */

import { cards, onOff, pref, prefs } from './setting-kinds.mjs'
import { keysHere } from './shown-keys.mjs'

/** After so many minutes a page that nobody looks at sleeps (page-sleep.sys.mjs). */
const SLEEP = 'custom.pages.sleep'

export const settings = {
  sleep: cards(['0', '30', '60', '120', '300'], { icon: 'moon', prefs: [SLEEP], read: () => String(prefs.get(SLEEP)), write: value => prefs.set(SLEEP, Number(value)) }),
  goToNew: { icon: 'square-arrow-out-up-right', ...onOff('browser.tabs.loadInBackground', false, true) },
  newPlace: cards(['end', 'beside'], {
    icon: 'plus',
    ...pref('browser.tabs.insertAfterCurrent'),
    read: () => (prefs.get('browser.tabs.insertAfterCurrent') ? 'beside' : 'end'),
    write: value => prefs.set('browser.tabs.insertAfterCurrent', value === 'beside'),
  }),
  askClosing: { icon: 'circle-help', ...onOff('browser.tabs.warnOnClose') },

  recentFirst: { icon: 'keyboard', isRare: true, ...onOff('browser.ctrlTab.sortByRecentlyUsed') },
  lastCloses: { icon: 'x', isRare: true, ...onOff('browser.tabs.closeWindowWithLastTab') },
  linksAsPages: { icon: 'app-window', isRare: true, ...onOff('browser.link.open_newwindow', 3, 2) },
  smooth: { icon: 'move-vertical', isRare: true, ...onOff('general.smoothScroll') },
  wheelPress: { icon: 'mouse-pointer', isRare: true, ...onOff('general.autoScroll') },
  backspace: { icon: 'arrow-left', isRare: true, ...onOff('browser.backspace_action', 0, 2) },
  caret: { icon: 'text-select', isRare: true, ...onOff('accessibility.browsewithcaret') },
}

export const words = {
  el: {
    sleep: {
      title: 'Ύπνος σελίδων που δεν κοιτάτε',
      hint: 'Δεν πιάνουν μνήμη, και ξυπνούν μόλις τις ανοίξετε. Όσες παίζουν ήχο, έχουν κάτι μισογραμμένο ή είναι καρφιτσωμένες μένουν ξύπνιες.',
      options: { 0: 'Ποτέ', 30: 'Σε μισή ώρα', 60: 'Σε 1 ώρα', 120: 'Σε 2 ώρες', 300: 'Σε 5 ώρες' },
      words: 'μνήμη ram αργός υπολογιστής αδράνεια sleeping tabs memory saver',
    },
    goToNew: {
      title: 'Πηγαίνετε αμέσως στη νέα σελίδα',
      hint: `Όταν ανοίγετε έναν σύνδεσμο με τη ρόδα ή με ${keysHere('Ctrl')}. Αλλιώς ανοίγει πίσω, και μένετε εκεί που είστε.`,
      words: 'καρτέλα tab σύνδεσμος φόντο background',
    },
    newPlace: {
      title: 'Πού μπαίνει μια νέα σελίδα',
      options: { end: 'Στο τέλος της λίστας', beside: 'Δίπλα σε αυτήν που βλέπετε' },
      words: 'καρτέλα tab σειρά θέση',
    },
    askClosing: {
      title: 'Ερώτηση πριν κλείσουν πολλές μαζί',
      hint: 'Όταν κλείνετε ένα παράθυρο με πολλές ανοιχτές σελίδες.',
      words: 'επιβεβαίωση κλείσιμο καρτέλες tabs warn',
    },
    recentFirst: {
      title: 'Με το Ctrl Tab η σελίδα που είδατε πριν',
      hint: 'Αλλιώς πηγαίνει στην επόμενη της λίστας.',
      words: 'εναλλαγή σειρά πλήκτρα tabs recently used',
    },
    lastCloses: {
      title: 'Με την τελευταία σελίδα κλείνει και το παράθυρο',
      hint: 'Αλλιώς ανοίγει στη θέση της η αρχική.',
      words: 'καρτέλα tab κλείσιμο',
    },
    linksAsPages: {
      title: 'Σελίδες αντί για νέα παράθυρα',
      hint: 'Όποιος σύνδεσμος θέλει δικό του παράθυρο ανοίγει εδώ, στη λίστα.',
      words: 'καρτέλες tabs new window',
    },
    smooth: { title: 'Ομαλή κύλιση', hint: 'Η σελίδα γλιστρά αντί να πηδά.', words: 'smooth scroll ρόδα' },
    wheelPress: {
      title: 'Κύλιση με πατημένη τη ρόδα',
      hint: 'Πατάτε τη ρόδα, και η σελίδα ακολουθεί το ποντίκι.',
      words: 'autoscroll μεσαίο κουμπί ποντίκι',
    },
    backspace: {
      title: 'Το Backspace πηγαίνει πίσω',
      hint: 'Στη σελίδα που βλέπατε πριν, όταν δεν γράφετε κάπου.',
      words: 'πλήκτρο προηγούμενη',
    },
    caret: {
      title: 'Δρομέας μέσα στις σελίδες',
      hint: 'Διαλέγετε κείμενο με τα βελάκια. Ανάβει και με το F7.',
      words: 'caret browsing πληκτρολόγιο επιλογή κειμένου',
    },
  },
  en: {
    sleep: {
      title: 'Let pages sleep that you do not look at',
      hint: 'They take no memory, and wake up as soon as you open them. Those that play sound, hold something half written or are pinned stay awake.',
      options: { 0: 'Never', 30: 'After half an hour', 60: 'After 1 hour', 120: 'After 2 hours', 300: 'After 5 hours' },
      words: 'memory ram slow computer sleeping tabs saver',
    },
    goToNew: {
      title: 'Go to the new page at once',
      hint: `When you open a link with the wheel or with ${keysHere('Ctrl')}. Otherwise it opens behind, and you stay where you are.`,
      words: 'tab link background',
    },
    newPlace: {
      title: 'Where a new page goes',
      options: { end: 'At the end of the list', beside: 'Beside the one you see' },
      words: 'tab order position',
    },
    askClosing: { title: 'Ask before many close at once', hint: 'When you close a window with several open pages.', words: 'confirm tabs warn' },
    recentFirst: { title: 'Ctrl Tab goes to the page you saw before', hint: 'Otherwise it goes to the next one in the list.', words: 'switch order keys tabs recently used' },
    lastCloses: { title: 'The window closes with its last page', hint: 'Otherwise the home page opens in its place.', words: 'tab close' },
    linksAsPages: { title: 'Pages instead of new windows', hint: 'A link that wants a window of its own opens here, in the list.', words: 'tabs new window' },
    smooth: { title: 'Smooth scrolling', hint: 'The page glides instead of jumping.', words: 'wheel' },
    wheelPress: { title: 'Scroll with the wheel pressed', hint: 'You press the wheel, and the page follows the mouse.', words: 'autoscroll middle button mouse' },
    backspace: { title: 'Backspace goes back', hint: 'To the page you saw before, while you are not writing anywhere.', words: 'key previous' },
    caret: { title: 'A cursor inside pages', hint: 'You choose text with the arrow keys. F7 turns it on as well.', words: 'caret browsing keyboard select text' },
  },
}
