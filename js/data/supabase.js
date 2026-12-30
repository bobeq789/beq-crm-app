// Echte Datenbank: Supabase. Gleiche Schnittstelle wie demo.js.
// Die Bibliothek wird erst geladen, wenn sie gebraucht wird (im Demo-Modus nie).
import { TABLES, OPTIONAL_TABLES } from './rules.js'
import { timedFetch } from '../lib/net.js'
import { syncTable } from '../lib/sync.js'
import { t } from '../i18n.js'

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = src
    s.onload = resolve
    s.onerror = () => reject(new Error('Bibliothek konnte nicht geladen werden'))
    document.head.appendChild(s)
  })
}

// Art des Links aus einer Mail (Passwort zurücksetzen, Einladung, Bestätigung) oder der
// Rückkehr von Google, bevor Supabase die Adresse aufräumt. Fehler kommen im Hash oder in ?…
function readLinkInfo() {
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : ''
  const hash = raw.includes('access_token') || raw.includes('error') ? new URLSearchParams(raw) : new URLSearchParams()
  const query = new URLSearchParams(location.search)
  const pick = (k) => hash.get(k) || query.get(k)
  return {
    type: hash.get('type'),
    tokens: hash.has('access_token'),
    error: pick('error_code') || pick('error'),
    errorDescription: pick('error_description'),
  }
}

// Lange Texte lädt die App erst beim Öffnen. Diese Spalten kommen beim Start ohne sie.
const LIST_COLUMNS = {
  meetings: 'id,title,held_at,duration_min,project_id,action_items,extra_names,source,external_id,created_by,created_at,updated_at,privat,teilnehmer_team,transkript_quelle,transkript_at,transkript_laenge',
  emails: 'id,message_id,thread_id,mailbox,provider_id,direction,from_email,from_name,to_emails,cc_emails,subject,sent_at,attachments,created_at,snippet,labels,attachment_list,mailboxes,ungelesen',
}
// Ein Meeting ganz, aber ohne Transkript (das kann bis 2 Millionen Zeichen haben und kommt erst beim
// Aufklappen über fetchTranscript(), 50_meeting_transkript.sql)
const MEETING_FULL = LIST_COLUMNS.meetings + ',summary'
const rowColumns = (table) => (table === 'meetings' ? MEETING_FULL : '*')
// Nur Änderungen nachladen (94_nachladen.sql): diese Tabellen haben sync_at, gleich mit sync_tabellen()
export const SYNC_TABLES = ['cards', 'persons', 'organizations', 'notes', 'events', 'event_persons', 'emails', 'email_persons', 'aktivitaeten', 'deals']
// Sicherheitsabstand: Zeilen, deren Schreiben beim letzten Mal noch nicht abgeschlossen war
const SYNC_MARGIN_MS = 5 * 60 * 1000
// Diese Tabellen sieht ein Gast ohnehin nicht, also gar nicht erst fragen
const TEAM_ONLY = new Set(['meetings', 'meeting_persons', 'events', 'event_persons', 'emails', 'email_persons'])

// Geheimnisse für „Postfach verbinden“ (95_postfach_bestaetigen.sql): je Start eins, höchstens 5,
// 20 Minuten gültig, nur in diesem Browser. Gewählt wird über den Anfang des SHA-256.
const NONCE_KEY = 'beqcrm-postfach-geheimnis'
const NONCE_MAX_MS = 20 * 60 * 1000
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
async function nonceHash(nonce) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)))
}
function readNonces() {
  try {
    const list = JSON.parse(localStorage.getItem(NONCE_KEY) || '[]')
    return Array.isArray(list) ? list.filter((x) => x && x.n && Date.now() - x.at < NONCE_MAX_MS) : []
  } catch {
    return []
  }
}
async function rememberMailboxNonce(nonce) {
  const list = [{ n: nonce, k: (await nonceHash(nonce)).slice(0, 8), at: Date.now() }, ...readNonces()].slice(0, 5)
  try {
    localStorage.setItem(NONCE_KEY, JSON.stringify(list))
  } catch {
    // ohne Speicher geht nur das eigene Postfach
  }
}
async function takeMailboxNonce(key) {
  const list = readNonces()
  const hit = list.find((x) => x.k === key)
  try {
    localStorage.setItem(NONCE_KEY, JSON.stringify(list.filter((x) => x !== hit)))
  } catch {
    // still
  }
  return hit ? hit.n : null
}

// Meldung eines Dienstes als Fehler für errorText() (schon für Menschen geschrieben)
function functionError(res, body) {
  const e = new Error(
    body.error || (res.status === 404 ? t('Dieser Dienst ist in Supabase noch nicht eingerichtet. Bitte melde dich beim Admin.') : t('Google ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.'))
  )
  e.code = 'meldung'
  return e
}

