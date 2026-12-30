// Neue Version der App erkennen und laden (Wunsch vom 07.12.2026)
// Eine Web-App holt neue Dateien nur beim Laden. Wer die App am Rechner tagelang offen hat (Tab oder
// installierte App), arbeitete deshalb mit einer alten Fassung weiter. Jetzt fragt die App alle
// 10 Minuten und jedes Mal, wenn das Fenster wieder in den Vordergrund kommt, nach der Version in
// sw.js (const VERSION, wird bei jeder Veröffentlichung hochgezählt). Ist sie neu:
//   - Fenster im Hintergrund und nichts in Arbeit: still neu laden.
//   - Sonst Leiste „Neue Version“ mit Countdown (seit App Version 87, Entscheidung vom 07.12.2026:
//     „Erzwingen mit Countdown“): nach 60 Sekunden lädt die App auch im Vordergrund neu. Ist etwas in
//     Arbeit, wartet sie, bis es gespeichert ist, höchstens 30 Minuten seit dem Erkennen. Danach lädt sie
//     trotzdem (bei ungespeicherten Änderungen im Deal fragt dann noch der Browser). Rechnung in
//     updateStep(), Anzeige in UpdateBar (main.js).
// „In Arbeit“: ungespeicherte Änderungen im Deal (router.js), ein offenes Fenster (body.panel-open)
// oder ein Textfeld mit Text (Chat, Notiz). Gegen Endlosschleifen (alte Datei noch im Zwischenspeicher
// von GitHub Pages) lädt die App je Version höchstens einmal in 10 Minuten selbst neu.
// Die geladene Version meldet die App über die Anwesenheit im Team (chat.js, presenceJoin), die
// Team-Seite zeigt sie (ui/team.js, „App-Version“).
import { state, emit } from './store.js'
import { hasUnsavedChanges } from './router.js'
import { local } from './lib/util.js'
import { APP_VERSION } from './version.js'

// Seit App Version 109 (Wunsch vom 23.12.2026: „voll automatisch wie bei einer normalen App“)
// alle 2 Minuten statt 10, Countdown 30 statt 60 Sekunden, dazu sofort, wenn das Netz wieder da ist
const CHECK_MS = 2 * 60 * 1000
const TRIED_KEY = 'beqcrm-update-versucht'
export const COUNTDOWN_MS = 30 * 1000
export const MAX_WAIT_MS = 30 * 60 * 1000
// Die Fassung, die gerade läuft, steht im Code selbst (version.js), nie aus dem Netz gelesen
const loadedVersion = APP_VERSION
let newVersion = null
let detectedAt = 0
let lastCheck = 0

// Version, mit der diese Seite geladen wurde (beim Start aus sw.js gelesen), null solange unbekannt
export const appVersion = () => loadedVersion
// Für die Anwesenheit im Team (früher wartete das auf die erste Abfrage, jetzt ist sie sofort bekannt)
export const whenVersionKnown = () => Promise.resolve(loadedVersion)
// Nummer aus „beqcrm-v87“, sonst null
export const versionNumber = (v) => {
  const m = /(\d+)\s*$/.exec(String(v || ''))
  return m ? Number(m[1]) : null
}
// Neueste bekannte Version (geladen oder schon erkannt)
export const latestVersion = () => newVersion || loadedVersion

// Ein Schritt des Countdowns, rein, damit er sich ohne Browser prüfen lässt.
// now: jetzt, detected: wann die neue Version erkannt wurde, deadline: geplanter Zeitpunkt oder null,
// busy: gerade etwas in Arbeit, tried: diese Version wurde vor kurzem schon einmal neu geladen.
// Ergebnis: { action: 'reload' | 'count' | 'wait' | 'stay', deadline }
export function updateStep({ now, detected, deadline, busy, tried, countdown = COUNTDOWN_MS }) {
  if (tried) return { action: 'stay', deadline: null }
  if (busy && now - detected < MAX_WAIT_MS) return { action: 'wait', deadline: null }
  const d = deadline || now + countdown
  if (now >= d) return { action: 'reload', deadline: d }
  return { action: 'count', deadline: d }
}

