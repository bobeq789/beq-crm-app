// Zentraler Zustand der App: Daten, Anmeldung mit zweitem Faktor, Rolle, Meldungen, Dialoge, Farbschema.
// Änderungen erscheinen sofort und werden im Hintergrund gespeichert.
// Geht das Speichern schief, kommt eine Meldung und die Daten werden neu geladen.
import { useState, useEffect } from './lib/preact.js'
import { SETTINGS } from './settings.js'
import { setLang, t } from './i18n.js'
import { uid, local, todayStr, addDays, fmtDate, firstName, initials, norm, safeFileName } from './lib/util.js'
import { prepareInsert, prepareUpdate, afterInsert, afterUpdate, cascadeDelete, emptyDb, recalcDeal, isClosedDeal, activityAreaSuggestion, touchCard, callCardFor, setGiverCheck, TABLES, OPTIONAL_TABLES } from './data/rules.js'
import { parseGeminiMail, sameTitle, isGeminiMail } from './lib/gemini.js'
import { firefliesId, isFirefliesMail, firefliesTitle } from './lib/fireflies.js'
import { similarDeals } from './lib/dupes.js'
import { hm } from './lib/zeiten.js'
import { templateValues, sortTemplates } from './lib/templates.js'
import { createDemoApi } from './data/demo.js'
import { createSupabaseApi } from './data/supabase.js'
import { APP_VERSION } from './version.js'
import { loadCache, saveCache, clearCache, slimDb } from './data/cache.js'

const config = window.CRM_CONFIG || {}
const params = new URLSearchParams(location.search)
export const isDemo = !config.supabaseUrl || params.has('demo')
const demoAsGuest = isDemo && params.has('gast')
// ?demo&als=jonas: Demo als anderes Teammitglied, zum Beispiel um private Meetings zu prüfen
const demoAsMember = isDemo ? params.get('als') : null

let api = null
const listeners = new Set()
// Für js/chat.js, das den Chat getrennt vom Rest lädt
export const getApi = () => api

export const state = {
  // loading, login, set-password, not-member, mfa-enroll, mfa-verify, claude, ready, error
  auth: 'loading',
  // Schritt des Starts, solange auth 'loading' ist (sitzung, rolle, faktor, daten), errorlog.js misst
  bootPhase: 'sitzung',
  // Claude-Zugang (E1): Kennung der Anfrage von Claude, solange die Freigabe-Seite offen ist
  claudeRequest: null,
  authMessage: null,
  sessionEmail: null,
  me: null,
  role: null,
  adminName: null,
  mfaFactorId: null,
  db: emptyDb(),
  // Datensätze, deren lange Texte schon geladen sind
  full: { meetings: new Set(), emails: new Set() },
  // Marken je Karte: { is_new, mentioned, last_change } (aus dem Verlauf)
  flags: new Map(),
  // Letzte Zuweisung je Karte: card_id → { actor, at, assignee } (für „Von dir vergeben“, seit wann)
  handovers: new Map(),
  // Deals, die mir seit meinem letzten Blick gegeben wurden (43_team_kachel.sql)
  given: new Map(),
  // Angeheftete Deals der angemeldeten Person (47_angeheftet.sql): card_id -> { card_id, created_at }
  pins: new Map(),
  // Zählt hoch, wenn neue Verlaufseinträge ohne Kartenänderung dazukommen (zum Beispiel Dateien)
  historyTick: 0,
  // zählt hoch, wenn Dateien an einem Deal dazukommen oder wegfallen (Dateien und Angebote laden neu)
  filesTick: 0,
  // Follow-up (20_follow_up.sql), nur eigene Postfächer: „Antwort da“ je Aufgabe, neue Mails im
  // Posteingang, „Ohne Antwort“ (erst beim Öffnen des Reiters geladen), letzter Blick ins
  // Postfach vor diesem Öffnen (zum Hervorheben neuer Mails), Postfach gerade offen
  followUp: { answers: [], newMail: [], noReply: null, postfachPrev: null, postfachOpen: false },
  // Offene Meldungen der Systemwache (91_systemwache.sql), nur für Admins
  systemNotices: [],
  // Mail-Verfolgung (27_mail_spur.sql): je eigener verfolgter Mail die Zahlen, Schlüssel Postfach|Gmail-Kennung
  spuren: new Map(),
  // Persönliche Einstellungen auf allen Geräten (21_nutzer_einstellungen.sql): terminlink,
  // terminsatz, terminlinks je Postfach, kacheln (Anordnung der Übersicht)
  prefs: {},
  // Weitere Kalender je Postfach (35_weitere_kalender.sql), geladen in den Einstellungen
  mailboxCalendars: [],
  // Kalender, in denen ich Termine anlegen und ändern darf (62_termin_bearbeiten.sql,
  // kalender_schreibbar()): { calendar_id, name, postfach, google_id }, geladen mit reload()
  writableCalendars: [],
  // CloudTalk (64_cloudtalk.sql, Dienst „cloudtalk“): { eingerichtet, konto } oder null (noch nicht
  // gefragt). unknownCalls: Anrufe ohne Kontakt (offen). pendingCall: Anruf mit dem Handy, nach dem
  // die App beim Zurückkommen „Anruf eintragen?“ fragt.
  cloudtalk: null,
  unknownCalls: [],
  pendingCall: null,
  // Quellen für Transkripte (50_meeting_transkript.sql): Fireflies verbunden (true, false, null =
  // unbekannt oder SQL fehlt) und je eigenem Postfach „Gemini-Transkripte lesen“. Geladen von
  // loadTranscriptSources() auf der Seite Meetings und in den Einstellungen, nie für Gäste.
  transcriptSources: { loaded: false, fireflies: null, rights: [] },
  // E-Mail bei neuen Deals (51_mail_hinweis.sql): null heißt noch nicht geladen oder SQL fehlt
  mailNotice: null,
  // Chat (30_chat.sql, js/chat.js): available heißt, die SQL-Datei ist da. rooms aus
  // chat_uebersicht(), messages je Raum (alt nach neu), active ist der gerade offene Raum.
  // threads: Antworten je erster Nachricht, thread: gerade offener Verlauf, reactions: je Nachricht
  // Mitteilungen aufs Handy (js/push.js): Stand dieses Geräts und Liste der eigenen Geräte
  push: { loaded: false, permission: 'default', here: false, devices: [] },
  avatarUrls: {},
  chat: { available: false, rooms: [], signedIn: null, online: [], versions: {}, messages: new Map(), active: null, threads: new Map(), thread: null, reactions: new Map(), urls: new Map() },
  loadedAt: 0,
  toasts: [],
  dialog: null,
  // Rückfrage „Gibt es diesen Deal schon?“ (createCardChecked), über dem offenen Dialog
  dupCheck: null,
  // Seite „beQ intern“ (48_intern.sql): Einträge (null bis geladen), missing heißt, die SQL-Datei
  // fehlt noch, urls sind signierte Links der Vorschaubilder je Pfad mit Ablaufzeit
  intern: { list: null, missing: false, urls: {} },
  // Mail-Vorlagen (59_mail_vorlagen.sql), geladen beim ersten Mailfenster oder in den Einstellungen
  templates: { list: null, missing: false },
}

export const isGuest = () => state.role === 'gast'
// Wer vergibt, wird weitere zuständige Person (90_vergeben_mitzustaendig.sql), nie Gäste
setGiverCheck(() => !isGuest())
export const isAdmin = () => state.role === 'admin'
// Super-Admin (26_super_admin.sql): als Einziger fremde Kalender und die Liste fremder Postfächer
export const isSuperAdmin = () => state.role === 'admin' && !!(state.me && state.me.super_admin)
// Sales-Einblick (72_sales_einblick.sql): Zahlen aller in Sales und Meta-Werbekampagnen lesen,
// ohne Admin zu sein. Admins haben es immer (wie hat_sales_einblick()).
export function hasSalesInsight() {
  if (isAdmin()) return true
  if (state.role !== 'mitglied') return false
  const me = (state.db.team_members || []).find((t) => norm(t.email) === norm(myEmail()))
  return !!(me && me.active && me.sales_einblick)
}

export function emit() {
  listeners.forEach((fn) => fn())
}

export function useStore() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const fn = () => setTick((n) => n + 1)
    listeners.add(fn)
    // Falls sich vor dem Anmelden schon etwas geändert hat (Start läuft parallel)
    fn()
    return () => listeners.delete(fn)
  }, [])
  return state
}

// ------------------------------------------------------------
// Farbschema pro Gerät: auto, light, dark
// ------------------------------------------------------------
// Sprache (i18n.js, Wunsch vom 26.11.2026): je Person in nutzer_einstellungen.werte.sprache, auf allen
// Geräten. Vor der Anmeldung und für Gäste (ohne persönliche Einstellungen) gilt die Wahl des Geräts.
setLang(local.get('beqcrm-sprache', 'de'))
export function applyLang() {
  setLang(state.prefs.sprache || local.get('beqcrm-sprache', 'de'))
}
export async function setUiLang(value) {
  const l = value === 'en' ? 'en' : 'de'
  local.set('beqcrm-sprache', l)
  setLang(l)
  emit()
  if (state.me && state.prefsLoaded && !isGuest()) await savePrefs({ sprache: l })
}

export const getTheme = () => local.get('beqcrm-theme', 'auto')
export function applyTheme() {
  const t = getTheme()
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
  else delete document.documentElement.dataset.theme
  // Die Kopfleiste ist in beiden Schemata Navy, die Statusleiste passt dazu
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', '#0F1223')
}
export function setTheme(t) {
  local.set('beqcrm-theme', t)
  applyTheme()
  emit()
}
applyTheme()

// ------------------------------------------------------------
// Meldungen unten im Bild
// ------------------------------------------------------------
export function toast(text, opts = {}) {
  const t = { id: uid(), text, ...opts }
  state.toasts = [...state.toasts.filter((x) => !x.error || opts.error), t].slice(-3)
  emit()
  setTimeout(() => dismissToast(t.id), opts.duration || (opts.action ? 7000 : 4000))
}
export function dismissToast(id) {
  state.toasts = state.toasts.filter((t) => t.id !== id)
  emit()
}

// Verständliche Meldung statt technischem Code
export function errorText(err) {
  const msg = String((err && err.message) || err || '')
  const code = err && err.code
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) return t('Keine Verbindung. Bitte gleich noch einmal versuchen.')
  if (/Invalid login credentials/i.test(msg)) return t('E-Mail oder Passwort stimmt nicht.')
  if (/beq\.com/i.test(msg)) return t('Anmelden können sich nur Adressen von beq.com, mit „Mit Google anmelden“.')
  if (/already registered|already been registered/i.test(msg)) return t('Für diese Adresse gibt es schon ein Konto. Melde dich an oder nutze „Passwort vergessen?“.')
  if (/signups? not allowed|signup.*disabled/i.test(msg)) return t('Neue Konten sind in Supabase noch abgeschaltet. Bitte melde dich beim Admin.')
  if (/provider is not enabled|unsupported provider/i.test(msg)) return t('Die Anmeldung mit Google ist in Supabase noch nicht eingeschaltet. Bitte melde dich beim Admin.')
  if (/Email not confirmed/i.test(msg)) return t('Dein Konto ist noch nicht bestätigt. Bitte melde dich beim Admin.')
  if (/rate limit|too many/i.test(msg)) return t('Zu viele Versuche. Bitte warte ein paar Minuten.')
  if (/invalid.*(totp|code)|code.*invalid|otp/i.test(msg)) return t('Der Code stimmt nicht. Bitte nimm den aktuellen Code aus deiner App.')
  if (/should be different|same password/i.test(msg)) return t('Das neue Passwort muss sich vom alten unterscheiden.')
  if (/Password should be at least/i.test(msg)) return t('Das Passwort ist zu kurz.')
  if (/AAL2 required|aal2/i.test(msg)) return t('Dafür brauchst du den zweiten Faktor. Bitte melde dich neu an.')
  if (/JWT expired|session/i.test(msg)) return t('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.')
  if (/guest_guard_assignee|Gäste können nur sich selbst/i.test(msg)) return t('Als Gast kannst du nur dich, ein Teammitglied oder niemanden zuständig machen.')
  if (/guest_guard|Gäste dürfen/i.test(msg)) return t('Als Gast kannst du hier nur Spalte, Dringlichkeit, Fälligkeit und Zuständig ändern.')
  // Meldungen aus 25_claude_zugang.sql (Freigabe für Claude) sind schon für Menschen geschrieben
  if (/Claude-Zugang|Claude kann|zuerst mit dem zweiten Faktor|Kennung des Claude/i.test(msg)) return t(msg)
  // Grenze aus 47_angeheftet.sql
  if (/angeheftete Deals|Anheften geht nur/i.test(msg)) return t(msg)
  // Sperre aus 44_deals_nur_archivieren.sql
  if (/nur archivieren/i.test(msg)) return t(msg)
  // Prüfungen aus 48_intern.sql (Seite „beQ intern“)
  if (/Titel eintragen|Titel ist zu lang|Beschreibung ist zu lang|Link oder eine Datei|Link-Adresse mit https|Datei fehlt oder liegt|Vorschaubild liegt/i.test(msg)) return t(msg)
  // Meldungen aus 39_kalender_abos.sql ebenso
  if (/Kalender-Link|abonnierte Kalender|Kalender abonnieren|Diesen Kalender gibt es nicht|Namen mit höchstens|Bitte einen Namen/i.test(msg)) return t(msg)
  // Meldungen aus 50_meeting_transkript.sql (Transkript, Fireflies-Schlüssel, Gemini-Recht)
  if (/Transkript ist zu lang|Transkript ändert Claude|Fireflies-API-Schlüssel|Fireflies verbinden können|Fireflies-Schlüssel|nur an deinem eigenen Postfach/i.test(msg)) return t(msg)
  // Meldungen aus 51_mail_hinweis.sql (E-Mail bei neuen Deals)
  if (/Es wartet keine Adresse|Der Code ist abgelaufen|Zu viele Codes|E-Mail-Adresse sieht nicht|nur für Teammitglieder im CRM/i.test(msg)) return t(msg)
  // Meldungen aus 64_cloudtalk.sql (Anrufe ohne Kontakt)
  if (/Diesen Anruf gibt es nicht mehr|Diesen Kontakt gibt es nicht mehr/i.test(msg)) return t(msg)
  // Grenzen je Deal (74_produkt_grenzen.sql), Betrag steht schon in der Meldung
  if (/ je Deal, hier /.test(msg)) return t(msg)
  // Zeiterfassung (71_zeiten.sql)
  if (/Zeit kann nicht in der Zukunft|Bitte einen Beginn/i.test(msg)) return t(msg)
  if (/zeiten_eine_laufende/i.test(msg)) return t('Bei dir läuft schon eine Uhr. Bitte zuerst stoppen.')
  if (/zeiten_ende/i.test(msg)) return t('Das Ende muss nach dem Beginn liegen.')
  if (/zeiten_dauer/i.test(msg)) return t('Eine Zeit darf höchstens 24 Stunden lang sein.')
  if (/zeiten_notiz/i.test(msg)) return t('Die Notiz ist zu lang (höchstens 500 Zeichen).')
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return t('Keine Berechtigung für diese Änderung.')
  if (code === '23503') return t('Das geht nicht, weil noch Einträge daran hängen.')
  if (code === '23505') return t('Diesen Eintrag gibt es schon.')
  if (code === '23514') return t('Eine Angabe passt nicht. Bitte prüfen.')
  // Meldungen, die schon für Menschen geschrieben sind (Demo, Dienst „google-verbinden“)
  if (code === 'demo' || code === 'meldung') return t(msg)
  return t('Das hat nicht geklappt. Bitte gleich noch einmal versuchen.')
}

// ------------------------------------------------------------
// Dialoge (Rückfrage, Eingabe, weitere Arten aus den Bereichen)
// ------------------------------------------------------------
export function openDialog(dialog) {
  state.dialog = dialog
  emit()
}
export function closeDialog() {
  state.dialog = null
  emit()
}
export function confirmDialog({ title, text, confirmLabel = 'OK', cancelLabel = t('Abbrechen'), danger = false }) {
  return new Promise((resolve) => openDialog({ kind: 'confirm', title, text, confirmLabel, cancelLabel, danger, resolve }))
}
export function promptDialog({ title, label, value = '', confirmLabel = t('Speichern') }) {
  return new Promise((resolve) => openDialog({ kind: 'prompt', title, label, value, confirmLabel, resolve }))
}

// ------------------------------------------------------------
// Start und Anmeldung: Sitzung, Rolle, zweiter Faktor, Daten
// ------------------------------------------------------------
export async function boot() {
  state.claudeRequest = readClaudeRequest()
  try {
    api = isDemo ? createDemoApi({ asGuest: demoAsGuest, asMember: demoAsMember }) : await createSupabaseApi(config)
  } catch (err) {
    return fail(err)
  }
  if (api.mode === 'supabase') {
    api.onAuthChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        state.auth = 'set-password'
        emit()
      }
      if (event === 'SIGNED_OUT' && state.auth !== 'login') {
        forgetDevice()
        resetSession()
        state.auth = 'login'
        emit()
      }
    })
    if (api.linkError) {
      state.authMessage = linkErrorText(api.linkError, api.linkErrorDescription)
      // Fehler aus der Adresse entfernen, damit er beim Neuladen nicht wiederkommt
      history.replaceState(null, '', location.pathname + '#/')
    }
  }
  // Stand vom Gerät sofort zeigen (data/cache.js), geprüft wird danach wie immer
  await startFromDevice()
  let session = null
  // Dauert das Erneuern der gespeicherten Anmeldung länger (schlechtes Netz, supabase-js versucht es
  // bis zu 30 Sekunden), nach 6 Sekunden „Keine Verbindung“ zeigen. Klappt es danach doch, geht es
  // von hier aus normal weiter.
  const startState = state.auth
  const slow = setTimeout(() => {
    if (state.auth === startState && !state.fromDevice && api.hasStoredSession && api.hasStoredSession()) {
      state.auth = 'offline'
      emit()
    }
  }, 6000)
  try {
    session = await api.getSession()
  } catch (err) {
    clearTimeout(slow)
    if (err && err.offline) {
      // Mit Stand vom Gerät weiterarbeiten, bei Netz noch einmal prüfen
      if (state.fromDevice) return retryWhenOnline()
      state.auth = 'offline'
      return emit()
    }
    state.authMessage = errorText(err)
  }
  clearTimeout(slow)
  if (!session) {
    if (state.fromDevice) {
      forgetDevice()
      resetSession()
    }
    state.auth = 'login'
    return emit()
  }
  if (state.fromDevice && norm(session.email) !== norm(state.sessionEmail)) {
    // Anderes Konto als der gespeicherte Stand: weg damit
    forgetDevice()
    resetSession()
    state.auth = 'loading'
  }
  state.sessionEmail = session.email
  state.sessionGoogle = !!session.google
  // Nach Google oder dem Bestätigungslink: Anmeldedaten aus der Adresse entfernen
  if (api.linkTokens && api.linkType !== 'recovery' && api.linkType !== 'invite') {
    history.replaceState(null, '', location.pathname + location.search + '#/')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
  if (api.linkType === 'recovery' || api.linkType === 'invite') {
    state.auth = 'set-password'
    if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname + location.search + '#/')
    return emit()
  }
  await afterLogin(session.email)
}

// Verständliche Meldung, wenn Google oder ein Link aus einer Mail mit Fehler zurückkommt
function linkErrorText(code, description) {
  const d = String(description || '').replace(/\+/g, ' ')
  if (/beq\.com/i.test(d)) return t('Anmelden können sich nur Adressen von beq.com, mit „Mit Google anmelden“.')
  if (/signups? not allowed|signup.*disabled/i.test(d)) return t('Neue Konten sind in Supabase noch abgeschaltet. Bitte melde dich beim Admin.')
  if (code === 'otp_expired' || /email link|expired/i.test(d)) return t('Der Link aus der Mail ist abgelaufen oder wurde schon benutzt. Bitte fordere einen neuen an oder melde dich beim Admin.')
  if (code === 'access_denied') return t('Du hast die Anmeldung bei Google abgebrochen.')
  return t('Die Anmeldung hat nicht geklappt. Bitte gleich noch einmal versuchen.')
}

function fail(err) {
  state.auth = 'error'
  state.authMessage = errorText(err)
  emit()
}

function resetSession() {
  state.me = null
  state.role = null
  state.mfaFactorId = null
  state.db = emptyDb()
  state.full = { meetings: new Set(), emails: new Set() }
  state.chat = { available: false, rooms: [], messages: new Map(), active: null, threads: new Map(), thread: null, reactions: new Map(), urls: new Map() }
}

// Nach Passwort: freigeschaltet? zweiter Faktor? Dann Daten laden.
export async function afterLogin(email) {
  state.sessionEmail = email
  const shown = state.fromDevice && state.auth === 'ready'
  if (!shown) state.auth = 'loading'
  // Schritt des Starts für die Messung in errorlog.js (rolle, faktor, daten, fertig)
  state.bootPhase = 'rolle'
  emit()
  try {
    let role = await api.myRole()
    // beq.com-Adresse noch nicht im Team: jetzt beitreten (11_anmeldung_beq.sql)
    if (!role && /@beq\.com$/i.test(email || '') && api.joinTeam) role = await api.joinTeam()
    if (!role) {
      forgetDevice()
      if (shown) resetSession()
      state.adminName = await api.adminName()
      state.auth = 'not-member'
      return emit()
    }
    if (shown && role !== state.role) {
      // Rolle hat sich geändert (zum Beispiel Gast): gespeicherter Stand passt nicht mehr
      forgetDevice()
      resetSession()
      state.auth = 'loading'
      emit()
    }
    state.role = role
    state.bootPhase = 'faktor'
    const mfa = await api.mfaStatus()
    if (mfa.level !== 'aal2' && state.auth === 'ready') {
      forgetDevice()
      resetSession()
    }
    if (mfa.level !== 'aal2') {
      if (mfa.factors.length) {
        state.mfaFactorId = mfa.factors[0].id
        state.auth = 'mfa-verify'
      } else {
        state.auth = 'mfa-enroll'
      }
      return emit()
    }
    // Kommt die Person aus Claude, erst die Freigabe-Seite (mit zweitem Faktor, siehe oben)
    if (state.claudeRequest) {
      state.auth = 'claude'
      return emit()
    }
    await enterApp()
  } catch (err) {
    // Stand vom Gerät zu sehen und nur das Netz fehlt: weiterarbeiten, später noch einmal prüfen
    if (state.fromDevice && state.auth === 'ready' && isNetworkError(err)) return retryWhenOnline()
    fail(err)
  }
}

// ------------------------------------------------------------
// Daten auf dem Gerät (Stufe 2, data/cache.js) und nur Änderungen nachladen (Stufe 3, 94_nachladen.sql)
// ------------------------------------------------------------
// Ausgangspunkt fürs Nachladen: { <tabelle>: { max } } und wann zuletzt alles geladen wurde
let syncCursors = null
let lastFullAt = 0
// Einmal am Tag und bei neuer App-Version alles laden (neue Spalten, sicher ist sicher)
const FULL_EVERY_MS = 24 * 60 * 60 * 1000
const CACHE_TABLES = [...TABLES, ...OPTIONAL_TABLES]
const deviceCacheOn = () => !isDemo || /[?&]cachetest\b/.test(location.search)

