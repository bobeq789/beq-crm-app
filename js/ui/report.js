// Tätigkeitsbericht je Person (Wunsch und Entscheidungen vom 07.12.2026): nur Admins, auf der Seite
// „Team“ im Reiter „Tätigkeitsbericht“. Person (alle aus dem Team) und Zeitraum wählen, oben die
// Zahlen, darunter jede Tätigkeit nach Tagen. „Als PDF“ druckt nur den Bericht (Druckdialog des
// Browsers, dort „Als PDF sichern“), ohne Zusatzsoftware, auch am Handy.
// Inhalt: Deals, Aktivitäten, Notizen (mit Text), Anrufe und Meetings mit den ersten 3 bis 4 Sätzen
// der Zusammenfassung (seit 07.12.2026, private nur, wenn ich sie ohnehin sehe), Termine aus den
// Kalendern der Person (Wunsch vom 15.12.2026, nur Titel, Zeit, Dauer, Antwort, Zahl der Gäste, nur
// wenn ich ihre Kalender sehen darf: sie selbst, ihr Teamlead, der Super-Admin). Nie Mails (auch
// nicht als Anzahl, harte Regel), nie Transkripte oder Chat. Rechnung in lib/report.js.
import { html, render, useState, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtEuro, fmtTime, todayStr, addDays, norm, local } from '../lib/util.js'
import { buildReport, periodBounds, timeSummary, coResponsible } from '../lib/report.js'
import { hm } from '../lib/zeiten.js'
import { state, isAdmin, myEmail, memberName, memberShort, getCard, getPerson, getOrg, activityKind, resultsFor, fetchReportEvents, fetchReportMeetings, fetchReportCalendar, canSeeCalendarsOf, calendarScopeOf } from '../store.js'
import { openCard, openEvent, navigate } from '../router.js'
import { Tile, Empty, Field, Segmented, Avatar } from './common.js'
import { fmtSeconds } from './calls.js'
import { t, isEnglish, stageLabel, locale } from '../i18n.js'
import { SETTINGS } from '../settings.js'

const PRIO = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' }
const NOTE_MAX = 600
const quote = (x) => (isEnglish() ? `“${x}”` : `„${x}“`)
const longDate = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })
const dayHead = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// Zeiträume zum Antippen (Woche beginnt am Montag)
export function presetRange(key, today = todayStr()) {
  const d = new Date(today + 'T12:00:00')
  const monday = addDays(today, -((d.getDay() + 6) % 7))
  const first = today.slice(0, 8) + '01'
  const prevMonthEnd = addDays(first, -1)
  switch (key) {
    case 'letzte_woche':
      return { from: addDays(monday, -7), to: addDays(monday, -1) }
    case 'monat':
      return { from: first, to: today }
    case 'letzter_monat':
      return { from: prevMonthEnd.slice(0, 8) + '01', to: prevMonthEnd }
    case 'woche':
    default:
      return { from: monday, to: today }
  }
}
const PRESETS = [
  { value: 'woche', label: 'Diese Woche' },
  { value: 'letzte_woche', label: 'Letzte Woche' },
  { value: 'monat', label: 'Dieser Monat' },
  { value: 'letzter_monat', label: 'Letzter Monat' },
  { value: 'eigen', label: 'Eigener Zeitraum' },
]

// Wer im Bericht ausgewählt werden kann: alle aus dem Team ohne Gäste, auch nicht mehr aktive
export function reportPeople() {
  return state.db.team_members
    .filter((m) => m.role !== 'gast')
    .slice()
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'de'))
}

