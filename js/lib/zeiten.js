// Zeiterfassung (71_zeiten.sql): reine Rechnung für das Eintragen von Hand, ohne Oberfläche,
// damit sie sich testen lässt.
// - parseDuration(): „1:30“, „1,5“, „1.5“, „90 min“, „2 h“, „2 Std.“ und Zahlen. Eine Zahl ohne
//   Einheit bis 24 sind Stunden, größere Minuten („45“ heißt 45 Minuten, „2“ heißt 2 Stunden).
// - entryRange(): Beginn und Ende aus Tag, optional Uhrzeit, und Dauer. Ohne Uhrzeit endet ein
//   Eintrag von heute jetzt, an anderen Tagen beginnt er um 09:00.

const pad = (n) => String(n).padStart(2, '0')

export function parseDuration(text) {
  const s = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ')
  if (!s) return null
  let m = s.match(/^(\d{1,2}):(\d{1,2})(?:\s*(?:h|std\.?|stunden?))?$/)
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*(h|std\.?|stunden?|hours?|hrs?)$/)
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 60)
  m = s.match(/^(\d+)\s*(m|min\.?|minuten?|minutes?|mins?)$/)
  if (m) return Number(m[1])
  m = s.match(/^(\d+)\s*(?:h|std\.?)\s*(\d+)\s*(?:m|min\.?)?$/)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  m = s.match(/^(\d+(?:[.,]\d+)?)$/)
  if (m) {
    const n = Number(m[1].replace(',', '.'))
    return n <= 24 ? Math.round(n * 60) : Math.round(n)
  }
  return null
}

// Tag (JJJJ-MM-TT), Uhrzeit (HH:MM oder leer), Dauer in Minuten → { start, end } als ISO
export function entryRange({ day, time, minutes, now = new Date() }) {
  if (!day || !(minutes > 0)) return null
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  let start
  if (time) start = new Date(`${day}T${time}:00`)
  else if (day === today) {
    const end = new Date(now)
    end.setSeconds(0, 0)
    start = new Date(end.getTime() - minutes * 60000)
  } else start = new Date(`${day}T09:00:00`)
  if (Number.isNaN(start.getTime())) return null
  const end = new Date(start.getTime() + minutes * 60000)
  return { start: start.toISOString(), end: end.toISOString() }
}

// Dauer in Minuten als „1:05“
export function hm(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  return Math.floor(m / 60) + ':' + pad(m % 60)
}
