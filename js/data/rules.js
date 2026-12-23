// Regeln, die in Supabase die Datenbank selbst übernimmt (Standardwerte, Trigger, Kaskaden, Grenzen für Gäste).
// Der Demo-Modus nutzt sie als „Datenbank“, die App nutzt sie, um Änderungen sofort anzuzeigen.
import { uid, nowIso, parsePhone } from '../lib/util.js'
import { t } from '../i18n.js'

export const TABLES = [
  'team_members',
  'projects',
  'stages',
  'organizations',
  'persons',
  'meetings',
  'meeting_persons',
  'cards',
  'card_shares',
  'notes',
  'events',
  'event_persons',
  'emails',
  'email_persons',
]

// Verlauf und „gesehen“: nicht beim Start geladen, sondern je Karte bzw. als Marken
export const EXTRA_TABLES = ['card_events', 'card_seen']

// Beim Start geladen, aber verzichtbar: fehlt die Tabelle (SQL-Datei noch nicht
// ausgeführt), bleibt die Liste einfach leer
export const OPTIONAL_TABLES = ['project_shares', 'products', 'deals', 'deal_items', 'mailboxes', 'aktivitaeten', 'unteraufgaben', 'kalender_abos', 'meeting_deals', 'zeiten', 'produkt_kategorien', 'angebote']

// Nur im Demo-Modus: Dateien an Aufgaben (in Supabase liegen sie im Storage, nicht in einer Tabelle)
export const DEMO_TABLES = ['files', 'nachfass_aus', 'nutzer_gesehen', 'nutzer_einstellungen', 'mail_spuren', 'kontakt_altdaten', 'chat_raeume', 'chat_mitglieder', 'chat_nachrichten', 'chat_gelesen', 'chat_reaktionen', 'chat_dateien', 'postfach_kalender']

const WITH_UPDATED_AT = new Set(['projects', 'organizations', 'persons', 'meetings', 'cards', 'notes', 'events', 'products', 'deals', 'aktivitaeten', 'unteraufgaben', 'zeiten'])
const WITH_CREATED_AT = new Set(['team_members', 'projects', 'stages', 'organizations', 'persons', 'meetings', 'cards', 'card_shares', 'project_shares', 'notes', 'emails', 'products', 'deals', 'deal_items', 'aktivitaeten', 'unteraufgaben', 'meeting_deals', 'zeiten', 'angebote'])

const DEFAULTS = {
  team_members: { role: 'mitglied', active: true, sales_team: null, team_lead: false, super_admin: false, sales_einblick: false },
  projects: { color: '#37BA98', sort: 0, archived: false },
  stages: { sort: 0, probability: null, termin_ergebnis: null },
  organizations: { website: null, domain: null, address: null, industry: null, labels: [], external_id: null },
  persons: { org_id: null, position: null, emails: [], phones: [], linkedin_url: null, labels: [], external_id: null, betreuer: null, herkunft: null },
  meetings: {
    duration_min: null,
    project_id: null,
    summary: null,
    action_items: null,
    extra_names: [],
    source: 'manuell',
    external_id: null,
    created_by: null,
    // 49_meeting_sichtbar.sql: neue Meetings sind privat
    privat: true,
    teilnehmer_team: [],
  },
  meeting_persons: {},
  // Meetings am Deal (69_meeting_deals.sql)
  meeting_deals: { auto: false, created_by: null },
  // Zeiterfassung (71_zeiten.sql)
  zeiten: { ende_at: null, minuten: null, notiz: null, quelle: 'manuell' },
  cards: {
    description: null,
    person_id: null,
    org_id: null,
    assignee: null,
    priority: null,
    due_date: null,
    archived: false,
    meeting_id: null,
    external_id: null,
    created_by: null,
    labels: [],
    mitzustaendig: [],
    vergeben_von: null,
  },
  card_shares: { created_by: null },
  project_shares: { created_by: null },
  products: { price_cents: 0, places: 0, bonus_places: 0, active: true, sort: 0 },
  // Angebote (81_angebote.sql)
  angebote: { status: 'entwurf', positionen: [], kategorien: [], betrag_cents: 0, version: 1, ersetzt: null, person_id: null, empfaenger_email: null, gueltig_bis: null, mail_betreff: null, mail_id: null, gmail_link: null, datei_pfad: null, datei_name: null, notiz: null },
  deals: { status: 'offen', value_cents: 0, probability: null, expected_close: null, closed_at: null, lost_reason: null, external_id: null, created_by: null },
  deal_items: { product_id: null, quantity: 1, unit_price_cents: 0, discount_percent: 0, places: 0, bonus_places: 0, sort: 0 },
  notes: { card_id: null, person_id: null, org_id: null, meeting_id: null, internal: false, author: null, external_id: null, mentions: [] },
  events: { all_day: false, attendees: [], location: null, meet_url: null, html_link: null, description: null, status: 'confirmed' },
  event_persons: {},
  emails: { to_emails: [], cc_emails: [], attachments: [] },
  email_persons: {},
  aktivitaeten: { owner: null, card_id: null, person_id: null, org_id: null, art: 'wiedervorlage', titel: null, uhrzeit: null, zustaendig: null, bereich: null, erledigt_at: null, erledigt_von: null, created_by: null, ergebnis: null, ergebnis_at: null, ergebnis_von: null, termin_uid: null, termin_weg_at: null, anruf: null },
  unteraufgaben: { zustaendig: null, faellig: null, position: 0, erledigt_at: null, erledigt_von: null, created_by: null },
}

const lower = (x) => String(x || '').trim().toLowerCase()

// Weitere Zuständige und „vergeben von“ wie tg_cards_zustaendige() in 90_vergeben_mitzustaendig.sql:
// klein, ohne Doppelte, ohne die Hauptperson. „Vergeben von“ ist, wer die Hauptperson zuletzt auf
// jemand anderen gesetzt hat, leer beim selbst Nehmen. Seit 90 bleibt, wer vergibt, als weitere
// zuständige Person dran (nur Teammitglieder ohne Gäste, höchstens 10 weitere).
let giverAllowed = () => true
// Die App sagt hier, ob die angemeldete Person Teammitglied ohne Gast ist (store.js)
export function setGiverCheck(fn) {
  giverAllowed = fn
}
export const MAX_CO_HOLDERS = 10
function cardHoldersClean(r, old, me) {
  if (!old || r.assignee !== old.assignee) r.assignee = lower(r.assignee) || null
  const seen = new Set()
  r.mitzustaendig = (r.mitzustaendig || []).map(lower).filter((x) => x && x !== r.assignee && !seen.has(x) && seen.add(x))
  if (!me) return
  if (!old || r.assignee !== old.assignee) {
    r.vergeben_von = r.assignee && r.assignee !== lower(me) ? lower(me) : null
    const giver = r.vergeben_von
    if (giver && !r.mitzustaendig.includes(giver) && r.mitzustaendig.length < MAX_CO_HOLDERS && giverAllowed(giver)) {
      r.mitzustaendig = [...r.mitzustaendig, giver]
    }
  } else r.vergeben_von = old.vergeben_von || null
}

// Vorschlag für den Bereich einer Aktivität wie aktivitaet_bereich_vorschlag() in 36_meine_pipeline.sql:
// Sales an Kontakt, Firma oder Aufgabe mit Deal, sonst intern
export function activityAreaSuggestion(db, a) {
  if (a.person_id || a.org_id) return 'sales'
  if (a.card_id && (db.deals || []).some((d) => d.card_id === a.card_id)) return 'sales'
  return 'intern'
}

// Neuer Datensatz mit allem, was die Datenbank selbst ergänzt
export function prepareInsert(table, row, me) {
  const now = nowIso()
  const r = { ...DEFAULTS[table], ...row }
  if (!r.id) r.id = uid()
  if (WITH_CREATED_AT.has(table) && !r.created_at) r.created_at = now
  if (WITH_UPDATED_AT.has(table)) r.updated_at = r.updated_at || now
  if ((table === 'cards' || table === 'meetings' || table === 'deals' || table === 'meeting_deals') && me) r.created_by = me
  if (table === 'deals') dealDates(r)
  if (table === 'cards' && !r.stage_changed_at) r.stage_changed_at = now
  if (table === 'cards') cardHoldersClean(r, null, me)
  // Unteraufgaben wie tg_unteraufgaben_before() in 36_meine_pipeline.sql
  if (table === 'unteraufgaben') {
    r.titel = String(r.titel || '').trim()
    r.zustaendig = lower(r.zustaendig) || null
    if (me) r.created_by = lower(me)
    r.erledigt_von = r.erledigt_at ? lower(me) || r.erledigt_von : null
  }
  if (table === 'notes' && me) r.author = me
  // Aktivitäten wie tg_aktivitaeten_before() in 19_aktivitaeten.sql
  if (table === 'aktivitaeten') {
    if (me) r.owner = r.created_by = me
    r.titel = String(r.titel || '').trim() || null
    r.zustaendig = String(r.zustaendig || '').trim().toLowerCase() || null
    if (r.erledigt_at && me) r.erledigt_von = me
    // Kalender-Kennung setzt nur die Datenbank (60_termin_kennzahlen.sql)
    if (me) r.termin_uid = r.termin_weg_at = null
    // Angaben von CloudTalk setzt nur der Dienst (tg_aktivitaeten_anruf() in 64_cloudtalk.sql)
    if (me) {
      r.anruf = null
      if (String(r.external_id || '').startsWith('cloudtalk:')) r.external_id = null
    }
    activityResultClean(r, null, me)
  }
  // Wer geteilt hat (Standardwert in 05_projekte_teilen.sql)
  if ((table === 'card_shares' || table === 'project_shares') && me && !r.created_by) r.created_by = me
  if (table === 'zeiten') timeEntryClean(r, null, me)
  return r
}

