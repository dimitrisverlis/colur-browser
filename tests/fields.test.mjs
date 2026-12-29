// What opens at a field of a page: suggestions, the list of a drop-down, the calendar and the clock, colours, and the
// sentence at a field that is wrong. The page has to get what was chosen, and our way of showing it has to be there.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const TOWNS = ['Athens', 'Volos', 'Patras', 'Larissa', 'Corfu', 'Rhodes', 'Chania', 'Kavala', 'Ioannina', 'Trikala', 'Chios', 'Samos', 'Kozani', 'Sparta', 'Édessa']
const STYLE = '<style>form, label { display: grid; gap: 12px } form { width: 320px; margin: 30px } input, select { font: 16px sans-serif; padding: 8px }</style>'
const PAGE = `<!doctype html><title>Page fields</title>${STYLE}<form action="/done">
<input id="town" name="town">
<input id="island" list="islands" autocomplete="off"><datalist id="islands"><option value="Samos"><option value="Naxos"></datalist>
<select id="long">${TOWNS.map(town => `<option>${town}</option>`).join('')}</select>
<select id="few"><option>Volos</option><option>Édessa</option><option>Patras</option></select>
<select id="short" style="background: #7a1022; color: #ffeeee"><option>One</option><option selected>Two</option><option>Three</option></select>
<select id="glass" style="background: rgba(255, 255, 255, 0.1); color: #fff"><option>One</option><option>Two</option></select>
<label>Date of birth <input id="birth" type="date"></label>
<input id="limited" type="date" min="2026-12-24" max="2027-01-20" value="2026-12-29">
<input id="time" type="time">
<input id="both" type="datetime-local">
<input id="colour" type="color" value="#2f6ff0">
<input id="email" type="email" value="maria">
<button id="send">Send</button></form>`
const LOGIN = `<!doctype html><title>Page sign in</title>${STYLE}<form action="/done" method="post"><input id="user" name="user" autocomplete="username"><input id="pass" name="pass" type="password"><button>Sign in</button></form>`
const SIGN_UP = `<!doctype html><title>Page sign up</title>${STYLE}<form action="/done" method="post"><input id="user" name="user" autocomplete="username"><input id="new" type="password" autocomplete="new-password"><input id="again" type="password" autocomplete="new-password"><button>Go</button></form>`

const HELP = `
  const suggestions = $('#PopupAutoComplete')
  const lines = () => suggestions.richlistbox.itemChildren
  // A computer that builds at the same time can be very slow.
  const until = async (is, what) => { const end = Date.now() + 15_000; while (!(await is())) { if (Date.now() > end) throw new Error('It did not happen: ' + what); await wait(50) } }
  const opened = popup => until(() => popup()?.state === 'open', 'a list opens')
  const gone = popup => until(() => popup()?.state === 'closed', 'a list closes')
  const dropDown = () => $('#ContentSelectDropdownPopup')
  const card = () => all('#DateTimePickerPanel, #ColorPickerPanel').find(one => one.state === 'open')
  const inside = () => card()?.querySelector('iframe').contentWindow
  const find = selector => inside()?.document.querySelector(selector)
  const drawn = selector => until(() => find(selector), selector)
  const pressIn = async selector => {
    await drawn(selector)
    for (const type of ['mousemove', 'mousedown', 'mouseup']) hands.synthesizeMouseAtPoint(...middle(find(selector)), { type }, inside())
    await wait(80)
  }
  const keyIn = async (name, more = {}) => { hands.synthesizeKey(name, more, inside()); await wait(60) }
  /** Moves the mouse over a line of the suggestions, without pressing it. */
  const point = async line => { const [left, top] = middle(line); for (const by of [0, 9]) { mouse('mousemove', [left + by, top]); await wait(60) } }
  const day = (year, month, date) => '[data-day="' + Date.UTC(year, month - 1, date) + '"]'
  const head = () => find('#head').textContent
`

