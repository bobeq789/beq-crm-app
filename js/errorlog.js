// Fehler und Hänger aus dem Browser melden (Wunsch vom 23.12.2026, 91_systemwache.sql, Tabelle app_fehler).
// Anlass: Mikhails Chat war am Laptop „eingefroren“, und niemand hat es gesehen, bis er Bescheid gab.
//
// Gemeldet wird nur, was zum Finden der Ursache nötig ist: Art, kurze Meldung, Stelle im Code, Seite
// ohne Kennungen, App-Version, Gerät und Browser, bei Hängern die Dauer. Nie Inhalte (Texte, Namen,
// Kontakte). Adressen in Meldungen ersetzt die Datenbank zusätzlich durch „[E-Mail]“. Lesen nur Admins
// (Team-Seite, „App-Fehler“).
//
// Gleiche Meldungen werden zusammengefasst (anzahl), höchstens 20 verschiedene je Sitzung, gesendet
// gesammelt alle 30 Sekunden, beim Verlassen der Seite und nach der Anmeldung. Bis dahin warten sie im
// Browser (localStorage, höchstens 30).
//
// Hänger: Der Browser meldet Arbeitsschritte, die die Seite lange blockieren (Long Tasks, in Chrome und
// Edge, Safari kennt das nicht). Ab 3 Sekunden wird gemeldet. Blockiert die Seite innerhalb von
// 10 Minuten zweimal je mindestens 5 Sekunden, lädt sie sich selbst neu, wenn nichts in Arbeit ist
// (busyEditing() aus update.js), damit niemand mit einer zähen Seite weiterarbeiten muss.
import { state, getApi, isDemo } from './store.js'
import { APP_VERSION } from './version.js'

const QUEUE_KEY = 'beqcrm-fehler'
const HANG_KEY = 'beqcrm-haenger'
const MAX_KINDS = 20
const MAX_QUEUE = 30
export const HANG_REPORT_MS = 3000
export const HANG_RELOAD_MS = 5000
export const HANG_WINDOW_MS = 10 * 60 * 1000

let queue = []
let kinds = 0
let timer = null
let started = false

// Seite ohne Kennungen: #/board/1234-… wird #/board/:id, alles nach ? fällt weg
export function pageOf(hash = typeof location !== 'undefined' ? location.hash : '') {
  return String(hash || '#/')
    .split('?')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/[^/]*@[^/]*/g, '/:person')
    .slice(0, 200)
}

// Gerät und Browser kurz: „Windows, Chrome 131“
export function deviceInfo(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Gerät'
  const m = ua.match(/Edg\/(\d+)/) || ua.match(/Firefox\/(\d+)/) || ua.match(/Chrome\/(\d+)/) || ua.match(/Version\/(\d+).*Safari/)
  const name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return (os + ', ' + name + (m ? ' ' + m[1] : '')).slice(0, 120)
}

// Störungen, die nichts mit der App zu tun haben (Erweiterungen, Browser-Eigenheiten)
export function isNoise(message, source = '') {
  const msg = String(message || '')
  if (!msg) return true
  if (/^Script error\.?$/i.test(msg)) return true
  if (/ResizeObserver loop/i.test(msg)) return true
  if (/AbortError|The user aborted|signal is aborted/i.test(msg)) return true
  if (source && /^(chrome|moz|safari)-extension:/i.test(source)) return true
  if (source && typeof location !== 'undefined' && /^https?:/i.test(source) && !source.startsWith(location.origin)) return true
  return false
}

function shortSource(src, line, col) {
  if (!src) return null
  const file = String(src).replace(/^.*\/(js|vendor)\//, '$1/').split('?')[0]
  return (file + (line ? ':' + line + (col ? ':' + col : '') : '')).slice(0, 300)
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
    if (Array.isArray(saved)) queue = saved.slice(0, MAX_QUEUE)
  } catch {
    queue = []
  }
}
function store() {
  try {
    if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(0, MAX_QUEUE)))
    else localStorage.removeItem(QUEUE_KEY)
  } catch {
    // Ohne Speicher nur in dieser Sitzung
  }
}