// Zeiterfassung wie tg_zeiten_vorher() in 71_zeiten.sql: Person aus der Anmeldung, Minuten und
// Notiz von der Datenbank, nichts in der Zukunft, höchstens 24 Stunden, Ende nach Beginn
export function timeEntryClean(r, old, me) {
  if (me) r.person = old ? old.person : lower(me)
  if (old) r.created_at = old.created_at
  r.quelle = r.quelle || 'manuell'
  r.notiz = String(r.notiz || '').trim() || null
  const start = Date.parse(r.start_at)
  const end = r.ende_at ? Date.parse(r.ende_at) : null
  const soon = Date.now() + 5 * 60000
  if (!Number.isFinite(start)) throw dbError('22023', 'Bitte einen Beginn eintragen.')
  if (me && (start > soon || (end !== null && end > soon))) throw dbError('22023', 'Eine Zeit kann nicht in der Zukunft liegen.')
  if (end !== null && end <= start) throw dbError('23514', 'zeiten_ende')
  if (end !== null && end - start > 24 * 3600000) throw dbError('23514', 'zeiten_dauer')
  if (r.notiz && r.notiz.length > 500) throw dbError('23514', 'zeiten_notiz')
  r.minuten = end === null ? null : Math.max(0, Math.round((end - start) / 60000))
}

// Geänderter Datensatz: updated_at, Spaltenwechsel, Autor bleibt. me: wer ändert (für „vergeben von“)
export function prepareUpdate(table, old, patch, me = null) {
  const r = { ...old, ...patch }
  if (WITH_UPDATED_AT.has(table)) r.updated_at = nowIso()
  if (table === 'cards' && 'stage_id' in patch && patch.stage_id !== old.stage_id) r.stage_changed_at = nowIso()
  if (table === 'cards') cardHoldersClean(r, old, me)
  if (table === 'unteraufgaben') {
    r.card_id = old.card_id
    r.titel = String(r.titel || '').trim()
    r.zustaendig = lower(r.zustaendig) || null
    if (r.erledigt_at && !old.erledigt_at) r.erledigt_von = lower(me) || r.erledigt_von || null
    else if (!r.erledigt_at) r.erledigt_von = null
    else r.erledigt_von = old.erledigt_von
  }
  if ('created_by' in old) r.created_by = old.created_by
  if (table === 'notes') r.author = old.author
  if (table === 'deals') dealDates(r)
  if (table === 'aktivitaeten') {
    r.owner = old.owner
    if ('titel' in patch) r.titel = String(patch.titel || '').trim() || null
    if ('zustaendig' in patch) r.zustaendig = String(patch.zustaendig || '').trim().toLowerCase() || null
    if (!r.erledigt_at) r.erledigt_von = null
    r.bereich = r.bereich || old.bereich || null
    r.termin_uid = old.termin_uid ?? null
    r.termin_weg_at = old.termin_weg_at ?? null
    if (me) {
      r.anruf = old.anruf ?? null
      if (String(old.external_id || '').startsWith('cloudtalk:') || String(r.external_id || '').startsWith('cloudtalk:')) r.external_id = old.external_id ?? null
    }
    activityResultClean(r, old, me)
  }
  if (table === 'zeiten') timeEntryClean(r, old, me)
  return r
}

// Deal: Abschlussdatum folgt dem Status (wie tg_deals_before() in 08_sales.sql)
function dealDates(r) {
  r.owner = String(r.owner || '').toLowerCase()
  if ((r.status === 'gewonnen' || r.status === 'verloren') && !r.closed_at) r.closed_at = nowIso().slice(0, 10)
  if (r.status === 'offen') r.closed_at = null
  if (r.status !== 'verloren') r.lost_reason = null
}

// Wert eines Deals aus seinen Produktzeilen (wie tg_deal_items_sum() in 08_sales.sql).
// Ohne Produktzeilen bleibt der eingegebene Wert.
export function itemTotal(item) {
  return Math.round((Number(item.quantity) * Number(item.unit_price_cents) * (100 - Number(item.discount_percent || 0))) / 100)
}
export function recalcDeal(db, dealId) {
  const items = (db.deal_items || []).filter((i) => i.deal_id === dealId)
  if (!items.length) return
  const value = items.reduce((sum, i) => sum + itemTotal(i), 0)
  db.deals = db.deals.map((d) => (d.id === dealId ? { ...d, value_cents: value } : d))
}

// Darf „me“ die Zahlen dieses Besitzers sehen? (wie can_see_sales() in 08_sales.sql)
export function canSeeSales(db, me, owner) {
  const self = db.team_members.find((t) => t.email.toLowerCase() === String(me).toLowerCase() && t.active)
  if (!self || self.role === 'gast') return false
  const o = String(owner || '').toLowerCase()
  if (self.role === 'admin' || o === self.email.toLowerCase()) return true
  if (!self.team_lead || !self.sales_team) return false
  return db.team_members.some((t) => t.email.toLowerCase() === o && t.sales_team === self.sales_team)
}

// Leads mit Trichter, ohne Deal (wie lead_trichter() in 72_sales_einblick.sql)
export function leadFunnelRows(db) {
  return (db.lead_quellen || []).map((q) => {
    const acts = (db.aktivitaeten || []).filter((a) => a.card_id === q.card_id && a.art === 'termin')
    const won = (db.deals || []).find((d) => d.card_id === q.card_id && d.status === 'gewonnen')
    return {
      card_id: null,
      kampagne: q.kampagne,
      kampagne_id: q.kampagne_id,
      anzeige_id: q.anzeige_id || null,
      eingang_at: q.eingang_at,
      trichter: {
        termin: acts.some((a) => a.ergebnis !== 'abgesagt'),
        erschienen: acts.some((a) => a.ergebnis === 'erschienen'),
        wonCents: won ? Number(won.value_cents) || 0 : null,
      },
    }
  })
}

// Fehler wie aus der Datenbank, damit beide Wege gleich reagieren
export function dbError(code, message) {
  const e = new Error(message)
  e.code = code
  return e
}

// Prüfungen, die in Supabase Einschränkungen der Tabellen übernehmen
export function checkInsert(db, table, row) {
  if (table === 'stages' && row.kind === 'done' && db.stages.some((s) => s.project_id === row.project_id && s.kind === 'done')) {
    throw dbError('23505', 'stages_one_done_per_project')
  }
  if (table === 'notes' && !row.card_id && !row.person_id && !row.org_id && !row.meeting_id) {
    throw dbError('23514', 'notes_has_parent')
  }
  if (table === 'aktivitaeten' && !row.card_id && !row.person_id && !row.org_id) {
    throw dbError('23514', t('Eine Aktivität braucht einen Deal, einen Kontakt oder eine Firma.'))
  }
  const pairs = { meeting_persons: ['meeting_id', 'person_id'], meeting_deals: ['meeting_id', 'card_id'], event_persons: ['event_id', 'person_id'], email_persons: ['email_id', 'person_id'] }
  if (pairs[table]) {
    const [a, b] = pairs[table]
    if (db[table].some((m) => m[a] === row[a] && m[b] === row[b])) throw dbError('23505', table + '_unique')
  }
  if (table === 'card_shares' && db.card_shares.some((s) => s.card_id === row.card_id && s.email.toLowerCase() === row.email.toLowerCase())) {
    throw dbError('23505', 'card_shares_unique')
  }
  if (table === 'project_shares' && db.project_shares.some((s) => s.project_id === row.project_id && s.email.toLowerCase() === row.email.toLowerCase())) {
    throw dbError('23505', 'project_shares_unique')
  }
}

export function checkDelete(db, table, id) {
  if (table === 'stages' && db.cards.some((c) => c.stage_id === id)) throw dbError('23503', 'cards_stage_id_fkey')
  if (table === 'projects' && db.cards.some((c) => c.project_id === id)) throw dbError('23503', 'cards_project_id_fkey')
}

// Aktives Teammitglied (admin oder mitglied), wie is_team_address() in 04_zustaendig.sql
export function isTeamAddress(db, address) {
  const a = String(address || '').toLowerCase()
  return db.team_members.some((t) => t.email.toLowerCase() === a && t.active && t.role !== 'gast')
}

