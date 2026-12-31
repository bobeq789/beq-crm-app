// Tätigkeitsbericht je Person (Wunsch und Entscheidungen vom 07.12.2026, nur Admins, Seite „Team“):
// Wer hat im Zeitraum was gemacht? Reine Rechnung ohne Oberfläche und ohne Texte, damit sie sich
// testen lässt. Die Sätze baut ui/report.js.
//
// Quellen (alles, was Admins ohnehin sehen, keine neue Datenbankregel):
// - card_events mit actor = Person: Deals angelegt, verschoben, vergeben, archiviert, Datei
//   (ohne „notiz“ und „aktivitaet…“, die stehen genauer in notes und aktivitaeten)
// - aktivitaeten: geplant (created_by), erledigt (Anrufe und Termine bei der Person, die abhakt, sonst bei der zuständigen Person), mit Ergebnis und CloudTalk-Angaben
// - notes mit author = Person, nur an Deals, Kontakten und Firmen (nie an Meetings, die können privat sein)
// - deals mit owner = Person und closed_at im Zeitraum: gewonnen oder verloren
// - meetings, die die Person angelegt hat oder in denen sie Teilnehmerin aus dem Team ist, mit
//   den ersten 3 bis 4 Sätzen der Zusammenfassung (Wunsch vom 07.12.2026). Private Meetings kommen
//   nur, wenn die Person, die den Bericht erstellt, sie ohnehin sieht (Zugriffsregeln, 49).
// - zeiten der Person mit Beginn im Zeitraum (71_zeiten.sql, Wunsch vom 07.12.2026): je Eintrag eine
//   Zeile, dazu Summen je Tag, Woche und Deal (timeSummary()). Laufende Uhren zählen nicht.
// - Termine aus Kalendern (Wunsch vom 15.12.2026, calendarItems()): Termine, die im Zeitraum schon
//   begonnen haben, aus dem eigenen Hauptkalender der Person (außer abgesagt) und aus allen anderen
//   Kalendern nur, wenn sie dort als Gast steht und nicht abgesagt hat oder organisiert. Nur Titel,
//   Zeit, Dauer, Antwort und Zahl der Gäste, nie Beschreibung, Ort oder Namen der Gäste. Sichtbar wie
//   jeder Kalender (can_see_calendar(): die Person selbst, ihr Teamlead, der Super-Admin), das prüft
//   ui/report.js mit canSeeCalendarsOf().
// - Deals, bei denen die Person mit zuständig ist (cards.mitzustaendig, Wunsch vom 17.12.2026,
//   coResponsible()): je Deal der Stand im Zeitraum, damit eine Führungskraft sieht, ob die Deals
//   der anderen vorankommen. Rechnet mit dem, was die App ohnehin geladen hat.
// Nie: Mails (auch nicht als Anzahl, harte Regel), Notizen an Meetings, Transkripte, Chat.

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

// Termine der Person aus den Kalendern (Zeilen aus events). own: Adressen der Person (Anmeldung und
// selbst verbundene Postfächer), main: Kennungen ihrer eigenen Hauptkalender (calendar_id ohne „#“,
// nicht gemeinsam genutzt). Ein Termin, der in mehreren Kalendern liegt, zählt einmal.
const ANSWER_RANK = { organisiert: 6, eigen: 5, accepted: 4, unbekannt: 3, tentative: 2, needsAction: 1 }
const MAX_EVENT_MIN = 24 * 60
export function calendarItems(rows, { own = [], main = [] } = {}, b, now = Date.now()) {
  const mine = new Set(own.map(low))
  const mainCals = new Set(main.map(low))
  const best = new Map()
  for (const ev of rows || []) {
    if (!ev || ev.status === 'cancelled') continue
    const start = ms(ev.start_at)
    if (!inside(start, b) || start > now) continue
    // Gäste mit Antwort (details.gaeste, seit 13_abgleich.sql), bei älteren Zeilen nur die Adressen
    const detailed = ev.details && Array.isArray(ev.details.gaeste)
    const guests = detailed
      ? ev.details.gaeste.filter((g) => g && g.email)
      : (ev.attendees || []).map((email) => ({ email, status: 'unbekannt', organisator: low(email) === low(ev.organizer) }))
    const meGuest = guests.find((g) => mine.has(low(g.email)))
    const iOrganize = mine.has(low(ev.organizer)) || !!(meGuest && meGuest.organisator)
    const inMain = mainCals.has(low(ev.calendar_id))
    if (meGuest && meGuest.status === 'declined') continue
    // Gäste ohne die Person selbst
    const others = guests.filter((g) => !mine.has(low(g.email))).length
    let answer
    // Selbst organisiert ohne weitere Gäste ist ein eigener Termin (Google trägt sich selbst als Organisator ein)
    if (iOrganize) answer = others ? 'organisiert' : 'eigen'
    else if (meGuest) answer = meGuest.status || 'needsAction'
    else if (inMain) answer = 'eigen'
    else continue
    const end = ms(ev.end_at)
    const minuten = ev.all_day || !Number.isFinite(end) ? 0 : Math.min(MAX_EVENT_MIN, Math.max(0, Math.round((end - start) / 60000)))
    const item = {
      id: 'k:' + ev.id,
      at: ev.start_at,
      ende: ev.end_at || null,
      group: 'termin',
      kind: answer,
      titel: ev.title || '',
      ganztaegig: !!ev.all_day,
      minuten,
      gaeste: others,
      event_id: ev.id,
      calendar_id: ev.calendar_id,
    }
    const key = (ev.ical_uid || ev.event_id || ev.id) + '|' + ev.start_at
    const old = best.get(key)
    if (!old || (ANSWER_RANK[answer] || 0) > (ANSWER_RANK[old.kind] || 0)) best.set(key, item)
  }
  return [...best.values()]
}

