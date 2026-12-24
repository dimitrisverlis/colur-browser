/* What kind of thing a file is, as people speak of it, and the drawing that stands for each kind. The colours are those
 * that most people know from their programs: letters are blue, tables green, a PDF red. */

const KINDS = {
  text: { icon: 'file-text', tone: 'blue', endings: 'doc docx docm odt rtf txt pages md log', types: /^text\/plain$/ },
  pdf: { icon: 'file-text', tone: 'red', endings: 'pdf xps', types: /^application\/pdf$/ },
  table: { icon: 'sheet', tone: 'green', endings: 'xls xlsx xlsm ods csv tsv numbers' },
  slides: { icon: 'presentation', tone: 'amber', endings: 'ppt pptx pps ppsx odp key' },
  picture: { icon: 'image', tone: 'green', endings: 'jpg jpeg jfif png gif webp avif heic heif svg bmp ico tif tiff psd dng', types: /^image\// },
  sound: { icon: 'music', tone: 'violet', endings: 'mp3 m4a m4b aac flac ogg oga opus wav wma aif aiff mid midi', types: /^audio\// },
  film: { icon: 'film', tone: 'violet', endings: 'mp4 m4v mkv avi mov webm wmv mpg mpeg 3gp flv ogv', types: /^video\// },
  subtitles: { icon: 'captions', tone: 'violet', endings: 'srt vtt sub ass' },
  packed: { icon: 'archive', tone: 'amber', endings: 'zip rar 7z tar gz tgz bz2 xz zst cab', types: /^application\/(zip|gzip|x-7z-compressed|vnd\.rar)$/ },
  book: { icon: 'book-open', tone: 'blue', endings: 'epub mobi azw azw3 fb2' },
  program: { icon: 'app-window', tone: 'blue', endings: 'exe scr com', types: /^application\/(x-msdownload|x-msdos-program)$/ },
  installer: { icon: 'package', tone: 'blue', endings: 'msi msix appx apk deb rpm appimage pkg jar bat cmd ps1 sh' },
  disk: { icon: 'disc-3', tone: 'plain', endings: 'dmg iso img', types: /^application\/x-apple-diskimage$/ },
  page: { icon: 'globe', tone: 'blue', endings: 'html htm xhtml mhtml url webloc', types: /^(text\/html|application\/xhtml\+xml)$/ },
  code: { icon: 'file-code', tone: 'plain', endings: 'js mjs ts css json xml yml yaml py java c cpp h cs php sql ini' },
  letters: { icon: 'type', tone: 'plain', endings: 'ttf otf woff woff2', types: /^font\// },
  mail: { icon: 'mail', tone: 'blue', endings: 'eml msg' },
  date: { icon: 'calendar', tone: 'blue', endings: 'ics' },
  contact: { icon: 'user-round', tone: 'blue', endings: 'vcf' },
  certificate: { icon: 'key-round', tone: 'amber', endings: 'p12 pfx cer crt pem' },
  other: { icon: 'file', tone: 'plain', endings: '', types: /^/ },
}

const byEnding = new Map(Object.entries(KINDS).flatMap(([kind, { endings }]) => endings.split(' ').filter(Boolean).map(ending => [ending, kind])))

/** The letters behind the last dot, small. A name can also be without them. */
export const endingOf = name => /[^.]\.([^.\s]{1,12})$/.exec(name)?.[1].toLowerCase() ?? ''

/** The name counts more than what a website says about the file, because the computer goes by the name as well. */
export const kindOf = (ending, type = '') => byEnding.get(ending) ?? Object.keys(KINDS).find(kind => KINDS[kind].types?.test(type))

export const drawingFor = kind => KINDS[kind]
