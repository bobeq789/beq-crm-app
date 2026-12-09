// Aufgabe (Detailansicht): öffnet sich über der aktuellen Seite, am Rechner rechts, auf dem Handy bildschirmfüllend.
// Gäste sehen eine schlanke Fassung: nur Spalte, Dringlichkeit und Fälligkeit änderbar, dazu Notizen.
import { html, useState, useEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtDateTime, fmtRelative, norm, telHref, firstName, fmtEuro } from '../lib/util.js'
import {
  getCard,
  getProject,
  getPerson,
  getOrg,
  getMeeting,
  stagesOf,
  stageOfKind,
  update,
  insert,
  remove,
  memberName,
  toast,
  isGuest,
  myActiveMailboxes,
  activeGuests,
  sharesOf,
  markCardSeen,
  isPinned,
  togglePin,
  state,
  spurFor,
  emailsOfPersons,
  myEmail,
  assignCard,
  activitiesOfCard,
  answerFor,
  activeMembers,
  saveCardPatch,
  getStage,
  dealOf,
  notesFor,
  meetingsOfCard,
  showsTimeSection,
} from '../store.js'
import { closeCard, setLeaveGuard } from '../router.js'
import { CardMeetings, cardHasMeetings } from './meetingdeals.js'
import { CardTime } from './zeiten.js'
import { draftFromCard, cardDraftPatch, isDraftDirty, rebaseDraft } from '../lib/draft.js'
import { Field, MultiSelect, PrioBadge, PriorityPicker, ProjectSelect, EntityPicker, Notes, Dot, LinkText, brandSafe, LabelPicker, Labels, useOverlay, Modal, CallButton } from './common.js'
import { History } from './history.js'
import { CardMails, showsMailSection, cardMails } from './cardmails.js'
import { CardFiles } from './files.js'
import { CardOffers, showsOfferSection } from './angebote.js'
import { CardDeal } from './deal.js'
import { openShare } from './share.js'
import { ActivitySection } from './activities.js'
import { openReply, openNewMail } from './postfach.js'
import { wroteWhen } from './overview.js'
import { t, isEnglish, stageLabel } from '../i18n.js'

// Betreff, Titel und ähnliche Daten in Anführungszeichen der gewählten Sprache
const quoted = (s) => (isEnglish() ? `“${s}”` : `„${s}“`)

// Teilen mit Gästen: antippen teilt, noch einmal antippen nimmt es zurück
function ShareRow({ card }) {
  const guests = activeGuests()
  if (!guests.length) return null
  const shares = sharesOf(card.id)
  const toggle = (g) => {
    const existing = shares.find((s) => norm(s.email) === norm(g.email))
    if (existing) remove('card_shares', existing.id)
    else insert('card_shares', { card_id: card.id, email: g.email })
  }
  return html`<div class="share-row">
    <div class="share-label"><${Icon} name="share" size=${16} /> ${t('Teilen mit')}</div>
    <div class="chips">
      ${guests.map((g) => {
        const on = shares.some((s) => norm(s.email) === norm(g.email))
        return html`<button type="button" class=${'chip-btn' + (on ? ' active' : '')} aria-pressed=${on} onClick=${() => toggle(g)}>
          ${on && html`<${Icon} name="check" size=${14} />`} ${g.name}
        </button>`
      })}
    </div>
    <p class="muted small">
      ${shares.length
        ? t('Geteilt: Der Gast sieht diesen Deal mit Kontakt, Firma und Notizen. Notizen mit „Nur intern“, Mails, Meetings und andere Deals bleiben verborgen.')
        : t('Nur das Team sieht diesen Deal.')}
    </p>
  </div>`
}

