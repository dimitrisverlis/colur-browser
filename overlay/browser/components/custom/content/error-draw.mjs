/* How a page for a failure looks: the picture or the way to the site, the sentence, the large button, the list, and the
 * details that unfold. Whatever comes from an address or from the network is only ever put in as text. */

import { ACTIONS, goOnAnyway, guard, isForGood, isPossible, known } from './error-actions.mjs'
import { ADVICE, CASES } from './error-cases.mjs'
import { addon, address, certificate, failure, helper, isPlain, isStrict, isTop, language, mayGoOn, names, page, path, reported, showsDetails, site, statusText, technicalName, url } from './error-facts.mjs'
import { WORDS } from './error-words.mjs'

const words = WORDS[language]
const root = document.documentElement
const main = document.querySelector('main')

/* ---- Small things */

/** Makes an element. `data` holds its data, everything else becomes an attribute. */
function make(tag, { className, data = {}, ...attributes } = {}, ...children) {
  const element = document.createElement(tag)
  if (className) element.className = className
  Object.assign(element.dataset, data)
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : value)
  }
  element.append(...children.flat(3).filter(Boolean))
  return element
}

/** A link that opens another page and does not say where it came from. */
const outward = (properties, ...children) => make('a', { target: '_blank', rel: 'noopener noreferrer', ...properties }, ...children)

const addressOf = picture => import.meta.resolve(`./icons/${picture}.svg`)

function icon(picture) {
  const element = make('span', { className: 'icon', 'aria-hidden': 'true' })
  element.style.setProperty('--icon', `url("${addressOf(picture)}")`)
  return element
}

const tile = (picture, tone) => make('span', { className: 'tile', data: { tone } }, icon(picture))

/* ---- What stands in the sentences. Whoever runs a site also chooses its address, the names in its certificate, and the like.
 * So none of that is ever put in as anything but text, and none of it may bring our own words into disorder. */

