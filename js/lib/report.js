// Tätigkeitsbericht je Person (Wunsch und Entscheidungen vom 07.12.2026, nur Admins, Seite „Team“):
// Wer hat im Zeitraum was gemacht? Reine Rechnung ohne Oberfläche und ohne Texte, damit sie sich
// testen lässt. Die Sätze baut ui/report.js.
//
// Quellen (alles, was Admins ohnehin sehen, keine neue Datenbankregel):
// - card_events mit actor = Person: Deals angelegt, verschoben, vergeben, archiviert, Datei
//   (ohne „notiz“ und „aktivitaet…“, die stehen genauer in notes und aktivitaeten)
// - aktivitaeten: geplant (created_by), erledigt (erledigt_von), mit Ergebnis und CloudTalk-Angaben
// - notes mit author = Person, nur an Deals, Kontakten und Firmen (nie an Meetings, die können privat sein)
// - deals mit owner = Person und closed_at im Zeitraum: gewonnen oder verloren
// - meetings, die die Person angelegt hat oder in denen sie Teilnehmerin aus dem Team ist, mit
//   den ersten 3 bis 4 Sätzen der Zusammenfassung (Wunsch vom 07.12.2026). Private Meetings kommen
//   nur, wenn die Person, die den Bericht erstellt, sie ohnehin sieht (Zugriffsregeln, 49).
// Nie: Mails (auch nicht als Anzahl, harte Regel), Notizen an Meetings, Transkripte, Termine aus
// Kalendern, Chat.

export const DEAL_KINDS = ['angelegt', 'spalte', 'projekt', 'zustaendig', 'mitzustaendig_dazu', 'mitzustaendig_weg', 'dringlichkeit', 'faelligkeit', 'titel', 'archiv', 'datei']
// Geplant und erledigt in derselben Minute heißt: gleich als erledigt eingetragen (zum Beispiel ein Anruf)
const SAME_ACTION_MS = 60 * 1000

const low = (x) => String(x || '').trim().toLowerCase()
const ms = (x) => (x ? new Date(x).getTime() : NaN)
// Datum (JJJJ-MM-TT) in Ortszeit, für die Gruppen je Tag
export function localDay(iso) {
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
// Zeitraum in Ortszeit: von 00:00 bis zum Ende des letzten Tages
export function periodBounds(from, to) {
  const start = new Date(from + 'T00:00:00')
  const end = new Date(to + 'T00:00:00')
  end.setDate(end.getDate() + 1)
  return { start: start.getTime(), end: end.getTime(), startIso: start.toISOString(), endIso: end.toISOString() }
}
const inside = (t, b) => Number.isFinite(t) && t >= b.start && t < b.end

// Kurzfassung einer Zusammenfassung: Aufzählungszeichen weg, Zeilen zu Sätzen, die ersten
// höchstens 4 Sätze, insgesamt höchstens maxLen Zeichen (dann am Wortende mit „…“)
export function shortSummary(text, sentences = 4, maxLen = 520) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').replace(/^#+\s*/, '').trim())
    .filter(Boolean)
  // Überschriften ohne Satzzeichen am Ende (zum Beispiel „Zusammenfassung“) zählen nicht
  const body = lines
    .filter((l, i) => !(lines.length > 1 && l.length < 40 && !/[.!?:]$/.test(l) && i === 0))
    .map((l) => (/[.!?…:]$/.test(l) ? l : l + '.'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!body) return ''
  let out = firstSentences(body, sentences)
  if (out.length > maxLen) {
    const cut = out.slice(0, maxLen)
    out = cut.slice(0, Math.max(cut.lastIndexOf(' '), maxLen - 40)).replace(/[\s,;:.]+$/, '') + ' …'
  }
  return out
}

// Satzenden: . ! ? … gefolgt von Leerzeichen und Großbuchstaben oder Ziffer. Nicht nach einer
// Zahl (3. März, 1. Quartal) und nicht nach üblichen Abkürzungen.
const ABBR = /(?:^|\s)(?:z\.\s?B|bzw|ca|Nr|usw|evtl|ggf|inkl|zzgl|vgl|u\.\s?a|d\.\s?h|e\.\s?g|i\.\s?e|etc|Dr|Hr|Fr|Mio|Mrd|Tsd)\.$/i
function firstSentences(text, n) {
  let count = 0
  const re = /[.!?…]+(?=\s+\S)/g
  let m
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length
    const before = text.slice(0, end)
    if (m[0] === '.' && (/\d\.$/.test(before) || ABBR.test(before))) continue
    if (++count === n) return before.trim()
  }
  return text.trim()
}

// Meetings der Person: angelegt oder Teilnehmerin aus dem Team
export const meetingOfPerson = (m, me) => low(m.created_by) === me || (m.teilnehmer_team || []).some((x) => low(x) === me)