// Zuständig als Klappliste (Wunsch vom 24.11.2026, vorher Knöpfe): „Niemand“, „Ich“, dann das
// Team, dann Gäste. Gäste sehen nur „Niemand“, „Ich“ und das Team (sie dürfen keinem anderen Gast
// zuweisen). Mit onChange schreibt die Auswahl in den Entwurf (Deal-Fenster, App Version 63), ohne
// speichert sie sofort (Gast-Ansicht).
function AssigneePicker({ card, id = 'card-assignee', value: draftValue, onChange: onDraft }) {
  const me = norm(myEmail())
  const current = norm((draftValue !== undefined ? draftValue : card.assignee) || '')
  const guestMode = isGuest()
  const byName = (a, b) => a.name.localeCompare(b.name, 'de')
  const others = state.db.team_members.filter((m) => m.active && norm(m.email) !== me)
  const team = others.filter((m) => m.role !== 'gast').sort(byName)
  const guests = guestMode ? [] : others.filter((m) => m.role === 'gast').sort(byName)
  // Zuständig ist jemand, der nicht mehr aktiv ist: trotzdem anzeigen
  const missing = current && current !== me && !others.some((m) => norm(m.email) === current)
  const value = !current ? '' : current === me ? me : current
  const onChange = (e) => {
    const v = e.target.value
    if (norm(v) === current) return
    if (onDraft) onDraft(v || null)
    else assignCard(card, v || null)
  }
  return html`<select id=${id} class="assignee-select" value=${value} onChange=${onChange}>
    <option value="">${t('Niemand')}</option>
    <option value=${me}>${t('Ich')}</option>
    ${team.map((m) => html`<option value=${norm(m.email)}>${m.name}</option>`)}
    ${guests.length > 0 && html`<optgroup label=${t('Gäste')}>${guests.map((m) => html`<option value=${norm(m.email)}>${m.name}</option>`)}</optgroup>`}
    ${missing && html`<option value=${current}>${memberName(current)}</option>`}
  </select>`
}

// Weitere Zuständige (36_meine_pipeline.sql): nur Teammitglieder, nie Gäste, nie die Hauptperson.
// Ein Tipp schaltet um, im Entwurf des Deal-Fensters (gespeichert wird mit „Speichern“).
const MAX_CO = 10
function CoAssigneePicker({ value, main: mainEmail, onChange }) {
  const me = norm(myEmail())
  const main = norm(mainEmail || '')
  const list = (value || []).map(norm)
  const options = activeMembers().filter((m) => norm(m.email) !== main)
  // Wer nicht mehr aktiv ist, bleibt sichtbar, bis jemand ihn austrägt
  list.filter((e) => !options.some((m) => norm(m.email) === e)).forEach((e) => options.push({ email: e, name: memberName(e) }))
  if (!options.length) return null
  const toggle = (e, on) => {
    if (!on && list.length >= MAX_CO) return toast(t('Höchstens {n} weitere Zuständige je Deal.', { n: MAX_CO }), { error: true })
    onChange(on ? list.filter((x) => x !== e) : [...list, e])
  }
  return html`<${Field} label="Weitere zuständig" htmlFor="card-co-assignees">
    <${MultiSelect}
      id="card-co-assignees"
      label="Weitere zuständig"
      empty="Niemand weiter"
      options=${options.map((m) => ({ value: norm(m.email), label: norm(m.email) === me ? t('Ich') : m.name }))}
      value=${list}
      onToggle=${(e, on) => toggle(e, on)}
    />
  <//>`
}

