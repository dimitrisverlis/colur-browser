/* What Windows itself draws of our window. Its line gets the colour of --look-edge, so that the window has
 * one line in one colour, which turns grey while another program is in front. */

// The numbers of Windows for "colour of the border" and "colour of the title bar", and for "no colour".
const BORDER = 34
const TITLE_BAR = 35
const NONE = 0xfffffffe

/** Written the way Windows wants it: blue, green, red. */
function edge() {
  const [red, green, blue] = getComputedStyle(document.documentElement).outlineColor.match(/\d+/g).map(Number)
  return (blue << 16) | (green << 8) | red
}

/** Small windows that a page opens get our bar and our buttons too, not a title bar of Windows above them. */
export function drawOwnBar() {
  const { allowedBy } = CustomTitlebar
  CustomTitlebar.allowedBy = (condition, allow) => allowedBy.call(CustomTitlebar, condition, allow || condition === 'non-popup')
  CustomTitlebar.allowedBy('non-popup', true)
}

/** Windows before version 11 does not know these colours and keeps its own line. */
export function followFrame() {
  if (Services.appinfo.OS !== 'WINNT') return
  const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs')
  const library = ctypes.open('dwmapi.dll')
  const set = library.declare('DwmSetWindowAttribute', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t, ctypes.uint32_t.ptr, ctypes.uint32_t)
  const { nativeHandle } = docShell.treeOwner.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIBaseWindow)
  const handle = ctypes.voidptr_t(ctypes.UInt64(nativeHandle))
  const paint = (what, colour) => set(handle, what, ctypes.uint32_t(colour).address(), 4)
  const follow = () => paint(BORDER, edge())

  // Windows would paint its own accent colour behind the glass.
  paint(TITLE_BAR, NONE)
  follow()
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', follow)
  // Another theme has another line (themes.sys.mjs).
  const again = () => setTimeout(follow)
  Services.obs.addObserver(again, 'custom-theme')
  for (const type of ['activate', 'deactivate']) window.addEventListener(type, () => setTimeout(follow))
  window.addEventListener(
    'unload',
    () => {
      Services.obs.removeObserver(again, 'custom-theme')
      library.close()
    },
    { once: true },
  )
}