/** Letters that nobody sees, but that turn the words around them. They become what they are in an address: «%E2%80%AE». */
const TURNING = /[\0-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g
const visible = text => String(text).replace(TURNING, letter => encodeURIComponent(letter))

/** So many letters have room in a sentence, and so many in a title or under a picture. */
const IN_SENTENCE = 120
const IN_TITLE = 40

/** The beginning and the end of a long address or name say the most. */
const cut = (text, room) => (text.length > room ? `${text.slice(0, room * 0.6)}…${text.slice(room * -0.4)}` : text)

/** Of the name of a site the end counts more than anything else, because that is whose site it is: «…library.example.gr». */
function shorten(name) {
  if (name.length <= IN_TITLE) return name
  const end = name.slice(-IN_TITLE)
  return `…${/^[^.]*\.([^.]+\..+)$/.exec(end)?.[1] ?? end}`
}

const time = (when, look) => new Intl.DateTimeFormat(language, look).format(when)
const day = when => time(when, { dateStyle: 'long' })
const hour = when => time(when, { hour: '2-digit', minute: '2-digit', hour12: false })

/** When a certificate ended or begins. Now and then it is not the one of the site, but one above it. */
function dateOfCertificate({ validNotBefore: from, validNotAfter: to, certValidityRangeNotBefore: laterFrom, certValidityRangeNotAfter: earlierTo }) {
  const now = Date.now()
  return [from, laterFrom].find(one => one > now) ?? [to, earlierTo].find(one => one && one < now) ?? to
}

/** The names of a certificate for a sentence. «*.example.gr» is the same to a person as «example.gr». */
function told(all) {
  const names = [...new Set(all.map(name => name.replace(/^\*\./, '')))]
  return names.length < 3 ? new Intl.ListFormat(language).format(names) : words.andOthers.replace('{name}', names[0]).replace('{count}', names.length - 1)
}

const lastPart = text => text.split(/[\\/]/).filter(Boolean).at(-1)

const values = {
  site,
  address,
  addon: addon || words.nameless.addon,
  helper,
  scheme: url?.protocol,
  plain: url?.hostname,
  file: lastPart(path ?? address),
  date: certificate && day(dateOfCertificate(certificate)),
  names: told(names),
  program: certificate?.issuerCommonName || words.nameless.program,
  get now() {
    return `${day(Date.now())}, ${hour(Date.now())}`
  },
  get engine() {
    return known.search.engine
  },
  get words() {
    return known.search.words
  },
}

const valueOf = name => cut(visible(values[name] ?? ''), IN_SENTENCE)

/** An address that is too long for one line goes on after one of its dots or strokes, and not in the middle of a word. Its
 * last dot does not count: «example.gr» says whose site it is, and is only read right in one piece. */
const soft = text =>
  visible(text)
    .split(/(?<=[/?&=_\\]|\.(?![\p{L}\d-]+\.?(?:$|[\s:/])))/u)
    .flatMap((piece, at) => (at ? [make('wbr'), piece] : [piece]))

/** So many letters always have room in one line, and a name or a date is read best when it is not broken. */
const WHOLE = 32

function strong(name) {
  const text = valueOf(name)
  return make('b', { className: text.length <= WHOLE && 'whole' }, soft(text))
}

/** A sentence with its values as bold text, or as nothing but text. */
const fill = sentence => sentence.split(/\{(\w+)\}/).map((piece, at) => (at % 2 ? strong(piece) : piece))
const plain = sentence => sentence.replace(/\{(\w+)\}/g, (_, name) => valueOf(name))

/* ---- The way to the site as stops, with the place where it broke. Whoever is asked on the phone what is wrong can read it
 * out, and whoever helps knows at once where to look. */

const { way: states } = words

function stopsFor([where, how], picture, tone) {
  const { near, isOffline } = failure
  const bad = { picture, tone, state: states[how], link: 'broken', isBad: true }
  const good = { tone: 'green', state: states.works, link: 'works' }
  const rest = { tone: 'plain', link: 'none' }

  const computer = { ...good, picture: 'monitor', name: states.computer, link: null }
  const last = where === 'site' ? { ...bad, name: shorten(site) } : { ...rest, picture: 'server', name: shorten(site) }
  if (near === 'here') return [computer, last]
  if (where === 'internet') return [computer, { ...bad, name: states.internet }, last]
  if (where === 'network') return [computer, { ...bad, name: states.network }, last]
  if (where === 'between') return [computer, { ...bad, name: how === 'opens' ? cut(values.program, IN_TITLE) : helper || states.between }, last]
  if (near) return [computer, { ...(isOffline ? rest : good), picture: 'router', name: states.network }, last]
  // Whether the internet is there is still being asked.
  return [computer, { ...rest, picture: 'globe', name: states.internet, state: states.checking, id: 'internet' }, last]
}

const drawWay = (...how) =>
  make(
    'ol',
    { className: 'way', 'aria-label': states.label },
    stopsFor(...how).map(({ picture, tone, name, state, link, id, isBad }) =>
      make(
        'li',
        { id, bad: isBad, data: link ? { link } : {} },
        link && make('span', { className: 'link', 'aria-hidden': 'true' }, make('i'), isBad && [make('span', { className: 'mark' }, icon('x')), make('i')]),
        tile(picture, tone),
        make('span', { className: 'name' }, soft(name)),
        make('span', { className: 'state' }, state),
      ),
    ),
  )

/** A stop turned out to be all right. */
export function mend(stop) {
  const picture = stop.querySelector('.tile')
  picture.dataset.tone = 'green'
  if (stop.dataset.link) stop.dataset.link = 'works'
  if (stop.hasAttribute('bad')) picture.replaceChildren(icon('check'))
  stop.querySelector('.state').textContent = states.works
}

/** Lets it be seen that something sets out for the site. What comes back is for the moment in which it arrives. */
export function setOut() {
  const way = main.querySelector('.way')
  way?.setAttribute('trying', '')
  return () => way?.removeAttribute('trying')
}

/** What was broken works again. */
export function answered() {
  const stop = main.querySelector('.way > [bad]')
  if (stop) mend(stop)
}

let said

/** Says what the page is doing by itself. A point in front of it lives as long as it waits, and `isGood` is for when that is
 * over. Without a name it says nothing more. */
export function say(name, isGood = false) {
  said = name && [name, isGood]
  const status = main.querySelector('.status')
  status.toggleAttribute('good', isGood)
  status.replaceChildren(...(name ? [isGood ? icon('circle-check') : make('span', { className: 'pulse', 'aria-hidden': 'true' }), words.waiting[name]] : []))
}

/* ---- What happened */

export function showHead(id) {
  said = null
  const { tone, picture, way, words: usual = id, ifSent = usual } = CASES[id]
  const [title, says] = words.cases[isPlain ? usual : ifSent]
  // In the list of open pages the name of the site tells one failure from the other.
  const name = path ? cut(values.file, IN_TITLE) : url?.host && shorten(site.replace(/^www\./, ''))
  document.title = name ? `${visible(name)} · ${title}` : title
  document.querySelector('link[rel="icon"]').href = addressOf(picture)
  root.dataset.tone = main.dataset.tone = tone
  root.dataset.case = id
  main.replaceChildren(
    make(
      'header',
      {},
      way && isTop ? drawWay(way, picture, tone) : tile(picture, tone),
      make('h1', { id: 'what' }, title),
      make('p', { id: 'why', className: 'says' }, fill(says)),
    ),
  )
}

/* ---- What helps */

/** Nothing can be pressed a second time while it is still working on the first. The keyboard stays where it is. */
async function work(button, press, isTry) {
  if (button.hasAttribute('busy')) return
  button.setAttribute('busy', '')
  const before = said
  const arrive = isTry && setOut()
  if (isTry) say('trying')
  try {
    await press()
  } finally {
    button.removeAttribute('busy')
    if (isTry) arrive()
    if (said?.[0] === 'trying') say(...(before ?? []))
  }
}

/** A button, or a link when it leads to an address. */
function pressable(id, properties, ...content) {
  const { href, target, press, id: name, isRisky, isTry } = ACTIONS[id]
  const data = { action: id }
  if (href) return target ? outward({ href, data, ...properties }, ...content) : make('a', { href, data, ...properties }, ...content)
  const button = make('button', { type: 'button', id: name, data, ...properties }, ...content)
  if (press) button.addEventListener('click', () => work(button, press, isTry))
  if (isRisky) guard(button)
  return button
}

/** The large button also says to a screen reader what happened, because the keyboard goes to it at once. */
const MAIN = { className: 'button primary', 'aria-describedby': 'what why' }

/** There is nothing in it but its name, because Firefox only hears a press on the button itself and not on a part of it. */
const drawButton = (id, properties = { className: 'button' }) => pressable(id, properties, plain(words.actions[id][0]))

/** The site that was probably meant, large enough to be read letter by letter. */
function drawMeant({ site: name, address: href }) {
  return make(
    'div',
    { className: 'meant panel' },
    tile('globe', 'blue'),
    make('span', { className: 'words' }, make('span', { className: 'note' }, words.meant), make('strong', {}, soft(name))),
    make('a', { ...MAIN, href, data: { action: 'meant' }, 'aria-label': `${words.open}: ${name}` }, words.open),
  )
}

function drawRow(id) {
  const action = isPossible(id) ? ACTIONS[id] : null
  const [title, note] = (action ? words.actions : words.advice)[id]
  const content = [
    tile(action?.picture ?? ADVICE[id], action ? (action.tone ?? 'blue') : 'plain'),
    make('span', { className: 'words' }, make('strong', {}, plain(title)), note && make('span', { className: 'note' }, soft(plain(note)))),
    action && icon('chevron-right'),
  ]
  return make('li', {}, action ? pressable(id, { className: 'row' }, content) : make('div', { className: 'row' }, content))
}

/** What the list is for, when the large button does this. */
const LISTS = { meant: 'notMeant', retry: 'noHelp', leave: 'needed' }

/** Shows what helps, or shows it again when more is known. Whoever is at one of the buttons by then stays there. */
export function showHelp(id) {
  const held = main.contains(document.activeElement) ? document.activeElement : null
  const { main: mains, second = [], rows, list, noWayOn } = CASES[id]
  const first = mains.find(isPossible)
  const others = second.filter(one => one !== first && isPossible(one))
  // Some of it can only be said when it cannot be done here.
  const more = rows.filter(one => one !== first && !others.includes(one) && (isPossible(one) || (ACTIONS[one] && words.advice[one])))
  for (const old of main.querySelectorAll('.first, section')) old.remove()
  main.querySelector('header').after(
    make(
      'div',
      { className: 'first' },
      first === 'meant' ? drawMeant(known.meant) : make('p', { className: 'buttons' }, first && drawButton(first, MAIN), others.map(one => drawButton(one))),
      first === 'search' && make('p', { className: 'aside' }, plain(words.actions.search[2])),
      make('p', { className: 'status', role: 'status' }),
    ),
    ...(more.length ? [make('section', {}, make('h2', {}, words.lists[list ?? LISTS[first] ?? 'more']), make('ul', { className: 'panel' }, more.map(drawRow)))] : []),
  )
  if (!main.querySelector('details')) main.append(drawDetails(mayGoOn && !noWayOn))
  if (said) say(...said)
  // Inside another page this one keeps quiet.
  if (!isTop || held?.isConnected) return
  const same = held?.matches(':not(.primary)') && main.querySelector(`[data-action="${held.dataset.action}"]`)
  ;(same || main.querySelector('.primary'))?.focus({ focusVisible: Boolean(same) })
}

/* ---- Details */

function technicalLines() {
  const { details } = words
  const { validNotBefore: from, validNotAfter: to, issuerCommonName: issuer } = certificate ?? {}
  return [
    [details.address, path || address],
    [details.code, technicalName],
    [details.answer, statusText],
    [details.names, names.join(', ')],
    [details.issuer, issuer],
    [details.valid, certificate && details.from.replace('{from}', day(from)).replace('{to}', day(to))],
    [details.source, reported?.by, reported?.at],
    [details.when, values.now],
  ].filter(([, value]) => value)
}

/** Everything that somebody who helps could ask for, also what nobody wants to read here. */
function technicalText(lines) {
  const text = lines.map(([name, value]) => `${name}: ${value}`)
  if (!certificate) return text.join('\n')
  const { errorMessage, hasHSTS, hasHPKP, certChainStrings = [] } = certificate
  const chain = certChainStrings.map(one => `-----BEGIN CERTIFICATE-----\n${one.replace(/(\S{64}(?!$))/g, '$1\n')}\n-----END CERTIFICATE-----`)
  return [...text, errorMessage, `HTTP Strict Transport Security: ${hasHSTS}`, `HTTP Public Key Pinning: ${hasHPKP}`, ...chain].join('\n')
}

function copyButton(lines) {
  const { copy, copied } = words.details
  const button = make('button', { type: 'button', className: 'button small' }, copy)
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(technicalText(lines))
    button.textContent = copied
    setTimeout(() => (button.textContent = copy), 1600)
  })
  return button
}