// data: { events, activities, notes, deals, meetings } (Zeilen aus der Datenbank)
// Rückgabe: { stats, items (neueste zuerst), days: [{ day, items }] }
export function buildReport({ email, from, to, events = [], activities = [], notes = [], deals = [], meetings = [] }) {
  const me = low(email)
  const b = periodBounds(from, to)
  const items = []

  for (const e of events) {
    if (low(e.actor) !== me || !DEAL_KINDS.includes(e.kind) || !inside(ms(e.at), b)) continue
    items.push({ id: 'e:' + e.id, at: e.at, group: 'deal', kind: e.kind, detail: e.detail || '', card_id: e.card_id, via: e.via || null })
  }

  for (const a of activities) {
    const created = ms(a.created_at)
    const done = ms(a.erledigt_at)
    const mineCreated = low(a.created_by) === me && inside(created, b)
    const mineDone = low(a.erledigt_von) === me && inside(done, b)
    const group = a.art === 'anruf' ? 'anruf' : 'aktivitaet'
    const base = { art: a.art, titel: a.titel || '', faellig: a.faellig, card_id: a.card_id || null, person_id: a.person_id || null, org_id: a.org_id || null }
    const loggedDone = mineCreated && mineDone && Math.abs(done - created) <= SAME_ACTION_MS
    if (mineCreated && !loggedDone) items.push({ id: 'ag:' + a.id, at: a.created_at, group, kind: 'geplant', ...base })
    if (mineDone) items.push({ id: 'ae:' + a.id, at: a.erledigt_at, group, kind: 'erledigt', ergebnis: a.ergebnis || null, anruf: a.anruf || null, ...base })
  }

  for (const n of notes) {
    if (low(n.author) !== me || n.meeting_id || !inside(ms(n.created_at), b)) continue
    items.push({ id: 'n:' + n.id, at: n.created_at, group: 'notiz', kind: 'notiz', text: n.content || '', card_id: n.card_id || null, person_id: n.person_id || null, org_id: n.org_id || null })
  }

  for (const d of deals) {
    if (low(d.owner) !== me || !d.closed_at || !['gewonnen', 'verloren'].includes(d.status)) continue
    // closed_at ist ein Datum ohne Uhrzeit: Mittag, damit es in jeder Zeitzone auf dem Tag bleibt
    const at = new Date(String(d.closed_at).slice(0, 10) + 'T12:00:00').toISOString()
    if (!inside(ms(at), b)) continue
    items.push({ id: 'd:' + d.id, at, group: 'deal', kind: d.status, value_cents: Number(d.value_cents) || 0, card_id: d.card_id })
  }

  for (const m of meetings) {
    if (!meetingOfPerson(m, me) || !inside(ms(m.held_at), b)) continue
    items.push({
      id: 'm:' + m.id,
      at: m.held_at,
      group: 'meeting',
      kind: low(m.created_by) === me ? 'angelegt' : 'teilgenommen',
      titel: m.title || '',
      dauer: Number(m.duration_min) || 0,
      privat: !!m.privat,
      summary: shortSummary(m.summary),
      meeting_id: m.id,
    })
  }

  items.sort((x, y) => String(y.at).localeCompare(String(x.at)))
  const days = []
  for (const it of items) {
    const day = localDay(it.at)
    if (!days.length || days[days.length - 1].day !== day) days.push({ day, items: [] })
    days[days.length - 1].items.push(it)
  }
  return { stats: reportStats(items, me), items, days }
}

export function reportStats(items, me) {
  const of = (g, k) => items.filter((i) => i.group === g && (!k || i.kind === k))
  const calls = items.filter((i) => i.group === 'anruf' && i.kind === 'erledigt')
  const ct = calls.filter((i) => i.anruf)
  const doneActs = items.filter((i) => i.group === 'aktivitaet' && i.kind === 'erledigt')
  const byArt = {}
  for (const i of [...doneActs, ...calls]) byArt[i.art] = (byArt[i.art] || 0) + 1
  const won = of('deal', 'gewonnen')
  return {
    total: items.length,
    activeDays: new Set(items.map((i) => localDay(i.at))).size,
    dealsCreated: of('deal', 'angelegt').length,
    dealsMoved: items.filter((i) => i.group === 'deal' && (i.kind === 'spalte' || i.kind === 'projekt')).length,
    dealsGiven: items.filter((i) => i.group === 'deal' && (i.kind === 'zustaendig' || i.kind === 'mitzustaendig_dazu') && i.detail && low(i.detail) !== me).length,
    won: won.length,
    wonCents: won.reduce((s, i) => s + i.value_cents, 0),
    lost: of('deal', 'verloren').length,
    actsPlanned: items.filter((i) => (i.group === 'aktivitaet' || i.group === 'anruf') && i.kind === 'geplant').length,
    actsDone: doneActs.length + calls.length,
    byArt,
    meetingsShown: doneActs.filter((i) => i.art === 'termin' && i.ergebnis === 'erschienen').length,
    calls: calls.length,
    reached: calls.filter((i) => i.ergebnis === 'erreicht').length,
    notReached: calls.filter((i) => i.ergebnis === 'nicht_erreicht' || i.ergebnis === 'mailbox').length,
    cloudtalk: ct.length,
    talkSeconds: ct.reduce((s, i) => s + (Number(i.anruf.gespraech_s) || 0), 0),
    notes: of('notiz').length,
    meetings: of('meeting').length,
    meetingMinutes: of('meeting').reduce((sum, i) => sum + i.dauer, 0),
  }
}
