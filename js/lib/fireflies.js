// Fireflies-Mails erkennen und lesen (Wunsch vom 02.12.2026, 50_meeting_transkript.sql).
//
// Die App zeigt an Mails mit einem Link auf ein Fireflies-Meeting „Als Meeting übernehmen“.
// Das Holen selbst macht die Edge Function „meeting-import“ (mit dem eigenen Fireflies-Schlüssel
// der Person). Der Demo-Modus rechnet mit denselben Funktionen.
// Gleich gehalten mit supabase/functions/meeting-import/meetings.js (Test meeting_import_test.mjs
// vergleicht beide).

// Kennung eines Fireflies-Meetings aus einem Text (Mail) lesen. Formen:
//   https://app.fireflies.ai/view/Titel-des-Meetings::01HABCDEF…   (Titel, zwei Doppelpunkte, Kennung)
//   https://app.fireflies.ai/view/01HABCDEF…                       (nur Kennung)
//   …/view/Titel%3A%3A01HABCDEF…?ref=recap                           (Doppelpunkte kodiert)
//   https://app.fireflies.ai/transcript/01HABCDEF…                 (ältere Links)
// Gibt { id, title } oder null zurück. title ist der Teil vor „::“ mit Leerzeichen statt Bindestrichen.
const FF_LINK = /https?:\/\/(?:app\.)?fireflies\.ai\/(?:view|transcript|transcripts)\/([^\s<>"')\]]+)/i
const FF_ID = /^[A-Za-z0-9]{8,64}$/
export function firefliesId(text) {
  const all = String(text || '')
  const re = new RegExp(FF_LINK.source, 'gi')
  let m
  while ((m = re.exec(all))) {
    let part = m[1].split(/[?#]/)[0].replace(/\/+$/, '')
    try {
      part = decodeURIComponent(part)
    } catch {
      // kaputt kodiert, so lassen
    }
    const cut = part.lastIndexOf('::')
    const id = (cut >= 0 ? part.slice(cut + 2) : part).trim()
    if (!FF_ID.test(id)) continue
    const rawTitle = cut >= 0 ? part.slice(0, cut) : ''
    const title = rawTitle.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
    return { id, title }
  }
  return null
}

// Mail mit einem Link auf ein Fireflies-Meeting (nur dann zeigt die App „Als Meeting übernehmen“)
export const isFirefliesMail = (mail) => !!mail && !!firefliesId(mail.body)

// Titel aus dem Betreff, ohne die üblichen Vorsätze von Fireflies
export function firefliesTitle(subject, fromLink) {
  const s = String(subject || '')
    .replace(/^\s*(re|aw|fwd?|wg)\s*:\s*/i, '')
    .replace(/^\s*(your\s+)?meeting\s+recap\s*[:\-–]?\s*/i, '')
    .replace(/^\s*(meeting\s+)?(notes|recap|zusammenfassung)\s*(for|für|:)\s*/i, '')
    .replace(/\s*[|\-–]\s*fireflies(\.ai)?\s*$/i, '')
    .replace(/^\s*fireflies(\.ai)?\s*[:|\-–]\s*/i, '')
    .trim()
  return s || String(fromLink || '').trim() || 'Meeting'
}

// Abschnitte einer Fireflies-Mail (Aufbau nicht fest, deshalb großzügig: Überschriften auf eigener Zeile)
const FF_HEADINGS = [
  ['overview', /^(overview|überblick|zusammenfassung|summary|gist|meeting overview)\s*:?$/i],
  ['actions', /^(action items|aufgaben|to-?dos|next steps|nächste schritte)\s*:?$/i],
  ['skip', /^(outline|notes|notizen|shorthand bullet|keywords|stichworte|transcript|transkript|topics|themen|meeting notes)\s*:?$/i],
]
const FF_FOOTER = /^(view (the )?(full )?(meeting|transcript|notes)|open in fireflies|share (this )?(meeting|recap)|unsubscribe|abmelden|you('| a)re receiving|sie erhalten diese|powered by fireflies|fireflies\.ai, inc|manage (your )?(email|notification))/i

function cleanText(lines) {
  return lines
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// { title, summary, actionItems } aus der Mail selbst (ohne Schlüssel). summary/actionItems
// können leer sein, wenn die Mail anders aufgebaut ist.
export function parseFirefliesMail(mail) {
  const link = firefliesId(mail && mail.body)
  if (!link) return null
  const parts = { overview: [], actions: [], skip: [] }
  let current = null
  for (const raw of String(mail.body || '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim().replace(/^[#*_]+\s*|\s*[*_]+$/g, '')
    const heading = FF_HEADINGS.find(([, re]) => re.test(line))
    if (heading) {
      current = heading[0]
      continue
    }
    if (FF_FOOTER.test(line)) {
      current = null
      continue
    }
    // Zeilen, die nur ein Link sind, gehören nicht in die Zusammenfassung
    if (/^\S*<https?:\/\/[^>]+>$/.test(line) || /^https?:\/\/\S+$/.test(line)) continue
    if (current) parts[current].push(raw.replace(/\s+$/, ''))
  }
  return {
    title: firefliesTitle(mail.subject, link.title),
    summary: cleanText(parts.overview) || null,
    actionItems: cleanText(parts.actions) || null,
  }
}

const pad = (n) => String(n).padStart(2, '0')
export function clock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0))
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

// Sätze aus Fireflies als Text: „[00:01:23] Name: Text“. Aufeinanderfolgende Sätze derselben Person
// stehen in einer Zeile mit der Zeit des ersten Satzes.
export function formatSentences(sentences) {
  const out = []
  let last = null
  for (const s of Array.isArray(sentences) ? sentences : []) {
    const text = String((s && s.text) || '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const name = String((s && s.speaker_name) || '').replace(/\s+/g, ' ').trim() || 'Unbekannt'
    if (last && last.name === name) {
      last.text += ' ' + text
      continue
    }
    last = { name, time: clock(s.start_time), text }
    out.push(last)
  }
  return out.map((l) => `[${l.time}] ${l.name}: ${l.text}`).join('\n')
}
