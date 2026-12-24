// A worker that is a module, with parts of its own.
import '../answer.js'
import word, { twice } from './parts/words.js'

const events = []
for (const type of ['install', 'activate']) addEventListener(type, () => events.push(type))

serve('module', {
  parts: async () => [twice(word), import.meta.url === location.href, (await (await fetch('data.json')).json()).beside].join(),
  events: () => events,
  // The web page stores something, the extension removes some of it: what went wrong, and what is left.
  async remove(tabId, how, types) {
    const inPage = async func => (await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func }))[0].result
    await inPage(async () => {
      document.cookie = 'cookie=1'
      localStorage.item = 1
      await (await caches.open('cache')).put('/', new Response())
    })
    const wrong = await chrome.browsingData.remove(how, types).then(() => 'fine', error => error.message)
    return [wrong, ...(await inPage(async () => [document.cookie, Object.keys(localStorage).join(), (await caches.keys()).join()]))].join(' | ')
  },
})
