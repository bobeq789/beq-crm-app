// Verlauf einer Aufgabe in ganzen Sätzen, neueste oben (Daten aus card_events)
import { html, useState, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtRelative, firstName, norm, fmtEuro } from '../lib/util.js'
import { MailBody } from './emails.js'
import { fetchCardEvents, memberName, myEmail, state, personByEmail, meetingsOfCard } from '../store.js'
import { navigate } from '../router.js'
import { Avatar } from './common.js'
import { t, isEnglish, stageLabel, locale } from '../i18n.js'

const PRIO = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' }

// Aktivitäten im Verlauf (19_aktivitaeten.sql): detail ist „art|datum|text“ bzw. „art|text“.
// Artikel je Art für ganze Sätze (Englisch über t()).
const ACT = {
  wiedervorlage: ['eine Wiedervorlage', 'die Wiedervorlage'],
  anruf: ['einen Anruf', 'den Anruf'],
  mail: ['eine Mail', 'die Mail'],
  termin: ['einen Termin', 'den Termin'],
  aufgabe: ['ein To-do', 'das To-do'],
}
// Text in Anführungszeichen der jeweiligen Sprache
const quote = (x) => (isEnglish() ? `“${x}”` : `„${x}“`)
function actParts(kind, detail) {
  const parts = String(detail || '').split('|')
  const art = ACT[parts[0]] ? parts[0] : 'wiedervorlage'
  const withDate = kind !== 'aktivitaet_erledigt'
  const date = withDate ? parts[1] : null
  const text = (withDate ? parts.slice(2) : parts.slice(1)).join('|')
  return { a: t(ACT[art][0]), the: t(ACT[art][1]), date: date ? fmtDate(date) : '', text: text ? ' ' + quote(text) : '' }
}
// Satz in zwei Fassungen: eigener Eintrag („Du hast …“) und der anderer („{who} hat …“)
const say = (self, mine, other, vars) => t(self ? mine : other, vars)
function activitySentence(kind, detail, who, self) {
  const x = actParts(kind, detail)
  const v = { who, a: x.a, the: x.the, text: x.text, date: x.date }
  if (kind === 'aktivitaet') return say(self, 'Du hast {a}{text} für {date} geplant', '{who} hat {a}{text} für {date} geplant', v)
  if (kind === 'aktivitaet_erledigt') return say(self, 'Du hast {the}{text} erledigt', '{who} hat {the}{text} erledigt', v)
  return say(self, 'Du hast {the}{text} auf {date} verschoben', '{who} hat {the}{text} auf {date} verschoben', v)
}

// Gesendete Mail im Verlauf (76_mail_verlauf.sql): detail ist JSON mit Betreff, Absender und
// Empfängern, nie mit dem Text. Wer gesendet hat, steht in „absender“ (actor bleibt leer).
export function mailInfo(e) {
  if (!e || e.kind !== 'mail') return null
  try {
    return JSON.parse(e.detail || '{}')
  } catch {
    return {}
  }
}
const addrName = (a) => {
  const p = personByEmail(a)
  return (p && p.name) || firstName(memberName(a)) || a
}
function mailSentence(info, me) {
  // Eingegangen (78_mail_eingang.sql): der Kontakt hat geschrieben
  if (info.richtung === 'ein') {
    const q = info.betreff ? quote(info.betreff) : t('ohne Betreff')
    const who = (personByEmail(info.von) || {}).name || info.von_name || info.von || ''
    const to = (info.an || []).map(addrName)
    const an = to.slice(0, 3).join(', ') + (to.length > 3 ? ' ' + t('und {n} weitere', { n: to.length - 3 }) : '')
    return t('{who} hat die Mail {q} an {an} geschickt', { who, q, an })
  }
  const to = (info.an || []).map(addrName)
  const an = to.slice(0, 3).join(', ') + (to.length > 3 ? ' ' + t('und {n} weitere', { n: to.length - 3 }) : '')
  const q = info.betreff ? quote(info.betreff) : t('ohne Betreff')
  const self = !!info.absender && norm(info.absender) === norm(me)
  const who = (info.absender && firstName(memberName(info.absender))) || info.von_name || info.von || ''
  const shared = info.absender && info.von && norm(info.absender) !== norm(info.von) ? ' ' + t('(aus {box})', { box: info.von }) : ''
  return say(self, 'Du hast die Mail {q} an {an} gesendet', '{who} hat die Mail {q} an {an} gesendet', { who, q, an }) + shared
}