// Beim Start: gespeicherte Anmeldung mit zweitem Faktor und Stand vom Gerät da, dann sofort zeigen.
// Rolle, Faktor und Daten prüft danach afterLogin() bei Supabase, ohne den Bildschirm zu wechseln.
async function startFromDevice() {
  state.fromDevice = false
  if (!deviceCacheOn() || state.claudeRequest || api.linkTokens || !api.storedSession) return
  const stored = api.storedSession()
  if (!stored || stored.aal !== 'aal2') return
  const cached = await loadCache(stored.email)
  if (!cached) return
  const db = emptyDb()
  for (const t of CACHE_TABLES) if (Array.isArray(cached.db[t])) db[t] = cached.db[t]
  state.sessionEmail = stored.email
  state.role = cached.role
  state.db = db
  state.full = { meetings: new Set(), emails: new Set() }
  syncCursors = cached.version === APP_VERSION ? cached.cursors || null : null
  lastFullAt = cached.version === APP_VERSION ? cached.fullAt || 0 : 0
  const email = norm(stored.email)
  state.me = db.team_members.find((m) => norm(m.email) === email) || { email: stored.email, name: stored.email, role: cached.role }
  state.fromDevice = true
  state.deviceSavedAt = cached.savedAt || null
  state.loadedAt = 0
  state.auth = 'ready'
  restoreOutbox()
  emit()
}

// Ohne Netz gestartet: sobald es wieder da ist, Anmeldung und Daten prüfen
let retryTimer = null
function stopRetry() {
  clearInterval(retryTimer)
  retryTimer = null
  window.removeEventListener('online', retryNow)
}
async function retryNow() {
  if (!retryTimer) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  let session
  try {
    session = await api.getSession()
  } catch {
    return
  }
  stopRetry()
  state.offlineStart = false
  if (!session) {
    forgetDevice()
    resetSession()
    state.auth = 'login'
    return emit()
  }
  await afterLogin(session.email)
}
// Für die Leiste „Keine Verbindung“ (OutboxBar in ui/systemwache.js)
export const startedOffline = () => !!state.offlineStart
export function retryConnection() {
  if (retryTimer) return retryNow()
  return reload(false)
}
function retryWhenOnline() {
  state.offlineStart = true
  emit()
  if (retryTimer) return
  retryTimer = setInterval(retryNow, 20000)
  window.addEventListener('online', retryNow)
}

let saveTimer = null
function saveDeviceSoon() {
  if (!deviceCacheOn() || state.auth !== 'ready' || !state.role) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    if (state.auth !== 'ready' || !state.sessionEmail) return
    saveCache(state.sessionEmail, {
      version: APP_VERSION,
      role: state.role,
      db: slimDb(state.db, CACHE_TABLES),
      cursors: syncCursors,
      fullAt: lastFullAt,
    })
  }, 1500)
}
// Gerät vergessen: Abmelden, kein Zugang mehr, anderes Konto
function forgetDevice() {
  clearTimeout(saveTimer)
  saveTimer = null
  syncCursors = null
  lastFullAt = 0
  state.fromDevice = false
  if (retryTimer) stopRetry()
  clearCache()
}

// App-Version melden (86_app_version.sql, Wunsch vom 15.12.2026): beim Start und danach stündlich,
// solange die Seite sichtbar ist. Die Team-Seite zeigt so auch für Personen, die gerade nicht online
// sind, mit welcher Fassung sie zuletzt gearbeitet haben. Fehler (zum Beispiel vor 86) bleiben still.
let versionTimer = null
function startVersionReport() {
  if (state.role === 'gast' || versionTimer) return
  const send = () => {
    if (document.visibilityState !== 'visible') return
    Promise.resolve(api.reportAppVersion && api.reportAppVersion(APP_VERSION)).catch(() => {})
  }
  send()
  versionTimer = setInterval(send, 60 * 60 * 1000)
}

async function enterApp() {
  restoreOutbox()
  state.bootPhase = 'daten'
  if (state.fromDevice && state.auth === 'ready') {
    // Stand vom Gerät ist zu sehen: Nachladen darf scheitern (schwaches Netz), die App läuft weiter
    const ok = await reload(false, { quiet: true })
    if (!ok) retryWhenOnline()
  } else {
    await reload(true)
  }
  const email = norm(state.sessionEmail)
  state.me = state.db.team_members.find((t) => norm(t.email) === email) || { email: state.sessionEmail, name: state.sessionEmail, role: state.role }
  state.auth = 'ready'
  emit()
  loadPrefs().then(startMeetingAuto)
  loadCloudTalk()
  restorePendingCall()
  loadAvatarUrls()
  startFollowUp()
  startVersionReport()
  loadSystemNotices()
  import('./errorlog.js').then((m) => m.flushErrors()).catch(() => {})
  if (outbox.length) flushOutbox()
  import('./chat.js').then((m) => m.startChat()).catch(() => {})
  await autoConnectMailbox()
}

// ------------------------------------------------------------
// Claude-Zugang (E1, 25_claude_zugang.sql, Edge Function „crm-mcp“). Verbindet eine Person ihr
// Claude, schickt Supabase sie mit ?authorization_id=… auf diese Seite (Authentication, OAuth
// Server, Authorization Path). Die Kennung überlebt die Anmeldung, auch den Umweg über Google,
// in sessionStorage. Freigeben geht erst nach dem zweiten Faktor (afterLogin()).
// ------------------------------------------------------------
const CLAUDE_KEY = 'beqcrm-claude-anfrage'
// Supabase hängt die Kennung an die Website-Adresse. Doppelte Schrägstriche dabei glätten.
function readClaudeRequest() {
  try {
    const query = new URLSearchParams(location.search)
    const id = query.get('authorization_id')
    if (id) {
      sessionStorage.setItem(CLAUDE_KEY, JSON.stringify({ id, at: Date.now() }))
      query.delete('authorization_id')
      const rest = query.toString().replace(/=(&|$)/g, '$1')
      history.replaceState(null, '', location.pathname.replace(/\/{2,}/g, '/') + (rest ? '?' + rest : '') + (location.hash || '#/'))
    }
    const saved = JSON.parse(sessionStorage.getItem(CLAUDE_KEY) || 'null')
    // Supabase lässt eine Anfrage nur kurz offen, ältere gar nicht erst zeigen
    if (saved && saved.id && Date.now() - saved.at < 30 * 60000) return saved.id
    sessionStorage.removeItem(CLAUDE_KEY)
  } catch {
    // Ohne sessionStorage (privates Fenster mit strengen Regeln): Anfrage nur in dieser Adresse
  }
  return null
}
function clearClaudeRequest() {
  state.claudeRequest = null
  try {
    sessionStorage.removeItem(CLAUDE_KEY)
  } catch {
    // nichts zu tun
  }
}
// Freigabe-Seite verlassen, ohne zu Claude zurückzugehen: weiter ins CRM
export async function leaveClaudeConsent() {
  clearClaudeRequest()
  state.auth = 'loading'
  emit()
  try {
    await enterApp()
  } catch (err) {
    fail(err)
  }
}
// Zurück zu Claude (nach Erlauben oder Ablehnen). Ohne Adresse (Demo): ins CRM.
export function returnToClaude(url) {
  clearClaudeRequest()
  if (url) location.assign(url)
  else leaveClaudeConsent()
}
export const claudeDetails = (id) => api.claudeDetails(id)
export const claudeApprove = (id, info) => api.claudeApprove(id, info)
export const claudeDeny = (id) => api.claudeDeny(id)
export const claudeGrants = () => api.claudeGrants()
export const claudeAccesses = () => api.claudeAccesses()
export const claudeRevoke = (clientId) => api.claudeRevoke(clientId)
export const claudeRevokeGrant = (clientId) => api.claudeRevokeGrant(clientId)

// Erste Anmeldung mit Google (Entscheidung vom 06.11.2026, Variante B): gleich weiter zu
// Google, um das eigene Postfach zu verbinden. Google hat das Konto schon gewählt, es
// bleibt nur „Zulassen“. Einmal je Gerät und Adresse, wer ablehnt, wird nicht gedrängt.
async function autoConnectMailbox() {
  if (isDemo || !state.sessionGoogle || isGuest() || !api.connectMailbox) return
  const email = norm(state.sessionEmail)
  if (!/@beq\.com$/.test(email)) return
  // Schon verbunden, getrennt oder mit Fehler: nichts tun, das regelt die Kachel in den Einstellungen
  if ((state.db.mailboxes || []).some((b) => norm(b.address) === email)) return
  const key = 'beqcrm-postfach-auto-' + email
  if (local.get(key)) return
  local.set(key, new Date().toISOString())
  try {
    const url = await api.connectMailbox({ loginHint: email })
    toast(t('Einen Moment, Google fragt gleich nach deinem Postfach und Kalender.'))
    setTimeout(() => {
      location.href = url
    }, 900)
  } catch {
    // Google noch nicht eingerichtet oder keine Verbindung: später unter „Postfächer und Kalender“
  }
}

// ------------------------------------------------------------
// Follow-up (Nachtrag „Follow-up“): „Antwort da“, „Ohne Antwort“, Zahlen in der Navigation.
// Harte Regel: nur Mails aus den eigenen aktiven Postfächern (Frage 14). Die offene App holt
// die Zahlen und „Antwort da“ alle 5 Minuten nach, ohne alles neu zu laden.
// ------------------------------------------------------------
let followUpTimer = null
function startFollowUp() {
  refreshFollowUp()
  if (!followUpTimer) followUpTimer = setInterval(refreshFollowUp, 5 * 60 * 1000)
}
export async function refreshFollowUp() {
  if (state.auth !== 'ready' || isGuest()) return
  const [answers, newMail, spuren] = await Promise.all([api.antwortenOffen(), api.postfachNeu(), api.mailSpuren()])
  state.followUp = { ...state.followUp, answers: answers || [], newMail: newMail || [] }
  state.spuren = new Map((spuren || []).map((r) => [norm(r.mailbox) + '|' + r.provider_id, r]))
  // Postfach gerade offen und Neues da: Liste still nachladen und wieder als gesehen merken.
  // Hervorgehoben bleibt alles seit dem Öffnen (postfachPrev ändert sich dabei nicht).
  if (state.followUp.postfachOpen && state.followUp.newMail.length) {
    await reloadEmailsQuietly()
    await api.postfachGesehen()
    state.followUp = { ...state.followUp, newMail: [] }
  }
  emit()
}
async function reloadEmailsQuietly() {
  const rows = await api.reloadEmails().catch(() => null)
  if (!rows) return
  // Schon geladene lange Texte (body) behalten
  const old = new Map(state.db.emails.map((m) => [m.id, m]))
  state.db = { ...state.db, emails: rows.map((r) => (state.full.emails.has(r.id) ? { ...old.get(r.id), ...r } : r)) }
}
// Postfach geöffnet: einmal „gesehen“ merken, erst danach auf neue Zahlen reagieren
export async function openedPostfach() {
  if (isGuest()) return
  state.followUp = { ...state.followUp, postfachOpen: true }
  const prev = await api.postfachGesehen()
  state.followUp = { ...state.followUp, postfachPrev: prev, newMail: [] }
  emit()
}
export function closedPostfach() {
  state.followUp = { ...state.followUp, postfachOpen: false }
}
// Neu seit dem letzten Blick: im eigenen Posteingang, nach dem letzten Öffnen geholt und
// höchstens einen Tag davor gesendet (wie postfach_neu())
export function isNewMail(m) {
  const prev = state.followUp.postfachPrev
  if (!prev || m.direction === 'out' || !(m.labels || []).includes('INBOX')) return false
  if (![m.mailbox, ...(m.mailboxes || [])].some((b) => isOwnMailbox(b))) return false
  const t = new Date(prev).getTime()
  return new Date(m.created_at).getTime() > t && new Date(m.sent_at).getTime() > t - 864e5
}
// Gelesen und ungelesen wie in Gmail (87_mail_gelesen.sql): emails.ungelesen nennt die Postfächer,
// in denen die Mail ungelesen ist. Für mich zählt nur, was in einem Postfach liegt, das ich nutze
// (mit Auswahl eines Postfachs nur dieses).
export const isUnreadMail = (m, box = '') => (m.ungelesen || []).some((b) => (box ? b === box : isOwnMailbox(b)))
export function unreadCount(list, box = '') {
  let n = 0
  for (const m of list) if (m.direction !== 'out' && isUnreadMail(m, box)) n++
  return n
}
function patchEmail(id, patch) {
  state.db = { ...state.db, emails: state.db.emails.map((m) => (m.id === id ? { ...m, ...patch } : m)) }
  emit()
}
// In Gmail und im CRM als gelesen (read true) oder ungelesen markieren. Sofort sichtbar, bei einem
// Fehler zurück. quiet: beim Öffnen einer Mail ohne Meldung.
export async function setMailRead(mail, read, { quiet = false } = {}) {
  if (!mail || isGuest()) return false
  const current = state.db.emails.find((m) => m.id === mail.id) || mail
  const before = current.ungelesen || []
  const mine = new Set(myActiveMailboxes().map((b) => b.address))
  const boxes = [current.mailbox, ...(current.mailboxes || [])].filter((b) => mine.has(b))
  if (!boxes.length) return false
  const next = read ? before.filter((b) => !mine.has(b)) : [...new Set([...before, ...boxes])]
  if (next.length === before.length && next.every((b) => before.includes(b))) return true
  patchEmail(mail.id, { ungelesen: next })
  writeStart()
  try {
    const r = await api.mailAction('gelesen', { email_id: mail.id, gelesen: read })
    if (r && Array.isArray(r.ungelesen)) patchEmail(mail.id, { ungelesen: r.ungelesen })
    if (!quiet) toast(read ? t('Als gelesen markiert.') : t('Als ungelesen markiert.'))
    return true
  } catch (err) {
    patchEmail(mail.id, { ungelesen: before })
    if (!quiet) toast(errorText(err), { error: true })
    return false
  } finally {
    writeEnd()
  }
}
// Geöffnet heißt gelesen (wie in Gmail), einmal je Mail und Sitzung
const autoRead = new Set()
export function markOpenedRead(mail) {
  if (!mail || !isUnreadMail(mail) || autoRead.has(mail.id)) return
  autoRead.add(mail.id)
  setMailRead(mail, true, { quiet: true }).then((done) => {
    if (!done) autoRead.delete(mail.id)
  })
}
// „Antwort da“ einer Aufgabe. Ist die Aufgabe lokal schon neuer als die Antwort (Notiz, Spalte,
// Wiedervorlage verschoben), ist der Hinweis sofort weg, ohne auf die Datenbank zu warten.
export function answerFor(cardId) {
  const a = state.followUp.answers.find((x) => x.card_id === cardId)
  if (!a) return null
  const card = getCard(cardId)
  if (!card || card.archived || cardKind(card) !== 'waiting') return null
  if (new Date(card.updated_at).getTime() > new Date(a.sent_at).getTime()) return null
  return a
}
// „Ohne Antwort“: erst beim Öffnen des Reiters laden
export async function loadNoReply() {
  const rows = await api.mailsOhneAntwort(60)
  state.followUp = { ...state.followUp, noReply: rows || [] }
  emit()
  if (rows === null) toast(t('„Ohne Antwort“ ließ sich nicht laden. Bitte gleich noch einmal versuchen.'), { error: true })
}
// „Braucht keine Antwort“: sofort ausblenden, mit „Rückgängig“
export async function dismissNoReply(item) {
  state.followUp = { ...state.followUp, noReply: (state.followUp.noReply || []).filter((x) => x !== item) }
  emit()
  try {
    await api.dismissThread(item.mailbox, item.verlauf)
  } catch (err) {
    toast(errorText(err), { error: true })
    return loadNoReply()
  }
  toast(t('Ausgeblendet. Schreibst du in diesem Verlauf wieder, kommt er nach 3 Tagen erneut.'), {
    action: {
      label: t('Rückgängig'),
      run: async () => {
        await api.undismissThread(item.mailbox, item.verlauf)
        loadNoReply()
      },
    },
  })
}

// ------------------------------------------------------------
// Persönliche Einstellungen (Nachträge „Terminlink“ und „Kacheln“): eine Zeile je Person in
// nutzer_einstellungen, gilt auf allen Geräten. Gespeichert wird immer das ganze JSON.
// ------------------------------------------------------------
export async function loadPrefs() {
  if (isGuest()) return
  state.prefs = (await api.loadPrefs()) || {}
  state.prefsLoaded = true
  applyLang()
  emit()
}
export async function savePrefs(patch) {
  const before = state.prefs
  state.prefs = { ...state.prefs, ...patch }
  emit()
  try {
    await api.savePrefs(myEmail(), state.prefs)
    return true
  } catch (err) {
    state.prefs = before
    emit()
    toast(t('Die Einstellung ließ sich nicht speichern. ') + errorText(err), { error: true })
    return false
  }
}
// Terminlink für ein Absender-Postfach: eigener Link je Postfach, sonst der Standard
export const DEFAULT_TERMINSATZ = 'Hier können Sie direkt einen Termin mit mir buchen:'
export function terminLinkFor(address) {
  const per = state.prefs.terminlinks || {}
  return (address && per[norm(address)]) || state.prefs.terminlink || ''
}
export const terminSatz = () => (typeof state.prefs.terminsatz === 'string' ? state.prefs.terminsatz : DEFAULT_TERMINSATZ)
// „https://“ ergänzen, dann eine einfache Prüfung, ob es wie ein Link aussieht. null heißt: kein Link.
export function normalizeLink(raw) {
  let s = String(raw || '').trim()
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '')
  return /^https?:\/\/[^\s/?#.]+(\.[^\s/?#.]+)+([/?#]\S*)?$/i.test(s) ? s : null
}

// Zweiter Faktor: einrichten, prüfen, neu einrichten
export const mfaEnroll = () => api.mfaEnroll()
export async function mfaVerify(factorId, code) {
  await api.mfaVerify(factorId, code)
}
export async function mfaFinishLogin() {
  try {
    await enterApp()
  } catch (err) {
    fail(err)
  }
}
export const mfaRemoveOthers = (keepId) => api.mfaRemoveOthers(keepId)

// Schreibvorgänge, die gerade zur Datenbank unterwegs sind. Ein Nachladen im Hintergrund
// (autorefresh.js) verwirft sein Ergebnis, wenn währenddessen geschrieben wurde, sonst
// verschwände eine eben angelegte Zeile kurz aus der Anzeige.
let writesPending = 0
let writeSeq = 0
const writeStart = () => {
  writesPending++
  writeSeq++
}
const writeEnd = () => {
  writesPending = Math.max(0, writesPending - 1)
  writeSeq++
}
export const hasPendingWrites = () => writesPending > 0 || outbox.length > 0

// ------------------------------------------------------------
// Ausgang (Wunsch vom 23.12.2026, „wie bei einer normalen App“): Bricht beim Speichern das Netz weg,
// bleibt die Änderung sichtbar und wartet hier, auch über einen Neustart (localStorage, nur für
// dieselbe Person). Sobald das Netz wieder da ist (online, alle 20 Sekunden über autorefresh.js,
// beim Start), geht sie in derselben Reihenfolge raus. Doppelt wird nichts: neue Zeilen tragen ihre
// Kennung aus der App (zweites Anlegen gibt 23505 und gilt als gespeichert), Ändern und Entfernen
// sind wiederholbar. Lehnt die Datenbank etwas ab, fällt es weg, mit Meldung und Neuladen.
// ------------------------------------------------------------
// Systemwache (91_systemwache.sql): offene Meldungen für Admins, höchstens alle 2 Minuten neu
let noticesAt = 0
export async function loadSystemNotices(force = false) {
  if (!isAdmin() || !api.systemNotices) return
  if (!force && Date.now() - noticesAt < 2 * 60 * 1000) return
  noticesAt = Date.now()
  try {
    const list = await api.systemNotices()
    state.systemNotices = list || []
    emit()
  } catch {
    // still
  }
}

const OUTBOX_KEY = 'beqcrm-ausgang'
// Im Demo-Modus nur für Tests (?ausgangtest), sonst gibt es dort kein Netz, das wegbrechen kann
const OUTBOX_TEST = typeof location !== 'undefined' && /[?&]ausgangtest\b/.test(location.search)
const OUTBOX_MAX = 200
let outbox = []
let flushing = null
export const outboxCount = () => outbox.length
export function isNetworkError(err) {
  if (!err) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const msg = String(err.message || err)
  return /failed to fetch|networkerror|network request failed|load failed|internet connection|err_internet|fetch failed/i.test(msg)
}
function saveOutbox() {
  try {
    if (outbox.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify({ email: norm(myEmail()), list: outbox }))
    else localStorage.removeItem(OUTBOX_KEY)
  } catch {
    // Speicher voll oder gesperrt: dann nur in dieser Sitzung
  }
}
function queueWrite(entry) {
  if (outbox.length >= OUTBOX_MAX) return false
  const first = outbox.length === 0
  outbox = [...outbox, { ...entry, at: Date.now() }]
  saveOutbox()
  emit()
  if (first) toast(t('Keine Verbindung. Deine Änderung ist gemerkt und wird gespeichert, sobald das Netz wieder da ist.'))
  import('./errorlog.js').then((m) => m.reportProblem('verbindung', 'Speichern ohne Netz, im Ausgang gemerkt', { quelle: entry.table + '.' + entry.op })).catch(() => {})
  return true
}
// Gemerkte Änderungen auf einen frisch geladenen Stand legen, damit sie sichtbar bleiben
function applyOutbox(db) {
  for (const e of outbox) {
    const list = db[e.table]
    if (!list) continue
    if (e.op === 'insert' && !list.some((x) => x.id === e.row.id)) db[e.table] = [...list, e.row]
    else if (e.op === 'update') db[e.table] = list.map((x) => (x.id === e.id ? { ...x, ...e.patch } : x))
    else if (e.op === 'remove') db[e.table] = list.filter((x) => x.id !== e.id)
  }
}
function restoreOutbox() {
  try {
    const saved = JSON.parse(localStorage.getItem(OUTBOX_KEY) || 'null')
    if (saved && saved.email === norm(myEmail()) && Array.isArray(saved.list)) outbox = saved.list.slice(0, OUTBOX_MAX)
    else if (saved) localStorage.removeItem(OUTBOX_KEY)
  } catch {
    outbox = []
  }
}
export function flushOutbox() {
  if (!outbox.length || state.auth !== 'ready') return Promise.resolve(true)
  if (flushing) return flushing
  flushing = (async () => {
    let sent = 0
    while (outbox.length) {
      const e = outbox[0]
      try {
        writeStart()
        if (e.op === 'insert') {
          try {
            const saved = await api.insert(e.table, e.row)
            replaceRow(e.table, saved)
          } catch (err) {
            if (err && err.code === '23505') {
              // Schon angekommen (Antwort ging unterwegs verloren)
            } else throw err
          }
        } else if (e.op === 'update') {
          const saved = await api.update(e.table, e.id, e.patch)
          replaceRow(e.table, saved)
        } else if (e.op === 'remove') {
          await api.remove(e.table, e.id)
        }
        sent++
      } catch (err) {
        if (isNetworkError(err) || Number(err && err.status) >= 500) {
          writeEnd()
          break
        }
        // Abgelehnt: diese Änderung fällt weg, der Rest geht weiter
        toast(t('Eine gemerkte Änderung ließ sich nicht speichern: {err}', { err: errorText(err) }), { error: true })
        import('./errorlog.js').then((m) => m.reportProblem('speichern', 'Gemerkte Änderung abgelehnt: ' + String((err && (err.code || err.message)) || err), { quelle: e.table + '.' + e.op })).catch(() => {})
        outbox = outbox.slice(1)
        saveOutbox()
        writeEnd()
        await reload()
        continue
      }
      writeEnd()
      outbox = outbox.slice(1)
      saveOutbox()
    }
    if (sent) {
      state.db = { ...state.db }
      emit()
      if (!outbox.length) toast(t('Wieder verbunden. Alle Änderungen sind gespeichert.'))
    }
    return outbox.length === 0
  })().finally(() => {
    flushing = null
  })
  return flushing
}
if (typeof window !== 'undefined') window.addEventListener('online', () => flushOutbox())

