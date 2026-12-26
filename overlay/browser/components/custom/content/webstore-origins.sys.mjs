/* In Chrome the pages of an extension have the address chrome-extension://<its 32 letters>. Here they have a number instead, another one for every
 * person. Two kinds of servers know an extension only by those letters:
 *   - A website that stands in the panel of an extension, such as the chat of Claude. It names the extension as the only stranger that may have it
 *     in a frame (frame-ancestors), so the engine would show a page of failure in there.
 *   - The server of its maker, which can look at the word `Origin` of a request.
 * So in the first case the rule that would close the frame gives way. Where other websites stand around it too, our address takes the place of
 * Chrome's in that rule. In the second case the letters take the place of the number, only for servers that the extension may reach anyway. They
 * come from the key of its maker (webstore-package.sys.mjs), so no other extension can use them. They say which extension asks, and nothing about
 * the browser: we never say that we are Chrome.
 *
 * What scripts of such a website can see (location.ancestorOrigins, event.origin) only the engine itself can change (patches/webstore-origins.patch). */

import { WebstorePackage } from './webstore-package.sys.mjs'

const { TAINTING_CORS } = Ci.nsILoadInfo
const { TYPE_SUBDOCUMENT } = Ci.nsIContentPolicy

const ASKING = 'http-on-modify-request'
const ANSWERS = ['http-on-examine-response', 'http-on-examine-cached-response', 'http-on-examine-merged-response']
/** The second one stops nothing. The browser only tells the website of what it would have stopped. */
const RULES = ['content-security-policy', 'content-security-policy-report-only']

const inChrome = ({ id }) => `chrome-extension://${WebstorePackage.nameOf(id)}`
const inHere = ({ mozExtensionHostname }) => `moz-extension://${mozExtensionHostname}`

/** The ids of the extensions for which this is done now. */
const served = new Set()

/** The engine asks a server beforehand, or compares its answer with our address, when an extension has no permission for it. Then its own word
 * has to stay, or the request would fail. */
function ask(channel, { tainting, triggeringPrincipal }) {
  const policy = triggeringPrincipal?.addonPolicy
  if (!served.has(policy?.id) || tainting === TAINTING_CORS || !policy.canAccessURI(channel.URI)) return
  let origin
  try {
    origin = channel.getRequestHeader('Origin')
  } catch {
    return
  }
  if (origin === inHere(policy)) channel.setRequestHeader('Origin', inChrome(policy), false)
}

/** The list of those who may have the page in a frame. */
const LIST = /(?<=^|[;,]\s*)frame-ancestors\s[^;,]*/gi
/** Some makers let in all extensions of Chrome. */
const ALL = /(?<=\s)chrome-extension:(?:\/\/\*)?(?=\s|$)/gi

/** A website can read its rules, and tells its server when something breaks them. The number of the extension is another one for every person, so
 * it stands in there only when nothing else helps. With nobody but the extension around the frame (`isAlone`) such a rule stops nothing, and it
 * only becomes one that the engine does not know. The letters stay: by them the engine finds out who may be named (webstore-origins.patch). */
function mendList(all, policy, isAlone) {
  const [name, number] = [inChrome(policy), inHere(policy)]
  const list = all.replace(ALL, name)
  if (!list.includes(name)) return all
  return isAlone ? list.replace(/^frame-ancestors/i, 'x-frame-ancestors') : list.replaceAll(name, number)
}

function answer(channel, { browsingContext, externalContentPolicyType }) {
  if (externalContentPolicyType !== TYPE_SUBDOCUMENT) return
  // The pages around the frame. Whoever names an extension that is not among them changes nothing by it, and does not find out whether it is here.
  const around = []
  for (let one = browsingContext; one; one = one.parent) around.push(one.currentWindowGlobal?.documentPrincipal.addonPolicy ?? null)
  for (const policy of new Set(around.filter(one => served.has(one?.id)))) {
    const isAlone = around.every(one => one === policy)
    for (const name of RULES) {
      let rules
      try {
        rules = channel.getResponseHeader(name)
      } catch {
        continue
      }
      const mended = rules.replace(LIST, list => mendList(list, policy, isAlone))
      if (mended === rules) continue
      channel.setResponseHeader(name, mended, false)
      // This older word counts only where there is no such list, and it cannot name an extension.
      if (isAlone && name === RULES[0]) channel.setResponseHeader('x-frame-options', '', false)
    }
  }
}

const observer = {
  observe(channel, topic) {
    const { loadInfo } = channel.QueryInterface(Ci.nsIHttpChannel)
    if (topic === ASKING) ask(channel, loadInfo)
    else answer(channel, loadInfo)
  },
}
const each = work => [ASKING, ...ANSWERS].forEach(topic => Services.obs[work](observer, topic))

/** Whether an extension can have a website in a frame that knows it, or a server that it talks to. */
const needsIt = ({ externally_connectable: websites, host_permissions: hosts, optional_host_permissions: later, permissions = [], side_panel: panel }) =>
  Boolean(panel || permissions.includes('sidePanel') || hosts?.length || later?.length || websites?.matches?.length)

export const WebstoreOrigins = {
  /** An extension runs from now on. Gives back what ends it. As long as there is none that needs this, no request passes here. */
  serve({ id, manifest }) {
    if (!needsIt(manifest.webstore)) return () => {}
    if (!served.size) each('addObserver')
    served.add(id)
    return () => {
      if (served.delete(id) && !served.size) each('removeObserver')
    }
  },
}