// Angebot im Verlauf (81_angebote.sql): detail als JSON mit nummer, version, status, betrag_cents, neu
const OFFER_STATES = { entwurf: 'Entwurf', freigegeben: 'freigegeben', versendet: 'versendet', angenommen: 'angenommen', abgelehnt: 'abgelehnt', abgelaufen: 'abgelaufen' }
function offerSentence(e, me) {
  let info = {}
  try {
    info = JSON.parse(e.detail || '{}') || {}
  } catch {
    info = {}
  }
  const nr = (info.nummer || '') + (info.version > 1 ? ' ' + t('(Version {n})', { n: info.version }) : '')
  const v = { who: firstName(memberName(e.actor)) || e.actor, nr, sum: fmtEuro(Number(info.betrag_cents) || 0), s: t(OFFER_STATES[info.status] || info.status || '') }
  const self = !!e.actor && norm(e.actor) === norm(me)
  if (!e.actor) return info.status === 'abgelaufen' ? t('Angebot {nr} ist abgelaufen', v) : t('Angebot {nr}: {s}', v)
  if (info.neu) return say(self, 'Du hast das Angebot {nr} über {sum} angelegt', '{who} hat das Angebot {nr} über {sum} angelegt', v)
  return say(self, 'Du hast das Angebot {nr} auf {s} gesetzt', '{who} hat das Angebot {nr} auf {s} gesetzt', v)
}

