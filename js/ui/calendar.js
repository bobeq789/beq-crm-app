// Kalender: Woche als Raster (am Rechner Montag bis Sonntag, auf dem Handy drei Tage), Liste nach Tagen,
// Termin-Details und „Neuer Termin“. Seit 62_termin_bearbeiten.sql (Wunsch vom 06.12.2026) legt das CRM
// Termine in eigenen und gemeinsamen Kalendern selbst an, ändert und löscht sie und antwortet auf
// Einladungen (Dienst „google-kalender“). Kalender von Kollegen und Abos bleiben nur lesbar.
import { html, useState, useEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import {
  local,
  ymd,
  fmtDate,
  fmtDateLong,
  fmtTime,
  fmtTimeRange,
  startOfWeek,
  addDaysDate,
  isoWeek,
  sameDay,
  htmlToText,
  googleCalendarUrl,
  mapsHref,
  MONTHS_LONG,
  WEEKDAYS_SHORT,
  firstName,
  norm,
} from '../lib/util.js'
import {
  state,
  calendars,
  getEvent,
  member,
  memberName,
  personByEmail,
  meetingForEvent,
  insert,
  myEmail,
  activeMembers,
  openDialog,
  closeDialog,
  promptDialog,
  toast,
  writableCalendars,
  eventRights,
  eventGuests,
  isSeriesEvent,
  calendarAction,
  findEvent,
  eventCard,
  getCard,
} from '../store.js'
import { closeEvent, openEvent, navigate, openCard } from '../router.js'
import { PageHead, Empty, Dot, shownColor, Field, Modal, LinkText, Segmented, useIsMobile, dialogKinds, brandSafe, useOverlay } from './common.js'
import { t, isEnglish } from '../i18n.js'

const HOUR_PX = 48
const VIEW_KEY = 'beqcrm-cal-view'
const HIDDEN_KEY = 'beqcrm-cal-hidden'

// Schriftfarbe passend zur Kalenderfarbe (alle Farben aus der Palette)
function textOn(color) {
  const c = String(color || '').replace('#', '')
  if (c.length !== 6) return '#0F1223'
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return lum > 0.45 ? '#0F1223' : '#FFFFFF'
}

const visibleEvents = (hidden) => state.db.events.filter((e) => e.status !== 'cancelled' && !hidden.has(e.calendar_id))

// Termine, die an einem Tag liegen (auch mehrtägige und ganztägige)
function eventsOnDay(list, day) {
  const start = new Date(day)
  start.setHours(0, 0, 0, 0)
  const end = addDaysDate(start, 1)
  return list.filter((e) => {
    const s = new Date(e.start_at)
    const en = e.end_at ? new Date(e.end_at) : new Date(s.getTime() + 30 * 60000)
    return s < end && en > start
  })
}

// Überlappende Termine nebeneinander anordnen
function layoutDay(events) {
  const sorted = [...events].sort((a, b) => a.start_at.localeCompare(b.start_at))
  const placed = []
  let cluster = []
  let clusterEnd = 0
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((p) => p.col + 1))
    cluster.forEach((p) => (p.cols = cols))
    cluster = []
  }
  sorted.forEach((ev) => {
    const s = new Date(ev.start_at).getTime()
    const e = ev.end_at ? new Date(ev.end_at).getTime() : s + 30 * 60000
    if (cluster.length && s >= clusterEnd) flush()
    const used = new Set(cluster.filter((p) => p.end > s).map((p) => p.col))
    let col = 0
    while (used.has(col)) col++
    const item = { ev, start: s, end: e, col, cols: 1 }
    cluster.push(item)
    placed.push(item)
    clusterEnd = Math.max(clusterEnd, e)
  })
  flush()
  return placed
}

function EventChip({ ev, compact }) {
  const color = shownColor(ev.calendar_color || '#37BA98')
  return html`<button
    type="button"
    class=${'event-chip' + (compact ? ' compact' : '')}
    style=${{ background: color, color: textOn(color) }}
    onClick=${(e) => {
      e.stopPropagation()
      openEvent(ev.id)
    }}
  >
    <span class="event-title">${ev.title || t('(ohne Titel)')}</span>
    ${!compact && !ev.all_day && html`<span class="event-time">${fmtTimeRange(ev.start_at, ev.end_at, false)}</span>`}
  </button>`
}

// ------------------------------------------------------------
// Wochenraster
// ------------------------------------------------------------
function WeekGrid({ days, events }) {
  const scrollRef = useRef()
  const now = new Date()
  useEffect(() => {
    // Beim Öffnen auf 7 Uhr springen, mit etwas Luft, damit die Stundenzahl ganz zu sehen ist
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_PX - 12
  }, [])
  const timed = events.filter((e) => !e.all_day)
  const allDay = events.filter((e) => e.all_day)
  const hours = Array.from({ length: 24 }, (_, i) => i)

  // Klick in eine freie Stelle: neuer Termin zu dieser Zeit (auf halbe Stunden gerundet)
  const clickSlot = (day, e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const minutes = Math.max(0, Math.min(23.5 * 60, Math.floor((e.clientY - rect.top) / (HOUR_PX / 2)) * 30))
    const start = new Date(day)
    start.setHours(0, minutes, 0, 0)
    openDialog({ kind: 'new-event', start: start.toISOString() })
  }

  return html`<div class="week" style=${{ '--days': days.length }}>
    <div class="week-head">
      <div class="week-gutter"></div>
      ${days.map(
        (d) => html`<div class=${'week-day-head' + (sameDay(d, now) ? ' today' : '')}>
          <span class="wd">${WEEKDAYS_SHORT[d.getDay()]}</span>
          <span class="dn">${d.getDate()}${isEnglish() ? '' : '.'}</span>
        </div>`
      )}
    </div>
    ${allDay.length > 0 &&
    html`<div class="week-allday">
      <div class="week-gutter small muted">${t('ganztägig')}</div>
      ${days.map((d) => html`<div class="allday-cell">${eventsOnDay(allDay, d).map((ev) => html`<${EventChip} ev=${ev} compact=${true} key=${ev.id} />`)}</div>`)}
    </div>`}
    <div class="week-body" ref=${scrollRef}>
      <div class="week-grid" style=${{ height: 24 * HOUR_PX + 'px' }}>
        <div class="week-gutter hours">
          ${hours.map((h) => html`<div class="hour-label" style=${{ top: h * HOUR_PX + 'px' }}>${h > 0 ? String(h).padStart(2, '0') + ':00' : ''}</div>`)}
        </div>
        ${days.map((d) => {
          const placed = layoutDay(eventsOnDay(timed, d))
          const dayStart = new Date(d)
          dayStart.setHours(0, 0, 0, 0)
          return html`<div class="day-col" onClick=${(e) => clickSlot(d, e)}>
            ${hours.map((h) => html`<div class="hour-line" style=${{ top: h * HOUR_PX + 'px' }}></div>`)}
            ${placed.map((p) => {
              const top = Math.max(0, (p.start - dayStart.getTime()) / 60000) * (HOUR_PX / 60)
              const bottom = Math.min(24 * 60, (p.end - dayStart.getTime()) / 60000) * (HOUR_PX / 60)
              const height = Math.max(HOUR_PX / 2.4, bottom - top - 2)
              return html`<div
                class="event-slot"
                key=${p.ev.id}
                style=${{ top: top + 'px', height: height + 'px', left: (p.col / p.cols) * 100 + '%', width: 100 / p.cols + '%' }}
              >
                <${EventChip} ev=${p.ev} compact=${height < HOUR_PX * 0.9} />
              </div>`
            })}
            ${sameDay(d, now) &&
            html`<div class="now-line" style=${{ top: (now.getHours() * 60 + now.getMinutes()) * (HOUR_PX / 60) + 'px' }}></div>`}
          </div>`
        })}
      </div>
    </div>
  </div>`
}