// ------------------------------------------------------------
// Meetings privat oder für alle wie 49_meeting_sichtbar.sql
// ------------------------------------------------------------
// Privat sehen nur, wer es angelegt hat, und die Teilnehmer aus dem Team (auch Admins sonst nicht).
// Meetings ohne Angabe (ältere Demo-Stände) gelten wie in der Datenbank als für alle.
export function canSeeMeeting(m, me) {
  if (!m) return false
  if (!m.privat) return true
  const e = lower(me)
  return lower(m.created_by) === e || (m.teilnehmer_team || []).map(lower).includes(e)
}

// Wie sieht_meeting_ueber_deal() (77_meeting_ueber_deal.sql): ein privates Meeting, das einem Deal
// zugeordnet ist, liest jedes Teammitglied, das den Deal sieht. Nur lesen, Schreiben prüft weiter
// canSeeMeeting(). Gäste nie (die Demo-Sicht für Gäste filtert Meetings ohnehin weg).
export function canReadMeeting(db, m, me) {
  if (canSeeMeeting(m, me)) return true
  if (!m) return false
  const hidden = hiddenForMe(db, me).cards
  return (db.meeting_deals || []).some((r) => r.meeting_id === m.id && !hidden.has(r.card_id) && (db.cards || []).some((c) => c.id === r.card_id))
}

// Wie tg_meetings_sichtbar(): Teilnehmer aus dem Team nur aktive Teammitglieder ohne Gäste,
// klein und je einmal. Sichtbarkeit und Teilnehmer ändert nur, wer das Meeting angelegt hat.
export function meetingVisibilityClean(db, r, old, me) {
  r.privat = r.privat === undefined || r.privat === null ? true : !!r.privat
  const changedTeam = !old || JSON.stringify(r.teilnehmer_team || []) !== JSON.stringify(old.teilnehmer_team || [])
  if (changedTeam) {
    r.teilnehmer_team = [...new Set((r.teilnehmer_team || []).map(lower).filter((a) => isTeamAddress(db, a)))].sort()
  }
  if (!old) return r
  const changed = !!r.privat !== !!old.privat || JSON.stringify(r.teilnehmer_team || []) !== JSON.stringify(old.teilnehmer_team || [])
  if (changed && lower(old.created_by) !== lower(me)) throw dbError('42501', 'Nur wer das Meeting angelegt hat, legt fest, wer es sieht.')
  return r
}

// Transkript wie tg_meeting_transkript() in 50_meeting_transkript.sql: leer heißt keins, höchstens
// 2 Millionen Zeichen, Länge, Herkunft und Zeit setzt die Datenbank. Von Hand geändert heißt
// „manuell“, außer der Import setzt die Herkunft ausdrücklich neu.
export const MAX_TRANSCRIPT = 2000000
export function meetingTranscriptClean(r, old) {
  if (typeof r.transkript === 'string' && !r.transkript.trim()) r.transkript = null
  if (r.transkript === undefined) r.transkript = null
  if (String(r.transkript || '').length > MAX_TRANSCRIPT) throw dbError('22023', 'Das Transkript ist zu lang (höchstens 2 Millionen Zeichen). Bitte kürzen.')
  r.transkript_laenge = r.transkript ? r.transkript.length : 0
  const changed = !old || r.transkript !== (old.transkript ?? null)
  if (!r.transkript) {
    r.transkript_quelle = null
    r.transkript_at = null
  } else if (changed) {
    if (old && (r.transkript_quelle ?? null) === (old.transkript_quelle ?? null)) r.transkript_quelle = 'manuell'
    r.transkript_quelle = r.transkript_quelle || 'manuell'
    r.transkript_at = new Date().toISOString()
  } else {
    r.transkript_quelle = old.transkript_quelle ?? null
    r.transkript_at = old.transkript_at ?? null
  }
  return r
}
// Wie die App Meetings bekommt: ohne das Transkript selbst (das lädt sie erst beim Aufklappen)
export const withoutTranscript = (m) => {
  if (!m) return m
  const { transkript, ...rest } = m
  return { ...rest, transkript_laenge: m.transkript_laenge || 0, transkript_quelle: m.transkript_quelle ?? null, transkript_at: m.transkript_at ?? null }
}

// Pipelines nur für Admins (65_pipeline_nur_admins.sql): was die Person nicht sieht.
// Für Admins leer, sonst alle Pipelines mit nur_admins samt ihren Deals.
export function hiddenForMe(db, me) {
  const admin = (db.team_members || []).some((t) => t.email === me && t.active && t.role === 'admin')
  const projects = new Set(admin ? [] : (db.projects || []).filter((p) => p.nur_admins).map((p) => p.id))
  const cards = new Set((db.cards || []).filter((c) => projects.has(c.project_id)).map((c) => c.id))
  return { projects, cards }
}

// Was ein Teammitglied sieht: private Meetings anderer samt Notizen und Teilnehmern nicht,
// Pipelines nur für Admins samt Spalten, Deals und allem, was an diesen Deals hängt, nicht
export function memberView(db, me) {
  const visible = new Set(db.meetings.filter((m) => canSeeMeeting(m, me)).map((m) => m.id))
  // Lesen auch über einen sichtbaren Deal (77), Notizen am Meeting bleiben privat
  const readable = new Set(db.meetings.filter((m) => canReadMeeting(db, m, me)).map((m) => m.id))
  const hidden = hiddenForMe(db, me)
  const view = {
    ...db,
    meetings: db.meetings.filter((m) => readable.has(m.id)).map(withoutTranscript),
    meeting_persons: db.meeting_persons.filter((x) => readable.has(x.meeting_id)),
    meeting_deals: (db.meeting_deals || []).filter((x) => readable.has(x.meeting_id)),
    // Zeiterfassung (71_zeiten.sql): eigene, Admins alle, Gäste nie
    zeiten: (db.zeiten || []).filter((z) => {
      const t = (db.team_members || []).find((x) => x.email === me && x.active)
      return t && t.role !== 'gast' && (t.role === 'admin' || z.person === lower(me))
    }),
    notes: db.notes.filter((n) => !n.meeting_id || visible.has(n.meeting_id)),
    // Angebote (81_angebote.sql) wie Wert und Status, mit Sales-Einblick nur lesen
    angebote: (db.angebote || []).filter((a) => {
      const t = (db.team_members || []).find((x) => x.email === me && x.active)
      return t && t.role !== 'gast' && (canSeeSales(db, me, a.owner) || t.role === 'admin' || !!t.sales_einblick)
    }),
  }
  if (!hidden.projects.size) return view
  for (const [table, rows] of Object.entries(view)) {
    if (!Array.isArray(rows)) continue
    if (table === 'projects') view[table] = rows.filter((r) => !hidden.projects.has(r.id))
    else if (table === 'stages' || table === 'project_shares' || table === 'cards') view[table] = rows.filter((r) => !hidden.projects.has(r.project_id))
    else if (rows.some((r) => r && r.card_id)) view[table] = rows.filter((r) => !r || !hidden.cards.has(r.card_id))
  }
  return view
}

// Gäste: an einer Karte nur Spalte (im selben Projekt), Dringlichkeit, Fälligkeit und
// Zuständig (sich selbst, ein Teammitglied oder niemand), wie 04_zustaendig.sql
export function checkGuestCardUpdate(db, old, patch, me) {
  const allowed = new Set(['stage_id', 'priority', 'due_date', 'assignee'])
  if (Object.keys(patch).some((k) => !allowed.has(k))) throw dbError('42501', 'guest_guard')
  if ('stage_id' in patch && !db.stages.some((s) => s.id === patch.stage_id && s.project_id === old.project_id)) {
    throw dbError('42501', 'guest_guard_stage')
  }
  const a = patch.assignee
  if ('assignee' in patch && a && a.toLowerCase() !== String(me).toLowerCase() && !isTeamAddress(db, a)) {
    throw dbError('42501', 'guest_guard_assignee')
  }
}

// Gast legt eine Aufgabe in einem ganz geteilten Projekt an (guest_insert in 05_projekte_teilen.sql)
export function checkGuestCardInsert(db, row, me) {
  const shared = db.project_shares.some((s) => s.project_id === row.project_id && s.email.toLowerCase() === String(me).toLowerCase())
  const stageOk = db.stages.some((s) => s.id === row.stage_id && s.project_id === row.project_id)
  const a = row.assignee
  const assigneeOk = !a || a.toLowerCase() === String(me).toLowerCase() || isTeamAddress(db, a)
  if (!shared || row.person_id || row.org_id || row.meeting_id || row.archived || !stageOk || !assigneeOk) {
    throw dbError('42501', 'new row violates row-level security policy')
  }
}

// Weist ein Teammitglied einem Gast zu, wird die Karte mit ihm geteilt (Trigger
// share_assignee in 04_zustaendig.sql). Gibt die neue Freigabe zurück oder null.
export function autoShareFor(db, old, card) {
  const a = String(card.assignee || '').toLowerCase()
  if (!a || (old && String(old.assignee || '').toLowerCase() === a)) return null
  const guest = db.team_members.some((t) => t.email.toLowerCase() === a && t.active && t.role === 'gast')
  if (!guest || db.card_shares.some((s) => s.card_id === card.id && s.email.toLowerCase() === a)) return null
  return { id: uid(), card_id: card.id, email: a, created_at: nowIso() }
}

