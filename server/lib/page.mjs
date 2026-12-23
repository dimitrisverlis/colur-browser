// The private page: what went wrong, how often, and what people wrote. Plain HTML from the server, without scripts.

const escape = words => String(words ?? '').replace(/[&<>"']/g, sign => `&#${sign.charCodeAt(0)};`)
const day = at => new Date(at).toLocaleString('el-GR', { dateStyle: 'medium', timeStyle: 'short' })
const KINDS = { page: 'Σελίδα', browser: 'Browser', lost: 'Δεν βρίσκει κάτι', idea: 'Ιδέα' }

const facts = all => `<dl>${Object.entries(all).map(([name, value]) => `<dt>${escape(name)}</dt><dd>${Array.isArray(value) ? `<ol>${value.map(step => `<li>${escape(step)}</li>`).join('')}</ol>` : escape(value)}</dd>`).join('')}</dl>`
const form = (action, fields, inside) => `<form method="post" action="${action}">${Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`).join('')}${inside}</form>`

const crash = ({ key, title, times, first, last, versions, fixed, returned, facts: about }) => `
  <details class="${fixed ? 'done' : ''}">
    <summary><b>${times}×</b> <span>${escape(title)}</span> ${returned ? '<em class="back">ξαναγύρισε</em>' : ''}${fixed ? `<em>διορθώθηκε στην ${escape(fixed)}</em>` : ''}<small>${escape(versions.join(', '))} · ${day(last)}</small></summary>
    <p>Πρώτη φορά: ${day(first)}</p>${facts(about)}
    ${form('/fixed', { key }, `<label>Διορθώθηκε στην έκδοση <input name="version" value="${escape(fixed)}" placeholder="153.10.0" pattern="[0-9.]*"></label> <button>Αποθήκευση</button>`)}
  </details>`

const report = ({ id, at, kind, words, email, address, facts: about, picture, done }) => `
  <details class="${done ? 'done' : ''}">
    <summary><b>${KINDS[kind] ?? escape(kind)}</b> <span>${escape(words.slice(0, 140))}</span><small>${day(at)}</small></summary>
    <p class="words">${escape(words)}</p>
    ${email ? `<p>Απάντηση στο: ${escape(email)}</p>` : ''}${address ? `<p>Σελίδα: <code>${escape(address)}</code></p>` : ''}
    ${picture ? `<img src="/picture/${escape(id)}" alt="Εικόνα του παραθύρου" loading="lazy">` : ''}${facts(about)}
    ${form('/done', { id, done: done ? '' : '1' }, `<button>${done ? 'Δεν έγινε ακόμη' : 'Έγινε'}</button>`)}
  </details>`

export const privatePage = ({ crashes, reports }) => `<!doctype html>
<html lang="el"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Τι πάει στραβά</title>
<style>
  :root { color-scheme: light dark; --line: light-dark(rgb(100 116 139 / .28), rgb(148 163 184 / .22)); --soft: light-dark(#475569, #a3b0c2) }
  body { max-width: 1000px; margin: 40px auto; padding: 0 20px; font: 15px/1.5 "Segoe UI", system-ui, sans-serif; background: light-dark(#f1f5f9, #0c1218); color: light-dark(#0f172a, #f1f5f9) }
  h1 { font-size: 26px } h2 { margin-top: 36px; font-size: 18px }
  details { margin: 8px 0; padding: 12px 16px; border: 1px solid var(--line); border-radius: 8px; background: light-dark(#fff, #141b22) }
  summary { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; cursor: pointer } summary span { flex: 1; min-width: 200px; overflow-wrap: anywhere }
  small, dt { color: var(--soft) } em { font-style: normal; color: light-dark(#047857, #6ee7b7) } .back { color: light-dark(#be123c, #fda4af) } .done { opacity: .6 }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 16px; font-size: 13px } dd { margin: 0; overflow-wrap: anywhere } ol { margin: 0; padding-left: 20px; font-family: Consolas, monospace }
  img { max-width: 100%; border: 1px solid var(--line); border-radius: 8px } .words { white-space: pre-wrap }
  button, input { font: inherit; padding: 6px 12px; border: 1px solid var(--line); border-radius: 5px; background: none; color: inherit } button { background: #0057f5; border-color: #0057f5; color: #fff; cursor: pointer }
</style>
<h1>Τι πάει στραβά</h1>
<h2>Ο browser έκλεισε ξαφνικά (${crashes.length})</h2>${crashes.map(crash).join('') || '<p>Τίποτα ακόμη.</p>'}
<h2>Τι έγραψαν οι άνθρωποι (${reports.length})</h2>${reports.map(report).join('') || '<p>Τίποτα ακόμη.</p>'}
</html>`
