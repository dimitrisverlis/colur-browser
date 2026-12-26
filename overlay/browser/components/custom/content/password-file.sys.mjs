/* Passwords from a table that another browser, a password program or Google's page has written. They stay in memory on
 * their way, and go nowhere but among the passwords here. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
})

/** What the columns are called: by Chrome and its relatives, by Firefox, by Safari, and by the programs that many people keep
 * their passwords in. When a table has several of one kind, the first of these names that holds something counts. */
const COLUMNS = {
  address: ['url', 'login_uri', 'website', 'web site', 'website address'],
  username: ['username', 'login_username', 'login name', 'login', 'email'],
  password: ['password', 'login_password', 'pwd'],
  // Nothing here has a place for these two. The person hears that they stayed in the file.
  note: ['note', 'notes', 'extra', 'fields', 'comments'],
  code: ['totp', 'login_totp', 'otpauth', 'otpsecret', 'otpurl'],
  // Only Firefox writes these. The first two say at which door of a site a password is asked for, and where it may be sent.
  httpRealm: ['httprealm'],
  formActionOrigin: ['formactionorigin'],
  timeCreated: ['timecreated'],
  timeLastUsed: ['timelastused'],
  timePasswordChanged: ['timepasswordchanged'],
}
/** What nobody misses when it stays behind. Every other column is named to the person. */
const HARMLESS = ['name', 'title', 'guid', 'folder', 'group', 'grouping', 'category', 'type', 'favorite', 'favourite', 'fav', 'archived', 'reprompt', 'icon', 'tags', 'vault', 'created', 'last modified', 'createtime', 'modifytime', 'matchurl']

/** No program writes more than this. A page can save a table that would take minutes otherwise, and it is read before anybody
 * has agreed to it. `letters` are those of the first line, and of one field with addresses. */
const MOST = { rows: 20_000, columns: 100, addresses: 30_000, inOneField: 20, letters: 5000 }
const tooLarge = () => Object.assign(new Error('More passwords than anybody has'), { isTooLarge: true })

const WEB = /^https?:$/
/** What a phone keeps for a program of its own. */
const APP = /^(android|androidapp|ios|iosapp):/i

/** Some programs write several addresses beside one password. Each may have its beginning or not. A comma can also stand in the
 * middle of an address, but not in the name of a site. */