// Letzte Zuweisung je Karte (wie last_handovers() in 04_zustaendig.sql)
export function lastHandovers(db) {
  const map = new Map()
  ;(db.card_events || []).forEach((e) => {
    if (e.kind !== 'zustaendig') return
    const prev = map.get(e.card_id)
    if (!prev || e.at > prev.at) map.set(e.card_id, { card_id: e.card_id, actor: (e.actor || '').toLowerCase(), at: e.at, assignee: e.detail || null })
  })
  return [...map.values()]
}

// Eine neue Notiz schiebt Aufgabe, Kontakt und Firma nach oben. Eine Aktivität an einer
// Aufgabe gilt wie eine Notiz als Änderung der Aufgabe (tg_aktivitaeten_card()).
export function afterInsert(db, table, row) {
  if (table === 'aktivitaeten' || table === 'unteraufgaben') return touchCard(db, row.card_id, row.updated_at)
  if (table !== 'notes') return
  const now = row.created_at || nowIso()
  const touch = (t, id) => {
    if (!id) return
    db[t] = db[t].map((x) => (x.id === id ? { ...x, updated_at: now } : x))
  }
  touch('cards', row.card_id)
  touch('persons', row.person_id)
  touch('organizations', row.org_id)
}

// Nächtliches Archiv wie archiv_erledigte() in 24_archiv.sql (Frage 21): erledigt, seit 30 Tagen
// unverändert, ohne offenen Deal und ohne offene Aktivität. updated_at bleibt, der Verlauf
// bekommt „archiviert“ ohne Person. Die Demo ruft das beim Laden auf. Gibt die Zahl zurück.
export function archiveOldDone(db, days = 30, now = new Date()) {
  const limit = new Date(now.getTime() - days * 864e5).toISOString()
  const doneStages = new Set(db.stages.filter((s) => s.kind === 'done').map((s) => s.id))
  let n = 0
  db.cards = db.cards.map((c) => {
    if (c.archived || !doneStages.has(c.stage_id) || !(String(c.updated_at) < limit)) return c
    if ((db.deals || []).some((d) => d.card_id === c.id && d.status === 'offen')) return c
    if ((db.aktivitaeten || []).some((a) => a.card_id === c.id && !a.erledigt_at)) return c
    n += 1
    db.card_events.push({ id: uid(), card_id: c.id, actor: null, kind: 'archiv', detail: 'archiviert', at: now.toISOString() })
    return { ...c, archived: true }
  })
  return n
}

export function afterUpdate(db, table, row) {
  if (table === 'aktivitaeten' || table === 'unteraufgaben') touchCard(db, row.card_id, row.updated_at)
}
export function touchCard(db, cardId, at) {
  if (!cardId) return
  db.cards = db.cards.map((c) => (c.id === cardId ? { ...c, updated_at: at || nowIso() } : c))
}

// Was beim Löschen mit abhängigen Einträgen passiert (wie in 01_schema.sql)
export function cascadeDelete(db, table, id) {
  const drop = (t, field) => {
    db[t] = db[t].filter((x) => x[field] !== id)
  }
  const unset = (t, field) => {
    db[t] = db[t].map((x) => (x[field] === id ? { ...x, [field]: null } : x))
  }
  if (table === 'projects') {
    drop('stages', 'project_id')
    if (db.project_shares) drop('project_shares', 'project_id')
    unset('meetings', 'project_id')
  }
  if (table === 'persons' && db.kontakt_altdaten) drop('kontakt_altdaten', 'person_id')
  if (table === 'cards') {
    drop('notes', 'card_id')
    drop('card_shares', 'card_id')
    if (db.card_events) drop('card_events', 'card_id')
    if (db.card_seen) drop('card_seen', 'card_id')
    if (db.files) drop('files', 'card_id')
    if (db.aktivitaeten) drop('aktivitaeten', 'card_id')
    if (db.unteraufgaben) drop('unteraufgaben', 'card_id')
    if (db.meeting_deals) drop('meeting_deals', 'card_id')
    if (db.zeiten) drop('zeiten', 'card_id')
    if (db.deals) {
      const gone = new Set(db.deals.filter((d) => d.card_id === id).map((d) => d.id))
      db.deals = db.deals.filter((d) => d.card_id !== id)
      db.deal_items = db.deal_items.filter((i) => !gone.has(i.deal_id))
    }
  }
  if (table === 'deals' && db.deal_items) drop('deal_items', 'deal_id')
  if (table === 'products' && db.deal_items) unset('deal_items', 'product_id')
  if (table === 'persons') {
    drop('notes', 'person_id')
    drop('meeting_persons', 'person_id')
    drop('event_persons', 'person_id')
    drop('email_persons', 'person_id')
    unset('cards', 'person_id')
    if (db.aktivitaeten) {
      unset('aktivitaeten', 'person_id')
      dropOrphanActivities(db)
    }
  }
  if (table === 'organizations') {
    drop('notes', 'org_id')
    unset('persons', 'org_id')
    unset('cards', 'org_id')
    if (db.aktivitaeten) {
      unset('aktivitaeten', 'org_id')
      dropOrphanActivities(db)
    }
  }
  if (table === 'meetings') {
    drop('notes', 'meeting_id')
    drop('meeting_persons', 'meeting_id')
    if (db.meeting_deals) drop('meeting_deals', 'meeting_id')
    unset('cards', 'meeting_id')
  }
  if (table === 'events') drop('event_persons', 'event_id')
  if (table === 'emails') drop('email_persons', 'email_id')
}

// Aktivitäten ohne Aufgabe, Kontakt und Firma verschwinden (tg_aktivitaeten_waisen())
function dropOrphanActivities(db) {
  db.aktivitaeten = db.aktivitaeten.filter((a) => a.card_id || a.person_id || a.org_id)
}

export function emptyDb() {
  return Object.fromEntries([...TABLES, ...OPTIONAL_TABLES, ...EXTRA_TABLES, ...DEMO_TABLES].map((t) => [t, []]))
}

// ------------------------------------------------------------
// Verlauf wie der Trigger in 03_verlauf.sql (für den Demo-Modus)
// ------------------------------------------------------------
function event(cardId, actor, kind, detail, at) {
  return { id: uid(), card_id: cardId, at: at || nowIso(), actor: actor || null, kind, detail: detail ?? null }
}

// Gesendete Mail im Verlauf wie mail_verlauf() in 76_mail_verlauf.sql: je Kontakt unter den
// Empfängern (nicht Team, kein Postfach) ein Eintrag an jedem offenen Deal, mit Sendezeit, ohne Person
// und ohne Text der Mail. Gibt neue Einträge zurück.
// Seit 78_mail_eingang.sql auch eingegangene Mails, wenn der Kontakt der Absender ist (richtung „ein“)
export function mailHistoryEvents(db, mail) {
  const low = (x) => String(x || '').trim().toLowerCase()
  if (!mail || !['out', 'in'].includes(mail.direction) || !mail.sent_at) return []
  const incoming = mail.direction === 'in'
  const team = new Set((db.team_members || []).map((t) => low(t.email)))
  const boxes = new Set((db.mailboxes || []).map((b) => low(b.address)))
  const to = [...(mail.to_emails || []), ...(mail.cc_emails || [])].map(low)
  const from = low(mail.from_email)
  const member = (db.team_members || []).find((t) => low(t.email) === from && t.active !== false && t.role !== 'gast')
  const box = (db.mailboxes || []).find((b) => low(b.address) === low(mail.mailbox))
  const sender = member ? from : box ? low(box.owner) : null
  const done = new Set((db.stages || []).filter((x) => x.kind === 'done').map((x) => x.id))
  const archivedProjects = new Set((db.projects || []).filter((x) => x.archived).map((x) => x.id))
  const closed = new Set((db.deals || []).filter((d) => d.status && d.status !== 'offen').map((d) => d.card_id))
  const subject = String(mail.subject || '').replace(/\s+/g, ' ').trim()
  const detail = JSON.stringify({
    email_id: mail.id,
    richtung: incoming ? 'ein' : 'aus',
    ...(subject ? { betreff: subject } : {}),
    von: from,
    ...(mail.from_name ? { von_name: mail.from_name } : {}),
    ...(sender && !incoming ? { absender: sender } : {}),
    ...(incoming ? { postfach: low(mail.mailbox) } : {}),
    an: (mail.to_emails || []).map(low),
    ...((mail.cc_emails || []).length ? { cc: mail.cc_emails.map(low) } : {}),
    ...((mail.attachments || []).length ? { anhaenge: mail.attachments.length } : {}),
  })
  const out = []
  const linked = [...new Set((db.email_persons || []).filter((x) => x.email_id === mail.id).map((x) => x.person_id))]
  for (const personId of linked) {
    const person = (db.persons || []).find((x) => x.id === personId)
    const addrs = ((person && person.emails) || []).map(low).filter(Boolean)
    if (!addrs.length) continue
    if (incoming ? !addrs.includes(from) : !addrs.some((a) => to.includes(a)) || addrs.includes(from)) continue
    if (addrs.some((a) => team.has(a) || boxes.has(a))) continue
    for (const c of db.cards || []) {
      if (c.person_id !== personId || c.archived || done.has(c.stage_id) || archivedProjects.has(c.project_id) || closed.has(c.id)) continue
      const dup = [...(db.card_events || []), ...out].some((e) => e.card_id === c.id && e.kind === 'mail' && String(e.detail || '').includes(`"email_id":"${mail.id}"`))
      if (!dup) out.push(event(c.id, null, 'mail', detail, mail.sent_at))
    }
  }
  return out
}