// ------------------------------------------------------------
// Liste nach Tagen
// ------------------------------------------------------------
function EventList({ events, past }) {
  const now = new Date()
  const from = past ? addDaysDate(now, -30) : new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const to = past ? now : addDaysDate(now, 120)
  const list = events
    .filter((e) => {
      const s = new Date(e.start_at)
      const en = e.end_at ? new Date(e.end_at) : s
      return en >= from && s <= to
    })
    .sort((a, b) => (past ? b.start_at.localeCompare(a.start_at) : a.start_at.localeCompare(b.start_at)))
  if (!list.length) return html`<${Empty}>${past ? t('In den letzten 30 Tagen gab es keine Termine.') : t('Keine anstehenden Termine.')}<//>`
  const groups = []
  list.forEach((e) => {
    const key = ymd(new Date(e.start_at))
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(e)
    else groups.push({ key, items: [e] })
  })
  return html`<div class="event-list">
    ${groups.map(
      (g) => html`<section key=${g.key}>
        <h2 class="group-title">${g.key === ymd(now) ? t('Heute') + ', ' : ''}${fmtDateLong(new Date(g.items[0].start_at))}</h2>
        <ul class="row-list">
          ${g.items.map(
            (e) => html`<li key=${e.id}>
              <button type="button" class="row-link" onClick=${() => openEvent(e.id)}>
                <span class="row-time">${e.all_day ? t('ganztägig') : fmtTime(e.start_at)}</span>
                <span class="row-main">
                  <span class="row-title">${e.title || t('(ohne Titel)')}</span>
                  <span class="row-meta">
                    <span class="meta-item"><${Dot} color=${e.calendar_color} />${e.calendar_name}</span>
                    ${!e.all_day && html`<span>${fmtTimeRange(e.start_at, e.end_at, false)}</span>`}
                    ${e.location && html`<span class="muted">${e.location}</span>`}
                  </span>
                </span>
                <${Icon} name="chevron" size=${18} cls="row-chevron" />
              </button>
            </li>`
          )}
        </ul>
      </section>`
    )}
  </div>`
}

// ------------------------------------------------------------
// Kleiner Monatskalender zum Springen
// ------------------------------------------------------------
function MiniMonth({ anchor, onPick, events }) {
  const [month, setMonth] = useState(new Date(anchor.getFullYear(), anchor.getMonth(), 1))
  useEffect(() => setMonth(new Date(anchor.getFullYear(), anchor.getMonth(), 1)), [anchor.getFullYear(), anchor.getMonth()])
  const first = startOfWeek(month)
  const days = Array.from({ length: 42 }, (_, i) => addDaysDate(first, i))
  const withEvents = new Set(events.map((e) => ymd(new Date(e.start_at))))
  const weekStart = startOfWeek(anchor)
  const inWeek = (d) => d >= weekStart && d < addDaysDate(weekStart, 7)
  return html`<div class="mini-month">
    <div class="mini-head">
      <button type="button" class="icon-btn small" aria-label=${t('Vorheriger Monat')} onClick=${() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
        <${Icon} name="chevronLeft" size=${16} />
      </button>
      <span>${MONTHS_LONG[month.getMonth()]} ${month.getFullYear()}</span>
      <button type="button" class="icon-btn small" aria-label=${t('Nächster Monat')} onClick=${() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
        <${Icon} name="chevron" size=${16} />
      </button>
    </div>
    <div class="mini-grid">
      ${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => html`<span class="mini-wd">${t(w)}</span>`)}
      ${days.map(
        (d) => html`<button
          type="button"
          class=${[
            'mini-day',
            d.getMonth() !== month.getMonth() ? 'other' : '',
            sameDay(d, new Date()) ? 'today' : '',
            inWeek(d) ? 'in-week' : '',
            withEvents.has(ymd(d)) ? 'has-events' : '',
          ].join(' ')}
          aria-label=${fmtDate(ymd(d))}
          onClick=${() => onPick(d)}
        >
          ${d.getDate()}
        </button>`
      )}
    </div>
  </div>`
}

// ------------------------------------------------------------
// Seite
// ------------------------------------------------------------
export function CalendarPage() {
  const mobile = useIsMobile()
  const [view, setView] = useState(local.get(VIEW_KEY, 'woche'))
  const [hidden, setHidden] = useState(() => new Set(local.get(HIDDEN_KEY, [])))
  const [anchor, setAnchor] = useState(() => new Date())
  const [past, setPast] = useState(false)
  const cals = calendars()
  const events = visibleEvents(hidden)

  const changeView = (v) => {
    setView(v)
    local.set(VIEW_KEY, v)
  }
  const toggleCal = (id) => {
    const next = new Set(hidden)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setHidden(next)
    local.set(HIDDEN_KEY, [...next])
  }

  const days = mobile
    ? [0, 1, 2].map((i) => addDaysDate(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()), i))
    : Array.from({ length: 7 }, (_, i) => addDaysDate(startOfWeek(anchor), i))
  const step = mobile ? 3 : 7
  const title =
    view === 'liste'
      ? past
        ? t('Letzte 30 Tage')
        : t('Nächste Termine')
      : t('KW {week} · {from} bis {to}', {
          week: isoWeek(days[0]),
          from: days[0].getDate() + (isEnglish() ? '' : '.'),
          to: fmtDate(ymd(days[days.length - 1])).replace(/^\S+ /, ''),
        })

  const newEvent = () => openDialog({ kind: 'new-event' })

  if (!state.db.events.length && !cals.length) {
    return html`<div class="page">
      <${PageHead}
        kicker=${t('Kalender')}
        title=${t('Kalender')}
        actions=${html`<button type="button" class="btn btn-primary" onClick=${newEvent}><${Icon} name="plus" size=${18} /> ${t('Neuer Termin')}</button>`}
      />
      <div class="tile empty-calendar">
        <${Icon} name="calendar" size=${32} />
        <p><strong>${t('Noch kein Kalender angebunden.')}</strong></p>
        <p class="muted">${t('Sobald der Abgleich mit Google Kalender läuft, erscheinen hier die Termine aus euren Kalendern. Neue Termine kannst du trotzdem schon anlegen, sie öffnen sich in Google Kalender.')}</p>
      </div>
    </div>`
  }

  return html`<div class="page page-calendar">
    <${PageHead}
      kicker=${t('Kalender')}
      title=${title}
      actions=${html`<${Segmented}
          label=${t('Ansicht')}
          value=${view}
          onChange=${changeView}
          options=${[
            { value: 'woche', label: t('Woche') },
            { value: 'liste', label: t('Liste') },
          ]}
        />
        <button type="button" class="btn btn-primary" onClick=${newEvent}><${Icon} name="plus" size=${18} /><span class="hide-sm">${t('Neuer Termin')}</span></button>`}
    />
    <div class="calendar-layout">
      ${!mobile &&
      html`<aside class="calendar-side">
        <${MiniMonth} anchor=${anchor} events=${events} onPick=${(d) => {
          setAnchor(d)
          if (view === 'liste') changeView('woche')
        }} />
        <h3 class="side-title">${t('Kalender')}</h3>
        <ul class="cal-toggles">
          ${cals.map(
            (c) => html`<li>
              <button type="button" class=${'cal-toggle' + (hidden.has(c.id) ? ' off' : '')} aria-pressed=${!hidden.has(c.id)} onClick=${() => toggleCal(c.id)}>
                <${Dot} color=${c.color} />
                <span class="cal-name">${c.name}${c.empty && html`<span class="cal-empty-hint" title=${t('Verbunden, aber noch keine Termine im Abgleich')}>${t('verbunden, keine Termine')}</span>`}</span>
              </button>
            </li>`
          )}
        </ul>
      </aside>`}
      <div class="calendar-main">
        ${view === 'woche'
          ? html`<div class="calendar-toolbar">
                <button type="button" class="btn btn-small" onClick=${() => setAnchor(new Date())}>${t('Heute')}</button>
                <button type="button" class="icon-btn" aria-label=${t('Zurück')} onClick=${() => setAnchor(addDaysDate(anchor, -step))}><${Icon} name="chevronLeft" /></button>
                <button type="button" class="icon-btn" aria-label=${t('Weiter')} onClick=${() => setAnchor(addDaysDate(anchor, step))}><${Icon} name="chevron" /></button>
                ${mobile &&
                html`<div class="cal-toggles-inline">
                  ${cals.map(
                    (c) => html`<button type="button" class=${'cal-toggle' + (hidden.has(c.id) ? ' off' : '')} aria-pressed=${!hidden.has(c.id)} onClick=${() => toggleCal(c.id)}>
                      <${Dot} color=${c.color} /> ${String(c.id).startsWith('abo:') ? c.name : String(c.id).includes('#') ? c.name.replace(/ \([^)]*\)$/, '') : firstName(c.name)}
                    </button>`
                  )}
                </div>`}
              </div>
              <${WeekGrid} days=${days} events=${events} />`
          : html`<div class="calendar-toolbar">
                <${Segmented}
                  label=${t('Zeitraum')}
                  value=${past ? 'past' : 'next'}
                  onChange=${(v) => setPast(v === 'past')}
                  options=${[
                    { value: 'next', label: t('Ab heute') },
                    { value: 'past', label: t('Letzte 30 Tage') },
                  ]}
                />
              </div>
              <${EventList} events=${events} past=${past} />`}
      </div>
    </div>
  </div>`
}

