// Mail-Vorlagen (59_mail_vorlagen.sql, Wunsch vom 05.12.2026): Platzhalter füllen und erkennen.
// Reine Logik ohne Zugriff auf den Zustand der App, damit sie sich einzeln testen lässt.
// Platzhalter stehen in eckigen Klammern, zum Beispiel [Vorname]. Groß und Klein ist egal,
// englische Namen ([First name] usw.) gelten auch. Was sich nicht füllen lässt, bleibt stehen.

// Sichtbare Liste (Reihenfolge wie in den Knöpfen des Editors)
export const PLACEHOLDERS = ['Vorname', 'Nachname', 'Name', 'Firma', 'Terminlink', 'Mein Name', 'Mein Vorname']

const ALIASES = {
  vorname: 'Vorname',
  'first name': 'Vorname',
  nachname: 'Nachname',
  'last name': 'Nachname',
  name: 'Name',
  'full name': 'Name',
  firma: 'Firma',
  company: 'Firma',
  terminlink: 'Terminlink',
  'booking link': 'Terminlink',
  'mein name': 'Mein Name',
  'my name': 'Mein Name',
  'mein vorname': 'Mein Vorname',
  'my first name': 'Mein Vorname',
}
const PATTERN = /\[([^\[\]\n]{1,30})\]/g
const keyOf = (inner) => ALIASES[String(inner).trim().toLowerCase().replace(/\s+/g, ' ')] || null

// Vor- und Nachname aus einem vollen Namen: erstes Wort und der Rest
export function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return { first: '', last: '' }
  return { first: parts[0], last: parts.slice(1).join(' ') }
}

// Werte für die Platzhalter. person und org können fehlen, dann bleiben die Felder leer.
export function templateValues({ person = null, org = null, terminlink = '', myName = '' } = {}) {
  const p = splitName(person && person.name)
  const mine = splitName(myName)
  return {
    Vorname: p.first,
    Nachname: p.last,
    Name: (person && String(person.name || '').trim()) || '',
    Firma: (org && String(org.name || '').trim()) || '',
    Terminlink: String(terminlink || '').trim(),
    'Mein Name': String(myName || '').trim(),
    'Mein Vorname': mine.first,
  }
}

// Bekannte Platzhalter mit vorhandenem Wert ersetzen, alles andere bleibt unverändert
export function fillTemplate(text, values) {
  return String(text || '').replace(PATTERN, (all, inner) => {
    const key = keyOf(inner)
    const value = key && values ? values[key] : ''
    return value ? value : all
  })
}

// Bekannte Platzhalter, die noch im Text stehen (je einmal, wie geschrieben)
export function openPlaceholders(text) {
  const seen = new Map()
  for (const m of String(text || '').matchAll(PATTERN)) {
    const key = keyOf(m[1])
    if (key && !seen.has(key)) seen.set(key, m[0])
  }
  return [...seen.values()]
}

// Betreff einer Antwort oder Weiterleitung ohne „Re:“, „AW:“, „Fwd:“, „WG:“ vorn
export const plainSubject = (subject) => String(subject || '').replace(/^\s*((re|aw|fwd?|wg)\s*:\s*)+/i, '').trim()

// Darf die Person diese Vorlage ändern? Gemeinsame nur Admins, eigene nur wem sie gehört.
export const canEditTemplate = (tpl, me, admin) =>
  !!tpl && (tpl.gemeinsam ? !!admin : String(tpl.owner || '').toLowerCase() === String(me || '').toLowerCase())

// Sortiert: gemeinsame zuerst, dann eigene, je nach sort und Titel
export function sortTemplates(list) {
  return [...(list || [])].sort(
    (a, b) =>
      Number(!!b.gemeinsam) - Number(!!a.gemeinsam) ||
      (a.sort ?? 1e9) - (b.sort ?? 1e9) ||
      String(a.titel || '').localeCompare(String(b.titel || ''), 'de')
  )
}

// Suche über Titel, Betreff und Text
export function matchTemplate(tpl, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return true
  return [tpl.titel, tpl.betreff, tpl.text].some((s) => String(s || '').toLowerCase().includes(q))
}
