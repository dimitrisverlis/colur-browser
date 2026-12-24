// Every place of this extension does what the test asks it to do: serve('panel', { title: () => document.title }).
globalThis.serve = (where, work) =>
  chrome.runtime.onMessage.addListener((message, sender, answer) => {
    if (message?.where !== where) return
    Promise.resolve()
      .then(() => work[message.what].apply(sender, message.how))
      .then(value => answer({ value }), error => answer({ error: error?.message ?? String(error) }))
    return true
  })
