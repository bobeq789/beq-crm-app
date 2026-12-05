// Komplette Transkripte für Meetings (Wunsch und Entscheidungen vom 02.12.2026, 50_meeting_transkript.sql)
//
// Drei Wege ins CRM:
//   1. Einfügen von Hand: Kachel „Transkript“ am Meeting (TranscriptTile) und Feld im Editor
//      (TranscriptField in ui/meetings.js).
//   2. Fireflies: jede Person hinterlegt ihren eigenen API-Schlüssel (FirefliesPanel, in den
//      Einstellungen als Kachel und auf der Seite Meetings als Dialog „fireflies“, nur eine Stelle
//      im Code). An einer Fireflies-Mail im eigenen Postfach holt „Als Meeting übernehmen“
//      (FirefliesImport) über den Dienst „meeting-import“ Zusammenfassung, Action Items und Transkript.
//   3. Gemini: „Gemini-Transkripte lesen“ am eigenen Postfach (GeminiSwitch) gibt dem CRM das Recht,
//      das in der Gemini-Mail verlinkte Google-Dokument zu lesen. Die Übernahme steht in ui/emails.js.
// Oben auf der Seite Meetings zeigt TranscriptSources, was verbunden ist. Gäste sehen nichts davon.
import { html, useState, useEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDateTime } from '../lib/util.js'
import { isFirefliesMail } from '../lib/fireflies.js'
import {
  state,
  isGuest,
  myOwnedMailboxes,
  isOwnedMailbox,
  loadTranscriptSources,
  geminiRightFor,
  saveFirefliesKey,
  removeFirefliesKey,
  enableGeminiTranscripts,
  disableGeminiTranscripts,
  loadTranscript,
  saveTranscript,
  importFirefliesMeeting,
  firefliesMeetingOf,
  fetchTranscriptFor,
  geminiMailOf,
  transcriptHint,
  hintNeedsSettings,
  confirmDialog,
  openDialog,
  closeDialog,
  toast,
  savePrefs,
  meetingsAutoOn,
  autoImportMeetings,
} from '../store.js'
import { navigate } from '../router.js'
import { Modal, Field, Empty, dialogKinds } from './common.js'
import { t, locale } from '../i18n.js'

const chars = (n) => (n === 1 ? t('1 Zeichen') : t('{n} Zeichen', { n: Number(n || 0).toLocaleString(locale()) }))
const SOURCE_LABEL = { manuell: 'von Hand eingefügt', fireflies: 'aus Fireflies', gemini: 'aus Gemini' }
export const sourceLabel = (q) => (SOURCE_LABEL[q] ? t(SOURCE_LABEL[q]) : '')

// Zeigt einen Hinweis des Dienstes, bei Bedarf mit dem Weg in die Einstellungen
function hintToast(prefix, code) {
  const text = [prefix, transcriptHint(code)].filter(Boolean).join(' ')
  toast(text, { duration: 9000, ...(hintNeedsSettings(code) ? { action: { label: t('Einstellungen'), run: () => navigate('/einstellungen') } } : {}) })
}

