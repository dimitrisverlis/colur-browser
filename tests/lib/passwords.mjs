// What the tests about passwords share. The page here hands its file over in the same way as Google's (a hidden frame without
// rights, seen in its script on 2026-12-24).
import { beside } from './moving.mjs'
import { oldBrowser } from './old-browser.mjs'

export const MARIA = { name: 'Person 1', gaia_name: 'Maria P.', user_name: 'maria@mail.test', gaia_id: '1', active_time: Date.now() / 1000 }

export const TABLE = `name,url,username,password,note
one.test,https://one.test/login,maria,"first, with ""signs"" in it",
two.test,https://two.test/,maria,second,A note
two.test,https://two.test/sign-up,maria,second again,
shop.test,https://shop.test/,,no name,
App,android://abcdef==@com.app/,maria,phone,
`

/** What the script in Google's hidden frame does: an address for the file, a press on a link that stands nowhere, and the
 * address is gone a moment later. */
const frameFor = table =>
  `<script>const file = new Blob([${JSON.stringify(table)}], { type: 'text/csv;charset=utf-8' }); const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = 'Google Passwords.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 250)<\/script>`
/** A page that hands this table over whenever somebody presses its button. */
export const exportPage = table => `<!doctype html><title>Page passwords</title><button id="export">Export</button><script>
  document.getElementById('export').addEventListener('click', () => {
    const frame = document.createElement('iframe')
    frame.sandbox = 'allow-scripts allow-downloads'
    frame.hidden = true
    frame.srcdoc = ${JSON.stringify(frameFor(table)).replaceAll('</', '<\\/')}
    document.body.append(frame)
  })
</script>`
/** A page of somebody else that saves a file by itself while a person writes in it. */
export const WRITING = `<!doctype html><title>Page writing</title><textarea id="mail" style="width: 600px; height: 200px"></textarea><script>
  window.save = (name, words) => { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([words], { type: 'application/octet-stream' })); link.download = name; link.click() }
</script>`

const HELP = `
  const { GOOGLE } = ChromeUtils.importESModule('resource://custom/actors/PasswordsParent.sys.mjs')
  const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
  const saved = async () => (await (await Downloads.getList(Downloads.ALL)).getAll()).length
  const keys = async () => (await Services.logins.getAllLogins()).map(one => [one.origin, one.username, one.password].join(' ')).sort()
  const own = () => $('#moving-passwords')
  const rows = from => [...from.querySelectorAll('.set-panel .set-words')].map(one => [...one.children].map(line => line.textContent).filter(Boolean))
  const holdEnter = async () => { const send = more => hands.synthesizeKey('VK_RETURN', more, window); send({ type: 'keydown' }); for (let at = 0; at < 30; at++) { await wait(33); send({ type: 'keydown', repeat: true }) } send({ type: 'keyup' }) }
  const Login = Components.Constructor('@mozilla.org/login-manager/loginInfo;1', Ci.nsILoginInfo, 'init')
  const add = (origin, name, password) => Services.logins.addLoginAsync(new Login(origin, '', null, name, password, '', ''))
  /** A window for passwords that waits for a file. */
  const openSteps = async (name = 'From Chrome') => { $('#downloads .glass-close')?.click(); own()?.querySelector('.glass-close').click(); if (!win()) await open(); await push(name, win()); await until(own) }
`

/** Our window beside a Chrome with Maria in it. The small website of the test takes the place of Google, with /options as its
 * page. */
export async function begin(t, { pages, people = { Default: MARIA } } = {}) {
  const { old, run, browser, ...rest } = await beside(
    t,
    data => {
      const chrome = oldBrowser(data, people)
      chrome.people.Default?.favourites({ bar: [{ title: 'One', address: 'https://one.test/', added: Date.now() - 1e9 }] })
      return chrome
    },
    { pages, settings: { 'browser.download.improvements_to_download_panel': true } },
  )
  const { origin, port } = new URL(browser.web.url)
  /** From now on what happens in a page happens in this one: the first of the list, or the last. */
  const turnTo = async at => {
    await browser.send('Marionette:SetContext', { value: 'content' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles).at(at), focus: false })
  }
  await run(`${HELP} Object.assign(GOOGLE, { origin: args[0], pages: 'http://127.0.0.1/*', start: args[0] + '/options' })`, origin)
  return { ...rest, old, browser, origin, port, turnTo, run: (code, ...args) => run(HELP + code, ...args) }
}