// Eine Tätigkeit als kurzer Satz (was) und Ergänzung (detail)
export function itemText(i, me) {
  const d = i.detail || ''
  const who = (x) => memberName(x) || x
  if (i.group === 'deal') {
    switch (i.kind) {
      case 'angelegt':
        return { what: t('Deal angelegt') }
      case 'spalte':
        return { what: t('Verschoben nach {q}', { q: quote(stageLabel(d)) }) }
      case 'projekt':
        return { what: t('In die Pipeline {q} verschoben', { q: quote(d) }) }
      case 'zustaendig':
        if (!d) return { what: t('Zuständigkeit entfernt') }
        return { what: norm(d) === norm(me) ? t('Sich selbst zuständig gemacht') : t('{person} zuständig gemacht', { person: who(d) }) }
      case 'mitzustaendig_dazu':
        return { what: t('{person} als weitere zuständige Person eingetragen', { person: who(d) }) }
      case 'mitzustaendig_weg':
        return { what: t('{person} als weitere zuständige Person ausgetragen', { person: who(d) }) }
      case 'dringlichkeit':
        return { what: d ? t('Dringlichkeit auf {p} gesetzt', { p: t(PRIO[d] || d) }) : t('Dringlichkeit entfernt') }
      case 'faelligkeit':
        return { what: d ? t('Fälligkeit auf {date} gesetzt', { date: fmtDate(d) }) : t('Fälligkeit entfernt') }
      case 'titel':
        return { what: t('Titel geändert') }
      case 'archiv':
        return { what: d === 'archiviert' ? t('Archiviert') : t('Aus dem Archiv geholt') }
      case 'datei':
        return { what: t('Datei {q} hochgeladen', { q: quote(d) }) }
      case 'gewonnen':
        return { what: t('Deal gewonnen'), detail: i.value_cents ? fmtEuro(i.value_cents) : '' }
      case 'verloren':
        return { what: t('Deal verloren') }
      default:
        return { what: t('Deal geändert') }
    }
  }
  if (i.group === 'notiz') {
    const text = String(i.text || '').trim()
    return { what: t('Notiz geschrieben'), detail: text.length > NOTE_MAX ? text.slice(0, NOTE_MAX).trimEnd() + ' …' : text, note: true }
  }
  if (i.group === 'zeit') {
    const meta = [t('{von} bis {bis}', { von: fmtTime(i.at), bis: fmtTime(i.ende) }), i.quelle === 'timer' ? t('mit der Uhr') : ''].filter(Boolean).join(' · ')
    return { what: t('{d} Std. erfasst', { d: hm(i.minuten) }), meta, detail: i.notiz || '' }
  }
  if (i.group === 'termin') {
    const days = i.ganztaegig && i.ende ? Math.round((new Date(i.ende) - new Date(i.at)) / 86400000) : 1
    const when = i.ganztaegig
      ? days > 1
        ? t('ganztägig bis {date}', { date: fmtDate(addDays(i.at.slice(0, 10), days - 1)) })
        : t('ganztägig')
      : i.ende
        ? t('{von} bis {bis}', { von: fmtTime(i.at), bis: fmtTime(i.ende) })
        : ''
    const answer = { organisiert: t('organisiert'), accepted: t('zugesagt'), tentative: t('vielleicht'), needsAction: t('nicht beantwortet') }[i.kind] || ''
    const meta = [when, i.minuten ? t('{n} Minuten', { n: i.minuten }) : '', answer, i.gaeste === 1 ? t('mit 1 Gast') : i.gaeste > 1 ? t('mit {n} Gästen', { n: i.gaeste }) : '']
      .filter(Boolean)
      .join(' · ')
    return { what: t('Termin {q}', { q: quote(i.titel || t('[ohne Titel]')) }), meta }
  }
  if (i.group === 'meeting') {
    const what = i.kind === 'angelegt' ? t('Meeting {q}', { q: quote(i.titel) }) : t('Am Meeting {q} teilgenommen', { q: quote(i.titel) })
    const meta = [i.dauer ? t('{n} Minuten', { n: i.dauer }) : '', i.privat ? t('privat') : ''].filter(Boolean).join(' · ')
    return { what, meta, detail: i.summary || t('Keine Zusammenfassung vorhanden.'), note: true }
  }
  // Aktivitäten und Anrufe
  const kind = activityKind(i.art).label
  const title = i.titel && i.titel !== kind ? i.titel : ''
  if (i.kind === 'geplant') return { what: t('{kind} geplant für {date}', { kind, date: fmtDate(i.faellig) }), detail: title }
  const result = i.ergebnis ? (resultsFor(i.art).find((r) => r.value === i.ergebnis) || {}).label : ''
  const parts = [title, result]
  if (i.anruf) {
    parts.push(i.anruf.richtung === 'ein' ? t('eingehend') : t('ausgehend'))
    if (i.anruf.gespraech_s) parts.push(fmtSeconds(i.anruf.gespraech_s))
    parts.push(t('über CloudTalk'))
  }
  return { what: t('{kind} erledigt', { kind }), detail: parts.filter(Boolean).join(' · ') }
}

