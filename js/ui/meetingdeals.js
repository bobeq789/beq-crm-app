// Meetings am Deal (69_meeting_deals.sql, Wunsch vom 07.12.2026)
// - Kachel „Deals“ auf der Seite eines Meetings: zugeordnete Deals (lösen), Deals, die aus dem
//   Meeting entstanden sind (cards.meeting_id), Vorschläge aus den Kontakten und Firmen des
//   Meetings und eine Suche über alle Deals.
// - Abschnitt „Meetings“ im Deal: zugeordnete Meetings und Meetings mit dem Kontakt oder der Firma
//   des Deals, die noch keinem Deal gehören, zum Zuordnen mit einem Klick.
// Beim Übernehmen aus Gemini oder Fireflies ordnet store.js selbst zu (autoLinkDeal()).
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, matches } from '../lib/util.js'
import {
  state,
  getProject,
  getStage,
  getMeeting,
  getPerson,
  getOrg,
  toast,
  isOpen,
  dealsOfMeeting,
  dealSuggestions,
  linkMeetingDeal,
  unlinkMeetingDeal,
  meetingsOfCard,
  meetingDealRow,
  meetingsOfPerson,
  meetingsOfOrg,
  meetingReadOnly,
} from '../store.js'
import { openCard } from '../router.js'
import { Dot, Empty } from './common.js'
import { t, stageLabel } from '../i18n.js'

// Eine Zeile mit Pipeline-Farbe, Titel und „Pipeline · Spalte“
function DealLine({ card, children, note }) {
  const project = getProject(card.project_id)
  const stage = getStage(card.stage_id)
  return html`<li class="md-row">
    <button type="button" class="md-main link-btn" onClick=${() => openCard(card.id)}>
      ${project && html`<${Dot} color=${project.color} />`}
      <span class="md-text">
        <span class="md-title">${card.title}</span>
        <span class="muted small">${[project && project.name, stage && stageLabel(stage.name)].filter(Boolean).join(' · ')}${card.archived ? ' · ' + t('archiviert') : ''}${note ? ' · ' + note : ''}</span>
      </span>
    </button>
    ${children}
  </li>`
}

// Suche über alle sichtbaren Deals (offene zuerst), ohne die schon zugeordneten
function DealSearch({ exclude, onPick }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const query = q.trim()
  const results = query
    ? state.db.cards
        .filter((c) => !exclude.has(c.id) && matches(query, c.title, (getPerson(c.person_id) || {}).name, (getOrg(c.org_id) || {}).name))
        .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || String(b.updated_at).localeCompare(String(a.updated_at)))
        .slice(0, 8)
    : []
  const pick = (card) => {
    setQ('')
    setOpen(false)
    onPick(card)
  }
  return html`<div class="picker md-search">
    <input
      value=${q}
      placeholder=${t('Deal suchen …')}
      aria-label=${t('Deal suchen')}
      autocomplete="off"
      onInput=${(e) => {
        setQ(e.target.value)
        setOpen(true)
      }}
      onFocus=${() => setOpen(true)}
      onBlur=${() => setTimeout(() => setOpen(false), 150)}
      onKeyDown=${(e) => {
        if (e.key === 'Enter' && results.length === 1) {
          e.preventDefault()
          pick(results[0])
        }
      }}
    />
    ${open &&
    query &&
    html`<ul class="picker-list" role="listbox">
      ${results.length
        ? results.map((c) => {
            const project = getProject(c.project_id)
            return html`<li key=${c.id}>
              <button type="button" onMouseDown=${(e) => e.preventDefault()} onClick=${() => pick(c)}>
                <span>${c.title}</span>
                <span class="muted small">${project ? project.name : ''}${isOpen(c) ? '' : ' · ' + t('erledigt')}</span>
              </button>
            </li>`
          })
        : html`<li class="picker-empty muted small">${t('Kein Deal gefunden.')}</li>`}
    </ul>`}
  </div>`
}

// ------------------------------------------------------------
// Kachel „Deals“ am Meeting
// ------------------------------------------------------------
export function MeetingDealsTile({ meeting, readOnly = false }) {
  const [searching, setSearching] = useState(false)
  const linked = dealsOfMeeting(meeting.id)
  const linkedIds = new Set(linked.map((x) => x.card.id))
  // Deals, die aus diesem Meeting entstanden sind (Action Items), gehören auch dazu
  const origin = state.db.cards.filter((c) => c.meeting_id === meeting.id && !linkedIds.has(c.id))
  const suggestions = dealSuggestions(meeting).filter((c) => c.meeting_id !== meeting.id)
  const exclude = new Set([...linkedIds, ...origin.map((c) => c.id)])

  const link = async (card) => {
    const row = await linkMeetingDeal(meeting, card.id)
    if (row) toast(t('Dem Deal „{title}“ zugeordnet.', { title: card.title }))
    setSearching(false)
  }
  const unlink = async (row, card) => {
    if (!(await unlinkMeetingDeal(row))) return
    toast(t('Vom Deal „{title}“ gelöst.', { title: card.title }), {
      action: { label: t('Rückgängig'), run: () => linkMeetingDeal(meeting, card.id) },
    })
  }

  return html`<div class="md-tile">
    ${linked.length || origin.length
      ? html`<ul class="md-list">
          ${linked.map(
            ({ row, card }) => html`<${DealLine} key=${row.id} card=${card} note=${row.auto ? t('automatisch zugeordnet') : ''}>
              ${!readOnly &&
              html`<button type="button" class="icon-btn small" aria-label=${t('Vom Deal lösen')} title=${t('Vom Deal lösen')} onClick=${() => unlink(row, card)}>
                <${Icon} name="x" size=${16} />
              </button>`}
            <//>`
          )}
          ${origin.map((card) => html`<${DealLine} key=${card.id} card=${card} note=${t('aus diesem Meeting entstanden')} />`)}
        </ul>`
      : html`<${Empty}>${t('Noch keinem Deal zugeordnet.')}<//>`}
    ${!readOnly &&
    suggestions.length > 0 &&
    html`<div class="md-suggest">
      <div class="md-sub">${t('Passt vielleicht')}</div>
      <ul class="md-list">
        ${suggestions.map(
          (card) => html`<${DealLine} key=${card.id} card=${card}>
            <button type="button" class="btn btn-small" onClick=${() => link(card)}><${Icon} name="plus" size=${14} /> ${t('Zuordnen')}</button>
          <//>`
        )}
      </ul>
    </div>`}
    ${readOnly
      ? null
      : searching
      ? html`<${DealSearch} exclude=${exclude} onPick=${link} />`
      : html`<button type="button" class="link-btn md-add" onClick=${() => setSearching(true)}><${Icon} name="search" size=${16} /> ${t('Anderen Deal suchen')}</button>`}
  </div>`
}

