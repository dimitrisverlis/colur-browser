// Answers websites in every way that Chrome knows, and carries words between them and another extension or a program.
let times = 0
let left = null
let last = null

chrome.runtime.onMessageExternal.addListener((message, sender, answer) => {
  times++
  const { ask, ...rest } = message ?? {}
  if (ask === 'now') answer({ times, left })
  if (ask === 'later') {
    setTimeout(() => answer('later'), 50)
    return true
  }
  if (ask === 'promise') return Promise.resolve('promised')
  if (ask === 'back') answer(rest)
  if (ask === 'who') answer({ ...sender, tab: typeof sender.tab?.id })
  if (ask === 'last') answer(last)
  else last = [message, sender.url, sender.origin, typeof sender.tab?.id]
  if (ask === 'other') return chrome.runtime.sendMessage(rest.id, { ask: 'back', from: 'Talker' }).catch(({ message }) => message)
  if (ask === 'program') return program(rest)
})

chrome.runtime.onConnectExternal.addListener(port => {
  port.onDisconnect.addListener(() => (left = port.name))
  port.onMessage.addListener(word => (word === 'end' ? port.disconnect() : port.postMessage({ heard: word })))
  port.postMessage({ name: port.name, origin: port.sender.origin })
})

/** Starts it, says the words, and tells what came back until it ended. */
function program({ name, words, once }) {
  const { runtime } = chrome
  return new Promise(resolve => {
    if (once) return runtime.sendNativeMessage(name, words[0], said => resolve([said, runtime.lastError?.message]))
    const said = []
    const port = runtime.connectNative(name)
    port.onMessage.addListener(word => said.push(word))
    port.onDisconnect.addListener(() => resolve([said, runtime.lastError?.message]))
    for (const word of words) port.postMessage(word)
  })
}
