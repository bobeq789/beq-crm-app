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
import { state, reload, hasPendingWrites, isDemo } from './store.js'
import { busyEditing } from './update.js'

export const REFRESH_MS = 2 * 60 * 1000
const TICK_MS = 20 * 1000
let every = REFRESH_MS
let timer = null
let running = false

// Darf jetzt nachgeladen werden?
export function refreshDue(now = Date.now()) {
  if (state.auth !== 'ready' || document.hidden) return false
  if (!state.loadedAt || now - state.loadedAt < every) return false
  if (running || hasPendingWrites() || busyEditing()) return false
  if (document.querySelector('.dragging, .stage-dragging')) return false
  return true
}

async function tick() {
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