// opts.ifIdle: nur übernehmen, wenn während des Ladens nichts geschrieben wurde (gibt dann false zurück)
export async function reload(throwErrors = false, opts = {}) {
  try {
    const seq = writeSeq
    if (outbox.length) await flushOutbox()
    // Nur Änderungen, wenn es einen Ausgangspunkt gibt, sonst (und einmal am Tag) alles
    let db = null
    let cursors = null
    let changed = null
    const wantFull = !syncCursors || Date.now() - lastFullAt > FULL_EVERY_MS
    if (!wantFull && api.loadDelta) {
      const delta = await api.loadDelta(state.role, state.db, syncCursors)
      if (delta) ({ db, cursors, changed } = delta)
    }
    const full = !db
    if (full) {
      cursors = api.syncCursors ? await api.syncCursors(state.role).catch(() => null) : null
      db = await api.loadAll(state.role)
    }
    if (opts.ifIdle && (writesPending > 0 || seq !== writeSeq || outbox.length)) return false
    applyOutbox(db)
    // Schon ganz geladene Mails (mit Text) bleiben ganz, außer sie kamen eben neu
    const fullEmails = full || !changed || changed.emails === null ? new Set() : new Set([...state.full.emails].filter((id) => !(changed.emails && changed.emails.has(id))))
    state.db = db
    syncCursors = cursors
    if (full) lastFullAt = Date.now()
    state.offlineStart = false
    await loadFlags()
    await loadPins()
    await loadWritableCalendars()
    await loadUnknownCalls()
    state.full = { meetings: new Set(), emails: fullEmails }
    if (isDemo) {
      // Im Demo-Modus ist alles schon vollständig
      state.db.meetings.forEach((m) => state.full.meetings.add(m.id))
      state.db.emails.forEach((m) => state.full.emails.add(m.id))
    }
    state.loadedAt = Date.now()
    if (state.auth === 'ready') loadSystemNotices()
    // Neues Profilfoto bei jemandem im Team: Links nachladen (38_profilfotos.sql)
    if (state.auth === 'ready' && state.db.team_members.some((t) => t.foto && !t.foto.startsWith('data:') && !state.avatarUrls[t.foto])) loadAvatarUrls()
    emit()
    if (state.auth === 'ready') refreshFollowUp()
    saveDeviceSoon()
    return true
  } catch (err) {
    if (throwErrors) throw err
    if (!opts.quiet) toast(errorText(err), { error: true })
    return false
  }
}

// ------------------------------------------------------------
// Verlauf und Marke „Neu“
// ------------------------------------------------------------
export async function loadFlags() {
  // Ohne Verlauf (zum Beispiel 03_verlauf.sql oder 04_zustaendig.sql noch nicht ausgeführt)
  // gibt es einfach keine Marken und kein „seit“ bei „Von dir vergeben“
  // Ohne 43_team_kachel.sql gibt es „Dir neu gegeben“ einfach noch nicht
  const [flags, handovers, given] = await Promise.all([
    api.cardFlags().catch(() => []),
    api.handovers().catch(() => []),
    api.cardGiven ? api.cardGiven().catch(() => []) : [],
  ])
  state.flags = new Map((flags || []).map((r) => [r.card_id, r]))
  state.handovers = new Map((handovers || []).map((r) => [r.card_id, r]))
  state.given = new Map((given || []).map((r) => [r.card_id, r]))
}
// Mir seit meinem letzten Blick gegeben (Kachel „Team“): { actor, at, art } oder null
export const givenToMe = (cardId) => (state.given && state.given.get(cardId)) || null
export const isNew = (cardId) => !!(state.flags.get(cardId) || {}).is_new
// Jemand anderes als ich ist zuständig (dann zeigen Karten und Listen ein Kürzel)
export const assignedToOther = (card) => !!card.assignee && norm(card.assignee) !== norm(myEmail())
export const flagOf = (cardId) => state.flags.get(cardId) || null
export const lastHandover = (cardId) => state.handovers.get(cardId) || null
export const isMentioned = (cardId) => !!(state.flags.get(cardId) || {}).mentioned

// ------------------------------------------------------------
// Angeheftete Deals (47_angeheftet.sql, Wunsch vom 27.11.2026)
// ------------------------------------------------------------
// Jede Person heftet für sich an. Gezeigt als Verweis in der passenden eigenen Pipeline
// (pinsInProject()) und in der Übersicht unter „Team“, wenn es Neues gibt. Ohne die SQL-Datei liefert api.pins() eine leere Liste.
export async function loadPins() {
  if (isGuest() || !api.pins) {
    state.pins = new Map()
    return
  }
  try {
    const rows = (await api.pins()) || []
    state.pins = new Map(rows.map((r) => [r.card_id, r]))
  } catch {
    state.pins = new Map()
  }
}
export const isPinned = (cardId) => state.pins.has(cardId)
export async function togglePin(cardId) {
  const was = state.pins.get(cardId)
  const next = new Map(state.pins)
  if (was) next.delete(cardId)
  else next.set(cardId, { card_id: cardId, created_at: new Date().toISOString() })
  state.pins = next
  emit()
  try {
    if (was) await api.unpin(cardId)
    else await api.pin(cardId)
    const target = was ? null : pinTargetProject(getCard(cardId))
    toast(was ? t('Gelöst') : target ? t('Angeheftet. Du siehst ihn auch in deiner Pipeline „{name}“.', { name: target.name }) : t('Angeheftet'))
  } catch (err) {
    const back = new Map(state.pins)
    if (was) back.set(cardId, was)
    else back.delete(cardId)
    state.pins = back
    emit()
    toast(errorText(err), { error: true })
  }
}
// Angeheftete Deals zum Anzeigen, zuletzt angeheftet zuerst. Erledigte und archivierte fallen
// heraus, wenn sie seit 30 Tagen unverändert sind (gelöst wird dabei nichts).
const PIN_KEEP_MS = 30 * 24 * 3600 * 1000
export function pinnedCards() {
  const byIdCards = new Map(state.db.cards.map((c) => [c.id, c]))
  const now = Date.now()
  return [...state.pins.values()]
    .map((p) => ({ pin: p, card: byIdCards.get(p.card_id) }))
    .filter(({ card }) => card && (isOpen(card) || now - Date.parse(card.updated_at || 0) < PIN_KEEP_MS))
    .sort((a, b) => String(b.pin.created_at).localeCompare(String(a.pin.created_at)))
    .map(({ card }) => card)
}

// Wo ein angehefteter Deal zusätzlich steht (Wunsch vom 02.12.2026, ersetzt den Streifen oben):
// als Verweis in der passenden eigenen Pipeline. Original in einer internen Pipeline: im eigenen
// „Intern <Name>“. Original in einer Sales-Pipeline: in der eigenen Sales-Pipeline („Vertrieb
// <Name>“), gibt es keine, im eigenen „Intern <Name>“. Steht das Original schon dort, kein Verweis.
export function pinTargetProject(card, email = myEmail()) {
  if (!card || !email) return null
  const origin = getProject(card.project_id)
  const words = ownWords(email, memberName(email))
  const intern = internProjectOf(email)
  const sales = activeProjects().find((p) => projectArea(p) === 'sales' && isOwnProject(p, words)) || null
  const target = projectArea(origin) === 'intern' ? intern : sales || intern
  return target && target.id !== card.project_id ? target : null
}
// Spalte in der Ziel-Pipeline: dieselbe Art wie beim Original, sonst die erste Spalte. Wandert das
// Original weiter, wandert der Verweis mit, weil er nur ein Verweis ist.
export function pinStageIn(card, projectId) {
  const list = stagesOf(projectId)
  const kind = cardKind(card)
  return list.find((s) => s.kind === kind) || list[0] || null
}
// Angeheftete Deals, die in dieser Pipeline als Verweis stehen: [{ card, stage }]. Die 30-Tage-Regel
// für Erledigtes und Archiviertes gilt wie bisher (pinnedCards()). Gäste haben keine.
export function pinsInProject(projectId) {
  if (isGuest() || !projectId) return []
  return pinnedCards()
    .filter((card) => {
      const target = pinTargetProject(card)
      return target && target.id === projectId
    })
    .map((card) => ({ card, stage: pinStageIn(card, projectId) }))
    .filter((x) => x.stage)
}

// ------------------------------------------------------------
// Aktivitäten, die mir jemand anderes gegeben hat (Übersicht, „Team“, „Dir neu gegeben“)
// ------------------------------------------------------------
// Neu, solange ich sie nicht gesehen habe: an einem Deal, bis ich den Deal öffne (der Verlauf
// hat seit dem Anlegen einen ungesehenen Eintrag), ohne Deal, bis ich sie anklicke. Gesehen
// merkt sich nutzer_einstellungen.werte.aktivitaeten_gesehen (nur Kennungen, höchstens 200).
// Nur die letzten 14 Tage, damit beim ersten Mal keine alten auftauchen.
const GIVEN_ACT_DAYS = 14
const SEEN_ACT_MAX = 200
export function givenActivities() {
  if (isGuest() || !state.me) return []
  const me = norm(myEmail())
  const seen = new Set(state.prefs.aktivitaeten_gesehen || [])
  const since = Date.now() - GIVEN_ACT_DAYS * 24 * 3600 * 1000
  const cards = new Map(state.db.cards.map((c) => [c.id, c]))
  return allActivities().filter((a) => {
    if (a.erledigt_at || norm(a.zustaendig || '') !== me || !a.created_by || norm(a.created_by) === me || seen.has(a.id)) return false
    const created = Date.parse(a.created_at || 0)
    if (!(created >= since)) return false
    if (!a.card_id) return true
    const card = cards.get(a.card_id)
    if (!card || !isOpen(card)) return false
    const flag = state.flags.get(a.card_id)
    return !!flag && Date.parse(flag.last_change || 0) >= created - 1000
  })
}
export function markActivitiesSeen(ids) {
  if (!ids.length) return
  const old = (state.prefs.aktivitaeten_gesehen || []).filter((x) => !ids.includes(x))
  savePrefs({ aktivitaeten_gesehen: [...ids, ...old].slice(0, SEEN_ACT_MAX) })
}

// Öffnen einer Karte: „gesehen“ setzen. Klappt das nicht, still weitermachen.
// Aktivitäten an dieser Karte, die mir jemand gegeben hat, gelten damit auch als gesehen.
export async function markCardSeen(cardId) {
  const acts = givenActivities().filter((a) => a.card_id === cardId).map((a) => a.id)
  if (state.flags.has(cardId)) {
    state.flags.delete(cardId)
    if (state.given) state.given.delete(cardId)
    emit()
  }
  if (acts.length) markActivitiesSeen(acts)
  try {
    await api.markSeen(cardId, myEmail())
  } catch {
    // nicht kritisch
  }
}

// Zuständig ändern. Bekommt ein Gast die Aufgabe von einem Teammitglied, teilt die
// Datenbank sie automatisch mit ihm (04_zustaendig.sql). Dann die Freigaben neu laden
// und Bescheid geben.
export function assignCard(card, email) {
  return saveCardPatch(card, { assignee: email || null })
}

// Mehrere Felder eines Deals in einem Schritt speichern (Knopf „Speichern“ im Deal-Fenster, App
// Version 63). Mit neuer Zuständigkeit wie assignCard(): Übergabe merken, ein Gast sieht den Deal
// danach automatisch (die Datenbank teilt ihn, die App lädt die Freigaben nach).
export async function saveCardPatch(card, patch) {
  const withAssignee = Object.prototype.hasOwnProperty.call(patch, 'assignee')
  const target = withAssignee && patch.assignee ? norm(patch.assignee) : null
  const guest = target && !isGuest() && state.db.team_members.find((t) => norm(t.email) === target && t.role === 'gast')
  const willShare = guest && !sharesOf(card.id).some((s) => norm(s.email) === target)
  if (withAssignee) state.handovers.set(card.id, { card_id: card.id, actor: norm(myEmail()), at: new Date().toISOString(), assignee: target })
  const saved = await update('cards', card.id, patch)
  if (saved && willShare) {
    await refreshCardShares(card.id)
    toast(t('{name} sieht diese Karte jetzt auch.', { name: guest.name }))
  }
  return saved
}

// Freigaben einer Karte neu laden (nach automatischem Teilen durch die Datenbank)
export async function refreshCardShares(cardId) {
  try {
    const rows = await api.cardShares(cardId)
    state.db = { ...state.db, card_shares: [...state.db.card_shares.filter((s) => s.card_id !== cardId), ...rows] }
    emit()
  } catch {
    // Freigabe kommt spätestens beim nächsten Laden
  }
}

// Sieht dieser Gast die Karte schon (einzeln oder über das ganze Projekt)?
export function guestSeesCard(card, email) {
  const e = norm(email)
  return (
    state.db.card_shares.some((s) => s.card_id === card.id && norm(s.email) === e) ||
    (state.db.project_shares || []).some((s) => s.project_id === card.project_id && norm(s.email) === e)
  )
}

// Notiz speichern bzw. ändern. Erwähnt ein Teammitglied einen Gast, der die Karte
// noch nicht sieht, teilt die Datenbank sie automatisch (06_erwaehnungen.sql).
export async function saveNote(fields, noteId = null) {
  const card = fields.card_id ? getCard(fields.card_id) : noteId ? getCard((state.db.notes.find((n) => n.id === noteId) || {}).card_id) : null
  const newGuests =
    card && !isGuest() && !fields.internal
      ? (fields.mentions || [])
          .map((m) => state.db.team_members.find((t) => norm(t.email) === norm(m) && t.role === 'gast' && t.active))
          .filter((g) => g && !guestSeesCard(card, g.email))
      : []
  const saved = noteId ? await update('notes', noteId, fields) : await insert('notes', fields)
  if (saved && newGuests.length) {
    await refreshCardShares(card.id)
    newGuests.forEach((g) => toast(t('{name} sieht diese Karte jetzt auch.', { name: g.name })))
  }
  return saved
}

// ------------------------------------------------------------
// Dateien an Aufgaben (07_dateien.sql): Bucket „dateien“, Pfad karten/<ID>/<Zeit>-<Name>
// ------------------------------------------------------------
export const MAX_FILE_BYTES = 25 * 1024 * 1024

export async function listCardFiles(cardId) {
  try {
    return await api.listFiles(cardId)
  } catch {
    return null
  }
}

// Hochladen, danach Verlaufseintrag. Gibt true zurück, wenn es geklappt hat.
export async function uploadCardFile(cardId, file) {
  if (file.size > MAX_FILE_BYTES) {
    toast(t('„{name}“ ist größer als 25 MB und wurde nicht hochgeladen. Bitte verkleinern oder als Link in eine Notiz schreiben.', { name: file.name }), { error: true })
    return false
  }
  const path = `karten/${cardId}/${Date.now()}-${safeFileName(file.name)}`
  try {
    await api.uploadFile(path, file)
  } catch (err) {
    toast(t('„{name}“ ließ sich nicht hochladen. {err}', { name: file.name, err: uploadErrorText(err) }), { error: true })
    return false
  }
  try {
    await api.logFile(cardId, file.name)
    state.historyTick++
  } catch {
    // Datei ist da, nur der Verlaufseintrag fehlt
  }
  state.filesTick++
  emit()
  return true
}

function uploadErrorText(err) {
  const msg = String((err && err.message) || '')
  if (/exceeded|too large|413/i.test(msg)) return t('Die Datei ist zu groß.')
  if (/row-level security|403|Unauthorized/i.test(msg)) return t('Dafür fehlt dir die Berechtigung.')
  if (/Bucket not found/i.test(msg)) return t('Der Speicher ist noch nicht eingerichtet (07_dateien.sql).')
  return errorText(err)
}

// Öffnen: das Fenster sofort beim Tippen öffnen und den Link erst danach hineinladen,
// sonst stoppt der Popup-Blocker auf dem iPhone das Fenster
export async function openCardFile(path) {
  if (isDemo) {
    toast(t('Im Demo-Modus haben Dateien keinen Inhalt.'))
    return
  }
  const win = window.open('', '_blank')
  try {
    const url = await api.fileUrl(path)
    if (win) win.location.href = url
    else window.location.href = url
  } catch (err) {
    if (win) win.close()
    toast(t('Die Datei ließ sich nicht öffnen. {err}', { err: errorText(err) }), { error: true })
  }
}

// Datei vom Deal als Anhang einer Mail (File mit Namen ohne Zeitstempel)
export async function cardFileAsFile(path, name) {
  const blob = await api.downloadFile(path)
  const fileName = name || path.split('/').pop().replace(/^\d+-/, '')
  const type = blob.type || (/\.pdf$/i.test(fileName) ? 'application/pdf' : 'application/octet-stream')
  return new File([blob], fileName, { type })
}
// Mailfenster mit einer Datei vom Deal als Anhang, an den Kontakt des Deals. onSent läuft nach dem Senden.
export async function mailCardFile({ card, path, name, to, betreff = '', text = '', onSent = null }) {
  let file
  try {
    file = await cardFileAsFile(path, name)
  } catch (err) {
    toast(t('Die Datei ließ sich nicht laden. {err}', { err: errorText(err) }), { error: true })
    return
  }
  const person = card && card.person_id ? getPerson(card.person_id) : null
  const address = to || (person && (person.emails || [])[0]) || ''
  openDialog({ kind: 'mail-compose', mode: 'neu', to: address, betreff, text, files: [file], onSent })
}

// ------------------------------------------------------------
// Angebote (81_angebote.sql): Nummer, Version und Status setzt die Datenbank. Die App zeigt sie am
// Deal, öffnet das PDF, schickt es per Mail und setzt den Status. Angelegt werden Angebote über Claude.
// ------------------------------------------------------------
export const OFFER_STATUS = ['entwurf', 'freigegeben', 'versendet', 'angenommen', 'abgelehnt', 'abgelaufen']
export const offersOfCard = (cardId) =>
  (state.db.angebote || [])
    .filter((a) => a.card_id === cardId)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || (b.version || 0) - (a.version || 0))
export const setOfferStatus = (offer, status) => update('angebote', offer.id, { status })
// Wer ein Angebot ändern darf: wie Wert und Status (can_see_sales())
export const canEditOffer = (offer) => !isGuest() && canEditSales(offer.owner)
// Freigabe nötig (wie tg_angebote_vorher() in 83_sonderkonditionen.sql): Sonderkondition nur Personen mit
// dem Merkmal, Aktien laut produkt_kategorien.freigabe_durch, beides zusammen braucht beides
export function offerApprovers(offer) {
  const cats = (state.db.produkt_kategorien || []).filter((c) => c.freigabe_noetig && (offer.kategorien || []).includes(c.id))
  const byCat = [...new Set(cats.flatMap((c) => c.freigabe_durch || []).map(norm))]
  if (!offer.sonderkondition) return byCat
  const special = specialPricePeople().map((t) => norm(t.email))
  return byCat.length ? special.filter((e) => byCat.includes(e)) : special
}
export const offerNeedsApproval = (offer) => offerApprovers(offer).length > 0 && !offer.freigegeben_at
// Angebot per Mail: PDF als Anhang, Betreff aus dem Angebot, nach dem Senden Status „versendet“
export function mailOffer(offer) {
  const card = getCard(offer.card_id)
  if (!offer.datei_pfad) return toast(t('Zu diesem Angebot liegt noch kein PDF am Deal.'), { error: true })
  if (offerNeedsApproval(offer)) return toast(t('Dieses Angebot geht erst nach der Freigabe raus.'), { error: true })
  return mailCardFile({
    card,
    path: offer.datei_pfad,
    name: offer.datei_name,
    to: offer.empfaenger_email || '',
    // Betreff geht in die gesendete Mail und bleibt deutsch
    betreff: offer.mail_betreff || `Ihr Angebot ${offer.nummer}`,
    onSent: () => {
      if (['entwurf', 'freigegeben'].includes(offer.status)) setOfferStatus(offer, 'versendet')
    },
  })
}

// PDF zu einem Angebot hochladen (Befund vom 13.12.2026: bei keinem der ersten Angebote kam das PDF aus
// Claude im Speicher an, eingetragen war nur der Name). Fehlt die eingetragene Datei, landet das PDF
// genau unter diesem Pfad, sonst unter einem neuen, und das Angebot zeigt dann darauf.
export async function uploadOfferPdf(offer, file) {
  if (!file) return false
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    toast(t('Bitte ein PDF auswählen.'), { error: true })
    return false
  }
  if (file.size > MAX_FILE_BYTES) {
    toast(t('„{name}“ ist größer als 25 MB und wurde nicht hochgeladen. Bitte verkleinern oder als Link in eine Notiz schreiben.', { name: file.name }), { error: true })
    return false
  }
  const pdf = file.type === 'application/pdf' ? file : new File([file], file.name, { type: 'application/pdf' })
  const present = await listCardFiles(offer.card_id)
  const missing = !!(offer.datei_pfad && present && !present.some((f) => f.path === offer.datei_pfad))
  const freshPath = () => `karten/${offer.card_id}/${Date.now()}-${safeFileName(file.name)}`
  let path = missing ? offer.datei_pfad : freshPath()
  try {
    await api.uploadFile(path, pdf)
  } catch (err) {
    // Liegt unter dem Pfad doch schon etwas, kommt das neue PDF unter einen eigenen Pfad
    if (!(missing && /exists|duplicate|409/i.test(String((err && err.message) || '')))) {
      toast(t('„{name}“ ließ sich nicht hochladen. {err}', { name: file.name, err: uploadErrorText(err) }), { error: true })
      return false
    }
    path = freshPath()
    try {
      await api.uploadFile(path, pdf)
    } catch (err2) {
      toast(t('„{name}“ ließ sich nicht hochladen. {err}', { name: file.name, err: uploadErrorText(err2) }), { error: true })
      return false
    }
  }
  if (path !== offer.datei_pfad) {
    const saved = await update('angebote', offer.id, { datei_pfad: path, datei_name: String(file.name).slice(0, 200) })
    if (!saved) {
      state.filesTick++
      emit()
      return false
    }
  }
  try {
    await api.logFile(offer.card_id, file.name)
    state.historyTick++
  } catch {
    // PDF ist da, nur der Verlaufseintrag fehlt
  }
  state.filesTick++
  emit()
  toast(t('PDF zu Angebot {nr} hochgeladen.', { nr: offer.nummer }))
  return true
}

export async function deleteCardFile(path) {
  try {
    await api.removeFile(path)
    state.filesTick++
    emit()
    return true
  } catch (err) {
    toast(t('Die Datei ließ sich nicht löschen. {err}', { err: errorText(err) }), { error: true })
    return false
  }
}

// ------------------------------------------------------------
// Mail-Vorlagen (59_mail_vorlagen.sql, Wunsch vom 05.12.2026)
// ------------------------------------------------------------
// Eigene Vorlagen sieht und pflegt nur, wem sie gehören. Gemeinsame lesen alle im Team, pflegen nur
// Admins (die Datenbank prüft das selbst). Gäste haben keine. Geladen wird beim ersten Bedarf.
export async function loadTemplates({ force = false } = {}) {
  if (isGuest() || !api || !api.templatesList) return
  if (state.templates.list && !force) return
  try {
    const list = await api.templatesList()
    state.templates = { list: sortTemplates(list || []), missing: list === null }
  } catch (err) {
    if (!state.templates.list) state.templates = { list: [], missing: false }
    toast(errorText(err), { error: true })
  }
  emit()
}
// Speichern: neu oder geändert. Gibt die gespeicherte Vorlage zurück oder wirft den Fehler weiter
// (der Dialog zeigt ihn an).
export async function saveTemplate(tpl) {
  const isNew = !tpl.id
  const row = { titel: tpl.titel, betreff: tpl.betreff || '', text: tpl.text || '', gemeinsam: !!tpl.gemeinsam }
  if (!isNew) row.id = tpl.id
  const saved = await api.templateSave(row, isNew)
  const list = state.templates.list || []
  state.templates = { ...state.templates, list: sortTemplates(isNew ? [...list, saved] : list.map((x) => (x.id === saved.id ? saved : x))) }
  emit()
  return saved
}
export async function deleteTemplate(tpl) {
  try {
    await api.templateDelete(tpl.id)
    state.templates = { ...state.templates, list: (state.templates.list || []).filter((x) => x.id !== tpl.id) }
    emit()
    toast(t('Vorlage gelöscht.'))
    return true
  } catch (err) {
    toast(t('Die Vorlage ließ sich nicht löschen. {err}', { err: errorText(err) }), { error: true })
    return false
  }
}
// Werte für die Platzhalter: Kontakt und Firma zur ersten Empfängeradresse, Terminlink des
// Absender-Postfachs, eigener Name aus dem Team
export function templateContext(toAddresses, fromBox) {
  const first = String(toAddresses || '').split(/[,;]/).map((a) => a.trim()).find(Boolean) || ''
  const person = first ? personByEmail(first) : null
  const org = person && person.org_id ? getOrg(person.org_id) : null
  const self = (state.db.team_members || []).find((m) => norm(m.email) === norm(myEmail()))
  return { person, values: templateValues({ person, org, terminlink: terminLinkFor(fromBox), myName: (self && self.name) || '' }) }
}

