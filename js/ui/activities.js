// Aktivitäten (Gesamtprompt Fassung 6, Nachtrag vom 08.11.2026, B4 und B7): geplante Schritte mit
// Datum an Aufgabe, Kontakt und Firma. Ein Bereich im Fenster der Aufgabe und eine Kachel auf der
// Kontakt- und Firmenseite. Kontakt und Firma zeigen auch die Aktivitäten ihrer Aufgaben, die
// Firma zusätzlich die ihrer Kontakte, jeweils mit Link.
// Abhaken fragt „Erledigt. Nächsten Schritt planen?“. Gelöscht wird selten (nur eigene oder als
// Admin), Erledigtes bleibt aufklappbar mit „Wieder öffnen“.
import { html, useState, useRef, useLayoutEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { todayStr, addDays, fmtDate, norm, firstName } from '../lib/util.js'
import {
  ACTIVITY_KINDS,
  activityKind,
  activityText,
  activitySort,
  createActivity,
  update,
  completeActivity,
  reopenActivity,
  deleteActivity,
  canDeleteActivity,
  followUpIn,
  getCard,
  getPerson,
  getOrg,
  activeMembers,
  memberName,
  memberShort,
  activityHolder,
  activityPeople,
  myEmail,
  isGuest,
  activityAreaFor,
  resultsFor,
  activityResult,
  setActivityResult,
  openDialog,
  canInviteFromDeal,
  cardGuestSuggestion,
} from '../store.js'
import { openCard } from '../router.js'
import { Tile, activityWhen } from './common.js'
import { CallDetails } from './calls.js'
import { t } from '../i18n.js'

// Termin mit Einladung am Deal (79_termin_am_deal.sql): öffnet „Neuer Termin“ mit dem Kontakt als
// Gast. Der Termin kommt in den Kalender und als Aktivität „Termin“ an den Deal.
export function inviteFromDeal(card, extra = {}) {
  if (!card) return
  openDialog({ kind: 'new-event', card: card.id, title: card.title, guests: cardGuestSuggestion(card), ...extra })
}

const QUICK = [
  ['Heute', 0],
  ['Morgen', 1],
  ['In 3 Tagen', 3],
  ['In 1 Woche', 7],
  ['In 2 Wochen', 14],
]

// Bereich (36_meine_pipeline.sql): „Sales“ an Kontakt, Firma oder Aufgabe mit Deal, sonst „intern“.
// Vorgeschlagen, änderbar, danach fest an der Aktivität.
export const AREAS = [
  { value: 'intern', label: 'Intern' },
  { value: 'sales', label: 'Sales' },
]

// Formular zum Anlegen und Ändern. Enter legt an, Escape schließt nur das Formular.
// target: woran die Aktivität hängt (für den Vorschlag „intern“ oder „Sales“)
export function ActivityForm({ initial, target = {}, onSave, onCancel, onDelete }) {
  const [art, setArt] = useState(initial.art || 'wiedervorlage')
  const [bereich, setBereich] = useState(initial.bereich || activityAreaFor({ ...target, ...initial }))
  const [zustaendig, setZustaendig] = useState(initial.zustaendig || '')
  const onCard = !!(initial.card_id || target.card_id)
  const [faellig, setFaellig] = useState(initial.faellig || addDays(todayStr(), 1))
  const [uhrzeit, setUhrzeit] = useState(initial.uhrzeit ? String(initial.uhrzeit).slice(0, 5) : '')
  const [titel, setTitel] = useState(initial.titel || '')
  const textRef = useRef()
  // Das Formular erscheint erst nach einem Klick, „autofocus“ greift dort nicht
  useLayoutEffect(() => {
    if (textRef.current) textRef.current.focus()
  }, [])

  const submit = (e) => {
    e.preventDefault()
    if (!faellig) return
    const fields = { art, faellig, uhrzeit: uhrzeit || null, titel: titel.trim() || null, bereich }
    if (!isGuest()) fields.zustaendig = zustaendig || null
    onSave(fields)
  }
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
  }
  return html`<form class="act-form" onSubmit=${submit} onKeyDown=${onKeyDown}>
    <div class="act-kinds chips" role="group" aria-label=${t('Art')}>
      ${ACTIVITY_KINDS.map(
        (k) => html`<button type="button" class=${'chip-btn small' + (k.value === art ? ' active' : '')} aria-pressed=${k.value === art} onClick=${() => setArt(k.value)}>
          <${Icon} name=${k.icon} size=${14} /> ${t(k.label)}
        </button>`
      )}
    </div>
    <div class="act-quick chips" role="group" aria-label=${t('Wann')}>
      ${QUICK.map(([label, n]) => {
        const d = addDays(todayStr(), n)
        return html`<button type="button" class=${'chip-btn small' + (d === faellig ? ' active' : '')} aria-pressed=${d === faellig} onClick=${() => setFaellig(d)}>${t(label)}</button>`
      })}
    </div>
    <div class="act-when">
      <input type="date" value=${faellig} required aria-label=${t('Datum')} onInput=${(e) => setFaellig(e.target.value)} />
      <input type="time" value=${uhrzeit} aria-label=${t('Uhrzeit, freiwillig')} onInput=${(e) => setUhrzeit(e.target.value)} />
    </div>
    <div class="act-who">
      <div class="chips act-area" role="group" aria-label=${t('Bereich')}>
        ${AREAS.map(
          (x) => html`<button type="button" class=${'chip-btn small' + (x.value === bereich ? ' active' : '')} aria-pressed=${x.value === bereich} onClick=${() => setBereich(x.value)}>${t(x.label)}</button>`
        )}
      </div>
      ${!isGuest() &&
      html`<select class="act-holder" value=${zustaendig} aria-label=${t('Zuständig')} onChange=${(e) => setZustaendig(e.target.value)}>
        <option value="">${onCard ? t('Zuständig wie beim Deal') : t('Zuständig: wer sie anlegt')}</option>
        ${activeMembers().map((m) => html`<option value=${norm(m.email)}>${norm(m.email) === norm(myEmail()) ? t('Ich') : m.name}</option>`)}
        ${zustaendig && !activeMembers().some((m) => norm(m.email) === zustaendig) && html`<option value=${zustaendig}>${memberName(zustaendig)}</option>`}
      </select>`}
    </div>
    ${art === 'termin' && target.card_id && !initial.id && canInviteFromDeal() &&
    html`<button
      type="button"
      class="link-btn small act-invite"
      onClick=${() => {
        const start = new Date(`${faellig}T${uhrzeit || '10:00'}`)
        onCancel()
        inviteFromDeal(getCard(target.card_id), { start: Number.isNaN(start.getTime()) ? undefined : start.toISOString(), ...(titel.trim() ? { title: titel.trim() } : {}) })
      }}
    ><${Icon} name="calendar" size=${14} /> ${t('Stattdessen im Kalender anlegen und einladen')}</button>`}
    <input
      ref=${textRef}
      class="act-text"
      value=${titel}
      placeholder=${t('Was genau? Leer heißt „{kind}“', { kind: t(activityKind(art).label) })}
      aria-label=${t('Text')}
      onInput=${(e) => setTitel(e.target.value)}
    />
    <div class="act-form-actions">
      ${onDelete && html`<button type="button" class="btn btn-danger-text" onClick=${onDelete}><${Icon} name="trash" size=${16} /> ${t('Löschen')}</button>`}
      <span class="act-spacer"></span>
      <button type="button" class="btn" onClick=${onCancel}>${t('Abbrechen')}</button>
      <button type="submit" class="btn btn-primary">${initial.id ? t('Speichern') : t('Anlegen')}</button>
    </div>
  </form>`
}

