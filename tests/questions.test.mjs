// What a page asks for: where it is asked, that it says what helps to decide, and that the answer arrives.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const PAGE = `<!doctype html><title>Page asks</title><body style="font:17px/1.6 Georgia;margin:60px"><h1>Hello</h1><p>${'Some words to read on this page. '.repeat(30)}</p>
<p><button id="where">Where am I?</button> <button id="camera">Call</button> <button id="screen">Show</button> <button id="news">News</button> <output>nothing yet</output></p>
<form action="/done" method="post"><input name="user" value="maria"><input type="password" name="pass"><button>Sign in</button></form>
<script>
const heard = given => (document.querySelector('output').textContent = String(given?.name ?? given?.code ?? given))
const asks = {
  where: () => navigator.geolocation.getCurrentPosition(heard, heard),
  camera: () => navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(heard, heard),
  screen: () => navigator.mediaDevices.getDisplayMedia({ video: true }).then(heard, heard),
  news: () => Notification.requestPermission().then(heard),
}
for (const [id, ask] of Object.entries(asks)) document.getElementById(id).onclick = ask
</script>`

const HELP = `
  const popup = () => $('#notification-popup')
  /** Where the question stands in the window. */
  const at = () => ({ left: popup().screenX - window.mozInnerScreenX, top: popup().screenY - window.mozInnerScreenY, width: popup().getBoundingClientRect().width, height: popup().getBoundingClientRect().height })
  const asked = async () => { for (let n = 0; n < 60 && popup().state !== 'open'; n++) await wait(50); await wait(200); return popup().state }
  const question = () => popup().querySelector('popupnotification')
  const part = name => question().querySelector('.popup-notification-' + name)
`

for (const place of ['side', 'top']) {
  test(`questions of a page, with the pages at the ${place}`, { timeout: 90_000 }, async t => {
    const browser = await trial(t, {
      pages: { '/asks': PAGE, '/done': '<title>Page done</title>' },
      settings: {
        'sidebar.verticalTabs': place === 'side',
        'media.navigator.streams.fake': true,
        'dom.webnotifications.requireuserinteraction': false,
        'permissions.default.desktop-notification': 0,
        'security.notification_enable_delay': 0,
        'signon.rememberSignons': true,
      },
    })
    const address = `${browser.web.url.replace('127.0.0.1', 'localhost')}asks`

    /** Presses the button on the page that asks, and says no. */
    const ask = (name, button, hint, answer) =>
      t.test(name, async () => {
        await browser.goto(address)
        const spot = JSON.parse(await browser.page(`const r = document.getElementById('${button}').getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2])`))
        const { where, ...seen } = await browser.hands(
          `${HELP}
           const [[x, y], hint] = args, page = box(gBrowser.selectedBrowser)
           await press([page.left + x, page.top + y])
           const state = await asked(); for (let n = 0; n < 40 && !popup().textContent.includes(hint); n++) await wait(50)
           const place = at(), name = box($('#page-name')), bar = box($('#nav-bar'))
           const under = place.top - bar.bottom, aside = place.left + place.width / 2 - (name.left + name.width / 2)
           const seen = { state, under: under > -8 && under < 40, near: Math.abs(aside) < 260, inside: place.left >= 0 && place.left + place.width <= innerWidth, hint: popup().textContent.includes(hint), where: { place, name, bar, says: popup().textContent.trim().slice(0, 300) } }
           part('secondary-button').click()
           await wait(400)
           return { ...seen, gone: popup().state }`,
          spot,
          hint,
        )
        assert.deepEqual(seen, { state: 'open', under: true, near: true, inside: true, hint: true, gone: 'closed' }, JSON.stringify(where))
        assert.equal(await browser.page(`return document.querySelector('output').textContent`), answer)
      })

    await ask('where the person is', 'where', 'for a map, the weather', '1')
    await ask('camera and microphone', 'camera', 'to be seen or heard', 'NotAllowedError')
    await ask('the screen', 'screen', 'also messages that come in', 'NotAllowedError')
    await t.test('where the system has to allow it too, both of that stands there', async () => {
      const says = await browser.hands(`${HELP}
        PopupNotifications.show(gBrowser.selectedBrowser, 'geolocation', 'Where are you?', 'geo-notification-icon', { label: 'Yes', accessKey: 'Y', callback() {} }, null, { hintText: 'The system asks too.' })
        await asked(); const says = part('hint-text').textContent; PopupNotifications.remove(PopupNotifications.getNotification('geolocation')); await wait(300); return says`)
      assert.match(says, /^Say yes only if you need it here, .*\. The system asks too\.$/)
    })
    await t.test('where a window of the system asks which screen, there is nothing to choose before that', async () => {
      // As the engine does it on a Mac since macOS 14 and on Linux with Wayland.
      const seen = await browser.hands(`${HELP}
        const choice = document.getElementById('webRTC-selectWindow-menulist'), lines = document.getElementById('webRTC-selectWindow-menupopup')
        const show = (...sources) => PopupNotifications.show(gBrowser.selectedBrowser, 'webRTC-shareDevices', 'Allow it?', 'webRTC-shareScreen-notification-icon', { label: 'Yes', accessKey: 'Y', callback() {} }, null, { eventCallback(topic) {
          if (topic !== 'showing') return
          lines.replaceChildren(...sources.map(source => Object.assign(document.createXULElement('menuitem'), { label: 'A line', mediaSource: source })))
          choice.selectedItem = lines.firstElementChild
        } })
        const found = []
        for (const sources of [['screen'], [undefined, 'screen']]) { const one = show(...sources); await asked(); found.push([choice.hidden, popup().textContent.includes('you choose right afterwards')]); one.remove(); await wait(400) }
        return found`)
      assert.deepEqual(seen, [[true, true], [false, false]])
    })
    await ask('messages', 'news', 'even when you are not looking', 'denied')
    await t.test('a password to remember', async () => {
      await browser.goto(address)
      const find = async selector => Object.values((await browser.send('WebDriver:FindElement', { using: 'css selector', value: selector })).value)[0]
      await browser.send('WebDriver:ElementSendKeys', { id: await find('[type=password]'), text: 'secret-words' })
      await browser.send('WebDriver:ElementClick', { id: await find('form button') })
      const seen = await browser.hands(
        `${HELP} const state = await asked(), hint = popup().textContent.includes('You always find it in Settings')
         part('primary-button').click()
         // The first one of a new browser needs a key first.
         const kept = async () => (await Services.logins.getAllLogins()).map(login => login.username); for (let n = 0; n < 60 && !(await kept()).length; n++) await wait(50)
         return [state, hint, await kept()]`,
      )
      assert.deepEqual(seen, ['open', true, ['maria']])
    })
    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })
}
