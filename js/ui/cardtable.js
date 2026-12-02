// Listenansicht eines Projekt-Boards (Entscheidung vom 24.11.2026): dieselben Aufgaben wie das
// Board mit denselben Filtern, nur als sortierbare Tabelle. Kein eigener Menüpunkt, sondern der
// Umschalter „Board, Liste“ über dem Board (js/ui/board.js). Ein Klick öffnet die Aufgabe.
// Am Handy als Zeilen untereinander statt Tabelle.
// Angeheftete Deals aus anderen Pipelines (pins, wie im Board) stehen als Verweis mit Stecknadel
// und „aus <Pipeline>“ dabei, mit der Spalte, in der sie hier stehen. Ein Klick öffnet das Original.
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtEuro, fmtDate, firstName } from '../lib/util.js'
import { getPerson, getOrg, getStage, getProject, memberName, dealOf, isNew } from '../store.js'
import { openCard } from '../router.js'
import { DueBadge, PrioBadge, Empty, useIsMobile, Avatar } from './common.js'
import { t, stageLabel } from '../i18n.js'

const PAGE = 100
const PRIO_RANK = { hoch: 0, mittel: 1, niedrig: 2 }
// Leere Werte immer ans Ende, egal in welche Richtung sortiert wird
const cmp = (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1)

const COLUMNS = [
  { key: 'titel', label: 'Deal', value: (c) => c.title.toLowerCase() },
  // Spalte: bei Verweisen die Spalte, in der sie hier stehen (r.stage)
  { key: 'spalte', label: 'Spalte', value: (c, r) => (r.stage || {}).sort ?? null },
  { key: 'zustaendig', label: 'Zuständig', value: (c) => (c.assignee ? memberName(c.assignee).toLowerCase() : null) },
  { key: 'faellig', label: 'Fällig', value: (c) => c.due_date || null },
  { key: 'dringlichkeit', label: 'Dringlichkeit', value: (c) => (c.priority ? PRIO_RANK[c.priority] : null) },
  // Verweise zählen nicht mit, auch hier ohne Wert
  { key: 'deal', label: 'Wert', value: (c, r) => (!r.pin && dealOf(c.id) ? Number(dealOf(c.id).value_cents || 0) : null), desc: true },
  { key: 'geaendert', label: 'Geändert', value: (c) => String(c.updated_at || ''), desc: true },
]

// Zeilen: { c: Deal, stage: Spalte hier, pin: Verweis ja oder nein }
function sortRows(rows, key, dir) {
  const col = COLUMNS.find((c) => c.key === key) || COLUMNS[1]
  const sign = dir === 'desc' ? -1 : 1
  return [...rows].sort((ra, rb) => {
    const a = ra.c
    const b = rb.c
    const va = col.value(a, ra)
    const vb = col.value(b, rb)
    if (va === null || vb === null) return cmp(va, vb)
    // Gleichstand: nach Fälligkeit, dann zuletzt geändert
    return sign * cmp(va, vb) || cmp(a.due_date || null, b.due_date || null) || String(b.updated_at).localeCompare(String(a.updated_at))
  })
}
// „aus <Pipeline>“ mit Stecknadel und grünem Punkt bei Neuem
function PinFrom({ c }) {
  const origin = getProject(c.project_id)
  return html`<span class="pin-from">
    <${Icon} name="pin" size=${13} />
    ${isNew(c.id) && html`<span class="pin-new" title=${t('Neu seit deinem letzten Öffnen')}></span>`}
    ${t('aus {name}', { name: origin ? origin.name : t('[unbekannte Pipeline]') })}
  </span>`
}

const who = (c) => {
  if (!c.assignee) return ''
  const more = (c.mitzustaendig || []).length
  return memberName(c.assignee) + (more ? ` +${more}` : '')
}
const sub = (c) => {
  const p = getPerson(c.person_id)
  const o = getOrg(c.org_id)
  return [p && p.name, o && o.name].filter(Boolean).join(' · ')
}
const dealText = (c) => {
  const d = dealOf(c.id)
  if (!d) return ''
  return fmtEuro(d.value_cents) + (d.status === 'gewonnen' ? ' ' + t('gewonnen') : d.status === 'verloren' ? ' ' + t('verloren') : '')
}
const isDone = (c) => (getStage(c.stage_id) || {}).kind === 'done'