// ------------------------------------------------------------
// Fireflies verbinden (eine Stelle im Code: Einstellungen und Seite Meetings)
// ------------------------------------------------------------
export function FirefliesPanel() {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const src = state.transcriptSources
  useEffect(() => {
    loadTranscriptSources()
  }, [])
  const connected = src.fireflies === true
  const submit = async (e) => {
    e.preventDefault()
    if (!key.trim()) return setError(t('Bitte den API-Schlüssel aus Fireflies einfügen.'))
    setBusy(true)
    setError('')
    const fail = await saveFirefliesKey(key)
    setBusy(false)
    // Feld immer leeren, der Schlüssel steht danach nirgends mehr in der App
    setKey('')
    if (fail) setError(fail)
  }
  const remove = async () => {
    const ok = await confirmDialog({
      title: t('Fireflies trennen?'),
      text: t('Der Schlüssel wird gelöscht. Meetings, die schon im CRM sind, bleiben mit Transkript. Neue Fireflies-Mails bringen danach nur Zusammenfassung und Action Items aus der Mail mit.'),
      confirmLabel: t('Trennen'),
      danger: true,
    })
    if (ok) await removeFirefliesKey()
  }
  return html`<div class="fireflies-panel">
    <p class=${'source-status ' + (connected ? 'is-on' : '')}>
      ${connected ? html`<${Icon} name="check" size=${18} /> ${t('Fireflies ist verbunden.')}` : src.loaded && src.fireflies === null ? t('Fireflies lässt sich gerade nicht prüfen.') : t('Fireflies ist nicht verbunden.')}
    </p>
    <p class="muted small">
      ${t('Mit deinem eigenen API-Schlüssel holt das CRM zu Fireflies-Mails in deinem Postfach Zusammenfassung, Action Items und das komplette Transkript. Jedes so übernommene Meeting ist erst einmal privat.')}
      ${' '}
      ${t('Den Schlüssel speichert das CRM verschlüsselt und zeigt ihn nie wieder an. Niemand im Team sieht ihn, auch Admins nicht, Claude auch nicht.')}
    </p>
    <form class="fireflies-form" onSubmit=${submit}>
      <${Field} label=${connected ? t('Neuen API-Schlüssel eintragen') : t('API-Schlüssel aus Fireflies')} htmlFor="fireflies-key">
        <input
          id="fireflies-key"
          type="password"
          value=${key}
          autocomplete="off"
          spellcheck="false"
          placeholder=${connected ? t('gespeichert, wird nicht angezeigt') : ''}
          onInput=${(e) => setKey(e.target.value)}
        />
      <//>
      ${error && html`<p class="form-error" role="alert">${error}</p>`}
      <div class="settings-actions">
        <button type="submit" class="btn btn-primary" disabled=${busy || !key.trim()}>${busy ? t('Wird gespeichert …') : connected ? t('Schlüssel ersetzen') : t('Verbinden')}</button>
        ${connected && html`<button type="button" class="btn" disabled=${busy} onClick=${remove}>${t('Trennen')}</button>`}
      </div>
    </form>
    <button type="button" class="history-toggle" aria-expanded=${help} aria-controls="fireflies-help" onClick=${() => setHelp(!help)}>
      <${Icon} name="chevron" size=${16} /> ${t('Wo finde ich den API-Schlüssel?')}
    </button>
    ${help &&
    html`<ul id="fireflies-help" class="calsub-help muted small">
      <li>${t('In Fireflies (app.fireflies.ai) anmelden und die Einstellungen öffnen („Settings“).')}</li>
      <li>${t('Dort den Bereich für Entwickler öffnen, meist „Developer Settings“, in manchen Fassungen „Integrations“ und dann „Fireflies API“.')}</li>
      <li>${t('Den „API Key“ kopieren und hier einfügen. Jede Person nimmt ihren eigenen Schlüssel, ein gemeinsames Konto gibt es nicht.')}</li>
      <li>${t('Wird der Schlüssel in Fireflies neu erzeugt, gilt der alte nicht mehr. Dann hier den neuen eintragen.')}</li>
    </ul>`}
    <${AutoMeetingsSwitch} />
  </div>`
}

// ------------------------------------------------------------
// Schalter „Meetings automatisch übernehmen“ (nutzer_einstellungen.werte.meetings_auto, Standard an),
// steht bei Fireflies und bei Gemini, ist aber eine Einstellung für beide
// ------------------------------------------------------------
export function AutoMeetingsSwitch() {
  const [busy, setBusy] = useState(false)
  const on = meetingsAutoOn()
  const toggle = async (value) => {
    setBusy(true)
    const ok = await savePrefs({ meetings_auto: value })
    setBusy(false)
    if (ok && value) autoImportMeetings()
  }
  return html`<div class="gemini-switch auto-meetings">
    <label class="check-label">
      <input type="checkbox" checked=${on} disabled=${busy || !state.prefsLoaded} onChange=${(e) => toggle(e.target.checked)} />
      ${t('Meetings automatisch übernehmen')}
    </label>
    <p class="muted small">
      ${on
        ? t('An: Mails von Gemini und Fireflies in deinen Postfächern werden von selbst zum Meeting, auch frühere. Jedes ist erst einmal privat, nur du und die Teilnehmer aus dem Team sehen es. Gilt für Gemini und Fireflies.')
        : t('Aus: Meetings übernimmst du an der Mail mit „Als Meeting übernehmen“. Gilt für Gemini und Fireflies.')}
    </p>
  </div>`
}

