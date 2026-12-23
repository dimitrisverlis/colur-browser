/* What to do with a file that this browser does not show itself. The engine asks that in a window of its own. Here the
 * question lies over the page that the file comes from, like every other one (ask-file.mjs). Without a page it is a window
 * all the same. */

const PAGE = 'chrome://mozapps/content/downloads/unknownContentType.xhtml'

/** Says it in the question itself when the file does not arrive while somebody still thinks about it. */
const watch = question => ({
  QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsIWebProgressListener2']),
  onStatusChange: (progress, request, status) => Components.isSuccessCode(status) || question.mDialog.failed(),
  onStateChange() {},
  onProgressChange() {},
  onProgressChange64() {},
  onLocationChange() {},
  onSecurityChange() {},
  onContentBlockingEvent() {},
  onRefreshAttempted: () => true,
})

/** Over the page that the file comes from, or over the one in front if that is gone. */
function showCard(question) {
  const { gBrowser } = question.mContext.getInterface(Ci.nsIDocShell).browsingContext.topChromeWindow
  const source = BrowsingContext.get(question.mLauncher.browsingContextId)?.top.embedderElement
  const tab = gBrowser.getTabForBrowser(source) ?? gBrowser.selectedTab
  const cards = gBrowser.getTabDialogBox(tab.linkedBrowser)
  const { dialog, closedPromise } = cards.open(PAGE, { features: 'resizable=no' }, { wrappedJSObject: question })
  // The page may go on to its next address meanwhile. The question about its file stays, for as long as the page does.
  const { abort } = dialog
  dialog.abort = () => (tab.closing || !tab.linkedBrowser?.isConnected) && abort.call(dialog)
  closedPromise.then(() => question.mDialog || question.mLauncher.cancel(Cr.NS_BINDING_ABORTED))
}

const factory = {
  QueryInterface: ChromeUtils.generateQI(['nsIFactory']),
  createInstance(kind) {
    const { nsUnknownContentTypeDialog } = ChromeUtils.importESModule('resource://gre/modules/HelperAppDlg.sys.mjs')
    const question = new nsUnknownContentTypeDialog()
    const { reallyShow: showWindow } = question
    question.reallyShow = () => {
      try {
        showCard(question)
      } catch {
        // There is no page, or not even a window any more. The engine knows what to do then.
        showWindow.call(question)
      }
    }
    /** The page of the question calls this as soon as it is there. */
    question.connect = page => {
      question.mDialog = page
      page.dialog = question
      question.mLauncher.setWebProgressListener(watch(question))
      question.initDialog()
    }
    return question.QueryInterface(kind)
  },
}

/** Puts it in the place of the engine's. Nothing is read before the first of these files comes. */
export function askAboutFiles() {
  const parts = Components.manager.QueryInterface(Ci.nsIComponentRegistrar)
  parts.registerFactory(Services.uuid.generateUUID(), 'Question about a file', '@mozilla.org/helperapplauncherdialog;1', factory)
}
