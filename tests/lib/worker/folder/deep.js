// A page in a folder. Whatever it names lies at the top of the package, as in Chrome.
const shown = async (id, wanted) => {
  for (let tries = 0; tries < 60; tries++) {
    if ((await chrome.tabs.get(id)).title === wanted) return wanted
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

serve('deep', {
  // A new page, the same page after a change, and a new window.
  async open() {
    const { id } = await chrome.tabs.create({ url: 'small.html', active: false })
    const titles = [await shown(id, 'Small window')]
    await chrome.tabs.update(id, { url: 'panel.html' })
    titles.push(await shown(id, 'Panel'))
    await chrome.tabs.remove(id)
    const window = await chrome.windows.create({ url: `chrome-extension://${chrome.runtime.id}/small.html`, type: 'popup' })
    titles.push(await shown(window.tabs[0].id, 'Small window'))
    await chrome.windows.remove(window.id)
    return titles
  },
  // A script and a style in a web page, and both for every page that is still to come.
  async send(tabId) {
    const target = { tabId }
    const colour = async () => {
      const func = () => {
        const line = document.body.appendChild(document.createElement('p'))
        line.className = 'named'
        return getComputedStyle(line).color
      }
      return (await chrome.scripting.executeScript({ target, func }))[0].result
    }
    const said = [(await chrome.scripting.executeScript({ target, files: ['named.js'] }))[0].result]
    await chrome.scripting.insertCSS({ target, files: ['named.css'] })
    said.push(await colour())
    await chrome.scripting.removeCSS({ target, files: ['named.css'] })
    said.push(await colour())
    await chrome.scripting.registerContentScripts([{ id: 'named', js: ['named.js'], css: ['named.css'], matches: ['http://127.0.0.1/*'] }])
    const [{ css, js }] = await chrome.scripting.getRegisteredContentScripts()
    await chrome.scripting.unregisterContentScripts()
    return [...said, ...js, ...css]
  },
})
