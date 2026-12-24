const heard = []
navigator.serviceWorker.addEventListener('message', ({ data, ports: [port] }) => {
  heard.push(data)
  port?.postMessage(`heard ${data.word}`)
})
serve('hidden', {
  here: () => Object.keys(chrome).join(),
  runtime: () => Object.keys(chrome.runtime).sort().join(),
  parse: html => new DOMParser().parseFromString(html, 'text/html').querySelector('p').textContent,
  heard: () => heard,
  // The worker is asleep. This wakes it.
  tellWorker: () => chrome.runtime.sendMessage({ where: 'worker', what: 'starts', how: [] }).then(({ value }) => value),
})
