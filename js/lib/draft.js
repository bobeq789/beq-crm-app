// Entwurf im Deal-Fenster (Wunsch vom 02.12.2026, App Version 63): Die Felder im Kopf und im
// Abschnitt „Überblick“ werden erst mit „Speichern“ geschrieben, das X schließt ohne Speichern.
// Reine Funktionen ohne Zugriff auf Store oder Oberfläche, damit sie sich testen lassen.
//   draftFromCard(card)            Entwurf mit dem gespeicherten Stand
//   cardDraftPatch(card, draft)    { patch, error }: nur geänderte Felder, error 'title' bei leerem Titel
//   isDraftDirty(card, draft)      gibt es etwas zu speichern (oder einen leeren Titel)?
//   rebaseDraft(base, draft, card) neuer Stand von anderen: unveränderte Felder übernehmen ihn,
//                                  selbst geänderte Felder behalten den Entwurf
import { norm } from './util.js'

export const DRAFT_FIELDS = ['title', 'description', 'stage_id', 'project_id', 'assignee', 'mitzustaendig', 'due_date', 'priority', 'person_id', 'org_id', 'labels']

const list = (v) => (Array.isArray(v) ? v : [])

export function draftFromCard(card) {
  const c = card || {}
  return {
    title: c.title || '',
    description: c.description || '',
    stage_id: c.stage_id || null,
    project_id: c.project_id || null,
    assignee: c.assignee ? norm(c.assignee) : null,
    mitzustaendig: list(c.mitzustaendig).map(norm),
    due_date: c.due_date || null,
    priority: c.priority || null,
    person_id: c.person_id || null,
    org_id: c.org_id || null,
    labels: [...list(c.labels)],
  }
}

// Gleich im Sinne von „nichts zu speichern“: Text ohne Leerzeichen am Rand, Listen ohne Reihenfolge,
// Adressen ohne Groß- und Kleinschreibung
export function sameValue(field, a, b) {
  if (field === 'title' || field === 'description') return String(a || '').trim() === String(b || '').trim()
  if (field === 'assignee') return norm(a || '') === norm(b || '')
  if (field === 'mitzustaendig' || field === 'labels') {
    const key = (v) => JSON.stringify(list(v).map((x) => (field === 'mitzustaendig' ? norm(x) : String(x))).sort())
    return key(a) === key(b)
  }
  return (a || null) === (b || null)
}

function storedValue(field, v) {
  if (field === 'title') return String(v || '').trim()
  if (field === 'description') return String(v || '').trim() || null
  if (field === 'assignee') return v ? norm(v) : null
  if (field === 'mitzustaendig') return list(v).map(norm)
  if (field === 'labels') return [...list(v)]
  return v || null
}

export function cardDraftPatch(card, draft) {
  const saved = draftFromCard(card)
  const patch = {}
  for (const f of DRAFT_FIELDS) {
    if (!(f in (draft || {}))) continue
    if (!sameValue(f, saved[f], draft[f])) patch[f] = storedValue(f, draft[f])
  }
  if ('title' in patch && !patch.title) return { patch: {}, error: 'title' }
  // Pipeline gewechselt: die Spalte gehört immer mit in den Patch
  if ('project_id' in patch && !('stage_id' in patch)) patch.stage_id = storedValue('stage_id', draft.stage_id)
  return { patch, error: null }
}

export function isDraftDirty(card, draft) {
  const { patch, error } = cardDraftPatch(card, draft)
  return !!error || Object.keys(patch).length > 0
}

export function rebaseDraft(base, draft, card) {
  const fresh = draftFromCard(card)
  const out = { ...fresh }
  for (const f of DRAFT_FIELDS) {
    if (!sameValue(f, draft[f], base[f])) out[f] = draft[f]
  }
  return out
}