// ------------------------------------------------------------
// Termin-Details (Fenster über der Seite, ?termin=…)
// ------------------------------------------------------------
// Antworten als Gast (62_termin_bearbeiten.sql): Wert für den Dienst und Status bei Google
const ANSWERS = [
  { value: 'zusagen', status: 'accepted', label: 'Zusagen' },
  { value: 'vielleicht', status: 'tentative', label: 'Vielleicht' },
  { value: 'absagen', status: 'declined', label: 'Absagen' },
]
const GUEST_STATUS = { accepted: 'Zugesagt', declined: 'Abgesagt', tentative: 'Vielleicht', needsAction: 'Offen' }

export function EventPanel({ id }) {
  const ev = getEvent(id)
  const [busy, setBusy] = useState(false)
  // Escape schließt nur das oberste Fenster (B14)
  useOverlay(closeEvent)

  if (!ev) {
    return html`<div class="backdrop" onClick=${closeEvent}>
      <aside class="panel" onClick=${(e) => e.stopPropagation()}>
        <div class="panel-head"><div class="kicker">${t('Termin')}</div>
          <button type="button" class="icon-btn" aria-label=${t('Schließen')} onClick=${closeEvent}><${Icon} name="x" /></button></div>
        <p class="empty">${t('Diesen Termin gibt es nicht mehr.')}</p>
      </aside>
    </div>`
  }

  const meeting = meetingForEvent(ev)
  const description = htmlToText(ev.description)
  const rights = eventRights(ev)
  const deal = eventCard(ev)
  const isAbo = String(ev.calendar_id || '').startsWith('abo:')
  const gaeste = (ev.details && ev.details.gaeste) || []
  const guestStatus = new Map(gaeste.map((g) => [norm(g.email), g.status]))
  const addContact = async (address) => {
    const guess = address.split('@')[0].split(/[._-]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    const name = await promptDialog({ title: t('Als Kontakt anlegen'), label: t('Name'), value: guess, confirmLabel: t('Anlegen') })
    if (!name) return
    const person = await insert('persons', { name, emails: [address] })
    if (!person) return
    await insert('event_persons', { event_id: ev.id, person_id: person.id })
    toast(t('„{name}“ ist jetzt ein Kontakt', { name }), { action: { label: t('Öffnen'), run: () => navigate('/kontakte/' + person.id) } })
  }
  const answer = async (value) => {
    if (busy) return
    setBusy(true)
    const res = await calendarAction('antworten', { kalender: ev.calendar_id, event_id: ev.event_id, antwort: value })
    setBusy(false)
    if (res) toast(t('Antwort gesendet: {a}', { a: t(ANSWERS.find((x) => x.value === value).label) }))
  }
  const myAnswer = (ANSWERS.find((x) => x.status === rights.status) || {}).value || null
  // Nur lesen: warum (Abo, Kalender von Kollegen, Termin von jemand anderem)
  let readOnly = null
  if (isAbo) readOnly = t('Aus einem abonnierten Kalender. Das CRM liest ihn nur, ändern kannst du den Termin dort, wo der Kalender herkommt.')
  else if (rights.calendar && !rights.edit) readOnly = t('Diesen Termin hat {who} angelegt. Ändern kann ihn nur diese Person.', { who: (member(ev.organizer) && memberName(ev.organizer)) || personName(ev.organizer) || ev.organizer || t('jemand anderes') })
  else if (!rights.calendar && writableCalendars().length) readOnly = t('Aus dem Kalender von Kollegen. Ändern kannst du Termine nur in deinen eigenen und in gemeinsamen Kalendern.')

  return html`<div class="backdrop" onClick=${closeEvent}>
    <aside class="panel" role="dialog" aria-modal="true" aria-label=${t('Termin {title}', { title: ev.title || '' })} onClick=${(e) => e.stopPropagation()}>
      <div class="panel-head">
        <div class="kicker"><${Dot} color=${ev.calendar_color} />${t('Termin')} · ${brandSafe(ev.calendar_name)}</div>
        <button type="button" class="icon-btn" aria-label=${t('Schließen')} onClick=${closeEvent}><${Icon} name="x" /></button>
      </div>
      <div class="panel-body">
        <h2 class="panel-title">${ev.title || t('(ohne Titel)')}</h2>
        <p class="event-when">
          <${Icon} name="clock" size=${18} />
          ${fmtDateLong(new Date(ev.start_at))}, ${fmtTimeRange(ev.start_at, ev.end_at, ev.all_day)}
          ${isSeriesEvent(ev) && html`<span class="muted small">· ${t('Serie')}</span>`}
        </p>
        ${readOnly && html`<p class="muted small">${readOnly}</p>`}
        ${deal &&
        html`<p class="event-deal">
          <${Icon} name="board" size=${18} />
          <button type="button" class="link-btn" onClick=${() => openCard(deal.id)}>${t('Deal „{title}“', { title: deal.title })}</button>
        </p>`}
        ${ev.location &&
        html`<p class="event-where">
          <${Icon} name="place" size=${18} />
          ${/^https?:\/\//.test(ev.location)
            ? html`<a href=${ev.location} target="_blank" rel="noopener noreferrer">${ev.location}</a>`
            : html`<a href=${mapsHref(ev.location)} target="_blank" rel="noopener noreferrer">${ev.location}</a>`}
        </p>`}
        ${rights.answer &&
        html`<div class="event-answer">
          <span class="muted small">${rights.own[0] && rights.own[0] !== norm(myEmail()) ? t('Antwort für {box}', { box: rights.own[0] }) : t('Deine Antwort')}</span>
          <${Segmented} label=${t('Deine Antwort')} value=${myAnswer} onChange=${answer} options=${ANSWERS} />
        </div>`}
        <div class="quick-actions">
          ${ev.meet_url &&
          html`<a class="btn btn-primary" href=${ev.meet_url} target="_blank" rel="noopener noreferrer"><${Icon} name="video" size=${18} /> ${t('Beitreten')}</a>`}
          ${rights.edit &&
          html`<button type="button" class="btn" onClick=${() => openDialog({ kind: 'event-edit', id: ev.id })}><${Icon} name="edit" size=${18} /> ${t('Bearbeiten')}</button>`}
          ${(rights.edit || rights.answer) &&
          html`<button type="button" class="btn" onClick=${() => openDialog({ kind: 'event-invite', id: ev.id })}><${Icon} name="plus" size=${18} /> ${t('Teilnehmer einladen')}</button>`}
          ${rights.edit &&
          html`<button type="button" class="btn" onClick=${() => openDialog({ kind: 'event-owner', id: ev.id })}><${Icon} name="account" size=${18} /> ${t('Inhaber ändern')}</button>`}
          ${meeting && html`<a class="btn" href=${'#/meetings/' + meeting.id}><${Icon} name="meetings" size=${18} /> ${t('Zusammenfassung')}</a>`}
          ${ev.html_link &&
          html`<a class="btn" href=${ev.html_link} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${18} /> ${t('In Google Kalender')}</a>`}
          ${rights.edit &&
          html`<button type="button" class="btn btn-danger-text" onClick=${() => openDialog({ kind: 'event-delete', id: ev.id })}><${Icon} name="trash" size=${18} /> ${t('Löschen')}</button>`}
        </div>

        <h3 class="section-title">${t('Teilnehmer')}</h3>
        ${(ev.attendees || []).length
          ? html`<div class="chips">
              ${ev.attendees.map((address) => {
                const status = guestStatus.get(norm(address))
                const mark = status && status !== 'needsAction' ? html`<span class=${'guest-status guest-' + status} title=${t(GUEST_STATUS[status] || '')}>${status === 'accepted' ? '✓' : status === 'declined' ? '✕' : '?'}</span>` : null
                if (member(address)) return html`<span class="chip chip-team">${memberName(address)}${mark}</span>`
                const p = personByEmail(address)
                if (p) return html`<a class="chip chip-link" href=${'#/kontakte/' + p.id}>${p.name}${mark}</a>`
                return html`<span class="chip chip-free">${address}${mark}
                  <button type="button" class="chip-add" title=${t('Als Kontakt anlegen')} onClick=${() => addContact(address)}><${Icon} name="plus" size=${14} /> ${t('Kontakt')}</button>
                </span>`
              })}
            </div>
            ${gaeste.length > 1 && html`<p class="muted small">${guestSummary(gaeste)}</p>`}`
          : html`<${Empty}>${t('Keine Teilnehmer eingetragen.')}<//>`}

        ${description &&
        html`<h3 class="section-title">${t('Beschreibung')}</h3>
          <div class="prose"><${LinkText} text=${description} /></div>`}
      </div>
    </aside>
  </div>`
}

// „3 Zugesagt, 1 Abgesagt, 2 Offen“
function guestSummary(gaeste) {
  const count = (s) => gaeste.filter((g) => (s === 'needsAction' ? !g.status || g.status === 'needsAction' : g.status === s)).length
  return ['accepted', 'tentative', 'declined', 'needsAction']
    .map((s) => [s, count(s)])
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${t(GUEST_STATUS[s])}`)
    .join(', ')
}
const personName = (address) => {
  const p = address && personByEmail(address)
  return p ? p.name : ''
}

