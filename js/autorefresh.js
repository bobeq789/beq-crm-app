// Daten im Vordergrund aktuell halten (Wunsch vom 09.12.2026: „alle sollen immer dieselben
// Informationen haben“)
// Bisher lud die App Deals, Aktivitäten, Notizen und so weiter nur beim Start und beim Zurückkommen
// ins Fenster (visibilitychange in store.js). Wer das Board den ganzen Tag im Vordergrund offen hatte,
// sah Änderungen von Kollegen erst nach einem Fensterwechsel. Jetzt lädt die App im Vordergrund alle
// 2 Minuten neu, aber nur, wenn gerade nichts in Arbeit ist:
//   - busyEditing() aus update.js: ungespeicherter Deal, offenes Fenster, Textfeld mit Text
//   - kein Ziehen auf dem Board (Karte oder Spalte)
//   - kein Schreibvorgang unterwegs, sonst verwirft reload(…, { ifIdle }) sein Ergebnis
// Fehler (zum Beispiel kein Netz) bleiben still, der nächste Versuch kommt von selbst.
// Der Chat hat seinen eigenen Weg (Realtime und chat.js).
// Seit App Version 110 (Wunsch vom 23.12.2026, „wie bei einer normalen App“) dazu:
//   - Ausgang: gemerkte Änderungen ohne Netz gehen bei jedem Takt raus (flushOutbox() in store.js)
//   - Aufwachen: Kommt der Takt mehr als 90 Sekunden zu spät, war der Rechner im Ruhezustand oder
//     zugeklappt. Dann wird die Anmeldung erneuert, der Ausgang geleert, die Daten, der Chat und die
//     Version sofort geprüft, nicht erst beim nächsten Takt (onWake()).
import { state, reload, hasPendingWrites, isDemo, flushOutbox, outboxCount, getApi } from './store.js'
import { busyEditing, checkForUpdate } from './update.js'

export const REFRESH_MS = 2 * 60 * 1000
const TICK_MS = 20 * 1000
let every = REFRESH_MS
let timer = null
let running = false
let lastTick = Date.now()
export const WAKE_GAP_MS = 90 * 1000

// Darf jetzt nachgeladen werden?
export function refreshDue(now = Date.now()) {
  if (state.auth !== 'ready' || document.hidden) return false
  if (!state.loadedAt || now - state.loadedAt < every) return false
  if (running || hasPendingWrites() || busyEditing()) return false
  if (document.querySelector('.dragging, .stage-dragging')) return false
  return true
}

// Nach dem Aufwachen alles auf einmal auffrischen
export async function onWake() {
  if (state.auth !== 'ready') return
  try {
    await getApi().getSession()
  } catch {
    // Noch kein Netz: der nächste Takt versucht es wieder
  }
  await flushOutbox().catch(() => {})
  import('./chat.js').then((m) => m.catchUp()).catch(() => {})
  checkForUpdate().catch(() => {})
  import('./push.js').then((m) => m.syncPush()).catch(() => {})
  if (!running && !busyEditing() && !document.hidden) {
    running = true
    try {
      await reload(true, { ifIdle: true })
    } catch {
      // still
    } finally {
      running = false
    }
  }
}

async function tick() {
  const now = Date.now()
  const gap = now - lastTick
  lastTick = now
  if (gap > WAKE_GAP_MS) return onWake()
  if (outboxCount() > 0) await flushOutbox().catch(() => {})
  if (!refreshDue()) return
  running = true
  try {
    await reload(true, { ifIdle: true })
  } catch {
    // still, beim nächsten Takt noch einmal (loadedAt bleibt alt)
  } finally {
    running = false
  }
}

// Im Demo-Modus nur mit ?autorefresh (die Tests sollen nicht mitten im Ablauf neu laden),
// ?autorefresh=<ms> setzt den Abstand für Tests herunter
export function startAutoRefresh() {
  if (timer) return
  const params = new URLSearchParams(location.search)
  if (isDemo && !params.has('autorefresh')) return
  const test = Number(params.get('autorefresh'))
  if (isDemo && test > 0) every = test
  timer = setInterval(tick, Math.min(every, TICK_MS))
}
