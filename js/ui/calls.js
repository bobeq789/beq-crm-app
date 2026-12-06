// Anrufen mit Handy oder CloudTalk (64_cloudtalk.sql, Dienst „cloudtalk“, Wunsch vom 06.12.2026)
//   - Dialog „anrufen“: Auswahl „Mit Handy“ (tel:-Link) oder „Mit CloudTalk“, auf Wunsch gemerkt
//     (nutzer_einstellungen.werte.anrufen). Geöffnet von beginCall() in store.js.
//   - Dialog „anruf-eintragen“: nach einem Anruf mit dem Handy Erreicht, Nicht erreicht, Mailbox.
//     Anrufe über CloudTalk trägt CloudTalk selbst ein, dort fragt die App nie.
//   - Kachel „Anrufe ohne Kontakt“ (Seite Kontakte) und Dialog „anruf-zuordnen“: Nummer bei keinem
//     Kontakt. Zuordnen legt die Aktivität an und merkt die Nummer am Kontakt.
//   - CallTile (Einstellungen) und CallDetails (Angaben von CloudTalk an einer Aktivität).
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { telHref, fmtDateTime, fmtTime, norm } from '../lib/util.js'
import {
  state,
  closeDialog,
  openDialog,
  savePrefs,
  cloudTalkAccount,
  cloudTalkCall,
  notePhoneCall,
  callMode,
  callTarget,
  logPhoneCall,
  loadCloudTalk,
  unknownCalls,
  assignUnknownCall,
  ignoreUnknownCall,
  getCard,
  getPerson,
  memberName,
  myEmail,
  ANRUF_RESULTS,
} from '../store.js'
import { Modal, Tile, Field, Segmented, EntityPicker, CallButton, Labels, dialogKinds } from './common.js'
import { t } from '../i18n.js'

// Dauer in Minuten und Sekunden („4:56“), unter einer Minute „35 s“
export function fmtSeconds(s) {
  const n = Math.max(0, Math.round(Number(s) || 0))
  if (n < 60) return t('{n} s', { n })
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')} ${t('Min.')}`
}

// Auswahl beim Klick auf eine Nummer
function CallChoiceDialog({ d }) {
  const call = d.call
  const account = cloudTalkAccount()
  const [remember, setRemember] = useState(false)
  const keep = (mode) => remember && savePrefs({ anrufen: mode })
  const phone = () => {
    keep('handy')
    closeDialog()
    notePhoneCall(call)
    // Der Link selbst öffnet das Telefon
  }
  const cloud = async () => {
    keep('cloudtalk')
    closeDialog()
    await cloudTalkCall(call)
  }
  return html`<${Modal} title="Anrufen" onClose=${closeDialog} cls="call-choice">
    <p class="call-who"><strong>${call.name || call.phone}</strong>${call.name && html` <span class="muted">${call.phone}</span>`}</p>
    <div class="call-options">
      <a class="call-option" href=${telHref(call.phone)} onClick=${phone}>
        <${Icon} name="phone" size=${22} />
        <span><strong>${t('Mit Handy')}</strong><span class="muted small">${t('Dein Telefon wählt die Nummer. Danach fragt das CRM, wie es lief.')}</span></span>
      </a>
      <button type="button" class="call-option" onClick=${cloud}>
        <${Icon} name="sync" size=${22} />
        <span>
          <strong>${t('Mit CloudTalk')}</strong>
          <span class="muted small">${t('CloudTalk ruft zuerst dich an, dann den Kontakt. Der Anruf steht danach von selbst im CRM.')}</span>
          ${account && !account.online && html`<span class="small call-warn">${t('Du bist in CloudTalk gerade nicht online.')}</span>`}
        </span>
      </button>
    </div>
    <label class="check-line">
      <input type="checkbox" checked=${remember} onChange=${(e) => setRemember(e.target.checked)} />
      ${t('Auswahl merken')}
    </label>
    <p class="muted small">${t('Ändern kannst du das in den Einstellungen unter „Anrufen“.')}</p>
  <//>`
}