// ------------------------------------------------------------
// Seite „beQ intern“ (48_intern.sql, Wunsch vom 02.12.2026)
// ------------------------------------------------------------
// Links und Dateien für das ganze Team. Lesen alle im Team, pflegen nur Admins (die Datenbank
// prüft das selbst). Gäste sehen die Seite nicht. Geladen wird erst beim Öffnen der Seite.
export const INTERN_AREAS = ['Vertrieb', 'Marketing', 'Vorlagen', 'Dateien', 'Tools', 'Organisation']
const INTERN_IMAGE_SECONDS = 3600
export async function loadIntern() {
  if (isGuest() || !api || !api.internList) return
  try {
    const list = await api.internList()
    state.intern = { ...state.intern, list: list || [], missing: list === null }
    emit()
    await loadInternImages()
  } catch (err) {
    if (!state.intern.list) state.intern = { ...state.intern, list: [] }
    emit()
    toast(errorText(err), { error: true })
  }
}
// Signierte Links der Vorschaubilder, eine Stunde gültig. Neu geholt wird nur, was fehlt oder in
// den nächsten 5 Minuten abläuft, damit die Bilder nicht bei jedem Öffnen neu laden.
async function loadInternImages() {
  const now = Date.now()
  const urls = state.intern.urls
  const need = (state.intern.list || []).map((e) => e.bild_pfad).filter((p) => p && !(urls[p] && urls[p].until > now + 5 * 60 * 1000))
  if (!need.length) return
  try {
    const got = await api.internUrls([...new Set(need)], INTERN_IMAGE_SECONDS)
    const until = now + INTERN_IMAGE_SECONDS * 1000
    const next = { ...state.intern.urls }
    Object.entries(got).forEach(([p, url]) => (next[p] = { url, until }))
    state.intern = { ...state.intern, urls: next }
    emit()
  } catch {
    // Ohne Link zeigt die Kachel das Symbol statt des Bildes
  }
}
export const internImageUrl = (path) => (path && state.intern.urls[path] ? state.intern.urls[path].url : null)

function internUploadError(err) {
  const msg = String((err && err.message) || '')
  if (/exceeded|too large|413/i.test(msg)) return t('Die Datei ist zu groß.')
  if (/Bucket not found/i.test(msg)) return t('Der Speicher ist noch nicht eingerichtet (48_intern.sql).')
  if (/row-level security|403|Unauthorized/i.test(msg)) return t('Dafür fehlt dir die Berechtigung.')
  return errorText(err)
}

// Speichern (nur Admins). Erst Datei und Bild hochladen (die Kennung kommt aus der App), dann den
// Eintrag schreiben. Geht das schief, fliegen die neuen Dateien wieder raus. Danach löscht die App
// ersetzte Fassungen und ein entferntes Bild. Gibt den gespeicherten Eintrag zurück oder wirft
// eine Meldung für den Dialog.
export async function saveInternEntry(entry, { file = null, image = null, removeImage = false } = {}) {
  const old = entry.id ? (state.intern.list || []).find((x) => x.id === entry.id) || null : null
  const id = old ? old.id : uid()
  const stamp = Date.now()
  const row = {
    id,
    titel: entry.titel,
    beschreibung: entry.beschreibung || null,
    art: entry.art,
    url: entry.url || null,
    bereich: entry.bereich || null,
    stichworte: entry.stichworte || [],
    sort: entry.sort === '' || entry.sort == null ? null : Number(entry.sort),
    datei_pfad: old ? old.datei_pfad : null,
    datei_name: old ? old.datei_name : null,
    datei_groesse: old ? old.datei_groesse : null,
    datei_typ: old ? old.datei_typ : null,
    bild_pfad: old ? old.bild_pfad : null,
  }
  const uploaded = []
  const fail = (text) => Object.assign(new Error(text), { code: 'meldung' })
  if (entry.art === 'datei' && file && file.size > MAX_FILE_BYTES) throw fail(t('„{name}“ ist größer als 25 MB. Bitte verkleinern oder als Link eintragen.', { name: file.name }))
  if (entry.art === 'datei' && !file && !row.datei_pfad) throw fail(t('Bitte eine Datei auswählen.'))
  try {
    if (entry.art === 'datei' && file) {
      const path = `${id}/${stamp}-${safeFileName(file.name)}`
      try {
        await api.internUpload(path, file, file.type)
      } catch (err) {
        throw fail(t('„{name}“ ließ sich nicht hochladen. {err}', { name: file.name, err: internUploadError(err) }))
      }
      uploaded.push(path)
      Object.assign(row, { datei_pfad: path, datei_name: file.name, datei_groesse: file.size, datei_typ: file.type || null })
    }
    if (entry.art === 'link') Object.assign(row, { datei_pfad: null, datei_name: null, datei_groesse: null, datei_typ: null })
    if (image) {
      const path = `${id}/bild-${stamp}.jpg`
      try {
        await api.internUpload(path, image, 'image/jpeg')
      } catch (err) {
        throw fail(t('Das Vorschaubild ließ sich nicht hochladen. {err}', { err: internUploadError(err) }))
      }
      uploaded.push(path)
      row.bild_pfad = path
    } else if (removeImage) row.bild_pfad = null
    const saved = await api.internSave(row, !old)
    // Ersetzte Fassung und altes Bild löschen (klappt das nicht, bleiben sie nur im Speicher liegen)
    const stale = old ? [old.datei_pfad, old.bild_pfad].filter((p) => p && p !== saved.datei_pfad && p !== saved.bild_pfad) : []
    if (stale.length) api.internRemoveFiles(stale).catch(() => {})
    const list = state.intern.list || []
    state.intern = { ...state.intern, list: old ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved] }
    emit()
    loadInternImages()
    return saved
  } catch (err) {
    if (uploaded.length) api.internRemoveFiles(uploaded).catch(() => {})
    throw err
  }
}

// Löschen (nur Admins): erst den Eintrag, dann Datei und Bild
export async function deleteInternEntry(entry) {
  await api.internDelete(entry.id)
  const paths = [entry.datei_pfad, entry.bild_pfad].filter(Boolean)
  if (paths.length) api.internRemoveFiles(paths).catch(() => {})
  state.intern = { ...state.intern, list: (state.intern.list || []).filter((x) => x.id !== entry.id) }
  emit()
}

// Datei öffnen über einen signierten Link, 10 Minuten gültig. Das Fenster öffnet sofort beim
// Tippen, der Link kommt danach (sonst stoppt der Popup-Blocker auf dem iPhone das Fenster).
export async function openInternFile(entry) {
  if (isDemo) {
    toast(t('Im Demo-Modus haben Dateien keinen Inhalt.'))
    return
  }
  const win = window.open('', '_blank')
  if (win) win.opener = null
  try {
    const url = await api.internFileUrl(entry.datei_pfad, entry.datei_name, entry.datei_typ)
    if (win) win.location.href = url
    else window.location.href = url
  } catch (err) {
    if (win) win.close()
    toast(t('Die Datei ließ sich nicht öffnen. {err}', { err: errorText(err) }), { error: true })
  }
}

export async function fetchCardEvents(cardId) {
  try {
    return await api.cardEvents(cardId)
  } catch {
    return null
  }
}
// Tätigkeitsbericht (ui/report.js, nur Admins): Verlauf einer Person im Zeitraum. Fehler gehen an die Seite.
export const fetchReportEvents = (email, startIso, endIso) => api.reportEvents(email, startIso, endIso)
export const fetchReportMeetings = (startIso, endIso) => api.reportMeetings(startIso, endIso)
// Tätigkeitsbericht, Termine aus Kalendern (Wunsch vom 15.12.2026): alle Termine im Zeitraum, die ich
// sehen darf (Zugriffsregeln von events). Welche davon der Person gehören, rechnet calendarItems().
export const fetchReportCalendar = (startIso, endIso) => api.reportCalendar(startIso, endIso)
// Darf ich die Kalender dieser Person sehen? Wie can_see_calendar(): ich selbst, der Super-Admin und
// als Teamlead die Personen meines Sales-Teams. Andere Admins nicht (Entscheidung vom 09.11.2026).
export function canSeeCalendarsOf(email) {
  const who = norm(email)
  if (!who || isGuest()) return false
  if (who === norm(myEmail()) || isSuperAdmin()) return true
  const me = state.db.team_members.find((t) => norm(t.email) === norm(myEmail()))
  const other = state.db.team_members.find((t) => norm(t.email) === who)
  return !!(me && other && me.team_lead && me.sales_team && other.sales_team === me.sales_team)
}
// Adressen und eigene Hauptkalender einer Person: Anmeldeadresse und selbst verbundene Postfächer.
// Gemeinsam genutzte Postfächer (zugriff nicht leer, zum Beispiel das Sekretariat) zählen nicht als
// eigener Kalender, Termine daraus nur, wenn die Person dort Gast ist.
export function calendarScopeOf(email) {
  const who = norm(email)
  const boxes = (state.db.mailboxes || []).filter((b) => norm(b.owner) === who && !(b.zugriff || []).length)
  const own = [...new Set([who, ...boxes.map((b) => norm(b.address))])]
  return { own, main: own }
}

// Lange Texte (Zusammenfassung, Mailtext) erst beim Öffnen laden
export async function ensureFull(table, id) {
  if (!id || state.full[table].has(id)) return
  try {
    const row = await api.fetchRow(table, id)
    if (row) {
      state.full[table].add(id)
      replaceRow(table, row)
      state.db = { ...state.db }
      emit()
    }
  } catch (err) {
    toast(errorText(err), { error: true })
  }
}
export const searchMeetingSummaries = (q) => api.searchMeetingSummaries(q)

// Block aus dem alten CRM zu einem Kontakt (29_altcrm.sql, nur Team, nie Gäste), erst beim
// Aufklappen geladen. Liefert den Text, '' wenn es keinen gibt, null bei Fehler.
const altdatenCache = new Map()
export async function loadAltdaten(personId) {
  if (altdatenCache.has(personId)) return altdatenCache.get(personId)
  try {
    const text = (await api.fetchAltdaten(personId)) || ''
    altdatenCache.set(personId, text)
    return text
  } catch (err) {
    toast(errorText(err), { error: true })
    return null
  }
}

// ------------------------------------------------------------
// Postfächer und Kalender (10_postfaecher.sql)
// ------------------------------------------------------------
// Startet die Anmeldung bei Google. Google schickt danach zurück nach #/einstellungen?postfach=…
export async function connectMailbox() {
  try {
    const url = await api.connectMailbox()
    // Im Demo-Modus ändert sich nur der Teil hinter #, deshalb vorher neu laden
    if (isDemo) await reload()
    location.href = url
  } catch (err) {
    toast(errorText(err), { error: true })
  }
}

// Rückkehr von Google mit einem fremden Konto (95_postfach_bestaetigen.sql): bestätigen, nur aus dem
// Browser, in dem das Verbinden gestartet wurde. Gibt { ok, adresse, mail, kalender, grund } zurück.
export async function confirmMailbox(id, key) {
  if (!api.confirmMailbox) return { ok: false, grund: 'google' }
  try {
    const r = await api.confirmMailbox(id, key)
    if (r && r.ok) await reload()
    return r || { ok: false, grund: 'google' }
  } catch (err) {
    return { ok: false, grund: 'speichern', text: errorText(err) }
  }
}

// Trennen, auf Wunsch mit den bisherigen Mails und Terminen aus diesem Postfach
export async function disconnectMailbox(box, deleteData = false) {
  try {
    await api.disconnectMailbox(box.id, deleteData)
    toast(deleteData ? t('{address} ist getrennt, Mails und Termine daraus sind gelöscht.', { address: box.address }) : t('{address} ist getrennt.', { address: box.address }))
  } catch (err) {
    toast(errorText(err), { error: true })
  }
  await reload()
}