function ContactActions({ person, cardId }) {
  if (!person) return null
  const phones = (person.phones || []).filter((x) => telHref(x)).slice(0, 2)
  const email = (person.emails || [])[0]
  if (!phones.length && !email) return null
  const canSend = !isGuest() && myActiveMailboxes().length > 0
  return html`<div class="contact-actions">
    ${phones.map(
      (ph) => html`<${CallButton} cls="btn btn-small" phone=${ph} key=${ph} name=${person.name} personId=${person.id} cardId=${cardId} label=${t('{name} anrufen', { name: person.name }) + (phones.length > 1 ? ', ' + ph : '')}>
        <${Icon} name="phone" size=${16} /> ${phones.length > 1 ? ph : t('Anrufen')}
      <//>`
    )}
    ${email &&
    (canSend
      ? html`<button type="button" class="btn btn-small" onClick=${() => openNewMail(email)}><${Icon} name="mail" size=${16} /> ${t('Mail schreiben')}</button>`
      : html`<a class="btn btn-small" href=${'mailto:' + email}><${Icon} name="mail" size=${16} /> ${t('Mail schreiben')}</a>`)}
  </div>`
}

// Aktionsleiste unten am Handy (neues Design vom 06.12.2026, Stufe 4): Anrufen und Mail an den
// gespeicherten Kontakt, Notiz springt zum Notizfeld. Am Rechner ausgeblendet (styles.css).
function MobileDealBar({ card }) {
  const person = getPerson(card.person_id)
  const phone = person && (person.phones || []).find((x) => telHref(x))
  const email = person && (person.emails || [])[0]
  const canSend = myActiveMailboxes().length > 0
  const toNotes = () => {
    const sec = document.getElementById('deal-sec-notes')
    if (!sec) return
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const field = sec.querySelector('textarea')
    if (field) setTimeout(() => field.focus({ preventScroll: true }), 350)
  }
  return html`<div class="deal-mobile-bar" role="toolbar" aria-label=${t('Schnellaktionen')}>
    ${phone
      ? html`<${CallButton} cls="deal-bar-btn" phone=${phone} name=${person.name} personId=${person.id} cardId=${card.id} label=${t('{name} anrufen', { name: person.name })}>
          <${Icon} name="phone" size=${20} /><span>${t('Anrufen')}</span>
        <//>`
      : html`<button type="button" class="deal-bar-btn" disabled title=${t('Keine Telefonnummer am Kontakt')}><${Icon} name="phone" size=${20} /><span>${t('Anrufen')}</span></button>`}
    ${email && canSend
      ? html`<button type="button" class="deal-bar-btn" onClick=${() => openNewMail(email)}><${Icon} name="mail" size=${20} /><span>${t('Mail')}</span></button>`
      : email
        ? html`<a class="deal-bar-btn" href=${'mailto:' + email}><${Icon} name="mail" size=${20} /><span>${t('Mail')}</span></a>`
        : html`<button type="button" class="deal-bar-btn" disabled title=${t('Keine E-Mail-Adresse am Kontakt')}><${Icon} name="mail" size=${20} /><span>${t('Mail')}</span></button>`}
    <button type="button" class="deal-bar-btn" onClick=${toNotes}><${Icon} name="note" size=${20} /><span>${t('Notiz')}</span></button>
  </div>`
}

// save: { dirty, saving, onSave } nur im Deal-Fenster für das Team (App Version 63), Gäste speichern
// weiter jedes Feld sofort
function PanelFrame({ card, project, save, children }) {
  const stage = card ? getStage(card.stage_id) : null
  return html`<div class="backdrop" onClick=${closeCard}>
    <aside class="panel" role="dialog" aria-modal="true" aria-label=${t('Deal') + ' ' + (card ? card.title : '')} onClick=${(e) => e.stopPropagation()}>
      <div class="panel-head">
        <div class="panel-head-main">
          <div class="panel-crumb">
            ${project && html`<${Dot} color=${project.color} />`}
            <span class="panel-crumb-project">${project ? brandSafe(project.name) : t('Deal')}</span>
            ${stage && html`<span class="panel-crumb-sep" aria-hidden="true">/</span><span class="panel-crumb-stage">${stageLabel(stage.name)}</span>`}
          </div>
          ${save && save.dirty && html`<span class="unsaved-hint" role="status">${t('Nicht gespeichert')}</span>`}
        </div>
        <div class="panel-head-actions">
          ${card && html`<button type="button" class="btn btn-small share-btn" title=${t('Deal an Kollegen schicken oder Link kopieren')} aria-label=${t('Teilen')} onClick=${() => openShare(card.id)}>
            <${Icon} name="send" size=${16} /> <span class="share-btn-label">${t('Teilen')}</span>
          </button>`}
          ${card && !isGuest() && html`<${PinButton} card=${card} />`}
          ${save && html`<${SaveButton} ...${save} />`}
          <button type="button" class="icon-btn" aria-label=${t('Schließen')} title=${t('Schließen ohne zu speichern')} onClick=${closeCard}><${Icon} name="x" /></button>
        </div>
      </div>
      <div class="panel-body">${children}</div>
    </aside>
  </div>`
}

// Speichern (Wunsch vom 02.12.2026): ohne Änderung ruhig und gesperrt, mit Änderung grün mit dem
// Hinweis „Nicht gespeichert“ unter der Überschrift (PanelFrame). Speichert und schließt das Fenster.
// Am Handy nur das Symbol.
function SaveButton({ dirty, saving, onSave }) {
  return html`<button
      type="button"
      class=${'btn btn-small save-btn' + (dirty ? ' btn-primary' : '')}
      disabled=${!dirty || saving}
      aria-label=${t('Speichern')}
      title=${t('Speichern und schließen (Strg+S)')}
      onClick=${onSave}
    >
      <${Icon} name="save" size=${16} /> <span class="save-btn-label">${t('Speichern')}</span>
    </button>`
}

// Rückfrage beim Schließen mit ungespeicherten Änderungen. Escape, X und Klick daneben heißen
// „Weiter bearbeiten“.
function LeaveDialog({ saving, onSave, onDiscard, onStay }) {
  return html`<${Modal}
    title="Änderungen speichern?"
    cls="leave-dialog"
    onClose=${onStay}
    footer=${html`<button type="button" class="btn" onClick=${onStay}>${t('Weiter bearbeiten')}</button>
      <button type="button" class="btn leave-discard" onClick=${onDiscard}>${t('Verwerfen')}</button>
      <button type="button" class="btn btn-primary leave-save" disabled=${saving} onClick=${onSave}>${t('Speichern')}</button>`}
  >
    <p>${t('Du hast an diesem Deal etwas geändert, das noch nicht gespeichert ist.')}</p>
  <//>`
}