// Nur für Tests: ?updatetest&countdown=<ms>
const testCountdown = () => (/[?&]updatetest\b/.test(location.search) ? Number(new URLSearchParams(location.search).get('countdown')) || 0 : 0)

// Für UpdateBar: Stand jetzt
export function updateStatus(deadline) {
  const tried = local.get(TRIED_KEY)
  return updateStep({
    now: Date.now(),
    detected: detectedAt || Date.now(),
    deadline,
    busy: busyEditing(),
    tried: !!(tried && tried.v === newVersion && Date.now() - tried.at < CHECK_MS),
    countdown: testCountdown() || COUNTDOWN_MS,
  })
}

async function publishedVersion() {
  const res = await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })
  if (!res.ok) return null
  const m = /const VERSION = '([^']+)'/.exec(await res.text())
  return m ? m[1] : null
}

// Wird gerade etwas bearbeitet, das beim Neuladen verloren ginge?
export function busyEditing() {
  if (hasUnsavedChanges()) return true
  if (document.body.classList.contains('panel-open')) return true
  return [...document.querySelectorAll('textarea, [contenteditable="true"]')].some((el) => String(el.value ?? el.textContent ?? '').trim() !== '')
}

// Seit App Version 113 kommen die App-Dateien aus dem Speicher des Service Workers. Vor dem Neuladen
// muss deshalb die neue Fassung dort fertig sein (sw.js installiert sie vollständig und übernimmt
// dann, „controllerchange“). Höchstens WORKER_WAIT_MS warten, danach trotzdem neu laden.
export const WORKER_WAIT_MS = 15 * 1000
let workerSwitched = false
if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('controllerchange', () => (workerSwitched = true))
}
async function newWorkerReady(maxMs = WORKER_WAIT_MS) {
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : null
  if (!sw || !sw.controller || workerSwitched) return
  const reg = await sw.getRegistration().catch(() => null)
  if (!reg) return
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, maxMs)
    sw.addEventListener(
      'controllerchange',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true }
    )
    reg.update().catch(() => {})
  })
}

let reloading = false
export async function reloadNow() {
  if (reloading) return
  reloading = true
  local.set(TRIED_KEY, { v: newVersion, at: Date.now() })
  await newWorkerReady()
  location.reload()
}

function reloadIfQuiet() {
  if (!newVersion || !document.hidden || busyEditing()) return
  const tried = local.get(TRIED_KEY)
  if (tried && tried.v === newVersion && Date.now() - tried.at < CHECK_MS) return
  reloadNow()
}

export async function checkForUpdate() {
  if (!navigator.onLine) return
  lastCheck = Date.now()
  try {
    const v = await publishedVersion()
    // Nur eine höhere Nummer zählt (direkt nach dem Veröffentlichen liefert GitHub Pages kurz noch die alte sw.js)
    const n = versionNumber(v)
    if (n !== null && n > versionNumber(loadedVersion) && v !== newVersion) {
      newVersion = v
      detectedAt = Date.now()
      state.updateReady = true
      emit()
      // Der Service Worker holt sich die neue Fassung ebenfalls
      navigator.serviceWorker?.getRegistration?.().then((r) => r && r.update()).catch(() => {})
    }
  } catch {
    // Kein Netz: beim nächsten Mal
  }
  reloadIfQuiet()
}

export function startUpdateCheck() {
  if (location.protocol !== 'https:' && !/[?&]updatetest\b/.test(location.search)) return
  checkForUpdate()
  setInterval(() => {
    if (document.hidden) checkForUpdate()
    else if (Date.now() - lastCheck >= CHECK_MS) checkForUpdate()
  }, CHECK_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reloadIfQuiet()
    else if (Date.now() - lastCheck > 60 * 1000) checkForUpdate()
  })
  window.addEventListener('focus', () => {
    if (Date.now() - lastCheck > 60 * 1000) checkForUpdate()
  })
  window.addEventListener('online', () => checkForUpdate())
}