// Wohin gehört die Aktivität? Nur auf Kontakt- und Firmenseite gezeigt.
function ActivityContext({ a, here }) {
  const card = a.card_id ? getCard(a.card_id) : null
  if (card && here !== 'card') {
    return html`<button type="button" class="act-context link-btn" onClick=${() => openCard(card.id)}>${t('Deal „{title}“', { title: card.title })}</button>`
  }
  const person = !card && a.person_id ? getPerson(a.person_id) : null
  if (person && here === 'org') return html`<a class="act-context" href=${'#/kontakte/' + person.id}>${person.name}</a>`
  return null
}

// Ergebnis eines Termins setzen (60_termin_kennzahlen.sql). Mit Ergebnis ist er erledigt, die
// Datenbank schiebt den Deal in die passende Spalte, wenn die Pipeline eine hat.
// Bei Anrufen (61_anruf_ergebnis.sql) dasselbe mit erreicht, nicht erreicht, Mailbox, ohne Spalte.
// Ergebnis setzen oder ändern (verklickt: einfach ein anderes wählen, Wunsch vom 07.12.2026).
// Mit gesetztem Ergebnis ist das aktuelle markiert, onDone schließt die Auswahl wieder.
export function TerminResultButtons({ a, compact = false, onDone }) {
  if (isGuest()) return null
  const list = resultsFor(a.art)
  if (!list.length) return null
  const pick = async (value) => {
    if (value !== a.ergebnis) await setActivityResult(a, value)
    if (onDone) onDone()
  }
  return html`<div class="act-results" role="group" aria-label=${a.art === 'anruf' ? t('Ergebnis des Anrufs') : t('Ergebnis des Termins')}>
    ${!compact && html`<span class="muted small">${a.ergebnis ? t('Ändern in:') : t('Ergebnis:')}</span>`}
    ${list.map(
      (r) => html`<button type="button" class=${'chip-btn small' + (r.value === a.ergebnis ? ' active' : '')} aria-pressed=${r.value === a.ergebnis ? 'true' : 'false'} key=${r.value} onClick=${() => pick(r.value)}>${r.label}</button>`
    )}
    ${onDone && html`<button type="button" class="link-btn small" onClick=${onDone}>${t('Abbrechen')}</button>`}
  </div>`
}