// Deal neu mit Kontakt, Kontakt gewechselt oder aus dem Archiv zurück: Mails des Kontakts
// nachtragen (wie cards_mail_verlauf in 78_mail_eingang.sql)
export function cardMailBackfill(db, oldCard, card) {
  if (!card || !card.person_id) return []
  if (oldCard && oldCard.person_id === card.person_id && !(oldCard.archived && !card.archived)) return []
  const ids = new Set((db.email_persons || []).filter((x) => x.person_id === card.person_id).map((x) => x.email_id))
  const out = []
  for (const m of (db.emails || []).filter((x) => ids.has(x.id)).sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at)))) {
    const add = mailHistoryEvents({ ...db, card_events: [...(db.card_events || []), ...out] }, m).filter((e) => e.card_id === card.id)
    out.push(...add)
  }
  return out
}

export function cardEventsFor(db, op, oldCard, card, actor) {
  const stageName = (id) => (db.stages.find((s) => s.id === id) || {}).name || ''
  const projectName = (id) => (db.projects.find((p) => p.id === id) || {}).name || ''
  if (op === 'insert') {
    return [
      event(card.id, actor, 'angelegt', stageName(card.stage_id), card.created_at),
      ...(card.mitzustaendig || []).map((x) => event(card.id, actor, 'mitzustaendig_dazu', x)),
    ]
  }
  const out = []
  if (card.project_id !== oldCard.project_id) out.push(event(card.id, actor, 'projekt', projectName(card.project_id)))
  if (card.stage_id !== oldCard.stage_id) out.push(event(card.id, actor, 'spalte', stageName(card.stage_id)))
  if ((card.priority || null) !== (oldCard.priority || null)) out.push(event(card.id, actor, 'dringlichkeit', card.priority || ''))
  if ((card.due_date || null) !== (oldCard.due_date || null)) out.push(event(card.id, actor, 'faelligkeit', card.due_date || ''))
  if ((card.assignee || null) !== (oldCard.assignee || null)) out.push(event(card.id, actor, 'zustaendig', (card.assignee || '').toLowerCase()))
  const before = oldCard.mitzustaendig || []
  const after = card.mitzustaendig || []
  after.filter((x) => !before.includes(x)).forEach((x) => out.push(event(card.id, actor, 'mitzustaendig_dazu', x)))
  before.filter((x) => !after.includes(x)).forEach((x) => out.push(event(card.id, actor, 'mitzustaendig_weg', x)))
  if (card.title !== oldCard.title) out.push(event(card.id, actor, 'titel', card.title))
  if (!!card.archived !== !!oldCard.archived) out.push(event(card.id, actor, 'archiv', card.archived ? 'archiviert' : 'zurueckgeholt'))
  return out
}

// Neue Notiz bzw. geänderte Notiz (wie tg_note_events() in 06_erwaehnungen.sql):
// „notiz“ beim Anlegen, dazu je neue Erwähnung „erwaehnung“. „Nur intern“ schreibt nichts.
export function noteEventsFor(note, actor, old = null) {
  if (!note.card_id || note.internal) return []
  const list = old ? [] : [event(note.card_id, actor, 'notiz', null, note.created_at)]
  const before = old && !old.internal ? new Set(old.mentions || []) : new Set()
  ;(note.mentions || []).filter((m) => !before.has(m)).forEach((m) => list.push(event(note.card_id, actor, 'erwaehnung', m)))
  return list
}

// Aktivität an einer Aufgabe (wie tg_aktivitaeten_card() in 19_aktivitaeten.sql)
export function activityEventsFor(act, actor, old = null) {
  if (!act.card_id) return []
  const text = act.titel || ''
  if (!old) return [event(act.card_id, actor, 'aktivitaet', `${act.art}|${act.faellig}|${text}`)]
  if (act.erledigt_at && !old.erledigt_at) return [event(act.card_id, actor, 'aktivitaet_erledigt', `${act.art}|${text}`)]
  if (!act.erledigt_at && act.faellig !== old.faellig) return [event(act.card_id, actor, 'aktivitaet_verschoben', `${act.art}|${act.faellig}|${text}`)]
  return []
}

// Unteraufgabe (wie tg_unteraufgaben_card() in 36_meine_pipeline.sql): angelegt, abgehakt, gelöscht
export function subtaskEventsFor(op, row, actor, old = null) {
  if (op === 'insert') return [event(row.card_id, actor, 'unteraufgabe', row.titel)]
  if (op === 'delete') return [event(row.card_id, actor, 'unteraufgabe_geloescht', row.titel)]
  if (row.erledigt_at && !old.erledigt_at) return [event(row.card_id, actor, 'unteraufgabe_erledigt', row.titel)]
  return []
}

