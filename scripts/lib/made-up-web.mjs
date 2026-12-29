// The websites in our pictures (scripts/pictures.mjs). They are made up and only on this computer: no picture of ours shows a page, a name or a logo of
// somebody else. Their addresses end in .example, which nobody can ever own.
import https from 'node:https'
import { identity } from '../../tests/lib/identity.mjs'
import { cake, island, markOf, MARKS, nightSky, village } from './drawings.mjs'

export const NAMES = Object.keys(MARKS)
export const siteAt = name => `https://${name}.example/`

const WORDS = {
  en: {
    islands: {
      title: 'Six islands without a car',
      brand: 'Slow travel',
      short: 'Islands',
      links: ['Islands', 'Boats', 'Walks', 'Kitchen'],
      lead: ['A boat, good shoes and nothing to park.', 'Six places where all of it is a walk away.'],
      by: 'Words and drawings by Eleni Markou · 9 minutes',
      cards: { naxos: ['Naxos', 'The one for a first time'], hydra: ['Hydra', 'Donkeys, and no wheels'], symi: ['Symi', 'Four hundred steps'], folegandros: ['Folegandros', 'At the edge of the rock'] },
    },
    ferries: {
      title: 'Ferries to Naxos',
      brand: 'Aegean boats',
      short: 'Ferries',
      way: ['Piraeus', 'Naxos'],
      when: 'Saturday, 12 June · One way, 2 people',
      boats: [['07:25 – 12:45', 'Blue Horizon · 5 h 20', '€43'], ['09:10 – 12:30', 'Sea Swallow · 3 h 20', '€68'], ['17:30 – 22:50', 'Agia Marina · 5 h 20', '€41']],
      choose: 'Choose',
      quickest: 'Quickest',
    },
    kitchen: { title: 'A quick lemon cake', brand: 'Small kitchen', short: 'Kitchen', lead: 'Three lemons, one bowl, no mixer.' },
    sky: { title: 'The sky this week', brand: 'Night sky', short: 'Night sky', lead: 'Orion rises at dusk, and on Thursday the moon stands right beside it.' },
    garden: { title: 'Tomatoes on a balcony', brand: 'Pots and soil', short: 'Garden' },
    books: { title: 'What to read in January', brand: 'The reading room', short: 'Books' },
    radio: { title: 'Evening jazz', brand: 'Harbour radio', short: 'Radio' },
    walks: { title: 'Walks along the coast', brand: 'On foot', short: 'Walks' },
    post: { title: 'Inbox (3)', brand: 'Post', short: 'Post' },
    bank: { title: 'Your accounts', brand: 'Harbour Bank', short: 'Bank' },
    shop: { title: 'Your basket', brand: 'The corner shop', short: 'Shop' },
  },
  el: {
    islands: {
      title: 'Έξι νησιά χωρίς αμάξι',
      brand: 'Αργά ταξίδια',
      short: 'Νησιά',
      links: ['Νησιά', 'Πλοία', 'Περίπατοι', 'Κουζίνα'],
      lead: ['Ένα πλοίο και καλά παπούτσια.', 'Έξι μέρη όπου όλα είναι δυο βήματα μακριά.'],
      by: 'Κείμενο και σχέδια: Ελένη Μάρκου · 9 λεπτά',
      cards: { naxos: ['Νάξος', 'Για την πρώτη φορά'], hydra: ['Ύδρα', 'Γαϊδουράκια, καμία ρόδα'], symi: ['Σύμη', 'Τετρακόσια σκαλιά'], folegandros: ['Φολέγανδρος', 'Στην άκρη του βράχου'] },
    },
    ferries: {
      title: 'Πλοία για Νάξο',
      brand: 'Πλοία του Αιγαίου',
      short: 'Πλοία',
      way: ['Πειραιάς', 'Νάξος'],
      when: 'Σάββατο, 12 Ιουνίου · Μόνο να πάτε, 2 άτομα',
      boats: [['07:25 – 12:45', 'Γαλάζιος Ορίζοντας · 5 ώ 20', '43 €'], ['09:10 – 12:30', 'Χελιδόνι · 3 ώ 20', '68 €'], ['17:30 – 22:50', 'Αγία Μαρίνα · 5 ώ 20', '41 €']],
      choose: 'Επιλογή',
      quickest: 'Γρήγορο',
    },
    kitchen: { title: 'Γρήγορο κέικ λεμονιού', brand: 'Μικρή κουζίνα', short: 'Κουζίνα', lead: 'Τρία λεμόνια, ένα μπολ, χωρίς μίξερ.' },
    sky: { title: 'Ο ουρανός απόψε', brand: 'Νυχτερινός ουρανός', short: 'Ουρανός', lead: 'Ο Ωρίωνας ανατέλλει το σούρουπο, και την Πέμπτη το φεγγάρι στέκεται δίπλα του.' },
    garden: { title: 'Ντομάτες στο μπαλκόνι', brand: 'Γλάστρες και χώμα', short: 'Κήπος' },
    books: { title: 'Βιβλία του Ιανουαρίου', brand: 'Το αναγνωστήριο', short: 'Βιβλία' },
    radio: { title: 'Βραδινή τζαζ', brand: 'Ράδιο Λιμάνι', short: 'Ράδιο' },
    walks: { title: 'Περίπατοι στην ακτή', brand: 'Με τα πόδια', short: 'Περίπατοι' },
    post: { title: 'Εισερχόμενα (3)', brand: 'Ταχυδρομείο', short: 'Γράμματα' },
    bank: { title: 'Οι λογαριασμοί σας', brand: 'Τράπεζα Λιμανιού', short: 'Τράπεζα' },
    shop: { title: 'Το καλάθι σας', brand: 'Το μαγαζάκι', short: 'Μαγαζί' },
  },
}