// data: { events, activities, notes, deals, meetings, zeiten, termine } (Zeilen aus der Datenbank),
// termine: { rows, own, main } oder null, wenn ich die Kalender der Person nicht sehen darf
// Rückgabe: { stats, items (neueste zuerst), days: [{ day, items }] }
// also: weitere Adressen, deren Aktivitäten (geplant und erledigt) zum Bericht der Person zählen
// (Wunsch vom 30.12.2026: was über backoffice@beq.com läuft, steht bei Sebastian Ruppert, auch rückwirkend).
// Solche Einträge tragen ueber = Adresse, damit der Bericht „über …“ dazuschreibt.
// cards: Deals, damit Aktivitäten ohne eigene zuständige Person der Person des Deals zugerechnet werden
// (wie activityHolder() in store.js). Erledigte To-dos und Wiedervorlagen zählen bei der zuständigen Person,
// Anrufe und Termine bei der Person, die abgehakt hat (doneBy(), Entscheidung vom 31.12.2026: Sebastian hakt
// oft To-dos für Mikhail und Alex ab, Tamer führt die Termine aus dem Sekretariat, die Sebastian zugeordnet
// sind). Zählt es bei jemand anderem als der Person, die geklickt hat, trägt der Eintrag durch = Adresse.
// Geplant zählt weiter bei der Person, die angelegt hat.
// Arten, die die Person selbst führt (zählen bei der Person, die abhakt)
const PERSONAL_ARTS = new Set(['anruf', 'termin'])

