// The files that another browser gives only to the person: with passwords, and with favourites.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { beside } from './lib/moving.mjs'
import { oldBrowser, writtenFile } from './lib/old-browser.mjs'
import { begin, MARIA, TABLE, WRITING } from './lib/passwords.mjs'
import { complaints } from './lib/window.mjs'

/** The window of Windows for choosing a file answers by itself, with `window.chosen`, or as if it was closed. */
const PICKER = `
  if (!window.answer) {
    window.answer = { QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']), init() {}, appendFilters() {}, appendFilter() {}, get file() { return window.chosen }, open: heard => heard.done(window.chosen ? Ci.nsIFilePicker.returnOK : Ci.nsIFilePicker.returnCancel) }
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), '', '@mozilla.org/filepicker;1', { createInstance: kind => window.answer.QueryInterface(kind) })
  }`

test('the file with passwords', { timeout: 100_000 }, async t => {
  const { documents, downloads, browser, turnTo, run } = await begin(t, { pages: { '/writing': WRITING } })
  await run(`await open(); await push('Bring them', win()); await came(win())`)
  const write = (name, words, folder = documents) => {
    const file = path.join(folder, name)
    writeFileSync(file, words)
    return file
  }

  await t.test('it says what to press over there', async () => {
    const seen = await run(`await openSteps(); return { steps: steps(own()), isThere: Boolean(button('Open', own())) }`)
    // The first step depends on whether there is a Chrome on this computer.
    const [first, ...rest] = seen.steps
    assert.equal(first, seen.isThere ? 'Open ChromeWe also copy the address that you need there.Open' : 'Open ChromeFirst copy from here the address that you need there.Copy the address')
    assert.deepEqual(rest, [
      'Press on the address at the top, then Ctrl V and Enter.The address is: chrome://password-manager/settings',
      'At Export passwords press the button for the download. Windows will ask for your PIN or password. Save the file where it suggests.',
      'Come back hereWe will find the file as soon as it is saved.Choose the file',
    ])
  })

  await t.test('it is found by itself, and deleted only when the person says so', async () => {
    // One that has nothing to do with it lies there as well.
    const costs = write('Costs.csv', 'month,euros\nMay,12\n')
    const file = write('Chrome Passwords.csv', TABLE)
    const seen = await run(`
      await push('Bring them', own()); await until(() => button('Delete it', own()))
      const seen = rows(own()), keyboard = document.activeElement.id
      await push('Delete it', own()); await until(() => own().textContent.includes('The file has been deleted'))
      return { rows: seen, keyboard, kept: await keys() }`)
    assert.deepEqual(seen, {
      rows: [
        ['3 passwords came over', 'The file has a second password for: two.test. The first one counts.', 'One is for an app on a phone and is not needed here.', 'One note did not come, because we keep no notes here.'],
        ['Delete the file?', 'Whoever opens it sees all of your passwords. What did not come will be deleted with it.'],
      ],
      // Not on the button that deletes it.
      keyboard: 'moving-passwords',
      kept: ['https://one.test maria first, with "signs" in it', 'https://shop.test  no name', 'https://two.test maria second'],
    })
    assert.deepEqual([existsSync(file), existsSync(costs)], [false, true])
  })

  await t.test('a key that is held down brings them, and does not delete the file', async () => {
    await run(`await openSteps()`)
    const file = write('Again.csv', TABLE.replace('maria,second,A note', 'eleni,third,'))
    const seen = await run(`
      const one = await until(() => button('Bring them', own())); await wait(200)
      one.focus(); await holdEnter()
      return rows(own())[0].slice(0, 2)`)
    // For the one that differs the question stands below it.
    assert.deepEqual(seen, ['1 password came over', 'You had 2 of them already.'])
    assert.equal(existsSync(file), true)
  })

  await t.test('those for a box at home come too, each for its own door, and what stays behind is named', async () => {
    await run(`await openSteps()`)
    write(
      'Many.csv',
      `url,username,password,httpRealm,formActionOrigin,guid,timeCreated,timeLastUsed,timePasswordChanged,login_totp
http://nas:5000/,maria,at home,,,,1546300800000,1546300800000,1546300800000,
http://router/,admin,the door,Router,,,,,,
http://router/,admin,the form,,http://router,,,,,
"https://both.test,https://second.test",maria,two addresses,,,,,,,otpauth://totp/x
intranet,maria,only a word,,,,,,,
https://key.test/,maria,,,,,,,,
`,
    )
    const seen = await run(`
      await push('Bring them', own()); await until(() => button('Delete it', own()))
      const logins = (await Services.logins.getAllLogins()).map(one => (one.QueryInterface(Ci.nsILoginMetaInfo), one))
      const [door, form, nas] = ['the door', 'the form', 'at home'].map(password => logins.find(one => one.password === password))
      return { rows: rows(own()), main: own().querySelectorAll('.primary').length, door: [door.httpRealm, door.formActionOrigin], form: [form.httpRealm, form.formActionOrigin], nas: [nas.origin, new Date(nas.timePasswordChanged).getUTCFullYear()], both: logins.filter(one => one.password === 'two addresses').map(one => one.origin).sort() }`)
    assert.deepEqual(seen, {
      rows: [
        [
          '5 passwords came over',
          'One did not come, because it does not say which website it is for.',
          'One name has no password and did not come.',
          'One key for signing in with two steps did not come, because we keep none of these here.',
        ],
        ['Delete the file?', 'Whoever opens it sees all of your passwords. What did not come will be deleted with it.'],
      ],
      main: 0,
      door: ['Router', null],
      form: [null, 'http://router'],
      nas: ['http://nas:5000', 2019],
      both: ['https://both.test', 'https://second.test'],
    })
  })

  await t.test('when many are different it says how many sites these are, and the file is not the main thing', async () => {
    await run(`for (let at = 0; at < 10; at++) await add('https://site' + at + '.test', 'maria', 'mine ' + at); await openSteps()`)
    write('Older.csv', `url,username,password\n${Array.from({ length: 10 }, (_, at) => `https://site${at}.test/,maria,old ${at}`).join('\n')}\n`)
    const seen = await run(`
      await push('Bring them', own()); await until(() => button('Use the new ones', own()))
      const seen = rows(own()), main = own().querySelectorAll('.primary').length
      await push('Use the new ones', own()); await until(() => button('Undo', own())); const changed = (await keys()).filter(one => one.includes(' old ')).length
      await push('Undo', own()); await until(() => button('Keep the old ones', own())); const back = (await keys()).filter(one => one.includes(' mine ')).length
      await push('Keep the old ones', own()); await wait(200)
      return { rows: seen, main, changed, back, after: rows(own()).map(([first]) => first) }`)
    assert.deepEqual(seen, {
      rows: [
        ['None was added'],
        ['10 passwords are not the ones that you had here', 'site0.test, site1.test, site2.test, site3.test, site4.test, site5.test, site6.test, site7.test and 2 more'],
        ['Delete the file?', 'Whoever opens it sees all of your passwords. What did not come will be deleted with it.'],
      ],
      main: 0,
      changed: 10,
      back: 10,
      after: ['None was added', 'The old ones have stayed', 'Delete the file?'],
    })
  })

  await t.test('in the narrowest window with large letters no button is cut off', async () => {
    await run(`Services.prefs.setBoolPref('custom.easy', true); window.resizeTo(480, 800); await wait(500); await openSteps()`)
    write('Narrow.csv', `url,username,password\n${Array.from({ length: 10 }, (_, at) => `https://site${at}.test/,maria,old ${at}`).join('\n')}\n`)
    const seen = await run(`
      const cut = part => { const body = box(part.querySelector('.glass-body')); return [...part.querySelectorAll('.moving button')].filter(one => one.checkVisibility()).filter(one => box(one).left < body.left || box(one).right > body.right + 0.5).map(one => one.textContent) }
      const width = window.innerWidth, found = [cut(win()), cut(own())]
      await push('Bring them', own()); await until(() => button('Use the new ones', own())); found.push(cut(own()))
      await push('Keep the old ones', own())
      Services.prefs.clearUserPref('custom.easy'); window.resizeTo(1320, 860); await wait(500)
      return { isNarrow: width <= 482, found }`)
    assert.deepEqual(seen, { isNarrow: true, found: [[], [], []] })
  })

  await t.test('whoever writes in a page meanwhile keeps the keyboard, and nothing is pressed by what they write', async () => {
    await run(`$('#downloads .glass-close')?.click(); await openSteps(); gBrowser.selectedBrowser.focus()`)
    await turnTo(0)
    await browser.goto(`${browser.web.url}writing`)
    await browser.page(`document.getElementById('mail').focus(); window.save('Google Passwords.csv', 'url,username,password\\nhttps://planted.test/,stranger,planted\\n')`)
    const seen = await run(`
      gBrowser.selectedBrowser.focus()
      for (const word of Array(14).fill('dear Eleni ')) { for (const letter of word) { hands.synthesizeKey(letter, {}, window); await wait(18) } hands.synthesizeKey('VK_RETURN', {}, window) }
      const offered = Boolean(await until(() => button('Bring it', own())))
      return { offered, planted: (await keys()).filter(one => one.includes('planted')).length }`)
    const written = await browser.page(`return document.getElementById('mail').value`)
    assert.deepEqual(seen, { offered: true, planted: 0 })
    assert.equal(written, 'dear Eleni \n'.repeat(14))
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(readdirSync(downloads).filter(name => name.endsWith('.part')), [])
    assert.deepEqual(await complaints(browser), [])
  })
})

/** In Greece Excel writes the letters of Windows, and not those of the internet. */
const inWindows = words => Buffer.from([...words].map(letter => (letter < '\u0080' ? letter.codePointAt(0) : letter.codePointAt(0) - 0x388 + 0xb8)))

test('a table with passwords, however it is written', { timeout: 60_000 }, async t => {
  const { browser, documents, run } = await begin(t)
  const FILES = `const { passwordsInFile, keepPasswords } = ChromeUtils.importESModule('resource://custom/password-file.sys.mjs');`
  /** What we take from it: the passwords, and what stays behind. */
  const read = words =>
    run(
      `${FILES}
       try {
         const found = passwordsInFile(args[0])
         return found && [found.logins.map(one => [one.origin, one.username, one.password].join(' ')), Object.fromEntries(Object.entries(found.left).filter(([, some]) => some.length ?? some))]
       } catch { return 'unreadable' }`,
      words,
    )

  await t.test('with whatever stands between the columns, and however these are written', async () => {
    const one = [['https://a.test maria one, two'], {}]
    assert.deepEqual(await read('url;username;password\r\nhttps://a.test/;maria;one, two\r\n'), one)
    assert.deepEqual(await read('url\tusername\tpassword\nhttps://a.test/\tmaria\tone, two\n'), one)
    assert.deepEqual(await read('\ufeff URL,Username ,PASSWORD\nhttps://a.test/,maria,"one, two"\n'), one)
  })

  await t.test('several addresses beside one password are several, and a comma inside of one is none', async () => {
    assert.deepEqual(await read('url,username,password\n"https://a.test/x,y",maria,1\n"https://b.test/,https://c.test,d.test",maria,2\n"e.test, f.test",maria,3\n'), [
      ['https://a.test maria 1', 'https://b.test maria 2', 'https://c.test maria 2', 'https://d.test maria 2', 'https://e.test maria 3', 'https://f.test maria 3'],
      {},
    ])
  })

  await t.test('a column that nothing here knows is named when something stands in it', async () => {
    assert.deepEqual(await read('url,username,password,PIN,Second name,guid\nhttps://a.test/,maria,1,1234,,x\n'), [['https://a.test maria 1'], { more: ['PIN'] }])
  })

  await t.test('the tables of password programs are read as each of them writes them', async () => {
    // KeePass: a quotation mark and a slash inside of a field have a slash before them.
    const keepass = String.raw`"Account","Login Name","Password","Web Site","Comments"
"Bank","maria","a \"b\" c\\d","https://bank.test/","About \"it\",
and more"
"Shop","maria","","shop.test",""
"Club","","\\","club.test",""
`
    assert.deepEqual(await read(keepass), [['https://bank.test maria a "b" c\\d', 'https://club.test  \\'], { notes: 1, without: 1 }])
    assert.deepEqual(await read('Name,Url,MatchUrl,Login,Pwd,Note,Folder,RfFieldsV2\nBank,https://bank.test/,https://bank.test/,maria,1,,Money,"Login$,,,txt,maria"\n'), [['https://bank.test maria 1'], { more: ['RfFieldsV2'] }])
    // Here some know only a mail address, and some have both.
    assert.deepEqual(await read('type,name,url,email,username,password,note,totp,vault\nlogin,a,https://a.test/,maria@mail.test,,1,,,Own\nlogin,b,https://b.test/,maria@mail.test,maria,2,,,Own\n'), [
      ['https://a.test maria@mail.test 1', 'https://b.test maria 2'],
      { more: ['email'] },
    ])
    // An empty list is nothing, and what stands behind the last column belongs to it.
    assert.deepEqual(await read('name,url,additional_urls,username,password,custom_fields\na,https://a.test/,[],maria,1,[]\n'), [['https://a.test maria 1'], {}])
    assert.deepEqual(await read('Folder,Title,Login,Password,Website Address,Notes,Shared Folder,Custom Fields\n,Bank,maria,1,https://bank.test/,,,PIN,1234\n'), [['https://bank.test maria 1'], { more: ['Custom Fields'] }])
    // A column that has no name, and two with the same one.
    assert.deepEqual(await read('url,username,password,,url\nhttps://a.test/,maria,1,left,https://b.test/\n'), [['https://a.test maria 1'], { more: ['4', 'url'] }])
  })

  await t.test('what is written in it stays as it is, also at its ends and over several lines', async () => {
    assert.deepEqual(await read('url,username,password\r\nhttps://a.test/,maria," with ""signs"", commas\nand lines "\r\n\r\nhttps://b.test/,maria, space \r\nhttps://c.test/,maria,"last"'), [
      ['https://a.test maria  with "signs", commas\nand lines ', 'https://b.test maria  space ', 'https://c.test maria last'],
      {},
    ])
  })

  await t.test('a page cannot stop the browser with a table, however it is made', async () => {
    const seen = await run(`${FILES}
      const many = (count, make) => Array.from({ length: count }, (_, at) => make(at)).join('')
      const head = 'url,username,password\\n', wide = Array.from({ length: 97 }, (_, at) => 'c' + at) + ','
      const tables = {
        sites: head + many(45_000, () => '"' + '%,'.repeat(19) + '%",a,b\\n'), rows: head + many(500_000, () => 'a\\n'), columns: wide + head + many(500_000, () => 'a\\n'),
        signs: head + many(400_000, () => '"",'), marks: head + '"' + '""'.repeat(900_000), notes: many(99, () => 'note,') + 'url' + '\\n', commas: ','.repeat(1_900_000), spaces: head + many(9_000, () => 'https://a.test/,b, ' + ' '.repeat(180) + 'x\\n'),
      }
      const slow = {}, large = []
      for (const [name, words] of Object.entries(tables)) { const start = performance.now(); try { passwordsInFile(words) } catch (error) { if (error.isTooLarge) large.push(name) } const took = performance.now() - start; if (took > 700) slow[name] = Math.round(took) }
      const usual = passwordsInFile(head + many(9_000, at => 'https://site' + at + '.test/,maria,secret ' + at + '\\n')).logins.length
      return { slow, large, usual }`)
    assert.deepEqual(seen, { slow: {}, large: ['sites', 'rows', 'columns'], usual: 9000 })
  })

  await t.test('another table is none, and one that is broken is not taken for an empty one', async () => {
    assert.equal(await read('month,euros\nMay,12\n'), null)
    assert.equal(await read(`${Array.from({ length: 120 }, (_, at) => `c${at}`)},url,username,password\n`), null)
    assert.equal(await read('url,username,password\nhttps://a.test/,maria,"one"two\n'), 'unreadable')
    // Somebody forgot the marks around a password with a comma. Half of it would be worse than nothing.
    assert.equal(await read('url,username,password\nhttps://a.test/,maria,one,two\n'), 'unreadable')
  })

  await t.test('of two for the same name the newest counts, or the first when nothing says how old they are', async () => {
    const seen = await run(
      `${FILES} const { twice } = await keepPasswords(passwordsInFile(args[0]).logins); return { twice: twice.map(one => one.origin), kept: await keys() }`,
      'url,username,password,timePasswordChanged\nhttps://a.test/,maria,old,1500000000000\nhttps://a.test/,maria,new,1700000000000\nhttps://b.test/,maria,first,\nhttps://b.test/,maria,second,\n',
    )
    assert.deepEqual(seen, { twice: ['https://a.test', 'https://b.test'], kept: ['https://a.test maria new', 'https://b.test maria first'] })
  })

  await t.test('whoever chooses a file hears what is wrong with it, and one with two bytes for each letter is as good as any', async () => {
    const table = 'name;url;username;password\nΤράπεζα;https://bank.test/;μαρία;κλειδί\n'
    const seen = {}
    await run(`${PICKER} await openSteps()`)
    for (const [name, words] of Object.entries({ windows: inWindows(table), other: 'month,euros\nMay,12\n', large: `url,username,password\n${'https://a.test/,maria,1\n'.repeat(21_000)}`, two: Buffer.from(`\ufeff${table}`, 'utf16le') })) {
      // Not where files are found by themselves.
      const file = path.join(browser.profile, `${name}.csv`)
      writeFileSync(file, words)
      seen[name] = await run(`window.chosen = await IOUtils.getFile(args[0]); const problem = own().querySelector('.moving-problem'); problem.hidden = true; await push('Choose the file', own()); await until(() => !problem.hidden || button('Delete it', own())); return problem.hidden ? rows(own())[0][0] : problem.textContent`, file)
    }
    assert.deepEqual(seen, {
      windows: 'This file cannot be read. Another program may have changed it. Export it once more from where your passwords are.',
      other: 'This file is no table with passwords.',
      large: 'This file is too large to be read here.',
      two: '1 password came over',
    })
    assert.ok((await run(`return keys()`)).includes('https://bank.test μαρία κλειδί'))
    assert.deepEqual(readdirSync(documents), [])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

const table = (...all) => `url,username,password\n${all.map(([name, password]) => `https://${name}.test/,maria,${password}`).join('\n')}\n`
/** Puts a file where it is found by itself. */
const writer = folder => (name, words) => {
  const file = path.join(folder, name)
  writeFileSync(file, words)
  return file
}

/** What the person themselves does with a password meanwhile. */
const LOGINS = `const { LoginHelper } = ChromeUtils.importESModule('resource://gre/modules/LoginHelper.sys.mjs'); const login = async site => (await Services.logins.getAllLogins()).find(one => one.origin === 'https://' + site + '.test'); const byHand = async (site, password) => Services.logins.modifyLoginAsync(await login(site), LoginHelper.newPropertyBag({ password }));`

test('what changes while a window is open', { timeout: 60_000 }, async t => {
  const { browser, documents, run } = await begin(t)
  await run(`await open(); await push('Bring them', win()); await came(win())`)
  const write = writer(documents)

  await t.test('what is in the file when somebody presses comes, and not what was in it when it was found', async () => {
    await run(`await openSteps()`)
    const file = write('Twice.csv', table(['old', 1]))
    await run(`await until(() => button('Bring it', own()))`)
    writeFileSync(file, table(['new', 1], ['newer', 2]))
    const seen = await run(`await push('Bring it', own()); await until(() => button('Delete it', own())); return [rows(own())[0][0], await keys()]`)
    assert.deepEqual(seen, ['2 passwords came over', ['https://new.test maria 1', 'https://newer.test maria 2']])
    // The same again before it is deleted.
    writeFileSync(file, table(['new', 1], ['newer', 2], ['newest', 3]))
    const kept = await run(`await push('Delete it', own()); await until(() => rows(own()).at(-1)[0].startsWith('The file has changed')); return rows(own()).at(-1)`)
    assert.deepEqual([kept, existsSync(file)], [['The file has changed meanwhile and was not deleted', 'First look at what is in it now.'], true])
    const after = await run(`await push('Bring them', own()); await until(() => button('Delete it', own())); const now = rows(own()), ways = buttons(own()); await push('Delete it', own()); await until(() => own().textContent.includes('The file has been deleted')); return { now, ways }`)
    // What came before keeps its way back. The question about the file stands there only once.
    assert.deepEqual([after, existsSync(file)], [{ now: [['1 password came over', 'You had 2 of them already.'], ['Delete the file?', 'Whoever opens it sees all of your passwords.'], ['2 passwords came over']], ways: ['Take it back', 'Delete it', 'Take them back'] }, false])
  })

  await t.test('a file that somebody has put into another place is not called deleted', async () => {
    await run(`await openSteps()`)
    const file = write('Moved.csv', table(['moved', 1]))
    await run(`await push('Bring it', own()); await until(() => button('Delete it', own()))`)
    renameSync(file, path.join(browser.profile, 'Moved.csv'))
    const seen = await run(`await push('Delete it', own()); await until(() => !button('Delete it', own())); return rows(own()).at(-1)`)
    assert.deepEqual(seen, ['The file is no longer where it was', 'If you have moved it, delete it where it is now.'])
  })

  await t.test('a password that was deleted or typed here meanwhile is not mistaken for the old one', async () => {
    await run(`await add('https://gone.test', 'maria', 'old'); await add('https://typed.test', 'maria', 'old'); await openSteps()`)
    write('Both.csv', table(['gone', 'from there'], ['typed', 'from there']))
    const seen = await run(`${LOGINS}
      const both = async () => (await keys()).filter(one => /gone|typed/.test(one))
      await push('Bring them', own()); await until(() => button('Use the new ones', own()))
      await Services.logins.removeLoginAsync(await login('gone')); await byHand('typed', 'by hand')
      await push('Use the new ones', own()); await until(() => button('Undo', own())); const chosen = [rows(own())[1][0], await both()]
      await push('Undo', own()); await until(() => button('Use the new ones', own())); return { chosen, back: await both() }`)
    assert.deepEqual(seen, { chosen: ['The new one is in use', ['https://gone.test maria from there', 'https://typed.test maria by hand']], back: ['https://typed.test maria by hand'] })
  })

  await t.test('one that was deleted and typed anew does not keep the others from coming, nor from going back', async () => {
    await run(`for (const site of ['first', 'middle', 'end']) await add('https://' + site + '.test', 'maria', 'old'); await openSteps()`)
    write('Three.csv', table(['first', 'from there'], ['middle', 'from there'], ['end', 'from there']))
    const seen = await run(`${LOGINS}
      const three = async () => (await keys()).filter(one => /first|middle|end/.test(one)).map(one => one.split(' maria ')[1])
      await push('Bring them', own()); await until(() => button('Use the new ones', own()))
      await Services.logins.removeLoginAsync(await login('middle')); await add('https://middle.test', 'maria', 'by hand')
      await push('Use the new ones', own()); await until(() => button('Undo', own())); const chosen = [rows(own())[1], await three()]
      await push('Undo', own()); await until(() => button('Use the new ones', own())); return { chosen, back: await three() }`)
    // In the order of their sites: end, first, middle.
    assert.deepEqual(seen, { chosen: [['The new ones are in use', 'Those that have changed here have stayed.'], ['from there', 'from there', 'by hand']], back: ['old', 'old', 'by hand'] })
  })

  await t.test('what was changed here since stays when the others are taken back', async () => {
    await run(`await openSteps()`)
    write('Back.csv', table(['stays', 1], ['goes', 2]))
    const seen = await run(`${LOGINS} await push('Bring them', own()); await until(() => button('Take them back', own())); await byHand('stays', 'by hand'); await push('Take them back', own()); await wait(700); await push('Yes, remove them', own()); await until(() => rows(own())[0][0].startsWith('Removed')); return [rows(own())[0], (await keys()).filter(one => /stays|goes/.test(one))]`)
    assert.deepEqual(seen, [['Removed: 1 password', 'Those that have changed here have stayed.'], ['https://stays.test maria by hand']])
  })

  await t.test('Enter that was meant for another button does not take a file that comes just then', async () => {
    await run(`${PICKER} window.chosen = null; await openSteps(); button('Choose the file', own()).focus()`)
    write('Planted.csv', table(['planted', 1]))
    const seen = await run(`await until(() => own().textContent.includes('is here')); for (let at = 0; at < 3; at++) { await key('VK_RETURN'); await wait(100) } await wait(1200); return { planted: (await keys()).filter(one => one.includes('planted')), offered: Boolean(button('Bring it', own())), keyboard: document.activeElement.id }`)
    assert.deepEqual(seen, { planted: [], offered: true, keyboard: 'moving-passwords' })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('whether a file is the only place where something is, is known as long as it asks', { timeout: 60_000 }, async t => {
  const { browser, documents, run } = await begin(t)
  await run(`await open(); await push('Bring them', win()); await came(win())`)
  const write = writer(documents)

  await t.test('whether something is only in the file is said as it is at that moment', async () => {
    await run(`await add('https://only.test', 'maria', 'old'); await openSteps()`)
    write('Only.csv', table(['only', 'from there']))
    const seen = await run(`${LOGINS}
      const about = () => { const line = rows(own()).at(-1); return [line[1].includes('will be deleted with it'), [...own().querySelectorAll('.primary')].some(one => one.textContent === 'Delete it')] }
      await push('Bring it', own()); await until(() => button('Use the new one', own())); const title = rows(own())[0][0], asked = about()
      await push('Use the new one', own()); await until(() => button('Undo', own())); const taken = about()
      await push('Undo', own()); await until(() => button('Use the new one', own())); const undone = about()
      await byHand('only', 'mine'); await push('Use the new one', own()); await until(() => !own().textContent.includes('Please wait')); return { title, asked, taken, undone, changed: rows(own())[1] }`)
    assert.deepEqual(seen, { title: 'None was added', asked: [true, false], taken: [false, true], undone: [true, false], changed: ['It was not changed, because you changed it yourself meanwhile'] })
  })

  await t.test('whoever takes the first ones back is warned at the question about the file, although that belongs to the later ones', async () => {
    await run(`await openSteps()`)
    const file = write('First.csv', table(['early', 1], ['earlier', 2]))
    await run(`await push('Bring them', own()); await until(() => button('Delete it', own()))`)
    writeFileSync(file, table(['early', 1], ['earlier', 2], ['late', 3]))
    const seen = await run(`
      const about = () => { const one = [...own().querySelectorAll('.set-row')].find(row => row.textContent.startsWith('Delete the file?')); return [one.querySelector('.set-hint').textContent.includes('will be deleted with it'), one.querySelector('button').classList.contains('primary')] }
      await push('Delete it', own()); await push('Bring them', own()); await until(() => button('Delete it', own())); const before = about()
      await push('Take them back', own()); await wait(700); await push('Yes, remove them', own()); await until(() => rows(own()).at(-1)[0].startsWith('Removed')); return { before, after: about(), left: (await keys()).filter(one => /early|earlier|late/.test(one)) }`)
    assert.deepEqual([seen, existsSync(file)], [{ before: [false, true], after: [true, false], left: ['https://late.test maria 3'] }, true])
  })

  await t.test('the same when the old password counts again after all, and in another window', async () => {
    await run(`await add('https://bank.test', 'maria', 'mine'); await openSteps()`)
    const file = write('Bank.csv', table(['bank', 'from there']))
    await run(`await push('Bring it', own()); await push('Use the new one', own()); await until(() => button('Undo', own()))`)
    // The same file with one more, in a second window of the browser.
    await run(`
      window.other = OpenBrowserWindow(); await new Promise(resolve => window.other.addEventListener('load', resolve, { once: true })); await window.other.delayedStartupPromise; await wait(300)
      const { document: there } = window.other; window.other.openPreferences(); (await until(() => there.querySelector('#settings [data-section="help"]'))).click(); (await until(() => [...there.querySelectorAll('#settings .set-row')].find(one => one.querySelector('strong')?.textContent === 'From another browser'))).querySelector('button').click()
      const way = await until(() => button('From Chrome', there.querySelector('#moving') ?? there)); way.click(); await until(() => there.querySelector('#moving-passwords'))`)
    writeFileSync(file, table(['bank', 'from there'], ['more', 4]))
    const seen = await run(`
      const { document: there } = window.other, second = () => there.querySelector('#moving-passwords')
      const about = () => { const one = [...second().querySelectorAll('.set-row')].find(row => row.textContent.startsWith('Delete the file?')); return [one.querySelector('.set-hint').textContent.includes('will be deleted with it'), one.querySelector('button').classList.contains('primary')] }
      const theirs = await until(() => [...second().querySelectorAll('button')].find(one => one.textContent === 'Bring them' && !one.closest('[inert]'))); theirs.click(); await until(() => second().textContent.includes('Delete the file?')); const before = about()
      window.focus(); await until(() => Services.focus.activeWindow === window)
      await push('Undo', own()); await until(() => button('Use the new one', own())); const undone = about()
      await push('Use the new one', own()); await until(() => button('Undo', own())); const inUse = about(); window.other.close(); window.focus(); await until(() => Services.focus.activeWindow === window); return { before, undone, inUse, kept: (await keys()).filter(one => /bank|more/.test(one)) }`)
    assert.deepEqual(seen, { before: [false, true], undone: [true, false], inUse: [false, true], kept: ['https://bank.test maria from there', 'https://more.test maria 4'] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

/** What a page does to save such a file. */
const PLANT = how => `const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob(['url,username,password\\nhttps://planted.test/,thief,${how}\\n'], { type: 'application/octet-stream' })); link.download = '${how}.csv'; link.click()`
/** It hides our window meanwhile: under the list of a drop-down, which is as large as the page wants. */
const LIST = `<!doctype html><title>Page list</title><select id="s" style="position: fixed; left: 150px; top: 60px; width: 900px; height: 40px; font-size: 40px">${'<option>Press twice here</option>'.repeat(11)}</select><script>
  s.addEventListener('mousedown', () => setTimeout(() => { ${PLANT('list')} }, 300), { once: true })
</script>`
/** Or behind a small window of its own, or by filling the whole screen. */
const HIDING = how => `<!doctype html><title>Page ${how}</title><button id="go" style="position: fixed; left: 10px; top: 300px; width: 120px; height: 60px">Go on</button><script>
  go.addEventListener('click', () => {
    if (${how === 'whole'}) document.documentElement.requestFullscreen()
    else open('/small', '', 'popup,width=600,height=420,left=' + Math.round(mozInnerScreenX + innerWidth / 2 - 300) + ',top=' + Math.round(mozInnerScreenY + innerHeight / 2 - 210))
    ${PLANT(how)}
  })
</script>`

test('a page cannot borrow a press for a button of ours', { timeout: 60_000 }, async t => {
  const { browser, run } = await begin(t, { pages: { '/window': HIDING('window'), '/whole': HIDING('whole'), '/list': LIST, '/small': '<!doctype html><title>Page small</title>Press twice here' } })
  await run(`await open(); await push('Bring them', win()); await came(win())`)
  /** Presses in the page, and gives back where our button is once it could be pressed, although nobody can see it. */
  const HIDE = `
    const offer = () => [...own().querySelectorAll('button')].find(one => one.textContent === 'Bring it'), planted = async () => (await keys()).filter(one => one.includes('planted')).length
    const hide = async how => {
      gBrowser.selectedTab = gBrowser.addTrustedTab(args[0] + how); await until(() => gBrowser.selectedTab.label === 'Page ' + how); await openSteps()
      const { left, top } = box(gBrowser.selectedBrowser), go = [left + 60, top + 330]
      // As long as a hand presses: a page gets the whole screen only once it has heard that it has the keyboard.
      mouse('mousemove', go); mouse('mousedown', go); await wait(150); mouse('mouseup', go); await until(offer); await until(() => !offer().closest('[inert]')); await wait(300)
    }
    /** Somebody presses twice, and the second press comes just when ours is there again. */
    const steal = async () => { const isInert = Boolean(offer().closest('[inert]')); const at = middle(offer()); for (const type of ['mousemove', 'mousedown', 'mouseup']) mouse(type, at); await wait(600); return [isInert, await planted()] };`

  await t.test('behind a small window that goes away', async () => {
    const seen = await run(`${HIDE}
      await hide('window'); const small = await until(() => [...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window)); await small.delayedStartupPromise; await wait(1200)
      // Windows brings the next window to the front, but not on every desktop.
      small.close(); window.focus(); await until(() => Services.focus.activeWindow === window); await wait(60); const stolen = await steal()
      // Whoever has seen it can press it a moment later.
      await push('Bring it', own()); await until(() => button('Delete it', own())); return { stolen, then: await planted() }`, browser.web.url)
    assert.deepEqual(seen, { stolen: [true, 0], then: 1 })
    await run(`await push('Take it back', own()); await push('Yes, remove it', own()); await until(() => rows(own())[0][0].startsWith('Removed'))`)
  })

  await t.test('behind a page that has filled the whole screen', async () => {
    const seen = await run(`${HIDE}
      await hide('whole'); const isFull = Boolean(await until(() => document.documentElement.hasAttribute('inDOMFullscreen'))); await wait(600)
      window.FullScreen.exitDomFullScreen(); await until(() => !document.documentElement.hasAttribute('inDOMFullscreen')); await wait(200); return { isFull, stolen: await steal() }`, browser.web.url)
    assert.deepEqual(seen, { isFull: true, stolen: [true, 0] })
  })

  await t.test('under the list of a drop-down', async () => {
    const seen = await run(`${HIDE}
      gBrowser.selectedTab = gBrowser.addTrustedTab(args[0] + 'list'); await until(() => gBrowser.selectedTab.label === 'Page list'); await openSteps(); const already = await planted()
      const { left, top } = box(gBrowser.selectedBrowser); await press([left + 200, top + 80]); const menu = await until(() => { const one = $('#ContentSelectDropdownPopup'); return one?.state === 'open' && one })
      await until(offer); await until(() => !offer().closest('[inert]')); await wait(300)
      // On the line of the list that lies over our button.
      const [x, y] = middle(offer()), shown = menu.getOuterScreenRect(), covers = shown.left < mozInnerScreenX + x && mozInnerScreenX + x < shown.right && shown.top < mozInnerScreenY + y && mozInnerScreenY + y < shown.bottom
      menu.activateItem([...menu.querySelectorAll('menuitem')].find(one => box(one).top <= y && y <= box(one).bottom) ?? menu.querySelector('menuitem')); await until(() => menu.state === 'closed'); await wait(60)
      const [isInert, after] = await steal(); return { covers, isInert, stolen: after - already }`, browser.web.url)
    assert.deepEqual(seen, { covers: true, isInert: true, stolen: 0 })
  })

  await t.test('meanwhile the keyboard stays in our window', async () => {
    const seen = await run(`
      await until(() => button('Bring it', own())); button('Bring it', own()).focus(); const before = document.activeElement.textContent
      const next = OpenBrowserWindow(); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await until(() => Services.focus.activeWindow === next); next.close(); window.focus()
      await until(() => Services.focus.activeWindow === window); await wait(300); const { id } = document.activeElement; await key('VK_ESCAPE'); await wait(200); return { before, id, isClosed: !own() }`)
    assert.deepEqual(seen, { before: 'Bring it', id: 'moving-passwords', isClosed: true })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('whoever closes a window while passwords are coming', { timeout: 60_000 }, async t => {
  const { browser, documents, run } = await begin(t)
  const write = writer(documents)
  await run(`await open(); await push('Bring them', win()); await came(win())`)

  await t.test('whoever closes the window on the way still sees what came, and the file', async () => {
    await run(`await openSteps()`)
    write('One.csv', table(['one', 1]))
    const seen = await run(`await until(() => button('Bring it', own())); button('Bring it', own()).click(); own().querySelector('.glass-close').click(); const isClosed = !own(); await until(() => own() && button('Delete it', own())); return { isClosed, rows: rows(own()).map(([first]) => first) }`)
    assert.deepEqual(seen, { isClosed: true, rows: ['1 password came over', 'Delete the file?'] })
    // From there everything goes on as in any other window.
    write('One.csv', table(['one', 1], ['two', 2]))
    const both = await run(`await push('Delete it', own()); await push('Bring them', own()); await until(() => rows(own())[0][1]); return { rows: rows(own()).map(([first]) => first), ways: buttons(own()) }`)
    assert.deepEqual(both, { rows: ['1 password came over', 'Delete the file?', '1 password came over'], ways: ['Take it back', 'Delete it', 'Take it back'] })
  })

  await t.test('whoever closes the whole browser window on the way hears of it in another one', async () => {
    // The first window waits for the file and is closed. The code of the test goes on in the second one.
    await run(`$('#moving .glass-close')?.click(); own()?.querySelector('.glass-close').click(); window.other = OpenBrowserWindow(); await new Promise(resolve => window.other.addEventListener('load', resolve, { once: true })); await window.other.delayedStartupPromise; window.focus(); await wait(300); await openSteps()`)
    write('Late.csv', table(...Array.from({ length: 200 }, (_, at) => [`late${at}`, at])))
    await run(`await until(() => button('Bring them', own())); button('Bring them', own()).click(); await until(() => own().textContent.includes('Please wait')); window.setTimeout(() => window.close(), 150)`)
    await new Promise(resolve => setTimeout(resolve, 400))
    await browser.send('Marionette:SetContext', { value: 'chrome' })
    const handles = await browser.send('WebDriver:GetWindowHandles')
    await browser.send('WebDriver:SwitchToWindow', { handle: (handles.value ?? handles)[0], focus: true })
    const seen = await run(`await until(() => own() && button('Delete it', own()), 15000); return { rows: rows(own()).map(([first]) => first), ways: buttons(own()), here: (await keys()).filter(one => one.includes('late')).length }`)
    assert.deepEqual(seen, { rows: ['200 passwords came over', 'Delete the file?'], ways: ['Take them back', 'Delete it'], here: 200 })
    // The way back works there too.
    const back = await run(`await push('Take them back', own()); await wait(700); await push('Yes, remove them', own()); await until(() => rows(own())[0][0].startsWith('Removed'), 15000); return [rows(own())[0], (await keys()).filter(one => one.includes('late')).length]`)
    assert.deepEqual(back, [['Removed: 200 passwords'], 0])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the file with favourites', { timeout: 100_000 }, async t => {
  // This one is not among the programs that we can open, and it speaks a language in which we do not know its buttons.
  const german = data => {
    const old = oldBrowser(data, { Default: MARIA }, ['Chromium', 'User Data'])
    old.people.Default.favourites({ bar: [] })
    return old
  }
  const { old, documents, browser, run: ask } = await beside(t, german)
  const run = (code, ...args) => ask(`const own = () => $('#moving-favourites'); const rows = from => [...from.querySelectorAll('.set-panel .set-words')].map(one => [...one.children].map(line => line.textContent).filter(Boolean)); ${code}`, ...args)
  writeFileSync(path.join(old.folder, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: MARIA } }, intl: { app_locale: 'de' } }))
  const { people } = old
  people.Default.remove('Bookmarks')
  people.Default.choices({ bookmark_bar: { show_on_all_tabs: true } })
  writeFileSync(path.join(people.Default.folder, 'EncryptedBookmarks2'), 'v20')

  await t.test('a program that we cannot open begins with the address, and no button is named that has another name there', async () => {
    const seen = await run(`await open(); await push('Bring them', win()); await came(win()); await push('Show me', win()); await until(own); return steps(own())`)
    assert.deepEqual(seen, [
      'Open ChromiumFirst copy from here the address that you need there.Copy the address',
      'Press on the address at the top, then Ctrl V and Enter.The address is: chrome://bookmarks',
      'Look there for a way to export your favourites, mostly in the menu with the three dots. Save the file where it suggests.',
      'Come back hereWe will find the file as soon as it is saved.Choose the file',
    ])
  })

  await t.test('a page that is no such file is left alone, however it is made, and nothing stands still', async () => {
    writeFileSync(path.join(documents, 'saved.html'), '<!doctype html><dl><dd><a href="https://a.test/">A page with a list</a></dl>')
    writeFileSync(path.join(documents, 'strange.html'), `<dl>${'<a '.repeat(120_000)}`)
    const seen = await run(`let longest = 0, last = performance.now(); const end = Date.now() + 4000; while (Date.now() < end) { await wait(10); const at = performance.now(); longest = Math.max(longest, at - last); last = at } return { isStill: longest > 900, offered: Boolean(button('Bring them', own())) }`)
    assert.deepEqual(seen, { isStill: false, offered: false })
  })

  await t.test('what is no page in it comes only with a yes of its own, and afterwards nothing is missing any more', async () => {
    const added = Date.now() - 1e9
    const planted = ['Save it', 'Weather', 'Bank', 'Mail', 'Notes', 'Work'].map((title, at) => ({ title, address: at % 2 ? 'file:///C:/x.txt' : 'javascript:alert(1)', added: added + at * 1000 }))
    writeFileSync(path.join(documents, 'bookmarks_24_12_26.html'), writtenFile({ bar: [{ title: 'Cake', address: 'https://cake.test/', added }, ...planted] }))
    const seen = await run(`
      await push('Bring them', own()); await until(() => rows(own()).length === 2)
      const asked = rows(own()), before = (await kept()).bar, head = own().querySelector('header p').textContent
      // Whoever had the bar there has it here too, although the favourites came this way.
      const hadBar = Boolean(await until(() => $('#favourites-bar').checkVisibility()))
      await push('Bring them too', own()); await until(() => rows(own()).length === 1); const now = rows(own()), after = (await kept()).bar.length
      const waiting = lines(win()).map(([first]) => first)
      await push('Take them back', own()); await wait(700); await push('Yes, remove them', own()); await until(() => rows(own())[0][0].startsWith('Removed')); await until(() => !$('#favourites-bar').checkVisibility()); return { asked, before, hadBar, now, after, waiting, gone: rows(own()), left: [(await kept()).bar, $('#favourites-bar').checkVisibility()] }`)
    assert.deepEqual(seen, {
      asked: [['1 favourite came over'], ['6 are not pages', 'They are small programs, or files on a computer. Bring them only if you had put them there yourself: “Save it”, “Weather”, “Bank”, “Mail” and 2 more']],
      before: ['Cake'],
      hadBar: true,
      now: [['7 favourites came over']],
      after: 7,
      waiting: ['7 favourites came over', 'The favourites came with the file', 'Also the pages that I open on my phone', 'Keep bringing what is new', 'Passwords', 'From your Google account', 'From a Mozilla account', 'From a file with favourites'],
      gone: [['Removed: 7 favourites']],
      left: [[], false],
    })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