// Ein Eintrag als Satz. Eigene Einträge mit „Du“.
export function eventSentence(e, me = myEmail()) {
  if (e.kind === 'mail') return mailSentence(mailInfo(e) || {}, me)
  if (e.kind === 'angebot') return offerSentence(e, me)
  const self = !!e.actor && norm(e.actor) === norm(me)
  const who = firstName(memberName(e.actor)) || e.actor
  const d = e.detail || ''
  const person = (address) => (norm(address) === norm(me) ? t('dich') : firstName(memberName(address)) || address)
  const v = { who, d, q: quote(d) }
  // Ohne Person (Skript, Import, nächtliches Archivieren aus 24_archiv.sql) ohne Subjekt formulieren,
  // zum Beispiel „Automatisch archiviert“
  if (!e.actor) {
    if (e.kind === 'aktivitaet') {
      const x = actParts(e.kind, d)
      return t('Automatisch {a}{text} für {date} geplant', { a: x.a, text: x.text, date: x.date })
    }
    if (e.kind === 'angelegt') return t('Automatisch angelegt')
    if (e.kind === 'spalte') return t('Automatisch nach {q} verschoben', { q: quote(stageLabel(d)) })
    if (e.kind === 'projekt') return t('Automatisch in die Pipeline {d} verschoben', v)
    if (e.kind === 'archiv') return d === 'archiviert' ? t('Automatisch archiviert') : t('Automatisch aus dem Archiv geholt')
    return t('Automatisch geändert')
  }
  switch (e.kind) {
    case 'angelegt':
      return say(self, 'Du hast ihn angelegt', '{who} hat ihn angelegt', v)
    case 'spalte':
      return say(self, 'Du hast ihn nach {q} verschoben', '{who} hat ihn nach {q} verschoben', { ...v, q: quote(stageLabel(d)) })
    case 'projekt':
      return say(self, 'Du hast ihn in die Pipeline {d} verschoben', '{who} hat ihn in die Pipeline {d} verschoben', v)
    case 'dringlichkeit':
      return d
        ? say(self, 'Du hast die Dringlichkeit auf {p} gesetzt', '{who} hat die Dringlichkeit auf {p} gesetzt', { ...v, p: t(PRIO[d] || d) })
        : say(self, 'Du hast die Dringlichkeit entfernt', '{who} hat die Dringlichkeit entfernt', v)
    case 'faelligkeit':
      return d
        ? say(self, 'Du hast die Fälligkeit auf {date} gesetzt', '{who} hat die Fälligkeit auf {date} gesetzt', { ...v, date: fmtDate(d) })
        : say(self, 'Du hast die Fälligkeit entfernt', '{who} hat die Fälligkeit entfernt', v)
    case 'zustaendig':
      if (!d) return say(self, 'Du hast die Zuständigkeit entfernt', '{who} hat die Zuständigkeit entfernt', v)
      if (self && norm(d) === norm(me)) return t('Du hast dich zuständig gemacht')
      return say(self, 'Du hast {person} zuständig gemacht', '{who} hat {person} zuständig gemacht', { ...v, person: person(d) })
    case 'titel':
      return say(self, 'Du hast den Titel geändert', '{who} hat den Titel geändert', v)
    case 'archiv':
      return d === 'archiviert'
        ? say(self, 'Du hast ihn archiviert', '{who} hat ihn archiviert', v)
        : say(self, 'Du hast ihn aus dem Archiv geholt', '{who} hat ihn aus dem Archiv geholt', v)
    case 'notiz':
      return say(self, 'Du hast eine Notiz geschrieben', '{who} hat eine Notiz geschrieben', v)
    case 'erwaehnung':
      return say(self, 'Du hast {person} erwähnt', '{who} hat {person} erwähnt', { ...v, person: person(d) })
    case 'datei':
      return say(self, 'Du hast {q} hochgeladen', '{who} hat {q} hochgeladen', v)
    case 'aktivitaet':
    case 'aktivitaet_erledigt':
    case 'aktivitaet_verschoben':
      return activitySentence(e.kind, d, who, self)
    // Meine Pipeline (36_meine_pipeline.sql)
    case 'mitzustaendig_dazu':
      if (self && norm(d) === norm(me)) return t('Du hast dich als weitere zuständige Person eingetragen')
      return say(self, 'Du hast {person} als weitere zuständige Person eingetragen', '{who} hat {person} als weitere zuständige Person eingetragen', { ...v, person: person(d) })
    case 'mitzustaendig_weg':
      return say(self, 'Du hast {person} als weitere zuständige Person ausgetragen', '{who} hat {person} als weitere zuständige Person ausgetragen', { ...v, person: person(d) })
    case 'unteraufgabe':
      return say(self, 'Du hast {q} zur Checkliste hinzugefügt', '{who} hat {q} zur Checkliste hinzugefügt', v)
    case 'unteraufgabe_erledigt':
      return say(self, 'Du hast {q} auf der Checkliste abgehakt', '{who} hat {q} auf der Checkliste abgehakt', v)
    case 'unteraufgabe_geloescht':
      return say(self, 'Du hast {q} von der Checkliste gelöscht', '{who} hat {q} von der Checkliste gelöscht', v)
    default:
      return say(self, 'Du hast etwas geändert', '{who} hat etwas geändert', v)
  }
}

// Einklappbarer Bereich „Verlauf“. Lädt neu, wenn sich die Karte ändert.
// Meetings des Deals als Einträge im Verlauf (zum Zeitpunkt des Meetings), damit Mails, Anrufe und
// Meetings in einer Reihe stehen. Kommen aus dem geladenen Stand, nicht aus card_events.
function meetingEntries(card) {
  return meetingsOfCard(card)
    .filter((m) => m.held_at)
    .map((m) => ({ id: 'meeting-' + m.id, kind: 'meeting', at: m.held_at, meeting: m }))
}
function MeetingEntry({ m }) {
  const face = m.created_by
  return html`<li class="history-meeting">
    ${face ? html`<${Avatar} email=${face} />` : html`<span class="avatar avatar-sm avatar-auto" aria-hidden="true"></span>`}
    <span class="history-text"><${Icon} name="video" size=${12} /> ${t('Meeting {q}', { q: quote(m.title || t('ohne Titel')) })}${m.transkript_laenge ? html` <span class="muted small">${t('mit Transkript')}</span>` : ''} <button type="button" class="link-btn small" onClick=${() => navigate('/meetings/' + m.id)}>${t('Meeting öffnen')}</button></span>
    <span class="muted small" title=${new Date(m.held_at).toLocaleString(locale())}>${fmtRelative(m.held_at)}</span>
  </li>`
}