// ------------------------------------------------------------
// Termin anlegen und ändern (62_termin_bearbeiten.sql, Dienst „google-kalender“)
// ------------------------------------------------------------
function toTimeInput(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
const REPEATS = [
  { value: '', label: 'Nicht wiederholen' },
  { value: 'DAILY', label: 'Täglich' },
  { value: 'WEEKDAYS', label: 'Jeden Werktag (Montag bis Freitag)' },
  { value: 'WEEKLY', label: 'Wöchentlich' },
  { value: 'MONTHLY', label: 'Monatlich' },
  { value: 'YEARLY', label: 'Jährlich' },
]

// Startwerte: neuer Termin (vorgeschlagene Zeit, Gäste) oder ein vorhandener
function initialForm(ev, d, cals) {
  if (ev) {
    const start = new Date(ev.start_at)
    let end = ev.end_at ? new Date(ev.end_at) : new Date(start.getTime() + 30 * 60000)
    // Ganztägig: gespeichert ist der Tag danach, gezeigt der letzte Tag
    if (ev.all_day) end = addDaysDate(end, -1)
    return {
      title: ev.title || '',
      calendar: ev.calendar_id,
      allDay: !!ev.all_day,
      startDate: ymd(start),
      startTime: ev.all_day ? '09:00' : toTimeInput(start),
      endDate: ymd(end < start ? start : end),
      endTime: ev.all_day ? '10:00' : toTimeInput(end),
      guests: eventGuests(ev),
      location: ev.location || '',
      description: htmlToText(ev.description) || '',
      meet: !!ev.meet_url,
      repeat: '',
      scope: 'einzeln',
    }
  }
  const start = d.start
    ? new Date(d.start)
    : (() => {
        const x = new Date()
        x.setMinutes(x.getMinutes() < 30 ? 30 : 60, 0, 0)
        return x
      })()
  const end = new Date(start.getTime() + 60 * 60000)
  const mine = cals.find((c) => c.calendar_id === norm(myEmail()))
  return {
    title: d.title || '',
    calendar: (cals.find((c) => c.calendar_id === d.calendar) || mine || cals[0]).calendar_id,
    allDay: false,
    startDate: ymd(start),
    startTime: toTimeInput(start),
    endDate: ymd(end),
    endTime: toTimeInput(end),
    guests: (d.guests || []).map(norm),
    location: '',
    description: d.description || '',
    meet: true,
    repeat: '',
    scope: 'einzeln',
  }
}

// Zeiten in der Form für den Dienst
function terminTimes(f) {
  if (f.allDay) return { ganztaegig: true, start: f.startDate, ende: f.endDate }
  return { ganztaegig: false, start: new Date(`${f.startDate}T${f.startTime}`).toISOString(), ende: new Date(`${f.endDate}T${f.endTime}`).toISOString() }
}
function timesError(f) {
  if (!f.startDate || !f.endDate) return t('Bitte Beginn und Ende angeben.')
  if (f.allDay) return f.endDate < f.startDate ? t('Das Ende liegt vor dem Beginn. Bitte prüfen.') : null
  if (!f.startTime || !f.endTime) return t('Bitte Beginn und Ende angeben.')
  return new Date(`${f.endDate}T${f.endTime}`) > new Date(`${f.startDate}T${f.startTime}`) ? null : t('Das Ende muss nach dem Beginn liegen. Bitte prüfen.')
}
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x))

// Was sich geändert hat (nur das geht an Google, Beschreibungen mit Formatierung bleiben so erhalten)
function changedFields(f, init) {
  const out = {}
  if (f.title.trim() !== init.title) out.titel = f.title.trim()
  if (f.location.trim() !== init.location) out.ort = f.location.trim()
  if (f.description !== init.description) out.beschreibung = f.description
  if (['allDay', 'startDate', 'startTime', 'endDate', 'endTime'].some((k) => f[k] !== init[k])) Object.assign(out, terminTimes(f))
  if (!sameSet(f.guests, init.guests)) out.gaeste = f.guests
  if (f.meet !== init.meet) out.meet = f.meet
  return out
}