export function buildReport({ email, from, to, events = [], activities = [], notes = [], deals = [], meetings = [], zeiten = [], termine = null, also = [], cards = [], now = Date.now() }) {
  const me = low(email)
  const extra = new Set((also || []).map(low).filter((x) => x && x !== me))
  const byMe = (addr) => low(addr) === me || extra.has(low(addr))
  const via = (addr) => (extra.has(low(addr)) ? low(addr) : null)
  const cardById = new Map((cards || []).map((c) => [c.id, c]))
  const holderOf = (a) => {
    if (a.zustaendig) return low(a.zustaendig)
    const c = a.card_id ? cardById.get(a.card_id) : null
    if (c) return low(c.assignee || c.created_by || '')
    // Ohne zuständige Person, Deal und Besitzer (kommt in der Datenbank nicht vor): wer erledigt hat
    return low(a.owner || a.erledigt_von || '')
  }
  // Wem eine erledigte Aktivität zählt (Entscheidung vom 31.12.2026): Anrufe und Termine der Person, die
  // abgehakt hat (wer telefoniert oder den Termin führt, trägt das Ergebnis ein), To-dos, Wiedervorlagen und
  // Mails der zuständigen Person der Aktivität (leer: zuständige Person des Deals), egal wer abgehakt hat.
  const doneBy = (a) => (PERSONAL_ARTS.has(a.art) && a.erledigt_von ? low(a.erledigt_von) : holderOf(a))
  const b = periodBounds(from, to)
  const items = []

  for (const e of events) {
    if (low(e.actor) !== me || !DEAL_KINDS.includes(e.kind) || !inside(ms(e.at), b)) continue
    items.push({ id: 'e:' + e.id, at: e.at, group: 'deal', kind: e.kind, detail: e.detail || '', card_id: e.card_id, via: e.via || null })
  }

  for (const a of activities) {
    const created = ms(a.created_at)
    const done = ms(a.erledigt_at)
    const mineCreated = byMe(a.created_by) && inside(created, b)
    const mineDone = !!a.erledigt_at && byMe(doneBy(a)) && inside(done, b)
    const group = a.art === 'anruf' ? 'anruf' : 'aktivitaet'
    const base = { art: a.art, titel: a.titel || '', faellig: a.faellig, card_id: a.card_id || null, person_id: a.person_id || null, org_id: a.org_id || null }
    const loggedDone = mineCreated && mineDone && Math.abs(done - created) <= SAME_ACTION_MS
    if (mineCreated && !loggedDone) items.push({ id: 'ag:' + a.id, at: a.created_at, group, kind: 'geplant', ueber: via(a.created_by), ...base })
    if (mineDone) {
      // Abgehakt von jemand anderem (nicht ich, nicht über eine mitgezählte Adresse): „erledigt von …“
      const durch = a.erledigt_von && !byMe(a.erledigt_von) ? low(a.erledigt_von) : null
      items.push({ id: 'ae:' + a.id, at: a.erledigt_at, group, kind: 'erledigt', ergebnis: a.ergebnis || null, anruf: a.anruf || null, ueber: via(doneBy(a)), durch, ...base })
    }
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

  for (const z of zeiten) {
    if (low(z.person) !== me || !z.ende_at || !inside(ms(z.start_at), b)) continue
    items.push({
      id: 'z:' + z.id,
      at: z.start_at,
      ende: z.ende_at,
      group: 'zeit',
      kind: 'erfasst',
      minuten: Number(z.minuten) || Math.max(0, Math.round((ms(z.ende_at) - ms(z.start_at)) / 60000)),
      notiz: z.notiz || '',
      quelle: z.quelle || 'manuell',
      card_id: z.card_id,
    })
  }

  if (termine) items.push(...calendarItems(termine.rows, termine, b, now))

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
    // Ganztägige Termine (Urlaub, Feiertag, Messe) machen keinen Tag zum Arbeitstag
    // Von anderen erledigte Aktivitäten (durch) machen keinen Tag zum Arbeitstag der Person
    activeDays: new Set(items.filter((i) => !i.ganztaegig && !i.durch).map((i) => localDay(i.at))).size,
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
    timeEntries: of('zeit').length,
    timeMinutes: of('zeit').reduce((sum, i) => sum + i.minuten, 0),
    termine: of('termin').length,
    terminMinutes: of('termin').reduce((sum, i) => sum + i.minuten, 0),
    termineAllDay: of('termin').filter((i) => i.ganztaegig).length,
  }
}