// Mail im Verlauf (76, 78). Liegt die Mail in einem Postfach, das ich nutze (eigene oder gemeinsame,
// dann steht sie in state.db.emails), ist die ganze Zeile anklickbar und klappt die Mail darunter auf.
// Alle anderen sehen nur Betreff, Absender und Empfänger.
function MailEntry({ e, info }) {
  const [open, setOpen] = useState(false)
  const mail = (state.db.emails || []).find((m) => m.id === info.email_id) || null
  const face = e.actor || info.absender
  const time = html`<span class="muted small" title=${new Date(e.at).toLocaleString(locale())}>${fmtRelative(e.at)}</span>`
  const text = html`<${Icon} name=${info.richtung === 'ein' ? 'mail' : 'send'} size=${12} /> ${eventSentence(e)}`
  const avatar = face ? html`<${Avatar} email=${face} />` : html`<span class="avatar avatar-sm avatar-auto" aria-hidden="true"></span>`
  if (!mail) {
    return html`<li class="history-mail">${avatar}<span class="history-text">${text}</span>${time}</li>`
  }
  return html`<li class=${'history-mail history-mail-own' + (open ? ' open' : '')}>
    <button type="button" class="history-mail-btn" aria-expanded=${open} title=${open ? t('Mail zuklappen') : t('Mail öffnen')} onClick=${() => setOpen(!open)}>
      ${avatar}
      <span class="history-text">${text} <span class="history-mail-hint">${open ? t('Mail zuklappen') : t('Mail öffnen')}</span></span>
      ${time}
    </button>
    ${open && html`<div class="history-mail-body"><${MailBody} mail=${mail} postfachLink=${true} /></div>`}
  </li>`
}

export function History({ card }) {
  // Offen, damit die Chronologie (Mails, Meetings, Änderungen) sofort zu sehen ist
  const [open, setOpen] = useState(true)
  const [events, setEvents] = useState(null)
  useEffect(() => {
    if (!open) return
    let stale = false
    // Kurz warten, damit eigene Änderungen schon in der Datenbank stehen
    const timer = setTimeout(async () => {
      const list = await fetchCardEvents(card.id)
      if (!stale) setEvents(list)
    }, 300)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [open, card.id, card.updated_at, state.historyTick])

  return html`<section class="history">
    <button type="button" class="history-toggle" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      ${/* „Verlauf“ heißt im Chat „Thread“ (en-comm.js), hier „History“, deshalb ohne Wörterbuch */ ''}
      <${Icon} name="chevron" size=${16} /> ${isEnglish() ? 'History' : 'Verlauf'}
    </button>
    ${open &&
    (events === null
      ? html`<p class="muted small">${t('Wird geladen …')}</p>`
      : events.length + meetingEntries(card).length === 0
        ? html`<p class="muted small">${t('Noch keine Einträge.')}</p>`
        : html`<ul class="history-list">
            ${[...events, ...meetingEntries(card)].sort((a, b) => String(b.at).localeCompare(String(a.at))).map(
              (e) => {
                if (e.kind === 'meeting') return html`<${MeetingEntry} key=${e.id} m=${e.meeting} />`
                const mail = mailInfo(e)
                if (mail) return html`<${MailEntry} key=${e.id} e=${e} info=${mail} />`
                const face = e.actor
                return html`<li key=${e.id}>
                ${face ? html`<${Avatar} email=${face} />` : html`<span class="avatar avatar-sm avatar-auto" aria-hidden="true"></span>`}
                <span class="history-text">${eventSentence(e)}${e.via === 'claude' && html` <span class="via-claude">${t('über Claude')}</span>`}</span>
                <span class="muted small" title=${new Date(e.at).toLocaleString(locale())}>${fmtRelative(e.at)}</span>
              </li>`
              }
            )}
          </ul>`)}
  </section>`
}