test('what opens at the fields of a page', { timeout: 110_000 }, async t => {
  const browser = await trial(t, {
    pages: { '/fields': PAGE, '/login': LOGIN, '/sign-up': SIGN_UP, '/done': '<title>Page done</title>' },
    settings: { 'signon.autofillForms': false },
  })
  const { web, page } = browser
  await browser.send('WebDriver:SetTimeouts', { script: 60_000 })
  const hands = (code, ...args) => browser.hands(HELP + code, ...args)
  const value = id => page(`return document.getElementById('${id}').value`)
  /** Presses a field where its button is, or in its middle. The page may be shown larger than it is. */
  const press = async (id, share = 0.5, times = 1) => {
    const at = JSON.parse(await page(`const field = document.getElementById('${id}'); field.scrollIntoView({ block: 'center' }); const r = field.getBoundingClientRect(); return JSON.stringify([r.left + r.width * ${share}, r.top + r.height / 2, devicePixelRatio])`))
    await hands(
      `const [[left, top, scale], times] = args, zoom = scale / devicePixelRatio, place = box(gBrowser.selectedBrowser), at = [place.left + left * zoom, place.top + top * zoom]
       mouse('mousemove', at)
       for (let clickCount = 1; clickCount <= times; clickCount++) for (const type of ['mousedown', 'mouseup']) mouse(type, at, { clickCount })
       await wait(260)`,
      at,
      times,
    )
  }
  const pressButton = (id, times) => press(id, 0.945, times)
  const visit = path => browser.goto(web.url + path)

  await visit('fields')

  await t.test('what was typed before is suggested, and can be forgotten and brought back', async () => {
    await hands(`const { FormHistory } = ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs'); await FormHistory.update(['Corfu', 'Thessaloniki', 'Thebes'].map(value => ({ op: 'add', fieldname: 'town', value })))`)
    await press('town')
    const seen = await hands(`
      const memory = async () => (await ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs').FormHistory.search(['value'], { fieldname: 'town' })).map(({ value }) => value).sort()
      await type('the'); await opened(() => suggestions)
      const row = () => lines().find(line => line.textContent === 'Thebes')
      const before = [suggestions.querySelector('.field-heading').textContent, row().querySelector('b').textContent, lines().length]
      row().querySelector('button').click(); await until(() => !row(), 'the line goes'); await until(async () => (await memory()).length < 3, 'it is forgotten')
      const forgotten = await memory()
      $('#toast .glass-button').click(); await wait(300)
      return [before, suggestions.state, forgotten, await memory()]`)
    assert.deepEqual(seen, [['What you typed before', 'The', 2], 'open', ['Corfu', 'Thessaloniki'], ['Corfu', 'Thebes', 'Thessaloniki']])
    // The next line took the place of the one that went.
    await hands(`await key('KEY_Enter'); await gone(() => suggestions)`)
    assert.equal(await value('town'), 'Thessaloniki')
  })

  await t.test('what was typed before is found without its accents', async () => {
    await page(`document.getElementById('town').value = ''`)
    await press('town')
    const seen = await hands(`
      const { FormHistory } = ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs'); await FormHistory.update({ op: 'add', fieldname: 'town', value: 'Édessa' })
      await type('edes'); await opened(() => suggestions); await until(() => lines()[0].querySelector('b'), 'the letters stand out')
      const seen = [lines().length, lines()[0].textContent, lines()[0].querySelector('b').textContent]; await key('KEY_Escape'); return seen`)
    assert.deepEqual(seen, [1, 'Édessa', 'Édes'])
  })

  await t.test('a line under the mouse is only taken by a press, not by a key that was meant for the field', async () => {
    await page(`document.getElementById('town').value = ''`)
    await press('town')
    assert.equal(await hands(`await type('c'); await opened(() => suggestions); await point(lines()[0]); const at = suggestions.selectedIndex; await key('KEY_Tab'); await gone(() => suggestions); return at`), 0)
    assert.equal(await value('town'), 'c')
  })

  await t.test('what the page suggests shows which letters were typed', async () => {
    await press('island')
    const seen = await hands(`await type('sa'); await opened(() => suggestions); await until(() => lines()[0].querySelector('b'), 'the letters stand out'); const seen = [lines().length, lines()[0].querySelector('b').textContent]; await key('KEY_Escape'); return seen`)
    assert.deepEqual(seen, [1, 'Sa'])
  })

  await t.test('a long list is searched by typing, whatever the accents, and the page gets the choice', async () => {
    await press('long')
    const seen = await hands(`
      await opened(dropDown); await type('ede')
      const left = [...dropDown().children].filter(line => !line.hidden).map(line => line.label)
      await key('KEY_Enter'); await gone(dropDown); return left`)
    assert.deepEqual(seen, ['Édessa'])
    assert.equal(await value('long'), 'Édessa')
    await press('few')
    await hands(`await opened(dropDown); await type('ede'); await key('KEY_Enter'); await gone(dropDown)`)
    assert.equal(await value('few'), 'Édessa')
  })

  await t.test('a list that a page has coloured keeps its colours', async () => {
    await press('short')
    const seen = await hands(`
      await opened(dropDown)
      const { color } = getComputedStyle(dropDown().children[0]), behind = getComputedStyle(dropDown().scrollBox).backgroundImage
      dropDown().activateItem(dropDown().children[2]); await gone(dropDown)
      return [color, behind.includes('rgb(122, 16, 34)')]`)
    assert.deepEqual(seen, ['rgb(255, 238, 238)', true])
    assert.equal(await value('short'), 'Three')
  })

  await t.test('white letters that a page meant for something dark do not stand on a white list', async () => {
    await press('glass')
    assert.equal(await hands(`await opened(dropDown); const { colorScheme } = getComputedStyle(dropDown()); await key('KEY_Escape'); await gone(dropDown); return colorScheme`), 'dark')
  })

  await t.test('a day of birth long ago is four presses away', async () => {
    await pressButton('birth')
    const seen = await hands(`
      await opened(card); await drawn('#decades')
      const tile = words => { const one = [...inside().document.querySelectorAll('.tile')].find(tile => tile.textContent.startsWith(words)); one.id = 'wanted'; return '#wanted' }
      for (const words of ['1950', '1951', 'March']) await pressIn(tile(words))
      hands.synthesizeMouseAtPoint(...middle(find(day(1951, 3, 14))), { type: 'mousemove' }, inside()); await wait(80)
      const said = head()
      await pressIn(day(1951, 3, 15)); await until(() => !card(), 'the calendar closes')
      return said`)
    assert.match(seen, /^Wednesday, March 14, 1951\d+ years old$/)
    assert.equal(await value('birth'), '1951-03-15')
  })

  await t.test('the calendar only gives days that the page takes, and works with the keyboard', async () => {
    await pressButton('limited')
    const seen = await hands(`
      await opened(card); await drawn(day(2026, 12, 29))
      const lit = find('[aria-selected="true"]').textContent
      await pressIn(day(2026, 12, 23)); const stays = Boolean(card())
      for (const name of ['KEY_ArrowRight', 'KEY_ArrowRight', 'KEY_ArrowRight', 'KEY_PageDown']) await keyIn(name)
      await keyIn('KEY_Home', { ctrlKey: true })
      const at = inside().document.activeElement.getAttribute('aria-label')
      await keyIn('KEY_Enter'); await until(() => !card(), 'the calendar closes')
      return [lit, stays, at]`)
    assert.deepEqual(seen, ['29', true, 'Friday, January 1, 2027'])
    assert.equal(await value('limited'), '2027-01-01')
    await pressButton('limited')
    await hands(`await opened(card); await drawn('footer .button'); find('footer .button:last-child').click(); await until(() => !card(), 'the calendar closes')`)
    assert.equal(await value('limited'), '')
    // Many people press everything twice. The second press must not close it again.
    await pressButton('limited', 2)
    await hands(`await wait(500); await opened(card); card().hidePopup(); await until(() => !card(), 'the calendar closes')`)
  })

  await t.test('the calendar grows with the page, and all of it is there on a small screen too', async () => {
    const calendar = async () => {
      await pressButton('limited')
      return hands(`
        await opened(card); await drawn('#days')
        const { width } = box(card().querySelector('iframe')), isWhole = find('footer').getBoundingClientRect().bottom < inside().innerHeight
        const seen = [Math.round(width), isWhole, card().hasAttribute('beside')]
        card().hidePopup(); await until(() => !card(), 'the calendar closes'); return seen`)
    }
    const [usual, ...rest] = await calendar()
    assert.deepEqual(rest, [true, false])
    await hands(`FullZoom.setZoom(1.5, gBrowser.selectedBrowser); await wait(400)`)
    assert.equal((await calendar())[0], usual * 1.5)
    await hands(`FullZoom.setZoom(1, gBrowser.selectedBrowser); await wait(400)`)

    // So little room is left on many laptops. There it stands beside the field.
    await hands(`Services.prefs.setCharPref('layout.css.devPixelsPerPx', String((devicePixelRatio * screen.availHeight) / 620)); await wait(600)`)
    try {
      assert.deepEqual(await calendar(), [usual, true, true])
    } finally {
      await hands(`Services.prefs.clearUserPref('layout.css.devPixelsPerPx'); await wait(600)`)
    }
  })

  await t.test('the clock takes a time by pressing and by typing', async () => {
    await pressButton('time')
    const said = await hands(`await opened(card); await pressIn('[data-hour="15"]'); await pressIn('[data-minute="30"]'); await pressIn('[data-step="1"]'); const said = head(); await pressIn('.primary'); await until(() => !card(), 'the clock closes'); return said`)
    assert.equal(said, '3:31 PMin the afternoon')
    assert.equal(await value('time'), '15:31')
    await pressButton('time')
    await hands(`await opened(card); await drawn('#hours'); for (const digit of '0845') await keyIn(digit); await keyIn('KEY_Enter'); await until(() => !card(), 'the clock closes')`)
    assert.equal(await value('time'), '08:45')
  })

  await t.test('a day and a time come one after the other', async () => {
    await pressButton('both')
    await hands(`await opened(card); await drawn('#days'); await keyIn('KEY_Enter'); await pressIn('[data-hour="9"]'); await pressIn('[data-minute="5"]'); await pressIn('.primary'); await until(() => !card(), 'the clock closes')`)
    assert.match(await value('both'), /^\d{4}-\d\d-\d\dT09:05$/)
  })

  await t.test('a colour is there at once, and Escape brings the old one back', async () => {
    await press('colour')
    const name = await hands(`await opened(card); await pressIn('[data-hex="1e9e4a"]'); return find('#head strong').textContent`)
    assert.deepEqual([name, await value('colour')], ['Green', '#1e9e4a'])
    await hands(`await keyIn('KEY_Escape'); await until(() => !card(), 'the colours close')`)
    assert.equal(await value('colour'), '#2f6ff0')
  })

  await t.test('a wrong field says in plain words what is needed', async () => {
    await press('send')
    assert.match(await hands(`await opened(() => $('#invalid-form-popup')); return $('#invalid-form-popup').textContent`), /^This does not look like an email address/)
  })

  await t.test('no list opens at a sign-in page of which nothing is known', async () => {
    await visit('login')
    await press('user')
    await press('user')
    assert.equal(await hands(`await wait(400); return suggestions.state`), 'closed')
  })

  await t.test('a saved name brings its password, and the last line leads to all of them', async () => {
    await hands(
      `const site = args[0].slice(0, -1), Login = Components.Constructor('@mozilla.org/login-manager/loginInfo;1', Ci.nsILoginInfo, 'init')
       for (const [name, password] of [['maria', 'secret-one'], ['giorgos', 'secret-two']]) await Services.logins.addLoginAsync(new Login(site, site, null, name, password, 'user', 'pass'))`,
      web.url,
    )
    await visit('login')
    await press('user')
    const seen = await hands(`
      await opened(() => suggestions)
      const seen = [suggestions.querySelector('.field-heading').textContent, ...lines().map(line => line.textContent)]
      await press(lines()[1]); await gone(() => suggestions); await wait(200); return seen`)
    assert.deepEqual(seen, ['One press fills in the password too', 'giorgos', 'maria', 'All your passwords'])
    assert.deepEqual([await value('user'), await value('pass')], ['maria', 'secret-one'])

    await visit('login')
    await press('user')
    assert.equal(await hands(`await opened(() => suggestions); await press(lines().at(-1)); await until(() => $('.set-nav [aria-selected="true"]'), 'the settings open'); const { section } = $('.set-nav [aria-selected="true"]').dataset; $('#settings .glass-close').click(); return section`), 'passwords')
  })

  await t.test('a new password is filled in twice, and nobody has to remember it', async () => {
    await visit('sign-up')
    await press('new')
    const seen = await hands(`
      await opened(() => suggestions)
      const line = lines().find(line => line.querySelector('code')), password = line.querySelector('code').textContent
      const said = line.textContent.includes('You do not have to remember it')
      await press(line); await gone(() => suggestions); await wait(300); return [said, password]`)
    assert.deepEqual(seen, [true, await value('new')])
    assert.equal(await value('again'), seen[1])
  })

  await t.test('the question whether to keep a password offers the names that are known', async () => {
    await visit('login')
    await press('user')
    await hands(`await type('eleni'); await key('KEY_Escape')`)
    await press('pass')
    await hands(`await type('secret-three'); await key('KEY_Enter')`)
    const seen = await hands(`
      const name = () => $('#password-notification-username')
      await until(() => name()?.checkVisibility() && name().showDropmarker, 'the question')
      await press(name().dropmarkerEl); await opened(() => suggestions)
      const seen = [...suggestions.querySelectorAll('.field-heading, .field-title')].map(one => one.textContent)
      await press(lines().find(line => line.textContent === 'giorgos')); await gone(() => suggestions)
      return [seen, name().value]`)
    assert.deepEqual(seen, [['What you typed on this page', 'eleni', 'The names you have saved', 'maria', 'giorgos'], 'giorgos'])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
