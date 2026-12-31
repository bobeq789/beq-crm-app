// Demo-Modus: Daten liegen nur in diesem Browser (localStorage). Gleiche Schnittstelle wie supabase.js.
// Mit ?demo&gast sieht man die App so, wie ein Gast sie sieht.
import { local, matches, uid, todayStr, fmtEuro } from '../lib/util.js'
import { buildSeed, seedPins, seedIntern, seedTemplates, seedTermine, seedAnrufe, seedKalender, seedCloudTalk, seedWerbekosten, demoAdCostRows, seedWebsite, seedAnzeigen, demoAdRows, seedZeiten, seedAngebote, seedSonderkonditionen, seedUngelesen, seedMitZustaendig, seedBackoffice, seedMeetingVisibility, seedTranscripts, DEMO_FIREFLIES, DEMO_DOCS, DEMO_ME, DEMO_GUEST, DEMO_TEAM } from './seed.js'
import { firefliesId, parseFirefliesMail, formatSentences } from '../lib/fireflies.js'
import {
  prepareInsert,
  prepareUpdate,
  checkInsert,
  checkDelete,
  checkGuestCardUpdate,
  checkGuestCardInsert,
  autoShareFor,
  cleanMentions,
  mentionSharesFor,
  lastHandovers,
  recalcDeal,
  canSeeSales,
  leadFunnelRows,
  afterInsert,
  afterUpdate,
  activityEventsFor,
  waitingFollowUpFor,
  openAnswers,
  mailsWithoutReply,
  newInboxMails,
  mailSpurRows,
  closedDealMove,
  terminStageMove,
  terminResultForStage,
  cascadeDelete,
  guestView,
  dbError,
  TABLES,
  EXTRA_TABLES,
  OPTIONAL_TABLES,
  DEMO_TABLES,
  cardEventsFor,
  mailHistoryEvents,
  cardMailBackfill,
  noteEventsFor,
  cardFlags,
  cardGiven,
  archiveOldDone,
  activityAreaSuggestion,
  subtaskEventsFor,
  isTeamAddress,
  touchCard,
  internEntryCheck,
  canSeeMeeting,
  canReadMeeting,
  meetingVisibilityClean,
  memberView,
  meetingTranscriptClean,
  withoutTranscript,
  phoneE164,
  personForNumber,
  callActivityRow,
  closeCallbacks,
  hiddenForMe,
  syncMeetingNote,
  syncMeetingNotes,
  dropMeetingNote,
} from './rules.js'
import * as chat from './chat_rules.js'
import { limitProblem, catalogPrice, aktienPlan, itemBonusSonder } from '../lib/catalog.js'
// „tr“ statt „t“, weil hier lokale Variablen „t“ heißen (Teammitglied, Zeitgeber)
import { t as tr } from '../i18n.js'

const KEY = 'beqcrm-demo-v3'
// Claude-Zugänge im Demo-Modus (nur in diesem Browser)
const CLAUDE_KEY = 'beqcrm-demo-claude'
const clone = (x) => JSON.parse(JSON.stringify(x))

function loadDb() {
  const saved = local.get(KEY)
  if (saved && [...TABLES, ...OPTIONAL_TABLES, ...EXTRA_TABLES, ...DEMO_TABLES].every((t) => Array.isArray(saved[t]))) return saved
  const db = buildSeed()
  local.set(KEY, db)
  return db
}

// Mit ?demo&als=jonas (Vorname oder Adresse aus dem Demo-Team) sieht man die App als diese Person
function demoMember(as) {
  const a = String(as || '').trim().toLowerCase()
  if (!a) return null
  const hit = DEMO_TEAM.find((t) => t.role !== 'gast' && (t.email === a || t.name.toLowerCase().split(' ')[0] === a))
  return hit ? hit.email : null
}

