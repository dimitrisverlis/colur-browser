// Firefox brings its fox, its other figures and its logos along in many corners. We show none of those places, but
// a new version could open one that nobody has thought of. So all of these pictures are empty here.
import sharp from 'sharp'

const PICTURE = /\.(svg|png|gif|webp|jpe?g|avif)$/

/** Whole folders that hold nothing but campaigns and first steps of Mozilla. */
const FOLDERS = ['browser/components/aboutwelcome/assets/', 'browser/components/asrouter/content/assets/', 'browser/extensions/newtab/data/content/assets/']

const NAMES = /(^|[/-])(fox|foxy|kit|firefox-view|window-firefox|avatar-fox|mozilla-(logo|16|vpn))\b|fox-|-fox|kit-(concerned|happy|in-circle)|mozilla-vpn|sidebar\/firefox\.svg|firefoxview\/content\/|splash-logo/

const NOT_THESE = /\/(tests?|docs|storybook)\/|^browser\/(branding|installer)\/|^devtools\//

export const isMascot = file => PICTURE.test(file) && !NOT_THESE.test(file) && (FOLDERS.some(folder => file.startsWith(folder)) || NAMES.test(file))

let dot
/** A picture of the same kind with nothing on it. */
export async function emptyPicture(file) {
  if (file.endsWith('.svg')) return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>\n')
  dot ??= await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()
  return dot
}