export async function createSupabaseApi(config) {
  const link = readLinkInfo()
  await loadScript('vendor/@supabase/supabase-js/supabase.js')
  const client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'beqcrm-auth' },
    // Zeitgrenze für Datenbank und Anmeldung (lib/net.js, App Version 113)
    global: { fetch: timedFetch() },
  })

  // Edge Function mit der Anmeldung der Person aufrufen
  async function callFunction(name, payload) {
    const { data } = await client.auth.getSession()
    if (!data.session) throw new Error('JWT expired')
    try {
      return await fetch(config.supabaseUrl + '/functions/v1/' + name, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + data.session.access_token, apikey: config.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    } catch {
      throw new Error('Failed to fetch')
    }
  }

  const check = ({ data, error }) => {
    if (error) throw error
    return data
  }

  // Vorübergehende Fehler beim Laden (Befund vom 21.12.2026): Während des Google-Abgleichs bricht die
  // Datenbank einzelne Abfragen nach 8 Sekunden ab (57014, Antwort 500), dazu Netzfehler und 502 bis 504.
  // Weil der Start alle Tabellen braucht, sah das wie eine gescheiterte Anmeldung aus. Solche Fehler
  // versucht die App bis zu dreimal nach kurzer Pause erneut. Fehlende Rechte und Anmeldung nie.
  function isTransientError(res) {
    const e = res.error
    if (!e) return false
    if (e.code === '57014') return true
    if (res.status >= 500 || res.status === 0) return true
    return /failed to fetch|network|timeout|load failed/i.test(e.message || '')
  }
  const RETRY_WAIT_MS = [1500, 4000, 8000]
  async function withRetry(run) {
    for (let attempt = 0; ; attempt++) {
      const res = await run()
      if (!isTransientError(res) || attempt >= RETRY_WAIT_MS.length) return res
      await new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS[attempt]))
    }
  }

  // Supabase liefert höchstens 1000 Zeilen auf einmal, deshalb seitenweise laden
  async function fetchAll(table) {
    const pageSize = 1000
    let from = 0
    let rows = []
    for (;;) {
      const page = from
      const data = check(await withRetry(() => client.from(table).select(LIST_COLUMNS[table] || '*').range(page, page + pageSize - 1)))
      rows = rows.concat(data)
      if (data.length < pageSize) return rows
      from += pageSize
    }
  }

  // Zeilen, die seit `since` angelegt oder geändert wurden (94_nachladen.sql), seitenweise
  async function fetchSince(table, since) {
    const pageSize = 1000
    let from = 0
    let rows = []
    for (;;) {
      const page = from
      const data = check(
        await withRetry(() =>
          client.from(table).select(LIST_COLUMNS[table] || '*').gte('sync_at', since).order('sync_at').order('id').range(page, page + pageSize - 1),
        ),
      )
      rows = rows.concat(data)
      if (data.length < pageSize) return rows
      from += pageSize
    }
  }

  // Leads für Sales-Einblick ohne Admin (72_sales_einblick.sql): Kampagne, Anzeige, Eingang und Trichter,
  // ohne Deal. Gleiche Form wie lead_quellen, der Trichter steht in „trichter“. Vor 72 oder ohne Recht: leer.
  async function leadFunnel() {
    const pageSize = 1000
    let from = 0
    let rows = []
    for (;;) {
      const { data, error } = await client.rpc('lead_trichter').range(from, from + pageSize - 1)
      if (error) return rows
      rows = rows.concat(
        (data || []).map((r) => ({
          card_id: null,
          kampagne: r.kampagne,
          kampagne_id: r.kampagne_id,
          anzeige_id: r.anzeige_id,
          eingang_at: r.eingang_at,
          trichter: { termin: !!r.termin, erschienen: !!r.erschienen, wonCents: r.gewonnen_cents == null ? null : Number(r.gewonnen_cents) },
        }))
      )
      if (!data || data.length < pageSize) return rows
      from += pageSize
    }
  }

  return {
    mode: 'supabase',
    linkType: link.type,
    linkTokens: link.tokens,
    linkError: link.error,
    linkErrorDescription: link.errorDescription,

    // ---------- Anmeldung ----------
    async getSession() {
      const { data, error } = await client.auth.getSession()
      if (!data.session) {
        // Anmeldung gespeichert, aber das Erneuern scheiterte am Netz (zum Beispiel nach Tagen
        // Pause im Funkloch): nicht wie abgemeldet behandeln. supabase-js behält die Anmeldung in
        // diesem Fall, beim nächsten Versuch mit Netz geht es weiter.
        if (error && (error.name === 'AuthRetryableFetchError' || error.status === 0 || /fetch|network|load failed/i.test(error.message || ''))) {
          const offline = new Error('offline')
          offline.offline = true
          throw offline
        }
        return null
      }
      const meta = data.session.user.app_metadata || {}
      const providers = meta.providers || (meta.provider ? [meta.provider] : [])
      return { email: data.session.user.email, google: providers.includes('google') }
    },
    // Gespeicherte Anmeldung ohne Netz gelesen: { email, aal } oder null. Nur um zu entscheiden, ob die
    // App sofort den Stand vom Gerät zeigt (data/cache.js). Vertraut wird ihr nicht: Danach prüft
    // afterLogin() wie immer Rolle und zweiten Faktor bei Supabase.
    storedSession() {
      try {
        const raw = JSON.parse(localStorage.getItem('beqcrm-auth') || 'null')
        const s = raw && (raw.currentSession || raw)
        if (!s || !s.access_token || !s.user || !s.user.email) return null
        const part = s.access_token.split('.')[1] || ''
        const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)))
        return { email: String(s.user.email).toLowerCase(), aal: claims.aal || null }
      } catch {
        return null
      }
    },
    // Gibt es auf diesem Gerät eine gespeicherte Anmeldung? (für „Keine Verbindung“ statt Anmeldeseite)
    hasStoredSession() {
      try {
        return !!localStorage.getItem('beqcrm-auth')
      } catch {
        return false
      }
    },
    onAuthChange(cb) {
      client.auth.onAuthStateChange((event, session) => cb(event, session ? { email: session.user.email } : null))
    },
    async signIn(email, password) {
      check(await client.auth.signInWithPassword({ email, password }))
    },
    async signOut() {
      await client.auth.signOut()
    },
    // Mit Google anmelden: Weiterleitung zu Google, zurück auf diese Seite (nur Konten der beQ)
    async signInWithGoogle() {
      check(
        await client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account', hd: 'beq.com' } },
        })
      )
    },
    // Konto mit Passwort anlegen, Supabase schickt eine Bestätigungsmail
    async signUp(email, password) {
      return check(await client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }))
    },
    // beq.com-Adresse nach der Anmeldung ins Team (11_anmeldung_beq.sql), liefert die Rolle
    async joinTeam() {
      const { data, error } = await client.rpc('join_beq_team')
      return error ? null : data
    },
    async resetPassword(email) {
      check(await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }))
    },
    async updatePassword(password) {
      check(await client.auth.updateUser({ password }))
    },
    async myRole() {
      return check(await client.rpc('my_role'))
    },
    async adminName() {
      const { data, error } = await client.rpc('crm_admin_name')
      return error ? null : data
    },

    // ---------- Zweiter Faktor (TOTP) ----------
    async mfaStatus() {
      const aal = check(await client.auth.mfa.getAuthenticatorAssuranceLevel())
      const factors = check(await client.auth.mfa.listFactors())
      return { level: aal.currentLevel, factors: (factors.totp || []).filter((f) => f.status === 'verified') }
    },
    async mfaEnroll() {
      // Reste abgebrochener Versuche entfernen, sonst scheitert ein neuer Versuch am gleichen Namen
      const factors = check(await client.auth.mfa.listFactors())
      for (const f of factors.all || []) {
        if (f.status === 'unverified') await client.auth.mfa.unenroll({ factorId: f.id })
      }
      const data = check(
        await client.auth.mfa.enroll({
          factorType: 'totp',
          issuer: 'beQ CRM',
          friendlyName: 'beQ CRM ' + new Date().toISOString().slice(0, 16).replace('T', ' '),
        })
      )
      return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri }
    },
    async mfaVerify(factorId, code) {
      check(await client.auth.mfa.challengeAndVerify({ factorId, code }))
    },
    // Nach dem Einrichten eines neuen Faktors die alten entfernen
    async mfaRemoveOthers(keepId) {
      const factors = check(await client.auth.mfa.listFactors())
      for (const f of factors.totp || []) {
        if (f.id !== keepId) check(await client.auth.mfa.unenroll({ factorId: f.id }))
      }
    },

    // ---------- Claude-Zugang (E1, 25_claude_zugang.sql, Supabase OAuth Server) ----------
    // Anfrage von Claude: Name, Weiterleitung, Kennung. War Claude schon erlaubt, liefert
    // Supabase nur noch redirect_url (ohne authorization_id).
    async claudeDetails(authorizationId) {
      return check(await client.auth.oauth.getAuthorizationDetails(authorizationId))
    },
    // Erst die Freigabe im CRM (mit zweitem Faktor), dann die Zustimmung bei Supabase
    async claudeApprove(authorizationId, { clientId, clientName, redirectHost }) {
      check(await client.rpc('claude_freigabe_erteilen', { p_client_id: clientId, p_client_name: clientName || null, p_redirect_host: redirectHost || null }))
      const data = check(await client.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true }))
      return (data && data.redirect_url) || null
    },
    async claudeDeny(authorizationId) {
      const data = check(await client.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true }))
      return (data && data.redirect_url) || null
    },
    // Zugänge, die Supabase für diese Person kennt (null, wenn Supabase die Liste nicht liefert)
    async claudeGrants() {
      const fn = client.auth.oauth.listGrants || client.auth.oauth.getUserGrants
      if (!fn) return null
      const { data, error } = await fn.call(client.auth.oauth)
      if (error || !Array.isArray(data)) return null
      return data.map((g) => ({ clientId: String(g.client_id || (g.client && (g.client.client_id || g.client.id)) || ''), name: g.client_name || (g.client && (g.client.client_name || g.client.name)) || null })).filter((g) => g.clientId)
    },
    // Freigaben im CRM (nicht entzogen)
    async claudeAccesses() {
      return check(await client.rpc('meine_claude_zugaenge'))
    },
    // Entziehen: zuerst im CRM (sperrt sofort), dann bei Supabase (meldet Claude ab)
    async claudeRevoke(clientId) {
      check(await client.rpc('claude_freigabe_entziehen', { p_client_id: clientId }))
      await this.claudeRevokeGrant(clientId)
    },
    async claudeRevokeGrant(clientId) {
      const { error } = await client.auth.oauth.revokeGrant({ clientId })
      if (error) throw error
    },

    // ---------- Daten ----------
    async loadAll(role) {
      const guest = role === 'gast'
      const tables = TABLES.filter((t) => !(guest && TEAM_ONLY.has(t)) && !(guest && t === 'team_members'))
      const lists = await Promise.all(tables.map(fetchAll))
      const db = Object.fromEntries([...TABLES, ...OPTIONAL_TABLES].map((t) => [t, []]))
      tables.forEach((t, i) => (db[t] = lists[i]))
      // Verzichtbare Tabellen (zum Beispiel project_shares vor 05_projekte_teilen.sql): Fehler heißt leer
      const optional = await Promise.all(OPTIONAL_TABLES.map((t) => fetchAll(t).catch(() => [])))
      OPTIONAL_TABLES.forEach((t, i) => (db[t] = optional[i]))
      if (guest) {
        // Gäste lesen das Team nur über crm_users() (Name und Rolle für die Anzeige)
        const users = check(await client.rpc('crm_users'))
        db.team_members = users.map((u) => ({ id: u.email, email: u.email, name: u.name, role: u.role, active: true }))
      }
      return db
    },
    // Nur Änderungen nachladen (94_nachladen.sql, Stufe 3). prev: bisheriger Stand (vom Gerät oder
    // aus dem Speicher), cursors: { <tabelle>: { max } } vom letzten Mal. Gibt { db, cursors, changed }
    // zurück (changed: Tabellen, deren Zeilen sich geändert haben, mit den neu geholten Kennungen),
    // oder null, wenn das so nicht geht (vor 94, Gast, kein Stand): dann lädt die App alles.
    // Stand je Tabelle als Ausgangspunkt fürs nächste Nachladen, vor einem vollen Laden geholt.
    // null vor 94_nachladen.sql oder bei Fehlern (dann bleibt es beim vollen Laden).
    async syncCursors(role) {
      if (role === 'gast') return null
      const { data, error } = await client.rpc('sync_stand')
      if (error || !data) return null
      return Object.fromEntries(Object.entries(data).map(([t, s]) => [t, { max: (s && s.max) || null }]))
    },
    async loadDelta(role, prev, cursors) {
      if (role === 'gast' || !prev || !cursors) return null
      const res = await withRetry(() => client.rpc('sync_stand'))
      if (res.error) {
        if (['PGRST202', '42883'].includes(res.error.code)) return null
        check(res)
      }
      const stand = res.data || {}
      const db = Object.fromEntries([...TABLES, ...OPTIONAL_TABLES].map((t) => [t, []]))
      const next = {}
      const changed = {}
      // Kleine Tabellen wie bisher ganz
      const small = TABLES.filter((t) => !SYNC_TABLES.includes(t))
      const smallLists = await Promise.all(small.map(fetchAll))
      small.forEach((t, i) => (db[t] = smallLists[i]))
      const optSmall = OPTIONAL_TABLES.filter((t) => !SYNC_TABLES.includes(t))
      const optLists = await Promise.all(optSmall.map((t) => fetchAll(t).catch(() => [])))
      optSmall.forEach((t, i) => (db[t] = optLists[i]))
      await Promise.all(
        SYNC_TABLES.map(async (t) => {
          const optional = OPTIONAL_TABLES.includes(t)
          const all = () => (optional ? fetchAll(t).catch(() => []) : fetchAll(t))
          const s = stand[t]
          if (!s) {
            // Tabelle fehlt im Stand (sollte nicht vorkommen): ganz laden
            db[t] = await all()
            changed[t] = null
            return
          }
          const io = {
            all,
            since: (iso) => fetchSince(t, iso),
            ids: async () => check(await withRetry(() => client.rpc('sync_ids', { p_tabelle: t }))),
            byIds: async (list) => check(await withRetry(() => client.from(t).select(LIST_COLUMNS[t] || '*').in('id', list))),
          }
          const r = await syncTable(prev[t] || [], cursors[t], s, io, SYNC_MARGIN_MS)
          db[t] = r.rows
          next[t] = r.cursor
          if (r.changed === null || r.changed.size) changed[t] = r.changed
        }),
      )
      return { db, cursors: next, changed }
    },
    // Block aus dem alten CRM (29_altcrm.sql), nur für das Team
    async fetchAltdaten(personId) {
      const row = check(await client.from('kontakt_altdaten').select('inhalt').eq('person_id', personId).maybeSingle())
      return row ? row.inhalt : ''
    },
    // Angeheftete Deals der angemeldeten Person (47_angeheftet.sql). Vor der Datei: leer.
    async pins() {
      const { data, error } = await client.from('deal_angeheftet').select('card_id,created_at')
      if (error) return []
      return data || []
    },
    async pin(cardId) {
      check(await client.from('deal_angeheftet').insert({ card_id: cardId }))
    },
    async unpin(cardId) {
      check(await client.from('deal_angeheftet').delete().eq('card_id', cardId))
    },
    async fetchRow(table, id) {
      return check(await client.from(table).select(rowColumns(table)).eq('id', id).maybeSingle())
    },
    // ---------- Transkripte (50_meeting_transkript.sql, Edge Function „meeting-import“) ----------
    // Transkript eines Meetings ('' wenn keins). Die Zugriffsregel von meetings gilt.
    async fetchTranscript(id) {
      const row = check(await client.from('meetings').select('transkript').eq('id', id).maybeSingle())
      return row ? row.transkript || '' : null
    },
    // Fireflies verbunden? Nur ja oder nein, der Schlüssel kommt nie zurück. null: SQL fehlt noch.
    async firefliesConnected() {
      try {
        return !!check(await client.rpc('fireflies_verbunden'))
      } catch {
        return null
      }
    },
    async setFirefliesKey(key) {
      check(await client.rpc('fireflies_schluessel_setzen', { p_schluessel: key }))
    },
    async removeFirefliesKey() {
      check(await client.rpc('fireflies_schluessel_entfernen'))
    },
    // ---------- E-Mail bei neuen Deals (51_mail_hinweis.sql, Edge Function „mail-hinweis“) ----------
    // { an, adresse, neu_adresse } oder null, wenn die SQL-Datei noch fehlt
    async mailNoticeStatus() {
      try {
        const rows = check(await client.rpc('mail_hinweis_status')) || []
        return rows[0] || null
      } catch {
        return null
      }
    },
    async mailNoticeSwitch(on) {
      check(await client.rpc('mail_hinweis_schalten', { p_an: !!on }))
    },
    async mailNoticeOwn() {
      check(await client.rpc('mail_hinweis_eigene'))
    },
    async mailNoticeDiscard() {
      check(await client.rpc('mail_hinweis_verwerfen'))
    },
    // true, wenn der Code stimmt, sonst false (abgelaufen: Fehler mit Meldung)
    async mailNoticeConfirm(code) {
      return !!check(await client.rpc('mail_hinweis_bestaetigen', { p_code: code }))
    },
    // Code an eine andere Adresse schicken (der Dienst sendet über das Absender-Postfach)
    async mailNoticeSendCode(address) {
      const res = await callFunction('mail-hinweis', { action: 'code', adresse: address })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Eigene aktive Postfächer mit „Gemini-Transkripte lesen“ ja oder nein
    async mailboxRights() {
      try {
        return check(await client.rpc('postfach_rechte')) || []
      } catch {
        return null
      }
    },
    async geminiOff(address) {
      check(await client.rpc('postfach_gemini_aus', { p_address: address }))
    },
    // Meeting-Daten aus Fireflies oder Gemini zu einer eigenen Mail (gespeichert wird in der App)
    async meetingImport(action, emailId) {
      const res = await callFunction('meeting-import', { action, email_id: emailId })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    async searchMeetingSummaries(q) {
      const pattern = '%' + q.replace(/[%_\\]/g, (c) => '\\' + c) + '%'
      const data = check(await client.from('meetings').select('id').ilike('summary', pattern).limit(300))
      return data.map((r) => r.id)
    },
    // ---------- Follow-up (20_follow_up.sql), nur eigene aktive Postfächer ----------
    // Fehlt die SQL-Datei noch, kommt einfach nichts (statt einer Fehlermeldung)
    async antwortenOffen() {
      try {
        return check(await client.rpc('antworten_offen')) || []
      } catch {
        return []
      }
    },
    async mailsOhneAntwort(days = 60) {
      try {
        return check(await client.rpc('mails_ohne_antwort', { p_tage: days })) || []
      } catch {
        return null
      }
    },
    async postfachNeu() {
      try {
        return (check(await client.rpc('postfach_neu')) || []).map((r) => r.email_id)
      } catch {
        return []
      }
    },
    async postfachGesehen() {
      try {
        return check(await client.rpc('postfach_gesehen'))
      } catch {
        return null
      }
    },
    // „Braucht keine Antwort“ und zurück
    async dismissThread(mailbox, verlauf) {
      check(await client.from('nachfass_aus').upsert({ mailbox, verlauf, at: new Date().toISOString() }, { onConflict: 'person,mailbox,verlauf' }))
    },
    async undismissThread(mailbox, verlauf) {
      check(await client.from('nachfass_aus').delete().eq('mailbox', mailbox).eq('verlauf', verlauf))
    },
    // ---------- Persönliche Einstellungen (21_nutzer_einstellungen.sql), eine Zeile je Person ----------
    async loadPrefs() {
      try {
        const row = check(await client.from('nutzer_einstellungen').select('werte').maybeSingle())
        return (row && row.werte) || {}
      } catch {
        return {}
      }
    },
    async savePrefs(email, werte) {
      check(await client.from('nutzer_einstellungen').upsert({ person: String(email).toLowerCase(), werte }, { onConflict: 'person' }))
    },
    // Mail-Verfolgung (27_mail_spur.sql): Zahlen je eigener verfolgter Mail. Fehlt die SQL-Datei
    // noch, kommt einfach nichts.
    async mailSpuren() {
      try {
        return check(await client.rpc('meine_mail_spuren')) || []
      } catch {
        return []
      }
    },
    // ---------- Chat (30_chat.sql) ----------
    // Räume, Mitglieder und Zahlen über chat_uebersicht(), Nachrichten seitenweise. Fehlt die
    // SQL-Datei noch, gibt es einfach keinen Chat (null).
    async chatOverview() {
      const { data, error } = await client.rpc('chat_uebersicht')
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return null
        throw error
      }
      return data || []
    },
    async chatMessages(raumId, before = null, limit = 50) {
      let q = client.from('chat_nachrichten').select('*').eq('raum_id', raumId).is('antwort_auf', null).order('created_at', { ascending: false }).limit(limit)
      if (before) q = q.lt('created_at', before)
      return check(await q)
    },
    async chatSend({ id, raum_id, text, erwaehnt, antwort_auf, anhaenge }) {
      const row = { id, raum_id, text, erwaehnt }
      if (antwort_auf) row.antwort_auf = antwort_auf
      if (anhaenge && anhaenge.length) row.anhaenge = anhaenge
      return check(await client.from('chat_nachrichten').insert(row).select().single())
    },
    // Fehler und Hänger aus dem Browser (91_systemwache.sql). Person setzt die Datenbank.
    async reportErrors(rows) {
      check(await client.from('app_fehler').insert(rows.map((r) => ({ art: r.art, meldung: r.meldung, quelle: r.quelle, seite: r.seite, version: r.version, geraet: r.geraet, dauer_ms: r.dauer_ms, anzahl: r.anzahl, zuerst_at: r.zuerst_at }))))
    },
    // Nur Admins: App-Fehler der letzten Tage (Team-Seite) und offene Meldungen der Systemwache
    async appErrors(days = 7) {
      const since = new Date(Date.now() - days * 86400000).toISOString()
      return check(await client.from('app_fehler').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(500))
    },
    async systemNotices() {
      const { data, error } = await client.from('system_meldungen').select('*').is('erledigt_at', null).order('seit', { ascending: false })
      if (error) return []
      return data || []
    },
    // App-Version melden (86_app_version.sql): je Person zuletzt gestartete Fassung für die Team-Seite
    async reportAppVersion(version) {
      check(await client.rpc('app_version_melden', { p_version: version }))
    },
    // Profilfotos (38_profilfotos.sql): signierte Links für eine Stunde, hochladen in den eigenen
    // Ordner, setzen über profilfoto_setzen() (gibt den alten Pfad zurück, die alte Datei fliegt raus).
    async profilePhotoUrls(paths) {
      if (!paths.length) return {}
      const { data, error } = await client.storage.from('profilfotos').createSignedUrls(paths, 3600)
      if (error) return {}
      return Object.fromEntries((data || []).filter((x) => x.signedUrl && !x.error).map((x) => [x.path, x.signedUrl]))
    },
    async uploadProfilePhoto(blob) {
      const { data: auth } = await client.auth.getUser()
      if (!auth || !auth.user) throw new Error('session')
      const path = `${auth.user.id}/${Date.now()}.jpg`
      const { error } = await client.storage.from('profilfotos').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
      if (error) throw error
      const old = check(await client.rpc('profilfoto_setzen', { p_pfad: path }))
      if (old && old !== path) await client.storage.from('profilfotos').remove([old]).catch(() => {})
      return path
    },
    // Funktion und Telefon (80_angebote_vorbereitung.sql), nur die eigene Zeile
    async saveTeamProfile(funktion, telefon) {
      check(await client.rpc('team_profil_setzen', { p_funktion: funktion, p_telefon: telefon }))
    },
    async removeProfilePhoto() {
      const old = check(await client.rpc('profilfoto_setzen', { p_pfad: null }))
      if (old) await client.storage.from('profilfotos').remove([old]).catch(() => {})
    },
    // Wer schon angemeldet ist (37_team_online.sql). Fehlt die Funktion noch, null: dann zeigt der
    // Chat alle aktiven Teammitglieder.
    async teamSignedIn() {
      const { data, error } = await client.rpc('team_angemeldet')
      if (error) return null
      return (data || []).map((x) => String(typeof x === 'string' ? x : Object.values(x)[0]).toLowerCase())
    },
    // Wer gerade online ist: Presence im privaten Realtime-Kanal „crm-online“ (Regeln in
    // 37_team_online.sql, nur Teammitglieder). onSync bekommt die Adressen aller Verbundenen.
    // version: geladene App-Version (update.js), seit App Version 87. onSync(emails, versions) mit
    // versions = { email: [Version je offenem Gerät oder Tab, null bei Fassungen vor 87] }
    // Reißt die Verbindung ab (Ruhezustand, Netzwechsel), baut die Funktion sie selbst neu auf
    // (2, 5, 15, 30 Sekunden, wie der Chat, Befund vom 23.12.2026).
    presenceJoin(email, onSync, version = null) {
      let channel = null
      let stopped = false
      let retry = null
      let tries = 0
      const seit = new Date().toISOString()
      const join = () => {
        const ch = client.channel('crm-online', { config: { private: true, presence: { key: email } } })
        channel = ch
        ch.on('presence', { event: 'sync' }, () => {
          const st = ch.presenceState()
          const versions = {}
          for (const [key, metas] of Object.entries(st)) versions[key] = (metas || []).map((m) => (m && m.version) || null)
          onSync(Object.keys(st), versions)
        })
        ch.subscribe((status) => {
          if (stopped || ch !== channel) return
          if (status === 'SUBSCRIBED') {
            tries = 0
            ch.track({ seit, version }).catch(() => {})
          } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && !retry) {
            const wait = [2000, 5000, 15000, 30000][Math.min(tries++, 3)]
            retry = setTimeout(() => {
              retry = null
              if (stopped) return
              const old = channel
              channel = null
              Promise.resolve(client.removeChannel(old)).catch(() => {})
              join()
            }, wait)
          }
        })
      }
      join()
      return () => {
        stopped = true
        clearTimeout(retry)
        if (channel) client.removeChannel(channel)
      }
    },
    // Mitteilungen aufs Handy (34_chat_push.sql)
    async pushKey() {
      return check(await client.rpc('push_schluessel'))
    },
    async pushDevices() {
      return check(await client.from('push_abos').select('endpoint,geraet,created_at,zuletzt_gesendet').order('created_at'))
    },
    async pushSave({ endpoint, p256dh, auth, geraet }) {
      check(await client.rpc('push_abo_speichern', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_geraet: geraet || null }))
    },
    async pushRemove(endpoint) {
      check(await client.rpc('push_abo_entfernen', { p_endpoint: endpoint }))
    },
    async pushTest() {
      return check(await client.rpc('push_test_anfordern'))
    },
    // Dateien im Chat (33_chat_dateien.sql): privater Bucket „chat“, Pfad <Raum-ID>/<Zeit>-<Name>
    async chatUpload(path, file) {
      const { error } = await client.storage.from('chat').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
      if (error) throw error
    },
    // Signierte Links, eine Stunde gültig. Ohne Recht fehlt der Pfad in der Antwort.
    async chatFileUrls(paths) {
      if (!paths.length) return []
      const { data, error } = await client.storage.from('chat').createSignedUrls(paths, 3600)
      if (error) throw error
      return (data || []).filter((d) => d && d.signedUrl && !d.error).map((d) => ({ path: d.path, signedUrl: d.signedUrl }))
    },
    // Nur eigene Dateien (Regel crm_chat_loeschen), anderes löscht Supabase still nicht
    async chatRemoveFiles(paths) {
      if (!paths.length) return
      const { error } = await client.storage.from('chat').remove(paths)
      if (error) throw error
    },
    // Antworten im Verlauf, Reaktionen, Suche (32_chat_verlauf.sql)
    async chatThread(parentId) {
      return check(await client.from('chat_nachrichten').select('*').eq('antwort_auf', parentId).order('created_at', { ascending: true }).limit(500))
    },
    async chatReactions(ids) {
      if (!ids.length) return []
      const out = []
      for (let i = 0; i < ids.length; i += 100) {
        out.push(...check(await client.from('chat_reaktionen').select('nachricht_id,email,zeichen').in('nachricht_id', ids.slice(i, i + 100)).eq('aktiv', true)))
      }
      return out
    },
    async chatReact(id, zeichen, aktiv) {
      check(await client.rpc('chat_reagieren', { p_nachricht: id, p_zeichen: zeichen, p_aktiv: aktiv }))
    },
    async chatSearch(q) {
      const pattern = '%' + String(q).trim().replace(/[%_\\]/g, (c) => '\\' + c) + '%'
      return check(
        await client.from('chat_nachrichten').select('id,raum_id,autor,text,created_at,antwort_auf').ilike('text', pattern).is('geloescht_at', null).order('created_at', { ascending: false }).limit(50)
      )
    },
    async chatEdit(id, patch) {
      const row = patch.geloescht ? { geloescht_at: new Date().toISOString() } : { text: patch.text, erwaehnt: patch.erwaehnt || [] }
      return check(await client.from('chat_nachrichten').update(row).eq('id', id).select().single())
    },
    async chatCreateChannel({ name, beschreibung, offen, mitglieder }) {
      return check(await client.rpc('chat_kanal_anlegen', { p_name: name, p_beschreibung: beschreibung || null, p_offen: offen !== false, p_mitglieder: mitglieder || [] }))
    },
    async chatDirect(email) {
      return check(await client.rpc('chat_direkt', { p_email: email }))
    },
    async chatCreateGroup({ mitglieder, name }) {
      return check(await client.rpc('chat_gruppe_anlegen', { p_mitglieder: mitglieder || [], p_name: name || null }))
    },
    async chatAddMembers(raumId, emails) {
      check(await client.rpc('chat_mitglieder_hinzufuegen', { p_raum: raumId, p_mitglieder: emails }))
    },
    async chatRemoveMember(raumId, email) {
      check(await client.rpc('chat_mitglied_entfernen', { p_raum: raumId, p_email: email }))
    },
    async chatChangeRoom(raumId, patch) {
      check(
        await client.rpc('chat_raum_aendern', {
          p_raum: raumId,
          p_name: patch.name ?? null,
          p_beschreibung: patch.beschreibung ?? null,
          p_offen: patch.offen ?? null,
          p_archiviert: patch.archiviert ?? null,
        })
      )
    },
    async chatMarkRead(raumId, bis) {
      check(await client.rpc('chat_gelesen_setzen', { p_raum: raumId, p_bis: bis || null }))
    },
    // Sofort sichtbar über Supabase Realtime. Realtime prüft für jede Nachricht und Reaktion
    // dieselben Zugriffsregeln wie die Datenbank, fremde Direktnachrichten kommen also nie an.
    // Neue Räume (zum Beispiel jemand legt eine Gruppe an) holt der minütliche Abgleich.
    // onStatus bekommt den Stand der Verbindung (SUBSCRIBED, CHANNEL_ERROR, TIMED_OUT, CLOSED),
    // chat.js baut sie damit nach Ruhezustand oder Netzwechsel neu auf.
    chatSubscribe(onChange, onStatus) {
      const channel = client
        .channel('crm-chat')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_nachrichten' }, (p) => onChange({ type: 'message', row: p.new }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reaktionen' }, (p) => onChange({ type: 'reaction', row: p.new }))
        .subscribe((status) => onStatus && onStatus(status))
      return () => client.removeChannel(channel)
    },
    // Mails still nachladen (Postfach offen und Neues da)
    async reloadEmails() {
      return fetchAll('emails')
    },

    // Aktivitäten einer Aufgabe (nach dem Verschieben, die Datenbank kann eine anlegen)
    async fetchActivities(cardId) {
      try {
        return check(await client.from('aktivitaeten').select('*').eq('card_id', cardId))
      } catch {
        return null
      }
    },
    // Notizen einer Aufgabe (die Datenbank schreibt die Zusammenfassung eines Meetings, 84_meeting_notiz.sql)
    async fetchCardNotes(cardId) {
      try {
        return check(await client.from('notes').select('*').eq('card_id', cardId))
      } catch {
        return null
      }
    },
    // Verlauf einer Karte, neueste oben
    async cardEvents(cardId) {
      return check(await client.from('card_events').select('*').eq('card_id', cardId).order('at', { ascending: false }).limit(200))
    },
    // Tätigkeitsbericht (nur Admins, ui/report.js): Verlauf aller Deals, den eine Person im Zeitraum
    // geschrieben hat. Die Zugriffsregeln von card_events gelten wie immer.
    async reportEvents(email, startIso, endIso) {
      const pageSize = 1000
      let rows = []
      for (let from = 0; from < 20000; from += pageSize) {
        const data = check(
          await client.from('card_events').select('*').eq('actor', email.toLowerCase()).gte('at', startIso).lt('at', endIso).order('at', { ascending: false }).range(from, from + pageSize - 1)
        )
        rows = rows.concat(data)
        if (data.length < pageSize) break
      }
      return rows
    },
    // Tätigkeitsbericht: Meetings im Zeitraum mit Zusammenfassung (ohne Transkript). Die
    // Zugriffsregeln von meetings gelten (private nur für Ersteller und Teilnehmer, 49).
    async reportMeetings(startIso, endIso) {
      return check(
        await client
          .from('meetings')
          .select('id,title,held_at,duration_min,summary,created_by,teilnehmer_team,privat,source')
          .gte('held_at', startIso)
          .lt('held_at', endIso)
          .order('held_at', { ascending: false })
          .limit(1000)
      )
    },
    // Tätigkeitsbericht: Termine im Zeitraum ohne Beschreibung und Ort. Die Zugriffsregeln von events
    // gelten (can_see_calendar()), Termine fremder Kalender kommen nur, wo ich sie sehen darf.
    async reportCalendar(startIso, endIso) {
      const pageSize = 1000
      let rows = []
      for (let from = 0; from < 10000; from += pageSize) {
        const data = check(
          await client
            .from('events')
            .select('id,calendar_id,event_id,ical_uid,title,start_at,end_at,all_day,organizer,attendees,status,details')
            .gte('start_at', startIso)
            .lt('start_at', endIso)
            .order('start_at', { ascending: false })
            .range(from, from + pageSize - 1)
        )
        rows = rows.concat(data)
        if (data.length < pageSize) break
      }
      return rows
    },
    // Karte als gesehen merken (über card_id und email)
    async markSeen(cardId, email) {
      check(await client.from('card_seen').upsert({ card_id: cardId, email: email.toLowerCase(), seen_at: new Date().toISOString() }, { onConflict: 'card_id,email' }))
    },
    // Marken „Neu“ (und später „@ dich“)
    // Deals, die mir jemand seit meinem letzten Blick gegeben hat (43_team_kachel.sql)
    async cardGiven() {
      return check(await client.rpc('my_card_given'))
    },
    async cardFlags() {
      return check(await client.rpc('my_card_flags'))
    },
    // ---------- Mail-Vorlagen (59_mail_vorlagen.sql) ----------
    // Eigene und gemeinsame, die Regeln stehen in der Datenbank. Fehlt die SQL-Datei noch, gibt
    // templatesList() null zurück.
    async templatesList() {
      const { data, error } = await client.from('mail_vorlagen').select('*').limit(1000)
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') return null
        throw error
      }
      return data || []
    },
    async templateSave(row, isNew) {
      if (isNew) return check(await client.from('mail_vorlagen').insert(row).select().single())
      const { id, ...patch } = row
      return check(await client.from('mail_vorlagen').update(patch).eq('id', id).select().single())
    },
    async templateDelete(id) {
      const { data, error } = await client.from('mail_vorlagen').delete().eq('id', id).select('id')
      if (error) throw error
      // Ohne Recht löscht Supabase still nichts
      if (!data || !data.length) {
        const e = new Error('permission denied')
        e.code = '42501'
        throw e
      }
    },
    // ---------- Seite „beQ intern“ (48_intern.sql) ----------
    // Lesen alle im Team, schreiben nur Admins (Regeln in der Datenbank). Fehlt die SQL-Datei noch,
    // gibt internList() null zurück, dann zeigt die Seite einen Hinweis.
    async internList() {
      const { data, error } = await client.from('intern_eintraege').select('*').limit(1000)
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') return null
        throw error
      }
      return data || []
    },
    async internSave(row, isNew) {
      if (isNew) return check(await client.from('intern_eintraege').insert(row).select().single())
      const { id, ...patch } = row
      return check(await client.from('intern_eintraege').update(patch).eq('id', id).select().single())
    },
    async internDelete(id) {
      const { data, error } = await client.from('intern_eintraege').delete().eq('id', id).select('id')
      if (error) throw error
      // Ohne Recht löscht Supabase still nichts
      if (!data || !data.length) {
        const e = new Error('permission denied')
        e.code = '42501'
        throw e
      }
    },
    // Privater Bucket „intern“, Pfad <Eintrag-ID>/<Zeit>-<Name> oder <Eintrag-ID>/bild-<Zeit>.jpg
    async internUpload(path, blob, contentType) {
      const { error } = await client.storage.from('intern').upload(path, blob, { contentType: contentType || 'application/octet-stream', upsert: false })
      if (error) throw error
    },
    async internRemoveFiles(paths) {
      if (!paths.length) return
      const { error } = await client.storage.from('intern').remove(paths)
      if (error) throw error
    },
    // Datei öffnen: signierter Link, 10 Minuten gültig. PDF, Bilder und Text zeigt der Browser
    // selbst, alles andere lädt er unter dem ursprünglichen Namen herunter.
    async internFileUrl(path, name, type) {
      const inline = /^(application\/pdf|image\/|text\/plain)/.test(type || '')
      const { data, error } = await client.storage.from('intern').createSignedUrl(path, 600, inline || !name ? undefined : { download: name })
      if (error) throw error
      return data.signedUrl
    },
    // Signierte Links: { Pfad: Link }. Ohne Recht fehlt der Pfad in der Antwort.
    async internUrls(paths, seconds) {
      if (!paths.length) return {}
      const { data, error } = await client.storage.from('intern').createSignedUrls(paths, seconds)
      if (error) throw error
      return Object.fromEntries((data || []).filter((x) => x.signedUrl && !x.error).map((x) => [x.path, x.signedUrl]))
    },

    // ---------- Dateien (07_dateien.sql) ----------
    async listFiles(cardId) {
      const { data, error } = await client.storage
        .from('dateien')
        .list(`karten/${cardId}`, { limit: 500, sortBy: { column: 'created_at', order: 'desc' } })
      if (error) throw error
      return (data || [])
        .filter((f) => f.id)
        .map((f) => ({ path: `karten/${cardId}/${f.name}`, size: f.metadata ? f.metadata.size : null, created_at: f.created_at }))
    },
    async uploadFile(path, file) {
      const { error } = await client.storage.from('dateien').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
      if (error) throw error
    },
    // Datei als Blob, zum Beispiel als Anhang einer Mail (Angebot per Mail senden)
    async downloadFile(path) {
      const { data, error } = await client.storage.from('dateien').download(path)
      if (error) throw error
      return data
    },
    // Signierter Link, 10 Minuten gültig
    async fileUrl(path) {
      const { data, error } = await client.storage.from('dateien').createSignedUrl(path, 600)
      if (error) throw error
      return data.signedUrl
    },
    async removeFile(path) {
      const { data, error } = await client.storage.from('dateien').remove([path])
      if (error) throw error
      // Ohne Berechtigung meldet Supabase keinen Fehler, sondern löscht einfach nichts
      if (!data || !data.length) {
        const e = new Error('permission denied')
        e.code = '42501'
        throw e
      }
    },
    async logFile(cardId, name) {
      check(await client.rpc('log_file', { card: cardId, file_name: name }))
    },

    // ---------- Postfächer (10_postfaecher.sql, Edge Function „google-verbinden“) ----------
    // Liefert die Google-Adresse, bei der sich die Person anmeldet und zustimmt
    async connectMailbox(opts = {}) {
      const { data } = await client.auth.getSession()
      if (!data.session) throw new Error('JWT expired')
      let res
      try {
        res = await fetch(config.supabaseUrl + '/functions/v1/google-verbinden', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + data.session.access_token, apikey: config.supabaseKey, 'Content-Type': 'application/json' },
          // gemini: zusätzliches Recht „Gemini-Transkripte lesen“ für ein eigenes Postfach (50_meeting_transkript.sql)
          body: JSON.stringify(opts.gemini ? { action: 'start', gemini: true, adresse: opts.address } : { action: 'start', login_hint: opts.loginHint || undefined }),
        })
      } catch {
        throw new Error('Failed to fetch')
      }
      const body = await res.json().catch(() => ({}))
      // Geheimnis für die Bestätigung fremder Konten (95_postfach_bestaetigen.sql) nur in diesem Browser
      if (res.ok && body.url && body.nonce) await rememberMailboxNonce(body.nonce)
      if (res.ok && body.url) return body.url
      const e = new Error(
        body.error || (res.status === 404 ? t('Die Verbindung zu Google ist noch nicht eingerichtet. Bitte melde dich beim Admin.') : t('Google ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.'))
      )
      e.code = 'meldung'
      throw e
    },
    // Vorläufigen Zugang für ein fremdes Google-Konto bestätigen (95_postfach_bestaetigen.sql).
    // key: Anfang des SHA-256 aus der Rückkehradresse. Gibt { ok, adresse, mail, kalender, grund } zurück.
    async confirmMailbox(id, key) {
      const nonce = await takeMailboxNonce(key)
      const res = await callFunction('google-verbinden', { action: 'bestaetigen', id, nonce: nonce || '' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Dienst „google-mail“: senden, löschen (JSON) und Anhänge (Datei)
    async mailAction(action, payload) {
      const res = await callFunction('google-mail', { action, ...payload })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Signatur aus Gmail als Text für die Vorschau (nur eigene Postfächer)
    async mailSignature(von) {
      const res = await callFunction('google-mail', { action: 'signatur', von })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Signierter Link zu einem Anhang, 5 Minuten gültig. Den Anhang selbst liefert der Dienst
    // „google-mail“ beim Öffnen des Links, nie die App (Typ aus der Endung, sichere Kopfzeilen).
    async mailAttachmentLink(emailId, part) {
      const res = await callFunction('google-mail', { action: 'anhang-link', email_id: emailId, part })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Termine anlegen, ändern, löschen, beantworten (Dienst „google-kalender“, 62_termin_bearbeiten.sql)
    async calendarAction(action, payload) {
      const res = await callFunction('google-kalender', { action, ...payload })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Kalender, in denen ich schreiben darf. Vor 62_termin_bearbeiten.sql: leer (dann wie bisher über Google)
    async writableCalendars() {
      const { data, error } = await client.rpc('kalender_schreibbar')
      if (error) return []
      return data || []
    },
    // CloudTalk (64_cloudtalk.sql, Dienst „cloudtalk“): Konto ansehen und Anruf starten.
    // Den Anruf meldet CloudTalk danach selbst ans CRM, die App trägt dafür nichts ein.
    async cloudtalk(action, payload = {}) {
      const res = await callFunction('cloudtalk', { action, ...payload })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Meta-Werbekampagnen (67_werbekosten.sql, 68_meta_anzeigen.sql), nur Admins: Stand des letzten
    // Abrufs, Werbekosten je Kampagne und Tag, je Anzeige und Tag, Kampagne und Anzeige je Lead.
    // Vor 67 oder ohne Recht: null. Vor 68: keine Anzeigen.
    // admin: false heißt Sales-Einblick (72_sales_einblick.sql), dann Leads ohne Deal aus lead_trichter()
    async adCosts(admin = true) {
      const stand = await client.rpc('werbekosten_stand')
      if (stand.error) return null
      const [kosten, anzeigen, quellen] = await Promise.all([
        fetchAll('werbekosten').catch(() => []),
        fetchAll('werbekosten_anzeigen').catch(() => []),
        admin ? fetchAll('lead_quellen').catch(() => []) : leadFunnel(),
      ])
      return { stand: stand.data || {}, kosten, anzeigen, quellen }
    },
    // Dienst „meta-kosten“ sofort starten (nur Admins), tage: wie weit zurück (höchstens 90)
    async fetchAdCosts(tage) {
      const res = await callFunction('meta-kosten', { action: 'abrufen', ...(tage ? { tage } : {}) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Website-Zahlen (92_website.sql): lesen alle im Team. Vor 92 oder ohne Recht: null.
    async websiteData() {
      const stand = await client.from('website_stand').select('*')
      if (stand.error) return null
      const [wix, tage, suchbegriffe] = await Promise.all([
        fetchAll('website_wix').catch(() => []),
        fetchAll('website_tage').catch(() => []),
        fetchAll('website_suchbegriffe').catch(() => []),
      ])
      return { stand: stand.data || [], wix, tage, suchbegriffe }
    },
    // Dienst „website-abruf“ sofort starten (nur Admins)
    async fetchWebsite() {
      const res = await callFunction('website-abruf', { action: 'abrufen' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Anrufe ohne Kontakt: eigene und ohne Person, Admins alle (Regel in 64). Vor 64: leer.
    async unknownCalls() {
      const { data, error } = await client.from('anrufe_ohne_kontakt').select('*').eq('status', 'offen').order('start_at', { ascending: false }).limit(200)
      if (error) return []
      return data || []
    },
    async assignUnknownCall(id, personId, remember) {
      return check(await client.rpc('anruf_zuordnen', { p_id: id, p_person: personId, p_nummer_merken: remember }))
    },
    async ignoreUnknownCall(id) {
      return check(await client.rpc('anruf_ignorieren', { p_id: id }))
    },
    // Dienst „google-abgleich“ für die eigenen Postfächer sofort starten
    async syncNow() {
      const res = await callFunction('google-abgleich', { quelle: 'app' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw functionError(res, body)
      return body
    },
    // Abonnierte Kalender (39_kalender_abos.sql): der Link geht nur einmal an die Datenbank und
    // kommt nie zurück in die App
    async calendarSubAdd(name, url) {
      return check(await client.rpc('kalender_abo_anlegen', { p_name: name, p_url: url }))
    },
    async calendarSubChange(id, patch) {
      check(await client.rpc('kalender_abo_aendern', { p_id: id, p_name: patch.name ?? null, p_aktiv: patch.aktiv ?? null }))
    },
    async calendarSubRemove(id) {
      check(await client.rpc('kalender_abo_entfernen', { p_id: id }))
    },
    // Gemeinsames Postfach (58_postfach_geteilt.sql): nur Besitzer oder Super-Admin
    async setMailboxAccess(id, emails) {
      return check(await client.rpc('postfach_zugriff_setzen', { p_id: id, p_emails: emails || [] }))
    },
    async disconnectMailbox(id, deleteData) {
      check(await client.rpc('disconnect_mailbox', { target: id, delete_data: !!deleteData }))
    },
    // Weitere Kalender je Postfach (35_weitere_kalender.sql). Fehlt die Tabelle noch: leere Liste.
    async mailboxCalendars() {
      const { data, error } = await client.from('postfach_kalender').select('id,mailbox_id,google_id,name,zugriff,primaer,aktiv').order('name')
      if (error) return []
      return data || []
    },
    async setMailboxCalendar(id, aktiv) {
      check(await client.rpc('postfach_kalender_schalten', { p_id: id, p_aktiv: !!aktiv }))
    },

    // Besitzer des Deals an einer Aufgabe, ohne Werte (08_sales.sql)
    async cardDealOwner(cardId) {
      return check(await client.rpc('card_deal_owner', { card: cardId }))
    },

    // Letzte Zuweisung je Karte (04_zustaendig.sql)
    async handovers() {
      return check(await client.rpc('last_handovers'))
    },
    async cardShares(cardId) {
      return check(await client.from('card_shares').select('*').eq('card_id', cardId))
    },
    async insert(table, row) {
      return check(await client.from(table).insert(row).select(rowColumns(table)).single())
    },
    async update(table, id, patch) {
      return check(await client.from(table).update(patch).eq('id', id).select(rowColumns(table)).single())
    },
    async remove(table, id) {
      check(await client.from(table).delete().eq('id', id))
    },

    // Aufgaben einer Spalte direkt in der Datenbank zählen, auch archivierte (B3)
    async countStageCards(stageId) {
      const all = await client.from('cards').select('id', { count: 'exact', head: true }).eq('stage_id', stageId)
      if (all.error) throw all.error
      const arch = await client.from('cards').select('id', { count: 'exact', head: true }).eq('stage_id', stageId).eq('archived', true)
      if (arch.error) throw arch.error
      return { total: all.count || 0, archived: arch.count || 0 }
    },
    // Alle Aufgaben einer Spalte in einem Schritt in eine andere. Verlauf und stage_changed_at setzt die Datenbank.
    async moveStageCards(fromId, toId) {
      const rows = check(await client.from('cards').update({ stage_id: toId }).eq('stage_id', fromId).select('id'))
      return (rows || []).length
    },
  }
}
