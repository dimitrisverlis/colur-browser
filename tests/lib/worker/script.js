// In a web page, in the world of the extension.
const heard = []
chrome.storage.onChanged.addListener((changes, area) => heard.push(`${area} ${Object.keys(changes)}`))
// A press in the page, as on a button that the extension has put there.
addEventListener('click', ({ target }) => target.id === 'open' && chrome.runtime.sendMessage({ where: 'worker', what: 'openPanel', how: [] }), true)

/** How wide a picture is, or "no" when it does not come. */
const width = picture =>
  new Promise(resolve => {
    picture.addEventListener('load', () => resolve(picture.naturalWidth))
    picture.addEventListener('error', () => resolve('no'))
  })
const dot = `chrome-extension://${chrome.runtime.id}/pictures/dot.svg`

serve('script', {
  onWindow: () => [window.chrome === chrome, chrome === browser, chrome.runtime.id].join(),
  toMain() {
    dispatchEvent(new CustomEvent('from-script', { detail: { word: 'hello' } }))
    return document.documentElement.dataset.main
  },
  // Something of its own goes along with an event. The page gets a copy, and whoever else listens here the thing itself.
  handOver() {
    class Thing {
      word = 'hello'
      twice() {
        return this.word + this.word
      }
    }
    const thing = new Thing()
    addEventListener('from-script', ({ detail }) => (detail.answer = [detail === thing, detail.twice()].join()), { once: true })
    dispatchEvent(new CustomEvent('from-script', { detail: thing }))
    return [thing.answer, document.documentElement.dataset.main].join()
  },
  manifest: () => chrome.runtime.getManifest().name,
  // A class built on one that belongs to the page.
  own() {
    class Bell extends EventTarget {
      sound = 'ding'
      ring() {
        this.dispatchEvent(new Ring(this.sound))
      }
    }
    class Ring extends Event {
      constructor(sound) {
        super('ring')
        this.sound = sound
      }
      twice() {
        return this.sound + this.sound
      }
    }
    const heard = []
    const bell = new Bell()
    bell.addEventListener('ring', event => heard.push(event.twice(), event.target === bell, event instanceof Event, document instanceof EventTarget, event instanceof CustomEvent))
    bell.ring()
    return heard.join()
  },
  who() {
    return [this.id === chrome.runtime.id, this.documentLifecycle].join()
  },
  session: () => chrome.storage.session.get('secret'),
  setSession: value => chrome.storage.session.set({ secret: value }),
  heard: () => heard.splice(0).filter(one => one.startsWith('session')),
  background: () => getComputedStyle(document.querySelector('h1')).backgroundImage,
  // With its address here, or as Chrome calls it.
  frame: (isChromes, isAttribute) =>
    new Promise(resolve => {
      const frame = document.createElement('iframe')
      const address = isChromes ? `chrome-extension://${chrome.runtime.id}/inside.html` : chrome.runtime.getURL('inside.html')
      frame.addEventListener('load', () => resolve(frame.src))
      if (isAttribute) frame.setAttribute('src', address)
      else frame.src = address
      document.body.append(frame)
    }),
  picture() {
    const picture = document.createElement('img')
    picture.src = dot
    return width(picture)
  },
  // The page does this itself.
  pictureOfPage() {
    const picture = document.createElement('img')
    const coming = width(picture)
    const script = document.createElement('div')
    script.setAttribute('onclick', `document.images[0].src = '${dot}?page'`)
    document.images[0].replaceWith(picture)
    document.body.append(script)
    script.click()
    return coming
  },
})