// ------------------------------------------------------------
// Abschnitt „Meetings“ im Deal
// ------------------------------------------------------------
// Vorschläge: Meetings mit dem Kontakt oder der Firma des Deals aus den letzten 180 Tagen, die
// noch keinem Deal zugeordnet sind
const SUGGEST_DAYS = 180
export function cardMeetingSuggestions(card, limit = 3) {
  if (!card) return []
  const have = new Set(meetingsOfCard(card).map((m) => m.id))
  const taken = new Set((state.db.meeting_deals || []).map((r) => r.meeting_id))
  const since = Date.now() - SUGGEST_DAYS * 86400000
  const pool = [...(card.person_id ? meetingsOfPerson(card.person_id) : []), ...(card.org_id ? meetingsOfOrg(card.org_id) : [])]
  const seen = new Set()
  return pool
    .filter((m) => {
      if (seen.has(m.id) || have.has(m.id) || taken.has(m.id)) return false
      seen.add(m.id)
      return Date.parse(m.held_at) >= since
    })
    .slice(0, limit)
}

function MeetingLine({ meeting, note, children }) {
  return html`<li class="md-row">
    <a class="md-main" href=${'#/meetings/' + meeting.id}>
      <${Icon} name="meetings" size=${16} />
      <span class="md-text">
        <span class="md-title">${meeting.title}${meeting.privat ? html` <${Icon} name="lock" size=${13} />` : ''}</span>
        <span class="muted small">${fmtDate(meeting.held_at)}${note ? ' · ' + note : ''}</span>
      </span>
    </a>
    ${children}
  </li>`
}

export function CardMeetings({ card }) {
  const list = meetingsOfCard(card)
  const suggestions = cardMeetingSuggestions(card)
  const noteOf = (m) => {
    const row = meetingDealRow(m.id, card.id)
    if (!row && card.meeting_id === m.id) return t('Deal entstand hier')
    return row && row.auto ? t('automatisch zugeordnet') : ''
  }
  const link = async (m) => {
    const row = await linkMeetingDeal(m, card.id)
    if (row) toast(t('Meeting „{title}“ zugeordnet.', { title: m.title }))
  }
  const unlink = async (m) => {
    const row = meetingDealRow(m.id, card.id)
    if (!(await unlinkMeetingDeal(row))) return
    toast(t('Meeting „{title}“ gelöst.', { title: m.title }), {
      action: { label: t('Rückgängig'), run: () => linkMeetingDeal(getMeeting(m.id), card.id) },
    })
  }
  return html`<h3 class="deal-section-title" id="deal-sec-meetings-t">${t('Meetings')}</h3>
    ${list.length
      ? html`<ul class="md-list">
          ${list.map(
            (m) => html`<${MeetingLine} key=${m.id} meeting=${m} note=${noteOf(m)}>
              ${meetingDealRow(m.id, card.id) &&
              !meetingReadOnly(m) &&
              html`<button type="button" class="icon-btn small" aria-label=${t('Meeting lösen')} title=${t('Meeting lösen')} onClick=${() => unlink(m)}>
                <${Icon} name="x" size=${16} />
              </button>`}
            <//>`
          )}
        </ul>`
      : html`<${Empty}>${t('Noch kein Meeting zugeordnet.')}<//>`}
    ${suggestions.length > 0 &&
    html`<div class="md-suggest">
      <div class="md-sub">${t('Meetings mit diesem Kontakt oder dieser Firma')}</div>
      <ul class="md-list">
        ${suggestions.map(
          (m) => html`<${MeetingLine} key=${m.id} meeting=${m}>
            <button type="button" class="btn btn-small" onClick=${() => link(m)}><${Icon} name="plus" size=${14} /> ${t('Zuordnen')}</button>
          <//>`
        )}
      </ul>
    </div>`}`
}
// Ob der Abschnitt im Deal überhaupt erscheint
export const cardHasMeetings = (card) => meetingsOfCard(card).length > 0 || cardMeetingSuggestions(card).length > 0
