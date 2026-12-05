// Mail-Vorlagen (59_mail_vorlagen.sql, Wunsch vom 05.12.2026): gemeinsame (pflegen Admins) und eigene.
// - TemplatesTile: Kachel in den Einstellungen mit Liste, Bearbeiten und Löschen
// - TemplateEditor: Dialog „mail-vorlage“ zum Anlegen und Ändern, mit Knöpfen für die Platzhalter
// - TemplatePicker: kleine Auswahl im Mailfenster (liegt im Formular, weil nur ein Dialog offen sein kann)
// - SaveAsTemplate: aktuelle Mail als eigene (oder als Admin gemeinsame) Vorlage speichern
// Platzhalter füllt lib/templates.js, die Werte kommen aus templateContext() in store.js.
import { html, useState, useEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { t } from '../i18n.js'
import { PLACEHOLDERS, canEditTemplate, matchTemplate } from '../lib/templates.js'
import { state, isAdmin, isGuest, myEmail, loadTemplates, saveTemplate, deleteTemplate, openDialog, closeDialog, confirmDialog, errorText, toast } from '../store.js'
import { Tile, Field, Modal, dialogKinds } from './common.js'

const ownerName = (email) => {
  const m = (state.db.team_members || []).find((x) => String(x.email).toLowerCase() === String(email || '').toLowerCase())
  return m ? m.name : email
}
const canEdit = (tpl) => canEditTemplate(tpl, myEmail(), isAdmin())

// Erste Zeile des Textes als Vorschau
const preview = (tpl) => String(tpl.text || '').split('\n').map((l) => l.trim()).find(Boolean) || ''

// ------------------------------------------------------------
// Einstellungen
// ------------------------------------------------------------
export function TemplatesTile() {
  useEffect(() => {
    loadTemplates()
  }, [])
  if (isGuest()) return null
  const list = state.templates.list
  const shared = (list || []).filter((v) => v.gemeinsam)
  const own = (list || []).filter((v) => !v.gemeinsam)
  const remove = async (tpl) => {
    const ok = await confirmDialog({
      title: t('Vorlage löschen?'),
      text: tpl.gemeinsam ? t('„{titel}“ ist danach für alle im Team weg.', { titel: tpl.titel }) : t('„{titel}“ ist danach weg.', { titel: tpl.titel }),
      confirmLabel: t('Löschen'),
      danger: true,
    })
    if (ok) await deleteTemplate(tpl)
  }
  const row = (tpl) => html`<li key=${tpl.id} class="tpl-row">
    <span class="team-who">
      <strong>${tpl.titel}</strong>
      <span class="muted small">${tpl.betreff ? t('Betreff: {betreff}', { betreff: tpl.betreff }) : preview(tpl)}</span>
      ${tpl.gemeinsam && html`<span class="muted small">${t('von {name}', { name: ownerName(tpl.owner) })}</span>`}
    </span>
    ${canEdit(tpl) &&
    html`<span class="tpl-actions">
      <button type="button" class="icon-btn" aria-label=${t('„{titel}“ bearbeiten', { titel: tpl.titel })} onClick=${() => openDialog({ kind: 'mail-vorlage', tpl })}><${Icon} name="edit" size=${18} /></button>
      <button type="button" class="icon-btn" aria-label=${t('„{titel}“ löschen', { titel: tpl.titel })} onClick=${() => remove(tpl)}><${Icon} name="trash" size=${18} /></button>
    </span>`}
  </li>`
  return html`<${Tile} title=${t('Mail-Vorlagen')} count=${list ? list.length : null}>
    <p class="muted small">${t('Im Mailfenster fügt der Knopf „Vorlage“ Betreff und Text ein. Platzhalter wie [Vorname], [Firma] oder [Terminlink] füllt das CRM aus dem Kontakt zur ersten Empfängeradresse.')}</p>
    ${state.templates.missing
      ? html`<p class="muted small">${t('Vorlagen sind noch nicht eingerichtet (59_mail_vorlagen.sql).')}</p>`
      : !list
      ? html`<p class="muted small">${t('Vorlagen werden geladen …')}</p>`
      : html`
          <h3 class="section-title">${t('Gemeinsam')}</h3>
          ${shared.length ? html`<ul class="product-list tpl-list">${shared.map(row)}</ul>` : html`<p class="muted small">${isAdmin() ? t('Noch keine gemeinsamen Vorlagen. Als Admin legst du sie für alle im Team an.') : t('Noch keine gemeinsamen Vorlagen. Die legen Admins an.')}</p>`}
          <h3 class="section-title">${t('Meine')}</h3>
          ${own.length ? html`<ul class="product-list tpl-list">${own.map(row)}</ul>` : html`<p class="muted small">${t('Noch keine eigenen Vorlagen. Die siehst nur du.')}</p>`}
          <div class="settings-actions">
            <button type="button" class="btn btn-primary" onClick=${() => openDialog({ kind: 'mail-vorlage', tpl: null })}><${Icon} name="plus" size=${18} /> ${t('Neue Vorlage')}</button>
          </div>
        `}
  <//>`
}

// Text an der Cursorstelle eines Feldes einfügen, danach steht der Cursor dahinter. Das Feld wird
// sofort selbst geändert (nicht erst beim Neuzeichnen), sonst landet schnell Getipptes an der falschen Stelle.
function insertAtCaret(el, value, piece, setValue) {
  const current = el ? el.value : value
  const start = el ? el.selectionStart ?? current.length : current.length
  const end = el ? el.selectionEnd ?? start : start
  const next = current.slice(0, start) + piece + current.slice(end)
  const pos = start + piece.length
  if (el) {
    el.value = next
    el.focus()
    el.setSelectionRange(pos, pos)
  }
  setValue(next)
}

function TemplateEditor({ d }) {
  const old = d.tpl
  const [form, setForm] = useState(() => ({
    titel: old ? old.titel : d.titel || '',
    betreff: old ? old.betreff : d.betreff || '',
    text: old ? old.text : d.text || '',
    gemeinsam: old ? !!old.gemeinsam : false,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const textRef = useRef()
  const titleRef = useRef()
  const lastField = useRef('text')
  const subjectRef = useRef()
  useEffect(() => titleRef.current && titleRef.current.focus(), [])
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const close = () => closeDialog()
  // Platzhalter dort einfügen, wo zuletzt geschrieben wurde (Betreff oder Text)
  const addPlaceholder = (name) => {
    const piece = '[' + t(name) + ']'
    if (lastField.current === 'betreff') insertAtCaret(subjectRef.current, form.betreff, piece, (v) => set({ betreff: v }))
    else insertAtCaret(textRef.current, form.text, piece, (v) => set({ text: v }))
  }
  const submit = async (e) => {
    e.preventDefault()
    if (!form.titel.trim()) return setError(t('Bitte einen Titel eintragen.'))
    if (!form.betreff.trim() && !form.text.trim()) return setError(t('Bitte einen Betreff oder Text eintragen.'))
    setBusy(true)
    setError(null)
    try {
      await saveTemplate({ ...form, id: old ? old.id : null })
      toast(t('Vorlage gespeichert.'))
      close()
    } catch (err) {
      setBusy(false)
      setError(errorText(err))
    }
  }
  return html`<${Modal}
    title=${old ? 'Vorlage bearbeiten' : 'Neue Vorlage'}
    onClose=${close}
    wide=${true}
    footer=${html`<button type="button" class="btn" onClick=${close}>${t('Abbrechen')}</button>
      <button type="submit" form="tpl-form" class="btn btn-primary" disabled=${busy}><${Icon} name="save" size=${18} /> ${t('Speichern')}</button>`}
  >
    <form id="tpl-form" class="tpl-form" onSubmit=${submit}>
      <${Field} label=${t('Titel')} htmlFor="tpl-titel" hint=${t('Nur für die Auswahl, geht nicht mit der Mail raus.')}>
        <input id="tpl-titel" ref=${titleRef} maxlength="120" value=${form.titel} onInput=${(e) => set({ titel: e.target.value })} />
      <//>
      <${Field} label=${t('Betreff')} htmlFor="tpl-betreff" hint=${t('Leer heißt: der Betreff der Mail bleibt.')}>
        <input id="tpl-betreff" ref=${subjectRef} maxlength="300" value=${form.betreff} onFocus=${() => (lastField.current = 'betreff')} onInput=${(e) => set({ betreff: e.target.value })} />
      <//>
      <${Field} label=${t('Text')} htmlFor="tpl-text">
        <textarea id="tpl-text" ref=${textRef} rows="12" value=${form.text} onFocus=${() => (lastField.current = 'text')} onInput=${(e) => set({ text: e.target.value })}></textarea>
      <//>
      <div class="tpl-placeholders">
        <span class="muted small">${t('Platzhalter einfügen:')}</span>
        ${PLACEHOLDERS.map((p) => html`<button type="button" class="btn btn-small" key=${p} onMouseDown=${(e) => e.preventDefault()} onClick=${() => addPlaceholder(p)}>[${t(p)}]</button>`)}
      </div>
      <p class="muted small">${t('Die Signatur aus Gmail kommt beim Senden von selbst dazu, sie gehört nicht in die Vorlage.')}</p>
      ${isAdmin() &&
      html`<label class="check-label">
        <input type="checkbox" checked=${form.gemeinsam} onChange=${(e) => set({ gemeinsam: e.target.checked })} />
        ${t('Für alle im Team (gemeinsame Vorlage)')}
      </label>`}
      ${error && html`<p class="form-error" role="alert">${error}</p>`}
    </form>
  <//>`
}
dialogKinds['mail-vorlage'] = TemplateEditor

// ------------------------------------------------------------
// Im Mailfenster
// ------------------------------------------------------------
export function TemplatePicker({ onPick, onClose }) {
  const [q, setQ] = useState('')
  const searchRef = useRef()
  const boxRef = useRef()
  useEffect(() => {
    loadTemplates()
    if (searchRef.current) searchRef.current.focus({ preventScroll: true })
    if (boxRef.current && boxRef.current.scrollIntoView) boxRef.current.scrollIntoView({ block: 'nearest' })
  }, [])
  // Sind die Vorlagen da, passt die Liste noch ins Bild
  useEffect(() => {
    if (boxRef.current && boxRef.current.scrollIntoView) boxRef.current.scrollIntoView({ block: 'nearest' })
  }, [!!state.templates.list])
  const list = (state.templates.list || []).filter((v) => matchTemplate(v, q))
  const group = (label, items) =>
    items.length > 0 &&
    html`<div class="tpl-group">
      <p class="field-label">${label}</p>
      <ul class="tpl-pick-list">
        ${items.map(
          (v) => html`<li key=${v.id}>
            <button type="button" class="tpl-pick" onClick=${() => onPick(v)}>
              <strong>${v.titel}</strong>
              <span class="muted small">${v.betreff || preview(v)}</span>
            </button>
          </li>`
        )}
      </ul>
    </div>`
  return html`<div class="terminlink-field tpl-picker" ref=${boxRef}>
    <div class="terminlink-row">
      <input
        ref=${searchRef}
        type="search"
        aria-label=${t('Vorlage suchen')}
        placeholder=${t('Vorlage suchen')}
        value=${q}
        onInput=${(e) => setQ(e.target.value)}
        onKeyDown=${(e) => {
          // Escape schließt nur die Auswahl, Enter nimmt den ersten Treffer und schickt die Mail nicht ab
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (list[0]) onPick(list[0])
          }
        }}
      />
      <button type="button" class="btn btn-small" onClick=${onClose}>${t('Schließen')}</button>
    </div>
    ${state.templates.missing
      ? html`<p class="muted small">${t('Vorlagen sind noch nicht eingerichtet (59_mail_vorlagen.sql).')}</p>`
      : !state.templates.list
      ? html`<p class="muted small">${t('Vorlagen werden geladen …')}</p>`
      : !state.templates.list.length
      ? html`<p class="muted small">${t('Noch keine Vorlagen. Speichere diese Mail als Vorlage oder lege welche unter Einstellungen, „Mail-Vorlagen“ an.')}</p>`
      : !list.length
      ? html`<p class="muted small">${t('Keine Vorlage passt zu „{q}“.', { q })}</p>`
      : html`${group(t('Gemeinsam'), list.filter((v) => v.gemeinsam))}${group(t('Meine'), list.filter((v) => !v.gemeinsam))}`}
  </div>`
}

export function SaveAsTemplate({ betreff, text, onDone }) {
  const [titel, setTitel] = useState(() => betreff || '')
  const [gemeinsam, setGemeinsam] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const ref = useRef()
  useEffect(() => {
    if (ref.current) {
      ref.current.focus()
      ref.current.select()
    }
  }, [])
  const save = async () => {
    if (!titel.trim()) return setError(t('Bitte einen Titel eintragen.'))
    if (!betreff.trim() && !text.trim()) return setError(t('Bitte einen Betreff oder Text eintragen.'))
    setBusy(true)
    setError(null)
    try {
      await saveTemplate({ titel: titel.trim(), betreff, text, gemeinsam })
      toast(gemeinsam ? t('Als gemeinsame Vorlage gespeichert.') : t('Als Vorlage gespeichert.'))
      onDone()
    } catch (err) {
      setBusy(false)
      setError(errorText(err))
    }
  }
  return html`<div class="terminlink-field">
    <label class="field-label" for="mc-tpl-titel">${t('Als Vorlage speichern')}</label>
    <div class="terminlink-row">
      <input
        id="mc-tpl-titel"
        ref=${ref}
        maxlength="120"
        placeholder=${t('Titel der Vorlage')}
        value=${titel}
        onInput=${(e) => setTitel(e.target.value)}
        onKeyDown=${(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onDone()
          }
        }}
      />
      <button type="button" class="btn btn-small btn-primary" disabled=${busy} onClick=${save}>${t('Speichern')}</button>
      <button type="button" class="btn btn-small" onClick=${onDone}>${t('Abbrechen')}</button>
    </div>
    ${isAdmin() &&
    html`<label class="check-label"><input type="checkbox" checked=${gemeinsam} onChange=${(e) => setGemeinsam(e.target.checked)} /> ${t('Für alle im Team (gemeinsame Vorlage)')}</label>`}
    ${error
      ? html`<p class="form-error" role="alert">${error}</p>`
      : html`<p class="muted small">${t('Gespeichert werden Betreff und dein Text ohne zitierten Verlauf und ohne Signatur. Namen ersetzt du vorher am besten durch Platzhalter wie [Vorname].')}</p>`}
  </div>`
}