// Wartespalte: Wiedervorlage in 7 Tagen, wenn die Aufgabe keine offene Aktivität und keine
// Fälligkeit hat (wie tg_cards_wiedervorlage() in 19_aktivitaeten.sql). Gibt die neue
// Aktivität zurück oder null.
export function waitingFollowUpFor(db, oldCard, card, me) {
  if (oldCard && oldCard.stage_id === card.stage_id) return null
  if (card.archived || card.due_date) return null
  const stage = db.stages.find((s) => s.id === card.stage_id)
  if (!stage || stage.kind !== 'waiting') return null
  if ((db.aktivitaeten || []).some((a) => a.card_id === card.id && !a.erledigt_at)) return null
  return prepareInsert('aktivitaeten', { card_id: card.id, art: 'wiedervorlage', faellig: berlinDatePlus(7) }, me)
}
// Heute in Berlin plus n Tage, als JJJJ-MM-TT
export function berlinDatePlus(n) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const d = new Date(today + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Erwähnungen bereinigen (wie tg_notes_mentions() in 06_erwaehnungen.sql): klein, ohne
// Doppelte, nur aktive Nutzer. Gäste erwähnen nur das Team und sich selbst. „Nur intern“ niemanden.
export function cleanMentions(db, note, me, asGuest) {
  if (note.internal || !note.card_id) return []
  const self = String(me || '').toLowerCase()
  const list = [...new Set((note.mentions || []).map((m) => String(m).trim().toLowerCase()))]
  return list
    .filter((m) => {
      const t = db.team_members.find((x) => x.email.toLowerCase() === m && x.active)
      return t && (!asGuest || t.role !== 'gast' || m === self)
    })
    .sort()
}

// Teammitglied erwähnt Gäste, die die Karte nicht sehen: Freigaben dafür (wie 06_erwaehnungen.sql)
export function mentionSharesFor(db, note, old = null) {
  if (!note.card_id || note.internal) return []
  const card = db.cards.find((c) => c.id === note.card_id)
  const before = old && !old.internal ? new Set(old.mentions || []) : new Set()
  return (note.mentions || [])
    .filter((m) => !before.has(m))
    .filter((m) => db.team_members.some((t) => t.email.toLowerCase() === m && t.active && t.role === 'gast'))
    .filter((m) => !db.card_shares.some((s) => s.card_id === note.card_id && s.email.toLowerCase() === m))
    .filter((m) => !(card && (db.project_shares || []).some((s) => s.project_id === card.project_id && s.email.toLowerCase() === m)))
    .map((m) => ({ id: uid(), card_id: note.card_id, email: m, created_by: null, created_at: nowIso() }))
}

// Karten mit Marke „Neu“ (wie my_card_flags() in 03_verlauf.sql)
export function cardFlags(db, email, teamSince) {
  const me = String(email || '').toLowerCase()
  const since = new Date(teamSince || Date.now())
  since.setHours(0, 0, 0, 0)
  const seen = new Map(db.card_seen.filter((s) => s.email === me).map((s) => [s.card_id, s.seen_at]))
  const flags = new Map()
  db.card_events.forEach((e) => {
    if (!e.actor || e.actor.toLowerCase() === me) return
    if (new Date(e.at) < since) return
    const s = seen.get(e.card_id)
    if (s && e.at <= s) return
    const f = flags.get(e.card_id) || { card_id: e.card_id, is_new: true, mentioned: false, last_change: e.at }
    if (e.kind === 'erwaehnung' && String(e.detail || '').toLowerCase() === me) f.mentioned = true
    if (e.at > f.last_change) f.last_change = e.at
    flags.set(e.card_id, f)
  })
  return [...flags.values()]
}

// Wie my_card_given() in 43_team_kachel.sql: Deals, die mir jemand anderes seit meinem letzten
// Blick gegeben hat (zuständig gesetzt, als weitere Person eingetragen oder für mich angelegt)
export function cardGiven(db, email, teamSince) {
  const me = String(email || '').toLowerCase()
  const since = new Date(teamSince || Date.now())
  since.setHours(0, 0, 0, 0)
  const seen = new Map(db.card_seen.filter((s) => s.email === me).map((s) => [s.card_id, s.seen_at]))
  const out = new Map()
  db.card_events.forEach((e) => {
    if (!e.actor || e.actor.toLowerCase() === me || new Date(e.at) < since) return
    const s = seen.get(e.card_id)
    if (s && e.at <= s) return
    const card = db.cards.find((c) => c.id === e.card_id)
    if (!card) return
    const detail = String(e.detail || '').toLowerCase()
    let art = null
    if (e.kind === 'zustaendig' && detail === me) art = 'zustaendig'
    else if (e.kind === 'mitzustaendig_dazu' && detail === me) art = 'mitzustaendig'
    else if (e.kind === 'angelegt' && (String(card.assignee || '').toLowerCase() === me || (card.mitzustaendig || []).map((x) => x.toLowerCase()).includes(me))) art = 'angelegt'
    if (!art) return
    const prev = out.get(e.card_id)
    if (!prev || e.at > prev.at || (e.at === prev.at && prev.art === 'angelegt')) out.set(e.card_id, { card_id: e.card_id, actor: e.actor.toLowerCase(), at: e.at, art })
  })
  return [...out.values()]
}

// Was ein Gast sehen darf (wie die Regeln in 01_schema.sql)
export function guestView(db, email) {
  const me = String(email || '').toLowerCase()
  const sharedProjects = new Set((db.project_shares || []).filter((s) => s.email.toLowerCase() === me).map((s) => s.project_id))
  const shared = new Set(db.card_shares.filter((s) => s.email.toLowerCase() === me).map((s) => s.card_id))
  db.cards.forEach((c) => sharedProjects.has(c.project_id) && shared.add(c.id))
  const cards = db.cards.filter((c) => shared.has(c.id))
  const projectIds = new Set([...cards.map((c) => c.project_id), ...sharedProjects])
  const personIds = new Set(cards.map((c) => c.person_id).filter(Boolean))
  const orgIds = new Set(cards.map((c) => c.org_id).filter(Boolean))
  const view = emptyDb()
  // Gäste sehen das Team und sich selbst, keine anderen Gäste (crm_users() in 04_zustaendig.sql)
  view.team_members = db.team_members.filter((t) => t.active && (t.role !== 'gast' || t.email.toLowerCase() === me)).map(({ email: e, name, role }) => ({ id: e, email: e, name, role, active: true }))
  view.projects = db.projects.filter((p) => projectIds.has(p.id))
  view.stages = db.stages.filter((s) => projectIds.has(s.project_id))
  view.persons = db.persons.filter((p) => personIds.has(p.id))
  view.organizations = db.organizations.filter((o) => orgIds.has(o.id))
  view.cards = cards
  view.card_shares = db.card_shares.filter((s) => s.email.toLowerCase() === me)
  view.project_shares = (db.project_shares || []).filter((s) => s.email.toLowerCase() === me)
  view.notes = db.notes.filter((n) => !n.internal && n.card_id && shared.has(n.card_id))
  view.card_events = (db.card_events || []).filter((e) => shared.has(e.card_id))
  view.card_seen = (db.card_seen || []).filter((x) => x.email === me)
  view.files = (db.files || []).filter((f) => shared.has(f.card_id))
  view.aktivitaeten = (db.aktivitaeten || []).filter((a) => a.card_id && shared.has(a.card_id))
  view.unteraufgaben = (db.unteraufgaben || []).filter((u) => shared.has(u.card_id))
  return view
}

// ------------------------------------------------------------
// Follow-up wie 20_follow_up.sql (für den Demo-Modus). Nur eigene aktive Postfächer.
// ------------------------------------------------------------
// Eigene und gemeinsame mit Zugriff (58_postfach_geteilt.sql)
export function myBoxes(db, me) {
  return (db.mailboxes || []).filter((b) => (b.owner === me || (b.zugriff || []).includes(me)) && b.status === 'aktiv').map((b) => b.address)
}
const inBoxes = (m, boxes) => [m.mailbox, ...(m.mailboxes || [])].some((b) => boxes.includes(b))
const low = (s) => String(s || '').trim().toLowerCase()

// „Antwort da“: wartende Aufgaben, Mail eines Kontakts nach dem letzten Ändern, seitdem keine Antwort
export function openAnswers(db, me) {
  const boxes = myBoxes(db, me)
  if (!boxes.length) return []
  const waiting = new Set(db.stages.filter((s) => s.kind === 'waiting').map((s) => s.id))
  const out = []
  db.cards
    .filter((c) => waiting.has(c.stage_id) && !c.archived && (c.person_id || c.org_id))
    .forEach((c) => {
      const people = c.person_id ? db.persons.filter((p) => p.id === c.person_id) : db.persons.filter((p) => p.org_id === c.org_id)
      const adr = new Set(people.flatMap((p) => (p.emails || []).map(low)).filter(Boolean))
      if (!adr.size) return
      const inbound = db.emails
        .filter((e) => e.direction === 'in' && adr.has(low(e.from_email)) && e.sent_at > c.updated_at && inBoxes(e, boxes))
        .sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0]
      if (!inbound) return
      const replied = db.emails.some(
        (o) => o.direction === 'out' && o.sent_at > inbound.sent_at && inBoxes(o, boxes) && [...(o.to_emails || []), ...(o.cc_emails || [])].some((a) => adr.has(low(a)))
      )
      if (!replied) out.push({ card_id: c.id, email_id: inbound.id, from_email: inbound.from_email, from_name: inbound.from_name, subject: inbound.subject, sent_at: inbound.sent_at, mailbox: inbound.mailbox })
    })
  return out
}

// „Ohne Antwort“: je Verlauf die letzte Mail, eigene, älter als 3 Tage, an Fremde, ohne Antwort
export function mailsWithoutReply(db, me, days = 60) {
  const boxes = myBoxes(db, me)
  const team = new Set([...db.team_members.map((t) => low(t.email)), ...(db.mailboxes || []).map((m) => m.address)])
  const since = Date.now() - days * 864e5
  const threeDays = Date.now() - 3 * 864e5
  const last = new Map()
  db.emails.forEach((e) => {
    if (!e.sent_at || new Date(e.sent_at).getTime() <= since) return
    const verlauf = e.thread_id || e.message_id
    ;[...new Set([e.mailbox, ...(e.mailboxes || [])])]
      .filter((b) => boxes.includes(b))
      .forEach((box) => {
        const key = box + '|' + verlauf
        const cur = last.get(key)
        if (!cur || e.sent_at > cur.mail.sent_at) last.set(key, { box, verlauf, mail: e })
      })
  })
  const out = []
  last.forEach(({ box, verlauf, mail }) => {
    if (mail.direction !== 'out' || new Date(mail.sent_at).getTime() >= threeDays) return
    const foreign = [...new Set([...(mail.to_emails || []), ...(mail.cc_emails || [])].map(low))].filter((a) => a && !team.has(a))
    if (!foreign.length) return
    if (db.emails.some((a) => a.direction === 'in' && a.sent_at > mail.sent_at && foreign.includes(low(a.from_email)))) return
    if ((db.nachfass_aus || []).some((n) => n.person === me && n.mailbox === box && n.verlauf === verlauf && n.at >= mail.sent_at)) return
    const days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(mail.sent_at).setHours(12, 0, 0, 0)) / 864e5)
    out.push({ email_id: mail.id, mailbox: box, verlauf, sent_at: mail.sent_at, subject: mail.subject, to_emails: mail.to_emails, tage: days })
  })
  return out.sort((a, b) => b.sent_at.localeCompare(a.sent_at))
}

// Postfach: neu seit dem letzten Öffnen (created_at), höchstens einen Tag vorher gesendet
export function newInboxMails(db, me) {
  const seen = (db.nutzer_gesehen || []).find((g) => g.person === me && g.bereich === 'postfach')
  if (!seen) return []
  const boxes = myBoxes(db, me)
  const dayBefore = new Date(new Date(seen.at).getTime() - 864e5).toISOString()
  return db.emails
    .filter((e) => e.direction === 'in' && (e.labels || []).includes('INBOX') && inBoxes(e, boxes) && e.created_at > seen.at && e.sent_at > dayBefore)
    .map((e) => e.id)
}