function addressesOf(written) {
  const all = written.slice(0, MOST.letters).split(written.includes('://') ? /,(?=\s*[a-z][\w+.-]*:\/\/)/i : ',')
  return all
    .flatMap(one => (/^\s*https?:\/\/[^/?#]*,/i.test(one) ? one.split(',') : one))
    .slice(0, MOST.inOneField)
    .map(one => one.trim())
    .filter(Boolean)
}

/** The site that a password belongs to, or null when it is no website. */
function siteOf(written) {
  for (const address of [written, `https://${written}`]) {
    try {
      const { protocol, host } = new URL(address)
      if (host && !WEB.test(protocol)) return null
      // A box at home or a page at work has a name without a dot. Without the beginning it could be just any word.
      if (host && (address === written || host.includes('.') || host.startsWith('localhost'))) return lazy.LoginHelper.getLoginOrigin(address)
    } catch {
      // Perhaps it only says whose site it is, without the beginning.
    }
  }
  return null
}

const timeOf = written => (Number(written) > 0 ? Number(written) : undefined)
const keyOf = ({ origin, httpRealm, username }) => [origin, httpRealm ?? '', username].join('\n')

/* ---- The table */

/** Its rows, one after the other, each as a list of fields. A field that holds the separator, a quotation mark or a new line
 * stands between two such marks, and one inside of it is written twice, or after a slash. When the marks do not fit together it
 * throws: then nobody knows where one password ends and the next one begins. */
function* rowsOf(words, separator, { hasSlashes = false } = {}) {
  const ends = new RegExp(`[${separator}\\r\\n]|$`, 'g')
  const marks = hasSlashes ? /\\.|""|"/gs : /""|"/g
  let row = []
  // What stands behind the last column that a table can have is not even looked at.
  const add = field => row.length <= MOST.columns && row.push(field)
  for (let at = 0; at < words.length; ) {
    if (words[at] === '"') {
      marks.lastIndex = at + 1
      let mark
      do mark = marks.exec(words)
      while (mark && mark[0] !== '"')
      if (!mark) throw new Error('A field without an end')
      const field = words.slice(at + 1, mark.index)
      add(hasSlashes ? field.replace(/\\(["\\])|""/g, (_, sign) => sign ?? '"') : field.replaceAll('""', '"'))
      at = mark.index + 1
      if (at < words.length && ![separator, '\r', '\n'].includes(words[at])) throw new Error('Words behind a quotation mark')
    } else {
      ends.lastIndex = at
      const { index } = ends.exec(words)
      add(words.slice(at, index))
      at = index
    }
    if (words[at] === separator) {
      at++
      if (at < words.length) continue
      add('')
    }
    if (row.length > 1 || row[0]) yield row
    row = []
    while (words[at] === '\r' || words[at] === '\n') at++
  }
}

/** The names of the columns, in small letters too, and the rows below them. Between the columns stands a comma, or what Excel
 * writes in countries where the comma belongs to the numbers. */
function tableIn(words) {
  const table = words.replace(/^[\ufeff\r\n]+/, '')
  const [first] = /^.*/.exec(table.slice(0, MOST.letters))
  const [separator] = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)
  const names = [...rowsOf(first, separator)].flat().map(name => name.trim())
  const plain = names.map(name => name.toLowerCase())
  // In the table of KeePass a quotation mark or a slash inside of a field has a slash before it, and an account is only a title.
  const isKeePass = plain.includes('login name') && plain.includes('web site')
  const rows = rowsOf(table, separator, { hasSlashes: isKeePass })
  rows.next()
  return { names, plain, rows, harmless: isKeePass ? [...HARMLESS, 'account'] : HARMLESS }
}

/** Some programs write a list with nothing in it. */
const isNothing = field => ['', '[]', '{}'].includes((field ?? '').trim())

/** The passwords in these words: { logins, left }, or null when it is some other table. One that cannot be read throws, and so
 * does one that is larger than any that a program writes (`isTooLarge`). `left` counts what stays behind in it: passwords for
 * `apps` on a phone and for something `strange` that is no website, `notes`, `codes` for a second step, and entries `without`
 * any password. `more` has the names of the columns in which something else stands. */
export function passwordsInFile(words) {
  const { names, plain, rows, harmless } = tableIn(words)
  const columns = Object.fromEntries(Object.entries(COLUMNS).map(([kind, all]) => [kind, all.flatMap(one => plain.flatMap((name, at) => (name === one ? at : [])))]))
  if (names.length > MOST.columns || !['address', 'username', 'password'].every(kind => columns[kind].length)) return null

  const known = new Set([...Object.values(COLUMNS).flat(), ...harmless])
  const unknown = plain.flatMap((name, at) => (known.has(name) ? [] : at))
  /** The columns in which something stands that does not come. */
  const unused = new Set()
  const last = names.length - 1
  /** Some programs write more fields than names, when the last column holds a list. In front of any other one a comma was
   * forgotten between quotation marks, and then a password could be cut in two. */
  const isOpenEnd = unknown.includes(last) || columns.note.includes(last)

  const left = { apps: 0, strange: 0, notes: 0, codes: 0, without: 0, more: [] }
  /** The same row can stand there twice. */
  const logins = new Map()
  let count = 0
  let addresses = 0
  for (const row of rows) {
    if (++count > MOST.rows) throw tooLarge()
    if (row.length > names.length && row.slice(names.length).some(field => field.trim())) {
      if (!isOpenEnd) throw new Error('A row that is longer than the table')
      unused.add(last)
    }
    const get = kind => {
      const [first, ...others] = columns[kind].filter(at => row[at])
      for (const at of others) if (row[at].trim() !== row[first].trim()) unused.add(at)
      return row[first] ?? ''
    }
    for (const at of unknown) if (!isNothing(row[at])) unused.add(at)
    if (!isNothing(get('note'))) left.notes++
    if (!isNothing(get('code'))) left.codes++
    const username = get('username')
    const password = get('password')
    if (!password) {
      if (username) left.without++
      continue
    }
    const all = addressesOf(get('address'))
    addresses += all.length
    if (addresses > MOST.addresses) throw tooLarge()
    const sites = new Set(all.map(siteOf).filter(Boolean))
    if (!sites.size) left[all.some(address => APP.test(address)) ? 'apps' : 'strange']++
    for (const origin of sites) {
      const login = {
        origin,
        username,
        password,
        httpRealm: get('httpRealm') || null,
        formActionOrigin: get('formActionOrigin'),
        timeCreated: timeOf(get('timeCreated')),
        timeLastUsed: timeOf(get('timeLastUsed')),
        timePasswordChanged: timeOf(get('timePasswordChanged')),
      }
      logins.set(`${keyOf(login)}\n${login.password}`, login)
    }
  }
  // A column without a name is told by its number.
  left.more = [...new Set([...unused].sort((a, b) => a - b).map(at => names[at] || String(at + 1)))]
  return { logins: [...logins.values()], left }
}

/* ---- The same table for whoever has a locked file (vault.sys.mjs). There is room for all of it there. */

const MORE_COLUMNS = {
  title: ['title', 'name', 'account'],
  folder: ['folder', 'group', 'grouping', 'category', 'tags', 'vault'],
  holder: ['cardholdername'],
  number: ['cardnumber'],
  expiry: ['expirydate'],
  cvv: ['cvc', 'cvv'],
}
/** What LastPass writes in the place of an address when it is only a note. */
const ONLY_NOTE = 'http://sn'

const hostOf = address => URL.parse(address.includes('://') ? address : `https://${address}`)?.hostname.replace(/^www\./, '') || address

/** Everything in it as things for the locked file (Coming in keys/src/vault.rs): { from, things, aside, left }, or null when it is some other
 * table. It throws like passwordsInFile. A column that nobody here knows becomes a field with its name. */
export function thingsInTable(words) {
  const { names, plain, rows } = tableIn(words)
  const all = { ...COLUMNS, ...MORE_COLUMNS }
  const columns = Object.fromEntries(Object.entries(all).map(([kind, some]) => [kind, some.flatMap(one => plain.flatMap((name, at) => (name === one ? at : [])))]))
  if (names.length > MOST.columns || !columns.password.length || !(columns.address.length || columns.title.length)) return null
  const known = new Set([...Object.values(all).flat(), ...HARMLESS])
  const others = plain.flatMap((name, at) => (known.has(name) ? [] : at))
  const last = names.length - 1
  const isOpenEnd = others.includes(last) || columns.note.includes(last)
  const things = []
  let without = 0
  for (const row of rows) {
    if (things.length >= MOST.rows) throw tooLarge()
    const longer = row.slice(names.length).filter(field => field.trim())
    if (longer.length && !isOpenEnd) throw new Error('A row that is longer than the table')
    /** Whatever has no place of its own keeps the name of its column. */
    const more = others.flatMap(at => (isNothing(row[at]) ? [] : [[names[at] || String(at + 1), row[at], true]]))
    for (const field of longer) more.push([names[last] || String(last + 1), field, true])
    /** The first of these columns that holds something. */
    const take = (kind, isSecret = false) => {
      const [first, ...next] = columns[kind].filter(at => !isNothing(row[at]))
      for (const at of next) if (row[at].trim() !== row[first].trim()) more.push([names[at], row[at], isSecret])
      return row[first] ?? ''
    }
    const [note, code, number, title] = [take('note'), take('code', true), take('number', true), take('title').trim()]
    const [username, password, holder, folder] = [take('username').trim(), take('password', true), take('holder').trim(), take('folder').trim()]
    const sites = [...new Set(columns.address.flatMap(at => ((row[at] ?? '').trim() === ONLY_NOTE ? [] : addressesOf(row[at] ?? ''))))]
    if (![note, code, number, username, password].some(Boolean) && !more.length) {
      without++
      continue
    }
    const kind = number ? 'card' : note && !code && !username && !password && !sites.length ? 'note' : 'login'
    const usual = { Title: title || (sites[0] ? hostOf(sites[0]) : ''), UserName: username || holder, Notes: note, Expiry: take('expiry').trim() }
    const secret = { Password: password, otp: code, Number: number, CVV: take('cvv', true) }
    const fields = new Map()
    for (const [name, value] of Object.entries(usual)) if (value) fields.set(name, { value, isSecret: false })
    for (const [name, value] of Object.entries(secret)) if (value) fields.set(name, { value, isSecret: true })
    if (username && holder) more.push(['Name', holder, false])
    for (const [name, value, isSecret] of more) {
      for (let count = 1; ; count++) {
        const free = count === 1 ? name : `${name} ${count}`
        if (fields.get(free)?.value === value) break
        if (fields.has(free)) continue
        fields.set(free, { value, isSecret })
        break
      }
    }
    const [realm, form] = [take('httpRealm') || null, take('formActionOrigin')]
    const seconds = name => Math.floor((timeOf(take(name)) ?? 0) / 1000) || null
    things.push({
      fields: Object.fromEntries(fields),
      sites,
      tags: folder ? [folder] : [],
      ours: { kind, ...((realm || form) && { login: { form, realm } }) },
      created: seconds('timeCreated'),
      changed: seconds('timePasswordChanged'),
    })
  }
  return { from: 'table', things, aside: [], left: { without, files: [] } }
}

/* ---- The passwords here */

/** Puts them among those that are here: { added, same, twice, different, refused }. `different` are those for which another
 * password stands here already, and which one is right only the person knows. `twice` are those of which there is more than one
 * password in the table: the newest counts, or the first when nothing says how old they are. `refused` is how many the engine
 * did not want.
 *
 * It takes a while, and whoever asked for it may have closed their whole window meanwhile (`from`). Then nobody there hears of it
 * any more, and it is told to all others under the name `late`, with whatever else is in `about`. */
export async function keepPasswords(logins, { from, late, ...about } = {}) {
  const here = new Map((await Services.logins.getAllLogins()).map(login => [keyOf(login), login]))
  const same = new Set()
  const fresh = new Map()
  const different = new Map()
  const twice = new Map()
  for (const login of logins) {
    const key = keyOf(login)
    if (here.get(key)?.password === login.password) {
      same.add(key)
      continue
    }
    const list = here.has(key) ? different : fresh
    const first = list.get(key)
    if (first) twice.set(key, login)
    if (!first || login.timePasswordChanged > first.timePasswordChanged) list.set(key, login)
  }
  const report = []
  // In one go the engine leaves out a second one with the same name on the same site, also when it is for another door.
  for (const some of Map.groupBy(fresh.values(), ({ httpRealm }) => httpRealm).values()) report.push(...(await lazy.LoginHelper.maybeImportLogins(some)))
  const added = report.filter(({ result }) => result === 'added').map(({ login }) => login)
  await noteUndated(added.filter(login => !fresh.get(keyOf(login))?.timePasswordChanged)).catch(console.error)
  const result = {
    added,
    same: same.size,
    twice: [...twice.values()],
    different: [...different].map(([key, { password }]) => ({ login: here.get(key), password })),
    refused: fresh.size - added.length,
  }
  if (from?.closed) Services.obs.notifyObservers({ wrappedJSObject: { result, ...about } }, late)
  return result
}

/** The one that is here now, or nothing when it has gone. Each of these takes the engine a moment, and between them the window
 * gets its turn. */
async function nowHere({ guid, origin }) {
  await new Promise(resolve => lazy.setTimeout(resolve, 0))
  const [mine] = await Services.logins.searchLoginsAsync({ guid, origin })
  return mine ?? null
}

/** Whether nobody has touched it since. */
const isAsItWas = (mine, { username }, password) => mine?.username === username && mine.password === password

/** When passwords are taken out again, the file from which they came may be the only place where they are. All windows hear of it
 * (moving-file.mjs): `which` ones, and whether they are `out` or in use once more. */
const tellAll = (which, out) => Services.obs.notifyObservers({ wrappedJSObject: { which, out } }, 'custom-passwords-out')

/** Whether there is another one in its place, because the person has deleted it and typed it anew. */
const isTypedAnew = async login => (await Services.logins.searchLoginsAsync({ origin: login.origin })).some(one => keyOf(one) === keyOf(login))

/** Does this for each of them. One that does not work out keeps the others neither from coming nor from going back. Gives back
 * how many these were. */
async function forEach(all, work) {
  let failed = 0
  for (const one of all) {
    try {
      await work(one)
    } catch (error) {
      console.error(error)
      failed++
    }
  }
  return failed
}

/** For those with two passwords: from now on the one that came counts, also when the other one was deleted meanwhile. One that
 * the person has changed or typed since stays. Gives back how many it are, how many `failed`, and what brings the old ones back. */
export async function changePasswords(different) {
  const undo = []
  const changed = []
  const failed = await forEach(different, async ({ login, password }) => {
    const mine = await nowHere(login)
    if (!mine) {
      if (await isTypedAnew(login)) return
      changed.push(login)
      const fresh = login.clone().QueryInterface(Ci.nsILoginMetaInfo)
      Object.assign(fresh, { guid: null, password, timePasswordChanged: Date.now() })
      const added = await Services.logins.addLoginAsync(fresh)
      undo.push(async () => {
        const one = await nowHere(added)
        if (isAsItWas(one, login, password)) await Services.logins.removeLoginAsync(one)
      })
    } else if (isAsItWas(mine, login, login.password)) {
      const { timePasswordChanged } = mine.QueryInterface(Ci.nsILoginMetaInfo)
      changed.push(login)
      await Services.logins.modifyLoginAsync(mine, lazy.LoginHelper.newPropertyBag({ password, timePasswordChanged: Date.now() }))
      undo.push(async () => {
        const one = await nowHere(login)
        if (isAsItWas(one, login, password)) await Services.logins.modifyLoginAsync(one, lazy.LoginHelper.newPropertyBag({ password: login.password, timePasswordChanged }))
      })
    }
  })
  // It counts from today, but nobody knows how old it really is.
  await noteUndated(changed).catch(console.error)
  if (undo.length === different.length) tellAll(different, false)
  return {
    count: undo.length,
    failed,
    async undo() {
      await forEach(undo, one => one())
      tellAll(different, true)
    },
  }
}

/** Gives back how many went. One that was changed or deleted meanwhile is not the one that came. */
export async function removePasswords(added) {
  let count = 0
  await forEach(added, async login => {
    const mine = await nowHere(login)
    if (!isAsItWas(mine, login, login.password)) return
    await Services.logins.removeLoginAsync(mine)
    count++
  })
  if (count) tellAll(added, true)
  return count
}

/* ---- Most tables say nothing about how old a password is, and the engine writes that it is from today. With an account at Mozilla the
 * newer one counts on all devices. So an old one out of a table would replace there one that somebody has changed on their phone since,
 * and that would be lost for good. Before the first look at an account these count as very old. Afterwards the person is asked about
 * those that are different there. */

const UNDATED = 'undated-passwords.json'
const VERY_OLD = Date.UTC(2000, 0)

const undated = () => PathUtils.join(PathUtils.profileDir, UNDATED)
const read = () => IOUtils.readJSON(undated()).catch(() => null)
const guidOf = login => login.QueryInterface(Ci.nsILoginMetaInfo).guid
const timeIn = login => login.QueryInterface(Ci.nsILoginMetaInfo).timePasswordChanged
const setTime = (login, timePasswordChanged) => Services.logins.modifyLoginAsync(login, lazy.LoginHelper.newPropertyBag({ timePasswordChanged }))

/** Writes down which ones these are, with the time that the engine gave them. No password and no address stands there. */
async function noteUndated(logins) {
  if (!logins.length) return
  const { times = {} } = (await read()) ?? {}
  const which = new Set(logins.map(keyOf))
  for (const login of await Services.logins.getAllLogins()) if (which.has(keyOf(login))) times[guidOf(login)] = timeIn(login)
  await IOUtils.writeJSON(undated(), { times })
  // Somebody can bring another table while the first look at their account is still to come.
  if (aged) await ageUndated()
}

/** Those that count as very old at this moment, as they were. As long as the first look at an account is still to come it is there, also when
 * nothing is in it. */
let aged = null

/** Somebody is about to sign in to an account. Or they have, and the browser was closed before it had looked at the passwords there. */
export async function ageUndated() {
  aged ??= []
  const { times } = (await read()) ?? {}
  if (!times) return
  const known = new Set(aged.map(guidOf))
  for (const login of await Services.logins.getAllLogins()) {
    const time = times[guidOf(login)]
    // Whatever somebody has changed since is really from that day.
    if (!time || known.has(guidOf(login)) || ![time, VERY_OLD].includes(timeIn(login))) continue
    aged.push(login.clone())
    await setTime(login, VERY_OLD)
  }
}

/** The account was looked at (`isOver`), or nobody has signed in after all, and then it can still happen another time. Gives back those for
 * which the account had another password, as keepPasswords does: { login, password }, of which the first is the one that counts now. */
export async function settleUndated(isOver) {
  const before = aged ?? []
  aged = null
  const { times } = (await read()) ?? {}
  if (!times) return []
  const all = await Services.logins.getAllLogins()
  for (const login of all) if (timeIn(login) === VERY_OLD) await setTime(login, times[guidOf(login)] ?? Date.now())
  if (!isOver) return []
  await IOUtils.remove(undated(), { ignoreAbsent: true })
  const here = new Map(all.map(login => [keyOf(login), login]))
  return before.flatMap(old => {
    const login = here.get(keyOf(old))
    return login && login.password !== old.password ? [{ login, password: old.password }] : []
  })
}
