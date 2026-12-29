/* Settings: what pages may do, and what they may ask for. */

import { cards, mayAsk, onOff, prefs } from './setting-kinds.mjs'

const AUTOPLAY = 'media.autoplay.default'

/** How much of this computer something may take (weak-computer.sys.mjs). */
const effort = (name, icon) => cards(['auto', 'light', 'all'], { icon, prefs: [name], read: () => prefs.get(name) ?? 'auto', write: value => prefs.set(name, value) })

export const settings = {
  askNotifications: { icon: 'bell', ...mayAsk('desktop-notification') },
  askLocation: { icon: 'map-pin', ...mayAsk('geo') },
  askCamera: { icon: 'video', ...mayAsk('camera') },
  askMicrophone: { icon: 'mic', ...mayAsk('microphone') },
  autoplay: cards(['silent', 'sound', 'never'], {
    icon: 'play',
    prefs: [AUTOPLAY],
    read: () => ['sound', 'silent', null, null, null, 'never'][prefs.get(AUTOPLAY)] ?? 'silent',
    write: value => prefs.set(AUTOPLAY, { sound: 0, silent: 1, never: 5 }[value]),
  }),
  noPopups: { icon: 'app-window', ...onOff('dom.disable_open_during_load') },
  filmButton: { icon: 'picture-in-picture-2', ...onOff('media.videocontrols.picture-in-picture.video-toggle.enabled') },
  films: effort('custom.films', 'film'),
  calls: effort('custom.calls', 'presentation'),

  lockedFilms: { icon: 'film', isRare: true, ...onOff('media.eme.enabled') },
  askNetwork: { icon: 'router', isRare: true, ...mayAsk('local-network') },
  askMusic: { icon: 'music', isRare: true, ...mayAsk('midi') },
  askGlasses: { icon: 'scan-text', isRare: true, ...mayAsk('xr') },
}

export const words = {
  el: {
    askNotifications: {
      title: 'Ειδοποιήσεις',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για να σας στέλνουν ειδοποιήσεις.',
      words: 'notifications ενοχλητικά μηνύματα',
    },
    askLocation: {
      title: 'Τοποθεσία',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για να δουν πού βρίσκεστε.',
      words: 'gps χάρτης',
    },
    askCamera: {
      title: 'Κάμερα',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για την κάμερα, για παράδειγμα σε βιντεοκλήσεις.',
      words: 'βιντεοκλήση webcam',
    },
    askMicrophone: {
      title: 'Μικρόφωνο',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για το μικρόφωνο.',
      words: 'φωνή ήχος',
    },
    autoplay: {
      title: 'Βίντεο που ξεκινούν μόνα τους',
      options: { silent: 'Χωρίς ήχο', sound: 'Με ήχο', never: 'Ποτέ' },
      words: 'autoplay ήχος αναπαραγωγή',
    },
    noPopups: {
      title: 'Όχι σε παράθυρα που ανοίγουν μόνα τους',
      hint: 'Αν μια σελίδα θέλει να ανοίξει ένα, σας το λέμε και αποφασίζετε εσείς.',
      words: 'popup αναδυόμενα διαφημίσεις',
    },
    filmButton: {
      title: 'Κουμπί μικρού παραθύρου στα βίντεο',
      hint: 'Φαίνεται όταν το ποντίκι είναι πάνω σε ένα βίντεο.',
      words: 'picture in picture εικόνα σε εικόνα πάνω από όλα',
    },
    films: {
      title: 'Βίντεο',
      hint: 'Τα ελαφριά κουράζουν λιγότερο τον υπολογιστή. Το YouTube φτάνει τότε ως τα 1080p.',
      options: { auto: 'Όπως μπορεί ο υπολογιστής', light: 'Ελαφριά', all: 'Όλα' },
      words: 'youtube vp9 av1 h264 κολλάει αργό παλιός υπολογιστής ποιότητα codec',
    },
    calls: {
      title: 'Βιντεοκλήσεις',
      hint: 'Στις ελαφριές, η εικόνα σας και η οθόνη που μοιράζεστε στέλνονται πιο μικρές.',
      options: { auto: 'Όπως μπορεί ο υπολογιστής', light: 'Ελαφριές', all: 'Πλήρεις' },
      words: 'meet zoom teams κοινή χρήση οθόνης κολλάει αργό παλιός υπολογιστής screen sharing',
    },
    lockedFilms: {
      title: 'Κλειδωμένες ταινίες',
      hint: 'Τις χρειάζονται υπηρεσίες με συνδρομή, για παράδειγμα το Netflix.',
      words: 'drm widevine netflix disney σειρές συνδρομή',
    },
    askNetwork: {
      title: 'Συσκευές στο σπίτι σας',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για να μιλούν με τον εκτυπωτή, τον δέκτη ή το ρούτερ σας.',
      words: 'δίκτυο τοπικό local network router nas',
    },
    askMusic: {
      title: 'Μουσικά όργανα',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για ένα πληκτρολόγιο ή όργανο που είναι συνδεμένο εδώ.',
      words: 'midi μουσική',
    },
    askGlasses: {
      title: 'Γυαλιά εικονικής πραγματικότητας',
      hint: 'Οι σελίδες μπορούν να ζητούν άδεια για να τα χρησιμοποιούν.',
      words: 'vr xr κάσκα',
    },
  },
  en: {
    askNotifications: {
      title: 'Notifications',
      hint: 'Pages may ask to send you notifications.',
      words: 'annoying messages',
    },
    askLocation: { title: 'Location', hint: 'Pages may ask to see where you are.', words: 'gps map' },
    askCamera: {
      title: 'Camera',
      hint: 'Pages may ask to use the camera, for example for video calls.',
      words: 'webcam video call',
    },
    askMicrophone: { title: 'Microphone', hint: 'Pages may ask to use the microphone.', words: 'voice sound' },
    autoplay: {
      title: 'Videos that start by themselves',
      options: { silent: 'Without sound', sound: 'With sound', never: 'Never' },
      words: 'autoplay',
    },
    noPopups: {
      title: 'No windows that open by themselves',
      hint: 'When a page wants to open one, we tell you, and you decide.',
      words: 'popup pop-up adverts',
    },
    filmButton: {
      title: 'Button for a small window on videos',
      hint: 'It shows while the mouse is on a video.',
      words: 'picture in picture on top',
    },
    films: {
      title: 'Videos',
      hint: 'Light ones ask less of the computer. YouTube then goes up to 1080p.',
      options: { auto: 'As the computer can', light: 'Light', all: 'All' },
      words: 'youtube vp9 av1 h264 slow old computer quality codec stutter',
    },
    calls: {
      title: 'Video calls',
      hint: 'In light ones your picture and the screen that you share go out smaller.',
      options: { auto: 'As the computer can', light: 'Light', all: 'Full' },
      words: 'meet zoom teams screen sharing slow old computer',
    },
    lockedFilms: { title: 'Locked films', hint: 'Services with a subscription need them, for example Netflix.', words: 'drm widevine netflix disney series' },
    askNetwork: { title: 'Devices in your home', hint: 'Pages may ask to talk to your printer, your receiver or your router.', words: 'local network router nas' },
    askMusic: { title: 'Musical instruments', hint: 'Pages may ask to use a keyboard or an instrument that is connected here.', words: 'midi music' },
    askGlasses: { title: 'Glasses for virtual reality', hint: 'Pages may ask to use them.', words: 'vr xr headset' },
  },
}
