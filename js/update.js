// Neue Version der App erkennen und laden (Wunsch vom 07.12.2026)
// Eine Web-App holt neue Dateien nur beim Laden. Wer die App am Rechner tagelang offen hat (Tab oder
// installierte App), arbeitete deshalb mit einer alten Fassung weiter. Jetzt fragt die App alle
// 10 Minuten und jedes Mal, wenn das Fenster wieder in den Vordergrund kommt, nach der Version in
// sw.js (const VERSION, wird bei jeder Veröffentlichung hochgezählt). Ist sie neu:
//   - Fenster im Hintergrund und nichts in Arbeit: still neu laden.
//   - Sonst Hinweis „Neue Version da“ mit „Neu laden“ (state.updateReady), und neu laden, sobald das
//     Fenster das nächste Mal in den Hintergrund geht und nichts in Arbeit ist.
// „In Arbeit“: ungespeicherte Änderungen im Deal (router.js), ein offenes Fenster (body.panel-open)
// oder ein Textfeld mit Text (Chat, Notiz). Gegen Endlosschleifen (alte Datei noch im Zwischenspeicher
// von GitHub Pages) lädt die App je Version höchstens einmal in 10 Minuten selbst neu.
import { state, emit } from './store.js'
import { hasUnsavedChanges } from './router.js'
import { local } from './lib/util.js'

const CHECK_MS = 10 * 60 * 1000
const TRIED_KEY = 'beqcrm-update-versucht'
let loadedVersion = null
let newVersion = null
let lastCheck = 0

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

export function reloadNow() {
  local.set(TRIED_KEY, { v: newVersion, at: Date.now() })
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
    if (!v) return
    if (!loadedVersion) loadedVersion = v
    else if (v !== loadedVersion && v !== newVersion) {
      newVersion = v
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
}