export function createDemoApi({ asGuest = false, asMember = null } = {}) {
  let db = loadDb()
  // Angeheftete Deals (47_angeheftet.sql) gab es in älteren Demo-Ständen noch nicht
  if (!Array.isArray(db.deal_angeheftet)) {
    db.deal_angeheftet = seedPins(db)
    local.set(KEY, db)
  }
  // Seite „beQ intern“ (48_intern.sql) gab es in älteren Demo-Ständen noch nicht
  if (!Array.isArray(db.intern_eintraege)) {
    const seeded = seedIntern()
    db.intern_eintraege = seeded.rows
    db.intern_dateien = seeded.files
    local.set(KEY, db)
  }
  // Termine mit Ergebnis und Termin-Spalten (60_termin_kennzahlen.sql) gab es in älteren Demo-Ständen noch nicht
  if (!db.stages.some((s) => 'termin_ergebnis' in s)) {
    seedTermine(db)
    local.set(KEY, db)
  }
  // Anrufe mit Ergebnis (61_anruf_ergebnis.sql) gab es in älteren Demo-Ständen noch nicht
  if (!db.anrufe_demo) {
    seedAnrufe(db)
    db.anrufe_demo = true
    local.set(KEY, db)
  }
  // Termine bearbeiten (62_termin_bearbeiten.sql): Einladung und Serie für ältere Demo-Stände
  if (!db.kalender_demo) {
    seedKalender(db)
    db.kalender_demo = true
    local.set(KEY, db)
  }
  // CloudTalk (64_cloudtalk.sql): gemeldete Anrufe und Anrufe ohne Kontakt für ältere Demo-Stände
  if (!db.cloudtalk_demo) {
    seedCloudTalk(db)
    db.cloudtalk_demo = true
    local.set(KEY, db)
  }
  // Mails im Verlauf (76_mail_verlauf.sql, seit 78 auch eingegangene) für ältere Demo-Stände
  if (!db.mail_verlauf_demo2) {
    for (const m of db.emails || []) db.card_events.push(...mailHistoryEvents(db, m))
    db.mail_verlauf_demo = true
    db.mail_verlauf_demo2 = true
    local.set(KEY, db)
  }
  // Kosten pro Lead (67_werbekosten.sql): Kampagnen, Werbekosten und Leads für ältere Demo-Stände
  if (!db.werbekosten_demo) {
    seedWerbekosten(db)
    db.werbekosten_demo = true
    local.set(KEY, db)
  }
  // Website-Zahlen (92_website.sql) für ältere Demo-Stände
  if (!db.website_demo) {
    seedWebsite(db)
    db.website_demo = true
    local.set(KEY, db)
  }
  // Meeting-Zusammenfassung als Notiz am Deal (84_meeting_notiz.sql) für ältere Demo-Stände
  if (!db.meeting_notiz_demo) {
    for (const md of db.meeting_deals || []) syncMeetingNote(db, md.meeting_id, md.card_id, null)
    db.meeting_notiz_demo = true
    local.set(KEY, db)
  }
  // Zeiterfassung (71_zeiten.sql) für ältere Demo-Stände
  if (!db.zeiten_demo) {
    seedZeiten(db)
    db.zeiten_demo = true
    local.set(KEY, db)
  }
  // Angebote (80, 81) für ältere Demo-Stände
  if (!db.angebote_demo) {
    seedAngebote(db)
    db.angebote_demo = true
    local.set(KEY, db)
  }
  // Sonderkonditionen (83_sonderkonditionen.sql) für ältere Demo-Stände
  if (!db.sonder_demo) {
    seedSonderkonditionen(db)
    db.sonder_demo = true
    local.set(KEY, db)
  }
  // Meta-Werbekampagnen je Anzeige (68_meta_anzeigen.sql) für ältere Demo-Stände
  if (!db.anzeigen_demo) {
    seedAnzeigen(db)
    db.anzeigen_demo = true
    local.set(KEY, db)
  }
  // Gelesen und ungelesen (87_mail_gelesen.sql) für ältere Demo-Stände
  if (!db.ungelesen_demo) {
    seedUngelesen(db)
    db.ungelesen_demo = true
    local.set(KEY, db)
  }
  // Mit zuständig im Tätigkeitsbericht (Wunsch vom 17.12.2026) für ältere Demo-Stände
  if (!db.mitzustaendig_demo) {
    seedMitZustaendig(db)
    db.mitzustaendig_demo = true
    local.set(KEY, db)
  }
  // Aktivitäten über das Backoffice-Konto im Bericht von Anna (Wunsch vom 30.12.2026)
  if (!db.backoffice_demo) {
    seedBackoffice(db)
    db.backoffice_demo = true
    local.set(KEY, db)
  }
  // Mail-Vorlagen (59_mail_vorlagen.sql) gab es in älteren Demo-Ständen noch nicht
  if (!Array.isArray(db.mail_vorlagen)) {
    db.mail_vorlagen = seedTemplates()
    local.set(KEY, db)
  }
  // Meetings privat oder für alle (49_meeting_sichtbar.sql) gab es in älteren Demo-Ständen noch nicht
  if (db.meetings.length && db.meetings.every((m) => !('privat' in m))) {
    seedMeetingVisibility(db)
    local.set(KEY, db)
  }
  // Transkripte (50_meeting_transkript.sql) gab es in älteren Demo-Ständen noch nicht
  if (!Array.isArray(db.fireflies_demo) || !db.emails.some((m) => m.provider_id === 'demo-fireflies')) {
    seedTranscripts(db)
    local.set(KEY, db)
  }
  const me = asGuest ? DEMO_GUEST : demoMember(asMember) || DEMO_ME
  const save = () => local.set(KEY, db)
  // Was in Supabase nachts der Zeitplan tut (24_archiv.sql), passiert hier beim Laden
  if (archiveOldDone(db)) save()
  const find = (table, id) => db[table].find((x) => x.id === id)
  // Karte einzeln geteilt oder ihr Projekt ganz geteilt
  const sharedWithMe = (cardId) => {
    if (db.card_shares.some((s) => s.card_id === cardId && s.email === me)) return true
    const card = db.cards.find((c) => c.id === cardId)
    return !!card && db.project_shares.some((s) => s.project_id === card.project_id && s.email === me)
  }
  const notAllowed = () => dbError('42501', 'permission denied')
  // Weitere Zuständige und Zuständige von Unteraufgaben nur aktive Teammitglieder (36_meine_pipeline.sql)
  const checkHolders = (row, old = null) => {
    const added = (row.mitzustaendig || []).filter((x) => !(old && (old.mitzustaendig || []).includes(x)))
    if (added.some((x) => !isTeamAddress(db, x))) throw dbError('23514', tr('Weitere Zuständige können nur Teammitglieder sein.'))
  }
  const checkSubtask = (row, old = null) => {
    if (row.zustaendig && (!old || row.zustaendig !== old.zustaendig) && !isTeamAddress(db, row.zustaendig)) {
      throw dbError('23514', tr('Zuständig für einen Punkt der Checkliste können nur Teammitglieder sein.'))
    }
    if (!old && db.unteraufgaben.filter((u) => u.card_id === row.card_id).length >= 100) throw dbError('23514', tr('Höchstens 100 Punkte auf der Checkliste je Deal.'))
  }
  // Deal gewonnen oder verloren: Aufgabe nach „Erledigt“ (wie 28_deal_abschluss.sql), mit Verlauf
  const moveClosedDeal = (oldDeal, deal) => {
    const hit = closedDealMove(db, oldDeal, deal)
    if (!hit) return
    const moved = prepareUpdate('cards', hit.card, { stage_id: hit.stageId })
    db.cards = db.cards.map((c) => (c.id === moved.id ? moved : c))
    db.card_events.push(...cardEventsFor(db, 'update', hit.card, moved, me))
  }
  // Termine und Spalten gekoppelt (60_termin_kennzahlen.sql): Termin schiebt den Deal, Spalte setzt das Ergebnis
  const moveForTermin = (act, oldAct = null) => {
    const hit = terminStageMove(db, act, oldAct)
    if (!hit) return
    const moved = prepareUpdate('cards', hit.card, { stage_id: hit.stageId })
    db.cards = db.cards.map((c) => (c.id === moved.id ? moved : c))
    db.card_events.push(...cardEventsFor(db, 'update', hit.card, moved, me))
  }
  const resultForStage = (oldCard, card) => {
    const hit = terminResultForStage(db, oldCard, card)
    if (!hit) return
    if (hit.insert) {
      const act = prepareInsert('aktivitaeten', hit.insert, me)
      act.bereich = activityAreaSuggestion(db, act)
      db.aktivitaeten = [...db.aktivitaeten, act]
      afterInsert(db, 'aktivitaeten', act)
      db.card_events.push(...activityEventsFor(act, me))
      return
    }
    const old = db.aktivitaeten.find((a) => a.id === hit.id)
    const act = prepareUpdate('aktivitaeten', old, { ergebnis: hit.ergebnis }, me)
    db.aktivitaeten = db.aktivitaeten.map((a) => (a.id === act.id ? act : a))
    afterUpdate(db, 'aktivitaeten', act)
    db.card_events.push(...activityEventsFor(act, me, old))
  }
  const isAdmin = () => db.team_members.some((t) => t.email === me && t.active && t.role === 'admin')
  const isSuperAdmin = () => db.team_members.some((t) => t.email === me && t.active && t.role === 'admin' && t.super_admin)
  // Wartespalte: Wiedervorlage wie tg_cards_wiedervorlage() in 19_aktivitaeten.sql
  const waitingFollowUp = (oldCard, card) => {
    const act = waitingFollowUpFor(db, oldCard, card, me)
    if (!act) return
    db.aktivitaeten = [...db.aktivitaeten, act]
    afterInsert(db, 'aktivitaeten', act)
    db.card_events.push(...activityEventsFor(act, me))
  }
  // Sales wie die Regeln in 08_sales.sql: Katalog ändern nur Admins, Deals nur, wer die Zahlen sehen darf
  const SALES = new Set(['products', 'deals', 'deal_items'])
  // Postfächer wie 10_postfaecher.sql und 26_super_admin.sql: anlegen nur über Google, Schalter
  // nur Besitzer oder Super-Admin
  const canManageMailbox = (box) => {
    const self = db.team_members.find((t) => t.email === me && t.active)
    return !!self && self.role !== 'gast' && (box.owner === me || (self.role === 'admin' && !!self.super_admin))
  }
  // Grenzen je Deal wie produkt_grenzen_fehler() in 74_produkt_grenzen.sql: geprüft wird der Stand danach
  const checkLimits = (items, dealId) => {
    const hit = limitProblem(items.filter((i) => i.deal_id === dealId), db.products, db.produkt_kategorien)
    if (!hit) return
    const msg = hit.art === 'min'
      ? `${hit.name}: mindestens ${fmtEuro(hit.grenze)} je Deal, hier ${fmtEuro(hit.summe)}. Bitte die Menge erhöhen oder die Zeile entfernen.`
      : `${hit.name}: höchstens ${fmtEuro(hit.grenze)} je Deal, hier ${fmtEuro(hit.summe)}. Bitte die Menge verringern.`
    throw dbError('23514', msg)
  }
  // Listenpreis, Sonderkonditionen und Bonusaktien wie tg_deal_items_preis() in 83_sonderkonditionen.sql
  const specialPeople = () => db.team_members.filter((t) => t.active && t.role !== 'gast' && t.sonderkonditionen)
  const specialNames = () => {
    const n = specialPeople().map((t) => t.name)
    return n.length > 1 ? `${n.slice(0, -1).join(', ')} oder ${n[n.length - 1]}` : n[0] || 'niemand'
  }
  const priceClean = (r, old) => {
    const p = db.products.find((x) => x.id === r.product_id)
    if (!p) return
    const day = todayStr()
    for (const k of ['bonus_preis_cents', 'bonus_rabatt_prozent', 'bonus_fest']) if (r[k] === undefined) r[k] = old ? old[k] ?? null : null
    if (!old) r.listenpreis_cents = (p.kategorie === 'ps' ? catalogPrice(p, day, Math.round(r.quantity * r.unit_price_cents)) : catalogPrice(p, day)) ?? r.unit_price_cents
    else r.listenpreis_cents = old.listenpreis_cents ?? null
    const list = r.listenpreis_cents
    const bonusSet = [r.bonus_preis_cents, r.bonus_rabatt_prozent, r.bonus_fest].filter((x) => x != null).length
    if (bonusSet && p.kategorie !== 'aktien') throw dbError('23514', 'Bonusaktien gibt es nur bei Aktien.')
    if (bonusSet > 1) throw dbError('23514', 'Bitte nur eins: Sonderpreis, Rabatt oder feste Zahl Bonusaktien.')
    const priceChanged = !old || Number(r.unit_price_cents) !== Number(old.unit_price_cents) || Number(r.discount_percent || 0) !== Number(old.discount_percent || 0)
    const bonusChanged = !old || ['bonus_preis_cents', 'bonus_rabatt_prozent', 'bonus_fest'].some((k) => (r[k] ?? null) !== (old[k] ?? null))
    let special = false
    if (priceChanged && (Number(r.discount_percent || 0) > 0 || (list != null && Number(r.unit_price_cents) < list))) {
      if (p.kategorie === 'aktien') throw dbError('23514', 'Bei Aktien bleibt der Kaufpreis der Basispreis. Ein Sonderpreis wirkt nur auf die Bonusaktien.')
      special = true
    }
    if (p.kategorie === 'aktien' && bonusChanged && bonusSet) {
      if (r.bonus_preis_cents != null && Number(r.bonus_preis_cents) >= Number(r.unit_price_cents))
        throw dbError('23514', `Der Sonderpreis für die Bonusaktien muss unter dem Kaufpreis von ${fmtEuro(r.unit_price_cents)} liegen.`)
      special = true
    }
    if (special) {
      const self = db.team_members.find((t) => t.email === me && t.active)
      const deal = db.deals.find((d) => d.id === r.deal_id)
      const covered = deal && db.angebote.some((a) => a.card_id === deal.card_id && a.sonderkondition && a.freigegeben_at && ['freigegeben', 'versendet', 'angenommen'].includes(a.status))
      if (!(self && self.sonderkonditionen) && !covered)
        throw dbError('42501', `Sonderkonditionen legen nur ${specialNames()} fest. Im Angebot kannst du sie vorschlagen, freigeben tut eine dieser Personen.`)
    }
    const base = catalogPrice(p, day)
    r.bonus_menge = p.kategorie === 'aktien' && base && Number(r.unit_price_cents) === base ? (aktienPlan(p, day, Math.round(r.quantity * r.unit_price_cents), itemBonusSonder(r)) || {}).bonus || 0 : 0
  }
  // Sonderkondition eines Angebots wie angebot_sonderkondition() in 83, gegen den Katalog am Tag
  const offerSpecial = (positions) =>
    (positions || []).some((x) => {
      const p = db.products.find((y) => (y.kurzname && y.kurzname === x.produkt) || y.name === (x.name || x.produkt))
      if (!p) return true
      if (Number(x.rabatt_prozent || 0) > 0) return true
      const day = todayStr()
      if (p.kategorie === 'aktien') {
        if (x.bonus_sonderpreis_cents != null || x.bonus_rabatt_prozent != null || x.bonus_fest != null) return true
        const plan = aktienPlan(p, day, Math.round(Number(x.menge || 1) * Number(x.einzelpreis_cents)))
        return Number(x.bonus || 0) !== (plan ? plan.bonus : 0)
      }
      const list = p.kategorie === 'ps' ? catalogPrice(p, day, Math.round(Number(x.menge || 1) * Number(x.einzelpreis_cents))) : catalogPrice(p, day)
      return list != null && Number(x.einzelpreis_cents) < list
    })
  // Angebote wie tg_angebote_vorher() in 83_sonderkonditionen.sql: Nummer, Version, Freigabe je Fassung, Zeiten
  const offerApprovers = (r) => {
    const byCat = [...new Set((db.produkt_kategorien || []).filter((c) => c.freigabe_noetig && (r.kategorien || []).includes(c.id)).flatMap((c) => c.freigabe_durch || []))]
    if (!r.sonderkondition) return byCat
    const special = specialPeople().map((t) => t.email)
    return byCat.length ? special.filter((e) => byCat.includes(e)) : special
  }
  const offerClean = (r, old) => {
    const self = db.team_members.find((t) => t.email === me && t.active)
    if (!self || self.role === 'gast') throw notAllowed()
    const now = new Date().toISOString()
    if (!old) {
      if (!find('cards', r.card_id) || hiddenForMe(db, me).cards.has(r.card_id)) throw notAllowed()
      r.owner = String(me).toLowerCase()
      r.status = r.status || 'entwurf'
      if (r.ersetzt) {
        const prev = find('angebote', r.ersetzt)
        if (!prev || prev.card_id !== r.card_id) throw dbError('22023', 'Die vorige Fassung gehört zu einem anderen Deal.')
        Object.assign(r, { nummer: prev.nummer, jahr: prev.jahr, laufnummer: prev.laufnummer, version: Math.max(...db.angebote.filter((a) => a.nummer === prev.nummer).map((a) => a.version)) + 1 })
      } else {
        if (!self.kuerzel) throw dbError('22023', 'Für dich ist noch kein Kürzel eingetragen. Ein Admin trägt es in den Einstellungen unter „Team“ ein.')
        const year = new Date().getFullYear()
        const lauf = Math.max(12, ...db.angebote.filter((a) => a.jahr === year).map((a) => a.laufnummer)) + 1
        Object.assign(r, { jahr: year, laufnummer: lauf, version: 1, nummer: `${year}-${String(lauf).padStart(4, '0')}-${self.kuerzel}` })
      }
      Object.assign(r, { freigegeben_von: null, freigegeben_at: null, versendet_at: null, entschieden_at: null })
    } else {
      for (const k of ['id', 'card_id', 'nummer', 'jahr', 'laufnummer', 'version', 'ersetzt', 'owner', 'created_at', 'freigegeben_von', 'freigegeben_at', 'versendet_at', 'entschieden_at']) r[k] = old[k]
      if (old.status !== 'entwurf' && JSON.stringify(r.positionen) !== JSON.stringify(old.positionen))
        throw dbError('22023', 'Dieses Angebot ist nicht mehr im Entwurf. Für andere Positionen bitte eine neue Fassung anlegen.')
    }
    r.updated_at = now
    r.kategorien = [...new Set((r.positionen || []).map((x) => x.kategorie).filter(Boolean))].sort()
    r.sonderkondition = !old || JSON.stringify(r.positionen) !== JSON.stringify(old.positionen) ? offerSpecial(r.positionen) : !!old.sonderkondition
    if (old && r.status === old.status) return
    const approvers = offerApprovers(r)
    const needs = r.sonderkondition || (db.produkt_kategorien || []).some((c) => c.freigabe_noetig && (r.kategorien || []).includes(c.id))
    const names = approvers.map((a) => (db.team_members.find((t) => t.email === a) || {}).name || a)
    const nameText = names.length > 1 ? `${names.slice(0, -1).join(', ')} oder ${names[names.length - 1]}` : names[0] || 'niemand'
    const may = !needs || approvers.includes(me)
    if (r.status === 'entwurf') Object.assign(r, { freigegeben_von: null, freigegeben_at: null, versendet_at: null, entschieden_at: null })
    else if (r.status === 'freigegeben') {
      if (!may) throw dbError('42501', `Dieses Angebot geben nur ${nameText} frei.`)
      Object.assign(r, { freigegeben_von: me, freigegeben_at: now })
    } else if (r.status === 'versendet' || (r.status === 'angenommen' && needs)) {
      if (!r.freigegeben_at) {
        if (!may) throw dbError('42501', `Dieses Angebot geht erst nach der Freigabe durch ${nameText} raus. Bitte zuerst freigeben lassen.`)
        Object.assign(r, { freigegeben_von: me, freigegeben_at: now })
      }
      if (r.status === 'versendet') r.versendet_at = r.versendet_at || now
      else r.entschieden_at = now
    } else if (r.status === 'angenommen' || r.status === 'abgelehnt') r.entschieden_at = now
  }
  const offerEvent = (r, neu) => ({ id: uid(), card_id: r.card_id, at: new Date().toISOString(), actor: me, kind: 'angebot', detail: JSON.stringify({ angebot_id: r.id, nummer: r.nummer, version: r.version, status: r.status, betrag_cents: r.betrag_cents, neu }) })
  const checkSales = (table, row) => {
    if (table === 'angebote') {
      if (!canSeeSales(db, me, row.owner || me)) throw notAllowed()
      return
    }
    if (!SALES.has(table)) return
    const self = db.team_members.find((t) => t.email === me)
    if (table === 'products' && (!self || self.role !== 'admin')) throw notAllowed()
    const deal = table === 'deals' ? row : db.deals.find((d) => d.id === row.deal_id)
    if (table !== 'products' && (!deal || !canSeeSales(db, me, deal.owner))) throw notAllowed()
  }

  return {
    mode: 'demo',
    asGuest,

    // Anmeldung und zweiter Faktor gibt es im Demo-Modus nicht
    async getSession() {
      // Nur für Tests: ?offlinetest spielt „Anmeldung gespeichert, aber kein Netz“ nach
      if (/[?&]offlinetest\b/.test(location.search)) {
        const err = new Error('offline')
        err.offline = true
        throw err
      }
      return { email: me }
    },
    // Nur mit ?cachetest: Demo-Anmeldung wie eine gespeicherte mit zweitem Faktor (Stand vom Gerät testen)
    storedSession() {
      return /[?&]cachetest\b/.test(location.search) ? { email: me, aal: 'aal2' } : null
    },
    onAuthChange() {},
    async signIn() {},
    async signOut() {},
    async resetPassword() {
      throw dbError('demo', tr('Im Demo-Modus nicht verfügbar'))
    },
    async updatePassword() {
      throw dbError('demo', tr('Im Demo-Modus nicht verfügbar'))
    },
    async myRole() {
      const m = db.team_members.find((t) => t.email === me && t.active)
      return m ? m.role : null
    },
    async adminName() {
      return DEMO_TEAM[0].name
    },
    async mfaStatus() {
      return { level: 'aal2', factors: [] }
    },

    async loadAll() {
      const view = clone(asGuest ? guestView(db, me) : memberView(db, me))
      // Chat lädt die App getrennt (chatOverview, chatMessages), wie in Supabase
      chat.CHAT_TABLES.forEach((t) => (view[t] = []))
      return view
    },

    // ---------- Chat wie 30_chat.sql ----------
    // Jede Funktion arbeitet mit den Regeln aus chat_rules.js und speichert danach.
    async chatOverview() {
      return clone(chat.chatOverview(db, me))
    },
    async chatMessages(raumId, before = null, limit = 50) {
      return clone(chat.chatMessages(db, me, raumId, before, limit))
    },
    async chatSend(msg) {
      const row = chat.chatSend(db, me, msg)
      save()
      return clone(row)
    },
    // Fehler und Hänger aus dem Browser (91_systemwache.sql): im Demo-Modus in db.app_fehler
    async reportErrors(rows) {
      db.app_fehler = db.app_fehler || []
      const at = new Date().toISOString()
      rows.forEach((r) => db.app_fehler.unshift({ ...r, id: uid(), email: me, created_at: at, meldung: String(r.meldung).replace(/[^\s<>"'@]+@[^\s<>"'@]+/g, '[E-Mail]') }))
      db.app_fehler = db.app_fehler.slice(0, 500)
      save()
    },
    async appErrors(days = 7) {
      if (!isAdmin()) return []
      const since = Date.now() - days * 86400000
      return clone((db.app_fehler || []).filter((r) => Date.parse(r.created_at) >= since))
    },
    // Systemwache: im Demo-Modus eine erfundene offene Meldung für Admins
    async systemNotices() {
      if (!isAdmin()) return []
      if (!db.system_meldungen) {
        db.system_meldungen = [{ schluessel: 'postfach:jonas.keller@example.com', art: 'postfach', text: 'Postfach jonas.keller@example.com: Mails zuletzt abgeglichen gestern, 18:40 Uhr.', seit: new Date(Date.now() - 20 * 3600000).toISOString(), erledigt_at: null }]
        save()
      }
      return clone(db.system_meldungen.filter((m) => !m.erledigt_at))
    },
    // App-Version melden (86_app_version.sql): im Demo-Modus direkt am eigenen Teammitglied
    async reportAppVersion(version) {
      if (asGuest || !/^beqcrm-v\d{1,6}$/.test(String(version || ''))) return
      const m = db.team_members.find((x) => x.email === me)
      if (!m) return
      m.app_version = version
      m.app_version_at = new Date().toISOString()
      save()
    },
    // Profilfotos (38_profilfotos.sql): im Demo-Modus als Bild direkt am Teammitglied (data:-Adresse)
    async profilePhotoUrls() {
      return {}
    },
    async uploadProfilePhoto(blob) {
      if (asGuest) throw notAllowed()
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.onerror = reject
        r.readAsDataURL(blob)
      })
      const t = db.team_members.find((x) => x.email.toLowerCase() === me.toLowerCase())
      if (t) t.foto = url
      save()
      return url
    },
    async saveTeamProfile(funktion, telefon) {
      if (asGuest) throw notAllowed()
      if (String(funktion || '').length > 80 || String(telefon || '').length > 40) throw dbError('22023', 'Funktion höchstens 80 und Telefon höchstens 40 Zeichen, bitte.')
      const t = db.team_members.find((x) => x.email.toLowerCase() === me.toLowerCase())
      if (t) Object.assign(t, { funktion: String(funktion || '').trim() || null, telefon: String(telefon || '').trim() || null })
      save()
    },
    async removeProfilePhoto() {
      if (asGuest) throw notAllowed()
      const t = db.team_members.find((x) => x.email.toLowerCase() === me.toLowerCase())
      if (t) t.foto = null
      save()
    },
    // Angemeldet und online (37_team_online.sql): im Demo-Modus alle aktiven Teammitglieder ohne
    // Gäste angemeldet, online du selbst und Mira Hoffmann (erfunden). Gäste bekommen nichts.
    async teamSignedIn() {
      if (asGuest) return []
      return db.team_members.filter((t) => t.active && t.role !== 'gast').map((t) => t.email.toLowerCase())
    },
    presenceJoin(email, onSync, version = null) {
      if (asGuest) return () => {}
      // Mira hat im Demo eine alte Fassung offen (vor App Version 87 ohne Angabe)
      const t = setTimeout(() => onSync([email.toLowerCase(), 'mira.hoffmann@example.com'], { [email.toLowerCase()]: [version], 'mira.hoffmann@example.com': [null] }), 0)
      return () => clearTimeout(t)
    },
    // Mitteilungen aufs Handy gibt es im Demo-Modus nicht (kein Push-Dienst, kein Schlüssel)
    async pushKey() {
      return null
    },
    async pushDevices() {
      return []
    },
    async pushSave() {
      throw dbError('meldung', tr('Im Demo-Modus gibt es keine Mitteilungen aufs Handy.'))
    },
    async pushRemove() {},
    async pushTest() {
      return 0
    },
    // Dateien im Chat: Bilder als kleine Fassung im Browser, andere Dateien ohne Inhalt
    async chatUpload(path, file) {
      const data = /^image\/(jpeg|png|gif|webp)$/.test(file.type || '') ? await demoPreview(file) : null
      chat.chatUpload(db, me, { pfad: path, groesse: file.size, typ: file.type, data })
      save()
    },
    async chatFileUrls(paths) {
      return chat.chatFileUrls(db, me, paths)
    },
    async chatRemoveFiles(paths) {
      chat.chatRemoveFiles(db, me, paths)
      save()
    },
    async chatThread(parentId) {
      return clone(chat.chatThread(db, me, parentId))
    },
    async chatReactions(ids) {
      return clone(chat.chatReactions(db, me, ids))
    },
    async chatReact(id, zeichen, aktiv) {
      chat.chatReact(db, me, id, zeichen, aktiv)
      save()
    },
    async chatSearch(q) {
      return clone(chat.chatSearch(db, me, q))
    },
    async chatEdit(id, patch) {
      const row = chat.chatEdit(db, me, id, patch)
      save()
      return clone(row)
    },
    async chatCreateChannel(fields) {
      const id = chat.chatCreateChannel(db, me, fields)
      save()
      return id
    },
    async chatDirect(email) {
      const id = chat.chatDirect(db, me, email)
      save()
      return id
    },
    async chatCreateGroup(fields) {
      const id = chat.chatCreateGroup(db, me, fields)
      save()
      return id
    },
    async chatAddMembers(raumId, emails) {
      chat.chatAddMembers(db, me, raumId, emails)
      save()
    },
    async chatRemoveMember(raumId, email) {
      chat.chatRemoveMember(db, me, raumId, email)
      save()
    },
    async chatChangeRoom(raumId, patch) {
      chat.chatChangeRoom(db, me, raumId, patch)
      save()
    },
    async chatMarkRead(raumId, bis) {
      chat.chatMarkRead(db, me, raumId, bis)
      save()
    },
    // Sofort sichtbar: im Demo-Modus über einen zweiten Tab im selben Browser (storage-Ereignis).
    // Meldet nur „es gibt Neues“, die App holt dann selbst nach.
    chatSubscribe(onChange) {
      const fn = (e) => {
        if (e.key !== KEY) return
        db = loadDb()
        onChange({ type: 'sync' })
      }
      window.addEventListener('storage', fn)
      return () => window.removeEventListener('storage', fn)
    },

    // Ganzer Datensatz (im Demo-Modus ist ohnehin alles da)
    // Block aus dem alten CRM wie kontakt_altdaten (29_altcrm.sql): Gäste nie
    async fetchAltdaten(personId) {
      if (asGuest) return ''
      const row = (db.kontakt_altdaten || []).find((r) => r.person_id === personId)
      return row ? row.inhalt : ''
    },
    async fetchRow(table, id) {
      const row = find(table, id)
      if (row && table === 'meetings' && !canReadMeeting(db, row, me)) return null
      if (row && table === 'meetings') return clone(withoutTranscript(row))
      return row ? clone(row) : null
    },

    // ---------- Transkripte wie 50_meeting_transkript.sql und „meeting-import“ ----------
    async fetchTranscript(id) {
      const m = find('meetings', id)
      if (!m || asGuest || !canReadMeeting(db, m, me)) return null
      return m.transkript || ''
    },
    // Der Schlüssel selbst wird in der Demo gar nicht gespeichert, nur dass einer da ist
    async firefliesConnected() {
      return !asGuest && db.fireflies_demo.some((r) => r.email === me)
    },
    async setFirefliesKey(key) {
      if (asGuest) throw dbError('42501', 'Fireflies verbinden können nur Teammitglieder.')
      const k = String(key || '').trim()
      if (!/^[A-Za-z0-9._-]+$/.test(k) || k.length < 16 || k.length > 512) {
        throw dbError('22023', 'Das sieht nicht nach einem Fireflies-API-Schlüssel aus. Bitte den Schlüssel aus Fireflies vollständig einfügen.')
      }
      // Ein Schlüssel, der mit „falsch“ beginnt, spielt einen abgelehnten Schlüssel nach
      db.fireflies_demo = [...db.fireflies_demo.filter((r) => r.email !== me), { email: me, gesetzt_at: new Date().toISOString(), ungueltig: /^falsch/i.test(k) }]
      save()
    },
    async removeFirefliesKey() {
      if (asGuest) throw dbError('42501', 'Fireflies verbinden können nur Teammitglieder.')
      db.fireflies_demo = db.fireflies_demo.filter((r) => r.email !== me)
      save()
    },
    // ---------- E-Mail bei neuen Deals wie 51_mail_hinweis.sql (Demo: Code ist immer 123456) ----------
    async mailNoticeStatus() {
      if (asGuest) return null
      const h = (db.mail_hinweis_demo || {})[me] || {}
      return { an: !!h.an, adresse: h.adresse || me, neu_adresse: h.neu_adresse || null }
    },
    async mailNoticeSwitch(on) {
      if (asGuest) throw dbError('42501', 'Das geht nur für Teammitglieder im CRM.')
      db.mail_hinweis_demo = { ...(db.mail_hinweis_demo || {}), [me]: { ...((db.mail_hinweis_demo || {})[me] || {}), an: !!on } }
      save()
    },
    async mailNoticeOwn() {
      if (asGuest) throw dbError('42501', 'Das geht nur für Teammitglieder im CRM.')
      const h = (db.mail_hinweis_demo || {})[me] || {}
      db.mail_hinweis_demo = { ...(db.mail_hinweis_demo || {}), [me]: { an: !!h.an } }
      save()
    },
    async mailNoticeDiscard() {
      const h = (db.mail_hinweis_demo || {})[me] || {}
      db.mail_hinweis_demo = { ...(db.mail_hinweis_demo || {}), [me]: { an: !!h.an, adresse: h.adresse || null } }
      save()
    },
    async mailNoticeConfirm(code) {
      const h = (db.mail_hinweis_demo || {})[me] || {}
      if (!h.neu_adresse) throw dbError('22023', 'Es wartet keine Adresse auf einen Code. Bitte die Adresse noch einmal eingeben.')
      if (String(code || '').replace(/\D/g, '') !== '123456') return false
      db.mail_hinweis_demo = { ...(db.mail_hinweis_demo || {}), [me]: { an: true, adresse: h.neu_adresse } }
      save()
      return true
    },
    async mailNoticeSendCode(address) {
      if (asGuest) throw dbError('42501', 'Das geht nur für Teammitglieder im CRM.')
      const a = String(address || '').trim().toLowerCase()
      if (!/^[^@\s<>",;]+@[^@\s<>",;]+\.[a-z]{2,}$/.test(a)) throw dbError('22023', 'Diese E-Mail-Adresse sieht nicht richtig aus.')
      const h = (db.mail_hinweis_demo || {})[me] || {}
      db.mail_hinweis_demo = { ...(db.mail_hinweis_demo || {}), [me]: { ...h, neu_adresse: a } }
      save()
      return { gesendet: true }
    },
    async mailboxRights() {
      if (asGuest) return []
      return db.mailboxes
        .filter((b) => b.owner === me && b.status === 'aktiv')
        .map((b) => ({ mailbox_id: b.id, address: b.address, gemini: db.postfach_rechte_demo.includes(b.address) }))
    },
    async geminiOff(address) {
      const box = db.mailboxes.find((b) => b.address === address && b.owner === me)
      if (asGuest || !box) throw dbError('42501', 'Das geht nur an deinem eigenen Postfach.')
      db.postfach_rechte_demo = db.postfach_rechte_demo.filter((a) => a !== address)
      save()
    },
    // Wie die Edge Function: nur Mails aus eigenen aktiven Postfächern, Daten erfunden (seed.js)
    async meetingImport(action, emailId) {
      if (asGuest) throw dbError('meldung', tr('Das dürfen nur Teammitglieder mit zweitem Faktor.'))
      const mail = db.emails.find((m) => m.id === emailId)
      const own = db.mailboxes.filter((b) => b.owner === me && b.status === 'aktiv').map((b) => b.address)
      if (!mail || ![mail.mailbox, ...(mail.mailboxes || [])].some((a) => own.includes(a))) {
        throw dbError('meldung', tr('Meetings übernimmst du nur aus Mails deiner eigenen, verbundenen Postfächer.'))
      }
      const empty = { titel: null, datum: null, dauer_min: null, teilnehmer: [], zusammenfassung: null, action_items: null, transkript: null, gekuerzt: false, hinweis: null }
      if (action === 'fireflies') {
        const link = firefliesId(mail.body)
        if (!link) return { ...empty, quelle: 'fireflies', external_id: null, hinweis: 'kein-link' }
        const parsed = parseFirefliesMail(mail) || {}
        const out = { ...empty, quelle: 'fireflies', external_id: 'fireflies:' + link.id, titel: parsed.title || link.title, datum: mail.sent_at, zusammenfassung: parsed.summary, action_items: parsed.actionItems }
        const key = db.fireflies_demo.find((r) => r.email === me)
        if (!key) return { ...out, hinweis: 'kein-schluessel' }
        if (key.ungueltig) return { ...out, hinweis: 'schluessel-ungueltig' }
        const ff = DEMO_FIREFLIES[link.id]
        if (!ff) return { ...out, hinweis: 'nicht-gefunden' }
        const start = new Date(new Date(mail.sent_at).getTime() - (ff.duration + 15) * 60000).toISOString()
        return {
          ...out,
          titel: ff.title,
          datum: start,
          dauer_min: ff.duration,
          teilnehmer: ff.participants,
          zusammenfassung: ff.overview,
          action_items: ff.actionItems,
          transkript: formatSentences(ff.sentences.map(([speaker_name, start_time, text]) => ({ speaker_name, start_time, text }))),
        }
      }
      if (action === 'gemini') {
        const out = { ...empty, quelle: 'gemini', external_id: 'gemini:' + (mail.message_id || mail.id) }
        const id = (String(mail.body || '').match(/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]{20,128})/) || [])[1]
        if (!id) return { ...out, hinweis: 'kein-link' }
        if (!db.postfach_rechte_demo.some((a) => [mail.mailbox, ...(mail.mailboxes || [])].includes(a) && own.includes(a))) return { ...out, hinweis: 'kein-recht' }
        const doc = DEMO_DOCS[id]
        if (!doc) return { ...out, hinweis: 'dokument-fehlt' }
        const tab = doc.tabs.find(([name]) => /^(transkript|transcript)$/i.test(name))
        if (!tab) return { ...out, hinweis: 'kein-transkript' }
        return { ...out, titel: doc.title, transkript: tab[1] }
      }
      throw dbError('meldung', tr('Unbekannte Aktion.'))
    },

    // Meetings, deren Zusammenfassung den Suchtext enthält
    async searchMeetingSummaries(q) {
      return db.meetings.filter((m) => canReadMeeting(db, m, me) && matches(q, m.summary)).map((m) => m.id)
    },

    async insert(table, row) {
      if (table === 'mailboxes') throw notAllowed()
      const r = prepareInsert(table, row, me)
      if (asGuest) {
        if (table === 'cards') checkGuestCardInsert(db, r, me)
        else if (table === 'unteraufgaben') throw notAllowed()
        else if (table === 'aktivitaeten') {
          // Gäste nur an Aufgaben, die sie sehen, nie ohne Aufgabe (19_aktivitaeten.sql)
          if (!r.card_id || r.person_id || r.org_id || !sharedWithMe(r.card_id)) throw notAllowed()
        } else {
          const ok = table === 'notes' && r.card_id && !r.internal && !r.person_id && !r.org_id && !r.meeting_id && sharedWithMe(r.card_id)
          if (!ok) throw notAllowed()
        }
      }
      checkInsert(db, table, r)
      checkSales(table, r)
      // Private Meetings (49_meeting_sichtbar.sql): nur wer sie sieht, schreibt Notizen und Teilnehmer dazu
      if (table === 'meetings') meetingVisibilityClean(db, r, null, me)
      if (table === 'meetings') meetingTranscriptClean(r, null)
      if ((table === 'notes' || table === 'meeting_persons' || table === 'meeting_deals') && r.meeting_id && !canSeeMeeting(find('meetings', r.meeting_id), me)) throw notAllowed()
      // Meetings am Deal (69_meeting_deals.sql): nur Deals, die die Person sieht
      if (table === 'meeting_deals' && !find('cards', r.card_id)) throw notAllowed()
      // Zeiterfassung (71_zeiten.sql): nur an sichtbaren Deals, je Person eine laufende Uhr
      if (table === 'zeiten') {
        if (!find('cards', r.card_id) || hiddenForMe(db, me).cards.has(r.card_id)) throw notAllowed()
        if (!r.ende_at && db.zeiten.some((z) => z.person === r.person && !z.ende_at)) throw dbError('23505', 'duplicate key value violates unique constraint "zeiten_eine_laufende"')
      }
      if (table === 'cards') checkHolders(r)
      if (table === 'unteraufgaben') {
        checkSubtask(r)
        if (!r.position) r.position = Math.max(0, ...db.unteraufgaben.filter((u) => u.card_id === r.card_id).map((u) => u.position || 0)) + 1
      }
      // Bereich wie tg_aktivitaeten_bereich() in 36_meine_pipeline.sql
      if (table === 'aktivitaeten' && !r.bereich) r.bereich = activityAreaSuggestion(db, r)
      if (table === 'deals' && db.deals.some((d) => d.card_id === r.card_id)) throw dbError('23505', 'deals_card_key')
      if (table === 'notes') r.mentions = cleanMentions(db, r, me, asGuest)
      if (table === 'deal_items') priceClean(r, null)
      if (table === 'angebote') offerClean(r, null)
      if (table === 'deal_items') checkLimits([...db.deal_items, r], r.deal_id)
      db[table] = [...db[table], r]
      if (table === 'angebote') db.card_events.push(offerEvent(r, true))
      if (table === 'deal_items') recalcDeal(db, r.deal_id)
      afterInsert(db, table, r)
      // Meeting-Zusammenfassung als Notiz am Deal (84_meeting_notiz.sql)
      if (table === 'meeting_deals') syncMeetingNote(db, r.meeting_id, r.card_id, me)
      if (table === 'meeting_persons') syncMeetingNotes(db, r.meeting_id, null)
      // Verlauf wie die Trigger in der Datenbank
      if (table === 'cards') db.card_events.push(...cardEventsFor(db, 'insert', null, r, me), ...cardMailBackfill(db, null, r))
      if (table === 'aktivitaeten') db.card_events.push(...activityEventsFor(r, me))
      if (table === 'aktivitaeten') moveForTermin(r)
      if (table === 'unteraufgaben') db.card_events.push(...subtaskEventsFor('insert', r, me))
      if (table === 'cards') waitingFollowUp(null, r)
      if (table === 'deals') moveClosedDeal(null, r)
      // Teammitglied weist einem Gast zu: automatisch teilen
      const share = table === 'cards' && !asGuest && autoShareFor(db, null, r)
      if (share) db.card_shares.push(share)
      if (table === 'notes') {
        db.card_events.push(...noteEventsFor(r, me))
        if (!asGuest) db.card_shares.push(...mentionSharesFor(db, r).map((s) => ({ ...s, created_by: me })))
      }
      save()
      return clone(table === 'meetings' ? withoutTranscript(r) : r)
    },

    async update(table, id, patch) {
      const old = find(table, id)
      if (!old) throw dbError('PGRST116', 'not found')
      if (table === 'mailboxes') {
        if (asGuest || !canManageMailbox(old)) throw notAllowed()
        patch = Object.fromEntries(Object.entries(patch).filter(([k]) => k === 'sync_mail' || k === 'sync_calendar'))
      }
      if (asGuest) {
        if (table === 'cards' && sharedWithMe(id)) checkGuestCardUpdate(db, old, patch, me)
        else if (table === 'unteraufgaben' && sharedWithMe(old.card_id)) {
          // Gäste haken nur ab (36_meine_pipeline.sql)
          if (Object.keys(patch).some((k) => k !== 'erledigt_at' && k !== 'erledigt_von')) throw notAllowed()
        }
        else if (table === 'aktivitaeten' && old.card_id && sharedWithMe(old.card_id)) {
          if (['card_id', 'person_id', 'org_id'].some((k) => k in patch && patch[k] !== old[k])) throw notAllowed()
        }
        else if (table === 'notes' && old.author === me && !old.internal && sharedWithMe(old.card_id)) patch = { content: patch.content ?? old.content, mentions: patch.mentions ?? old.mentions }
        else throw notAllowed()
      }
      if (table === 'meetings' && !canSeeMeeting(old, me)) throw dbError('PGRST116', 'not found')
      // Zeiten ändert nur, wem sie gehören, auch kein Admin (71_zeiten.sql)
      if (table === 'zeiten' && old.person !== String(me || '').toLowerCase()) throw dbError('PGRST116', 'not found')
      if (table === 'zeiten' && 'ende_at' in patch && !patch.ende_at && old.ende_at && db.zeiten.some((z) => z.id !== id && z.person === old.person && !z.ende_at)) throw dbError('23505', 'zeiten_eine_laufende')
      if (table === 'notes' && old.meeting_id && !canSeeMeeting(find('meetings', old.meeting_id), me)) throw dbError('PGRST116', 'not found')
      // Wer eine Pipeline sieht, legen nur Admins fest (65_pipeline_nur_admins.sql)
      if (table === 'projects' && 'nur_admins' in patch && !!patch.nur_admins !== !!old.nur_admins && !isAdmin()) throw notAllowed()
      const r = prepareUpdate(table, old, patch, me)
      if (table === 'meetings') meetingVisibilityClean(db, r, old, me)
      if (table === 'meetings') meetingTranscriptClean(r, old)
      if (table === 'cards') checkHolders(r, old)
      if (table === 'unteraufgaben') checkSubtask(r, old)
      checkSales(table, old)
      checkSales(table, r)
      if (table === 'notes') r.mentions = cleanMentions(db, r, me, asGuest)
      if (table === 'deal_items') priceClean(r, old)
      if (table === 'angebote') offerClean(r, old)
      if (table === 'deal_items') checkLimits(db.deal_items.map((x) => (x.id === id ? r : x)), r.deal_id)
      db[table] = db[table].map((x) => (x.id === id ? r : x))
      if (table === 'angebote' && r.status !== old.status) db.card_events.push(offerEvent(r, false))
      // Deal gewonnen oder verloren: offene Angebote angenommen oder abgelehnt (tg_deals_angebote() in 81)
      if (table === 'deals' && r.status !== old.status && (r.status === 'gewonnen' || r.status === 'verloren')) {
        db.angebote = (db.angebote || []).map((a) => {
          if (a.card_id !== r.card_id || !['freigegeben', 'versendet'].includes(a.status)) return a
          const n = { ...a, status: r.status === 'gewonnen' ? 'angenommen' : 'abgelehnt', entschieden_at: new Date().toISOString() }
          db.card_events.push(offerEvent(n, false))
          return n
        })
      }
      if (table === 'deal_items') recalcDeal(db, r.deal_id)
      if (table === 'notes') {
        db.card_events.push(...noteEventsFor(r, me, old))
        if (!asGuest) db.card_shares.push(...mentionSharesFor(db, r, old).map((s) => ({ ...s, created_by: me })))
      }
      if (table === 'cards') db.card_events.push(...cardEventsFor(db, 'update', old, r, me), ...cardMailBackfill(db, old, r))
      if (table === 'aktivitaeten') {
        afterUpdate(db, table, r)
        db.card_events.push(...activityEventsFor(r, me, old))
        moveForTermin(r, old)
      }
      if (table === 'unteraufgaben') {
        afterUpdate(db, table, r)
        db.card_events.push(...subtaskEventsFor('update', r, me, old))
      }
      if (table === 'cards') waitingFollowUp(old, r)
      if (table === 'cards') resultForStage(old, r)
      if (table === 'deals') moveClosedDeal(old, r)
      if (table === 'meetings') syncMeetingNotes(db, r.id, null)
      const share = table === 'cards' && !asGuest && autoShareFor(db, old, r)
      if (share) db.card_shares.push(share)
      save()
      return clone(table === 'meetings' ? withoutTranscript(r) : r)
    },

    // Aufgaben einer Spalte zählen, auch archivierte (B3)
    async countStageCards(stageId) {
      const list = db.cards.filter((c) => c.stage_id === stageId)
      return { total: list.length, archived: list.filter((c) => c.archived).length }
    },
    // Alle Aufgaben einer Spalte in eine andere, je Aufgabe mit Verlaufseintrag wie in der Datenbank
    async moveStageCards(fromId, toId) {
      const ids = db.cards.filter((c) => c.stage_id === fromId).map((c) => c.id)
      for (const id of ids) await this.update('cards', id, { stage_id: toId })
      return ids.length
    },
    async remove(table, id) {
      // Angebote werden nie gelöscht (81_angebote.sql)
      if (asGuest || table === 'mailboxes' || table === 'angebote') throw notAllowed()
      checkDelete(db, table, id)
      const old = find(table, id)
      if (old && table === 'meetings' && !canSeeMeeting(old, me)) throw notAllowed()
      // Privates Meeting löscht nur, wer es angelegt hat (49_meeting_sichtbar.sql)
      if (old && table === 'meetings' && old.privat && String(old.created_by || '').toLowerCase() !== String(me || '').toLowerCase()) throw notAllowed()
      if (old && (table === 'notes' || table === 'meeting_persons' || table === 'meeting_deals') && old.meeting_id && !canSeeMeeting(find('meetings', old.meeting_id), me)) throw notAllowed()
      if (table === 'zeiten' && old && old.person !== String(me || '').toLowerCase()) throw notAllowed()
      // Aktivitäten löschen nur die eigenen oder Admins (19_aktivitaeten.sql)
      if (table === 'aktivitaeten' && old && old.owner !== me && !isAdmin()) throw notAllowed()
      // Unteraufgaben: wer sie angelegt hat, die Hauptperson der Aufgabe oder Admins (36_meine_pipeline.sql)
      if (table === 'unteraufgaben' && old) {
        const card = find('cards', old.card_id)
        if (old.created_by !== me && !(card && card.assignee === me) && !isAdmin()) throw notAllowed()
        db.card_events.push(...subtaskEventsFor('delete', old, me))
        touchCard(db, old.card_id)
      }
      if (old) checkSales(table, old)
      if (table === 'deal_items' && old) checkLimits(db.deal_items.filter((x) => x.id !== id), old.deal_id)
      db[table] = db[table].filter((x) => x.id !== id)
      cascadeDelete(db, table, id)
      if (table === 'deal_items' && old) recalcDeal(db, old.deal_id)
      if (table === 'meeting_deals' && old) dropMeetingNote(db, old.meeting_id, old.card_id)
      if (table === 'meeting_persons' && old) syncMeetingNotes(db, old.meeting_id, null)
      save()
    },

    // ---------- Claude-Zugang (E1): Freigabe-Seite zum Ausprobieren ----------
    // ?demo&authorization_id=test zeigt eine Anfrage von Claude, …=fremd eine von einer fremden
    // Seite, …=abgelaufen eine abgelaufene, …=schon eine schon erlaubte. Freigaben liegen nur hier.
    async claudeDetails(id) {
      if (id === 'abgelaufen') throw dbError('404', 'authorization not found')
      if (id === 'schon') return { redirect_url: null }
      const fremd = id === 'fremd'
      return {
        authorization_id: id,
        redirect_uri: fremd ? 'https://werkzeug.example.com/callback' : 'https://claude.ai/api/mcp/auth_callback',
        client: { id: fremd ? 'demo-fremd' : 'demo-claude', name: fremd ? 'Werkzeug' : 'Claude' },
        scope: 'openid email profile',
      }
    },
    async claudeApprove(id, { clientId, clientName, redirectHost }) {
      if (asGuest) throw dbError('42501', 'Den Claude-Zugang gibt es nur für Mitglieder des Teams, nicht für Gäste.')
      const list = local.get(CLAUDE_KEY, []).filter((x) => x.client_id !== clientId)
      local.set(CLAUDE_KEY, [{ client_id: clientId, client_name: clientName, redirect_host: redirectHost, erteilt_at: new Date().toISOString() }, ...list])
      return null
    },
    async claudeDeny() {
      return null
    },
    async claudeGrants() {
      return local.get(CLAUDE_KEY, []).map((x) => ({ clientId: x.client_id, name: x.client_name }))
    },
    async claudeAccesses() {
      return asGuest ? [] : local.get(CLAUDE_KEY, [])
    },
    async claudeRevoke(clientId) {
      local.set(CLAUDE_KEY, local.get(CLAUDE_KEY, []).filter((x) => x.client_id !== clientId))
    },
    async claudeRevokeGrant(clientId) {
      local.set(CLAUDE_KEY, local.get(CLAUDE_KEY, []).filter((x) => x.client_id !== clientId))
    },

    // ---------- Follow-up wie 20_follow_up.sql (Gäste bekommen nichts) ----------
    async antwortenOffen() {
      return asGuest ? [] : clone(openAnswers(db, me))
    },
    async mailsOhneAntwort(days = 60) {
      return asGuest ? [] : clone(mailsWithoutReply(db, me, days))
    },
    async postfachNeu() {
      return asGuest ? [] : newInboxMails(db, me)
    },
    async postfachGesehen() {
      if (asGuest) return null
      const now = new Date().toISOString()
      const row = db.nutzer_gesehen.find((g) => g.person === me && g.bereich === 'postfach')
      const before = row ? row.at : null
      db.nutzer_gesehen = [...db.nutzer_gesehen.filter((g) => g !== row), { person: me, bereich: 'postfach', at: now }]
      save()
      return before
    },
    async dismissThread(mailbox, verlauf) {
      db.nachfass_aus = [...db.nachfass_aus.filter((n) => !(n.person === me && n.mailbox === mailbox && n.verlauf === verlauf)), { id: uid(), person: me, mailbox, verlauf, at: new Date().toISOString() }]
      save()
    },
    async undismissThread(mailbox, verlauf) {
      db.nachfass_aus = db.nachfass_aus.filter((n) => !(n.person === me && n.mailbox === mailbox && n.verlauf === verlauf))
      save()
    },
    async reloadEmails() {
      return clone(db.emails)
    },
    // Mail-Verfolgung wie meine_mail_spuren() (27_mail_spur.sql)
    async mailSpuren() {
      return asGuest ? [] : clone(mailSpurRows(db, me))
    },
    // Persönliche Einstellungen wie 21_nutzer_einstellungen.sql (Gäste haben keine)
    async loadPrefs() {
      if (asGuest) return {}
      const row = db.nutzer_einstellungen.find((r) => r.person === me)
      return row ? clone(row.werte) : {}
    },
    async savePrefs(email, werte) {
      if (asGuest) throw notAllowed()
      db.nutzer_einstellungen = [...db.nutzer_einstellungen.filter((r) => r.person !== me), { person: me, werte: clone(werte), updated_at: new Date().toISOString() }]
      save()
    },

    // Aktivitäten einer Aufgabe (nach dem Verschieben, die Datenbank kann eine anlegen)
    async fetchActivities(cardId) {
      if (asGuest && !sharedWithMe(cardId)) return []
      return clone(db.aktivitaeten.filter((a) => a.card_id === cardId))
    },

    async fetchCardNotes(cardId) {
      if (asGuest && !sharedWithMe(cardId)) return []
      return clone(db.notes.filter((n) => n.card_id === cardId && !(asGuest && n.internal)))
    },

    // Verlauf einer Karte, neueste oben (Gäste nur bei geteilten Karten)
    async cardEvents(cardId) {
      if (asGuest && !sharedWithMe(cardId)) return []
      return clone(db.card_events.filter((e) => e.card_id === cardId).sort((a, b) => b.at.localeCompare(a.at)))
    },
    // Tätigkeitsbericht (nur Admins): Verlauf, den eine Person im Zeitraum geschrieben hat
    async reportEvents(email, startIso, endIso) {
      if (asGuest || !isAdmin()) return []
      const e = String(email).toLowerCase()
      return clone(db.card_events.filter((x) => String(x.actor || '').toLowerCase() === e && x.at >= startIso && x.at < endIso))
    },
    // Tätigkeitsbericht: Meetings im Zeitraum, nur sichtbare (wie die Regeln aus 49)
    async reportMeetings(startIso, endIso) {
      if (asGuest || !isAdmin()) return []
      return clone(db.meetings.filter((m) => canReadMeeting(db, m, me) && m.held_at >= startIso && m.held_at < endIso))
    },
    // Tätigkeitsbericht: Termine im Zeitraum (die Demo kennt keine Kalender-Sperren, ob ich die Kalender
    // der Person sehen darf, prüft ui/report.js mit canSeeCalendarsOf())
    async reportCalendar(startIso, endIso) {
      if (asGuest || !isAdmin()) return []
      return clone(db.events.filter((e) => e.start_at >= startIso && e.start_at < endIso))
    },
    // Karte als gesehen merken
    // Angeheftete Deals: nur die eigenen, Gäste nie, höchstens 50 (wie 47_angeheftet.sql)
    async pins() {
      if (asGuest) return []
      return clone(db.deal_angeheftet.filter((p) => p.email === me).map((p) => ({ card_id: p.card_id, created_at: p.created_at })))
    },
    async pin(cardId) {
      if (asGuest || !db.cards.some((c) => c.id === cardId)) throw notAllowed()
      if (db.deal_angeheftet.some((p) => p.email === me && p.card_id === cardId)) return
      if (db.deal_angeheftet.filter((p) => p.email === me).length >= 50) throw dbError('demo', 'Höchstens 50 angeheftete Deals. Löse erst einen anderen.')
      db.deal_angeheftet.push({ email: me, card_id: cardId, created_at: new Date().toISOString(), zuletzt_gemeldet: null })
      save()
    },
    async unpin(cardId) {
      if (asGuest) throw notAllowed()
      db.deal_angeheftet = db.deal_angeheftet.filter((p) => !(p.email === me && p.card_id === cardId))
      save()
    },
    async markSeen(cardId) {
      const now = new Date().toISOString()
      const row = db.card_seen.find((x) => x.card_id === cardId && x.email === me)
      if (row) row.seen_at = now
      else db.card_seen.push({ card_id: cardId, email: me, seen_at: now })
      save()
    },
    // Marken „Neu“ (und später „@ dich“)
    async cardGiven() {
      if (asGuest) return []
      const self = db.team_members.find((t) => t.email === me)
      return cardGiven(db, me, self && self.created_at)
    },
    async cardFlags() {
      const source = asGuest ? guestView(db, me) : db
      const self = db.team_members.find((t) => t.email === me)
      return cardFlags(source, me, self && self.created_at)
    },

    // ---------- Mail-Vorlagen wie 59_mail_vorlagen.sql ----------
    // Eigene sieht und pflegt nur, wem sie gehört. Gemeinsame lesen alle im Team, pflegen nur Admins.
    // Gäste nie.
    async templatesList() {
      if (asGuest) return []
      return clone(db.mail_vorlagen.filter((v) => v.gemeinsam || v.owner === me))
    },
    async templateSave(row, isNew) {
      if (asGuest) throw notAllowed()
      const admin = db.team_members.some((t) => t.email === me && t.active && t.role === 'admin')
      const old = isNew ? null : db.mail_vorlagen.find((x) => x.id === row.id)
      const mayTouch = (v) => (v.gemeinsam ? admin : v.owner === me)
      if (!isNew && (!old || !mayTouch(old))) throw notAllowed()
      const titel = String(row.titel || '').trim()
      if (!titel) throw dbError('23514', 'Bitte einen Titel eintragen.')
      if (titel.length > 120) throw dbError('23514', 'Der Titel ist zu lang (höchstens 120 Zeichen).')
      const betreff = String(row.betreff || '').trim()
      const text = String(row.text || '')
      if (!betreff && !text.trim()) throw dbError('23514', 'Bitte einen Betreff oder Text eintragen.')
      if (text.length > 20000) throw dbError('23514', 'Der Text ist zu lang (höchstens 20.000 Zeichen).')
      const now = new Date().toISOString()
      const saved = {
        id: old ? old.id : row.id || uid(),
        titel,
        betreff,
        text,
        gemeinsam: !!row.gemeinsam,
        owner: old ? old.owner : me,
        sort: row.sort ?? null,
        created_by: old ? old.created_by : me,
        created_at: old ? old.created_at : now,
        updated_by: me,
        updated_at: now,
      }
      if (!mayTouch(saved)) throw notAllowed()
      db.mail_vorlagen = isNew ? [...db.mail_vorlagen, saved] : db.mail_vorlagen.map((x) => (x.id === saved.id ? saved : x))
      save()
      return clone(saved)
    },
    async templateDelete(id) {
      if (asGuest) throw notAllowed()
      const admin = db.team_members.some((t) => t.email === me && t.active && t.role === 'admin')
      const old = db.mail_vorlagen.find((x) => x.id === id)
      if (!old || !(old.gemeinsam ? admin : old.owner === me)) throw notAllowed()
      db.mail_vorlagen = db.mail_vorlagen.filter((x) => x.id !== id)
      save()
    },

    // ---------- Seite „beQ intern“ wie 48_intern.sql ----------
    // Lesen alle im Team, Gäste nie. Schreiben, hochladen und löschen nur Super-Admins (52). Dateien haben
    // keinen Inhalt, Vorschaubilder liegen als data:-Adresse in intern_dateien.
    async internList() {
      if (asGuest) return []
      return clone(db.intern_eintraege)
    },
    async internSave(row, isNew) {
      if (asGuest || !isSuperAdmin()) throw notAllowed()
      const old = isNew ? null : db.intern_eintraege.find((x) => x.id === row.id)
      if (!isNew && !old) throw notAllowed()
      if (isNew && db.intern_eintraege.some((x) => x.id === row.id)) throw dbError('23505', 'duplicate')
      const saved = internEntryCheck(row, old, me)
      db.intern_eintraege = isNew ? [...db.intern_eintraege, saved] : db.intern_eintraege.map((x) => (x.id === saved.id ? saved : x))
      save()
      return clone(saved)
    },
    async internDelete(id) {
      if (asGuest || !isSuperAdmin() || !db.intern_eintraege.some((x) => x.id === id)) throw notAllowed()
      db.intern_eintraege = db.intern_eintraege.filter((x) => x.id !== id)
      save()
    },
    async internUpload(path, blob, contentType) {
      if (asGuest || !isSuperAdmin()) throw notAllowed()
      if (!/^[0-9a-f-]{36}\/([0-9]{1,20}-[^/]+|bild-[0-9]{1,20}\.jpg)$/.test(path)) throw notAllowed()
      if (db.intern_dateien[path]) throw dbError('23505', 'The resource already exists')
      let data = null
      if (/\/bild-/.test(path)) {
        data = await new Promise((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result)
          r.onerror = reject
          r.readAsDataURL(blob)
        })
      }
      db.intern_dateien[path] = { size: blob.size, type: contentType || blob.type || '', data }
      save()
    },
    async internRemoveFiles(paths) {
      if (asGuest || !isSuperAdmin()) throw notAllowed()
      paths.forEach((p) => delete db.intern_dateien[p])
      save()
    },
    async internFileUrl() {
      throw dbError('demo', tr('Im Demo-Modus haben Dateien keinen Inhalt.'))
    },
    async internUrls(paths) {
      if (asGuest) return {}
      return Object.fromEntries(paths.filter((p) => db.intern_dateien[p] && db.intern_dateien[p].data).map((p) => [p, db.intern_dateien[p].data]))
    },

    // Dateien: nur Name, Größe und Datum, ohne Inhalt. Hochladen wird nur im Browser vorgemerkt.
    async listFiles(cardId) {
      if (asGuest && !sharedWithMe(cardId)) return []
      return clone(db.files.filter((f) => f.card_id === cardId).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async uploadFile(path, file) {
      const cardId = path.split('/')[1]
      if (!db.cards.some((c) => c.id === cardId) || (asGuest && !sharedWithMe(cardId))) throw notAllowed()
      db.files.push({ card_id: cardId, path, size: file.size, created_at: new Date().toISOString() })
      save()
    },
    async fileUrl() {
      throw dbError('demo', tr('Im Demo-Modus haben Dateien keinen Inhalt.'))
    },
    // Im Demo-Modus ein kleines Platzhalter-PDF, damit sich „Per Mail senden“ ausprobieren lässt
    async downloadFile(path) {
      if (!db.files.some((f) => f.path === path)) throw notAllowed()
      return new Blob(['%PDF-1.4\n% Demo\n'], { type: 'application/pdf' })
    },
    async removeFile(path) {
      if (asGuest) throw notAllowed()
      db.files = db.files.filter((f) => f.path !== path)
      save()
    },
    async logFile(cardId, name) {
      if (asGuest && !sharedWithMe(cardId)) throw notAllowed()
      db.card_events.push({ id: crypto.randomUUID(), card_id: cardId, at: new Date().toISOString(), actor: me, kind: 'datei', detail: name })
      save()
    },

    // Postfach verbinden: Google gibt es in der Demo nicht. Die Demo legt ein erfundenes
    // Postfach an und springt zurück wie nach der Zustimmung bei Google.
    // Fremdes Konto bestätigen (95_postfach_bestaetigen.sql). Im Demo: Kennung „demo-ok“ klappt, alles andere
    // gilt als von einer anderen Person gestartet
    async confirmMailbox(id) {
      if (id !== 'demo-ok') return { ok: false, grund: 'andere-person', adresse: 'sekretariat@example.com' }
      return { ok: true, adresse: 'sekretariat@example.com', mail: true, kalender: true }
    },
    async connectMailbox(opts = {}) {
      if (asGuest) throw dbError('meldung', tr('Postfächer verbinden dürfen nur Teammitglieder.'))
      // „Gemini-Transkripte lesen“ (50_meeting_transkript.sql): Recht dazu wie nach der Zustimmung bei Google
      if (opts.gemini) {
        const box = db.mailboxes.find((b) => b.address === opts.address && b.owner === me && b.status === 'aktiv')
        if (!box) throw dbError('meldung', tr('Das geht nur an deinem eigenen Postfach.'))
        db.postfach_rechte_demo = [...db.postfach_rechte_demo.filter((a) => a !== box.address), box.address]
        save()
        return `${location.pathname}${location.search}#/einstellungen?postfach=ok&adresse=${encodeURIComponent(box.address)}&gemini=1`
      }
      const taken = new Set(db.mailboxes.filter((b) => b.status !== 'getrennt').map((b) => b.address))
      let n = 2
      while (taken.has(`postfach${n}@example.com`)) n++
      const address = `postfach${n}@example.com`
      const now = new Date().toISOString()
      const old = db.mailboxes.find((b) => b.address === address)
      const row = { id: old ? old.id : crypto.randomUUID(), address, owner: me, provider: 'google', sync_mail: true, sync_calendar: true, status: 'aktiv', last_sync_at: null, last_error: null, created_at: old ? old.created_at : now, updated_at: now }
      db.mailboxes = [...db.mailboxes.filter((b) => b.address !== address), row]
      save()
      return `${location.pathname}${location.search}#/einstellungen?postfach=ok&adresse=${encodeURIComponent(address)}&mail=1&kalender=1`
    },
    // Gemeinsames Postfach wie postfach_zugriff_setzen() und tg_mailboxes_zugriff() (58_postfach_geteilt.sql)
    async setMailboxAccess(id, emails) {
      const box = find('mailboxes', id)
      if (!box || asGuest || !canManageMailbox(box)) throw dbError('42501', tr('Den Zugriff auf dieses Postfach ändern nur die Person, die es verbunden hat, und der Super-Admin.'))
      const list = [...new Set((emails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))].filter((e) => e !== box.owner)
      if (list.length > 20) throw dbError('23514', tr('Höchstens 20 Personen je Postfach.'))
      const old = box.zugriff || []
      for (const e of list) {
        if (old.includes(e)) continue
        if (!db.team_members.some((t) => t.email === e && t.active && t.role !== 'gast')) throw dbError('23514', tr('Zugriff auf ein Postfach bekommen nur Teammitglieder.'))
      }
      db.mailboxes = db.mailboxes.map((b) => (b.id === id ? { ...b, zugriff: list, updated_at: new Date().toISOString() } : b))
      save()
      return list
    },
    async disconnectMailbox(id, deleteData) {
      const box = find('mailboxes', id)
      if (!box || asGuest || !canManageMailbox(box)) throw notAllowed()
      db.mailboxes = db.mailboxes.map((b) => (b.id === id ? { ...b, status: 'getrennt', last_error: null, updated_at: new Date().toISOString() } : b))
      if (deleteData) {
        const mails = new Set(db.emails.filter((m) => m.mailbox.toLowerCase() === box.address).map((m) => m.id))
        const events = new Set(db.events.filter((e) => e.calendar_id.toLowerCase() === box.address).map((e) => e.id))
        db.emails = db.emails.filter((m) => !mails.has(m.id))
        db.email_persons = db.email_persons.filter((x) => !mails.has(x.email_id))
        db.events = db.events.filter((e) => !events.has(e.id))
        db.event_persons = db.event_persons.filter((x) => !events.has(x.event_id))
      }
      save()
    },

    // Postfach in der Demo: Senden legt eine Mail an, Löschen entfernt sie, Anhänge haben keinen Inhalt
    // Erfundene Signatur für den Demo-Modus
    async mailSignature(von) {
      const self = db.team_members.find((t) => t.email === me)
      return { vorhanden: true, text: `Viele Grüße\n${self ? self.name : ''}\nbeQ GmbH (Demo)\n${von}` }
    },
    async mailAction(action, payload) {
      if (asGuest) throw notAllowed()
      if (action === 'senden') {
        // eigene und gemeinsame mit Zugriff (58_postfach_geteilt.sql)
        const box = db.mailboxes.find((b) => b.address === payload.von && (b.owner === me || (b.zugriff || []).includes(me)) && b.status === 'aktiv')
        if (!box) throw dbError('meldung', tr('Senden geht nur aus deinen eigenen Postfächern.'))
        const to = [].concat(payload.an || []).map((a) => String(a).trim().toLowerCase()).filter(Boolean)
        if (!to.length) throw dbError('meldung', tr('Bitte mindestens eine Adresse eintragen.'))
        const orig = payload.antwort_auf ? db.emails.find((m) => m.id === payload.antwort_auf) : null
        const self = db.team_members.find((t) => t.email === me)
        const id = crypto.randomUUID()
        const now = new Date().toISOString()
        const files = (payload.dateien || []).map((f, i) => ({ name: f.name, mime: f.mime, size: Math.floor((f.data || '').length * 0.75), part: String(i + 1) }))
        const sig = payload.signatur ? (await this.mailSignature(payload.von)).text : ''
        const body = [String(payload.text || '').replace(/\s+$/, ''), sig, String(payload.zitat || '').trim()].filter(Boolean).join('\n\n')
        db.emails.push({
          id, message_id: `<demo-${id}@example.com>`, thread_id: orig ? orig.thread_id : id, mailbox: box.address, provider_id: 'demo-' + id,
          direction: 'out', from_email: box.address, from_name: self ? self.name : box.address, to_emails: to,
          cc_emails: [].concat(payload.cc || []).map((a) => String(a).trim().toLowerCase()).filter(Boolean),
          subject: payload.betreff || '', sent_at: now, body, attachments: files.map((f) => f.name),
          attachment_list: files, snippet: body.slice(0, 140), labels: ['SENT'], mailboxes: [box.address], ungelesen: [], created_at: now,
        })
        const sent = db.emails[db.emails.length - 1]
        for (const addr of [...to, ...sent.cc_emails]) {
          const person = db.persons.find((p) => (p.emails || []).map((e) => e.toLowerCase()).includes(addr))
          if (person && !db.email_persons.some((x) => x.email_id === id && x.person_id === person.id)) {
            db.email_persons.push({ id: crypto.randomUUID(), email_id: id, person_id: person.id })
          }
        }
        // Verlauf der offenen Deals des Kontakts (76_mail_verlauf.sql)
        db.card_events.push(...mailHistoryEvents(db, sent))
        // Mail-Verfolgung: Spur ohne Ereignisse, Links aus dem eigenen Text (wie google-mail)
        if (payload.verfolgen === true) {
          const links = [...new Set(String(payload.text || '').match(/\bhttps?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'»“]/gi) || [])]
          db.mail_spuren.push({ id: crypto.randomUUID(), absender: me, mailbox: box.address, provider_id: 'demo-' + id, links, gesendet_at: now, ereignisse: [] })
        }
        save()
        return { ok: true, id, ...(payload.verfolgen === true ? { verfolgt: true } : {}) }
      }
      // Gelesen oder ungelesen wie google-mail: in jedem Postfach der Mail, das ich nutze
      if (action === 'gelesen') {
        const mail = db.emails.find((m) => m.id === payload.email_id)
        if (!mail) throw dbError('meldung', tr('Diese Mail gibt es nicht mehr.'))
        const usable = (b) => {
          const x = db.mailboxes.find((y) => y.address === b && y.status === 'aktiv')
          return !!x && (x.owner === me || (x.zugriff || []).includes(me))
        }
        const boxes = [...new Set([mail.mailbox, ...(mail.mailboxes || [])])].filter(usable)
        if (!boxes.length) throw dbError('meldung', tr('Das geht nur in deinen eigenen Postfächern.'))
        const before = mail.ungelesen || []
        mail.ungelesen = payload.gelesen === false ? [...new Set([...before, ...boxes])] : before.filter((b) => !boxes.includes(b))
        save()
        return { ok: true, ungelesen: mail.ungelesen }
      }
      if (action === 'loeschen') {
        const mail = db.emails.find((m) => m.id === payload.email_id)
        if (!mail) return { ok: true }
        const box = db.mailboxes.find((b) => b.address === mail.mailbox && b.status === 'aktiv')
        if (!box || box.owner !== me) throw dbError('meldung', tr('Löschen geht nur in deinen eigenen Postfächern.'))
        db.emails = db.emails.filter((m) => m.id !== mail.id)
        db.email_persons = db.email_persons.filter((x) => x.email_id !== mail.id)
        save()
        return { ok: true }
      }
      throw dbError('meldung', tr('Unbekannte Aktion.'))
    },
    async mailAttachmentLink() {
      throw dbError('demo', tr('Im Demo-Modus haben Anhänge keinen Inhalt.'))
    },
    // CloudTalk wie der Dienst „cloudtalk“ und 64_cloudtalk.sql. Im Demo-Modus hat jedes Teammitglied
    // ein Konto, und CloudTalk „meldet“ den Anruf gleich nach dem Start als erreicht (2 Minuten).
    async cloudtalk(action, p = {}) {
      if (asGuest) throw notAllowed()
      const name = (db.team_members.find((x) => x.email === me) || {}).name || me
      if (action === 'status') return { eingerichtet: true, konto: { name, online: true, status: 'online', nummer: '+493099000000' } }
      if (action !== 'anrufen') throw dbError('meldung', tr('Unbekannte Aktion.'))
      const nummer = phoneE164(p.nummer)
      if (!nummer) throw dbError('meldung', tr('Diese Nummer lässt sich nicht wählen. Bitte die Nummer prüfen.'))
      const end = new Date()
      const anruf = {
        quelle: 'cloudtalk', call_id: 'demo-' + uid(), richtung: 'aus', nummer, start: new Date(end.getTime() - 130000).toISOString(),
        ende: end.toISOString(), dauer_s: 130, gespraech_s: 118, warte_s: 12, verpasst: false, agent: me, agent_name: name,
      }
      const person = personForNumber(db, nummer)
      if (person) {
        db.aktivitaeten = [...db.aktivitaeten, callActivityRow(db, anruf, person.id, me)]
        closeCallbacks(db, person.id, anruf, me)
      } else {
        db.anrufe_ohne_kontakt.push({
          id: uid(), call_id: anruf.call_id, nummer, richtung: 'aus', start_at: anruf.start, agent: me, anruf,
          status: 'offen', aktivitaet_id: null, erledigt_von: null, erledigt_at: null, created_at: anruf.start, updated_at: anruf.start,
        })
      }
      save()
      return { ok: true, nummer }
    },
    // Kosten pro Lead wie 67_werbekosten.sql und der Dienst „meta-kosten“: Admins, lesen auch mit
    // Sales-Einblick (72_sales_einblick.sql), dann die Leads ohne Deal wie lead_trichter()
    async adCosts() {
      const self = db.team_members.find((t) => t.email === me && t.active)
      const insight = !!self && self.role === 'mitglied' && !!self.sales_einblick
      if (asGuest || (!isAdmin() && !insight)) return null
      const st = db.meta_abruf || {}
      const days = (db.werbekosten || []).map((r) => r.datum).sort()
      return clone({
        stand: { ...st, erster_tag: days[0] || null, letzter_tag: days[days.length - 1] || null },
        kosten: db.werbekosten || [],
        anzeigen: db.werbekosten_anzeigen || [],
        quellen: isAdmin() ? (db.lead_quellen || []).filter((q) => db.cards.some((c) => c.id === q.card_id)) : leadFunnelRows(db),
      })
    },
    async fetchAdCosts(tage) {
      if (asGuest || !isAdmin()) throw dbError('42501', tr('Werbekosten abrufen dürfen nur Admins.'))
      const n = Math.min(90, Math.max(1, Math.round(Number(tage) || 7)))
      const rows = demoAdCostRows(n)
      const von = rows.length ? rows[rows.length - 1].datum : todayStr()
      db.werbekosten = [...(db.werbekosten || []).filter((r) => r.datum < von), ...rows]
      db.werbekosten_anzeigen = [...(db.werbekosten_anzeigen || []).filter((r) => r.datum < von), ...demoAdRows(rows)]
      db.meta_abruf = { zuletzt_at: new Date().toISOString(), ok: true, fehler: null, von, bis: todayStr(), zeilen: rows.length }
      save()
      return { ok: true, zeilen: rows.length, von, bis: todayStr() }
    },
    // Website-Zahlen wie 92_website.sql: alle im Team, Gäste nichts. Mit ?webfehler meldet „Info“ einen Fehler.
    async websiteData() {
      if (asGuest) return null
      const stand = clone(db.website_stand || [])
      if (new URLSearchParams(location.search).has('webfehler')) stand.push({ quelle: 'Search Console', status: 'FEHLER: Zugriff verweigert (Probe)', fehler: true, aktualisiert_at: new Date().toISOString() })
      return clone({ stand, wix: db.website_wix || [], tage: db.website_tage || [], suchbegriffe: db.website_suchbegriffe || [] })
    },
    async fetchWebsite() {
      if (asGuest || !isAdmin()) throw dbError('42501', tr('Website-Zahlen abrufen dürfen nur Admins.'))
      seedWebsite(db)
      save()
      return { ok: true, wix: (db.website_wix || []).length, tage: (db.website_tage || []).length }
    },
    async unknownCalls() {
      if (asGuest) return []
      return clone((db.anrufe_ohne_kontakt || []).filter((r) => r.status === 'offen' && (!r.agent || r.agent === me || isAdmin())).sort((a, b) => String(b.start_at).localeCompare(String(a.start_at))))
    },
    async assignUnknownCall(id, personId, remember) {
      if (asGuest) throw notAllowed()
      const row = (db.anrufe_ohne_kontakt || []).find((r) => r.id === id && r.status === 'offen' && (!r.agent || r.agent === me || isAdmin()))
      if (!row) throw dbError('P0002', tr('Diesen Anruf gibt es nicht mehr oder er ist schon zugeordnet.'))
      const person = db.persons.find((x) => x.id === personId)
      if (!person) throw dbError('P0002', tr('Diesen Kontakt gibt es nicht mehr.'))
      let act = db.aktivitaeten.find((a) => a.external_id === 'cloudtalk:' + row.call_id)
      if (!act) {
        act = callActivityRow(db, row.anruf, person.id, row.agent)
        db.aktivitaeten = [...db.aktivitaeten, act]
        closeCallbacks(db, person.id, row.anruf, row.agent)
      }
      if (remember && row.nummer && !(person.phones || []).some((x) => phoneE164(x) === row.nummer)) {
        db.persons = db.persons.map((x) => (x.id === person.id ? { ...x, phones: [...(x.phones || []), row.nummer], updated_at: new Date().toISOString() } : x))
      }
      Object.assign(row, { status: 'zugeordnet', aktivitaet_id: act.id, erledigt_von: me, erledigt_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      save()
      return act.id
    },
    async ignoreUnknownCall(id) {
      if (asGuest) throw notAllowed()
      const row = (db.anrufe_ohne_kontakt || []).find((r) => r.id === id && r.status === 'offen' && (!r.agent || r.agent === me || isAdmin()))
      if (!row) throw dbError('P0002', tr('Diesen Anruf gibt es nicht mehr oder er ist schon zugeordnet.'))
      Object.assign(row, { status: 'ignoriert', erledigt_von: me, erledigt_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      save()
    },
    // Termine bearbeiten wie 62_termin_bearbeiten.sql und der Dienst „google-kalender“: schreiben in
    // eigenen und gemeinsamen Kalendern, weitere Kalender nur mit Schreibrecht und eingeschaltet
    async writableCalendars() {
      if (asGuest) return []
      const out = []
      db.mailboxes
        .filter((b) => b.status === 'aktiv' && (b.owner === me || (b.zugriff || []).includes(me)))
        .forEach((b) => {
          if (b.sync_calendar !== false) {
            const t = db.team_members.find((x) => x.email === b.address)
            out.push({ calendar_id: b.address, name: t ? t.name : b.address, postfach: b.address, google_id: 'primary' })
          }
          ;(db.postfach_kalender || [])
            .filter((k) => k.mailbox_id === b.id && k.aktiv && !k.primaer && ['owner', 'writer'].includes(k.zugriff))
            .forEach((k) => out.push({ calendar_id: b.address + '#' + k.google_id, name: k.name, postfach: b.address, google_id: k.google_id }))
        })
      return clone(out)
    },
    async calendarAction(action, p) {
      if (asGuest) throw notAllowed()
      const cal = (await this.writableCalendars()).find((c) => c.calendar_id === p.kalender)
      if (!cal) throw dbError('meldung', tr('In diesem Kalender kannst du keine Termine ändern. Das geht in deinen eigenen und in gemeinsamen Kalendern.'))
      const own = [cal.postfach, String(cal.google_id).toLowerCase()]
      const fail = (text) => dbError('meldung', tr(text))
      const now = new Date().toISOString()
      const times = (t) => {
        if (t.ganztaegig) {
          if (!t.start || !t.ende || t.ende < t.start) throw fail('Das Ende liegt vor dem Beginn. Bitte prüfen.')
          const end = new Date(t.ende + 'T00:00:00')
          end.setDate(end.getDate() + 1)
          return { all_day: true, start_at: new Date(t.start + 'T00:00:00').toISOString(), end_at: end.toISOString() }
        }
        const s = Date.parse(t.start)
        const e = Date.parse(t.ende)
        if (!(e > s)) throw fail('Das Ende muss nach dem Beginn liegen. Bitte prüfen.')
        return { all_day: false, start_at: new Date(s).toISOString(), end_at: new Date(e).toISOString() }
      }
      const guestsOf = (list, before) => {
        const clean = [...new Set((list || []).map((a) => String(a).trim().toLowerCase()).filter(Boolean))].filter((a) => !own.includes(a))
        const bad = clean.find((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
        if (bad) throw dbError('meldung', tr('Die Adresse „{bad}“ stimmt nicht. Bitte prüfen.', { bad }))
        const old = (before && before.details && before.details.gaeste) || []
        const keep = (email, extra) => old.find((g) => g.email === email) || { email, name: null, status: 'needsAction', organisator: false, optional: false, ...extra }
        if (!clean.length) return { attendees: [], details: { ...((before && before.details) || {}), gaeste: [] } }
        return {
          attendees: [cal.postfach, ...clean],
          details: { ...((before && before.details) || {}), gaeste: [keep(cal.postfach, { status: 'accepted', organisator: true }), ...clean.map((a) => keep(a))] },
        }
      }
      const linkPersons = (ev) => {
        db.event_persons = db.event_persons.filter((x) => x.event_id !== ev.id)
        ;(ev.attendees || []).forEach((mail) => {
          const person = db.persons.find((x) => (x.emails || []).map((e) => e.toLowerCase()).includes(mail))
          if (person) db.event_persons.push({ id: crypto.randomUUID(), event_id: ev.id, person_id: person.id })
        })
      }
      const apply = (ev, t) => {
        const next = { ...ev, updated_at: now }
        if ('titel' in t) next.title = String(t.titel || '').trim()
        if ('ort' in t) next.location = String(t.ort || '').trim() || null
        if ('beschreibung' in t) next.description = String(t.beschreibung || '') || null
        if ('start' in t) Object.assign(next, times(t))
        if ('gaeste' in t) Object.assign(next, guestsOf(t.gaeste, ev))
        if (t.meet === true && !next.meet_url) next.meet_url = 'https://meet.google.com/demo-' + Math.random().toString(36).slice(2, 6) + '-xyz'
        if (t.meet === false) next.meet_url = null
        if (!next.title) throw fail('Bitte einen Titel eintragen.')
        return next
      }
      const seriesOf = (ev) => (ev.details && ev.details.serie ? String(ev.event_id).replace(/_[^_]*$/, '') : null)
      const inSeries = (base) => db.events.filter((e) => e.calendar_id === cal.calendar_id && String(e.event_id).startsWith(base + '_'))
      const sample = db.events.find((e) => e.calendar_id === cal.calendar_id)
      const owner = db.team_members.find((x) => x.email === cal.postfach)
      const calName = sample ? sample.calendar_name : cal.google_id === 'primary' ? cal.name : `${cal.name} (${owner ? owner.name : cal.postfach})`
      const calColor = sample ? sample.calendar_color : '#37BA98'
      const ev = p.event_id ? db.events.find((e) => e.calendar_id === cal.calendar_id && e.event_id === p.event_id) : null
      const organizerOnly = (what) => {
        if (ev && ev.organizer && !own.includes(ev.organizer)) throw dbError('meldung', tr('Diesen Termin hat {who} angelegt. {what} kann ihn nur diese Person. Du kannst zusagen oder absagen.', { who: ev.organizer, what: tr(what) }))
      }

      if (action === 'anlegen') {
        const t = p.termin || {}
        // Termin am Deal (79_termin_am_deal.sql): Deal muss sichtbar sein, keine Wiederholung
        const dealCard = p.karte ? db.cards.find((c) => c.id === p.karte) : null
        if (p.karte && (!dealCard || dealCard.archived || hiddenForMe(db, me).cards.has(p.karte))) throw fail('Diesen Deal gibt es nicht mehr.')
        if (dealCard && t.wiederholung) throw fail('Ein Termin am Deal lässt sich nicht wiederholen. Bitte ohne Wiederholung anlegen.')
        const base = 'crm' + crypto.randomUUID().replace(/-/g, '').slice(0, 12)
        const first = apply({ id: crypto.randomUUID(), calendar_id: cal.calendar_id, calendar_name: calName, calendar_color: calColor, event_id: base, ical_uid: base + '@example.com', title: '', location: null, meet_url: null, html_link: 'https://calendar.google.com/calendar/', organizer: cal.postfach, attendees: [], description: null, status: 'confirmed', details: { gaeste: [], serie: false }, created_at: now, updated_at: now }, { titel: t.titel, ort: t.ort, beschreibung: t.beschreibung, ganztaegig: !!t.ganztaegig, start: t.start, ende: t.ende, gaeste: t.gaeste || [], meet: t.meet === true })
        const rows = []
        if (t.wiederholung) {
          const step = { DAILY: (d) => d.setDate(d.getDate() + 1), WEEKDAYS: (d) => { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) }, WEEKLY: (d) => d.setDate(d.getDate() + 7), MONTHLY: (d) => d.setMonth(d.getMonth() + 1), YEARLY: (d) => d.setFullYear(d.getFullYear() + 1) }[t.wiederholung]
          if (!step) throw fail('Diese Wiederholung gibt es nicht.')
          const length = Date.parse(first.end_at) - Date.parse(first.start_at)
          const d = new Date(first.start_at)
          const until = Date.now() + 365 * 86400000
          for (let i = 0; i < 60 && d.getTime() < until; i++, step(d)) {
            rows.push({ ...first, id: crypto.randomUUID(), event_id: base + '_' + i, start_at: d.toISOString(), end_at: new Date(d.getTime() + length).toISOString(), details: { ...first.details, serie: true } })
          }
        } else rows.push(first)
        rows.forEach((r) => {
          db.events.push(r)
          linkPersons(r)
        })
        let aktivitaet
        if (dealCard) {
          // Wie kalender_termin_am_deal(): Aktivität „Termin“ am Deal, Kennung wie termin_kennung()
          const start = new Date(first.start_at)
          const pad = (n) => String(n).padStart(2, '0')
          const made = await this.insert('aktivitaeten', {
            card_id: dealCard.id,
            art: 'termin',
            titel: first.title.slice(0, 200) || null,
            faellig: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
            uhrzeit: first.all_day ? null : `${pad(start.getHours())}:${pad(start.getMinutes())}:00`,
            zustaendig: me,
          })
          const row = db.aktivitaeten.find((x) => x.id === made.id)
          if (row) row.termin_uid = first.ical_uid
          aktivitaet = made.id
        }
        save()
        return { ok: true, kalender: cal.calendar_id, event_id: rows[0].event_id, termine: [], ...(dealCard ? { aktivitaet } : {}) }
      }
      if (action === 'aendern') {
        if (!ev) throw fail('Diesen Termin gibt es bei Google nicht mehr.')
        organizerOnly('Ändern')
        const t = p.termin || {}
        const base = p.serie === 'alle' ? seriesOf(ev) : null
        if (base) {
          const list = inSeries(base)
          let delta = 0
          let length = null
          if ('start' in t) {
            const moved = times(t)
            if (moved.all_day !== !!ev.all_day) throw fail('Ganztägig umstellen geht bei einer Serie nur für einen einzelnen Termin. Für die ganze Serie bitte in Google Kalender.')
            delta = Date.parse(moved.start_at) - Date.parse(ev.start_at)
            length = Date.parse(moved.end_at) - Date.parse(moved.start_at)
          }
          const rest = { ...t }
          delete rest.start
          delete rest.ende
          delete rest.ganztaegig
          db.events = db.events.map((e) => {
            if (!list.includes(e)) return e
            const next = apply(e, rest)
            if (length !== null) {
              const s = Date.parse(e.start_at) + delta
              next.start_at = new Date(s).toISOString()
              next.end_at = new Date(s + length).toISOString()
            }
            return next
          })
          db.events.filter((e) => String(e.event_id).startsWith(base + '_')).forEach(linkPersons)
        } else {
          const next = apply(ev, t)
          db.events = db.events.map((e) => (e === ev ? next : e))
          linkPersons(next)
        }
        save()
        return { ok: true, kalender: cal.calendar_id, event_id: ev.event_id, termine: [] }
      }
      if (action === 'loeschen') {
        if (!ev) return { ok: true, kalender: cal.calendar_id, event_id: p.event_id, termine: [] }
        organizerOnly('Löschen')
        const base = p.serie === 'alle' ? seriesOf(ev) : null
        const gone = new Set((base ? inSeries(base) : [ev]).map((e) => e.id))
        db.events = db.events.filter((e) => !gone.has(e.id))
        db.event_persons = db.event_persons.filter((x) => !gone.has(x.event_id))
        save()
        return { ok: true, kalender: cal.calendar_id, event_id: ev.event_id, termine: [] }
      }
      if (action === 'einladen') {
        if (!ev) throw fail('Diesen Termin gibt es bei Google nicht mehr.')
        const mine = !ev.organizer || own.includes(ev.organizer)
        if (!mine && ev.details && ev.details.gaeste_einladen === false) throw dbError('meldung', tr('Bei diesem Termin dürfen Gäste niemanden einladen. Bitte {who} fragen.', { who: ev.organizer }))
        const wanted = [...new Set((p.gaeste || []).map((a) => String(a).trim().toLowerCase()).filter(Boolean))].filter((a) => !own.includes(a))
        const bad = wanted.find((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
        if (bad) throw dbError('meldung', tr('Die Adresse „{bad}“ stimmt nicht. Bitte prüfen.', { bad }))
        if (!wanted.length) throw fail('Bitte mindestens eine Person einladen.')
        const base = mine && p.serie === 'alle' ? seriesOf(ev) : null
        const list = base ? inSeries(base) : [ev]
        const fresh = wanted.filter((a) => !(ev.attendees || []).includes(a))
        if (!fresh.length) throw fail(wanted.length === 1 ? 'Diese Person ist schon eingeladen.' : 'Diese Personen sind schon eingeladen.')
        db.events = db.events.map((e) => {
          if (!list.includes(e)) return e
          const before = (e.details && e.details.gaeste) || []
          const host = before.length ? [] : [{ email: e.organizer || cal.postfach, name: null, status: 'accepted', organisator: true, optional: false }]
          const attendees = [...new Set([...(e.attendees && e.attendees.length ? e.attendees : [e.organizer || cal.postfach]), ...fresh])]
          const gaeste = [...host, ...before, ...fresh.map((email) => ({ email, name: null, status: 'needsAction', organisator: false, optional: false }))]
          return { ...e, attendees, details: { ...(e.details || {}), gaeste }, updated_at: now }
        })
        db.events.filter((e) => list.some((x) => x.id === e.id)).forEach(linkPersons)
        save()
        return { ok: true, kalender: cal.calendar_id, event_id: ev.event_id, eingeladen: fresh, termine: [] }
      }
      if (action === 'inhaber') {
        // Wie kalender_inhaber_ziel() und kalender_termin_umziehen() (82_termin_inhaber.sql). Google lässt
        // im Demo immer zu. Eine Serie zieht ganz um.
        if (!ev) throw fail('Diesen Termin gibt es bei Google nicht mehr.')
        organizerOnly('Den Inhaber ändern')
        const isMember = (mail) => db.team_members.find((x) => x.email === mail && x.active !== false && x.role !== 'gast')
        let goal = null
        let person = me
        if (p.ziel_kalender) {
          goal = (await this.writableCalendars()).find((c) => c.calendar_id === p.ziel_kalender)
          if (!goal) throw fail('In diesen Kalender kannst du keine Termine verschieben.')
          const box = db.mailboxes.find((b) => b.address === goal.postfach)
          if (box && isMember(box.owner)) person = box.owner
        } else {
          const who = String(p.ziel_person || '').trim().toLowerCase()
          if (!who) throw fail('Bitte wählen, wohin der Termin soll.')
          if (!isMember(who)) throw fail('Diese Person gibt es im Team nicht.')
          person = who
          const box = db.mailboxes.find((b) => b.address === who && b.status === 'aktiv' && b.sync_calendar !== false)
          goal = box ? { calendar_id: box.address, postfach: box.address, google_id: 'primary', name: isMember(who).name } : null
        }
        if (goal && goal.calendar_id === cal.calendar_id) throw fail('Der Termin liegt schon in diesem Kalender.')
        const base = seriesOf(ev)
        const list = base ? inSeries(base) : [ev]
        const uids = new Set(list.map((e) => e.ical_uid + ((String(e.event_id).match(/(_[0-9]{8}(T[0-9]{6}Z?)?)$/) || [])[1] || '')))
        const sampleGoal = goal && db.events.find((e) => e.calendar_id === goal.calendar_id)
        const goalOwner = goal && db.team_members.find((x) => x.email === goal.postfach)
        const goalName = !goal ? null : sampleGoal ? sampleGoal.calendar_name : goal.google_id === 'primary' ? goal.name : `${goal.name} (${goalOwner ? goalOwner.name : goal.postfach})`
        const ids = new Set(list.map((e) => e.id))
        if (goal) {
          const organizer = goal.google_id === 'primary' ? goal.postfach : String(goal.google_id).toLowerCase()
          db.events = db.events.map((e) => (ids.has(e.id) ? { ...e, calendar_id: goal.calendar_id, calendar_name: goalName, calendar_color: sampleGoal ? sampleGoal.calendar_color : e.calendar_color, organizer, updated_at: now } : e))
        } else {
          db.events = db.events.filter((e) => !ids.has(e.id))
          db.event_persons = db.event_persons.filter((x) => !ids.has(x.event_id))
        }
        for (const a of db.aktivitaeten || []) {
          if (!a.termin_uid || !uids.has(a.termin_uid) || a.erledigt_at || a.ergebnis || a.zustaendig === person) continue
          if (a.card_id && person !== me && hiddenForMe(db, person).cards.has(a.card_id)) continue
          await this.update('aktivitaeten', a.id, { zustaendig: person })
        }
        save()
        const memberRow = isMember(person)
        const out = { ok: true, kalender: goal ? goal.calendar_id : null, event_id: ev.event_id, person, name: memberRow ? memberRow.name : person, serie: !!base, termine: [] }
        if (!goal) out.hinweis = 'nicht-im-crm'
        return out
      }
      if (action === 'antworten') {
        const status = { zusagen: 'accepted', absagen: 'declined', vielleicht: 'tentative' }[p.antwort]
        if (!ev || !status) throw fail('Bitte zusagen, absagen oder „vielleicht“ wählen.')
        const gaeste = ((ev.details && ev.details.gaeste) || []).map((g) => (own.includes(g.email) ? { ...g, status } : g))
        if (!gaeste.some((g) => own.includes(g.email))) throw fail('Du bist bei diesem Termin nicht als Gast eingetragen.')
        db.events = db.events.map((e) => (e === ev ? { ...e, details: { ...e.details, gaeste }, updated_at: now } : e))
        save()
        return { ok: true, kalender: cal.calendar_id, event_id: ev.event_id, termine: [] }
      }
      throw fail('Unbekannte Aktion.')
    },
    // Weitere Kalender je Postfach wie 35_weitere_kalender.sql: nur eigene, Hauptkalender fest
    async mailboxCalendars() {
      const own = new Set(db.mailboxes.filter((b) => b.owner === me).map((b) => b.id))
      return clone((db.postfach_kalender || []).filter((k) => own.has(k.mailbox_id)))
    },
    async setMailboxCalendar(id, aktiv) {
      const k = (db.postfach_kalender || []).find((x) => x.id === id)
      const box = k && db.mailboxes.find((b) => b.id === k.mailbox_id)
      if (!k || !box || box.owner !== me || k.primaer) throw notAllowed()
      k.aktiv = !!aktiv
      const calId = box.address + '#' + k.google_id
      db.events = db.events.filter((e) => e.calendar_id !== calId)
      if (aktiv) {
        // Im Demo-Modus bringt ein eingeschalteter Kalender zwei erfundene Termine mit
        const owner = db.team_members.find((t) => t.email === box.owner)
        const name = `${k.name} (${owner ? owner.name : box.address})`
        const day = (n, h) => {
          const d = new Date()
          d.setDate(d.getDate() + n)
          d.setHours(h, 0, 0, 0)
          return d.toISOString()
        }
        ;[[1, 9, 'Teamrunde'], [3, 14, 'Abstimmung Woche']].forEach(([n, h, title]) =>
          db.events.push({ id: crypto.randomUUID(), calendar_id: calId, calendar_name: name, calendar_color: '#27836B', event_id: 'demo-' + crypto.randomUUID(), ical_uid: null, title, start_at: day(n, h), end_at: day(n, h + 1), all_day: false, location: null, meet_url: null, html_link: null, organizer: box.address, attendees: [box.address], description: null, status: 'confirmed', details: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        )
      }
      save()
    },
    async syncNow() {
      const own = db.mailboxes.filter((b) => b.owner === me && b.status === 'aktiv')
      // Abonnierte Kalender: im Demo-Modus holt niemand den Link ab, nur der Stand wird gesetzt
      const abos = (db.kalender_abos || []).filter((a) => a.owner === me && a.aktiv)
      abos.forEach((a) => Object.assign(a, { last_sync_at: new Date().toISOString(), last_error: null, termine: db.events.filter((e) => e.calendar_id === 'abo:' + a.id).length }))
      save()
      return {
        ok: true,
        postfaecher: own.length,
        ergebnis: own.map((b) => ({ adresse: b.address, termine: 0, mails: 0, mails_fertig: true, fehler: null })),
        abos: abos.map((a) => ({ abo: a.id, termine: a.termine, fehler: null })),
      }
    },
    // Abonnierte Kalender (39_kalender_abos.sql), im Demo-Modus ohne Abholen
    async calendarSubAdd(name, url) {
      if (asGuest) throw notAllowed()
      const link = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://')
      if (!/^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/i.test(link)) throw dbError('22023', 'Das ist kein gültiger Kalender-Link. Er beginnt mit https:// oder webcal://.')
      if (!String(name || '').trim()) throw dbError('22023', 'Bitte einen Namen angeben.')
      db.kalender_abos = db.kalender_abos || []
      const row = { id: uid(), owner: me, name: String(name).trim().slice(0, 80), aktiv: true, last_sync_at: null, last_error: null, termine: null, created_at: new Date().toISOString() }
      db.kalender_abos.push(row)
      save()
      return row.id
    },
    async calendarSubChange(id, patch) {
      const a = (db.kalender_abos || []).find((x) => x.id === id && x.owner === me)
      if (!a) throw notAllowed()
      if (patch.name) a.name = String(patch.name).trim().slice(0, 80)
      if (patch.aktiv !== undefined && patch.aktiv !== null) a.aktiv = !!patch.aktiv
      if (a.aktiv === false) db.events = db.events.filter((e) => e.calendar_id !== 'abo:' + id)
      save()
    },
    async calendarSubRemove(id) {
      if (!(db.kalender_abos || []).some((x) => x.id === id && x.owner === me)) throw notAllowed()
      db.kalender_abos = db.kalender_abos.filter((x) => x.id !== id)
      db.events = db.events.filter((e) => e.calendar_id !== 'abo:' + id)
      save()
    },

    // Gibt es zu dieser Aufgabe einen Deal, und wem gehört er? (ohne Werte)
    async cardDealOwner(cardId) {
      if (asGuest) return null
      const d = db.deals.find((x) => x.card_id === cardId)
      return d ? d.owner : null
    },

    // Letzte Zuweisung je Karte (für „Von dir vergeben“, seit wann)
    async handovers() {
      return clone(lastHandovers(asGuest ? guestView(db, me) : db))
    },
    // Freigaben einer Karte (nach automatischem Teilen neu laden)
    async cardShares(cardId) {
      const source = asGuest ? guestView(db, me) : db
      return clone(source.card_shares.filter((s) => s.card_id === cardId))
    },

    // Beispieldaten neu erzeugen
    reset() {
      local.remove(KEY)
      local.remove(CLAUDE_KEY)
      db = loadDb()
    },
  }
}

// Bild im Demo-Modus auf höchstens 640 Pixel verkleinern (als data-URL im Browser gespeichert)
async function demoPreview(file) {
  try {
    const url = URL.createObjectURL(file)
    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const k = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(url)
    return canvas.toDataURL('image/jpeg', 0.8)
  } catch {
    return null
  }
}