// Meldung aufnehmen. art: 'fehler', 'haenger', 'speichern', 'verbindung'
export function reportProblem(art, meldung, extra = {}) {
  const msg = String(meldung || '').trim().slice(0, 500)
  if (!msg) return
  const quelle = extra.quelle ? String(extra.quelle).slice(0, 300) : null
  const seite = pageOf()
  const hit = queue.find((q) => q.art === art && q.meldung === msg && q.quelle === quelle && q.seite === seite)
  if (hit) {
    hit.anzahl = Math.min(1000, (hit.anzahl || 1) + 1)
    if (extra.dauer_ms) hit.dauer_ms = Math.max(hit.dauer_ms || 0, Math.round(extra.dauer_ms))
  } else {
    if (kinds >= MAX_KINDS || queue.length >= MAX_QUEUE) return
    kinds++
    queue.push({
      art,
      meldung: msg,
      quelle,
      seite,
      version: APP_VERSION,
      geraet: deviceInfo(),
      dauer_ms: extra.dauer_ms ? Math.round(extra.dauer_ms) : null,
      anzahl: 1,
      zuerst_at: new Date().toISOString(),
    })
  }
  store()
  schedule()
}

function schedule() {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    flushErrors()
  }, 30 * 1000)
}

let sending = false
export async function flushErrors() {
  if (sending || !queue.length || state.auth !== 'ready') return
  const api = getApi()
  if (!api || !api.reportErrors) return
  sending = true
  const batch = queue.slice()
  try {
    await api.reportErrors(batch)
    queue = queue.filter((q) => !batch.includes(q))
    store()
  } catch {
    // Kein Netz oder abgelehnt: beim nächsten Mal. Abgelehntes nicht ewig mitschleppen
    if (queue.length >= MAX_QUEUE) queue = queue.slice(-10)
    store()
  } finally {
    sending = false
  }
}

// Hänger merken (über Neuladen hinweg) und entscheiden, ob neu geladen wird
export function hangDecision(list, now, ms) {
  const recent = (list || []).filter((x) => now - x.at < HANG_WINDOW_MS && x.ms >= HANG_RELOAD_MS)
  return ms >= HANG_RELOAD_MS && recent.length >= 1
}
function onHang(ms, busy) {
  reportProblem('haenger', 'Seite reagierte ' + Math.round(ms / 1000) + ' Sekunden nicht', { dauer_ms: ms })
  let list = []
  try {
    list = JSON.parse(sessionStorage.getItem(HANG_KEY) || '[]')
  } catch {
    list = []
  }
  const now = Date.now()
  const reload = hangDecision(list, now, ms)
  list = [...list.filter((x) => now - x.at < HANG_WINDOW_MS), { at: now, ms }].slice(-10)
  try {
    sessionStorage.setItem(HANG_KEY, JSON.stringify(list))
  } catch {
    // egal
  }
  if (reload && !busy()) {
    flushErrors().finally(() => {
      try {
        sessionStorage.setItem(HANG_KEY, '[]')
      } catch {
        // egal
      }
      location.reload()
    })
  }
}

// ------------------------------------------------------------
// Start messen (Wunsch vom 30.12.2026, Ladeprobleme am Handy, App Version 113).
// Bis dahin kam keine einzige Meldung von Handys, weil gemeldet wird, wenn die App fertig ist, und ein
// hängender Start nie dahin kommt. Jetzt merkt sich die App die Schritte des Starts (state.auth und
// state.bootPhase) im Browser. Gemeldet (Art „verbindung“, die Meldung ist fest, Schritte in „quelle“,
// Dauer in dauer_ms) wird:
//   - ein Start über SLOW_START_MS bis zur fertigen App oder zur Anmeldeseite,
//   - „Keine Verbindung“ oder ein Fehler beim Start,
//   - ein Start, der nach STUCK_START_MS noch läuft,
//   - ein Start, der nicht fertig wurde, weil die App vorher geschlossen oder neu geladen wurde
//     (beim nächsten Öffnen aus BOOT_KEY).
// Gesendet wird wie alles andere nach der nächsten Anmeldung (die Warteschlange bleibt im Browser).
// ------------------------------------------------------------
const BOOT_KEY = 'beqcrm-start'
export const SLOW_START_MS = 10 * 1000
export const STUCK_START_MS = 45 * 1000
// Stände, an denen die App auf die Person wartet: der Start ist damit vorbei
const WAITING = new Set(['ready', 'login', 'mfa-verify', 'mfa-enroll', 'not-member', 'claude', 'set-password'])

// Zeit seit dem Öffnen der Seite (mit dem Laden der Dateien), sonst seit dem Start dieses Moduls
const sinceOpen = () => Math.round(typeof performance !== 'undefined' && performance.now ? performance.now() : 0)

// Schritte lesbar: „sitzung 1,2 s, daten 12,0 s“
export function describeSteps(steps) {
  return (steps || [])
    .map(([name, ms]) => name + ' ' + (ms / 1000).toFixed(1).replace('.', ',') + ' s')
    .join(', ')
    .slice(0, 300)
}