function EventEditor({ d }) {
  const ev = d.id ? getEvent(d.id) : null
  const cals = writableCalendars()
  // Ohne schreibbaren Kalender (kein Postfach verbunden oder 62 noch nicht eingespielt): wie bisher über Google
  if (!ev && !cals.length) return html`<${GoogleEventDialog} d=${d} />`
  if (d.id && (!ev || !eventRights(ev).edit)) {
    return html`<${Modal} title=${t('Termin bearbeiten')} onClose=${closeDialog}>
      <p>${ev ? t('Diesen Termin kannst du im CRM nicht ändern.') : t('Diesen Termin gibt es nicht mehr.')}</p>
      <div class="form-actions"><button type="button" class="btn" onClick=${closeDialog}>${t('Schließen')}</button></div>
    <//>`
  }
  return html`<${EventForm} ev=${ev} d=${d} cals=${cals} />`
}

const guestLabel = (address) => {
  const p = personByEmail(address)
  return p ? p.name : member(address) ? memberName(address) : address
}

// Gäste wählen: Teammitglieder und Kontakte suchen oder eine Adresse eintippen (Enter).
// exclude: Adressen, die nicht vorgeschlagen werden (schon eingeladen).
function GuestPicker({ id, guests, onChange, exclude = [] }) {
  const [text, setText] = useState('')
  const pool = [
    ...activeMembers().filter((m) => m.role !== 'gast').map((m) => ({ name: m.name, email: norm(m.email) })),
    ...state.db.persons.filter((p) => (p.emails || []).length).map((p) => ({ name: p.name, email: norm(p.emails[0]) })),
  ]
  const q = norm(text).trim()
  const suggestions = q
    ? pool.filter((p) => !guests.includes(p.email) && !exclude.includes(p.email) && (norm(p.name).includes(q) || p.email.includes(q))).slice(0, 6)
    : []
  const add = (address) => {
    const a = norm(address).trim()
    if (a && /@/.test(a) && !guests.includes(a)) onChange([...guests, a])
    setText('')
  }
  return html`
    <div class="chips guest-chips">
      ${guests.map(
        (g) => html`<span class="chip">${guestLabel(g)}<button type="button" aria-label=${t('{name} entfernen', { name: g })} onClick=${() => onChange(guests.filter((x) => x !== g))}><${Icon} name="x" size=${14} /></button></span>`
      )}
    </div>
    <div class="picker">
      <input
        id=${id}
        value=${text}
        autocomplete="off"
        placeholder=${t('Kontakt suchen oder Adresse eintippen, Enter')}
        onInput=${(e) => setText(e.target.value)}
        onKeyDown=${(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (suggestions.length === 1) add(suggestions[0].email)
            else add(text)
          }
        }}
      />
      ${suggestions.length > 0 &&
      html`<ul class="picker-list">
        ${suggestions.map(
          (p) => html`<li><button type="button" onMouseDown=${(e) => e.preventDefault()} onClick=${() => add(p.email)}>
            <span>${p.name}</span><span class="muted small">${p.email}</span>
          </button></li>`
        )}
      </ul>`}
    </div>`
}

// Teilnehmer zu einem Termin einladen (Wunsch vom 09.12.2026). Eigene Termine (auch die ganze Serie)
// und Termine von anderen, wenn Google Gästen das Einladen erlaubt (der Dienst prüft das).
// Benachrichtigen oder nicht: jedes Mal fragen wie beim Anlegen (Entscheidung vom 06.12.2026).
function InviteDialog({ d }) {
  const ev = getEvent(d.id)
  const [guests, setGuests] = useState([])
  const [scope, setScope] = useState('einzeln')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!ev) {
    return html`<${Modal} title=${t('Teilnehmer einladen')} onClose=${closeDialog}>
      <p>${t('Diesen Termin gibt es nicht mehr.')}</p>
      <div class="form-actions"><button type="button" class="btn" onClick=${closeDialog}>${t('Schließen')}</button></div>
    <//>`
  }
  const rights = eventRights(ev)
  const already = (ev.attendees || []).map(norm)
  const series = rights.edit && isSeriesEvent(ev)
  const run = async (notify) => {
    if (busy) return
    if (!guests.length) return setError(t('Bitte mindestens eine Person einladen.'))
    setBusy(true)
    const res = await calendarAction('einladen', { kalender: ev.calendar_id, event_id: ev.event_id, gaeste: guests, serie: series ? scope : 'einzeln', benachrichtigen: notify })
    setBusy(false)
    if (!res) return
    closeDialog()
    const names = (res.eingeladen || guests).map(guestLabel).join(', ')
    toast(notify ? t('Eingeladen und benachrichtigt: {names}', { names }) : t('Eingeladen: {names}', { names }))
    const row = res.event_id ? findEvent(res.kalender, res.event_id) : null
    if (row && row.id !== ev.id) openEvent(row.id)
  }
  return html`<${Modal} title=${t('Teilnehmer einladen')} onClose=${closeDialog}>
    <p class="muted small">${ev.title || t('(ohne Titel)')} · ${fmtDate(ev.start_at)}, ${fmtTimeRange(ev.start_at, ev.end_at, ev.all_day)}</p>
    ${!rights.edit && html`<p class="muted small">${t('Den Termin hat jemand anderes angelegt. Google lässt Gäste meistens weitere Personen einladen, sonst kommt eine Meldung.')}</p>`}
    <${Field} label=${t('Wen einladen?')} htmlFor="ev-invite">
      <${GuestPicker} id="ev-invite" guests=${guests} onChange=${(g) => { setGuests(g.filter((x) => !already.includes(x))); setError('') }} exclude=${already} />
    <//>
    ${series &&
    html`<${Segmented}
      label=${t('Serie')}
      value=${scope}
      onChange=${setScope}
      options=${[
        { value: 'einzeln', label: 'Nur diesen Termin' },
        { value: 'alle', label: 'Alle Termine der Serie' },
      ]}
    />`}
    ${error && html`<p class="form-error" role="alert">${error}</p>`}
    <div class="form-actions">
      <button type="button" class="btn" disabled=${busy} onClick=${closeDialog}>${t('Abbrechen')}</button>
      <button type="button" class="btn" disabled=${busy || !guests.length} onClick=${() => run(false)}>${t('Ohne Nachricht einladen')}</button>
      <button type="button" class="btn btn-primary" disabled=${busy || !guests.length} onClick=${() => run(true)}><${Icon} name="send" size=${16} /> ${t('Einladen und benachrichtigen')}</button>
    </div>
  <//>`
}

// Inhaber ändern (Wunsch vom 10.12.2026, 82_termin_inhaber.sql): einen eigenen Termin in einen
// anderen Kalender verschieben. Ziele: eigene und gemeinsame Kalender, in denen ich schreibe, und der
// Hauptkalender von Kolleginnen und Kollegen. Ob Google das zulässt, prüft der Dienst (Freigabe mit
// „Änderungen an Terminen vornehmen“). Eine Serie zieht immer ganz um.
export function ownerTargets(ev) {
  const here = ev ? ev.calendar_id : ''
  const cals = writableCalendars()
    .filter((c) => c.calendar_id !== here)
    .map((c) => ({ value: 'k:' + c.calendar_id, label: c.google_id === 'primary' ? (member(c.postfach) ? memberName(c.postfach) : c.postfach) : c.name }))
  const taken = new Set(writableCalendars().filter((c) => c.google_id === 'primary').map((c) => norm(c.postfach)))
  const people = activeMembers()
    .filter((m) => m.role !== 'gast' && !taken.has(norm(m.email)))
    .map((m) => ({ value: 'p:' + norm(m.email), label: m.name || m.email }))
    .sort((a, b) => a.label.localeCompare(b.label))
  return { cals, people }
}

