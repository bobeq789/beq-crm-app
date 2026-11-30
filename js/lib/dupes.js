// Doppelte Deals erkennen (Wunsch vom 30.11.2026: „sobald ein Deal angelegt wird, immer
// gegenchecken, ob es diesen schon gibt“). Reine Funktionen ohne Zugriff auf den Speicher, damit
// sie sich ohne Browser testen lassen. Dieselbe Regel steht in supabase/functions/crm-mcp/tools.js
// (dupeHits()), beide gleich halten.
//
// Treffer, wenn
//   - der Titel nach dem Angleichen gleich ist („gleicher Titel“),
//   - ein Titel den anderen enthält, der kürzere mit mindestens 8 Zeichen („ähnlicher Titel“),
//   - die Wörter sich stark überschneiden: Wörter ab 3 Buchstaben ohne Füllwörter, Jaccard
//     mindestens 0,6 und mindestens 2 gemeinsame Wörter („ähnlicher Titel“),
//   - oder derselbe Kontakt an einem offenen Deal hängt („gleicher Kontakt“).
// Archivierte Deals zählen nur bei gleichem oder enthaltenem Titel. Höchstens 5 Treffer, offene
// zuerst, dann nach Stärke.

const STOP = new Set([
  'und', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einer', 'fuer', 'mit', 'von', 'vom', 'zum', 'zur',
  'auf', 'bei', 'aus', 'nach', 'ueber', 'oder', 'ist', 'sind', 'wie', 'noch', 'neu', 'neue', 'neuer',
  'the', 'and', 'for', 'with', 'from', 'new',
])

// Klein, Umlaute als ae/oe/ue/ss, Akzente weg, Satzzeichen zu Leerraum, Leerraum zusammengefasst
export function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function titleWords(s) {
  return [...new Set(normTitle(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)))]
}

// Stärke 3: gleicher Titel, 2.5: enthalten, 2: viele gleiche Wörter, 0: kein Treffer
export function titleMatch(a, b) {
  const na = normTitle(a)
  const nb = normTitle(b)
  if (!na || !nb) return 0
  if (na === nb) return 3
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na]
  if (short.length >= 8 && long.includes(short)) return 2.5
  const wa = titleWords(a)
  const wb = new Set(titleWords(b))
  const common = wa.filter((w) => wb.has(w)).length
  const union = new Set([...wa, ...wb]).size
  if (common >= 2 && union > 0 && common / union >= 0.6) return 2
  return 0
}

// candidate: { title, person_id }
// cards: Liste mit { id, title, person_id, archived, … }
// isDone(card): liegt der Deal in einer Spalte der Art „done“?
// Rückgabe: [{ card, reasons: ['gleicher Titel' | 'ähnlicher Titel' | 'gleicher Kontakt'], strength, archived }]
export function similarDeals(candidate, cards, isDone = () => false, limit = 5) {
  const hits = []
  for (const card of cards || []) {
    if (!card || (candidate.id && card.id === candidate.id)) continue
    const archived = !!card.archived
    const open = !archived && !isDone(card)
    const reasons = []
    let strength = 0
    const tm = titleMatch(candidate.title, card.title)
    if (tm >= 2.5 || (tm > 0 && !archived)) {
      reasons.push(tm === 3 ? 'gleicher Titel' : 'ähnlicher Titel')
      strength = tm
    }
    if (candidate.person_id && card.person_id === candidate.person_id && open) {
      reasons.push('gleicher Kontakt')
      strength += 1
    }
    if (reasons.length) hits.push({ card, reasons, strength, archived })
  }
  hits.sort((x, y) => Number(x.archived) - Number(y.archived) || y.strength - x.strength)
  return hits.slice(0, limit)
}