// Nach einem Anruf mit dem Handy: Ergebnis eintragen oder nicht
function CallLogDialog({ d }) {
  const call = d.call
  const [busy, setBusy] = useState(false)
  const target = callTarget(call)
  const card = target && target.card_id ? getCard(target.card_id) : null
  const person = call.personId ? getPerson(call.personId) : null
  const save = async (ergebnis) => {
    setBusy(true)
    const ok = await logPhoneCall(call, ergebnis)
    setBusy(false)
    if (ok) closeDialog()
  }
  return html`<${Modal} title="Anruf eintragen?" onClose=${closeDialog} cls="call-log">
    <p class="call-who">
      <strong>${(person && person.name) || call.name || call.phone}</strong>
      <span class="muted"> ${t('um {time}', { time: fmtTime(new Date(call.at).toISOString()) })}</span>
    </p>
    <p class="muted small">
      ${card ? t('Kommt als erledigter Anruf an den Deal „{title}“.', { title: card.title }) : person ? t('Kommt als erledigter Anruf an den Kontakt.') : t('Dieser Anruf lässt sich keinem Kontakt zuordnen.')}
    </p>
    <div class="call-results" role="group" aria-label=${t('Ergebnis des Anrufs')}>
      ${ANRUF_RESULTS.map(
        (r) => html`<button type="button" class=${'btn' + (r.value === 'erreicht' ? ' btn-primary' : '')} key=${r.value} disabled=${busy || !target} onClick=${() => save(r.value)}>${r.label}</button>`
      )}
    </div>
    <div class="form-actions">
      <button type="button" class="btn" onClick=${closeDialog}>${t('Nicht eintragen')}</button>
    </div>
  <//>`
}

// Richtung, Dauer oder „verpasst“ in einer Zeile
function callSummary(anruf) {
  const parts = [anruf.richtung === 'ein' ? t('Eingehend') : t('Ausgehend')]
  if (anruf.verpasst) parts.push(anruf.richtung === 'ein' ? t('verpasst') : t('nicht erreicht'))
  else if (anruf.gespraech_s) parts.push(fmtSeconds(anruf.gespraech_s))
  if (anruf.mailbox) parts.push(t('Mailbox'))
  return parts.join(', ')
}

// Kachel auf der Seite Kontakte. Nur, wenn es offene Anrufe gibt.
export function UnknownCallsTile() {
  const list = unknownCalls()
  const [open, setOpen] = useState(list.length <= 3)
  if (!list.length) return null
  const me = norm(myEmail())
  return html`<${Tile}
    title=${t('Anrufe ohne Kontakt')}
    count=${list.length}
    cls="unknown-calls"
    actions=${list.length > 3 && html`<button type="button" class="link-btn" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? t('Weniger') : t('Alle zeigen')}</button>`}
  >
    <p class="muted small">${t('Diese Nummern gehören zu keinem Kontakt. Ordne sie zu, dann steht der Anruf beim Kontakt und die Nummer wird gemerkt.')}</p>
    <ul class="call-rows">
      ${(open ? list : list.slice(0, 3)).map(
        (r) => html`<li class="call-row" key=${r.id}>
          <span class=${'call-dir' + (r.anruf && r.anruf.verpasst ? ' call-missed' : '')} aria-hidden="true"><${Icon} name=${r.richtung === 'ein' ? 'down' : 'up'} size=${16} /></span>
          <span class="call-row-main">
            <${CallButton} cls="call-number" phone=${r.nummer} name=${r.nummer} label=${t('{name} anrufen', { name: r.nummer })}>${r.nummer}<//>
            <span class="muted small">${fmtDateTime(r.start_at)}, ${callSummary(r.anruf || {})}${r.agent && norm(r.agent) !== me ? ', ' + memberName(r.agent) : ''}</span>
          </span>
          <span class="call-row-actions">
            <button type="button" class="btn btn-small" onClick=${() => openDialog({ kind: 'anruf-zuordnen', row: r })}>${t('Zuordnen')}</button>
            <button type="button" class="link-btn small" onClick=${() => ignoreUnknownCall(r)}>${t('Ausblenden')}</button>
          </span>
        </li>`
      )}
    </ul>
  <//>`
}