// Anheften (47_angeheftet.sql): nur für mich, oben in meinen Pipelines und unter „Team“, wenn es
// Neues gibt. Gäste nie.
function PinButton({ card }) {
  const on = isPinned(card.id)
  return html`<button
    type="button"
    class=${'btn btn-small pin-btn' + (on ? ' on' : '')}
    aria-pressed=${on}
    aria-label=${on ? t('Angeheftet') : t('Anheften')}
    title=${on ? t('Lösen') : t('Oben in deinen Pipelines anheften')}
    onClick=${() => togglePin(card.id)}
  >
    <${Icon} name="pin" size=${16} /> <span class="pin-btn-label">${on ? t('Angeheftet') : t('Anheften')}</span>
  </button>`
}

// „Antwort da“ (Nachtrag Follow-up): ein Kontakt hat geschrieben, seit die Aufgabe zuletzt
// geändert wurde. „Antworten“ öffnet die Antwort auf genau diese Mail. Die Mail liegt immer in
// einem eigenen Postfach (Frage 14), also kann man auch daraus antworten.
function AnswerNotice({ card }) {
  const a = answerFor(card.id)
  if (!a) return null
  const mail = state.db.emails.find((m) => m.id === a.email_id)
  const who = a.from_name || (getPerson(card.person_id) || {}).name || a.from_email
  return html`<div class="answer-notice" role="status">
    <${Icon} name="mail" size=${18} />
    <div class="answer-notice-text"><strong>${t('Antwort da:')}</strong> ${who} ${wroteWhen(a.sent_at)}${a.subject ? ': ' + quoted(a.subject) : ''}</div>
    ${mail && html`<button type="button" class="btn btn-small btn-primary" onClick=${() => openReply(mail)}><${Icon} name="reply" size=${16} /> ${t('Antworten')}</button>`}
  </div>`
}

// Mail-Verfolgung (27_mail_spur.sql): die letzte eigene verfolgte Mail an den Kontakt der
// Aufgabe (ohne Kontakt: an die Kontakte der Firma). Nur für den Absender, wie in der Mail.
function TrackedMailNotice({ card }) {
  const ids = card.person_id ? [card.person_id] : card.org_id ? state.db.persons.filter((p) => p.org_id === card.org_id).map((p) => p.id) : []
  if (!ids.length) return null
  const mail = emailsOfPersons(ids).find((m) => spurFor(m))
  if (!mail) return null
  const s = spurFor(mail)
  const last = fmtDateTime(s.zuletzt_geoeffnet)
  const opened =
    s.geoeffnet > 0
      ? s.geoeffnet === 1
        ? t('geöffnet einmal, zuletzt {date}', { date: last })
        : t('geöffnet {n}×, zuletzt {date}', { n: s.geoeffnet, date: last })
      : t('noch nicht geöffnet')
  const clicked = s.geklickt > 0 ? t(', Link angeklickt {date}', { date: fmtDateTime(s.zuletzt_geklickt) }) : ''
  return html`<div class="spur-notice" role="status">
    <${Icon} name="eye" size=${18} />
    <div class="spur-notice-text">${t('Deine Mail {subject} vom {date}: {status}.', { subject: quoted(mail.subject || t('ohne Betreff')), date: fmtDate(mail.sent_at), status: opened + clicked })}</div>
  </div>`
}

// Spalte als Klappliste (Wunsch vom 24.11.2026, vorher Knöpfe). Mit onChange in den Entwurf,
// sonst sofort gespeichert (Gast-Ansicht).
function StagePicker({ card, projectId, value, onChange }) {
  const stages = stagesOf(projectId || card.project_id)
  const current = value !== undefined ? value : card.stage_id
  const change = onChange || ((v) => v !== card.stage_id && update('cards', card.id, { stage_id: v }))
  return html`<${Field} label="Spalte" htmlFor="card-stage">
    <select id="card-stage" value=${current} onChange=${(e) => e.target.value !== current && change(e.target.value)}>
      ${stages.map((s) => html`<option value=${s.id}>${stageLabel(s.name)}</option>`)}
    </select>
  <//>`
}

