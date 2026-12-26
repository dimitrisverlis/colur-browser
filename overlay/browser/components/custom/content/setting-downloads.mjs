/* Settings: files that come from the internet. */

import { onOff, prefs } from './setting-kinds.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Downloads: 'resource://gre/modules/Downloads.sys.mjs' })

const FOLDER = ['browser.download.dir', 'browser.download.folderList']

/* ---- The engine has a list of what happens with each kind of file, and its own reader for PDF files is one of the answers. */
const { handleInternally, useSystemDefault } = Ci.nsIHandlerInfo
const handlers = () => Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
const pdf = () => Cc['@mozilla.org/mime;1'].getService(Ci.nsIMIMEService).getFromTypeAndExtension('application/pdf', 'pdf')

function openPdf(isHere) {
  const kind = pdf()
  kind.preferredAction = isHere ? handleInternally : useSystemDefault
  kind.alwaysAskBeforeHandling = false
  handlers().store(kind)
}

export const settings = {
  downloadFolder: {
    icon: 'folder-open',
    kind: 'folder',
    prefs: FOLDER,
    read: () => lazy.Downloads.getPreferredDownloadsDirectory(),
    write(path) {
      prefs.set(FOLDER[0], path)
      prefs.set(FOLDER[1], 2)
    },
  },
  askWhere: { icon: 'circle-help', ...onOff('browser.download.useDownloadDir', false, true) },
  pdfHere: {
    icon: 'file-text',
    kind: 'switch',
    read: () => pdf().preferredAction === handleInternally,
    write: openPdf,
    changed: () => pdf().preferredAction !== handleInternally,
    reset: () => openPdf(true),
  },

  askKinds: { icon: 'file-question-mark', isRare: true, ...onOff('browser.download.always_ask_before_handling_new_types') },
  privateFiles: { icon: 'hat-glasses', isRare: true, ...onOff('browser.download.deletePrivate') },
}

export const words = {
  el: {
    downloadFolder: {
      title: 'Φάκελος λήψεων',
      words: 'αποθήκευση αρχεία κατέβασμα',
    },
    askWhere: {
      title: 'Ερώτηση για κάθε αρχείο',
      hint: 'Διαλέγετε κάθε φορά πού θα αποθηκευτεί.',
      words: 'λήψεις κατέβασμα φάκελος',
    },
    pdfHere: {
      title: 'Τα αρχεία PDF ανοίγουν εδώ',
      hint: 'Αλλιώς ανοίγουν με το πρόγραμμα που έχει ο υπολογιστής σας για αυτά.',
      words: 'acrobat adobe έγγραφα ανάγνωση reader',
    },
    askKinds: {
      title: 'Τι να γίνει με κάθε είδος αρχείου',
      hint: 'Σας ρωτάμε την πρώτη φορά: άνοιγμα, αποθήκευση, ή ποιο πρόγραμμα.',
      words: 'ερώτηση τύπος πρόγραμμα άνοιγμα mime',
    },
    privateFiles: {
      title: 'Τα αρχεία ενός ιδιωτικού παραθύρου σβήνονται μαζί του',
      hint: 'Μόλις κλείσει το τελευταίο ιδιωτικό παράθυρο.',
      words: 'ανώνυμη incognito λήψεις διαγραφή',
    },
  },
  en: {
    downloadFolder: { title: 'Downloads folder', words: 'save files' },
    askWhere: { title: 'Ask for every file', hint: 'You choose where to save it each time.', words: 'downloads folder' },
    pdfHere: { title: 'PDF files open here', hint: 'Otherwise they open with the program that your computer has for them.', words: 'acrobat adobe documents reader' },
    askKinds: { title: 'What to do with each kind of file', hint: 'We ask the first time: open it, save it, or with which program.', words: 'question type program mime' },
    privateFiles: { title: 'The files of a private window are deleted with it', hint: 'As soon as the last private window closes.', words: 'incognito downloads delete' },
  },
}