function OwnerDialog({ d }) {
  const ev = getEvent(d.id)
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!ev || !eventRights(ev).edit) {
    return html`<${Modal} title=${t('Inhaber ändern')} onClose=${closeDialog}>
      <p>${ev ? t('Den Inhaber ändern kann nur, wer den Termin angelegt hat.') : t('Diesen Termin gibt es nicht mehr.')}</p>
      <div class="form-actions"><button type="button" class="btn" onClick=${closeDialog}>${t('Schließen')}</button></div>
    <//>`
  }
  const rights = eventRights(ev)
  const { cals, people } = ownerTargets(ev)
  const guests = eventGuests(ev)
  const series = isSeriesEvent(ev)
  const run = async (notify) => {
    if (busy) return
    if (!choice) return setError(t('Bitte wählen, wohin der Termin soll.'))
    setBusy(true)
    const payload = { kalender: ev.calendar_id, event_id: ev.event_id, benachrichtigen: notify }
    if (choice.startsWith('k:')) payload.ziel_kalender = choice.slice(2)
    else payload.ziel_person = choice.slice(2)
    const res = await calendarAction('inhaber', payload)
    setBusy(false)
    if (!res) return
    closeDialog()
    const label = (cals.concat(people).find((o) => o.value === choice) || {}).label || res.name
    if (res.hinweis === 'nicht-im-crm') {
      toast(t('Der Termin gehört jetzt {name}. {name} hat den Kalender nicht im CRM verbunden, deshalb steht er hier nicht mehr.', { name: res.name || label }))
    } else {
      toast(t('Der Termin liegt jetzt im Kalender „{cal}“.', { cal: label }))
    }
    const row = res.kalender && res.event_id ? findEvent(res.kalender, res.event_id) : null
    if (row) openEvent(row.id)
    else closeEvent()
  }
  return html`<${Modal} title=${t('Inhaber ändern')} onClose=${closeDialog}>
    <p class="muted small">${ev.title || t('(ohne Titel)')} · ${fmtDate(ev.start_at)}, ${fmtTimeRange(ev.start_at, ev.end_at, ev.all_day)}</p>
    <${Field} label=${t('Neuer Kalender')} htmlFor="ev-owner">
      <select id="ev-owner" value=${choice} onChange=${(e) => { setChoice(e.target.value); setError('') }}>
        <option value="">${t('Bitte wählen')}</option>
        ${cals.length > 0 && html`<optgroup label=${t('Meine Kalender')}>${cals.map((o) => html`<option value=${o.value}>${o.label}</option>`)}</optgroup>`}
        ${people.length > 0 && html`<optgroup label=${t('Kalender von Kollegen')}>${people.map((o) => html`<option value=${o.value}>${o.label}</option>`)}</optgroup>`}
      </select>
    <//>
    <p class="muted small">${t('Der Termin zieht in den neuen Kalender um, der wird bei Google sein Inhaber. Offene Termine am Deal gehen an die Person, der der Kalender gehört.')}</p>
    ${choice.startsWith('p:') &&
    html`<p class="muted small">${t('Das geht nur, wenn {name} den Kalender in Google für {box} mit „Änderungen an Terminen vornehmen“ freigegeben hat. Sonst kommt eine Meldung.', { name: (people.find((o) => o.value === choice) || {}).label || '', box: rights.calendar.postfach })}</p>`}
    ${series && html`<p class="muted small">${t('Der Termin gehört zu einer Serie. Google verschiebt immer die ganze Serie.')}</p>`}
    ${error && html`<p class="form-error" role="alert">${error}</p>`}
    <div class="form-actions">
      <button type="button" class="btn" disabled=${busy} onClick=${closeDialog}>${t('Abbrechen')}</button>
      ${guests.length
        ? html`<button type="button" class="btn" disabled=${busy || !choice} onClick=${() => run(false)}>${t('Ohne Nachricht verschieben')}</button>
            <button type="button" class="btn btn-primary" disabled=${busy || !choice} onClick=${() => run(true)}>${t('Verschieben und Gäste benachrichtigen')}</button>`
        : html`<button type="button" class="btn btn-primary" disabled=${busy || !choice} onClick=${() => run(false)}>${t('Inhaber ändern')}</button>`}
    </div>
  <//>`
}