// ------------------------------------------------------------
// Postfach (14_postfach.sql, Dienste „google-mail“ und „google-abgleich“)
// ------------------------------------------------------------
// Aktiv verbundene Postfächer, die ich nutze: eigene und gemeinsame mit Zugriff (mailboxes.zugriff,
// 58_postfach_geteilt.sql). Daraus darf gelesen und gesendet werden.
export const hasMailboxAccess = (b) => !!b && (norm(b.owner) === norm(myEmail()) || (b.zugriff || []).map(norm).includes(norm(myEmail())))
export function myActiveMailboxes() {
  return (state.db.mailboxes || []).filter((b) => b.status === 'aktiv' && hasMailboxAccess(b))
}
export const isOwnMailbox = (address) => myActiveMailboxes().some((b) => b.address === norm(address))
// Nur selbst verbundene Postfächer: Löschen, Gemini und Fireflies bleiben beim Besitzer
export function myOwnedMailboxes() {
  const me = norm(myEmail())
  return (state.db.mailboxes || []).filter((b) => norm(b.owner) === me && b.status === 'aktiv')
}
export const isOwnedMailbox = (address) => myOwnedMailboxes().some((b) => b.address === norm(address))
export const isSharedMailbox = (address) => {
  const b = (state.db.mailboxes || []).find((x) => x.address === norm(address))
  return !!b && norm(b.owner) !== norm(myEmail()) && hasMailboxAccess(b)
}
// Wer außer dem Besitzer ein Postfach nutzt. Setzen nur Besitzer oder Super-Admin (postfach_zugriff_setzen()).
export async function setMailboxAccess(box, emails) {
  try {
    await api.setMailboxAccess(box.id, emails)
    toast(emails.length ? t('Zugriff gespeichert.') : t('Das Postfach nutzt jetzt nur noch, wer es verbunden hat.'))
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
  await reload()
  return true
}

// Mail senden. payload: von, an, cc, bcc, betreff, text, antwort_auf, dateien [{ name, mime, data }],
// verfolgen (Mail-Verfolgung, standardmäßig aus)
export async function sendMail(payload) {
  try {
    const result = await api.mailAction('senden', payload)
    const notes = []
    if (result && result.ohne_signatur) notes.push(t('ohne Signatur, Google hat sie gerade nicht geliefert'))
    if (result && result.verfolgt === false) notes.push(t('die Verfolgung ließ sich diesmal nicht einrichten'))
    toast(notes.length ? t('Mail gesendet, aber {notes}.', { notes: notes.join(t(', und ')) }) : payload.verfolgen ? t('Mail gesendet. Öffnen und Klicks siehst du an der Mail.') : t('Mail gesendet'))
    await reload()
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
}

// Signatur aus Gmail je Postfach, einmal je Sitzung geladen. Nur Text für die Vorschau, die
// Signatur mit Formatierung holt der Dienst beim Senden selbst.
const signatures = new Map()
export async function mailSignature(von) {
  if (!von) return { status: 'keine', text: '' }
  if (signatures.has(von)) return signatures.get(von)
  try {
    const r = await api.mailSignature(von)
    const value = r && r.vorhanden ? { status: 'da', text: r.text } : { status: 'keine', text: '' }
    signatures.set(von, value)
    return value
  } catch (err) {
    return { status: 'fehler', text: errorText(err) }
  }
}

// Mail-Verfolgung einer Mail (nur eigene gesendete, nur für den Absender, 27_mail_spur.sql)
export function spurFor(mail) {
  if (!mail || mail.direction !== 'out' || !mail.provider_id) return null
  return state.spuren.get(norm(mail.mailbox) + '|' + mail.provider_id) || null
}

// Mail in den Papierkorb von Gmail und aus dem CRM
export async function deleteMail(mail) {
  try {
    await api.mailAction('loeschen', { email_id: mail.id })
    state.db = { ...state.db, emails: state.db.emails.filter((m) => m.id !== mail.id), email_persons: state.db.email_persons.filter((x) => x.email_id !== mail.id) }
    emit()
    toast(t('Mail gelöscht. Sie liegt 30 Tage im Papierkorb von Gmail.'))
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
}

// Anhang holen: PDF, Bilder und Text im neuen Tab, alles andere herunterladen
// Anhänge öffnet jede Person nur aus ihren eigenen Postfächern (Frage 13, Entscheidung vom
// 07.11.2026: Nein). Die Mail muss in einem davon liegen, sonst steht nur der Dateiname da.
export function canOpenAttachments(mail) {
  const boxes = mail.mailboxes && mail.mailboxes.length ? mail.mailboxes : [mail.mailbox]
  return boxes.some((b) => isOwnMailbox(b))
}

// Im Browser öffnen nur diese Endungen, der Dienst liefert alles andere als Download
const INLINE_FILE = /\.(pdf|png|jpe?g|gif|webp|txt)$/i

export async function openMailAttachment(mail, attachment) {
  if (isDemo) {
    toast(t('Im Demo-Modus haben Anhänge keinen Inhalt.'))
    return
  }
  // Wie openCardFile: Fenster sofort öffnen und den Link danach hineinladen, sonst blockt es das iPhone
  const win = INLINE_FILE.test(attachment.name || '') ? window.open('', '_blank') : null
  try {
    const { url } = await api.mailAttachmentLink(mail.id, attachment.part)
    if (win) {
      win.opener = null
      win.location.href = url
    } else {
      // Alles andere über einen kurz eingefügten Link, der Dienst schickt die Datei als Download
      const a = document.createElement('a')
      a.href = url
      a.rel = 'noopener noreferrer'
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
  } catch (err) {
    if (win) win.close()
    toast(t('Der Anhang ließ sich nicht öffnen. {err}', { err: errorText(err) }), { error: true })
  }
}

// Weitere Kalender je Postfach (35_weitere_kalender.sql): Liste laden, einzeln ein- oder ausschalten
export async function loadMailboxCalendars() {
  try {
    state.mailboxCalendars = (await api.mailboxCalendars()) || []
  } catch {
    state.mailboxCalendars = []
  }
  emit()
}
export async function toggleMailboxCalendar(cal, on) {
  const before = state.mailboxCalendars
  state.mailboxCalendars = before.map((k) => (k.id === cal.id ? { ...k, aktiv: on } : k))
  emit()
  try {
    await api.setMailboxCalendar(cal.id, on)
  } catch (err) {
    state.mailboxCalendars = before
    emit()
    toast(t('Der Kalender ließ sich nicht umschalten. ') + errorText(err), { error: true })
    return false
  }
  if (on) {
    toast(t('„{name}“ kommt jetzt ins CRM.', { name: cal.name }))
    await syncNow()
  } else {
    toast(t('Termine aus „{name}“ sind aus dem CRM genommen. In Google bleibt alles.', { name: cal.name }))
    await reload()
  }
  return true
}

// Abonnierte Kalender (39_kalender_abos.sql): anlegen, umbenennen oder schalten, entfernen.
// Nach dem Anlegen gleich abgleichen, damit die Termine sofort da sind.
// Fehler kommen als Text zurück (für das Formular), sonst null.
export async function addCalendarSub(name, url) {
  let id
  try {
    id = await api.calendarSubAdd(name, url)
  } catch (err) {
    return errorText(err)
  }
  // Gleich abholen und nur über diesen Kalender berichten, nicht über Mails
  let res = null
  try {
    const result = await api.syncNow()
    res = (result.abos || []).find((a) => a.abo === id) || null
  } catch {
    res = null
  }
  await reload()
  const label = t('„{name}“', { name: name.trim() })
  if (res && res.fehler) toast(t('{label} ist abonniert, ließ sich aber noch nicht abholen: {err}', { label, err: res.fehler }), { error: true })
  else if (res) toast(res.termine === 1 ? t('{label} ist abonniert, 1 Termin.', { label }) : t('{label} ist abonniert, {n} Termine.', { label, n: res.termine || 0 }))
  else toast(t('{label} ist abonniert. Die Termine kommen mit dem nächsten Abgleich.', { label }))
  return null
}
export async function changeCalendarSub(id, patch) {
  try {
    await api.calendarSubChange(id, patch)
  } catch (err) {
    toast(t('Der Kalender ließ sich nicht ändern. ') + errorText(err), { error: true })
    return false
  }
  await reload()
  if (patch.aktiv === true) await syncNow()
  return true
}
export async function removeCalendarSub(id) {
  try {
    await api.calendarSubRemove(id)
  } catch (err) {
    toast(t('Der Kalender ließ sich nicht entfernen. ') + errorText(err), { error: true })
    return false
  }
  await reload()
  return true
}

// ------------------------------------------------------------
// Notizen von Gemini als Meeting (41_meeting_gemini.sql, lib/gemini.js)
// Nur aus eigenen Postfächern und nur auf Klick. Das Meeting ist privat (49_meeting_sichtbar.sql):
// sichtbar für die Person und die Teilnehmer des Termins, die im Team sind. Freigeben geht am Meeting.
// Passt ein Termin (gleicher Titel, Beginn bis 20 Stunden vor der Mail), kommen Zeit, Dauer und
// Teilnehmer von dort, bekannte Kontakte werden verknüpft. Dieselbe Mail wird nie zweimal zum Meeting.
// ------------------------------------------------------------
export const geminiExternalId = (mail) => 'gemini:' + (mail.message_id || mail.id)
export const geminiMeetingOf = (mail) => (state.db.meetings || []).find((m) => m.external_id === geminiExternalId(mail)) || null

export function geminiEventFor(mail, title) {
  const sent = Date.parse(mail.sent_at || '') || Date.now()
  return (
    state.db.events
      .filter((e) => {
        const start = Date.parse(e.start_at)
        return sameTitle(e.title, title) && start <= sent + 3600000 && start >= sent - 20 * 3600000
      })
      .sort((a, b) => Math.abs(sent - Date.parse(a.end_at || a.start_at)) - Math.abs(sent - Date.parse(b.end_at || b.start_at)))[0] || null
  )
}

export async function importGeminiMeeting(mail, opts = {}) {
  if (!isOwnedMailbox(mail.mailbox)) return { error: t('Übernehmen geht nur aus deinem eigenen Postfach.') }
  const existing = geminiMeetingOf(mail)
  if (existing) return { meeting: existing }
  const parsed = parseGeminiMail(mail)
  if (!parsed) return { error: t('In dieser Mail steht keine Zusammenfassung von Gemini.') }
  const ev = geminiEventFor(mail, parsed.title)
  const people = ev ? (ev.attendees || []).map(norm) : []
  const persons = [...new Set(people.map((a) => personByEmail(a)).filter(Boolean).map((p) => p.id))]
  const guestNames = new Map(((ev && ev.details && ev.details.gaeste) || []).map((g) => [norm(g.email), g.name]))
  const extra = people.filter((a) => !personByEmail(a) && !member(a)).map((a) => guestNames.get(a) || a)
  const minutes = ev && ev.end_at ? Math.round((Date.parse(ev.end_at) - Date.parse(ev.start_at)) / 60000) : null
  const self = norm(myEmail())
  const team = [...new Set(people.filter((a) => a !== self && member(a) && member(a).role !== 'gast'))]
  // Transkript aus dem verlinkten Google-Dokument, wenn die Person es am Postfach erlaubt hat
  const fetched = await fetchImport('gemini', mail)
  const meeting = await insert('meetings', {
    title: parsed.title,
    held_at: ev ? ev.start_at : mail.sent_at || new Date().toISOString(),
    duration_min: minutes && minutes > 0 && !ev.all_day ? minutes : null,
    summary: parsed.summary,
    action_items: parsed.nextSteps,
    extra_names: extra,
    source: 'gemini',
    external_id: geminiExternalId(mail),
    privat: true,
    teilnehmer_team: team,
    transkript: fetched.transkript || null,
    transkript_quelle: fetched.transkript ? 'gemini' : null,
  }, opts)
  if (!meeting) return { error: t('Das Meeting ließ sich nicht anlegen. Bitte gleich noch einmal versuchen.') }
  for (const personId of persons) await insert('meeting_persons', { meeting_id: meeting.id, person_id: personId }, opts)
  const deal = await autoLinkDeal(meeting, persons, opts)
  return { meeting, event: ev, deal, transkript: !!fetched.transkript, hinweis: fetched.hinweis || null, fehler: fetched.fehler || null }
}

// ------------------------------------------------------------
// Transkripte (50_meeting_transkript.sql, Dienst „meeting-import“)
// ------------------------------------------------------------
// Das Transkript lädt die App erst beim Aufklappen und merkt es sich je Meeting und Stand
// (transkript_at). Fireflies: eigener API-Schlüssel je Person, nie wieder angezeigt.
// Gemini: zusätzliches Google-Recht je eigenem Postfach. Gespeichert wird immer hier in der App,
// damit Zugriffsregeln, created_by und „privat“ greifen. Neue Meetings sind privat.
const transcriptCache = new Map()
export async function loadTranscript(meeting) {
  if (!meeting || !meeting.transkript_laenge) return ''
  const hit = transcriptCache.get(meeting.id)
  if (hit && hit.at === meeting.transkript_at) return hit.text
  try {
    const text = await api.fetchTranscript(meeting.id)
    if (text === null) return null
    transcriptCache.set(meeting.id, { at: meeting.transkript_at, text })
    return text
  } catch (err) {
    toast(errorText(err), { error: true })
    return null
  }
}
// Von Hand einfügen, ändern oder leeren (leer heißt kein Transkript)
export async function saveTranscript(meeting, text) {
  const value = String(text || '').trim() ? String(text) : null
  const saved = await update('meetings', meeting.id, { transkript: value })
  if (saved) transcriptCache.set(saved.id, { at: saved.transkript_at, text: value || '' })
  return saved
}

export async function loadTranscriptSources() {
  if (isGuest() || !api.firefliesConnected) return
  const before = state.transcriptSources
  const [fireflies, rights] = await Promise.all([api.firefliesConnected(), api.mailboxRights()])
  state.transcriptSources = { loaded: true, fireflies, rights: rights || [] }
  emit()
  // Gerade verbunden (Fireflies oder Gemini an einem weiteren Postfach): Transkripte gleich nachholen
  const geminiCount = (list) => (list || []).filter((r) => r.gemini).length
  if (before.loaded && ((fireflies === true && before.fireflies !== true) || geminiCount(rights) > geminiCount(before.rights))) autoImportMeetings()
}
// ---------- E-Mail bei neuen Deals (51_mail_hinweis.sql, Edge Function „mail-hinweis“) ----------
export async function loadMailNotice() {
  if (isGuest() || !api.mailNoticeStatus) return
  state.mailNotice = await api.mailNoticeStatus()
  emit()
}
// Führt eine Änderung aus, lädt danach den Stand neu. Gibt true oder false zurück.
async function mailNoticeRun(fn, done) {
  try {
    const out = await fn()
    if (done) toast(done)
    return out === undefined ? true : out
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  } finally {
    await loadMailNotice()
  }
}
export const switchMailNotice = (on) =>
  mailNoticeRun(() => api.mailNoticeSwitch(on), on ? t('Du bekommst ab jetzt eine E-Mail, wenn dir jemand einen Deal gibt.') : t('Keine E-Mails mehr bei neuen Deals.'))
export const mailNoticeOwnAddress = () => mailNoticeRun(() => api.mailNoticeOwn(), t('Die E-Mails gehen wieder an deine beQ-Adresse.'))
export const discardMailNoticeAddress = () => mailNoticeRun(() => api.mailNoticeDiscard())
export const sendMailNoticeCode = (address) =>
  mailNoticeRun(() => api.mailNoticeSendCode(String(address || '').trim()), isDemo ? t('Im Demo-Modus geht keine Mail raus. Der Code ist 123456.') : t('Code ist unterwegs. Schau in das Postfach dieser Adresse.'))
// true: bestätigt, false: Code falsch (Meldung kommt hier), null: Fehler
export async function confirmMailNotice(code) {
  const ok = await mailNoticeRun(() => api.mailNoticeConfirm(code))
  if (ok === true) toast(t('Adresse bestätigt. Die E-Mails bei neuen Deals gehen ab jetzt dorthin.'))
  return ok
}
export const geminiRightFor = (address) => (state.transcriptSources.rights || []).some((r) => r.gemini && norm(r.address) === norm(address))

// Fireflies-Schlüssel speichern. Gibt null zurück oder den Fehlertext für das Feld.
export async function saveFirefliesKey(key) {
  try {
    await api.setFirefliesKey(String(key || '').trim())
  } catch (err) {
    return errorText(err)
  }
  await loadTranscriptSources()
  toast(t('Fireflies ist verbunden. Den Schlüssel zeigt das CRM nicht mehr an.'))
  return null
}
export async function removeFirefliesKey() {
  try {
    await api.removeFirefliesKey()
    toast(t('Fireflies ist getrennt. Der Schlüssel ist gelöscht.'))
  } catch (err) {
    toast(errorText(err), { error: true })
  }
  await loadTranscriptSources()
}
// „Gemini-Transkripte lesen“: Google fragt nach der Zustimmung für Dokumente und schickt zurück
export async function enableGeminiTranscripts(address) {
  try {
    const url = await api.connectMailbox({ gemini: true, address })
    if (isDemo) await reload()
    location.href = url
  } catch (err) {
    toast(errorText(err), { error: true })
  }
}
export async function disableGeminiTranscripts(address) {
  try {
    await api.geminiOff(address)
    toast(t('Gemini-Transkripte für {box} sind aus. Bei Google entziehst du das Recht unter „Drittanbieter-Apps und -Dienste“.', { box: address }))
  } catch (err) {
    toast(errorText(err), { error: true })
  }
  await loadTranscriptSources()
}

// Dienst „meeting-import“ fragen. Fehler kommen als { fehler: Text }, damit das Übernehmen weitergeht.
async function fetchImport(action, mail) {
  try {
    return (await api.meetingImport(action, mail.id)) || {}
  } catch (err) {
    return { fehler: errorText(err) }
  }
}

// Hinweise des Dienstes als Text für die Person
const TRANSCRIPT_HINTS = {
  'kein-schluessel': 'Transkript nicht geholt: Fireflies ist noch nicht verbunden. Den API-Schlüssel trägst du in den Einstellungen ein.',
  'schluessel-ungueltig': 'Transkript nicht geholt: Fireflies hat deinen API-Schlüssel abgelehnt. Bitte in den Einstellungen einen neuen eintragen.',
  'nicht-gefunden': 'Transkript nicht geholt: Fireflies kennt dieses Meeting unter deinem Schlüssel nicht. Vielleicht gehört es zu einem anderen Fireflies-Konto.',
  'kein-recht': 'Transkript nicht geholt, in den Einstellungen erlauben oder einfügen.',
  'kein-zugriff-dokument': 'Transkript nicht geholt: Google lässt dieses Dokument mit deinem Postfach nicht lesen. Du kannst es am Meeting einfügen.',
  'dokument-fehlt': 'Transkript nicht geholt: Das Google-Dokument gibt es nicht mehr. Du kannst es am Meeting einfügen.',
  'kein-transkript': 'Transkript nicht geholt: Dazu gibt es noch kein Transkript. Du kannst es später holen oder am Meeting einfügen.',
  'kein-link': 'In der Mail steht kein Link zum Meeting.',
}
export const transcriptHint = (code) => (code && TRANSCRIPT_HINTS[code] ? t(TRANSCRIPT_HINTS[code]) : null)
// Führt der Hinweis zu den Einstellungen?
export const hintNeedsSettings = (code) => ['kein-schluessel', 'schluessel-ungueltig', 'kein-recht'].includes(code)

// Meeting aus einer Fireflies-Mail (Link app.fireflies.ai/view/…)
export const firefliesMeetingOf = (mail) => {
  const link = mail && firefliesId(mail.body)
  return link ? (state.db.meetings || []).find((m) => m.external_id === 'fireflies:' + link.id) || null : null
}
// Meetings übernimmt nur, wer das Postfach selbst verbunden hat (meeting-import prüft dasselbe)
const ownMail = (mail) => [mail.mailbox, ...(mail.mailboxes || [])].some((b) => b && isOwnedMailbox(b))

// Vorhandenes Meeting nur dort ergänzen, wo noch nichts steht (Transkript, Zusammenfassung, Action Items)
async function fillMeeting(meeting, data, source) {
  await ensureFull('meetings', meeting.id)
  const m = getMeeting(meeting.id) || meeting
  const patch = {}
  if (data.transkript && !m.transkript_laenge) {
    patch.transkript = data.transkript
    patch.transkript_quelle = source
  }
  if (data.zusammenfassung && !m.summary) patch.summary = data.zusammenfassung
  if (data.action_items && !m.action_items) patch.action_items = data.action_items
  if (!Object.keys(patch).length) return { meeting: m, unchanged: true, hinweis: data.hinweis || null, fehler: data.fehler || null }
  const saved = await update('meetings', m.id, patch)
  if (!saved) return { error: t('Das Meeting ließ sich nicht ergänzen. Bitte gleich noch einmal versuchen.') }
  return { meeting: saved, filled: true, transkript: !!patch.transkript, hinweis: data.hinweis || null }
}

export async function importFirefliesMeeting(mail, opts = {}) {
  if (!ownMail(mail)) return { error: t('Übernehmen geht nur aus deinem eigenen Postfach.') }
  const data = await fetchImport('fireflies', mail)
  if (data.fehler) return { error: data.fehler }
  if (!data.external_id) return { error: transcriptHint('kein-link') }
  const existing = (state.db.meetings || []).find((m) => m.external_id === data.external_id)
  if (existing) return fillMeeting(existing, data, 'fireflies')
  const self = norm(myEmail())
  // Ohne Fireflies-Schlüssel kommen keine Teilnehmer mit, dann wie bei Gemini aus dem Kalendertermin
  // mit gleichem Titel (sonst sähen Kollegen aus dem Meeting es nicht und legten es auch nicht an,
  // weil die external_id schon vergeben ist, Befund vom 16.12.2026)
  const title = data.titel || firefliesTitle(mail.subject, firefliesId(mail.body).title)
  const ev = (data.teilnehmer || []).length ? null : geminiEventFor(mail, title)
  const people = [...new Set((ev ? ev.attendees || [] : data.teilnehmer || []).map(norm).filter(Boolean))]
  const persons = [...new Set(people.map((a) => personByEmail(a)).filter(Boolean).map((p) => p.id))]
  const team = people.filter((a) => a !== self && member(a) && member(a).role !== 'gast')
  const extra = people.filter((a) => !personByEmail(a) && !member(a))
  const evMinutes = ev && ev.end_at && !ev.all_day ? Math.round((Date.parse(ev.end_at) - Date.parse(ev.start_at)) / 60000) : null
  const meeting = await insert('meetings', {
    title: title || t('Meeting'),
    held_at: data.datum || (ev && ev.start_at) || mail.sent_at || new Date().toISOString(),
    duration_min: data.dauer_min || (evMinutes > 0 ? evMinutes : null),
    summary: data.zusammenfassung || null,
    action_items: data.action_items || null,
    extra_names: extra,
    source: 'fireflies',
    external_id: data.external_id,
    privat: true,
    teilnehmer_team: team,
    transkript: data.transkript || null,
    transkript_quelle: data.transkript ? 'fireflies' : null,
  }, opts)
  if (!meeting) return { error: t('Das Meeting ließ sich nicht anlegen. Bitte gleich noch einmal versuchen.') }
  for (const personId of persons) await insert('meeting_persons', { meeting_id: meeting.id, person_id: personId }, opts)
  const deal = await autoLinkDeal(meeting, persons, opts)
  return { meeting, deal, transkript: !!data.transkript, hinweis: data.hinweis || null }
}

// Transkript zu einem schon übernommenen Meeting nachholen (Fireflies an der Mail, Gemini auch am Meeting)
export async function fetchTranscriptFor(meeting, mail) {
  const source = meetingImportSource(meeting)
  const box = mail || (source === 'gemini' && geminiMailOf(meeting))
  if (!box || !ownMail(box)) return { error: t('Die Mail dazu liegt nicht in deinem Postfach. Du kannst das Transkript am Meeting einfügen.') }
  const data = await fetchImport(source, box)
  if (data.fehler) return { error: data.fehler }
  if (!data.transkript) return { hinweis: data.hinweis || 'kein-transkript' }
  return fillMeeting(meeting, data, source)
}
// Woher ein Meeting übernommen ist, nach external_id (ein von Hand angelegtes Meeting, das mit einer
// Mail verknüpft wurde, behält source „manuell“, bekommt aber die external_id der Mail)
export const meetingImportSource = (meeting) =>
  String((meeting && meeting.external_id) || '').startsWith('fireflies:') || (meeting && meeting.source === 'fireflies') ? 'fireflies' : 'gemini'
// Mail von Gemini zu einem übernommenen Meeting (external_id = gemini:<Message-ID>)
export const geminiMailOf = (meeting) =>
  meeting && String(meeting.external_id || '').startsWith('gemini:')
    ? (state.db.emails || []).find((m) => geminiExternalId(m) === meeting.external_id && ownMail(m)) || null
    : null

// ------------------------------------------------------------
// Meetings aus Gemini und Fireflies von selbst übernehmen (Wunsch vom 02.12.2026, ersetzt die
// Entscheidung „nur auf Klick“ vom 24.11.2026, weil neue Meetings seit 49_meeting_sichtbar.sql
// privat sind). Beim Öffnen der App und danach alle 15 Minuten (nur bei sichtbarer Seite) wird jede
// Mail aus den eigenen Postfächern von Gemini (gemini-notes@google.com) und von Fireflies (Absender
// @fireflies.ai mit Link auf ein Meeting), die noch kein Meeting ist, genau wie mit dem Knopf
// übernommen: privat, sichtbar für mich und die Teilnehmer aus dem Team. Rückwirkend heißt: alle
// Mails, die der Abgleich schon geholt hat (beim ersten Mal 90 Tage). Eigenen Meetings aus Gemini
// oder Fireflies ohne Transkript holt es das Transkript nach, sobald das Recht da ist.
// Doppelte: Fireflies über external_id (gleich für alle), Gemini zusätzlich über ein sichtbares
// Gemini-Meeting mit gleichem Titel bis 3 Stunden daneben (Kollegen bekommen eigene Mails).
// Schalter nutzer_einstellungen.werte.meetings_auto (Standard an). Versuche ohne Ergebnis stehen in
// nutzer_einstellungen.werte.meetings_auto_versucht ({ Schlüssel: [Anzahl, Zeit] }, höchstens 300),
// damit dieselbe Mail nicht auf jedem Gerät und bei jedem Öffnen wieder gefragt wird:
// höchstens 3 Versuche, frühestens alle 24 Stunden. Erledigt heißt Anzahl 3.
// ------------------------------------------------------------
const AUTO_EVERY = 15 * 60000
const AUTO_MAX_RUN = 10
const AUTO_TRIES = 3
const AUTO_RETRY = 24 * 3600000
const AUTO_KEEP = 300
// Hinweise, bei denen ein neuer Versuch nichts bringt, solange die Person nichts ändert
const AUTO_WAIT_FOR_PERSON = ['kein-schluessel', 'schluessel-ungueltig', 'kein-recht']
export const meetingsAutoOn = () => state.prefs.meetings_auto !== false
export const isFirefliesSender = (mail) => /@fireflies\.ai$/i.test(String((mail && mail.from_email) || '').trim())
const mailBoxes = (mail) => [mail.mailbox, ...(mail.mailboxes || [])].filter(Boolean)
// ?demo&ohneauto: Demo ohne automatisches Übernehmen (für Tests, die den Knopf an der Mail prüfen)
const autoOff = () => isDemo && new URLSearchParams(location.search).has('ohneauto')
let autoRunning = false
let autoTimer = null

export function startMeetingAuto() {
  if (isGuest() || autoTimer || autoOff()) return
  autoTimer = setInterval(() => {
    if (document.visibilityState === 'visible') autoImportMeetings()
  }, AUTO_EVERY)
  autoImportMeetings()
}

// Meeting zum selben Termin, das schon im CRM steht (von Hand angelegt, aus der Mail eines Kollegen
// oder aus der anderen Quelle): gleicher Titel und Beginn bis 3 Stunden neben dem Termin, ohne
// passenden Termin bis 20 Stunden vor der Mail
function meetingTwin(title, mail, ev) {
  const sent = Date.parse(mail.sent_at || '') || Date.now()
  const at = ev ? Date.parse(ev.start_at) : null
  return (
    (state.db.meetings || []).find((m) => {
      if (!sameTitle(m.title, title)) return false
      const held = Date.parse(m.held_at)
      return at !== null ? Math.abs(held - at) <= 3 * 3600000 : held <= sent + 3600000 && held >= sent - 20 * 3600000
    }) || null
  )
}

// Eigenes Meeting ohne Herkunft mit der Mail verknüpfen: external_id setzen, Zusammenfassung,
// Action Items und Transkript nur dort, wo noch nichts steht
async function linkMeeting(meeting, mail, source) {
  await ensureFull('meetings', meeting.id)
  const m = getMeeting(meeting.id) || meeting
  const data = await fetchImport(source, mail)
  let extId = data.external_id
  let summary = data.zusammenfassung
  let next = data.action_items
  if (source === 'gemini') {
    const parsed = parseGeminiMail(mail) || {}
    extId = geminiExternalId(mail)
    summary = parsed.summary
    next = parsed.nextSteps
  }
  if (!extId) return { error: true }
  const patch = { external_id: extId }
  if (summary && !m.summary) patch.summary = summary
  if (next && !m.action_items) patch.action_items = next
  if (data.transkript && !m.transkript_laenge) {
    patch.transkript = data.transkript
    patch.transkript_quelle = source
  }
  const saved = await update('meetings', m.id, patch, { quiet: true })
  return saved ? { meeting: saved, transkript: !!patch.transkript, hinweis: data.hinweis || null } : { error: true }
}

// Mail im Hintergrund vollständig laden (ohne Meldung bei Fehlern)
async function fullMailQuiet(mail) {
  if (state.full.emails.has(mail.id)) return getEmail(mail.id) || mail
  try {
    const row = await api.fetchRow('emails', mail.id)
    if (!row) return null
    state.full.emails.add(mail.id)
    replaceRow('emails', row)
    return row
  } catch {
    return null
  }
}
const getEmail = (id) => (state.db.emails || []).find((m) => m.id === id) || null

// Gibt { imported, transcripts } zurück (für Tests und die Meldung)
export async function autoImportMeetings() {
  if (autoRunning || autoOff() || isGuest() || state.auth !== 'ready' || !state.prefsLoaded || !meetingsAutoOn() || !api.meetingImport) return { imported: 0, transcripts: 0 }
  autoRunning = true
  const tries = { ...(state.prefs.meetings_auto_versucht || {}) }
  let changed = false
  const note = (key, done) => {
    const old = tries[key]
    tries[key] = [done ? AUTO_TRIES : Math.min(AUTO_TRIES, (old ? old[0] : 0) + 1), new Date().toISOString()]
    changed = true
  }
  const waiting = (key) => {
    const v = tries[key]
    return !!v && (v[0] >= AUTO_TRIES || Date.now() - Date.parse(v[1]) < AUTO_RETRY)
  }
  let imported = 0
  // davon gleich einem Deal zugeordnet (69_meeting_deals.sql)
  let withDeal = 0
  // ältere Meetings, die jetzt einem Deal zugeordnet wurden
  let backfilled = 0
  let linked = 0
  let transcripts = 0
  let budget = AUTO_MAX_RUN
  try {
    if (!state.transcriptSources.loaded) await loadTranscriptSources()
    const src = state.transcriptSources
    const me = norm(myEmail())
    // Darf das Transkript gerade geholt werden? Sonst gar nicht erst fragen.
    const canFetch = (source, mail) => (source === 'fireflies' ? src.fireflies === true : mailBoxes(mail).some((b) => isOwnedMailbox(b) && geminiRightFor(b)))
    // Älteste zuerst, damit die Liste der Meetings in der richtigen Reihenfolge wächst
    const mails = (state.db.emails || [])
      .filter((m) => ownMail(m) && (isGeminiMail(m) || isFirefliesSender(m)))
      .sort((a, b) => String(a.sent_at || '').localeCompare(String(b.sent_at || '')))
    for (const listed of mails) {
      if (budget <= 0) break
      const source = isGeminiMail(listed) ? 'gemini' : 'fireflies'
      const key = 'mail:' + listed.id
      if (waiting(key)) continue
      let meeting = source === 'gemini' ? geminiMeetingOf(listed) : null
      if (meeting && meeting.transkript_laenge) {
        note(key, true)
        continue
      }
      const mail = await fullMailQuiet(listed)
      if (!mail) continue
      if (source === 'fireflies') {
        if (!isFirefliesMail(mail)) {
          note(key, true)
          continue
        }
        meeting = firefliesMeetingOf(mail)
      }
      if (!meeting) {
        let title
        if (source === 'gemini') {
          const parsed = parseGeminiMail(mail)
          if (!parsed) {
            note(key, true)
            continue
          }
          title = parsed.title
        } else title = firefliesTitle(mail.subject, firefliesId(mail.body).title)
        const twin = meetingTwin(title, mail, geminiEventFor(mail, title))
        if (twin) {
          // Schon verknüpft (Kollege, andere Quelle) oder nicht meins: nichts anlegen
          if (twin.external_id || norm(twin.created_by) !== me) {
            note(key, true)
            continue
          }
          budget--
          const res = await linkMeeting(twin, mail, source)
          if (res.error) {
            note(key, false)
            continue
          }
          linked++
          if (res.transkript) transcripts++
          if (res.transkript || !res.hinweis || !AUTO_WAIT_FOR_PERSON.includes(res.hinweis)) note(key, !!res.transkript)
          continue
        }
        budget--
        const res = source === 'gemini' ? await importGeminiMeeting(mail, { quiet: true }) : await importFirefliesMeeting(mail, { quiet: true })
        if (res.error || !res.meeting) {
          note(key, false)
          continue
        }
        if (!res.filled && !res.unchanged) imported++
        if (res.deal) withDeal++
        if (res.transkript) transcripts++
        meeting = res.meeting
        if (res.transkript || !res.hinweis || !AUTO_WAIT_FOR_PERSON.includes(res.hinweis)) note(key, !!res.transkript)
        continue
      }
      // Meeting ist da, aber ohne Transkript: nachholen, wenn es meins ist und das Recht da ist
      if (norm(meeting.created_by) !== me || !canFetch(source, mail)) continue
      budget--
      const res = await fetchTranscriptFor(meeting, mail)
      if (res.transkript) {
        transcripts++
        note(key, true)
      } else note(key, false)
    }
    // Meetings, die vor App Version 84 übernommen wurden: einmal mit derselben Regel zuordnen
    backfilled = await autoLinkExisting(me)
  } catch {
    // Im Hintergrund still bleiben, beim nächsten Lauf geht es weiter
  } finally {
    autoRunning = false
  }
  if (changed) {
    const keep = Object.entries(tries)
      .sort((a, b) => String(b[1][1]).localeCompare(String(a[1][1])))
      .slice(0, AUTO_KEEP)
    state.prefs = { ...state.prefs, meetings_auto_versucht: Object.fromEntries(keep) }
    api.savePrefs(myEmail(), state.prefs).catch(() => {})
  }
  if (imported || linked || transcripts || backfilled) {
    const parts = []
    if (imported === 1) parts.push(t('1 Meeting aus Gemini oder Fireflies übernommen, erst einmal privat.'))
    else if (imported) parts.push(t('{n} Meetings aus Gemini und Fireflies übernommen, erst einmal privat.', { n: imported }))
    if (withDeal === 1) parts.push(t('1 davon ist einem Deal zugeordnet.'))
    else if (withDeal) parts.push(t('{n} davon sind einem Deal zugeordnet.', { n: withDeal }))
    if (linked === 1) parts.push(t('1 vorhandenes Meeting mit Gemini oder Fireflies ergänzt.'))
    else if (linked) parts.push(t('{n} vorhandene Meetings mit Gemini oder Fireflies ergänzt.', { n: linked }))
    if (backfilled === 1) parts.push(t('1 älteres Meeting einem Deal zugeordnet.'))
    else if (backfilled) parts.push(t('{n} ältere Meetings einem Deal zugeordnet.', { n: backfilled }))
    if (!imported && !linked && transcripts) parts.push(transcripts === 1 ? t('Transkript zu 1 Meeting geholt.') : t('Transkripte zu {n} Meetings geholt.', { n: transcripts }))
    toast(parts.join(' '), { duration: 8000, action: { label: t('Meetings'), run: () => (location.hash = '#/meetings') } })
  }
  emit()
  return { imported, linked, transcripts }
}

// Eigene Postfächer sofort abgleichen
export async function syncNow() {
  try {
    const result = await api.syncNow()
    const list = result.ergebnis || []
    const errors = list.filter((r) => r.fehler)
    const mails = list.reduce((n, r) => n + (r.mails || 0), 0)
    const pending = list.some((r) => r.mails_fertig === false)
    const abos = result.abos || []
    const aboErrors = abos.filter((a) => a.fehler)
    if (errors.length) toast(t('Abgleich für {list} hat nicht geklappt: {err}', { list: errors.map((r) => r.adresse).join(', '), err: errors[0].fehler }), { error: true })
    else if (aboErrors.length) toast(t('Ein abonnierter Kalender ließ sich nicht abholen: {err}', { err: aboErrors[0].fehler }), { error: true })
    else if (!list.length && abos.length) toast(t('Abonnierte Kalender abgeglichen, {n} Termine.', { n: abos.reduce((n, a) => n + (a.termine || 0), 0) }))
    else if (!list.length) toast(t('Du hast noch kein Postfach verbunden.'))
    else if (pending) toast(mails === 1 ? t('Abgeglichen. 1 neue Mail, weitere folgen mit den nächsten Durchgängen.') : t('Abgeglichen. {n} neue Mails, weitere folgen mit den nächsten Durchgängen.', { n: mails }))
    else toast(mails === 1 ? t('Abgeglichen. 1 neue Mail.') : t('Abgeglichen. {n} neue Mails.', { n: mails }))
    await reload()
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
}

// Wie viele Mails und Termine im CRM aus diesem Postfach stammen
export function mailboxDataCounts(address) {
  const a = norm(address)
  return {
    mails: state.db.emails.filter((m) => norm(m.mailbox) === a).length,
    events: state.db.events.filter((e) => eventMailbox(e) === a).length,
  }
}

export async function signIn(email, password) {
  state.sessionGoogle = false
  await api.signIn(email, password)
  local.set('beqcrm-last-email', email)
  await afterLogin(email)
}
export async function signOut() {
  forgetDevice()
  state.auth = 'login'
  import('./chat.js').then((m) => m.stopChat()).catch(() => {})
  resetSession()
  emit()
  await api.signOut()
}
export const resetPassword = (email) => api.resetPassword(email)
export const signInWithGoogle = () => api.signInWithGoogle()
export const signUp = (email, password) => api.signUp(email, password)
export const updatePassword = (pw) => api.updatePassword(pw)
export function resetDemo() {
  if (api && api.reset) {
    api.reset()
    reload()
  }
}

// Kommt man in die App zurück, Daten neu laden (Handy und Rechner zeigen denselben Stand)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.auth === 'ready' && Date.now() - state.loadedAt > 20000) reload()
})

// ------------------------------------------------------------
// Ändern: sofort anzeigen, im Hintergrund speichern
// ------------------------------------------------------------
async function failed(err) {
  toast(errorText(err), { error: true })
  await reload()
}

function replaceRow(table, row) {
  state.db[table] = state.db[table].map((x) => (x.id === row.id ? { ...x, ...row } : x))
}

// opts.quiet: bei Fehler ohne Meldung (Übernehmen im Hintergrund), sonst wie immer mit Meldung
export async function insert(table, row, opts = {}) {
  const db = { ...state.db }
  const r = prepareInsert(table, row, state.me && state.me.email)
  db[table] = [...db[table], r]
  afterInsert(db, table, r)
  state.db = db
  if (state.full[table]) state.full[table].add(r.id)
  emit()
  try {
    writeStart()
    const saved = await api.insert(table, r).finally(writeEnd)
    replaceRow(table, saved)
    emit()
    // Neue Aufgabe direkt in einer Wartespalte: die Datenbank legt eine Wiedervorlage an
    if (table === 'cards' && cardKind(saved) === 'waiting') refreshCardActivities(saved.id)
    // Deal gleich abgeschlossen: die Datenbank schiebt die Aufgabe nach „Erledigt“ (28_deal_abschluss.sql)
    if (table === 'deals' && isClosedDeal(saved)) refreshCard(saved.card_id)
    // Neuer Termin: die Datenbank kann den Deal nach „Termin gelegt“ schieben (60_termin_kennzahlen.sql)
    if (table === 'aktivitaeten' && saved.art === 'termin' && saved.card_id) refreshCard(saved.card_id)
    // Meeting zugeordnet oder Teilnehmer dazu: die Datenbank schreibt die Notiz am Deal (84_meeting_notiz.sql)
    if (table === 'meeting_deals') refreshCardNotes(saved.card_id, true)
    if (table === 'meeting_persons') refreshMeetingNotes(saved.meeting_id)
    return saved
  } catch (err) {
    if (isNetworkError(err) && (!isDemo || OUTBOX_TEST) && queueWrite({ op: 'insert', table, row: r })) return r
    if (opts.quiet) await reload()
    else await failed(err)
    return null
  }
}

export async function update(table, id, patch, opts = {}) {
  const old = state.db[table].find((x) => x.id === id)
  if (!old) return null
  replaceRow(table, prepareUpdate(table, old, patch, myEmail()))
  if (table === 'aktivitaeten' || table === 'unteraufgaben') afterUpdate(state.db, table, state.db[table].find((x) => x.id === id))
  state.db = { ...state.db }
  emit()
  try {
    writeStart()
    const saved = await api.update(table, id, patch).finally(writeEnd)
    replaceRow(table, saved)
    emit()
    // Nach dem Verschieben die Aktivitäten nachladen, die Datenbank kann eine anlegen
    if (table === 'cards' && 'stage_id' in patch && patch.stage_id !== old.stage_id) refreshCardActivities(id)
    // Deal gewonnen oder verloren: die Datenbank schiebt die Aufgabe nach „Erledigt“ (28_deal_abschluss.sql)
    if (table === 'deals' && isClosedDeal(saved) && !isClosedDeal(old)) refreshCard(saved.card_id)
    // Ergebnis am Termin: die Datenbank kann den Deal in die passende Spalte schieben (60_termin_kennzahlen.sql)
    if (table === 'aktivitaeten' && saved.art === 'termin' && saved.card_id && (saved.ergebnis || null) !== (old.ergebnis || null)) refreshCard(saved.card_id)
    // Zusammenfassung, Zeit oder Teilnehmer geändert: Notizen an den Deals neu (84_meeting_notiz.sql)
    if (table === 'meetings' && MEETING_NOTE_FIELDS.some((k) => k in patch)) refreshMeetingNotes(id)
    return saved
  } catch (err) {
    if (isNetworkError(err) && (!isDemo || OUTBOX_TEST) && queueWrite({ op: 'update', table, id, patch })) return state.db[table].find((x) => x.id === id) || null
    if (opts.quiet) await reload()
    else await failed(err)
    return null
  }
}

export async function remove(table, id) {
  const db = { ...state.db }
  const old = db[table].find((x) => x.id === id)
  db[table] = db[table].filter((x) => x.id !== id)
  cascadeDelete(db, table, id)
  // Unteraufgabe gelöscht: die Aufgabe gilt als geändert (wie tg_unteraufgaben_card())
  if (table === 'unteraufgaben' && old) touchCard(db, old.card_id)
  state.db = db
  emit()
  try {
    writeStart()
    await api.remove(table, id).finally(writeEnd)
    // Zuordnung gelöst: die unveränderte Meeting-Notiz ist weg (84_meeting_notiz.sql)
    if (table === 'meeting_deals' && old) refreshCardNotes(old.card_id)
    if (table === 'meeting_persons' && old) refreshMeetingNotes(old.meeting_id)
    return true
  } catch (err) {
    if (isNetworkError(err) && (!isDemo || OUTBOX_TEST) && queueWrite({ op: 'remove', table, id })) return true
    await failed(err)
    return false
  }
}

// ------------------------------------------------------------
// Abfragen
// ------------------------------------------------------------
// Nachschlagen über ein Verzeichnis je Liste statt Suchen in der ganzen Liste (mit dem alten CRM
// tausende Kontakte und Firmen). Jede Änderung legt eine neue Liste an (siehe replaceRow, insert),
// dann entsteht das Verzeichnis beim nächsten Zugriff neu. Listen nie an Ort und Stelle ändern.
const indexCache = new WeakMap()
function indexOf(list, build) {
  let idx = indexCache.get(list)
  if (!idx) {
    idx = build(list)
    indexCache.set(list, idx)
  }
  return idx
}
const byId = (table, id) => (id ? indexOf(state.db[table], (list) => new Map(list.map((x) => [x.id, x]))).get(id) || null : null)
export const getProject = (id) => byId('projects', id)
export const getStage = (id) => byId('stages', id)
export const getPerson = (id) => byId('persons', id)
export const getOrg = (id) => byId('organizations', id)
export const getMeeting = (id) => byId('meetings', id)
export const getCard = (id) => byId('cards', id)
export const getEvent = (id) => byId('events', id)

export function member(email) {
  if (!email) return null
  return state.db.team_members.find((t) => norm(t.email) === norm(email)) || null
}
// Profilfotos (38_profilfotos.sql): Link zum Foto eines Teammitglieds oder null (dann Kürzel).
// In Supabase signierte Links für eine Stunde, alle 50 Minuten neu. Gäste sehen keine Fotos.
export function avatarUrl(email) {
  const m = member(email)
  const f = m && m.foto
  if (!f) return null
  if (f.startsWith('data:')) return f
  return state.avatarUrls[f] || null
}
let avatarTimer = null
export async function loadAvatarUrls() {
  if (!api || !api.profilePhotoUrls || isGuest()) return
  const paths = [...new Set(state.db.team_members.map((t) => t.foto).filter((f) => f && !f.startsWith('data:')))]
  try {
    state.avatarUrls = await api.profilePhotoUrls(paths)
    emit()
  } catch {
    // Ohne Links zeigt die App weiter die Kürzel
  }
  clearInterval(avatarTimer)
  avatarTimer = setInterval(loadAvatarUrls, 50 * 60 * 1000)
}
export async function setProfilePhoto(blob) {
  const path = await api.uploadProfilePhoto(blob)
  const t = state.db.team_members.find((x) => norm(x.email) === norm(myEmail()))
  if (t) t.foto = path
  await loadAvatarUrls()
  emit()
}
// Funktion und Telefon für Angebote und Signaturen (team_profil_setzen()). Gibt true zurück, wenn gespeichert.
export async function saveTeamProfile(funktion, telefon) {
  try {
    await api.saveTeamProfile(funktion, telefon)
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
  const m = state.db.team_members.find((x) => norm(x.email) === norm(myEmail()))
  if (m) Object.assign(m, { funktion: String(funktion || '').trim() || null, telefon: String(telefon || '').trim() || null })
  state.db = { ...state.db }
  emit()
  return true
}
export async function removeProfilePhoto() {
  await api.removeProfilePhoto()
  const t = state.db.team_members.find((x) => norm(x.email) === norm(myEmail()))
  if (t) t.foto = null
  emit()
}
export function memberName(email) {
  const m = member(email)
  return m ? m.name : email || ''
}
export function memberInitials(email) {
  return initials(memberName(email))
}
// Kürzel einer Person (team_members.kuerzel, wie in Angebotsnummern), ohne Eintrag die Initialen
export function memberShort(email) {
  const m = member(email)
  return (m && m.kuerzel) || (email ? initials(memberName(email)) : '')
}
// Teammitglieder, die Aufgaben übernehmen können (ohne Gäste)
export function activeMembers() {
  return state.db.team_members.filter((t) => t.active && t.role !== 'gast').sort((a, b) => a.name.localeCompare(b.name, 'de'))
}
export function activeGuests() {
  return state.db.team_members.filter((t) => t.active && t.role === 'gast').sort((a, b) => a.name.localeCompare(b.name, 'de'))
}
export const myEmail = () => (state.me ? state.me.email : state.sessionEmail || '')

export function activeProjects() {
  return state.db.projects.filter((p) => !p.archived).sort((a, b) => a.sort - b.sort)
}
export function stagesOf(projectId) {
  return state.db.stages.filter((s) => s.project_id === projectId).sort((a, b) => a.sort - b.sort)
}
export function stageOfKind(projectId, kind) {
  const list = stagesOf(projectId)
  return list.find((s) => s.kind === kind) || list[0] || null
}
export function cardKind(card) {
  const s = getStage(card.stage_id)
  return s ? s.kind : 'todo'
}
// Eigene Pipelines (Wunsch vom 24.11.2026): am Namen erkannt, ohne eigenes Feld in der Datenbank.
// Wörter aus der Mail-Adresse (vor dem @, getrennt an Punkt, Strich, Unterstrich) und aus dem Namen
// im Team. Steht eines davon als ganzes Wort im Namen der Pipeline, ist es eine eigene, zum
// Beispiel „Vertrieb Sebastian“ oder „Intern Sebastian“ für Sebastian Ruppert. Umlaute zählen wie
// ae, oe, ue.
const plainWords = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3)
export function ownWords(email, name) {
  const local = String(email || '').split('@')[0]
  return new Set([...plainWords(local), ...plainWords(name)])
}
// Ein Wort im Pipeline-Namen passt: genau gleich oder als Kurzform ab 4 Buchstaben, mit der ein
// Wort der Person beginnt („Alex“ für Alexander). Gleich gehalten mit wordFits() in crm-mcp/tools.js.
export const wordFits = (w, words) => words.has(w) || (w.length >= 4 && [...words].some((x) => x.length > w.length && x.startsWith(w)))
export const isOwnProject = (p, words) => !!p && plainWords(p.name).some((w) => wordFits(w, words))

// Favoriten (Wunsch vom 13.12.2026): Pipelines, die eine Person mit dem Stern markiert, stehen in der
// Seitenleiste unter „Meine Pipelines & Favoriten“ und in der Klappliste oben. Je Person auf allen
// Geräten in nutzer_einstellungen.werte.pipeline_favoriten (Kennungen in der Reihenfolge des Markierens,
// höchstens 30). Eigene Pipelines stehen dort ohnehin und brauchen keinen Stern.
const MAX_FAVORITES = 30
export function favoriteProjectIds() {
  const list = state.prefs && Array.isArray(state.prefs.pipeline_favoriten) ? state.prefs.pipeline_favoriten : []
  return list.filter((id) => typeof id === 'string')
}
export const isFavoriteProject = (id) => !!id && favoriteProjectIds().includes(id)
// Sichtbare, nicht archivierte Favoriten ohne eigene Pipelines
export function favoriteProjects(words) {
  return favoriteProjectIds()
    .map((id) => state.db.projects.find((p) => p.id === id))
    .filter((p) => p && !p.archived && !isOwnProject(p, words))
}
export async function toggleFavoriteProject(id) {
  if (!id) return false
  const known = new Set(state.db.projects.map((p) => p.id))
  const now = favoriteProjectIds().filter((x) => known.has(x))
  const on = !now.includes(id)
  const next = on ? [...now, id].slice(-MAX_FAVORITES) : now.filter((x) => x !== id)
  const ok = await savePrefs({ pipeline_favoriten: next })
  if (ok) toast(on ? t('Als Favorit gemerkt. Die Pipeline steht jetzt links unter „Meine Pipelines & Favoriten“.') : t('Aus den Favoriten entfernt.'))
  return ok
}
// Wem eine Pipeline gehört („Intern Alex“, „Vertrieb Mikhail“, Wunsch vom 02.12.2026): genau ein
// aktives Teammitglied ohne Gäste, dessen Wörter passen. Sonst (Partnervertrieb, Person nicht im
// Team, mehrdeutig) null. Neue Deals in dieser Pipeline bekommen die Person als zuständig, die
// Datenbank schickt ihr dann die Mitteilung (cards_zuweisung_push, 36_meine_pipeline.sql).
export function projectOwner(p) {
  if (!p) return null
  const hits = (state.db.team_members || []).filter((m) => m.active !== false && m.role !== 'gast' && isOwnProject(p, ownWords(m.email, m.name)))
  return hits.length === 1 ? norm(hits[0].email) : null
}
export const defaultAssigneeFor = (projectId) => projectOwner(getProject(projectId)) || myEmail()
export const projectArea = (p) => (p && p.bereich === 'intern' ? 'intern' : 'sales')
// Interne Pipeline einer Person („Intern <Vorname>“, Entscheidung vom 24.11.2026), sonst null
export function internProjectOf(email) {
  const words = ownWords(email, memberName(email))
  return activeProjects().find((p) => projectArea(p) === 'intern' && isOwnProject(p, words)) || null
}
// Vorgabe für neue Deals: die eigene interne Pipeline, sonst „Allgemein“ (ältere Stände), sonst die erste
export function defaultProjectId() {
  const list = activeProjects()
  const own = myEmail() ? internProjectOf(myEmail()) : null
  const fallback = list.find((p) => p.name === SETTINGS.defaultProjectName)
  return (own || fallback || list[0] || {}).id || null
}
export function notesFor(field, id) {
  return state.db.notes.filter((n) => n[field] === id).sort((a, b) => b.created_at.localeCompare(a.created_at))
}
const personsByOrg = (list) => {
  const m = new Map()
  list.forEach((p) => p.org_id && m.set(p.org_id, [...(m.get(p.org_id) || []), p]))
  return m
}
const personsByEmail = (list) => {
  const m = new Map()
  list.forEach((p) => (p.emails || []).forEach((x) => !m.has(norm(x)) && m.set(norm(x), p)))
  return m
}
const personsByOrgIndex = new WeakMap()
const personsByEmailIndex = new WeakMap()
export function personsOfOrg(orgId) {
  let idx = personsByOrgIndex.get(state.db.persons)
  if (!idx) personsByOrgIndex.set(state.db.persons, (idx = personsByOrg(state.db.persons)))
  return [...(idx.get(orgId) || [])].sort((a, b) => a.name.localeCompare(b.name, 'de'))
}
export function personByEmail(email) {
  const e = norm(email)
  if (!e) return null
  let idx = personsByEmailIndex.get(state.db.persons)
  if (!idx) personsByEmailIndex.set(state.db.persons, (idx = personsByEmail(state.db.persons)))
  return idx.get(e) || null
}
export function meetingPersons(meetingId) {
  const ids = new Set(state.db.meeting_persons.filter((m) => m.meeting_id === meetingId).map((m) => m.person_id))
  return state.db.persons.filter((p) => ids.has(p.id))
}
export function meetingsOfPerson(personId) {
  const ids = new Set(state.db.meeting_persons.filter((m) => m.person_id === personId).map((m) => m.meeting_id))
  return state.db.meetings.filter((m) => ids.has(m.id)).sort((a, b) => b.held_at.localeCompare(a.held_at))
}
export function meetingsOfOrg(orgId) {
  const people = new Set(personsOfOrg(orgId).map((p) => p.id))
  const ids = new Set(state.db.meeting_persons.filter((m) => people.has(m.person_id)).map((m) => m.meeting_id))
  return state.db.meetings.filter((m) => ids.has(m.id)).sort((a, b) => b.held_at.localeCompare(a.held_at))
}
// ------------------------------------------------------------
// Meetings am Deal (69_meeting_deals.sql)
// ------------------------------------------------------------
// Ein Meeting kann einem oder mehreren Deals zugeordnet sein. Beim Übernehmen aus Gemini oder
// Fireflies ordnet die App selbst zu, wenn die Kontakte des Meetings genau einen offenen Deal in
// einer Sales-Pipeline haben (wie termine_verknuepfen() in 60_termin_kennzahlen.sql). Sonst schlägt
// das Meeting passende Deals vor. Nur beim Anlegen, damit ein gelöster Deal nicht wiederkommt.
export const meetingDealRows = (meetingId) => (state.db.meeting_deals || []).filter((r) => r.meeting_id === meetingId)
export function dealsOfMeeting(meetingId) {
  return meetingDealRows(meetingId)
    .map((row) => ({ row, card: getCard(row.card_id) }))
    .filter((x) => x.card)
    .sort((a, b) => Number(a.card.archived) - Number(b.card.archived) || a.card.title.localeCompare(b.card.title, 'de'))
}
// Meetings eines Deals: zugeordnete und das Meeting, aus dem der Deal entstand (cards.meeting_id)
export function meetingsOfCard(card) {
  if (!card) return []
  const ids = new Set((state.db.meeting_deals || []).filter((r) => r.card_id === card.id).map((r) => r.meeting_id))
  if (card.meeting_id) ids.add(card.meeting_id)
  return state.db.meetings.filter((m) => ids.has(m.id)).sort((a, b) => String(b.held_at).localeCompare(String(a.held_at)))
}
// Nur über einen Deal sichtbar (77_meeting_ueber_deal.sql): privat, nicht von mir angelegt, ich bin
// kein Teilnehmer aus dem Team. Dann nur lesen: kein Bearbeiten, Löschen, Lösen, keine Notizen.
export function meetingReadOnly(m) {
  if (!m || !m.privat) return false
  const me = norm(myEmail())
  return norm(m.created_by || '') !== me && !(m.teilnehmer_team || []).map(norm).includes(me)
}
export const meetingDealRow = (meetingId, cardId) => (state.db.meeting_deals || []).find((r) => r.meeting_id === meetingId && r.card_id === cardId) || null
// Offener Deal in einer Sales-Pipeline, nicht gewonnen oder verloren
export function isOpenSalesDeal(card) {
  if (!card || !isOpen(card)) return false
  const project = getProject(card.project_id)
  if (!project || project.archived || project.bereich !== 'sales') return false
  const deal = dealOf(card.id)
  return !deal || deal.status === 'offen'
}
// Genau ein offener Sales-Deal der Kontakte, sonst null
export function autoDealFor(personIds) {
  const people = new Set(personIds || [])
  if (!people.size) return null
  const hits = state.db.cards.filter((c) => c.person_id && people.has(c.person_id) && isOpenSalesDeal(c))
  return hits.length === 1 ? hits[0] : null
}
async function autoLinkDeal(meeting, personIds, opts = {}) {
  markDealChecked([meeting.id])
  const card = autoDealFor(personIds)
  if (!card) return null
  const row = await insert('meeting_deals', { meeting_id: meeting.id, card_id: card.id, auto: true }, opts)
  return row ? card : null
}
// Jedes übernommene Meeting wird nur einmal automatisch geprüft, damit ein gelöster Deal nicht
// wiederkommt (nutzer_einstellungen.werte.meeting_deal_geprueft, nur Kennungen, höchstens 500)
const DEAL_CHECKED_MAX = 500
const DEAL_BACKFILL_DAYS = 60
function markDealChecked(ids) {
  const list = state.prefs.meeting_deal_geprueft || []
  const add = ids.filter((id) => !list.includes(id))
  if (!add.length || !state.prefsLoaded) return
  state.prefs = { ...state.prefs, meeting_deal_geprueft: [...list, ...add].slice(-DEAL_CHECKED_MAX) }
  api.savePrefs(myEmail(), state.prefs).catch(() => {})
}
// Eigene Meetings aus Gemini und Fireflies der letzten 60 Tage, die noch nie geprüft wurden
async function autoLinkExisting(me) {
  if (!state.prefsLoaded) return 0
  const checked = new Set(state.prefs.meeting_deal_geprueft || [])
  const since = Date.now() - DEAL_BACKFILL_DAYS * 86400000
  const todo = state.db.meetings.filter(
    (m) => (m.source === 'gemini' || m.source === 'fireflies') && norm(m.created_by) === me && !checked.has(m.id) && Date.parse(m.held_at) >= since
  )
  if (!todo.length) return 0
  let n = 0
  for (const m of todo) {
    if (meetingDealRows(m.id).length) continue
    const card = autoDealFor(meetingPersons(m.id).map((p) => p.id))
    if (card && (await insert('meeting_deals', { meeting_id: m.id, card_id: card.id, auto: true }, { quiet: true }))) n++
  }
  markDealChecked(todo.map((m) => m.id))
  return n
}
// Vorschläge: offene Deals der Kontakte des Meetings, dann der Firmen, offene Sales-Deals zuerst
export function dealSuggestions(meeting, limit = 5) {
  if (!meeting) return []
  const linked = new Set(meetingDealRows(meeting.id).map((r) => r.card_id))
  const people = meetingPersons(meeting.id)
  const personIds = new Set(people.map((p) => p.id))
  const orgIds = new Set(people.map((p) => p.org_id).filter(Boolean))
  if (!personIds.size && !orgIds.size) return []
  const score = (c) => (personIds.has(c.person_id) ? 2 : 0) + (orgIds.has(c.org_id) ? 1 : 0)
  return state.db.cards
    .filter((c) => !linked.has(c.id) && isOpen(c) && score(c) > 0)
    .sort((a, b) => score(b) - score(a) || Number(isOpenSalesDeal(b)) - Number(isOpenSalesDeal(a)) || String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, limit)
}
export async function linkMeetingDeal(meeting, cardId) {
  if (!meeting || !cardId || meetingDealRow(meeting.id, cardId)) return null
  return insert('meeting_deals', { meeting_id: meeting.id, card_id: cardId, auto: false })
}
export async function unlinkMeetingDeal(row) {
  if (!row) return false
  return remove('meeting_deals', row.id)
}

// ------------------------------------------------------------
// Zeiterfassung (71_zeiten.sql, Wunsch vom 07.12.2026)
// ------------------------------------------------------------
// Zeiten hängen am Deal (Entwickler-Deals liegen in „Intern <Name>“). Sehen: eigene, Admins alle.
// Erfassen per Uhr (Start, Stopp) oder von Hand. Je Person läuft höchstens eine Uhr.
const DAY_MS = 24 * 3600000
export const timeEntries = () => state.db.zeiten || []
export const timesOfCard = (cardId) =>
  timeEntries()
    .filter((z) => z.card_id === cardId)
    .sort((a, b) => String(b.start_at).localeCompare(String(a.start_at)))
export const runningTimer = () => timeEntries().find((z) => !z.ende_at && norm(z.person) === norm(myEmail())) || null
// Minuten eines Eintrags, bei laufender Uhr bis jetzt
export function entryMinutes(z, now = Date.now()) {
  if (!z) return 0
  if (z.ende_at) return Number(z.minuten ?? Math.round((Date.parse(z.ende_at) - Date.parse(z.start_at)) / 60000)) || 0
  return Math.max(0, Math.floor((now - Date.parse(z.start_at)) / 60000))
}
// Abschnitt „Zeit“ am Deal: in internen Pipelines immer, sonst nur, wenn schon Zeiten da sind. Gäste nie.
export function showsTimeSection(card) {
  if (!card || isGuest() || !state.db.zeiten) return false
  const project = getProject(card.project_id)
  return (project && project.bereich === 'intern') || timesOfCard(card.id).length > 0
}
export async function startTimer(card) {
  if (!card) return null
  const run = runningTimer()
  if (run && run.card_id === card.id) return run
  if (run) await stopTimer({ quiet: true })
  const row = await insert('zeiten', { card_id: card.id, start_at: new Date().toISOString(), quelle: 'timer' })
  if (row) toast(t('Uhr läuft für „{q}“.', { q: card.title }))
  return row
}
// Stoppen: unter einer Minute wird nichts gespeichert, mehr als 24 Stunden werden gekappt
export async function stopTimer(opts = {}) {
  const run = runningTimer()
  if (!run) return null
  const start = Date.parse(run.start_at)
  const end = Math.min(Date.now(), start + DAY_MS)
  const card = getCard(run.card_id)
  if (end - start < 60000) {
    await remove('zeiten', run.id)
    if (!opts.quiet) toast(t('Weniger als eine Minute, nichts gespeichert.'))
    return null
  }
  const saved = await update('zeiten', run.id, { ende_at: new Date(end).toISOString() })
  if (saved && !opts.quiet) toast(t('{d} Std. erfasst für „{q}“.', { d: hm(saved.minuten), q: card ? card.title : '' }))
  return saved
}
export const addTimeEntry = (row) => insert('zeiten', { quelle: 'manuell', ...row })
export const saveTimeEntry = (id, patch) => update('zeiten', id, patch)
export const deleteTimeEntry = (id) => remove('zeiten', id)

// Offene Aufgaben: nicht erledigt und nicht archiviert
export function isOpen(card) {
  return !card.archived && cardKind(card) !== 'done'
}
// Alle Labels: zuerst die aus den Einstellungen, dann die von Kontakten, Firmen und Aufgaben (C7)
export function allLabels() {
  const set = new Set(SETTINGS.labels)
  state.db.persons.forEach((p) => (p.labels || []).forEach((l) => set.add(l)))
  state.db.organizations.forEach((o) => (o.labels || []).forEach((l) => set.add(l)))
  state.db.cards.forEach((c) => (c.labels || []).forEach((l) => set.add(l)))
  return [...set]
}
// Ganz geteilte Projekte (05_projekte_teilen.sql)
export function projectSharesOf(projectId) {
  return (state.db.project_shares || []).filter((s) => s.project_id === projectId)
}
// Für Gäste: die Projekte, die ganz mit mir geteilt sind
export function mySharedProjectIds() {
  const me = norm(myEmail())
  return new Set((state.db.project_shares || []).filter((s) => norm(s.email) === me).map((s) => s.project_id))
}
// ------------------------------------------------------------
// Sales (08_sales.sql)
// ------------------------------------------------------------
export function dealOf(cardId) {
  return (state.db.deals || []).find((d) => d.card_id === cardId) || null
}
export function dealItems(dealId) {
  return (state.db.deal_items || []).filter((i) => i.deal_id === dealId).sort((a, b) => a.sort - b.sort)
}
// Produktkategorien mit Grenzen je Deal (73_produktkatalog.sql, 74_produkt_grenzen.sql)
export function productCategories() {
  return [...(state.db.produkt_kategorien || [])].sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0))
}
export function activeProducts() {
  return (state.db.products || []).filter((p) => p.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'de'))
}
// Wessen Zahlen darf ich sehen? Admins alle, Teamleads ihr Team, sonst nur die eigenen
export function salesPeople() {
  const me = state.db.team_members.find((t) => norm(t.email) === norm(myEmail()))
  if (!me || me.role === 'gast') return []
  const members = state.db.team_members.filter((t) => t.role !== 'gast')
  if (me.role === 'admin' || (me.role === 'mitglied' && me.sales_einblick)) return members
  if (me.team_lead && me.sales_team) return members.filter((t) => t.sales_team === me.sales_team)
  return [me]
}
// Wert und Status dieses Besitzers ändern (wie can_see_sales() in 08_sales.sql): Admins alle, sonst die
// eigenen und als Teamlead die des Teams. Sales-Einblick allein gibt nur Lesen.
// Sonderkonditionen (83_sonderkonditionen.sql, darf_sonderpreis()): festlegen und freigeben nur mit dem
// Merkmal team_members.sonderkonditionen (Gerhard Fröse, Roman Zakrzewski, Sebastian Ruppert), bei allen
// drei Kategorien. Alle anderen schlagen sie im Angebot vor.
export function canGiveSpecialPrice() {
  const me = state.db.team_members.find((t) => norm(t.email) === norm(myEmail()))
  return !!me && me.active && me.role !== 'gast' && !!me.sonderkonditionen
}
export const specialPricePeople = () => state.db.team_members.filter((t) => t.active && t.role !== 'gast' && t.sonderkonditionen)
export function canEditSales(owner) {
  const me = state.db.team_members.find((t) => norm(t.email) === norm(myEmail()))
  if (!me || me.role === 'gast' || !me.active) return false
  if (me.role === 'admin' || norm(owner) === norm(me.email)) return true
  if (!me.team_lead || !me.sales_team) return false
  return state.db.team_members.some((t) => norm(t.email) === norm(owner) && t.sales_team === me.sales_team)
}
// Besitzer eines Deals, den ich nicht sehen darf (ohne Werte)
export async function cardDealOwner(cardId) {
  try {
    return await api.cardDealOwner(cardId)
  } catch {
    return null
  }
}
// Produktzeilen ändern den Wert in der Datenbank. Hier sofort mitrechnen.
export function syncDealValue(dealId) {
  const db = { ...state.db }
  recalcDeal(db, dealId)
  state.db = db
  emit()
}