function AssignCallDialog({ d }) {
  const row = d.row
  const [personId, setPersonId] = useState(null)
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (!personId) return
    setBusy(true)
    const ok = await assignUnknownCall(row, personId, remember)
    setBusy(false)
    if (ok) closeDialog()
  }
  return html`<${Modal} title="Anruf zuordnen" onClose=${closeDialog}>
    <form onSubmit=${submit}>
      <p class="call-who"><strong>${row.nummer}</strong> <span class="muted">${fmtDateTime(row.start_at)}, ${callSummary(row.anruf || {})}</span></p>
      <${Field} label="Kontakt" htmlFor="call-assign-person" hint="Gibt es ihn noch nicht, tipp den Namen und leg ihn hier neu an.">
        <${EntityPicker} kind="person" inputId="call-assign-person" value=${personId} onChange=${setPersonId} placeholder=${t('Kontakt suchen oder neu anlegen')} />
      <//>
      <label class="check-line">
        <input type="checkbox" checked=${remember} onChange=${(e) => setRemember(e.target.checked)} />
        ${t('Nummer {n} beim Kontakt speichern', { n: row.nummer })}
      </label>
      <div class="form-actions">
        <button type="button" class="btn" onClick=${closeDialog}>${t('Abbrechen')}</button>
        <button type="submit" class="btn btn-primary" disabled=${!personId || busy}>${t('Zuordnen')}</button>
      </div>
    </form>
  <//>`
}

// Angaben von CloudTalk an einer Aktivität: Richtung, Dauer, Tags, Notizen, Zusammenfassung
export function CallDetails({ a }) {
  const anruf = a && a.anruf
  const [open, setOpen] = useState(false)
  if (!anruf) return null
  const notes = (anruf.notizen || []).filter(Boolean)
  const more = notes.length > 0 || !!anruf.zusammenfassung
  return html`<div class="call-details">
    <span class="muted small">
      <span class="act-source"><${Icon} name="phone" size=${12} />CloudTalk</span>
      ${' ' + callSummary(anruf)}${anruf.agent_name ? ', ' + anruf.agent_name : ''}
    </span>
    <${Labels} labels=${anruf.tags} />
    ${more && html`<button type="button" class="link-btn small" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? t('Weniger') : anruf.zusammenfassung ? t('Zusammenfassung') : t('Notizen')}</button>`}
    ${open &&
    html`<div class="call-more">
      ${anruf.zusammenfassung && html`<p class="small">${anruf.zusammenfassung}</p>`}
      ${notes.length > 0 && html`<ul class="small">${notes.map((n, i) => html`<li key=${i}>${n}</li>`)}</ul>`}
    </div>`}
  </div>`
}

// Einstellungen: wie die App wählt, und ob es ein CloudTalk-Konto gibt
export function CallTile() {
  const ct = state.cloudtalk
  const account = cloudTalkAccount()
  const mode = callMode()
  let status
  if (!ct) status = t('CloudTalk wird geprüft …')
  else if (!ct.eingerichtet) status = t('CloudTalk ist im CRM noch nicht eingerichtet. Bis dahin wählt das Handy.')
  else if (!account) status = t('Zu deiner Adresse gibt es kein CloudTalk-Konto. Ein Admin von CloudTalk kann dich dort mit derselben Adresse anlegen.')
  else status = account.online ? t('Dein CloudTalk-Konto: {name}, online.', { name: account.name }) : t('Dein CloudTalk-Konto: {name}, gerade nicht online.', { name: account.name })
  return html`<${Tile} title=${t('Anrufen')}>
    <p class="muted small">${status}</p>
    ${account &&
    html`<${Segmented}
      label="Anrufen"
      value=${mode}
      onChange=${(v) => savePrefs({ anrufen: v })}
      options=${[
        { value: 'fragen', label: 'Jedes Mal fragen' },
        { value: 'handy', label: 'Mit Handy' },
        { value: 'cloudtalk', label: 'Mit CloudTalk' },
      ]}
    />`}
    <p class="muted small">${t('Nach einem Anruf mit dem Handy fragt das CRM „Anruf eintragen?“. Anrufe über CloudTalk stehen von selbst am Kontakt oder Deal.')}</p>
    ${ct && ct.fehler && html`<div class="settings-actions"><button type="button" class="btn" onClick=${loadCloudTalk}>${t('Noch einmal prüfen')}</button></div>`}
  <//>`
}

dialogKinds.anrufen = CallChoiceDialog
dialogKinds['anruf-eintragen'] = CallLogDialog
dialogKinds['anruf-zuordnen'] = AssignCallDialog
