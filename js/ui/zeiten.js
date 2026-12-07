// Zeiterfassung (71_zeiten.sql, Wunsch vom 07.12.2026)
// - Abschnitt „Zeit“ im Deal (CardTime): Uhr starten und stoppen, Zeit von Hand eintragen,
//   eigene Einträge ändern und löschen, Summe gesamt und eigene. Admins sehen die Zeiten aller,
//   Mitglieder nur ihre eigenen (das entscheidet die Datenbank).
// - Leiste „Uhr läuft“ (TimerBar) oben auf jeder Seite, solange bei mir eine Uhr läuft.
// Rechnung in lib/zeiten.js (Dauer lesen, Beginn und Ende), Speichern über store.js.
import { html, useState, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtTime, todayStr, ymd, norm } from '../lib/util.js'
import { parseDuration, entryRange, hm } from '../lib/zeiten.js'
import {
  getCard,
  myEmail,
  memberName,
  timesOfCard,
  runningTimer,
  entryMinutes,
  startTimer,
  stopTimer,
  addTimeEntry,
  saveTimeEntry,
  deleteTimeEntry,
  confirmDialog,
  toast,
} from '../store.js'
import { openCard } from '../router.js'
import { t } from '../i18n.js'

const LIST_MAX = 8

// Neu zeichnen, solange eine Uhr läuft (jede halbe Minute reicht für Minuten)
function useTick(active) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setTick((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [active])
}

// Formular für einen Eintrag von Hand oder zum Ändern
function TimeForm({ entry, onSave, onCancel }) {
  const startDate = entry ? new Date(entry.start_at) : null
  const [day, setDay] = useState(startDate ? ymd(startDate) : todayStr())
  const [time, setTime] = useState(entry ? fmtTime(entry.start_at) : '')
  const [dur, setDur] = useState(entry && entry.ende_at ? hm(entry.minuten) : '')
  const [notiz, setNotiz] = useState(entry ? entry.notiz || '' : '')
  const [busy, setBusy] = useState(false)
  const minutes = parseDuration(dur)
  const durBad = dur.trim() !== '' && !(minutes > 0)

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (!(minutes > 0)) return toast(t('Bitte eine Dauer eintragen, zum Beispiel 1:30 oder 45 min.'))
    if (minutes > 24 * 60) return toast(t('Eine Zeit darf höchstens 24 Stunden lang sein.'))
    const range = entryRange({ day, time, minutes })
    if (!range) return toast(t('Bitte Tag und Dauer prüfen.'))
    setBusy(true)
    const ok = await onSave({ start_at: range.start, ende_at: range.end, notiz: notiz.trim() || null })
    setBusy(false)
    if (ok) onCancel()
  }

  return html`<form class="time-form" onSubmit=${submit}>
    <label class="time-field">
      <span>${t('Tag')}</span>
      <input type="date" value=${day} max=${todayStr()} onInput=${(e) => setDay(e.target.value)} required />
    </label>
    <label class="time-field">
      <span>${t('Dauer')}</span>
      <input
        type="text"
        inputmode="decimal"
        value=${dur}
        placeholder=${t('z. B. 1:30')}
        onInput=${(e) => setDur(e.target.value)}
        aria-invalid=${durBad ? 'true' : undefined}
        aria-describedby="time-dur-hint"
        autofocus
        required
      />
    </label>
    <label class="time-field">
      <span>${t('Beginn (optional)')}</span>
      <input type="time" value=${time} onInput=${(e) => setTime(e.target.value)} />
    </label>
    <label class="time-field time-field-wide">
      <span>${t('Woran (optional)')}</span>
      <input type="text" value=${notiz} maxlength="500" onInput=${(e) => setNotiz(e.target.value)} />
    </label>
    <p class="muted small time-hint" id="time-dur-hint">
      ${durBad ? t('Die Dauer verstehe ich nicht. Beispiele: 1:30, 1,5, 45 min, 2 h.') : minutes > 0 ? t('{d} Std.', { d: hm(minutes) }) : t('Beispiele: 1:30, 1,5, 45 min, 2 h. Ohne Beginn endet ein Eintrag von heute jetzt.')}
    </p>
    <div class="time-form-foot">
      <button type="button" class="btn btn-small" onClick=${onCancel}>${t('Abbrechen')}</button>
      <button type="submit" class="btn btn-small btn-primary" disabled=${busy || !(minutes > 0)}>${entry ? t('Speichern') : t('Eintragen')}</button>
    </div>
  </form>`
}

