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
const FF_FOOTER = /^(view (the )?(full |complete )?(meeting|transcript|notes|recap)|see more insights|supercharge your|get ai meeting assistant|how fireflies works|sign up (and|for)|meeting notes taken on behalf|open in fireflies|share (this )?(meeting|recap)|unsubscribe|abmelden|you('| a)re receiving|sie erhalten diese|powered by fireflies|fireflies\.ai, inc|manage (your )?(email|notification))/i

function cleanText(lines) {
  return lines
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Mails, die nur als HTML gespeichert sind (Fireflies schickt manchmal keinen Textteil): in Zeilen
// umwandeln, damit die Überschriften wie „Meeting Overview“ auf eigener Zeile stehen.
const looksHtml = (s) => /^\s*<(!doctype|html|head|body|table|div)\b/i.test(s) || /<\/(html|body)\s*>/i.test(s)
const ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", bull: '•', hellip: '…', middot: '·', euro: '€', copy: '©',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è',
  ndash: '-', mdash: '-', lsquo: "'", rsquo: "'", sbquo: "'", ldquo: '"', rdquo: '"', bdquo: '"', laquo: '"', raquo: '"',
}
function entity(match, name) {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match
  }
  const hit = ENTITIES[name] ?? ENTITIES[name.toLowerCase()]
  return hit === undefined ? match : hit
}
// Vorstufe in einem Durchlauf (Befund vom 30.12.2026, Sicherheitsprüfung): Die frühere Fassung entfernte
// Kommentare, <style> und Links mit „faulen“ regulären Ausdrücken. Eine fremde HTML-Mail mit vielen
// offenen <a>, <style> oder <!-- ohne Ende brauchte damit quadratisch lange (0,3 MB rund 5 Sekunden),
// der Abgleich brach dann bei jedem Lauf an derselben Mail ab. Jetzt: Kommentare und Blöcke (head, style,
// script, title) werden mit indexOf übersprungen, jedes „<“ ohne „>“ vor dem nächsten „<“ wird zu
// „&lt;“. Danach hat jede Marke ihr Ende vor der nächsten, und die übrigen Ausdrücke laufen linear.
const MAX_HTML = 1000000
const BLOCK_OPEN = /^<(head|style|script|title)\b/i
function htmlPrepare(html) {
  let s = String(html || '')
  if (s.length > MAX_HTML) s = s.slice(0, MAX_HTML)
  const low = s.toLowerCase()
  const noClose = new Set()
  let out = ''
  let i = 0
  let gt = -1
  while (i < s.length) {
    const lt = s.indexOf('<', i)
    if (lt < 0) {
      out += s.slice(i)
      break
    }
    out += s.slice(i, lt)
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4)
      // Kommentar ohne Ende: Rest ist Kommentar (wie im Browser)
      if (end < 0) break
      i = end + 3
      continue
    }
    const block = BLOCK_OPEN.exec(s.slice(lt, lt + 8))
    if (block) {
      const tag = block[1].toLowerCase()
      const end = noClose.has(tag) ? -1 : low.indexOf('</' + tag, lt + 1)
      if (end >= 0) {
        const close = s.indexOf('>', end)
        i = close < 0 ? s.length : close + 1
        continue
      }
      // Kein Ende: nur die Marke selbst fällt weg (unten), der Text bleibt
      noClose.add(tag)
    }
    // Nächstes „>“ nach lt (gemerkt, weil die Stellen nur wachsen)
    if (gt !== Infinity && gt <= lt) {
      gt = s.indexOf('>', lt + 1)
      if (gt < 0) gt = Infinity
    }
    const next = s.indexOf('<', lt + 1)
    if (gt === Infinity || (next >= 0 && next < gt)) {
      out += '&lt;'
      i = lt + 1
      continue
    }
    out += s.slice(lt, gt + 1)
    i = gt + 1
  }
  return out
}
export function htmlText(html) {
  // Gleich mit htmlPrepare() in supabase/functions/_shared/gmail.js (linear, keine faulen Ausdrücke)
  return htmlPrepare(html)
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|tr|td|th|li|ul|ol|table|h[1-6]|section|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, entity)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\xa0]+/g, ' ').trim())
    .join('\n')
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
  const body = String(mail.body || '')
  for (const raw of (looksHtml(body) ? htmlText(body) : body).replace(/\r\n?/g, '\n').split('\n')) {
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