// Termin aus einem verbundenen Kalender (die Datenbank hat ihn verknüpft)
function CalendarMark({ a }) {
  if (!a.termin_uid) return null
  return html`<span class="muted small act-source" title=${t('Aus dem Kalender übernommen. Verschiebt oder storniert der Kontakt, ändert sich das hier mit.')}><${Icon} name="calendar" size=${12} />${t('Kalender')}</span>`
}

// Kürzel der zuständigen Person, nur wenn mehrere mitarbeiten (Wunsch vom 15.12.2026: „(SR)“)
function HolderTag({ a }) {
  const h = activityHolder(a)
  if (!h) return null
  const name = memberName(h)
  return html`<span class="muted small act-holder-tag" title=${t('Zuständig: {name}', { name })} aria-label=${t('Zuständig: {name}', { name })}>(${memberShort(h)})</span>`
}

function ActivityItem({ a, here, onEdit, onDone, several }) {
  const kind = activityKind(a.art)
  const when = activityWhen(a)
  const other = !several && a.zustaendig && norm(a.zustaendig) !== norm(myEmail())
  // Termin oder Anruf ist dran oder vorbei: Ergebnis gleich hier setzen
  const askResult = (a.art === 'termin' || a.art === 'anruf') && a.faellig <= todayStr()
  return html`<li class=${'act-item' + (askResult ? ' act-termin' : '')}>
    <button type="button" class="check" title=${t('Abhaken')} aria-label=${t('Abhaken: {text}', { text: activityText(a) })} onClick=${() => onDone(a)}>
      <${Icon} name="check" size=${16} />
    </button>
    <div class="act-body">
      <button type="button" class="act-main" title=${t('Ändern')} onClick=${() => onEdit(a)}>
        <${Icon} name=${kind.icon} size=${16} />
        <span class="act-title">${activityText(a)}</span>
        ${several && html`<${HolderTag} a=${a} />`}
      </button>
      <${ActivityContext} a=${a} here=${here} />
      <${CallDetails} a=${a} />
    </div>
    <${CalendarMark} a=${a} />
    ${other && html`<span class="muted small act-holder-name" title=${t('Zuständig')}>${firstName(memberName(a.zustaendig))}</span>`}
    <span class=${'badge due-' + when.tone}>${when.text}</span>
    ${askResult && html`<${TerminResultButtons} a=${a} />`}
  </li>`
}

function DoneItem({ a, here, several }) {
  const kind = activityKind(a.art)
  const result = activityResult(a)
  // Termin oder Anruf ohne Ergebnis nur abgehakt: Ergebnis nachtragen
  const askResult = (a.art === 'termin' || a.art === 'anruf') && !a.ergebnis
  const [changing, setChanging] = useState(false)
  const canChange = !!result && !isGuest()
  return html`<li class=${'act-item act-done' + (askResult || changing ? ' act-termin' : '')}>
    <span class="check checked" aria-hidden="true"><${Icon} name="check" size=${16} /></span>
    <div class="act-body">
      <span class="act-main"><${Icon} name=${kind.icon} size=${16} /><span class="act-title">${activityText(a)}</span>${several && html`<${HolderTag} a=${a} />`}</span>
      <${ActivityContext} a=${a} here=${here} />
      <${CallDetails} a=${a} />
    </div>
    ${result &&
    (canChange
      ? html`<button
          type="button"
          class=${'badge badge-btn termin-' + result.tone}
          aria-expanded=${changing ? 'true' : 'false'}
          title=${(a.ergebnis_von ? t('Gesetzt von {name}', { name: memberName(a.ergebnis_von) }) : t('Automatisch aus dem Kalender')) + '. ' + t('Klicken, um das Ergebnis zu ändern.')}
          onClick=${() => setChanging(!changing)}
        >
          ${result.label} <${Icon} name="edit" size=${12} />
        </button>`
      : html`<span class=${'badge termin-' + result.tone}>${result.label}</span>`)}
    <span class="muted small">${fmtDate(a.art === 'termin' ? a.faellig : String(a.erledigt_at).slice(0, 10))}</span>
    <button type="button" class="link-btn small" onClick=${() => reopenActivity(a)}>${t('Wieder öffnen')}</button>
    ${askResult && html`<${TerminResultButtons} a=${a} />`}
    ${changing && html`<${TerminResultButtons} a=${a} onDone=${() => setChanging(false)} />`}
  </li>`
}