// Wofür: Deal, sonst Kontakt, sonst Firma
function target(i) {
  if (i.group === 'meeting') return { type: 'meeting', id: i.meeting_id, label: t('Meeting öffnen') }
  // Termin öffnen nur, wenn er in den geladenen Terminen liegt (das Fenster sucht dort)
  if (i.group === 'termin') return (state.db.events || []).some((e) => e.id === i.event_id) ? { type: 'event', id: i.event_id, label: t('Termin öffnen') } : null
  const card = i.card_id ? getCard(i.card_id) : null
  if (card) return { type: 'card', id: card.id, label: card.title }
  if (i.card_id) return { type: 'none', label: t('[Deal nicht sichtbar]') }
  const p = i.person_id ? getPerson(i.person_id) : null
  if (p) return { type: 'person', id: p.id, label: p.name }
  const o = i.org_id ? getOrg(i.org_id) : null
  if (o) return { type: 'org', id: o.id, label: o.name }
  return null
}

function Target({ tg, links }) {
  if (!tg) return ''
  if (!links || tg.type === 'none') return html`<span class="rp-target">${tg.label}</span>`
  const go = () => (tg.type === 'card' ? openCard(tg.id) : tg.type === 'event' ? openEvent(tg.id) : navigate((tg.type === 'person' ? '/kontakte/' : tg.type === 'meeting' ? '/meetings/' : '/firmen/') + tg.id))
  return html`<button type="button" class="rp-target ct-link" onClick=${go}>${tg.label}</button>`
}

function Stat({ label, value, sub }) {
  return html`<div class="rp-stat">
    <span class="rp-stat-value">${value}</span>
    <span class="rp-stat-label">${label}</span>
    ${sub && html`<span class="rp-stat-sub">${sub}</span>`}
  </div>`
}

function artSummary(byArt) {
  const order = ['anruf', 'termin', 'mail', 'aufgabe', 'wiedervorlage']
  return order
    .filter((a) => byArt[a])
    .map((a) => `${byArt[a]} ${activityKind(a).label}`)
    .join(', ')
}

// Zeiten (71_zeiten.sql): Summen je Deal, je Woche (ab Montag, nur bei mehr als einer) und je Tag
function TimeSummary({ report, links }) {
  const sum = timeSummary(report.items)
  const row = (label, minuten, key) => html`<tr key=${key}><td>${label}</td><td>${t('{d} Std.', { d: hm(minuten) })}</td></tr>`
  return html`<section class="rp-time-sum time-sum" aria-label=${t('Erfasste Zeit')}>
    <h3 class="rp-day-head rp-sum-head">${t('Erfasste Zeit')} <span class="muted">${t('{d} Std.', { d: hm(sum.total) })}</span></h3>
    <div class="time-sum-grid">
      <div>
        <h4>${t('Je Deal')}</h4>
        <table><tbody>
          ${sum.byDeal.map((x) => {
            const card = getCard(x.card_id)
            const label = !card ? t('[Deal nicht sichtbar]') : links ? html`<button type="button" class="ct-link rp-target" onClick=${() => openCard(card.id)}>${card.title}</button>` : card.title
            return row(label, x.minuten, x.card_id)
          })}
        </tbody></table>
      </div>
      ${sum.byWeek.length > 1 &&
      html`<div>
        <h4>${t('Je Woche')}</h4>
        <table><tbody>${sum.byWeek.map((x) => row(t('Woche ab {date}', { date: fmtDate(x.week) }), x.minuten, x.week))}</tbody></table>
      </div>`}
      <div>
        <h4>${t('Je Tag')}</h4>
        <table><tbody>${sum.byDay.map((x) => row(fmtDate(x.day), x.minuten, x.day))}</tbody></table>
      </div>
    </div>
  </section>`
}