/* ---- How the pages look, in the light and in the dark */

const [SERIF, PLAIN] = [`'Sitka Heading', Georgia, serif`, `'Segoe UI Variable Text', 'Segoe UI', sans-serif`]
const EVERYWHERE = `*{box-sizing:border-box;margin:0}html{font:16px/1.55 ${PLAIN};color:#1d2733;background:#fff}h1{font:600 46px/1.12 ${SERIF};letter-spacing:-.01em}svg{display:block;width:100%;height:100%}`
const LEAD = `font:400 21px/1.5 ${SERIF};margin-top:14px;max-width:44em`

const LOOKS = {
  islands: `header{display:flex;gap:28px;align-items:center;padding:18px 44px;font-size:15px;color:#44566a}header b{font:600 22px ${SERIF};margin-right:auto;color:#0f3d5c}
    .art{height:min(47vh,430px)}.night{display:none}main{max-width:1000px;margin:0 auto;padding:34px 44px 60px}h1{color:#0f2b40}.lead{${LEAD};color:#3b4e60}.by{color:#6b7c8d;margin-top:14px;font-size:14px}
    .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:30px}.cards div{border-radius:12px;overflow:hidden;background:#f5f8fb}.cards svg{height:auto}.cards b{display:block;padding:12px 14px 0;font:600 18px ${SERIF}}.cards span{display:block;padding:2px 14px 14px;color:#5b6b7b;font-size:14px}
    @media (prefers-color-scheme:dark){html{background:#0f1520;color:#dfe7f2}header{color:#9fb0c6}header b{color:#cfe0ff}.day{display:none}.night{display:block}h1{color:#f2f6fc}.lead{color:#b9c6d8}.by{color:#8494a8}.cards div{background:#182130}.cards b{color:#e8eef7}.cards span{color:#94a3b8}.cards svg{filter:brightness(.62) saturate(.9)}}`,
  ferries: `html{background:#f2f6fb}header{background:#0f3d75;color:#fff;padding:20px 26px 22px;font-size:14px}h1{font:600 27px/1.3 ${PLAIN};letter-spacing:-.02em;margin:4px 0 6px}h1 i{font-style:normal;opacity:.6;margin:0 8px}
    main{padding:16px;display:grid;gap:12px}article{background:#fff;border:1px solid #dde6f0;border-radius:12px;padding:15px 18px;display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;white-space:nowrap}article b{font-size:19px;letter-spacing:-.01em}article span{display:block;color:#5a6b7e;font-size:13.5px}article em{font-style:normal;font-weight:650;font-size:19px;color:#0f3d75}article button{border:0;border-radius:8px;background:#0b66d8;color:#fff;font:600 14px ${PLAIN};padding:9px 16px}article small{background:#dff5e6;color:#11683a;border-radius:20px;padding:2px 8px;font-weight:600;font-size:12px;margin-left:7px;vertical-align:3px}
    @media (prefers-color-scheme:dark){html{background:#0f1622;color:#e3eaf4}header{background:#142a52}article{background:#182231;border-color:#26344a}article span{color:#93a4ba}article em{color:#a9c8ff}article button{background:#2563eb}article small{background:#123c2a;color:#86e0ac}}`,
  // All others are one drawing with a name below it.
  others: `.art{height:58vh}main{max-width:900px;margin:0 auto;padding:30px 44px}p{${LEAD};color:#5b6877}@media (prefers-color-scheme:dark){html{background:#0f1520;color:#f2f6fc}p{color:#b9c6d8}}`,
}