export function sharesOf(cardId) {
  return state.db.card_shares.filter((s) => s.card_id === cardId)
}

// Termine: Kalender, Zeitraum, Bezug zu Kontakten
// Farbe aus der Palette, fest je Kalender, für Kalender ohne Termine (mit Terminen gilt die Farbe aus der Datenbank)
const CAL_PALETTE = ['#37BA98', '#34495A', '#27836B', '#5B6B75', '#9AA7B0', '#BFEADF']
function paletteColor(id) {
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0
  return CAL_PALETTE[Math.abs(h) % CAL_PALETTE.length]
}
// Kalender für die Liste links: aus den Terminen, dazu jeder verbundene Hauptkalender eines
// sichtbaren Postfachs, auch ohne Termine (Wunsch vom 24.11.2026). Wer welches Postfach sieht,
// regelt die Datenbank (eigene, der Super-Admin alle), genau wie bei den Terminen.
export function calendars() {
  const map = new Map()
  state.db.events.forEach((e) => {
    if (!map.has(e.calendar_id)) map.set(e.calendar_id, { id: e.calendar_id, name: e.calendar_name || e.calendar_id, color: e.calendar_color || '#37BA98' })
  })
  ;(state.db.mailboxes || []).forEach((b) => {
    const id = norm(b.address)
    if (b.status !== 'aktiv' || b.sync_calendar === false || map.has(id)) return
    map.set(id, { id, name: memberName(id) || id, color: paletteColor(id), empty: true })
  })
  // Abonnierte Kalender (39_kalender_abos.sql), auch ohne Termine
  ;(state.db.kalender_abos || []).forEach((a) => {
    const id = 'abo:' + a.id
    if (!a.aktiv || map.has(id)) return
    map.set(id, { id, name: a.name, color: paletteColor(id), empty: true })
  })
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'))
}
// ------------------------------------------------------------
// Termine im CRM anlegen, ändern, löschen und beantworten (62_termin_bearbeiten.sql,
// Dienst „google-kalender“, Wunsch vom 06.12.2026)
// ------------------------------------------------------------
// Schreiben nur in eigenen und gemeinsamen Kalendern (Hauptkalender der Postfächer, die ich nutze,
// und weitere Kalender mit Schreibrecht bei Google). Kalender von Kollegen und Abos nie, auch nicht
// für Admins. Die Liste kommt aus der Datenbank, der Dienst prüft noch einmal selbst.
export async function loadWritableCalendars() {
  if (isGuest() || !api.writableCalendars) {
    state.writableCalendars = []
    return
  }
  state.writableCalendars = (await api.writableCalendars().catch(() => [])) || []
}
export const writableCalendars = () => state.writableCalendars || []
export const writableCalendar = (calendarId) => writableCalendars().find((c) => c.calendar_id === calendarId) || null
// Was ich an einem Termin darf: ändern und löschen, wenn der Kalender schreibbar ist und der
// Termin dort angelegt wurde (organizer ist das Postfach oder der Kalender selbst), sonst als Gast
// antworten (zusagen, absagen, vielleicht). own sind die Adressen des Kalenders (nicht als Gast zeigen).
export function eventRights(ev) {
  const cal = ev ? writableCalendar(ev.calendar_id) : null
  if (!cal) return { edit: false, answer: false, status: null, calendar: null, own: [] }
  const own = [norm(cal.postfach), norm(cal.google_id)].filter((a) => a && a !== 'primary')
  const organizer = norm(ev.organizer)
  const isOrganizer = !organizer || own.includes(organizer)
  const mine = ((ev.details && ev.details.gaeste) || []).find((g) => own.includes(norm(g.email)))
  return { edit: isOrganizer, answer: !isOrganizer && !!mine, status: mine ? mine.status : null, calendar: cal, own }
}
export const isSeriesEvent = (ev) => !!(ev && ev.details && ev.details.serie)
// Gäste eines Termins ohne die Adressen des Kalenders selbst
export function eventGuests(ev) {
  const own = eventRights(ev).own
  return (ev.attendees || []).map(norm).filter((a) => a && !own.includes(a))
}
// Aufruf an den Dienst, danach alles neu laden. Gibt die Antwort des Dienstes zurück, bei Fehler null.
export async function calendarAction(action, payload) {
  try {
    const res = await api.calendarAction(action, payload)
    await reload()
    return res
  } catch (err) {
    toast(errorText(err), { error: true })
    return null
  }
}
// Kennung eines Termins über alle Kalender, wie termin_kennung() in 60_termin_kennzahlen.sql
export function eventUid(ev) {
  if (!ev || !ev.event_id) return null
  if (!ev.ical_uid) return String(ev.calendar_id || '').toLowerCase() + '|' + ev.event_id
  const m = String(ev.event_id).match(/(_[0-9]{8}(T[0-9]{6}Z?)?)$/)
  return ev.ical_uid + (m ? m[1] : '')
}
// Deal, an dem der Termin als Aktivität hängt (automatisch verknüpft oder „Termin mit Einladung“,
// 79_termin_am_deal.sql). Nur Deals, die ich sehe.
export function eventCard(ev) {
  const uid = eventUid(ev)
  if (!uid) return null
  const a = (state.db.aktivitaeten || []).find((x) => x.termin_uid === uid && x.card_id)
  return a ? getCard(a.card_id) || null : null
}
// Gäste-Vorschlag für einen Termin am Deal: erste Adresse des Kontakts
export function cardGuestSuggestion(card) {
  const person = card && card.person_id ? getPerson(card.person_id) : null
  const mail = person && (person.emails || []).find((x) => x && /@/.test(x))
  return mail ? [norm(mail)] : []
}
// Termin am Deal anlegen geht, wenn ich einen schreibbaren Kalender habe und kein Gast bin
export const canInviteFromDeal = () => !isGuest() && writableCalendars().length > 0
// Termin nach Kalender und Kennung bei Google (nach dem Anlegen)
export const findEvent = (calendarId, eventId) => state.db.events.find((e) => e.calendar_id === calendarId && e.event_id === eventId) || null