// ------------------------------------------------------------
// Mail-Verfolgung wie meine_mail_spuren() in 27_mail_spur.sql: nur eigene, nur gesendete.
// Im Demo-Modus steht je Spur die Liste der Ereignisse direkt dabei.
// ------------------------------------------------------------
export function mailSpurRows(db, me) {
  return (db.mail_spuren || [])
    .filter((s) => s.absender === me && s.gesendet_at)
    .map((s) => {
      const ev = s.ereignisse || []
      const opens = ev.filter((e) => e.art === 'geoeffnet')
      const clicks = ev.filter((e) => e.art === 'geklickt')
      const last = (list) => (list.length ? list.map((e) => e.at).sort().pop() : null)
      const byLink = new Map()
      clicks.forEach((e) => {
        const x = byLink.get(e.link) || { link: e.link, anzahl: 0, zuletzt: null }
        x.anzahl++
        if (!x.zuletzt || e.at > x.zuletzt) x.zuletzt = e.at
        byLink.set(e.link, x)
      })
      return {
        mailbox: s.mailbox,
        provider_id: s.provider_id,
        gesendet_at: s.gesendet_at,
        links_anzahl: (s.links || []).length,
        geoeffnet: opens.length,
        zuletzt_geoeffnet: last(opens),
        geklickt: clicks.length,
        zuletzt_geklickt: last(clicks),
        links: [...byLink.values()].sort((a, b) => String(b.zuletzt).localeCompare(String(a.zuletzt))),
      }
    })
}

// ------------------------------------------------------------
// Deal abgeschlossen (gewonnen oder verloren, vorher offen oder neu): Aufgabe in die Spalte der
// Art „done“ ihres Projekts, wie tg_deals_abschluss() in 28_deal_abschluss.sql. Liefert die Aufgabe
// und die Zielspalte oder null (schon erledigt, archiviert, kein Wechsel).
// ------------------------------------------------------------
export const isClosedDeal = (d) => !!d && (d.status === 'gewonnen' || d.status === 'verloren')
export function closedDealMove(db, oldDeal, deal) {
  if (!isClosedDeal(deal) || isClosedDeal(oldDeal)) return null
  const card = (db.cards || []).find((c) => c.id === deal.card_id)
  if (!card || card.archived) return null
  const current = db.stages.find((s) => s.id === card.stage_id)
  if (current && current.kind === 'done') return null
  const done = db.stages.filter((s) => s.project_id === card.project_id && s.kind === 'done').sort((a, b) => a.sort - b.sort)[0]
  return done ? { card, stageId: done.id } : null
}

// ------------------------------------------------------------
// Seite „beQ intern“ wie tg_intern_pruefen() in 48_intern.sql (für den Demo-Modus)
// ------------------------------------------------------------
// Gibt die bereinigte Zeile zurück oder wirft dieselben Meldungen wie die Datenbank.
export function internEntryCheck(row, old, me) {
  const r = { ...(old || {}), ...row }
  r.titel = String(r.titel || '').trim()
  if (!r.titel) throw dbError('demo', 'Bitte einen Titel eintragen.')
  if (r.titel.length > 200) throw dbError('demo', 'Der Titel ist zu lang (höchstens 200 Zeichen).')
  r.beschreibung = String(r.beschreibung || '').trim() || null
  if ((r.beschreibung || '').length > 2000) throw dbError('demo', 'Die Beschreibung ist zu lang (höchstens 2000 Zeichen).')
  r.bereich = String(r.bereich || '').trim() || null
  r.stichworte = [...new Set((r.stichworte || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))]
  if (!['link', 'datei'].includes(r.art)) throw dbError('demo', 'Ein Eintrag ist ein Link oder eine Datei.')
  if (r.art === 'link') {
    r.url = String(r.url || '').trim()
    if (!/^https:\/\/[^\s/]+\.[^\s]+$/i.test(r.url)) throw dbError('demo', 'Bitte eine Link-Adresse mit https:// eintragen.')
    r.datei_pfad = r.datei_name = r.datei_groesse = r.datei_typ = null
  } else {
    // seit 88_intern_datei_link.sql: Datei darf zusätzlich einen https-Link haben
    r.url = String(r.url || '').trim() || null
    if (r.url && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(r.url)) throw dbError('demo', 'Bitte den zusätzlichen Link mit https:// eintragen.')
    if (!new RegExp('^' + r.id + '/[0-9]{1,20}-[^/]+$').test(r.datei_pfad || '')) throw dbError('demo', 'Die Datei fehlt oder liegt nicht beim Eintrag. Bitte noch einmal hochladen.')
    r.datei_name = String(r.datei_name || '').trim() || r.datei_pfad.replace(/^[^/]+\/[0-9]+-/, '')
  }
  if (r.bild_pfad && !new RegExp('^' + r.id + '/bild-[0-9]{1,20}\\.jpg$').test(r.bild_pfad)) throw dbError('demo', 'Das Vorschaubild liegt nicht beim Eintrag. Bitte noch einmal hochladen.')
  const now = nowIso()
  if (!old) {
    r.created_by = me
    r.created_at = now
  } else {
    r.id = old.id
    r.created_by = old.created_by
    r.created_at = old.created_at
  }
  r.updated_by = me
  r.updated_at = now
  return r
}

// ------------------------------------------------------------
// Termine mit Ergebnis (60_termin_kennzahlen.sql), für Demo und die sofortige Anzeige
// ------------------------------------------------------------
export const TERMIN_RESULT_VALUES = ['erschienen', 'nicht_erschienen', 'abgesagt']
export const ANRUF_RESULT_VALUES = ['erreicht', 'nicht_erreicht', 'mailbox']
// Wie tg_aktivitaeten_ergebnis() (61): nur bei Terminen und Anrufen, je Art eigene Werte,
// wer und wann, mit Ergebnis erledigt
export function activityResultClean(r, old, me) {
  if (r.ergebnis && r.art === 'termin' && !TERMIN_RESULT_VALUES.includes(r.ergebnis)) throw dbError('23514', t('Dieses Ergebnis gibt es nur bei Anrufen.'))
  if (r.ergebnis && r.art === 'anruf' && !ANRUF_RESULT_VALUES.includes(r.ergebnis)) throw dbError('23514', t('Dieses Ergebnis gibt es nur bei Terminen.'))
  if (r.ergebnis && r.art !== 'termin' && r.art !== 'anruf') throw dbError('23514', t('Ein Ergebnis gibt es nur bei Terminen und Anrufen.'))
  if (!old || (r.ergebnis || null) !== (old.ergebnis || null)) {
    if (!r.ergebnis) {
      r.ergebnis = r.ergebnis_at = r.ergebnis_von = null
    } else {
      r.ergebnis_at = nowIso()
      r.ergebnis_von = me ? lower(me) : null
      if (!r.erledigt_at) {
        r.erledigt_at = nowIso()
        r.erledigt_von = me ? lower(me) : null
      }
    }
  } else {
    r.ergebnis_at = old.ergebnis_at ?? null
    r.ergebnis_von = old.ergebnis_von ?? null
  }
  return r
}

// Spalte einer Pipeline mit diesem Termin-Bezug (gelegt, erschienen, nicht_erschienen)
export const terminStageOf = (db, projectId, wert) => (db.stages || []).find((s) => s.project_id === projectId && s.termin_ergebnis === wert) || null

// Wie termin_spalte_setzen(): Ziel für den Deal oder null (nie aus „Erledigt“, nie archiviert)
function terminMoveTarget(db, cardId, wert) {
  const card = (db.cards || []).find((c) => c.id === cardId)
  if (!card || card.archived) return null
  const current = db.stages.find((s) => s.id === card.stage_id)
  if (current && current.kind === 'done') return null
  const target = terminStageOf(db, card.project_id, wert)
  return target && target.id !== card.stage_id ? { card, stageId: target.id } : null
}

// Wie tg_aktivitaeten_termin_spalte(): neuer offener Termin nach „Termin gelegt“, Ergebnis in seine Spalte
export function terminStageMove(db, act, old = null) {
  if (!act || !act.card_id || act.art !== 'termin') return null
  if (!old) {
    if (!act.ergebnis && !act.erledigt_at) return terminMoveTarget(db, act.card_id, 'gelegt')
    if (act.ergebnis === 'erschienen' || act.ergebnis === 'nicht_erschienen') return terminMoveTarget(db, act.card_id, act.ergebnis)
    return null
  }
  if ((act.ergebnis || null) === (old.ergebnis || null)) return null
  if (act.ergebnis === 'erschienen' || act.ergebnis === 'nicht_erschienen') return terminMoveTarget(db, act.card_id, act.ergebnis)
  if (!act.ergebnis && !act.erledigt_at) return terminMoveTarget(db, act.card_id, 'gelegt')
  return null
}