/** The way on in spite of the warning. For a dangerous page Firefox hears the press by the name of the button. */
function drawGoOn(box) {
  const { goOn } = words
  const isDanger = page === 'blocked'
  const whose = { here: goOn.program, near: goOn.device }[failure.near] ?? goOn.site
  const text = isDanger ? goOn.danger : `${whose} ${isForGood ? goOn.forGood : goOn.forNow}`
  const button = make('button', { type: 'button', className: 'button small', id: isDanger ? 'ignore_warning_link' : 'exceptionDialogButton' }, goOn.press)
  if (!isDanger) button.addEventListener('click', () => work(button, goOnAnyway))
  guard(button, box)
  return make('div', { className: 'go-on' }, make('p', {}, text), button)
}

function drawDetails(hasWayOn) {
  const { details, goOn } = words
  const lines = technicalLines()
  const box = make(
    'details',
    { className: 'panel', open: showsDetails },
    make('summary', {}, details.title, icon('chevron-down')),
    make(
      'div',
      { className: 'technical' },
      make('dl', {}, lines.map(([name, value, href]) => [make('dt', {}, name), make('dd', {}, href ? outward({ href }, value) : soft(value))])),
      make(
        'p',
        { className: 'buttons' },
        copyButton(lines),
        // Firefox hears the press on this one too.
        certificate && isTop && make('button', { type: 'button', className: 'button small', id: 'viewCertificate' }, details.certificate),
        reported?.about && outward({ className: 'button small', href: reported.about }, details.about),
        reported?.mistake && outward({ className: 'button small', href: reported.mistake }, details.report),
      ),
    ),
  )
  if (hasWayOn) box.append(drawGoOn(box))
  else if (isStrict) box.append(make('div', { className: 'go-on' }, make('p', {}, fill(goOn.never))))
  return box
}