function EventForm({ ev, d, cals }) {
  const editing = !!ev
  const [init] = useState(() => initialForm(ev, d, cals))
  const [form, setForm] = useState(init)
  // Schritt „Gäste benachrichtigen?“ (Entscheidung vom 06.12.2026: jedes Mal fragen)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => {
    setForm({ ...form, ...patch })
    setError('')
  }
  const series = editing && isSeriesEvent(ev)

  // Beginn verschieben: Dauer bleibt
  const moveStart = (patch) => {
    const next = { ...form, ...patch }
    if (form.allDay) {
      const days = Math.round((new Date(form.endDate) - new Date(form.startDate)) / 86400000)
      if (next.startDate) next.endDate = ymd(addDaysDate(new Date(next.startDate + 'T12:00:00'), Math.max(0, days)))
    } else {
      const oldStart = new Date(`${form.startDate}T${form.startTime}`)
      const oldEnd = new Date(`${form.endDate}T${form.endTime}`)
      const length = oldEnd - oldStart > 0 ? oldEnd - oldStart : 60 * 60000
      const start = new Date(`${next.startDate}T${next.startTime}`)
      if (!Number.isNaN(start.getTime())) {
        const end = new Date(start.getTime() + length)
        next.endDate = ymd(end)
        next.endTime = toTimeInput(end)
      }
    }
    setForm(next)
    setError('')
  }

  // Termin am Deal (79_termin_am_deal.sql): hängt danach als Aktivität „Termin“ an diesem Deal
  const deal = !editing && d.card ? getCard(d.card) : null

  const hasGuests = form.guests.length > 0 || (editing && init.guests.length > 0)
  const submit = (e) => {
    e.preventDefault()
    if (busy) return
    if (!form.title.trim()) return setError(t('Bitte einen Titel eintragen.'))
    const bad = timesError(form)
    if (bad) return setError(bad)
    if (editing && !Object.keys(changedFields(form, init)).length) {
      closeDialog()
      toast(t('Keine Änderungen.'))
      return
    }
    if (hasGuests) setAsking(true)
    else save(false)
  }
  const save = async (notify) => {
    setBusy(true)
    let res
    if (editing) {
      res = await calendarAction('aendern', { kalender: ev.calendar_id, event_id: ev.event_id, termin: changedFields(form, init), serie: series ? form.scope : 'einzeln', benachrichtigen: notify })
    } else {
      res = await calendarAction('anlegen', {
        kalender: form.calendar,
        termin: { titel: form.title.trim(), ...terminTimes(form), ort: form.location.trim(), beschreibung: form.description, gaeste: form.guests, meet: form.meet, wiederholung: deal ? '' : form.repeat },
        benachrichtigen: notify,
        ...(deal ? { karte: deal.id } : {}),
      })
    }
    setBusy(false)
    if (!res) {
      setAsking(false)
      return
    }
    closeDialog()
    const row = res.event_id ? findEvent(res.kalender, res.event_id) : null
    if (editing) {
      toast(notify ? t('Termin gespeichert, Gäste benachrichtigt.') : t('Termin gespeichert.'))
      // Verschobene Serien bekommen bei Google neue Kennungen: dann den neuen Termin zeigen
      if (row && row.id !== ev.id) openEvent(row.id)
    } else if (res.hinweis) {
      toast(t(res.hinweis), { error: true })
    } else {
      const done = deal
        ? notify ? t('Termin angelegt und am Deal eingetragen, Einladungen verschickt.') : t('Termin angelegt und am Deal eingetragen.')
        : notify ? t('Termin angelegt, Einladungen verschickt.') : t('Termin angelegt.')
      toast(done, row && !deal ? { action: { label: t('Öffnen'), run: () => openEvent(row.id) } } : {})
    }
  }

  // „Mein Kalender (…)“, gemeinsame mit Adresse, weitere Kalender mit Postfach
  const calName = (c) => {
    if (c.google_id === 'primary' && c.postfach === norm(myEmail())) return t('Mein Kalender ({box})', { box: c.postfach })
    if (!c.name || norm(c.name) === c.postfach) return c.postfach
    return t('{name} ({box})', { name: c.name, box: c.postfach })
  }

  if (asking) {
    return html`<${Modal} title=${t('Gäste benachrichtigen?')} onClose=${() => setAsking(false)}>
      <p>${editing
        ? t('Sollen die Gäste eine E-Mail mit der Änderung bekommen?')
        : t('Sollen die Gäste eine Einladung per E-Mail bekommen? Ohne Nachricht steht der Termin trotzdem in ihrem Kalender, wenn sie Google nutzen.')}</p>
      <p class="muted small">${form.guests.map(guestLabel).join(', ')}</p>
      <div class="form-actions">
        <button type="button" class="btn" disabled=${busy} onClick=${() => setAsking(false)}>${t('Zurück')}</button>
        <button type="button" class="btn" disabled=${busy} onClick=${() => save(false)}>${t('Nicht benachrichtigen')}</button>
        <button type="button" class="btn btn-primary" disabled=${busy} onClick=${() => save(true)}><${Icon} name="send" size=${16} /> ${t('Benachrichtigen')}</button>
      </div>
    <//>`
  }

  return html`<${Modal} title=${editing ? t('Termin bearbeiten') : deal ? t('Termin mit Einladung') : t('Neuer Termin')} onClose=${closeDialog} wide=${true}>
    <form onSubmit=${submit} class="event-form">
      ${deal && html`<p class="event-form-deal"><${Icon} name="board" size=${16} />${t('Kommt als Aktivität „Termin“ an den Deal „{title}“.', { title: deal.title })}</p>`}
      <${Field} label=${t('Titel')} htmlFor="ev-title">
        <input id="ev-title" value=${form.title} onInput=${(e) => set({ title: e.target.value })} />
      <//>
      ${editing
        ? html`<p class="muted small event-cal"><${Dot} color=${ev.calendar_color} />${brandSafe(ev.calendar_name)}</p>`
        : cals.length > 1 &&
          html`<${Field} label=${t('Kalender')} htmlFor="ev-cal">
            <select id="ev-cal" value=${form.calendar} onChange=${(e) => set({ calendar: e.target.value })}>
              ${cals.map((c) => html`<option value=${c.calendar_id}>${calName(c)}</option>`)}
            </select>
          <//>`}
      <label class="check-line">
        <input type="checkbox" checked=${form.allDay} onChange=${(e) => set({ allDay: e.target.checked })} />
        ${t('Ganztägig')}
      </label>
      <div class="field-grid">
        <${Field} label=${t('Beginn')} htmlFor="ev-start-date">
          <div class="date-time">
            <input id="ev-start-date" type="date" value=${form.startDate} onInput=${(e) => moveStart({ startDate: e.target.value })} />
            ${!form.allDay && html`<input id="ev-start-time" type="time" aria-label=${t('Uhrzeit Beginn')} value=${form.startTime} onInput=${(e) => moveStart({ startTime: e.target.value })} />`}
          </div>
        <//>
        <${Field} label=${t('Ende')} htmlFor="ev-end-date">
          <div class="date-time">
            <input id="ev-end-date" type="date" value=${form.endDate} onInput=${(e) => set({ endDate: e.target.value })} />
            ${!form.allDay && html`<input id="ev-end-time" type="time" aria-label=${t('Uhrzeit Ende')} value=${form.endTime} onInput=${(e) => set({ endTime: e.target.value })} />`}
          </div>
        <//>
      </div>
      ${!editing && !deal &&
      html`<${Field} label=${t('Wiederholen')} htmlFor="ev-repeat">
        <select id="ev-repeat" value=${form.repeat} onChange=${(e) => set({ repeat: e.target.value })}>
          ${REPEATS.map((r) => html`<option value=${r.value}>${t(r.label)}</option>`)}
        </select>
      <//>`}
      ${series &&
      html`<${Field} label=${t('Serie')}>
        <${Segmented}
          label=${t('Serie')}
          value=${form.scope}
          onChange=${(v) => set({ scope: v })}
          options=${[
            { value: 'einzeln', label: 'Nur diesen Termin' },
            { value: 'alle', label: 'Alle Termine der Serie' },
          ]}
        />
      <//>`}
      <${Field} label=${t('Gäste')} htmlFor="ev-guests">
        <${GuestPicker} id="ev-guests" guests=${form.guests} onChange=${(guests) => set({ guests })} />
      <//>
      <${Field} label=${t('Ort')} htmlFor="ev-loc"><input id="ev-loc" value=${form.location} onInput=${(e) => set({ location: e.target.value })} /><//>
      <${Field} label=${t('Beschreibung')} htmlFor="ev-desc">
        <textarea id="ev-desc" rows="3" value=${form.description} onInput=${(e) => set({ description: e.target.value })}></textarea>
      <//>
      <label class="check-line">
        <input type="checkbox" checked=${form.meet} onChange=${(e) => set({ meet: e.target.checked })} />
        ${editing && init.meet ? t('Videokonferenz behalten') : t('Google Meet hinzufügen')}
      </label>
      ${error && html`<p class="form-error" role="alert">${error}</p>`}
      <div class="form-actions">
        <button type="button" class="btn" onClick=${closeDialog}>${t('Abbrechen')}</button>
        <button type="submit" class="btn btn-primary" disabled=${busy}><${Icon} name="save" size=${16} /> ${editing ? t('Speichern') : t('Anlegen')}</button>
      </div>
    </form>
  <//>`
}

// Löschen mit Rückfrage. Bei Serien: nur dieser oder alle. Mit Gästen: benachrichtigen oder nicht.
function EventDeleteDialog({ d }) {
  const ev = getEvent(d.id)
  const [scope, setScope] = useState('einzeln')
  const [busy, setBusy] = useState(false)
  if (!ev) {
    return html`<${Modal} title=${t('Termin löschen?')} onClose=${closeDialog}>
      <p>${t('Diesen Termin gibt es nicht mehr.')}</p>
      <div class="form-actions"><button type="button" class="btn" onClick=${closeDialog}>${t('Schließen')}</button></div>
    <//>`
  }
  const guests = eventGuests(ev)
  const series = isSeriesEvent(ev)
  const run = async (notify) => {
    setBusy(true)
    const res = await calendarAction('loeschen', { kalender: ev.calendar_id, event_id: ev.event_id, serie: series ? scope : 'einzeln', benachrichtigen: notify })
    setBusy(false)
    if (!res) return
    closeDialog()
    closeEvent()
    toast(notify ? t('Termin gelöscht, Gäste benachrichtigt.') : t('Termin gelöscht.'))
  }
  return html`<${Modal} title=${t('Termin löschen?')} onClose=${closeDialog}>
    <p>${t('„{title}“ am {date} wird in Google Kalender gelöscht.', { title: ev.title || t('(ohne Titel)'), date: fmtDate(ev.start_at) })}</p>
    ${series &&
    html`<${Segmented}
      label=${t('Serie')}
      value=${scope}
      onChange=${setScope}
      options=${[
        { value: 'einzeln', label: 'Nur diesen Termin' },
        { value: 'alle', label: 'Alle Termine der Serie' },
      ]}
    />`}
    ${guests.length > 0 && html`<p class="muted small">${t('Gäste: {list}', { list: guests.join(', ') })}</p>`}
    <div class="form-actions">
      <button type="button" class="btn" disabled=${busy} onClick=${closeDialog}>${t('Abbrechen')}</button>
      ${guests.length > 0
        ? html`<button type="button" class="btn" disabled=${busy} onClick=${() => run(false)}>${t('Ohne Nachricht löschen')}</button>
            <button type="button" class="btn btn-danger" disabled=${busy} onClick=${() => run(true)}>${t('Löschen und Gäste benachrichtigen')}</button>`
        : html`<button type="button" class="btn btn-danger" disabled=${busy} onClick=${() => run(false)}>${t('Löschen')}</button>`}
    </div>
  <//>`
}