// Deals, bei denen die Person mit zuständig ist (cards.mitzustaendig, nicht selbst zuständig), mit
// ihrem Stand im Zeitraum (Wunsch vom 17.12.2026). Maßgeblich ist, wer heute mit zuständig ist.
// Stand je Deal, in dieser Reihenfolge geprüft:
// - erledigt: Spalte der Art „done“, dorthin gewechselt ab Beginn des Zeitraums (früher erledigte fehlen)
// - ueberfaellig: offene Aktivität oder Fälligkeit des Deals vor dem Stichtag (heute, bei vergangenen
//   Zeiträumen dessen letzter Tag)
// - bewegt: im Zeitraum Aktivität angelegt oder erledigt, Notiz, Zeit, Spaltenwechsel oder Änderung
// - ruhig: nichts davon
// Archivierte Deals und Deals in archivierten Pipelines zählen nicht.
export const CO_ORDER = ['ueberfaellig', 'ruhig', 'bewegt', 'erledigt']
export function coResponsible({ email, from, to, cards = [], stages = [], projects = [], activities = [], notes = [], zeiten = [], now = Date.now() }) {
  const me = low(email)
  const b = periodBounds(from, to)
  const stageById = new Map(stages.map((s) => [s.id, s]))
  const projectById = new Map(projects.map((p) => [p.id, p]))
  const today = localDay(new Date(now).toISOString())
  const lastDay = localDay(new Date(b.end - 1).toISOString())
  const cutoff = lastDay < today ? lastDay : today
  // Nachschlagen je Deal
  const byCard = (rows) => {
    const m = new Map()
    for (const r of rows) {
      if (!r || !r.card_id) continue
      if (!m.has(r.card_id)) m.set(r.card_id, [])
      m.get(r.card_id).push(r)
    }
    return m
  }
  const actsOf = byCard(activities)
  const notesOf = byCard(notes)
  const timesOf = byCard(zeiten)
  const rows = []
  for (const c of cards) {
    if (!c || c.archived || low(c.assignee) === me) continue
    if (!(c.mitzustaendig || []).some((x) => low(x) === me)) continue
    const project = projectById.get(c.project_id)
    if (!project || project.archived) continue
    const stage = stageById.get(c.stage_id) || {}
    const acts = actsOf.get(c.id) || []
    // Letzte Bewegung insgesamt und ob es eine im Zeitraum gab
    const times = [c.updated_at, c.stage_changed_at, c.created_at]
    for (const a of acts) times.push(a.created_at, a.erledigt_at)
    for (const n of notesOf.get(c.id) || []) times.push(n.created_at)
    for (const z of timesOf.get(c.id) || []) times.push(z.ende_at || z.start_at)
    const stamps = times.map(ms).filter((x) => Number.isFinite(x) && x < b.end)
    const lastAt = stamps.length ? new Date(Math.max(...stamps)).toISOString() : null
    const moved = stamps.some((x) => x >= b.start)
    const open = acts.filter((a) => !a.erledigt_at).sort((x, y) => String(x.faellig || '9').localeCompare(String(y.faellig || '9')))
    const overdue = open.filter((a) => a.faellig && String(a.faellig).slice(0, 10) < cutoff)
    const dueOver = !!(c.due_date && String(c.due_date).slice(0, 10) < cutoff)
    const base = {
      card_id: c.id,
      titel: c.title || '',
      zustaendig: low(c.assignee) || null,
      pipeline: project.name || '',
      spalte: stage.name || '',
      lastAt,
      naechste: open.find((a) => !a.faellig || String(a.faellig).slice(0, 10) >= cutoff) || null,
    }
    if (stage.kind === 'done') {
      const doneAt = ms(c.stage_changed_at)
      if (!Number.isFinite(doneAt) || doneAt < b.start) continue
      if (doneAt < b.end) {
        rows.push({ ...base, status: 'erledigt', doneAt: c.stage_changed_at })
        continue
      }
    }
    if (overdue.length || dueOver) {
      const first = overdue[0] || null
      rows.push({ ...base, status: 'ueberfaellig', ueberfaellig: first, ueberfaelligSeit: first ? first.faellig : c.due_date, dealFaellig: dueOver ? c.due_date : null, weitere: Math.max(0, overdue.length - 1) })
    } else rows.push({ ...base, status: moved ? 'bewegt' : 'ruhig' })
  }
  const key = (r) => (r.status === 'ueberfaellig' ? String(r.ueberfaelligSeit || '') : r.status === 'ruhig' ? String(r.lastAt || '') : '')
  rows.sort((x, y) => {
    const o = CO_ORDER.indexOf(x.status) - CO_ORDER.indexOf(y.status)
    if (o) return o
    if (x.status === 'ueberfaellig' || x.status === 'ruhig') return key(x).localeCompare(key(y)) || x.titel.localeCompare(y.titel, 'de')
    const a = x.status === 'erledigt' ? x.doneAt : x.lastAt
    const c = y.status === 'erledigt' ? y.doneAt : y.lastAt
    return String(c || '').localeCompare(String(a || '')) || x.titel.localeCompare(y.titel, 'de')
  })
  const count = (st) => rows.filter((r) => r.status === st).length
  return { rows, total: rows.length, ueberfaellig: count('ueberfaellig'), ruhig: count('ruhig'), bewegt: count('bewegt'), erledigt: count('erledigt') }
}

// Montag der Woche (JJJJ-MM-TT, Ortszeit)
export function weekStart(day) {
  const d = new Date(day + 'T00:00:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return localDay(d.toISOString())
}

// Erfasste Zeit je Tag, je Woche (ab Montag) und je Deal, jeweils absteigend sortiert
export function timeSummary(items) {
  const times = items.filter((i) => i.group === 'zeit')
  const add = (map, key, min) => map.set(key, (map.get(key) || 0) + min)
  const days = new Map()
  const weeks = new Map()
  const deals = new Map()
  for (const i of times) {
    const day = localDay(i.at)
    add(days, day, i.minuten)
    add(weeks, weekStart(day), i.minuten)
    add(deals, i.card_id, i.minuten)
  }
  const list = (map, key) => [...map].map(([k, minuten]) => ({ [key]: k, minuten }))
  return {
    total: times.reduce((s, i) => s + i.minuten, 0),
    byDay: list(days, 'day').sort((a, b) => b.day.localeCompare(a.day)),
    byWeek: list(weeks, 'week').sort((a, b) => b.week.localeCompare(a.week)),
    byDeal: list(deals, 'card_id').sort((a, b) => b.minuten - a.minuten),
  }
}