export function CardTable({ cards, pins = [] }) {
  const mobile = useIsMobile()
  const [sort, setSort] = useState({ key: 'spalte', dir: 'asc' })
  const [showAll, setShowAll] = useState(false)
  const rows = [...cards.map((c) => ({ c, stage: getStage(c.stage_id), pin: false })), ...pins.map((x) => ({ c: x.card, stage: x.stage, pin: true }))]
  if (!rows.length) return html`<${Empty}>${t('Keine Deals für diese Auswahl.')}<//>`
  const sorted = sortRows(rows, sort.key, sort.dir)
  const shown = showAll ? sorted : sorted.slice(0, PAGE)
  const toggle = (col) =>
    setSort((s) => (s.key === col.key ? { key: col.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: col.key, dir: col.desc ? 'desc' : 'asc' }))
  const more =
    sorted.length > PAGE &&
    html`<button type="button" class="link-btn" onClick=${() => setShowAll(!showAll)}>${showAll ? t('Weniger anzeigen') : t('Alle {n} anzeigen', { n: sorted.length })}</button>`

  if (mobile) {
    return html`<div class="card-list-wrap">
      <div class="card-list-sort">
        <label class="muted small" for="list-sort">${t('Sortieren')}</label>
        <select id="list-sort" value=${sort.key} onChange=${(e) => toggle(COLUMNS.find((c) => c.key === e.target.value))}>
          ${COLUMNS.map((c) => html`<option value=${c.key}>${t(c.label)}</option>`)}
        </select>
      </div>
      <ul class="card-list">
        ${shown.map(
          ({ c, stage, pin }) => html`<li key=${(pin ? 'pin-' : '') + c.id} class=${pin ? 'pin-row' : ''}>
            <button type="button" class="card-list-row" onClick=${() => openCard(c.id)}>
              ${pin && html`<${PinFrom} c=${c} />`}
              <span class="cl-title">${c.title}</span>
              ${sub(c) && html`<span class="cl-sub">${sub(c)}</span>`}
              <span class="cl-meta">
                <span class="badge">${stageLabel((stage || {}).name || '')}</span>
                ${c.assignee && html`<span class="muted small">${firstName(memberName(c.assignee))}</span>`}
                <${DueBadge} due=${c.due_date} done=${isDone(c)} />
                <${PrioBadge} priority=${c.priority} />
                ${!pin && dealText(c) && html`<span class="badge deal-badge">${dealText(c)}</span>`}
              </span>
            </button>
          </li>`
        )}
      </ul>
      ${more}
    </div>`
  }

  return html`<div class="card-table-wrap">
    <table class="sales-table card-table">
      <thead>
        <tr>
          ${COLUMNS.map((col) => {
            const active = sort.key === col.key
            return html`<th aria-sort=${active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <button type="button" class=${'th-sort' + (active ? ' active' : '')} onClick=${() => toggle(col)}>
                ${t(col.label)}${active && html`<${Icon} name=${sort.dir === 'asc' ? 'up' : 'down'} size=${13} />`}
              </button>
            </th>`
          })}
        </tr>
      </thead>
      <tbody>
        ${shown.map(
          ({ c, stage, pin }) => html`<tr key=${(pin ? 'pin-' : '') + c.id} class=${'card-table-row' + (pin ? ' pin-row' : '')} onClick=${() => openCard(c.id)}>
            <td class="ct-title">
              ${pin && html`<${PinFrom} c=${c} />`}
              <button type="button" class="ct-link" onClick=${(e) => (e.stopPropagation(), openCard(c.id))}>${c.title}</button>
              ${sub(c) && html`<span class="ct-sub">${sub(c)}</span>`}
            </td>
            <td>${stageLabel((stage || {}).name || '')}</td>
            <td class="ct-who">${c.assignee && html`<${Avatar} email=${c.assignee} />`} ${who(c)}</td>
            <td><${DueBadge} due=${c.due_date} done=${isDone(c)} /></td>
            <td><${PrioBadge} priority=${c.priority} /></td>
            <td class="ct-num">${pin ? '' : dealText(c)}</td>
            <td class="ct-num muted">${fmtDate(String(c.updated_at || '').slice(0, 10))}</td>
          </tr>`
        )}
      </tbody>
    </table>
    ${more}
  </div>`
}