// ------------------------------------------------------------
// Ohne schreibbaren Kalender: Google Kalender öffnen, alles ausgefüllt (wie bis App Version 74)
// ------------------------------------------------------------
function GoogleEventDialog({ d }) {
  const startDefault = d.start ? new Date(d.start) : (() => {
    const x = new Date()
    x.setMinutes(x.getMinutes() < 30 ? 30 : 60, 0, 0)
    return x
  })()
  const endDefault = new Date(startDefault.getTime() + 60 * 60000)
  const accounts = [...new Set([myEmail(), ...activeMembers().map((m) => m.email)].filter(Boolean))]
  const [form, setForm] = useState({
    title: '',
    date: ymd(startDefault),
    from: toTimeInput(startDefault),
    to: toTimeInput(endDefault),
    guests: d.guests || [],
    location: '',
    description: '',
    meet: true,
    account: myEmail(),
  })
  const [guestText, setGuestText] = useState('')
  const set = (patch) => setForm({ ...form, ...patch })

  const suggestions = guestText.trim()
    ? state.db.persons
        .filter((p) => (p.emails || []).length && (norm(p.name).includes(norm(guestText)) || p.emails.some((m) => norm(m).includes(norm(guestText)))))
        .slice(0, 5)
    : []
  const addGuest = (address) => {
    const a = address.trim()
    if (a && /@/.test(a) && !form.guests.includes(a)) set({ guests: [...form.guests, a] })
    setGuestText('')
  }

  const open = (e) => {
    e.preventDefault()
    const start = new Date(`${form.date}T${form.from}`)
    let end = new Date(`${form.date}T${form.to}`)
    if (!(end > start)) end = new Date(start.getTime() + 60 * 60000)
    const url = googleCalendarUrl({ ...form, start, end })
    window.open(url, '_blank', 'noopener')
    closeDialog()
  }

  const guestLabel = (address) => {
    const p = personByEmail(address)
    return p ? p.name : member(address) ? memberName(address) : address
  }

  return html`<${Modal} title=${t('Neuer Termin')} onClose=${closeDialog} wide=${true}>
    <form onSubmit=${open}>
      <${Field} label=${t('Titel')} htmlFor="ev-title">
        <input id="ev-title" value=${form.title} required onInput=${(e) => set({ title: e.target.value })} />
      <//>
      <div class="field-grid three">
        <${Field} label=${t('Datum')} htmlFor="ev-date"><input id="ev-date" type="date" value=${form.date} required onInput=${(e) => set({ date: e.target.value })} /><//>
        <${Field} label=${t('Von')} htmlFor="ev-from"><input id="ev-from" type="time" value=${form.from} required onInput=${(e) => set({ from: e.target.value })} /><//>
        <${Field} label=${t('Bis')} htmlFor="ev-to"><input id="ev-to" type="time" value=${form.to} required onInput=${(e) => set({ to: e.target.value })} /><//>
      </div>
      <${Field} label=${t('Gäste')} htmlFor="ev-guests">
        <div class="chips guest-chips">
          ${form.guests.map(
            (g) => html`<span class="chip">${guestLabel(g)}<button type="button" aria-label=${t('{name} entfernen', { name: g })} onClick=${() => set({ guests: form.guests.filter((x) => x !== g) })}><${Icon} name="x" size=${14} /></button></span>`
          )}
        </div>
        <div class="picker">
          <input
            id="ev-guests"
            value=${guestText}
            autocomplete="off"
            placeholder=${t('Kontakt suchen oder Adresse eintippen, Enter')}
            onInput=${(e) => setGuestText(e.target.value)}
            onKeyDown=${(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (suggestions.length === 1) addGuest(suggestions[0].emails[0])
                else addGuest(guestText)
              }
            }}
          />
          ${suggestions.length > 0 &&
          html`<ul class="picker-list">
            ${suggestions.map(
              (p) => html`<li><button type="button" onMouseDown=${(e) => e.preventDefault()} onClick=${() => addGuest(p.emails[0])}>
                <span>${p.name}</span><span class="muted small">${p.emails[0]}</span>
              </button></li>`
            )}
          </ul>`}
        </div>
      <//>
      <div class="field-grid">
        <${Field} label=${t('Ort')} htmlFor="ev-loc"><input id="ev-loc" value=${form.location} onInput=${(e) => set({ location: e.target.value })} /><//>
        <${Field} label=${t('Einladen aus dem Konto')} htmlFor="ev-account">
          <select id="ev-account" value=${form.account} onChange=${(e) => set({ account: e.target.value })}>
            ${accounts.map((a) => html`<option value=${a}>${a}</option>`)}
          </select>
        <//>
      </div>
      <${Field} label=${t('Beschreibung')} htmlFor="ev-desc">
        <textarea id="ev-desc" rows="3" value=${form.description} onInput=${(e) => set({ description: e.target.value })}></textarea>
      <//>
      <label class="check-line">
        <input type="checkbox" checked=${form.meet} onChange=${(e) => set({ meet: e.target.checked })} />
        ${t('Google Meet hinzufügen')}
      </label>
      <p class="muted small">
        ${t('Du hast noch keinen Kalender verbunden, in dem das CRM Termine anlegen kann. Google Kalender öffnet sich mit allem ausgefüllt, erst „Speichern“ dort verschickt die Einladungen. Eigenen Kalender verbinden: Einstellungen, „Postfächer und Kalender“.')}
      </p>
      <div class="form-actions">
        <button type="button" class="btn" onClick=${closeDialog}>${t('Abbrechen')}</button>
        <button type="submit" class="btn btn-primary" disabled=${!form.title.trim()}><${Icon} name="external" size=${16} /> ${t('In Google Kalender öffnen')}</button>
      </div>
    </form>
  <//>`
}

dialogKinds['new-event'] = EventEditor
dialogKinds['event-edit'] = EventEditor
dialogKinds['event-delete'] = EventDeleteDialog
dialogKinds['event-invite'] = InviteDialog
dialogKinds['event-owner'] = OwnerDialog

// Termine heute und morgen (für die Übersicht)
export function eventsTodayTomorrow(onlyMine, isMine) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = addDaysDate(start, 2)
  return state.db.events
    .filter((e) => e.status !== 'cancelled')
    .filter((e) => {
      const s = new Date(e.start_at)
      const en = e.end_at ? new Date(e.end_at) : s
      return s < end && en > start
    })
    .filter((e) => !onlyMine || isMine(e))
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
}