function FirefliesDialog() {
  return html`<${Modal} title="Fireflies" onClose=${closeDialog}><${FirefliesPanel} /><//>`
}
export const openFireflies = () => openDialog({ kind: 'fireflies' })
dialogKinds.fireflies = FirefliesDialog

// ------------------------------------------------------------
// „Gemini-Transkripte lesen“ an einem eigenen Postfach
// ------------------------------------------------------------
async function askEnableGemini(address) {
  const ok = await confirmDialog({
    title: t('Gemini-Transkripte lesen?'),
    text: t('Google fragt dich gleich nach einem zusätzlichen Recht: Google-Dokumente lesen. Das CRM nutzt es nur für Mails von Gemini in deinem Postfach und liest dann nur das eine Dokument, das in der Mail verlinkt ist, mit dem Zugang von {box}. Ändern kann das CRM in Google-Dokumenten nichts. Ausschalten geht jederzeit hier.', { box: address }),
    confirmLabel: t('Weiter zu Google'),
  })
  if (ok) await enableGeminiTranscripts(address)
}

export function GeminiSwitch({ box }) {
  const [busy, setBusy] = useState(false)
  const on = geminiRightFor(box.address)
  const toggle = async (value) => {
    setBusy(true)
    if (value) await askEnableGemini(box.address)
    else await disableGeminiTranscripts(box.address)
    setBusy(false)
  }
  return html`<div class="gemini-switch">
    <label class="check-label">
      <input type="checkbox" checked=${on} disabled=${busy || !state.transcriptSources.loaded} onChange=${(e) => toggle(e.target.checked)} />
      ${t('Gemini-Transkripte lesen')}
    </label>
    <p class="muted small">
      ${on
        ? t('An: Beim Übernehmen einer Mail von Gemini holt das CRM das Transkript aus dem verlinkten Google-Dokument. Nur lesen, nur dieses eine Dokument.')
        : t('Aus: Mails von Gemini werden ohne Transkript übernommen. Einschalten fragt bei Google nach dem Recht, Google-Dokumente zu lesen.')}
    </p>
  </div>`
}

// Gemini verbinden: je eigenem Postfach mit Mailabgleich der Schalter „Gemini-Transkripte lesen“
// (Fenster von der Seite Meetings, dieselbe GeminiSwitch wie in den Einstellungen)
const geminiBoxes = () => myOwnedMailboxes().filter((b) => b.sync_mail)

export function GeminiPanel() {
  useEffect(() => {
    loadTranscriptSources()
  }, [])
  const boxes = geminiBoxes()
  const on = boxes.filter((b) => geminiRightFor(b.address))
  return html`<div class="fireflies-panel">
    <p class=${'source-status ' + (on.length ? 'is-on' : '')}>
      ${on.length ? html`<${Icon} name="check" size=${18} /> ` : null}${geminiStatus(on.length, boxes.length)}
    </p>
    <p class="muted small">
      ${t('Gemini legt zu Google-Meet-Terminen Notizen mit Transkript als Google-Dokument an und schickt dir eine Mail. Ist Gemini verbunden, holt das CRM zu dieser Mail das komplette Transkript aus dem verlinkten Dokument.')}
    </p>
    ${boxes.length
      ? boxes.map((box) => html`<div class="gemini-box-row" key=${box.address}><strong>${box.address}</strong><${GeminiSwitch} box=${box} /></div>`)
      : html`<p>${t('Zuerst ein eigenes Postfach mit Mails verbinden (Einstellungen, „Postfächer und Kalender“).')}</p>
          <div class="settings-actions"><button type="button" class="btn btn-primary" onClick=${() => (closeDialog(), navigate('/einstellungen'))}>${t('Zu den Einstellungen')}</button></div>`}
    <${AutoMeetingsSwitch} />
  </div>`
}
function GeminiDialog() {
  return html`<${Modal} title="Gemini" onClose=${closeDialog}><${GeminiPanel} /><//>`
}
export const openGemini = () => openDialog({ kind: 'gemini' })
dialogKinds.gemini = GeminiDialog