// Deals, bei denen die Person mit zuständig ist (Wunsch vom 17.12.2026, coResponsible() in
// lib/report.js): Stand je Deal im Zeitraum, Überfälliges und Deals ohne Bewegung zuerst
const CO_LABEL = { ueberfaellig: 'Überfällig', ruhig: 'Ohne Bewegung', bewegt: 'In Bewegung', erledigt: 'Erledigt' }
function coStateText(r) {
  if (r.status === 'erledigt') return t('Erledigt am {date}', { date: fmtDate(r.doneAt) })
  if (r.status === 'ueberfaellig') {
    const a = r.ueberfaellig
    const main = a
      ? t('{kind} {q} seit {date} überfällig', { kind: activityKind(a.art).label, q: quote(a.titel || activityKind(a.art).label), date: fmtDate(a.faellig) })
      : t('Deal seit {date} fällig', { date: fmtDate(r.dealFaellig) })
    const more = r.weitere === 1 ? t('1 weitere überfällige Aktivität') : r.weitere > 1 ? t('{n} weitere überfällige Aktivitäten', { n: r.weitere }) : ''
    return [main, more].filter(Boolean).join(' · ')
  }
  const last = r.lastAt ? t('zuletzt am {date}', { date: fmtDate(r.lastAt) }) : ''
  if (r.status === 'ruhig') return [t('Im Zeitraum nichts passiert'), last].filter(Boolean).join(', ')
  const next = r.naechste ? t('Nächster Schritt: {kind} {date}', { kind: activityKind(r.naechste.art).label, date: r.naechste.faellig ? t('am {date}', { date: fmtDate(r.naechste.faellig) }) : t('ohne Datum') }) : t('Kein nächster Schritt geplant')
  return [last ? t('Zuletzt bewegt am {date}', { date: fmtDate(r.lastAt) }) : '', next].filter(Boolean).join(' · ')
}

function CoResponsible({ co, links, name }) {
  if (!co || !co.total) return ''
  const parts = [
    co.ueberfaellig ? t('{n} überfällig', { n: co.ueberfaellig }) : '',
    co.ruhig ? t('{n} ohne Bewegung', { n: co.ruhig }) : '',
    co.bewegt ? t('{n} in Bewegung', { n: co.bewegt }) : '',
    co.erledigt ? t('{n} erledigt', { n: co.erledigt }) : '',
  ].filter(Boolean)
  return html`<section class="rp-co" aria-label=${t('Mit zuständig')}>
    <h3 class="rp-day-head rp-sum-head">${t('Mit zuständig')} <span class="muted">${co.total === 1 ? t('1 Deal') : t('{n} Deals', { n: co.total })} · ${parts.join(', ')}</span></h3>
    <p class="muted small rp-co-intro">${t('Deals, bei denen {name} als weitere zuständige Person eingetragen ist, mit ihrem Stand im Zeitraum.', { name })}</p>
    <ul class="rp-list">
      ${co.rows.map((r) => {
        const card = getCard(r.card_id)
        const title = links && card ? html`<button type="button" class="rp-target ct-link" onClick=${() => openCard(card.id)}>${r.titel}</button>` : r.titel
        const holder = r.zustaendig ? memberName(r.zustaendig) || r.zustaendig : t('niemand')
        return html`<li class=${'rp-co-item rp-co-' + r.status} key=${r.card_id}>
          <span class=${'badge rp-co-badge' + (r.status === 'ueberfaellig' ? ' due-overdue' : r.status === 'erledigt' ? ' termin-won' : r.status === 'ruhig' ? ' rp-co-quiet' : '')}>${t(CO_LABEL[r.status])}</span>
          <span class="rp-what">
            <strong>${title}</strong>
            <span class="rp-for muted"> · ${t('zuständig {person}', { person: holder })}${r.zustaendig ? html` <span class="rp-co-short">(${memberShort(r.zustaendig)})</span>` : ''} · ${r.pipeline} / ${stageLabel(r.spalte)}</span>
            <span class="rp-detail">${coStateText(r)}</span>
          </span>
        </li>`
      })}
    </ul>
  </section>`
}