// Was ist beim Start zu melden? Rein, damit es sich ohne Browser prüfen lässt.
// auth: Stand jetzt, ms: Dauer seit dem Öffnen, reported: schon Gemeldetes
export function bootVerdict(auth, ms, reported = {}) {
  if (auth === 'offline' && !reported.offline) return { art: 'offline', meldung: 'Start: keine Verbindung' }
  if (auth === 'error' && !reported.error) return { art: 'error', meldung: 'Start: Fehler beim Laden' }
  if (WAITING.has(auth)) return ms >= SLOW_START_MS ? { art: 'slow', meldung: 'Start dauerte länger als 10 Sekunden', done: true } : { done: true }
  if (ms >= STUCK_START_MS && !reported.stuck) return { art: 'stuck', meldung: 'Start dauerte länger als 45 Sekunden' }
  return null
}

function saveBoot(data) {
  try {
    if (data) localStorage.setItem(BOOT_KEY, JSON.stringify(data))
    else localStorage.removeItem(BOOT_KEY)
  } catch {
    // Ohne Speicher keine Meldung über abgebrochene Starts
  }
}

function watchBoot() {
  // Letzter Start nicht fertig geworden (App geschlossen oder neu geladen, während sie noch lud)
  try {
    const last = JSON.parse(localStorage.getItem(BOOT_KEY) || 'null')
    if (last && last.steps && Date.now() - last.at < 3 * 24 * 3600 * 1000) {
      reportProblem('verbindung', 'Letzter Start wurde nicht fertig', { quelle: describeSteps(last.steps), dauer_ms: last.ms || null })
    }
  } catch {
    // egal
  }
  const steps = []
  const reported = {}
  let lastKey = ''
  const boot = { at: Date.now(), steps, ms: 0 }
  saveBoot(boot)
  const tick = () => {
    const ms = sinceOpen()
    const key = String(state.auth || '') + (state.auth === 'loading' && state.bootPhase ? ':' + state.bootPhase : '')
    if (key !== lastKey) {
      lastKey = key
      steps.push([key.replace('loading:', ''), ms])
      if (steps.length > 12) steps.splice(1, 1)
    }
    boot.ms = ms
    const v = bootVerdict(state.auth, ms, reported)
    if (v && v.art) {
      reported[v.art] = true
      reportProblem('verbindung', v.meldung, { quelle: describeSteps(steps), dauer_ms: ms })
    }
    if (v && v.done) {
      clearInterval(timer)
      saveBoot(null)
      return
    }
    saveBoot(boot)
  }
  const timer = setInterval(tick, 250)
  tick()
}

export function startErrorLog() {
  if (started || typeof window === 'undefined') return
  started = true
  load()
  if (!isDemo || /[?&]fehlertest\b/.test(location.search)) watchBoot()
  window.addEventListener('error', (e) => {
    // Fehler beim Laden von Bildern und Skripten haben kein message
    if (!e || !e.message) return
    if (isNoise(e.message, e.filename)) return
    reportProblem('fehler', e.message, { quelle: shortSource(e.filename, e.lineno, e.colno) })
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason
    const msg = r ? (r.message || String(r)) : ''
    if (isNoise(msg)) return
    // Netzfehler ohne Behandlung sind keine Programmfehler, die zählen als Verbindung
    const art = /failed to fetch|networkerror|load failed/i.test(msg) ? 'verbindung' : 'fehler'
    const stack = r && r.stack ? String(r.stack).split('\n').find((l) => /\/js\//.test(l)) : null
    reportProblem(art, msg, { quelle: stack ? shortSource(stack.trim().replace(/^at\s+/, '').replace(/^.*\((.*)\)$/, '$1')) : null })
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushErrors()
  })
  window.addEventListener('online', () => flushErrors())
  // Im Demo-Modus nur mit ?fehlertest, damit Tests den Hänger nachstellen können
  if (isDemo && !/[?&]fehlertest\b/.test(location.search)) return
  try {
    if (typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes || []).includes('longtask')) {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration >= HANG_REPORT_MS && document.visibilityState === 'visible') {
            import('./update.js').then((u) => onHang(e.duration, u.busyEditing)).catch(() => {})
          }
        }
      })
      obs.observe({ type: 'longtask', buffered: false })
    }
  } catch {
    // Browser ohne Long Tasks (Safari): nur Fehler, keine Hänger
  }
}