function TimeRow({ z, mine, editing, onEdit, onDone }) {
  const running = !z.ende_at
  const remove = async () => {
    const ok = await confirmDialog({ title: t('Zeit löschen?'), text: t('{d} Std. am {date} werden gelöscht.', { d: hm(entryMinutes(z)), date: fmtDate(z.start_at) }), confirmLabel: t('Löschen'), danger: true })
    if (ok) await deleteTimeEntry(z.id)
  }
  if (editing) {
    return html`<li class="time-row time-row-edit">
      <${TimeForm} entry=${z} onSave=${(patch) => saveTimeEntry(z.id, patch)} onCancel=${onDone} />
    </li>`
  }
  return html`<li class=${'time-row' + (running ? ' time-running' : '')}>
    <span class="time-dur">${hm(entryMinutes(z))}</span>
    <span class="time-main">
      <span class="time-when">
        ${fmtDate(z.start_at)}, ${fmtTime(z.start_at)}${z.ende_at ? ' ' + t('bis') + ' ' + fmtTime(z.ende_at) : ' · ' + t('läuft')}
        ${z.quelle === 'timer' && html` <span class="muted" title=${t('Mit der Uhr erfasst')}><${Icon} name="clock" size=${13} /></span>`}
      </span>
      ${(!mine || z.notiz) &&
      html`<span class="muted small">${[!mine && memberName(z.person), z.notiz].filter(Boolean).join(' · ')}</span>`}
    </span>
    ${mine &&
    !running &&
    html`<span class="time-actions">
      <button type="button" class="icon-btn" onClick=${onEdit} aria-label=${t('Zeit ändern')} title=${t('Zeit ändern')}><${Icon} name="edit" size=${16} /></button>
      <button type="button" class="icon-btn" onClick=${remove} aria-label=${t('Zeit löschen')} title=${t('Zeit löschen')}><${Icon} name="trash" size=${16} /></button>
    </span>`}
  </li>`
}

// Abschnitt „Zeit“ im Deal
export function CardTime({ card }) {
  const me = norm(myEmail())
  const list = timesOfCard(card.id)
  const run = runningTimer()
  const runningHere = run && run.card_id === card.id
  useTick(list.some((z) => !z.ende_at))
  const [adding, setAdding] = useState(false)
  const [editId, setEditId] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)

  const total = list.reduce((s, z) => s + entryMinutes(z), 0)
  const mineTotal = list.filter((z) => norm(z.person) === me).reduce((s, z) => s + entryMinutes(z), 0)
  const others = list.some((z) => norm(z.person) !== me)
  const shown = showAll ? list : list.slice(0, LIST_MAX)

  const toggle = async () => {
    if (busy) return
    setBusy(true)
    if (runningHere) await stopTimer()
    else {
      const other = run && getCard(run.card_id)
      if (other && !(await confirmDialog({ title: t('Andere Uhr stoppen?'), text: t('Bei „{q}“ läuft noch eine Uhr. Sie wird gestoppt und hier eine neue gestartet.', { q: other.title }), confirmLabel: t('Hier starten') }))) {
        setBusy(false)
        return
      }
      await startTimer(card)
    }
    setBusy(false)
  }

  return html`<div class="card-time">
    <h3 class="deal-section-title" id="deal-sec-time-t">
      ${t('Zeit')}
      ${total > 0 && html` <span class="muted small time-total">${!others ? t('{a} Std.', { a: hm(total) }) : mineTotal > 0 ? t('{a} Std. gesamt, davon du {b} Std.', { a: hm(total), b: hm(mineTotal) }) : t('{a} Std. gesamt', { a: hm(total) })}</span>`}
    </h3>
    <div class="time-bar">
      <button type="button" class=${'btn btn-small' + (runningHere ? ' btn-primary' : '')} onClick=${toggle} disabled=${busy} aria-pressed=${runningHere ? 'true' : 'false'}>
        <${Icon} name=${runningHere ? 'stop' : 'play'} size=${16} />
        ${runningHere ? t('Stoppen ({d})', { d: hm(entryMinutes(run)) }) : t('Uhr starten')}
      </button>
      ${!adding && html`<button type="button" class="btn btn-small" onClick=${() => { setAdding(true); setEditId(null) }}><${Icon} name="plus" size=${16} /> ${t('Zeit eintragen')}</button>`}
    </div>
    ${adding && html`<${TimeForm} onSave=${(row) => addTimeEntry({ card_id: card.id, ...row })} onCancel=${() => setAdding(false)} />`}
    ${list.length > 0 &&
    html`<ul class="time-list">
      ${shown.map(
        (z) => html`<${TimeRow}
          key=${z.id}
          z=${z}
          mine=${norm(z.person) === me}
          editing=${editId === z.id}
          onEdit=${() => { setEditId(z.id); setAdding(false) }}
          onDone=${() => setEditId(null)}
        />`
      )}
    </ul>`}
    ${list.length > LIST_MAX &&
    html`<button type="button" class="link-btn" onClick=${() => setShowAll(!showAll)}>${showAll ? t('Weniger anzeigen') : t('Alle {n} anzeigen', { n: list.length })}</button>`}
    ${!list.length && !adding && html`<p class="muted small">${t('Noch keine Zeit erfasst.')}</p>`}
  </div>`
}

// Leiste oben auf jeder Seite, solange bei mir eine Uhr läuft
export function TimerBar() {
  const run = runningTimer()
  useTick(!!run)
  const [busy, setBusy] = useState(false)
  if (!run) return null
  const card = getCard(run.card_id)
  const stop = async () => {
    setBusy(true)
    await stopTimer()
    setBusy(false)
  }
  return html`<div class="timer-bar" role="status">
    <span class="timer-dot" aria-hidden="true"></span>
    <span class="timer-text">
      ${t('Uhr läuft')} <b>${hm(entryMinutes(run))}</b>
      ${card && html` · <button type="button" class="link-btn" onClick=${() => openCard(card.id)}>${card.title}</button>`}
    </span>
    <button type="button" class="btn btn-small" onClick=${stop} disabled=${busy}><${Icon} name="stop" size=${16} /> ${t('Stoppen')}</button>
  </div>`
}