// Postfach eines Termins: bei weiteren Kalendern steht die Kennung als „<Postfach>#<Kalender>“
export const eventMailbox = (ev) => {
  const key = norm(String(ev.calendar_id || '').split('#')[0])
  // Abonnierter Kalender: gehört der Person, die ihn abonniert hat (39_kalender_abos.sql)
  if (key.startsWith('abo:')) {
    const abo = (state.db.kalender_abos || []).find((a) => 'abo:' + a.id === key)
    return abo ? norm(abo.owner) : key
  }
  return key
}
export function isMyEvent(ev) {
  const me = norm(myEmail())
  return eventMailbox(ev) === me || (ev.attendees || []).some((a) => norm(a) === me)
}
export function eventsOfPerson(personId) {
  const person = getPerson(personId)
  const mails = new Set((person ? person.emails : []).map(norm))
  const linked = new Set(state.db.event_persons.filter((x) => x.person_id === personId).map((x) => x.event_id))
  return state.db.events
    .filter((e) => e.status !== 'cancelled' && (linked.has(e.id) || (e.attendees || []).some((a) => mails.has(norm(a)))))
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
}
// Meeting zur selben Zeit wie ein Termin (höchstens 30 Minuten auseinander)
export function meetingForEvent(ev) {
  const t = new Date(ev.start_at).getTime()
  return state.db.meetings.find((m) => Math.abs(new Date(m.held_at).getTime() - t) <= 30 * 60000) || null
}

// Mails zu einer Gruppe von Kontakten, jede Mail nur einmal, neueste zuerst
export function emailsOfPersons(personIds) {
  const ids = new Set(personIds)
  const mailIds = new Set(state.db.email_persons.filter((x) => ids.has(x.person_id)).map((x) => x.email_id))
  return state.db.emails.filter((m) => mailIds.has(m.id)).sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))
}

// ------------------------------------------------------------
// Häufige Aktionen
// ------------------------------------------------------------

// Aufgabe abhaken: in die Spalte „done“, mit Rückgängig
export async function completeCard(card) {
  const done = stageOfKind(card.project_id, 'done')
  if (!done || done.id === card.stage_id) return
  const before = card.stage_id
  await update('cards', card.id, { stage_id: done.id })
  toast(t('„{title}“ erledigt', { title: card.title }), {
    action: { label: t('Rückgängig'), run: () => update('cards', card.id, { stage_id: before }) },
  })
}

// ------------------------------------------------------------
// Aktivitäten (19_aktivitaeten.sql): geplante Schritte mit Datum an Aufgabe, Kontakt oder Firma.
// Wiedervorlagen sind Aktivitäten. Die Fälligkeit einer Aufgabe bleibt ihre Frist.
// ------------------------------------------------------------
export const ACTIVITY_KINDS = [
  // label als Getter: liefert immer die aktuelle Sprache (i18n.js), auch in anderen Dateien
  { value: 'wiedervorlage', get label() { return t('Wiedervorlage') }, icon: 'bell' },
  { value: 'anruf', get label() { return t('Anruf') }, icon: 'phone' },
  { value: 'mail', get label() { return t('Mail') }, icon: 'mail' },
  { value: 'termin', get label() { return t('Termin') }, icon: 'calendar' },
  { value: 'aufgabe', get label() { return t('To-do') }, icon: 'check' },
]
export const activityKind = (art) => ACTIVITY_KINDS.find((k) => k.value === art) || ACTIVITY_KINDS[0]
export const activityText = (a) => a.titel || activityKind(a.art).label
// Früheste zuerst, ohne Uhrzeit nach denen mit Uhrzeit
export const activitySort = (a, b) =>
  a.faellig.localeCompare(b.faellig) || String(a.uhrzeit || '99').localeCompare(String(b.uhrzeit || '99')) || String(a.created_at).localeCompare(String(b.created_at))
export const allActivities = () => state.db.aktivitaeten || []
export const activitiesOfCard = (cardId) => allActivities().filter((a) => a.card_id === cardId)
export const openActivitiesOfCard = (cardId) => activitiesOfCard(cardId).filter((a) => !a.erledigt_at).sort(activitySort)
export const nextActivity = (cardId) => openActivitiesOfCard(cardId)[0] || null
// Kontakt: eigene und die seiner Aufgaben. Firma: eigene, die ihrer Aufgaben und ihrer Kontakte.
export function activitiesForPerson(personId) {
  const cards = new Set(state.db.cards.filter((c) => c.person_id === personId).map((c) => c.id))
  return allActivities().filter((a) => a.person_id === personId || (a.card_id && cards.has(a.card_id)))
}
export function activitiesForOrg(orgId) {
  const cards = new Set(state.db.cards.filter((c) => c.org_id === orgId).map((c) => c.id))
  const people = new Set(state.db.persons.filter((p) => p.org_id === orgId).map((p) => p.id))
  return allActivities().filter((a) => a.org_id === orgId || (a.card_id && cards.has(a.card_id)) || (a.person_id && people.has(a.person_id)))
}
// „Meine“: ich bin zuständig, oder niemand ist es und ich bin bei der Aufgabe zuständig (ohne
// Zuständige wie bei „Meine“ für Aufgaben: angelegt), ohne Aufgabe: ich habe sie angelegt
export function isMyActivity(a) {
  return activityHolder(a) === norm(myEmail())
}
// Wer eine Aktivität erledigen soll: zuständig, sonst die Hauptperson der Aufgabe (ohne sie, wer
// die Aufgabe angelegt hat), ohne Aufgabe, wer die Aktivität angelegt hat
export function activityHolder(a) {
  if (a.zustaendig) return norm(a.zustaendig)
  const card = a.card_id ? getCard(a.card_id) : null
  if (card) return norm(card.assignee || card.created_by || '')
  return norm(a.owner || '')
}
// Intern oder Sales (36_meine_pipeline.sql). Gespeichert an der Aktivität, solange sie nur hier
// liegt (gerade angelegt), der Vorschlag wie in der Datenbank.
export const activityArea = (a) => a.bereich || activityAreaSuggestion(state.db, a)
export const activityAreaFor = (target) => activityAreaSuggestion(state.db, target || {})
// Arbeiten mehrere Personen mit (Wunsch vom 15.12.2026)? Am Deal: Zuständige des Deals und
// Zuständige aller seiner Aktivitäten, auf Kontakt- und Firmenseite die der gezeigten Aktivitäten.
// Nur dann steht hinter jeder Aktivität das Kürzel der zuständigen Person.
export function activityPeople(list, card) {
  const set = new Set(card ? cardHolders(card) : [])
  for (const a of list || []) {
    const h = activityHolder(a)
    if (h) set.add(h)
  }
  return set
}
export const canDeleteActivity = (a) => !isGuest() && (isAdmin() || norm(a.owner || '') === norm(myEmail()))
export const createActivity = (fields) => insert('aktivitaeten', fields)
export async function completeActivity(a) {
  const saved = await update('aktivitaeten', a.id, { erledigt_at: new Date().toISOString(), erledigt_von: myEmail() })
  if (saved) toast(t('{kind} erledigt', { kind: activityKind(a.art).label }), { action: { label: t('Rückgängig'), run: () => reopenActivity(a) } })
  return saved
}
// Wieder öffnen nimmt bei Terminen auch das Ergebnis weg
export const reopenActivity = (a) => update('aktivitaeten', a.id, a.ergebnis ? { erledigt_at: null, ergebnis: null } : { erledigt_at: null })