function DueField({ card, value, onChange }) {
  const current = value !== undefined ? value : card.due_date
  const change = onChange || ((v) => update('cards', card.id, { due_date: v }))
  return html`<${Field} label="Fällig am" htmlFor="card-due">
    <div class="with-clear">
      <input id="card-due" type="date" value=${current || ''} onChange=${(e) => change(e.target.value || null)} />
      ${current &&
      html`<button type="button" class="icon-btn small" aria-label=${t('Fälligkeit entfernen')} onClick=${() => change(null)}>
        <${Icon} name="x" size=${16} />
      </button>`}
    </div>
  <//>`
}

// Gast: nur ansehen, Spalte, Dringlichkeit, Fälligkeit, Notizen
function GuestCard({ card }) {
  const project = getProject(card.project_id)
  const person = getPerson(card.person_id)
  const org = getOrg(card.org_id)
  return html`<${PanelFrame} card=${card} project=${project}>
    <h2 class="panel-title">${card.title}</h2>
    ${card.description && html`<div class="prose"><${LinkText} text=${card.description} /></div>`}
    <dl class="card-facts">
      ${person && html`<dt>${t('Kontakt')}</dt><dd>${person.name}<${ContactActions} person=${person} cardId=${card.id} /></dd>`}
      ${org && html`<dt>${t('Firma')}</dt><dd>${org.name}</dd>`}
      ${(card.labels || []).length > 0 && html`<dt>${t('Labels')}</dt><dd><${Labels} labels=${card.labels} /></dd>`}
    </dl>
    <${StagePicker} card=${card} />
    <${Field} label="Zuständig" htmlFor="card-assignee"><${AssigneePicker} card=${card} /><//>
    <div class="field-grid">
      <${DueField} card=${card} />
      <${Field} label="Dringlichkeit"><${PriorityPicker} value=${card.priority} onChange=${(v) => update('cards', card.id, { priority: v })} /><//>
    </div>
    <${ActivitySection} list=${activitiesOfCard(card.id)} here="card" target=${{ card_id: card.id }} card=${card} />
    <${CardFiles} card=${card} />
    <${History} card=${card} />
    <h3 class="section-title">${t('Notizen')}</h3>
    <${Notes} field="card_id" id=${card.id} />
  <//>`
}

