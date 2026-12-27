// Passwords that want a look: the same one twice, one that anybody would guess, and one of a site from which passwords were stolen. The list of these
// sites comes with the browser: from Adobe it was in October 2013.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

test('somebody sees which ones they are and why, and can say that they know', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const seen = await run(
    `${MADE} const secret = value => ({ value, isSecret: true }), plain = value => ({ value }), long = Date.parse('2012-01-01')
     const one = (title, password, changed = Date.now()) => ({ fields: { Title: plain(title), UserName: plain('maria'), Password: secret(password) }, sites: ['https://' + title.toLowerCase() + (title === 'Adobe' ? '.com' : '.test')], ours: { kind: 'login', login: { changed } } })
     await vault.ask('add', { all: [one('Bank', 'f7#Kq!2mZ@x9Lw'), one('Mail', 'f7#Kq!2mZ@x9Lw'), one('Forum', 'maria1234'), one('Adobe', 'T8&vRp$4nQ^s6Yb', long), one('Fine', 'W3*hJd%7cX!g5Ua')] })
     window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-row') && $('#vault')); const tab = card.querySelector('[data-group="watch"]'); await until(() => tab.dataset.count); const count = tab.dataset.count; await press(tab)
     const why = {}; for (const row of [...card.querySelectorAll('.vault-row')].map(one => one.dataset.id)) { await press(card.querySelector('[data-id="' + row + '"]')); why[card.querySelector('.vault-head h3').textContent] = [...card.querySelectorAll('.vault-watch .set-words span')].map(one => one.textContent) }
     return { count, why }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    count: '4',
    why: {
      Adobe: ['Passwords were stolen from adobe.com (October 2013). Change this one, unless you have done so since.'],
      Bank: ['The same password is here too: Mail. Whoever learns one of them gets in everywhere.'],
      Forum: ['This password is easy to guess.'],
      Mail: ['The same password is here too: Bank. Whoever learns one of them gets in everywhere.'],
    },
  })
  const left = await run(
    `const card = $('#vault'), tab = card.querySelector('[data-group="watch"]'); const open = async name => press([...card.querySelectorAll('.vault-row')].find(row => row.textContent.includes(name))); await open('Forum'); await push('I know', card.querySelector('.vault-watch')); await until(() => tab.dataset.count === '3')
     await open('Adobe'); await push('I know', card.querySelector('.vault-watch')); await until(() => tab.dataset.count === '2')
     await press(card.querySelector('[data-group="all"]')); await open('Bank'); await push('Change', card.querySelector('.vault-head')); const form = await until(() => card.querySelector('.vault-form h3') && card.querySelector('.vault-form')); [...form.querySelectorAll('input')].find(one => one.ariaLabel === 'Password').value = 'B9@tNw&3kE#r7Mz'; await push('Save', form)
     return (await until(() => !tab.checkVisibility())) && tab.hidden`,
  )
  assert.equal(left, true, 'and with other passwords nothing is left')
  await sound()
})

test('one press leads to where the site changes passwords', { skip, timeout: 90_000 }, async t => {
  // This one answers at the address for it, and leads nowhere from there. So its first page is as good as it gets.
  const { home, run, sound, web } = await begin(t, { pages: { '/.well-known/change-password': '<!doctype html><title>Nothing about that</title>' } })
  const seen = await run(
    `${MADE} const secret = value => ({ value, isSecret: true }), plain = value => ({ value })
     await vault.ask('add', { all: [{ fields: { Title: plain('Forum'), UserName: plain('maria'), Password: secret('maria1234') }, sites: [args[2]], ours: { kind: 'login', login: {} } }] })
     window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-row') && $('#vault')); await press(card.querySelector('.vault-row')); const go = await until(() => button('Change it on the page', card)); const count = gBrowser.tabs.length
     await press(go); await until(() => gBrowser.tabs.length > count); await until(() => gBrowser.selectedTab.label === 'Page one'); return { more: gBrowser.tabs.length - count, at: gBrowser.selectedBrowser.currentURI.spec, isOff: go.disabled }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(seen, { more: 1, at: new URL('/', web.url).href, isOff: false })
  await sound()
})