const BODIES = {
  islands: ({ title, brand, links, lead, by, cards }) =>
    `<header><b>${brand}</b>${links.map(one => `<span>${one}</span>`).join('')}</header><div class="art day">${village()}</div><div class="art night">${village(true)}</div>
    <main><h1>${title}</h1><p class="lead">${lead.join('<br>')}</p><p class="by">${by}</p><div class="cards">${Object.entries(cards).map(([name, [called, about]]) => `<div>${island(name)}<b>${called}</b><span>${about}</span></div>`).join('')}</div></main>`,
  ferries: ({ brand, way, when, boats, choose, quickest }) =>
    `<header>${brand}<h1>${way.join('<i>→</i>')}</h1>${when}</header><main>${boats.map(([times, about, price], at) => `<article><div><b>${times}</b>${at === 1 ? `<small>${quickest}</small>` : ''}<span>${about}</span></div><em>${price}</em><button>${choose}</button></article>`).join('')}</main>`,
}
const DRAWN = { kitchen: cake, sky: nightSky }
const other = ({ title, brand, lead = brand }, name) => `<div class="art" style="background:${MARKS[name][0]}">${DRAWN[name]?.() ?? markOf(name)}</div><main><h1>${title}</h1><p>${lead}</p></main>`

const pageOf = (name, language) => {
  const words = WORDS[language][name]
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${words.title}</title><link rel="icon" type="image/svg+xml" href="/mark.svg"><style>${EVERYWHERE}${LOOKS[name] ?? LOOKS.others}</style>${(BODIES[name] ?? other)(words, name)}`
}

/** All of them behind one door. `files` can be downloaded from each: { path: { type, body, begins } }, and one with `begins` is only so far there at first
 * and then comes slowly. Gives back what the browser has to be told, so that it finds them and believes them. */
export async function madeUpWeb(language, files = {}) {
  const { cert, key } = identity(...NAMES.map(name => `${name}.example`))
  const server = https.createServer({ cert, key }, ({ headers, url }, response) => {
    const name = String(headers.host).split('.')[0]
    if (!WORDS[language][name]) return response.writeHead(404).end()
    if (url === '/mark.svg') return response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(markOf(name))
    if (!files[url]) return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pageOf(name, language))
    const { type, body, begins } = files[url]
    response.writeHead(200, { 'content-type': type, 'content-length': body.length, 'content-disposition': 'attachment' })
    if (!begins) return response.end(body)
    let sent = Math.round(body.length * begins)
    response.write(body.subarray(0, sent))
    const drip = setInterval(() => response.write(body.subarray(sent, (sent += body.length / 160))), 100)
    return response.once('close', () => clearInterval(drip))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    words: WORDS[language],
    /** The small picture of a website as an address, for the history of the browser. */
    markOf: name => `data:image/svg+xml;base64,${Buffer.from(markOf(name)).toString('base64')}`,
    cert: cert.replace(/-----[^-]+-----|\s/g, ''),
    settings: { 'network.dns.localDomains': NAMES.map(name => `${name}.example`).join(), 'network.socket.forcePort': `443=${server.address().port}`, 'network.trr.mode': 5, 'network.http.http3.enable': false },
    close: () => {
      server.closeAllConnections()
      return new Promise(resolve => server.close(resolve))
    },
  }
}
