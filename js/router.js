// Adressen mit #/…, damit „Zurück“ im Browser funktioniert und man Links teilen kann.
// Beispiel: #/board/<projekt-id>?karte=<aufgaben-id>
import { useState, useEffect } from './lib/preact.js'

export function parseHash() {
  const raw = location.hash.replace(/^#/, '')
  const [pathPart, query = ''] = raw.split('?')
  const parts = pathPart.split('/').filter(Boolean)
  return { parts, params: new URLSearchParams(query), path: '/' + parts.join('/') }
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const fn = () => setRoute(parseHash())
    window.addEventListener('hashchange', fn)
    return () => window.removeEventListener('hashchange', fn)
  }, [])
  return route
}

function build(path, params) {
  const q = params && [...params.keys()].length ? '?' + params.toString() : ''
  return '#' + path + q
}

export function navigate(path, params) {
  location.hash = build(path, params ? new URLSearchParams(params) : null)
}

// Einen Parameter setzen oder entfernen, der Rest der Adresse bleibt
export function setParam(key, value, replace = false) {
  const { path, params } = parseHash()
  if (value === null || value === undefined || value === '') params.delete(key)
  else params.set(key, value)
  const target = build(path, params)
  if (replace) history.replaceState(null, '', target)
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = target
}

// Fenster über der aktuellen Seite (Aufgabe: ?karte=…, Termin: ?termin=…).
// Schließen geht einen Schritt zurück, wenn das Fenster in der App geöffnet wurde,
// sonst wird nur der Parameter entfernt.
const openedInApp = {}
export function openOverlay(key, id) {
  openedInApp[key] = !parseHash().params.get(key)
  setParam(key, id, !openedInApp[key])
}
export function closeOverlay(key) {
  if (openedInApp[key]) {
    openedInApp[key] = false
    history.back()
  } else {
    setParam(key, null, true)
  }
}

// Ungespeicherte Änderungen im Deal-Fenster (Wunsch vom 02.12.2026, App Version 63): Das offene
// Fenster meldet eine Wache an ({ id, dirty(), ask(go) }). Schließen, ein anderer Deal und jeder
// andere Wechsel der Adresse (Navigation, Zurück im Browser) fragen dann erst nach. ask(go) zeigt
// die Rückfrage und ruft go() nach „Speichern“ oder „Verwerfen“ auf.
let leaveGuard = null
export function setLeaveGuard(guard) {
  leaveGuard = guard
  return () => {
    if (leaveGuard === guard) leaveGuard = null
  }
}
// Für die automatische Aktualisierung (update.js): gibt es gerade ungespeicherte Änderungen?
export const hasUnsavedChanges = () => !!(leaveGuard && leaveGuard.dirty())
function guarded(targetId, go) {
  const g = leaveGuard
  if (g && targetId !== g.id && g.dirty()) g.ask(go)
  else go()
}
const hashCard = (hash) => new URLSearchParams(String(hash || '').split('?')[1] || '').get('karte')

// Adresse wechselt von außen (Link, Navigation, Zurück): mit ungespeicherten Änderungen die alte
// Adresse wiederherstellen und nachfragen. Läuft vor useRoute(), weil es zuerst angemeldet ist.
let lastHash = location.hash
window.addEventListener('hashchange', () => {
  const next = location.hash
  const g = leaveGuard
  if (g && next !== lastHash && hashCard(lastHash) === g.id && hashCard(next) !== g.id && g.dirty()) {
    history.replaceState(null, '', lastHash)
    // Der Eintrag davor ist jetzt der Deal selbst, Schließen darf nicht mehr zurückgehen
    openedInApp.karte = false
    g.ask(() => {
      location.hash = next
    })
    return
  }
  lastHash = next
})

export const openCard = (id) => guarded(id, () => openOverlay('karte', id))
export const closeCard = () => guarded(null, () => closeOverlay('karte'))
export const openEvent = (id) => openOverlay('termin', id)
export const closeEvent = () => closeOverlay('termin')

export const href = (path) => '#' + path
