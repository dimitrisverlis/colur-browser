serve('inside', {
  who() {
    return this.id === chrome.runtime.id
  },
  askWorker: async () => (await chrome.runtime.sendMessage({ where: 'worker', what: 'sender', how: [] })).value,
  async has() {
    const picture = new Image()
    picture.src = `chrome-extension://${chrome.runtime.id}/pictures/dot.svg`
    await picture.decode()
    return [chrome.runtime.getManifest().name, (await chrome.storage.session.get('secret')).secret, picture.naturalWidth, chrome === browser]
  },
})