function geminiStatus(on, all) {
  if (!all || !on) return t('Gemini nicht verbunden')
  if (on === all) return t('Gemini verbunden')
  return t('Gemini an {n} von {m} Postfächern', { n: on, m: all })
}

// ------------------------------------------------------------
// Oben auf der Seite Meetings: Fireflies und Gemini gleichwertig auf einen Blick (nie für Gäste)
// ------------------------------------------------------------
export function TranscriptSources() {
  useEffect(() => {
    if (!isGuest()) loadTranscriptSources()
  }, [])
  if (isGuest()) return null
  const src = state.transcriptSources
  if (!src.loaded || src.fireflies === null) return null
  const boxes = geminiBoxes()
  const geminiOn = boxes.filter((b) => geminiRightFor(b.address)).length
  return html`<div class="transcript-sources" role="group" aria-label=${t('Transkripte')}>
    <span class="source-item">
      <span class=${'source-pill ' + (src.fireflies ? 'is-on' : '')}>
        ${src.fireflies ? html`<${Icon} name="check" size=${16} />` : null}
        ${src.fireflies ? t('Fireflies verbunden') : t('Fireflies nicht verbunden')}
      </span>
      <button type="button" class="btn btn-small" onClick=${openFireflies}>${src.fireflies ? t('Verwalten') : t('Verbinden')}</button>
    </span>
    <span class="source-item">
      <span class=${'source-pill ' + (geminiOn ? 'is-on' : '')}>
        ${geminiOn ? html`<${Icon} name="check" size=${16} />` : null}
        ${geminiStatus(geminiOn, boxes.length)}
      </span>
      <button type="button" class="btn btn-small" onClick=${openGemini}>${geminiOn ? t('Verwalten') : t('Verbinden')}</button>
    </span>
  </div>`
}

// ------------------------------------------------------------
// Fireflies-Mail im Postfach: „Als Meeting übernehmen“
// ------------------------------------------------------------
export function FirefliesImport({ mail }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!state.transcriptSources.loaded) loadTranscriptSources()
  }, [])
  const own = [mail.mailbox, ...(mail.mailboxes || [])].some((b) => b && isOwnedMailbox(b))
  if (isGuest() || !own || !state.full.emails.has(mail.id) || !isFirefliesMail(mail)) return null
  const done = firefliesMeetingOf(mail)
  const connected = state.transcriptSources.fireflies === true
  const fetchLater = async () => {
    setBusy(true)
    const res = await fetchTranscriptFor(done, mail)
    setBusy(false)
    if (res.error) return toast(res.error, { error: true })
    if (res.transkript) return toast(t('Transkript geholt.'), { action: { label: t('Öffnen'), run: () => navigate('/meetings/' + done.id) } })
    hintToast('', res.hinweis || 'kein-transkript')
  }
  if (done)
    return html`<div class="gemini-box">
      <${Icon} name="check" size=${16} />
      <span>${t('Als Meeting übernommen.')}${done.transkript_laenge ? ' ' + t('Mit Transkript.') : ''}</span>
      <a class="link-btn" href=${'#/meetings/' + done.id}>${t('Meeting öffnen')}</a>
      ${!done.transkript_laenge && html`<button type="button" class="btn btn-small" disabled=${busy} onClick=${fetchLater}>${busy ? t('Wird geholt …') : t('Transkript holen')}</button>`}
    </div>`
  const run = async () => {
    const ok = await confirmDialog({
      title: t('Als Meeting übernehmen?'),
      text:
        t('Zusammenfassung, Action Items und das komplette Transkript aus Fireflies werden ein Meeting im CRM. Es ist erst einmal privat: Nur du und die Teilnehmer aus dem Team sehen es mit dem Transkript. Für alle freigeben kannst du es am Meeting. Die Mail selbst bleibt privat.') +
        (connected ? '' : ' ' + t('Fireflies ist noch nicht verbunden: Ohne deinen API-Schlüssel kommen nur Zusammenfassung und Action Items aus der Mail mit, kein Transkript.')),
      confirmLabel: t('Übernehmen'),
    })
    if (!ok) return
    setBusy(true)
    const res = await importFirefliesMeeting(mail)
    setBusy(false)
    if (res.error) return toast(res.error, { error: true })
    if (res.hinweis) return hintToast(res.filled || res.unchanged ? t('Meeting war schon da.') : t('Meeting angelegt.'), res.hinweis)
    toast(res.transkript ? t('Meeting mit Transkript angelegt.') : t('Meeting angelegt.'), { action: { label: t('Öffnen'), run: () => navigate('/meetings/' + res.meeting.id) } })
  }
  return html`<div class="gemini-box">
    <span>${t('Notizen von Fireflies zu einem Meeting.')}${!connected && state.transcriptSources.loaded ? html` <span class="muted">${t('Ohne Transkript, solange Fireflies nicht verbunden ist.')}</span>` : null}</span>
    <button type="button" class="btn btn-small btn-primary" disabled=${busy} onClick=${run}><${Icon} name="meetings" size=${16} /> ${busy ? t('Wird übernommen …') : t('Als Meeting übernehmen')}</button>
  </div>`
}
export { hintToast }