// Wie tg_cards_termin_ergebnis(): Deal in „Erschienen“ oder „Nicht erschienen“ gezogen. Liefert
// { id, ergebnis } für einen vorhandenen Termin oder { insert } für einen neuen, sonst null.
export function terminResultForStage(db, oldCard, card) {
  if (!oldCard || card.stage_id === oldCard.stage_id || card.archived) return null
  const stage = db.stages.find((s) => s.id === card.stage_id)
  const wert = stage && stage.termin_ergebnis
  if (wert !== 'erschienen' && wert !== 'nicht_erschienen') return null
  const today = berlinDatePlus(0)
  const open = (db.aktivitaeten || []).filter((a) => a.card_id === card.id && a.art === 'termin' && !a.ergebnis)
  const past = open.filter((a) => a.faellig <= today).sort((a, b) => b.faellig.localeCompare(a.faellig) || String(b.uhrzeit || '').localeCompare(String(a.uhrzeit || '')))
  const next = open.filter((a) => a.faellig > today).sort((a, b) => a.faellig.localeCompare(b.faellig))
  const hit = past[0] || next[0]
  if (hit) return { id: hit.id, ergebnis: wert }
  return { insert: { card_id: card.id, art: 'termin', faellig: today, ergebnis: wert } }
}

// ------------------------------------------------------------
// CloudTalk (64_cloudtalk.sql): Anrufe eintragen wie cloudtalk_anruf_eintragen() und
// anruf_aktivitaet(). Im Demo-Modus „meldet“ CloudTalk den Anruf sofort nach dem Start.
// ------------------------------------------------------------
// Nummer international („+49…“) wie telefon_norm(), sonst null
export function phoneE164(raw) {
  const p = parsePhone(raw)
  return p && p.number.startsWith('+') ? p.number : null
}
export const personHasNumber = (person, number) => !!number && (person.phones || []).some((x) => phoneE164(x) === number)

// Genau ein offener Deal in einer Sales-Pipeline (nicht archiviert, nicht gewonnen oder verloren): dorthin
export function callCardFor(db, personId) {
  const sales = new Set((db.projects || []).filter((p) => p.bereich === 'sales' && !p.archived).map((p) => p.id))
  const done = new Set((db.stages || []).filter((s) => s.kind === 'done').map((s) => s.id))
  const closed = new Set((db.deals || []).filter((d) => d.status && d.status !== 'offen').map((d) => d.card_id))
  const list = (db.cards || []).filter((c) => c.person_id === personId && !c.archived && !done.has(c.stage_id) && sales.has(c.project_id) && !closed.has(c.id))
  return list.length === 1 ? list[0] : null
}

// Kontakt zu einer Nummer: zuerst mit offenem Deal, sonst zuletzt geändert
export function personForNumber(db, number) {
  const hits = (db.persons || []).filter((p) => personHasNumber(p, number))
  if (!hits.length) return null
  return hits.find((p) => callCardFor(db, p.id)) || hits.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0]
}

const berlinParts = (iso) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))
  const v = (type) => (parts.find((x) => x.type === type) || {}).value
  return { date: `${v('year')}-${v('month')}-${v('day')}`, time: `${v('hour')}:${v('minute')}:00` }
}

// Aktivität zu einem gemeldeten Anruf, wie anruf_aktivitaet(). Gibt die neue Zeile zurück.
export function callActivityRow(db, anruf, personId, agent) {
  const card = callCardFor(db, personId)
  const start = anruf.start || nowIso()
  const end = anruf.ende || start
  const missed = anruf.verpasst ?? !(anruf.gespraech_s > 0)
  const callback = anruf.richtung === 'ein' && missed
  const person = (db.persons || []).find((p) => p.id === personId) || {}
  const who = agent ? lower(agent) : null
  const holder = who || (callback ? lower(person.betreuer) || (card && lower(card.assignee)) || null : null)
  const when = berlinParts(start)
  const today = berlinParts(nowIso()).date
  const row = {
    ...DEFAULTS.aktivitaeten,
    id: uid(),
    card_id: card ? card.id : null,
    person_id: personId,
    org_id: null,
    art: 'anruf',
    titel: null,
    faellig: callback ? (when.date > today ? when.date : today) : when.date,
    uhrzeit: callback ? null : when.time,
    zustaendig: holder,
    owner: callback ? null : who,
    created_by: callback ? null : who,
    erledigt_at: callback ? null : end,
    erledigt_von: callback ? null : who,
    ergebnis: callback ? null : missed ? 'nicht_erreicht' : 'erreicht',
    ergebnis_at: callback ? null : end,
    ergebnis_von: callback ? null : who,
    external_id: 'cloudtalk:' + anruf.call_id,
    anruf: { ...anruf, verpasst: missed },
    created_at: nowIso(),
    updated_at: nowIso(),
  }
  row.bereich = activityAreaSuggestion(db, row)
  return row
}
// Erreicht: offene Rückrufe für frühere verpasste Anrufe dieses Kontakts sind erledigt
export function closeCallbacks(db, personId, anruf, agent) {
  if (anruf.verpasst) return []
  const start = anruf.start || nowIso()
  const done = []
  ;(db.aktivitaeten || []).forEach((a) => {
    if (a.person_id !== personId || a.art !== 'anruf' || a.erledigt_at || a.ergebnis) return
    if (!String(a.external_id || '').startsWith('cloudtalk:') || !(a.anruf && a.anruf.verpasst)) return
    if (String((a.anruf && a.anruf.start) || a.created_at) >= start) return
    a.erledigt_at = anruf.ende || start
    a.erledigt_von = agent ? lower(agent) : a.zustaendig
    done.push(a)
  })
  return done
}

// ------------------------------------------------------------
// Zusammenfassung eines Meetings als Notiz am Deal (wie 84_meeting_notiz.sql)
// ------------------------------------------------------------
// Je Meeting und Deal eine Notiz mit external_id 'meeting:<Meeting>:<Deal>'. Neu geschrieben nur,
// solange niemand sie von Hand geändert hat (updated_at = created_at). Text bleibt deutsch (Daten).
export const meetingNoteKey = (meetingId, cardId) => `meeting:${meetingId}:${cardId}`
export function meetingNoteMeetingId(note) {
  const m = /^meeting:([0-9a-z-]+):/i.exec((note && note.external_id) || '')
  return m ? m[1] : null
}
export function meetingNoteText(db, m) {
  if (!m || !String(m.summary || '').trim()) return null
  const name = (e) => {
    const x = (db.team_members || []).find((t) => String(t.email).toLowerCase() === String(e || '').toLowerCase())
    return x ? x.role !== 'gast' && (x.name || x.email) : null
  }
  let wann = null
  if (m.held_at) {
    const start = new Date(m.held_at)
    const d = start.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' })
    const hm = (x) => x.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })
    wann = `${d}, ${hm(start)}`
    if (m.duration_min > 0) wann += ` bis ${hm(new Date(start.getTime() + m.duration_min * 60000))}`
    wann += ' Uhr'
  }
  const persons = (db.meeting_persons || [])
    .filter((x) => x.meeting_id === m.id)
    .map((x) => ((db.persons || []).find((p) => p.id === x.person_id) || {}).name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
  const names = []
  for (const n of [m.created_by && name(m.created_by), ...(m.teilnehmer_team || []).map((e) => name(e) || e), ...persons, ...(m.extra_names || [])]) {
    const v = String(n || '').trim()
    if (v && !names.some((y) => y.toLowerCase() === v.toLowerCase())) names.push(v)
  }
  let txt = `Meeting „${String(m.title || '').trim() || 'Ohne Titel'}“`
  if (wann) txt += `\nDatum: ${wann}`
  if (names.length) txt += `\nTeilnehmer: ${names.join(', ')}`
  txt += `\n\nZusammenfassung:\n${String(m.summary).trim()}`
  if (String(m.action_items || '').trim()) txt += `\n\nNächste Schritte:\n${String(m.action_items).trim()}`
  return txt
}
// Legt die Notiz an oder frischt sie auf. Gibt die neue Notiz zurück (sonst null).
export function syncMeetingNote(db, meetingId, cardId, actor) {
  const m = (db.meetings || []).find((x) => x.id === meetingId)
  const txt = meetingNoteText(db, m)
  if (!txt) return null
  const key = meetingNoteKey(meetingId, cardId)
  const old = (db.notes || []).find((n) => n.external_id === key)
  if (old) {
    if (old.updated_at === old.created_at && old.content !== txt) db.notes = db.notes.map((n) => (n.id === old.id ? { ...n, content: txt } : n))
    return null
  }
  const now = nowIso()
  const note = { id: uid(), content: txt, card_id: cardId, person_id: null, org_id: null, meeting_id: null, author: actor || m.created_by || null, external_id: key, created_at: now, updated_at: now, internal: false, mentions: [], via: null }
  db.notes = [...(db.notes || []), note]
  afterInsert(db, 'notes', note)
  db.card_events.push(...noteEventsFor(note, actor || null))
  return note
}
export function syncMeetingNotes(db, meetingId, actor) {
  for (const md of (db.meeting_deals || []).filter((x) => x.meeting_id === meetingId)) syncMeetingNote(db, meetingId, md.card_id, actor)
}
// Zuordnung gelöst: unveränderte Notiz wieder weg
export function dropMeetingNote(db, meetingId, cardId) {
  const key = meetingNoteKey(meetingId, cardId)
  db.notes = (db.notes || []).filter((n) => !(n.external_id === key && n.updated_at === n.created_at))
}