// ------------------------------------------------------------
// Termine mit Ergebnis (60_termin_kennzahlen.sql): erschienen, nicht erschienen, abgesagt/verschoben.
// Mit Ergebnis gilt der Termin als erledigt. Die Datenbank schiebt den Deal in die Spalte mit
// demselben Termin-Bezug (stages.termin_ergebnis), wenn es sie in der Pipeline gibt.
// ------------------------------------------------------------
export const TERMIN_RESULTS = [
  { value: 'erschienen', get label() { return t('Erschienen') }, tone: 'won' },
  { value: 'nicht_erschienen', get label() { return t('Nicht erschienen') }, tone: 'lost' },
  { value: 'abgesagt', get label() { return t('Abgesagt/verschoben') }, tone: 'off' },
]
export const terminResult = (value) => TERMIN_RESULTS.find((r) => r.value === value) || null
// Anrufe mit Ergebnis (61_anruf_ergebnis.sql): erreicht, nicht erreicht, Mailbox. Mailbox zählt als
// nicht erreicht, steht aber getrennt. Spalten bewegt ein Anruf-Ergebnis nicht.
export const ANRUF_RESULTS = [
  { value: 'erreicht', get label() { return t('Erreicht') }, tone: 'won' },
  { value: 'nicht_erreicht', get label() { return t('Nicht erreicht') }, tone: 'lost' },
  { value: 'mailbox', get label() { return t('Mailbox') }, tone: 'off' },
]
// Ergebnisse je Art der Aktivität (leer heißt: diese Art hat kein Ergebnis)
export const resultsFor = (art) => (art === 'termin' ? TERMIN_RESULTS : art === 'anruf' ? ANRUF_RESULTS : [])
export const activityResult = (a) => (a && a.ergebnis ? resultsFor(a.art).find((r) => r.value === a.ergebnis) || null : null)
// Spalten mit Termin-Bezug (Einstellung je Spalte in den Pipeline-Einstellungen)
export const TERMIN_STAGE_KINDS = [
  { value: 'gelegt', get label() { return t('Termin gelegt') } },
  { value: 'erschienen', get label() { return t('Erschienen') } },
  { value: 'nicht_erschienen', get label() { return t('Nicht erschienen') } },
]
export async function setActivityResult(a, ergebnis) {
  const before = a.ergebnis || null
  const saved = await update('aktivitaeten', a.id, { ergebnis })
  if (saved && ergebnis) {
    const label = (resultsFor(a.art).find((r) => r.value === ergebnis) || { label: ergebnis }).label
    toast(a.art === 'anruf' ? t('Anruf: {result}', { result: label }) : t('Termin: {result}', { result: label }), {
      action: { label: t('Rückgängig'), run: () => update('aktivitaeten', a.id, before ? { ergebnis: before } : { ergebnis: null, erledigt_at: null }) },
    })
  }
  return saved
}
// Termin auf der Karte: der nächste offene, sonst der zuletzt entschiedene
export function terminBadgeOf(cardId) {
  const list = activitiesOfCard(cardId).filter((a) => a.art === 'termin')
  if (!list.length) return null
  const open = list.filter((a) => !a.erledigt_at && !a.ergebnis).sort(activitySort)
  if (open.length) return { a: open[0], open: true }
  const decided = list.filter((a) => a.ergebnis).sort((x, y) => String(y.ergebnis_at || y.faellig).localeCompare(String(x.ergebnis_at || x.faellig)))
  return decided.length ? { a: decided[0], open: false } : null
}
export async function deleteActivity(a) {
  const ok = await confirmDialog({ title: t('Aktivität löschen?'), text: t('„{text}“ ist danach weg. Erledigtes besser abhaken.', { text: activityText(a) }), confirmLabel: t('Löschen'), danger: true })
  if (!ok) return false
  return remove('aktivitaeten', a.id)
}
// „Wieder vorlegen“: die offene Wiedervorlage der Aufgabe verschieben oder eine anlegen
export async function followUpIn(card, days) {
  const date = addDays(todayStr(), days)
  const open = openActivitiesOfCard(card.id).find((a) => a.art === 'wiedervorlage')
  const saved = open ? await update('aktivitaeten', open.id, { faellig: date }) : await createActivity({ card_id: card.id, art: 'wiedervorlage', faellig: date })
  if (saved) toast(t('Wiedervorlage am {date}', { date: fmtDate(date) }))
  return saved
}
// Aktivitäten einer Aufgabe neu laden (die Datenbank legt in der Wartespalte selbst eine an)
// Eine Aufgabe neu laden, nachdem die Datenbank sie selbst geändert hat
export async function refreshCard(cardId) {
  const row = await api.fetchRow('cards', cardId).catch(() => null)
  if (!row) return
  replaceRow('cards', row)
  state.db = { ...state.db }
  emit()
}

export async function refreshCardActivities(cardId) {
  const rows = await api.fetchActivities(cardId)
  if (!rows) return
  state.db = { ...state.db, aktivitaeten: [...allActivities().filter((a) => a.card_id !== cardId), ...rows] }
  emit()
}

// Notizen eines Deals neu laden (die Datenbank schreibt Meeting-Notizen selbst, 84_meeting_notiz.sql).
// withCard: auch den Deal, weil eine neue Notiz „zuletzt geändert“ setzt.
const MEETING_NOTE_FIELDS = ['summary', 'action_items', 'title', 'held_at', 'duration_min', 'teilnehmer_team', 'extra_names']
export async function refreshCardNotes(cardId, withCard = false) {
  if (!cardId) return
  const rows = await api.fetchCardNotes(cardId).catch(() => null)
  if (!rows) return
  state.db = { ...state.db, notes: [...state.db.notes.filter((n) => n.card_id !== cardId), ...rows] }
  emit()
  if (withCard) refreshCard(cardId)
}
export function refreshMeetingNotes(meetingId) {
  for (const r of meetingDealRows(meetingId)) refreshCardNotes(r.card_id)
}

// Doppelte Deals (Wunsch vom 30.11.2026, Regel in lib/dupes.js): ähnliche sichtbare Deals zu
// einem Titel und Kontakt, offene zuerst, höchstens 5
export function findSimilarDeals({ title, person_id = null, id = null }) {
  return similarDeals({ title, person_id, id }, state.db.cards, (c) => cardKind(c) === 'done')
}

// Deal anlegen, vorher auf Doppelte prüfen. Bei Treffern fragt das Fenster „Gibt es diesen Deal
// schon?“ (DuplicateDialog in ui/common.js): „Trotzdem anlegen“ legt an, „Öffnen“ öffnet den
// vorhandenen, „Abbrechen“ legt nichts an. Gibt den neuen Deal zurück oder null.
// Alle Stellen, an denen eine Person einen Deal anlegt, nehmen diese Funktion, nicht createCard().
export async function createCardChecked(fields) {
  const hits = findSimilarDeals({ title: fields.title, person_id: fields.person_id || null })
  if (hits.length) {
    const choice = await new Promise((resolve) => {
      state.dupCheck = { hits, title: fields.title, resolve }
      emit()
    })
    state.dupCheck = null
    emit()
    if (choice !== 'create') return null
  }
  return createCard(fields)
}

export async function createCard(fields) {
  const projectId = fields.project_id || defaultProjectId()
  const stage = fields.stage_id ? getStage(fields.stage_id) : stageOfKind(projectId, fields.kind || 'todo')
  const row = { ...fields, project_id: projectId, stage_id: stage && stage.id }
  delete row.kind
  return insert('cards', row)
}

// Neues Projekt mit den Standardspalten
export async function createProject(name) {
  const sort = Math.max(0, ...state.db.projects.map((p) => p.sort)) + 1
  const used = new Set(state.db.projects.map((p) => p.color))
  const color = (SETTINGS.projectColors.find((c) => !used.has(c.value)) || SETTINGS.projectColors[0]).value
  const project = await insert('projects', { name, color, sort })
  if (!project) return null
  for (const [i, st] of SETTINGS.defaultStages.entries()) {
    await insert('stages', { project_id: project.id, name: st.name, kind: st.kind, sort: i + 1 })
  }
  return project
}

// ------------------------------------------------------------
// Spalten eines Boards: anlegen, verschieben, löschen
// ------------------------------------------------------------
// Reihenfolge der Spalten neu durchnummerieren (nur geänderte Zeilen speichern)
async function saveStageOrder(ids) {
  for (const [i, id] of ids.entries()) {
    const s = getStage(id)
    if (s && s.sort !== i + 1) await update('stages', id, { sort: i + 1 })
  }
}

// Neue Spalte an Stelle `at` (ab 0), nie hinter „Erledigt“. Ohne Angabe direkt vor „Erledigt“.
// Art immer „todo“, Wahrscheinlichkeit leer. Beides stellt man in den Projekt-Einstellungen ein.
export async function addStage(projectId, name, at = null) {
  const list = stagesOf(projectId)
  const doneIndex = list.findIndex((s) => s.kind === 'done')
  const last = doneIndex < 0 ? list.length : doneIndex
  const pos = at == null ? last : Math.max(0, Math.min(at, last))
  const ids = list.map((s) => s.id)
  // Platz schaffen und dabei alle Spalten sauber durchnummerieren (null ist der freie Platz)
  await saveStageOrder([...ids.slice(0, pos), null, ...ids.slice(pos)])
  const stage = await insert('stages', { project_id: projectId, name: name.trim(), kind: 'todo', sort: pos + 1 })
  if (stage) toast(t('Spalte „{name}“ angelegt', { name: stage.name }))
  return stage
}

// Darf die Spalte eine Stelle nach links (-1) oder rechts (+1)? „Erledigt“ bleibt immer hinten,
// keine Spalte lässt sich dahinter schieben.
export function canMoveStage(stageId, dir) {
  const stage = getStage(stageId)
  if (!stage || stage.kind === 'done') return false
  const list = stagesOf(stage.project_id)
  const j = list.findIndex((s) => s.id === stageId) + dir
  return j >= 0 && j < list.length && list[j].kind !== 'done'
}

// Spalte mit der Nachbarspalte tauschen, danach alle sauber durchnummerieren
export async function moveStage(stageId, dir) {
  if (!canMoveStage(stageId, dir)) return
  const stage = getStage(stageId)
  const ids = stagesOf(stage.project_id).map((s) => s.id)
  const i = ids.indexOf(stageId)
  ;[ids[i], ids[i + dir]] = [ids[i + dir], ids[i]]
  await saveStageOrder(ids)
}

// Spalte per Ziehen vor oder hinter eine andere Spalte (Wunsch vom 06.12.2026). Spalten der Art
// „Erledigt“ bleiben hinten und lassen sich nicht ziehen, ein Ablegen auf ihnen heißt „davor“.
// Gibt die neue Reihenfolge zurück oder null, wenn sich nichts ändert (reine Rechnung).
export function stageOrderAfterDrop(list, stageId, targetId, after) {
  const open = list.filter((s) => s.kind !== 'done').map((s) => s.id)
  const done = list.filter((s) => s.kind === 'done').map((s) => s.id)
  if (!open.includes(stageId) || stageId === targetId) return null
  const rest = open.filter((id) => id !== stageId)
  const pos = rest.includes(targetId) ? rest.indexOf(targetId) + (after ? 1 : 0) : rest.length
  rest.splice(pos, 0, stageId)
  const ids = [...rest, ...done]
  return ids.join() === list.map((s) => s.id).join() ? null : ids
}
export async function moveStageTo(stageId, targetId, after) {
  const stage = getStage(stageId)
  if (!stage) return
  const ids = stageOrderAfterDrop(stagesOf(stage.project_id), stageId, targetId, after)
  if (ids) await saveStageOrder(ids)
}

// Ist das die einzige Spalte ihrer Art im Projekt? Dann landen Aufgaben, die eine Spalte dieser
// Art suchen (stageOfKind), danach in der ersten Spalte.
export function lastOfKindHint(stage) {
  if (!stage || stage.kind === 'done') return ''
  if (stagesOf(stage.project_id).filter((s) => s.kind === stage.kind).length > 1) return ''
  const label = (SETTINGS.stageKinds.find((k) => k.value === stage.kind) || {}).label || stage.kind
  const why = {
    todo: t('Neue Deals aus der Schnellerfassung und aus „Aufs Board“ landen danach ohne Hinweis in der ersten Spalte.'),
    waiting: t('Die Übersicht zeigt danach unter „Warte auf Rückmeldung“ nichts mehr aus dieser Pipeline.'),
  }[stage.kind] || t('Deals, die aus anderen Pipelines mit dieser Art hierher wandern, landen danach in der ersten Spalte.')
  return t('„{name}“ ist die letzte Spalte der Art „{label}“. {why}', { name: stage.name, label, why })
}

// Alle Aufgaben einer Spalte, auch die im Archiv (aus den geladenen Daten, nur für Anzeigen)
export const cardsInStage = (stageId) => state.db.cards.filter((c) => c.stage_id === stageId)

// Aufgaben einer Spalte direkt in der Datenbank zählen, auch archivierte
export async function countStageCards(stageId) {
  try {
    return await api.countStageCards(stageId)
  } catch (err) {
    toast(t('Die Deals in der Spalte ließen sich nicht zählen. {err}', { err: errorText(err) }), { error: true })
    return null
  }
}

// Spalte löschen. Liegen Aufgaben darin (auch archivierte), wandern sie vorher in einem Schritt in
// die Zielspalte, je Aufgabe mit Verlaufseintrag. Schlägt das fehl, bleibt die Spalte stehen.
// „Erledigt“ bleibt immer, weil Übersicht und Sales daran hängen.
export async function deleteStage(stageId, targetId = null) {
  const stage = getStage(stageId)
  if (!stage || stage.kind === 'done') return false
  const counted = await countStageCards(stageId)
  if (!counted) return false
  let moved = 0
  if (counted.total) {
    const target = getStage(targetId)
    if (!target || target.project_id !== stage.project_id || target.id === stage.id) {
      toast(t('Bitte eine Spalte wählen, in die die Deals kommen.'), { error: true })
      return false
    }
    try {
      moved = await api.moveStageCards(stage.id, target.id)
    } catch (err) {
      await reload()
      toast(t('Die Deals ließen sich nicht verschieben, die Spalte „{name}“ bleibt stehen. {err}', { name: stage.name, err: errorText(err) }), { error: true })
      return false
    }
  }
  try {
    await api.remove('stages', stage.id)
  } catch (err) {
    await reload()
    const done = moved ? (moved === 1 ? t('Der Deal ist verschoben, aber die Spalte ließ sich nicht löschen.') : t('Die {n} Deals sind verschoben, aber die Spalte ließ sich nicht löschen.', { n: moved })) : t('Die Spalte ließ sich nicht löschen.')
    toast(`${done} ${errorText(err)}`, { error: true })
    return false
  }
  await reload()
  toast(moved ? (moved === 1 ? t('Spalte gelöscht, 1 Deal verschoben.') : t('Spalte gelöscht, {n} Deals verschoben.', { n: moved })) : t('Spalte „{name}“ gelöscht.', { name: stage.name }))
  return true
}

// Teammitglied zu einem Namen aus einem Action Item („Anna“ oder „Anna Berger“)
export function memberByName(name) {
  const n = norm(name)
  if (!n) return null
  const list = activeMembers()
  return list.find((m) => norm(m.name) === n) || list.find((m) => norm(firstName(m.name)) === n) || null
}

export function personByName(name, candidates) {
  const n = norm(name)
  if (!n) return null
  const list = candidates || state.db.persons
  return list.find((p) => norm(p.name) === n) || list.find((p) => norm(firstName(p.name)) === n) || null
}

export const today = () => todayStr()

// ------------------------------------------------------------
// Meine Pipeline, weitere Zuständige, Unteraufgaben (36_meine_pipeline.sql)
// ------------------------------------------------------------
// Alle, denen eine Aufgabe gehört: Hauptperson und weitere Zuständige
export function cardHolders(card) {
  return [card.assignee, ...(card.mitzustaendig || [])].filter(Boolean).map(norm)
}
// Ohne Zuständige gehört eine Aufgabe, wer sie angelegt hat (wie „Meine“ in der Übersicht)
export function isCardOf(card, email) {
  const e = norm(email)
  const holders = cardHolders(card)
  return holders.length ? holders.includes(e) : norm(card.created_by || '') === e
}
export const subtasksOf = (cardId) =>
  (state.db.unteraufgaben || []).filter((u) => u.card_id === cardId).sort((a, b) => (a.position || 0) - (b.position || 0) || String(a.created_at).localeCompare(String(b.created_at)))
export const openSubtasksFor = (email) => (state.db.unteraufgaben || []).filter((u) => !u.erledigt_at && norm(u.zustaendig || '') === norm(email))
export function createSubtask(cardId, fields) {
  const position = Math.max(0, ...subtasksOf(cardId).map((u) => u.position || 0)) + 1
  return insert('unteraufgaben', { card_id: cardId, position, ...fields })
}
export const toggleSubtask = (u) => update('unteraufgaben', u.id, { erledigt_at: u.erledigt_at ? null : new Date().toISOString() })
// Löschen: wer sie angelegt hat, die Hauptperson der Aufgabe oder Admins
export function canDeleteSubtask(u) {
  if (isGuest()) return false
  const card = getCard(u.card_id)
  const me = norm(myEmail())
  return isAdmin() || norm(u.created_by || '') === me || (!!card && norm(card.assignee || '') === me)
}
export const deleteSubtask = (u) => remove('unteraufgaben', u.id)
export const setCoAssignees = (card, list) => update('cards', card.id, { mitzustaendig: list })

// In der Pipeline in eine Spalte der Art „kind“ ziehen: die passende Spalte im Projekt der Aufgabe
export function moveCardToKind(card, kind) {
  if (cardKind(card) === kind) return null
  const stage = stageOfKind(card.project_id, kind)
  if (!stage || stage.kind !== kind) {
    toast(t('Diese Pipeline hat keine passende Spalte.'), { error: true })
    return null
  }
  return update('cards', card.id, { stage_id: stage.id })
}

// ------------------------------------------------------------
// Anrufen (64_cloudtalk.sql, Dienst „cloudtalk“, Wunsch vom 06.12.2026)
// ------------------------------------------------------------
// Jede Nummer lässt sich „Mit Handy“ (tel:-Link, das eigene Telefon) oder „Mit CloudTalk“ wählen.
// CloudTalk ruft dann zuerst das eigene CloudTalk-Konto an (gleiche Adresse wie im CRM) und
// verbindet danach mit dem Kontakt. Den Anruf meldet CloudTalk selbst ans CRM (Aktivität „Anruf“
// mit Ergebnis, sonst „Anrufe ohne Kontakt“), die App trägt dafür nichts ein. Nach einem Anruf mit
// dem Handy fragt die App beim Zurückkommen „Anruf eintragen?“ (Erreicht, Nicht erreicht, Mailbox).
// Einstellung je Person: nutzer_einstellungen.werte.anrufen ('fragen', 'handy', 'cloudtalk').
export const CALL_MODES = ['fragen', 'handy', 'cloudtalk']
export async function loadCloudTalk() {
  if (isGuest() || !api.cloudtalk) {
    state.cloudtalk = { eingerichtet: false, konto: null }
  } else {
    // Ohne den Dienst (noch nicht hochgeladen) oder ohne Netz: wie nicht eingerichtet
    state.cloudtalk = (await api.cloudtalk('status').catch(() => null)) || { eingerichtet: false, konto: null, fehler: true }
  }
  emit()
  return state.cloudtalk
}
// Eigenes CloudTalk-Konto oder null (nicht eingerichtet, kein Konto mit meiner Adresse)
export const cloudTalkAccount = () => (state.cloudtalk && state.cloudtalk.eingerichtet && state.cloudtalk.konto) || null
export const callMode = () => (CALL_MODES.includes(state.prefs.anrufen) ? state.prefs.anrufen : 'fragen')

// Klick auf eine Nummer. call: { phone, name, personId, cardId }. true heißt: der tel:-Link soll
// das Telefon öffnen (Handy), false: die App kümmert sich (Auswahl oder CloudTalk).
export function beginCall(call) {
  const mode = callMode()
  if (isGuest() || !cloudTalkAccount() || mode === 'handy') {
    notePhoneCall(call)
    return true
  }
  if (mode === 'cloudtalk') cloudTalkCall(call)
  else openDialog({ kind: 'anrufen', call })
  return false
}
export async function cloudTalkCall(call) {
  try {
    await api.cloudtalk('anrufen', { nummer: call.phone })
    toast(t('CloudTalk ruft dich gleich an. Nimm ab, dann verbindet CloudTalk mit {name}.', { name: call.name || call.phone }))
    // Im Demo-Modus meldet „CloudTalk“ den Anruf sofort, sonst kommt er mit dem nächsten Laden
    if (isDemo) setTimeout(() => reload(), 200)
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    return false
  }
}

// Anruf mit dem Handy merken. Verlässt die Person die Seite (Telefon-App) und kommt nach
// mindestens 3 Sekunden zurück, fragt die App. Auch nach einem Neustart der App (sessionStorage),
// höchstens 3 Stunden lang.
const CALL_KEY = 'beqcrm-anruf'
const CALL_MAX_MS = 3 * 3600000
const CALL_MIN_MS = 3000
let callWatching = false
function storePendingCall() {
  try {
    if (state.pendingCall) sessionStorage.setItem(CALL_KEY, JSON.stringify(state.pendingCall))
    else sessionStorage.removeItem(CALL_KEY)
  } catch {
    // ohne sessionStorage: nur bis zum Neuladen
  }
}
export function notePhoneCall(call) {
  if (isGuest() || !call || !call.phone) return
  state.pendingCall = { phone: call.phone, name: call.name || null, personId: call.personId || null, cardId: call.cardId || null, at: Date.now(), left: false }
  storePendingCall()
  watchCallReturn()
}
function watchCallReturn() {
  if (callWatching) return
  callWatching = true
  const leave = () => {
    if (state.pendingCall && !state.pendingCall.left) {
      state.pendingCall.left = true
      storePendingCall()
    }
  }
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? leave() : askPendingCall()))
  window.addEventListener('blur', leave)
  window.addEventListener('focus', askPendingCall)
}
export function askPendingCall() {
  const p = state.pendingCall
  if (!p || document.visibilityState !== 'visible' || state.auth !== 'ready') return
  if (!p.left) return
  const age = Date.now() - p.at
  // Gleich wieder da (Rückfrage des Browsers abgebrochen) oder zu alt: nicht fragen
  if (age < CALL_MIN_MS || age > CALL_MAX_MS) {
    state.pendingCall = null
    storePendingCall()
    return
  }
  // Ein anderer Dialog ist offen: beim nächsten Zurückkommen fragen
  if (state.dialog) return
  state.pendingCall = null
  storePendingCall()
  openDialog({ kind: 'anruf-eintragen', call: p })
}
function restorePendingCall() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CALL_KEY) || 'null')
    if (saved && saved.at && Date.now() - saved.at < CALL_MAX_MS) {
      state.pendingCall = { ...saved, left: true }
      watchCallReturn()
      setTimeout(askPendingCall, 500)
    } else sessionStorage.removeItem(CALL_KEY)
  } catch {
    // nichts zu tun
  }
}
// Wohin ein eingetragener Anruf gehört: an den Deal, von dem aus angerufen wurde, sonst wie bei
// CloudTalk an den einzigen offenen Sales-Deal des Kontakts, sonst an den Kontakt
export function callTarget(call) {
  if (call.cardId && getCard(call.cardId)) return { card_id: call.cardId }
  if (!call.personId) return null
  const card = callCardFor(state.db, call.personId)
  return card ? { card_id: card.id } : { person_id: call.personId }
}
export async function logPhoneCall(call, ergebnis) {
  const target = callTarget(call)
  if (!target) return null
  const at = new Date(call.at || Date.now())
  const pad = (n) => String(n).padStart(2, '0')
  const saved = await createActivity({
    ...target,
    art: 'anruf',
    faellig: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    uhrzeit: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
    erledigt_at: new Date().toISOString(),
    ergebnis,
  })
  if (saved) {
    const label = (ANRUF_RESULTS.find((r) => r.value === ergebnis) || { label: ergebnis }).label
    toast(t('Anruf eingetragen: {result}', { result: label }))
  }
  return saved
}

// Anrufe ohne Kontakt (Nummer bei keinem Kontakt): eigene und solche ohne Person, Admins alle.
// Zuordnen legt die Aktivität an und merkt sich die Nummer am Kontakt (anruf_zuordnen()).
export async function loadUnknownCalls() {
  state.unknownCalls = isGuest() || !api.unknownCalls ? [] : (await api.unknownCalls().catch(() => [])) || []
}
export const unknownCalls = () => state.unknownCalls || []
export async function assignUnknownCall(row, personId, remember) {
  try {
    await api.assignUnknownCall(row.id, personId, remember)
    await reload()
    toast(t('Anruf beim Kontakt eingetragen'))
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    await loadUnknownCalls()
    emit()
    return false
  }
}
export async function ignoreUnknownCall(row) {
  try {
    await api.ignoreUnknownCall(row.id)
    state.unknownCalls = unknownCalls().filter((x) => x.id !== row.id)
    emit()
    toast(t('Anruf ausgeblendet'))
    return true
  } catch (err) {
    toast(errorText(err), { error: true })
    await loadUnknownCalls()
    emit()
    return false
  }
}