export function CardPanel({ id }) {
  const card = getCard(id)
  // Entwurf (Wunsch vom 02.12.2026, App Version 63): Titel, Beschreibung und der Abschnitt
  // „Überblick“ werden erst mit „Speichern“ geschrieben. base ist der gespeicherte Stand, auf dem
  // der Entwurf beruht. Ändern andere den Deal, übernehmen unveränderte Felder den neuen Stand.
  const [draftState, setDraft] = useState(() => draftFromCard(card))
  const base = useRef(draftFromCard(card))
  const lastCard = useRef(card)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(null)
  const dirtyRef = useRef(false)
  const guest = isGuest()

  let draft = draftState
  if (card && card !== lastCard.current && !saving.current) {
    // Neuer Stand aus dem Store (eigene Änderungen an anderer Stelle, Realtime, Demo-Tab)
    lastCard.current = card
    const next = rebaseDraft(base.current, draftState, card)
    base.current = draftFromCard(card)
    if (JSON.stringify(next) !== JSON.stringify(draftState)) {
      draft = next
      setDraft(next)
    }
  }
  const dirty = !!card && !guest && isDraftDirty(card, draft)
  dirtyRef.current = dirty

  useEffect(() => {
    // Öffnen setzt „gesehen“, damit die Marke „Neu“ verschwindet
    markCardSeen(id)
  }, [id])

  // Escape schließt nur das oberste Fenster (B14), zum Beispiel die Aufgabe über dem Archiv
  useOverlay(closeCard)

  // Speichern: ein einziger Patch. Bei Fehler bleibt der Entwurf stehen (update() meldet den Fehler).
  // extra kommt dazu, zum Beispiel { archived } aus „Archivieren“ (das Fenster bleibt dabei offen).
  const save = async (extra = null) => {
    const current = getCard(id)
    if (!current || saving.current) return false
    const { patch, error } = cardDraftPatch(current, draft)
    if (error === 'title') {
      toast(t('Bitte einen Titel eintragen.'), { error: true })
      return false
    }
    const all = { ...patch, ...(extra || {}) }
    if (!Object.keys(all).length) return true
    const sent = draft
    saving.current = true
    setBusy(true)
    const ok = await saveCardPatch(current, all)
    saving.current = false
    setBusy(false)
    const fresh = getCard(id)
    lastCard.current = fresh
    base.current = draftFromCard(fresh)
    if (ok) {
      // Was während des Speicherns weiter getippt wurde, bleibt Entwurf
      setDraft((d) => (d === sent ? draftFromCard(fresh) : rebaseDraft(sent, d, fresh)))
      if (Object.keys(patch).length) toast(t('Gespeichert.'))
      return true
    }
    return false
  }
  // „Speichern“ und Strg+S speichern und schließen (Entscheidung vom 02.12.2026). Bei einem Fehler
  // bleibt das Fenster mit dem Entwurf offen.
  const saveAndClose = async () => {
    if (!dirtyRef.current) return
    if (await save()) {
      dirtyRef.current = false
      closeCard()
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  const closeRef = useRef(saveAndClose)
  closeRef.current = saveAndClose
  const askRef = useRef(null)
  askRef.current = asking

  // Wache für Schließen, anderen Deal und Adresswechsel (router.js)
  useEffect(() => {
    if (guest) return undefined
    return setLeaveGuard({ id, dirty: () => dirtyRef.current, ask: (go) => setAsking({ go }) })
  }, [id, guest])

  // Strg+S oder Cmd+S speichert, solange das Fenster offen ist. Tab schließen fragt der Browser.
  useEffect(() => {
    if (guest) return undefined
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 's') {
        e.preventDefault()
        if (askRef.current) leaveSave()
        else closeRef.current()
      }
    }
    const onUnload = (e) => {
      if (!dirtyRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [guest])

  const leaveSave = async () => {
    const pending = askRef.current
    if (!pending) return
    if (await saveRef.current()) {
      dirtyRef.current = false
      setAsking(null)
      pending.go()
    }
  }
  const leaveDiscard = () => {
    const pending = asking
    dirtyRef.current = false
    setDraft(base.current)
    setAsking(null)
    if (pending) pending.go()
  }

  if (!card) {
    return html`<${PanelFrame} card=${null} project=${null}><p class="empty">${t('Diesen Deal gibt es nicht mehr.')}</p><//>`
  }
  if (guest) return html`<${GuestCard} card=${card} />`

  const project = getProject(card.project_id)
  const meeting = getMeeting(card.meeting_id)
  const edit = (patch) => setDraft((d) => ({ ...d, ...patch }))

  // Pipeline wechseln: Spalte gleicher Art in der neuen Pipeline
  const changeProject = (projectId) => {
    if (!projectId || projectId === draft.project_id) return
    const oldStage = stagesOf(draft.project_id).find((s) => s.id === draft.stage_id)
    const target = stageOfKind(projectId, oldStage ? oldStage.kind : 'todo')
    edit({ project_id: projectId, stage_id: target ? target.id : null })
  }

  // Kontakt wählen: Firma des Kontakts übernehmen, wenn noch keine gesetzt ist
  const changePerson = (personId) => {
    const patch = { person_id: personId || null }
    const person = getPerson(personId)
    if (person && person.org_id && !draft.org_id) patch.org_id = person.org_id
    edit(patch)
  }

  const saveProps = { dirty, saving: busy, onSave: saveAndClose }

  const deal = dealOf(card.id)
  const draftStage = getStage(draft.stage_id)
  const noteCount = notesFor('card_id', card.id).length
  const openActs = activitiesOfCard(card.id).filter((a) => !a.erledigt_at).length
  const showMeetings = cardHasMeetings(card)
  const meetingCount = showMeetings ? meetingsOfCard(card).length : 0
  // Zeiterfassung (71_zeiten.sql): in internen Pipelines und wo schon Zeiten stehen
  const showTime = showsTimeSection(card)
  // Mails mit dem Kontakt (78_mail_eingang.sql), ohne Kontakt nur in Sales-Pipelines als Hinweis
  const showMails = showsMailSection(card, project)
  const mailCount = card.person_id ? cardMails(card).length : 0
  // Angebote (81_angebote.sql), nur wenn es welche gibt
  const showOffers = showsOfferSection(card)
  // Sprungleiste (neues Design vom 06.12.2026): alle Abschnitte bleiben untereinander, ein Klick
  // scrollt im Fenster dorthin
  const jumps = [
    { id: 'deal-sec-overview', label: t('Überblick') },
    { id: 'deal-sec-value', label: t('Wert und Status') },
    { id: 'deal-sec-acts', label: t('Aktivitäten'), n: openActs },
    ...(showTime ? [{ id: 'deal-sec-time', label: t('Zeit') }] : []),
    { id: 'deal-sec-notes', label: t('Notizen'), n: noteCount },
    // Meetings am Deal (69_meeting_deals.sql), nur wenn es welche gibt oder welche passen
    ...(showMeetings ? [{ id: 'deal-sec-meetings', label: t('Meetings'), n: meetingCount }] : []),
    ...(showMails ? [{ id: 'deal-sec-mails', label: t('Mails'), n: mailCount }] : []),
    ...(showOffers ? [{ id: 'deal-sec-offers', label: t('Angebote') }] : []),
    { id: 'deal-sec-files', label: t('Dateien') },
    { id: 'deal-sec-history', label: t('Verlauf') },
  ]
  const jump = (id) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return html`<${PanelFrame} card=${card} project=${project} save=${saveProps}>
    <div class="kicker deal-kicker">${t('Deal')}</div>
    <textarea
      class="title-input"
      rows="2"
      value=${draft.title}
      aria-label=${t('Titel')}
      onInput=${(e) => edit({ title: e.target.value })}
      onKeyDown=${(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.target.blur()
        }
      }}
    ></textarea>
    <div class="deal-chips">
      ${draftStage && html`<span class="badge deal-chip-stage"><span class="qdot qdot-${draftStage.kind === 'done' ? 'green' : 'navy'}" aria-hidden="true"></span>${stageLabel(draftStage.name)}</span>`}
      <${PrioBadge} priority=${draft.priority} />
      ${deal &&
      html`<span class=${'badge deal-chip-value' + (deal.status === 'gewonnen' ? ' is-won' : deal.status === 'verloren' ? ' is-lost' : '')}>
        <span class=${'qdot qdot-' + (deal.status === 'verloren' ? 'grey' : 'green')} aria-hidden="true"></span>
        ${deal.status === 'gewonnen'
          ? t('{v} gewonnen', { v: fmtEuro(deal.value_cents) })
          : deal.status === 'verloren'
            ? t('{v} verloren', { v: fmtEuro(deal.value_cents) })
            : t('{v} offen', { v: fmtEuro(deal.value_cents) })}
      </span>`}
    </div>
    <nav class="deal-jump" aria-label=${t('Abschnitte')}>
      ${jumps.map(
        (j) => html`<button type="button" key=${j.id} onClick=${() => jump(j.id)}>${j.label}${j.n ? html` <span class="deal-jump-n">${j.n}</span>` : ''}</button>`
      )}
    </nav>
    <${AnswerNotice} card=${card} />
    <${TrackedMailNotice} card=${card} />
    ${card.archived &&
    html`<p class="notice">
      ${t('Dieser Deal liegt im Archiv. Du findest ihn auf dem Board unter „Erledigt“ über den Link „Archiv“. „Aus dem Archiv holen“ unten holt sie zurück.')}
    </p>`}

    ${/* Abschnitte (Wunsch vom 24.11.2026): Überblick, Wert und Status, Aktivitäten, dann Beschreibung,
      Notizen, Dateien und Verlauf. Jeder Abschnitt als Fläche mit Überschrift. */ ''}
    <section class="deal-section deal-props" id="deal-sec-overview" aria-labelledby="deal-sec-overview-t">
      <h3 class="deal-section-title" id="deal-sec-overview-t">${t('Überblick')}</h3>
      <div class="field-grid">
        <${StagePicker} card=${card} projectId=${draft.project_id} value=${draft.stage_id} onChange=${(v) => edit({ stage_id: v })} />
        <${Field} label="Pipeline" htmlFor="card-project">
          <${ProjectSelect} id="card-project" value=${draft.project_id} onChange=${changeProject} />
        <//>
        <${Field} label="Zuständig" htmlFor="card-assignee">
          <${AssigneePicker} card=${card} value=${draft.assignee} onChange=${(v) => edit({ assignee: v })} />
        <//>
        <${CoAssigneePicker} value=${draft.mitzustaendig} main=${draft.assignee} onChange=${(v) => edit({ mitzustaendig: v })} />
        <${DueField} card=${card} value=${draft.due_date} onChange=${(v) => edit({ due_date: v })} />
        <${Field} label="Dringlichkeit">
          <${PriorityPicker} value=${draft.priority} onChange=${(v) => edit({ priority: v })} />
        <//>
      </div>
      ${card.vergeben_von && norm(card.vergeben_von) !== norm(card.assignee || '') &&
      html`<p class="muted small handed-by">${norm(card.vergeben_von) === norm(myEmail()) ? t('Vergeben von dir') : t('Vergeben von {name}', { name: memberName(card.vergeben_von) })}</p>`}
      <div class="field-grid">
        <${Field} label="Kontakt" htmlFor="card-person">
          <${EntityPicker} kind="person" inputId="card-person" value=${draft.person_id} onChange=${changePerson} placeholder="Kontakt suchen oder neu anlegen" />
          <${ContactActions} person=${getPerson(draft.person_id)} cardId=${card.id} />
        <//>
        <${Field} label="Firma" htmlFor="card-org">
          <${EntityPicker} kind="org" inputId="card-org" value=${draft.org_id} onChange=${(v) => edit({ org_id: v || null })} placeholder="Firma suchen oder neu anlegen" />
        <//>
      </div>
      <${Field} label="Labels">
        <${LabelPicker} value=${draft.labels} inputId="card-label" onChange=${(labels) => edit({ labels: labels || [] })} />
      <//>
      <${ShareRow} card=${card} />
    </section>

    <section class="deal-section deal-section-sales" id="deal-sec-value">
      <${CardDeal} card=${card} />
    </section>

    <section class="deal-section" id="deal-sec-acts">
      <${ActivitySection} list=${activitiesOfCard(card.id)} here="card" target=${{ card_id: card.id }} card=${card} />
    </section>

    ${showTime &&
    html`<section class="deal-section" id="deal-sec-time" aria-labelledby="deal-sec-time-t">
      <${CardTime} card=${card} />
    </section>`}

    <section class="deal-section" aria-labelledby="deal-sec-desc">
      <h3 class="deal-section-title" id="deal-sec-desc">${t('Beschreibung')}</h3>
      <textarea
        id="card-desc"
        rows="4"
        aria-labelledby="deal-sec-desc"
        value=${draft.description}
        placeholder=${t('Details, Links, nächste Schritte')}
        onInput=${(e) => edit({ description: e.target.value })}
      ></textarea>
      ${meeting &&
      html`<p class="meeting-origin">
        <${Icon} name="meetings" size=${16} /> ${t('Aus dem Meeting')} <a href=${'#/meetings/' + meeting.id}>${quoted(meeting.title)}</a> ${t('vom {date}', { date: fmtDate(meeting.held_at) })}
      </p>`}
    </section>

    <section class="deal-section" id="deal-sec-notes" aria-labelledby="deal-sec-notes-t">
      <h3 class="deal-section-title" id="deal-sec-notes-t">${t('Notizen')}</h3>
      <${Notes} field="card_id" id=${card.id} />
    </section>

    ${showMeetings &&
    html`<section class="deal-section" id="deal-sec-meetings" aria-labelledby="deal-sec-meetings-t">
      <${CardMeetings} card=${card} />
    </section>`}

    ${showMails &&
    html`<section class="deal-section" id="deal-sec-mails" aria-labelledby="deal-sec-mails-t">
      <${CardMails} card=${card} />
    </section>`}

    ${showOffers &&
    html`<section class="deal-section" id="deal-sec-offers" aria-labelledby="deal-sec-offers-t">
      <${CardOffers} card=${card} />
    </section>`}

    <section class="deal-section" id="deal-sec-files">
      <${CardFiles} card=${card} />
    </section>

    <section class="deal-section" id="deal-sec-history">
      <${History} card=${card} />
    </section>

    <div class="panel-foot">
      <span class="muted small">${t('Angelegt von {name} {when}', { name: memberName(card.created_by) || t('unbekannt'), when: fmtRelative(card.created_at) })}</span>
      <div class="panel-actions">
        ${/* Deals nur archivieren, nie löschen (44_deals_nur_archivieren.sql, Wunsch vom 25.11.2026) */ ''}
        <button type="button" class="btn" onClick=${() => save({ archived: !card.archived })}>
          <${Icon} name="archive" size=${16} /> ${card.archived ? t('Aus dem Archiv holen') : t('Archivieren')}
        </button>
      </div>
    </div>
    <${MobileDealBar} card=${card} />
  <//>
  ${asking && html`<${LeaveDialog} saving=${busy} onSave=${leaveSave} onDiscard=${leaveDiscard} onStay=${() => setAsking(null)} />`}`
}