// Der Bericht selbst, auf der Seite (mit Links) und im Druck (ohne)
// calendar: true, wenn die Termine der Person drin sind, false, wenn ich ihre Kalender nicht sehen darf
export function ReportDoc({ report, co = null, email, from, to, links = true, calendar = false, createdAt = new Date().toISOString() }) {
  const s = report.stats
  const name = memberName(email) || email
  return html`<article class="rp-doc">
    <header class="rp-head">
      <span class="kicker">${t('Tätigkeitsbericht')}</span>
      <h2 class="rp-name">${name}</h2>
      <p class="rp-meta">${t('{von} bis {bis}', { von: longDate(from), bis: longDate(to) })}</p>
      <p class="rp-meta muted small">${t('Erstellt am {zeit} von {person}', { zeit: new Date(createdAt).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }), person: memberName(myEmail()) || myEmail() })}</p>
    </header>

    <section class="rp-stats" aria-label=${t('Zusammenfassung')}>
      <${Stat} label=${t('Deals angelegt')} value=${s.dealsCreated} />
      <${Stat} label=${t('Deals verschoben')} value=${s.dealsMoved} sub=${t('Spalte oder Pipeline')} />
      <${Stat} label=${t('An andere vergeben')} value=${s.dealsGiven} />
      <${Stat} label=${t('Gewonnen')} value=${s.won} sub=${s.wonCents ? fmtEuro(s.wonCents) : s.lost ? t('{n} verloren', { n: s.lost }) : ''} />
      <${Stat} label=${t('Aktivitäten erledigt')} value=${s.actsDone} sub=${artSummary(s.byArt)} />
      <${Stat} label=${t('Aktivitäten geplant')} value=${s.actsPlanned} />
      <${Stat}
        label=${t('Anrufe')}
        value=${s.calls}
        sub=${[s.calls ? t('{n} erreicht', { n: s.reached }) : '', s.talkSeconds ? t('{zeit} Gesprächszeit über CloudTalk', { zeit: fmtSeconds(s.talkSeconds) }) : ''].filter(Boolean).join(', ')}
      />
      <${Stat} label=${t('Notizen')} value=${s.notes} />
      <${Stat} label=${t('Meetings')} value=${s.meetings} sub=${s.meetingMinutes ? t('{n} Minuten', { n: s.meetingMinutes }) : ''} />
      ${calendar && html`<${Stat} label=${t('Termine im Kalender')} value=${s.termine} sub=${[s.terminMinutes ? t('{d} Std.', { d: hm(s.terminMinutes) }) : '', s.termineAllDay ? (s.termineAllDay === 1 ? t('1 ganztägig') : t('{n} ganztägig', { n: s.termineAllDay })) : ''].filter(Boolean).join(', ')} />`}
      ${s.timeMinutes > 0 && html`<${Stat} label=${t('Erfasste Zeit')} value=${t('{d} Std.', { d: hm(s.timeMinutes) })} sub=${s.timeEntries === 1 ? t('1 Eintrag') : t('{n} Einträge', { n: s.timeEntries })} />`}
      ${co && co.total > 0 && html`<${Stat} label=${t('Mit zuständig')} value=${co.total} sub=${[co.ueberfaellig ? t('{n} überfällig', { n: co.ueberfaellig }) : '', co.ruhig ? t('{n} ohne Bewegung', { n: co.ruhig }) : ''].filter(Boolean).join(', ')} />`}
      <${Stat} label=${t('Tage mit Tätigkeiten')} value=${s.activeDays} />
    </section>

    <${CoResponsible} co=${co} links=${links} name=${name} />

    ${s.timeMinutes > 0 && html`<${TimeSummary} report=${report} links=${links} />`}

    ${report.days.length === 0
      ? html`<p class="rp-empty muted">${t('In diesem Zeitraum gibt es keine Tätigkeiten im CRM.')}</p>`
      : report.days.map(
          (day) => html`<section class="rp-day" key=${day.day}>
            <h3 class="rp-day-head">${dayHead(day.day)} <span class="muted">${day.items.length === 1 ? t('1 Tätigkeit') : t('{n} Tätigkeiten', { n: day.items.length })}</span></h3>
            <ul class="rp-list">
              ${day.items.map((i) => {
                const x = itemText(i, email)
                const tg = target(i)
                return html`<li class=${'rp-item rp-' + i.group} key=${i.id}>
                  <span class="rp-time">${fmtTime(i.at)}</span>
                  <span class="rp-what">
                    <strong>${x.what}</strong>${i.via === 'claude' ? html` <span class="via-claude">${t('über Claude')}</span>` : ''}${i.ueber ? html` <span class="via-claude">${t('über {wer}', { wer: memberName(i.ueber) || i.ueber })}</span>` : ''}${i.durch ? html` <span class="via-claude">${t('erledigt von {wer}', { wer: memberName(i.durch) || i.durch })}</span>` : ''}
                    ${x.meta && html`<span class="rp-for muted"> · ${x.meta}</span>`}
                    ${tg && (links || (tg.type !== 'meeting' && tg.type !== 'event')) && html`<span class="rp-for"> · <${Target} tg=${tg} links=${links} /></span>`}
                    ${x.detail && html`<span class=${'rp-detail' + (x.note ? ' rp-note' : '')}>${x.detail}</span>`}
                  </span>
                </li>`
              })}
            </ul>
          </section>`
        )}
    <p class="rp-foot muted small">${t('Enthält Deals, Aktivitäten, Notizen, Anrufe, erfasste Zeiten und Meetings (gekürzte Zusammenfassung) aus dem CRM. „Mit zuständig“ zeigt den heutigen Stand der Zuständigkeit. Mails, Transkripte und Chat sind nicht enthalten. Private Meetings stehen nur drin, wenn du sie selbst sehen darfst.')}</p>
    <p class="rp-foot rp-cal-foot muted small">
      ${calendar
        ? t('Termine: aus den im CRM verbundenen Kalendern, die schon begonnen haben. Aus dem eigenen Kalender alle außer abgesagten, aus anderen Kalendern nur mit Einladung. Nur Titel, Zeit und Zahl der Gäste. Ob jemand wirklich teilgenommen hat, weiß der Kalender nicht.')
        : t('Termine aus dem Kalender sind nicht enthalten. Die Kalender von {name} sehen nur die Person selbst, ihr Teamlead und der Super-Admin.', { name })}
    </p>
  </article>`
}