// Bereich „Aktivitäten“. here: 'card' (im Fenster der Aufgabe), 'person' oder 'org' (Kachel).
// target: woran neue Aktivitäten hängen ({ card_id } oder { person_id } oder { org_id }).
export function ActivitySection({ list, here, target, card }) {
  const [form, setForm] = useState(null)
  const [nextFor, setNextFor] = useState(null)
  const [showDone, setShowDone] = useState(false)
  const open = list.filter((a) => !a.erledigt_at).sort(activitySort)
  const done = list.filter((a) => a.erledigt_at).sort((a, b) => String(b.erledigt_at).localeCompare(String(a.erledigt_at)))
  const several = activityPeople(list, card).size > 1

  // Ändern oder neu anlegen. Neu hängt am Ort des Bereichs, beim „Nächsten Schritt“ am Ort
  // der erledigten Aktivität.
  const save = async (fields) => {
    const current = form
    setForm(null)
    if (current.a) await update('aktivitaeten', current.a.id, fields)
    else await createActivity({ ...(current.target || target), ...fields })
  }
  const remove = async () => {
    const a = form.a
    if (await deleteActivity(a)) setForm(null)
  }
  const onDone = async (a) => {
    setNextFor(null)
    if (await completeActivity(a)) setNextFor(a)
  }
  const planNext = () => {
    const a = nextFor
    setNextFor(null)
    // Nächster Schritt am selben Ort wie der erledigte
    setForm({ a: null, target: { card_id: a.card_id, person_id: a.card_id ? null : a.person_id, org_id: a.card_id || a.person_id ? null : a.org_id } })
  }

  const add = html`<button type="button" class="link-btn" onClick=${() => { setNextFor(null); setForm({ a: null }) }}><${Icon} name="plus" size=${16} /> ${t('Aktivität')}</button>`
  const body = html`
    ${nextFor &&
    html`<div class="act-next" role="status">
      <span>${t('Erledigt. Nächsten Schritt planen?')}</span>
      <button type="button" class="btn btn-small btn-primary" onClick=${planNext}>${t('Planen')}</button>
      <button type="button" class="btn btn-small" onClick=${() => setNextFor(null)}>${t('Nein')}</button>
    </div>`}
    ${form &&
    html`<${ActivityForm}
      key=${form.a ? form.a.id : 'neu'}
      initial=${form.a || {}}
      target=${form.target || target}
      onSave=${save}
      onCancel=${() => setForm(null)}
      onDelete=${form.a && canDeleteActivity(form.a) ? remove : null}
    />`}
    ${open.length
      ? html`<ul class="act-list">${open.map((a) => html`<${ActivityItem} key=${a.id} a=${a} here=${here} several=${several} onEdit=${(x) => { setNextFor(null); setForm({ a: x }) }} onDone=${onDone} />`)}</ul>`
      : !form && html`<p class="empty">${t('Keine geplant.')}</p>`}
    ${card &&
    html`<div class="act-followup">
      <span class="muted small">${t('Wieder vorlegen')}</span>
      ${[[3, 'In 3 Tagen'], [7, 'In 1 Woche'], [14, 'In 2 Wochen']].map(
        ([n, label]) => html`<button type="button" class="chip-btn small" onClick=${() => followUpIn(card, n)}>${t(label)}</button>`
      )}
    </div>`}
    ${done.length > 0 &&
    html`<div class="act-done-wrap">
      <button type="button" class="history-toggle" aria-expanded=${showDone} onClick=${() => setShowDone(!showDone)}>
        <${Icon} name="chevron" size=${16} /> ${t('Erledigt ({n})', { n: done.length })}
      </button>
      ${showDone && html`<ul class="act-list">${done.map((a) => html`<${DoneItem} key=${a.id} a=${a} here=${here} several=${several} />`)}</ul>`}
    </div>`}
  `

  if (here === 'card') {
    return html`<section class="activities">
      <div class="act-head">
        <h3 class="section-title">${t('Aktivitäten')} ${open.length > 0 && html`<span class="count">${open.length}</span>`}</h3>
        <span class="act-head-actions">
          ${card && canInviteFromDeal() &&
          html`<button type="button" class="link-btn" onClick=${() => inviteFromDeal(card)}><${Icon} name="calendar" size=${16} /> ${t('Termin mit Einladung')}</button>`}
          ${add}
        </span>
      </div>
      <p class="muted small act-explain">${t('Nächste Schritte mit Datum: Anruf, Mail, Termin, To-do oder Wiedervorlage. Sie stehen in der Übersicht und in der Pipeline der zuständigen Person.')}</p>
      ${body}
    </section>`
  }
  return html`<${Tile} title="Aktivitäten" count=${open.length} actions=${add} cls="activities">${body}<//>`
}