// ------------------------------------------------------------
// Kachel „Transkript“ am Meeting: zugeklappt mit Länge und Herkunft, aufgeklappt mit Text, Suche
// und Kopieren. Leer: einfügen. Gemini ohne Transkript: nachholen, wenn die Mail im eigenen Postfach liegt.
// ------------------------------------------------------------
const MAX_LINES_SHOWN = 4000

export function TranscriptTile({ meeting, canEdit }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(null)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const has = meeting.transkript_laenge > 0
  // Neuer Stand (zum Beispiel nach dem Speichern): Text neu laden, wenn offen
  useEffect(() => {
    setText(null)
    if (open && has) load()
  }, [meeting.id, meeting.transkript_at])

  async function load() {
    setLoading(true)
    const value = await loadTranscript(meeting)
    setLoading(false)
    if (value !== null) setText(value)
  }
  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && has && text === null) load()
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text || '')
      toast(t('Transkript kopiert.'))
    } catch {
      toast(t('Kopieren hat nicht geklappt. Bitte den Text markieren und selbst kopieren.'), { error: true })
    }
  }
  const mail = geminiMailOf(meeting)
  const fetchLater = async () => {
    setBusy(true)
    const res = await fetchTranscriptFor(meeting, mail)
    setBusy(false)
    if (res.error) return toast(res.error, { error: true })
    if (res.transkript) {
      setOpen(true)
      return toast(t('Transkript geholt.'))
    }
    hintToast('', res.hinweis || 'kein-transkript')
  }

  if (editing) return html`<${TranscriptEditor} meeting=${meeting} initial=${text || ''} onDone=${() => setEditing(false)} />`

  const q = query.trim().toLowerCase()
  const lines = text ? text.split('\n') : []
  const shown = q ? lines.filter((l) => l.toLowerCase().includes(q)) : lines
  const startEdit = async () => {
    if (has && text === null) await load()
    setEditing(true)
  }
  return html`<div class="transcript">
    ${has
      ? html`<button type="button" class="history-toggle" aria-expanded=${open} aria-controls=${'transkript-' + meeting.id} onClick=${toggle}>
          <${Icon} name="chevron" size=${16} /> ${open ? t('Transkript zuklappen') : t('Transkript anzeigen')}
        </button>
        <p class="muted small transcript-meta">
          ${chars(meeting.transkript_laenge)}${meeting.transkript_quelle ? ', ' + sourceLabel(meeting.transkript_quelle) : ''}${meeting.transkript_at ? ', ' + fmtDateTime(meeting.transkript_at) : ''}
        </p>`
      : html`<${Empty}>${t('Kein Transkript.')}<//>`}
    ${open &&
    has &&
    html`<div id=${'transkript-' + meeting.id}>
      ${loading || text === null
        ? html`<p class="muted">${t('Wird geladen …')}</p>`
        : html`<div class="transcript-tools">
              <label class="search">
                <${Icon} name="search" size=${16} />
                <input type="search" value=${query} placeholder=${t('Im Transkript suchen')} aria-label=${t('Im Transkript suchen')} onInput=${(e) => setQuery(e.target.value)} />
              </label>
              <button type="button" class="btn btn-small" onClick=${copy}><${Icon} name="copy" size=${16} /> ${t('Kopieren')}</button>
            </div>
            ${q && html`<p class="muted small">${shown.length === 1 ? t('1 Zeile gefunden') : t('{n} Zeilen gefunden', { n: shown.length })}</p>`}
            <div class="transcript-text" tabindex="0" aria-label=${t('Transkript')}>
              ${shown.slice(0, MAX_LINES_SHOWN).map((l, i) => html`<p key=${i}>${q ? mark(l, q) : l || ' '}</p>`)}
              ${shown.length > MAX_LINES_SHOWN && html`<p class="muted small">${t('Weitere {n} Zeilen. Zum Lesen bitte kopieren oder im Transkript suchen.', { n: shown.length - MAX_LINES_SHOWN })}</p>`}
            </div>`}
    </div>`}
    <div class="transcript-actions">
      ${canEdit && html`<button type="button" class="btn btn-small" onClick=${startEdit}><${Icon} name=${has ? 'edit' : 'plus'} size=${16} /> ${has ? t('Transkript bearbeiten') : t('Transkript einfügen')}</button>`}
      ${!has && mail && html`<button type="button" class="btn btn-small" disabled=${busy} onClick=${fetchLater}><${Icon} name="sync" size=${16} /> ${busy ? t('Wird geholt …') : t('Transkript von Gemini holen')}</button>`}
    </div>
  </div>`
}

// Treffer hervorheben, als Text (nie als HTML)
function mark(line, q) {
  const out = []
  const low = line.toLowerCase()
  let i = 0
  for (;;) {
    const j = low.indexOf(q, i)
    if (j < 0) break
    if (j > i) out.push(line.slice(i, j))
    out.push(html`<mark>${line.slice(j, j + q.length)}</mark>`)
    i = j + q.length
  }
  out.push(line.slice(i))
  return out
}

function TranscriptEditor({ meeting, initial, onDone }) {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  useEffect(() => ref.current && ref.current.focus(), [])
  const save = async () => {
    if (value === initial) return onDone()
    setBusy(true)
    const saved = await saveTranscript(meeting, value)
    setBusy(false)
    if (saved) {
      toast(value.trim() ? t('Transkript gespeichert.') : t('Transkript entfernt.'))
      onDone()
    }
  }
  return html`<div class="transcript-editor">
    <${TranscriptField} value=${value} onInput=${setValue} inputRef=${ref} />
    <div class="form-actions">
      <button type="button" class="btn" disabled=${busy} onClick=${onDone}>${t('Abbrechen')}</button>
      <button type="button" class="btn btn-primary" disabled=${busy} onClick=${save}>${busy ? t('Wird gespeichert …') : t('Speichern')}</button>
    </div>
  </div>`
}

// Feld für das Transkript (Kachel und Editor des Meetings)
export function TranscriptField({ value, onInput, inputRef, loading = false, id = 'meeting-transcript' }) {
  const n = value ? value.length : 0
  return html`<${Field}
    label=${t('Transkript')}
    htmlFor=${id}
    hint=${loading ? t('Wird geladen …') : n > 2000000 ? t('Zu lang: höchstens 2 Millionen Zeichen.') : t('Komplettes Transkript einfügen, zum Beispiel aus Fireflies, Google Meet oder Teams. Leer heißt kein Transkript. Sehen kann es, wer das Meeting sieht.')}
  >
    <textarea
      id=${id}
      ref=${inputRef}
      class="transcript-input"
      rows="10"
      value=${value}
      disabled=${loading}
      placeholder=${t('[00:00:05] Anna: Hallo zusammen …')}
      onInput=${(e) => onInput(e.target.value)}
    ></textarea>
  <//>`
}