// Nur den Bericht drucken: eigener Bereich direkt unter <body>, alles andere blendet styles.css aus
export function printReport(props) {
  let root = document.getElementById('print-root')
  if (!root) {
    root = document.createElement('div')
    root.id = 'print-root'
    document.body.appendChild(root)
  }
  render(html`<${ReportDoc} ...${props} links=${false} />`, root)
  const title = document.title
  const name = memberName(props.email) || props.email
  // Der Titel wird im Druckdialog zum Dateinamen des PDF
  document.title = t('Tätigkeitsbericht {name} {von} bis {bis}', { name, von: props.from, bis: props.to })
  document.body.classList.add('print-report')
  const done = () => {
    document.body.classList.remove('print-report')
    document.title = title
    render(null, root)
  }
  window.addEventListener('afterprint', done, { once: true })
  window.print()
}

export function ActivityReport({ initialEmail = '' }) {
  const people = reportPeople()
  const [email, setEmail] = useState(() => norm(initialEmail) || local.get('beqcrm-bericht-person') || norm(myEmail()))
  const [preset, setPreset] = useState(() => local.get('beqcrm-bericht-zeitraum') || 'woche')
  const [range, setRange] = useState(() => presetRange(preset === 'eigen' ? 'woche' : preset))
  const [events, setEvents] = useState(null)
  const [meetings, setMeetings] = useState([])
  const [calRows, setCalRows] = useState([])
  const [error, setError] = useState(false)
  const valid = range.from && range.to && range.from <= range.to

  useEffect(() => {
    if (initialEmail) setEmail(norm(initialEmail))
  }, [initialEmail])

  useEffect(() => {
    if (!isAdmin() || !email || !valid) return
    let stale = false
    setEvents(null)
    setError(false)
    const b = periodBounds(range.from, range.to)
    const withCalendar = canSeeCalendarsOf(email)
    Promise.all([fetchReportEvents(email, b.startIso, b.endIso), fetchReportMeetings(b.startIso, b.endIso), withCalendar ? fetchReportCalendar(b.startIso, b.endIso) : []])
      .then(([list, ms, cal]) => {
        if (stale) return
        setMeetings(ms || [])
        setCalRows(cal || [])
        setEvents(list || [])
      })
      .catch(() => !stale && setError(true))
    return () => {
      stale = true
    }
  }, [email, range.from, range.to])

  if (!isAdmin()) return html`<${Empty}>${t('Den Tätigkeitsbericht sehen nur Admins.')}<//>`

  const choosePreset = (v) => {
    setPreset(v)
    local.set('beqcrm-bericht-zeitraum', v)
    if (v !== 'eigen') setRange(presetRange(v))
  }
  const choosePerson = (v) => {
    setEmail(v)
    local.set('beqcrm-bericht-person', v)
  }
  const calendar = canSeeCalendarsOf(email)
  const termine = calendar ? { rows: calRows, ...calendarScopeOf(email) } : null
  const report =
    events && valid
      ? buildReport({ email, from: range.from, to: range.to, events, cards: state.db.cards || [], activities: state.db.aktivitaeten || [], notes: state.db.notes || [], deals: state.db.deals || [], meetings, zeiten: state.db.zeiten || [], termine, also: (SETTINGS.reportAlso || {})[norm(email)] || [] })
      : null

  const co = valid
    ? coResponsible({ email, from: range.from, to: range.to, cards: state.db.cards || [], stages: state.db.stages || [], projects: state.db.projects || [], activities: state.db.aktivitaeten || [], notes: state.db.notes || [], zeiten: state.db.zeiten || [] })
    : null

  return html`<div class="rp">
    <${Tile} title="Tätigkeitsbericht" cls="rp-controls">
      <div class="rp-form">
        <${Field} label="Person" htmlFor="rp-person">
          <select id="rp-person" value=${email} onChange=${(e) => choosePerson(e.target.value)}>
            ${!people.some((m) => norm(m.email) === email) && html`<option value=${email}>${memberName(email) || email}</option>`}
            ${people.map((m) => html`<option value=${norm(m.email)} key=${m.email}>${m.name}${m.active ? '' : ' ' + t('(nicht mehr aktiv)')}</option>`)}
          </select>
        <//>
        <div class="rp-period">
          <span class="field-label">${t('Zeitraum')}</span>
          <${Segmented} label="Zeitraum" options=${PRESETS} value=${preset} onChange=${choosePreset} />
          ${preset === 'eigen' &&
          html`<div class="rp-dates">
            <label>${t('Von')} <input type="date" value=${range.from} max=${range.to || undefined} onInput=${(e) => setRange({ ...range, from: e.target.value })} /></label>
            <label>${t('Bis')} <input type="date" value=${range.to} min=${range.from || undefined} onInput=${(e) => setRange({ ...range, to: e.target.value })} /></label>
          </div>`}
        </div>
      </div>
      <div class="rp-actions">
        <button type="button" class="btn btn-primary" disabled=${!report} onClick=${() => printReport({ report, co, email, from: range.from, to: range.to, calendar })}>
          <${Icon} name="file" size=${16} /> ${t('Als PDF')}
        </button>
        <span class="muted small">${t('Öffnet den Druckdialog. Dort „Als PDF sichern“ wählen.')}</span>
      </div>
    <//>

    ${!valid
      ? html`<${Empty}>${t('Bitte einen gültigen Zeitraum wählen.')}<//>`
      : error
        ? html`<p class="form-error">${t('Der Bericht lässt sich gerade nicht laden. Bitte gleich noch einmal versuchen.')}</p>`
        : !report
          ? html`<p class="muted">${t('Wird geladen …')}</p>`
          : html`<div class="rp-preview"><${ReportDoc} report=${report} co=${co} email=${email} from=${range.from} to=${range.to} calendar=${calendar} /></div>`}
  </div>`
}
