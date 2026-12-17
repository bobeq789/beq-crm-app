// Reiter „Postfach“: alle Mails aus den verbundenen Postfächern (14_postfach.sql).
// Liste mit Filter (Eingang, Gesendet, Alle, Ohne Antwort), Postfach und Suche, daneben die Mail mit
// Anhängen. „Neue Mail“, „Antworten“, „Allen antworten“, „Weiterleiten“ öffnen das
// Fenster zum Schreiben. Senden und Löschen nur aus eigenen Postfächern.
// Mailtext wird nie als HTML eingesetzt, sondern als Text (htmlToText).
import { html, useState, useEffect, useLayoutEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtTime, fmtDateTime, fmtSize, htmlToText, splitQuoted, gmailUrl, matches, norm, todayStr, local } from '../lib/util.js'
import { useRoute, setParam } from '../router.js'
import {
  state,
  isDemo,
  ensureFull,
  member,
  memberName,
  personByEmail,
  myActiveMailboxes,
  isOwnMailbox,
  isOwnedMailbox,
  sendMail,
  mailSignature,
  deleteMail,
  syncNow,
  openDialog,
  closeDialog,
  confirmDialog,
  toast,
  openedPostfach,
  closedPostfach,
  isUnreadMail,
  unreadCount,
  setMailRead,
  markOpenedRead,
  loadNoReply,
  dismissNoReply,
  terminLinkFor,
  terminSatz,
  normalizeLink,
  savePrefs,
  templateContext,
} from '../store.js'
import { PageHead, Segmented, Empty, LinkText, Modal, Field, dialogKinds, useIsMobile } from './common.js'
import { MailAttachments, attachmentsOf, SpurBadges, SpurBox, SPUR_HINT, MeetingImport } from './emails.js'
import { t } from '../i18n.js'
import { TemplatePicker, SaveAsTemplate } from './templates.js'
import { fillTemplate, openPlaceholders, plainSubject } from '../lib/templates.js'

const PAGE = 60
const MAX_FILES = 18 * 1024 * 1024

// Name zu einer Adresse: Teammitglied, Kontakt oder die Adresse selbst
function nameFor(address) {
  if (!address) return ''
  if (member(address)) return memberName(address)
  const p = personByEmail(address)
  return p ? p.name : address
}
const fromName = (m) => m.from_name || nameFor(m.from_email)

function shortTime(iso) {
  if (!iso) return ''
  // Wie in Gmail: heute die Uhrzeit, sonst Tag und Monat ohne Wochentag („15. Dez.“)
  return iso.slice(0, 10) === todayStr() || new Date(iso).toDateString() === new Date().toDateString() ? fmtTime(iso) : fmtDate(iso).replace(/^[^,]+, /, '')
}

function mailboxesOf(m) {
  return m.mailboxes && m.mailboxes.length ? m.mailboxes : [m.mailbox]
}

// ------------------------------------------------------------
// Liste
// ------------------------------------------------------------
// Löschen mit Rückfrage, nur im selbst verbundenen Postfach, nicht in gemeinsamen (google-mail prüft
// dasselbe). Aus der Zeile und aus der geöffneten Mail. Gibt true zurück, wenn gelöscht.
async function confirmDeleteMail(mail) {
  const ok = await confirmDialog({
    title: t('Mail löschen?'),
    text: t('Die Mail kommt in den Papierkorb von Gmail und verschwindet aus dem CRM. Im Papierkorb lässt sie sich 30 Tage lang wiederherstellen.'),
    confirmLabel: t('Löschen'),
    danger: true,
  })
  return ok && (await deleteMail(mail))
}

// Zeile wie in Gmail (Wunsch vom 16.12.2026): ungelesen fett auf heller Fläche, gelesen normal
// (87_mail_gelesen.sql, Stand aus Gmail). Zwei Formen (Wunsch vom 13.12.2026): schmal neben der
// Vorschau (drei Zeilen) und breit als eine Zeile (Absender, Betreff mit Anfang des Textes, Anhänge
// als Chips darunter, Zeit). Beim Darüberfahren stehen an Stelle der Zeit „Gelesen/Ungelesen“,
// „Antworten“ und, im eigenen Postfach, „Löschen“.
function FileChips({ files }) {
  if (!files.length) return null
  const shown = files.slice(0, 3)
  return html`<span class="pf-chips">
    ${shown.map((f, i) => html`<span class="pf-chip" key=${i}><${Icon} name="paperclip" size=${12} /><span class="pf-chip-name">${f.name}</span></span>`)}
    ${files.length > shown.length && html`<span class="pf-chip pf-chip-more">+${files.length - shown.length}</span>`}
  </span>`
}

function MailItem({ mail, active, onOpen, wide, box }) {
  const out = mail.direction === 'out'
  const who = out ? t('An {who}', { who: (mail.to_emails || []).map(nameFor).join(', ') }) : fromName(mail)
  const files = attachmentsOf(mail)
  const unread = !out && isUnreadMail(mail, box)
  const owned = isOwnedMailbox(mail.mailbox)
  const subject = mail.subject || t('(ohne Betreff)')
  const remove = async () => {
    if ((await confirmDeleteMail(mail)) && active) setParam('mail', null, true)
  }
  const toggle = () => setMailRead(mail, unread)
  return html`<li class=${'pf-row' + (wide ? ' pf-row-wide' : '') + (unread ? ' pf-unread' : out ? '' : ' pf-read')}>
    <button type="button" class=${'pf-item' + (active ? ' active' : '')} aria-current=${active ? 'true' : undefined} onClick=${() => onOpen(mail.id)}>
      ${unread && html`<span class="sr-only">${t('Ungelesen:')} </span>`}
      ${wide
        ? html`<span class="pf-who">${who || t('(unbekannt)')}</span>
            <span class="pf-wide-col">
              <span class="pf-wide-main">
                <span class="pf-wide-subject">${subject}</span>
                ${mail.snippet && html`<span class="pf-wide-snippet">${mail.snippet}</span>`}
                <${SpurBadges} mail=${mail} />
              </span>
              <${FileChips} files=${files} />
            </span>
            <span class="pf-time">${shortTime(mail.sent_at)}</span>`
        : html`<span class="pf-line1">
              <span class="pf-who">${who || t('(unbekannt)')}</span>
              <span class="pf-time">${shortTime(mail.sent_at)}</span>
            </span>
            <span class="pf-subject">
              ${files.length > 0 && html`<${Icon} name="paperclip" size=${14} cls="pf-clip" />`}
              ${subject}
            </span>
            ${mail.snippet && html`<span class="pf-snippet">${mail.snippet}</span>`}
            <${SpurBadges} mail=${mail} />`}
    </button>
    <span class="pf-row-actions">
      ${!out &&
      html`<button type="button" class="icon-btn" title=${unread ? t('Als gelesen markieren') : t('Als ungelesen markieren')} aria-label=${(unread ? t('Als gelesen markieren') : t('Als ungelesen markieren')) + ': ' + subject} onClick=${toggle}>
        <${Icon} name=${unread ? 'mailOpen' : 'mailUnread'} size=${17} />
      </button>`}
      <button type="button" class="icon-btn" title=${t('Antworten')} aria-label=${t('Antworten: {subject}', { subject })} onClick=${() => openCompose({ mode: 'antworten', mail })}><${Icon} name="reply" size=${17} /></button>
      ${owned && html`<button type="button" class="icon-btn pf-row-delete" title=${t('Löschen')} aria-label=${t('Mail löschen: {subject}', { subject })} onClick=${remove}><${Icon} name="trash" size=${17} /></button>`}
    </span>
  </li>`
}

// ------------------------------------------------------------
// Lesen
// ------------------------------------------------------------
function MailReader({ mail, onBack }) {
  const [showQuoted, setShowQuoted] = useState(false)
  useEffect(() => {
    ensureFull('emails', mail.id)
    setShowQuoted(false)
    // Geöffnet heißt gelesen, auch in Gmail (87_mail_gelesen.sql)
    markOpenedRead(mail)
  }, [mail.id])
  const loaded = state.full.emails.has(mail.id)
  const parts = loaded ? splitQuoted(htmlToText(mail.body)) : null
  const files = attachmentsOf(mail)
  const own = isOwnMailbox(mail.mailbox)
  // Löschen nur im selbst verbundenen Postfach, nicht in gemeinsamen (google-mail prüft dasselbe)
  const owned = isOwnedMailbox(mail.mailbox)
  const persons = state.db.email_persons.filter((x) => x.email_id === mail.id).map((x) => state.db.persons.find((p) => p.id === x.person_id)).filter(Boolean)
  const reply = (mode) => openCompose({ mode, mail })
  const remove = async () => {
    if (await confirmDeleteMail(mail)) (onBack || (() => setParam('mail', null, true)))()
  }
  // Wie in Gmail: ungelesen markieren und zurück zur Liste
  const markUnread = async () => {
    if (await setMailRead(mail, false)) (onBack || (() => setParam('mail', null, true)))()
  }
  return html`<article class="pf-reader">
    ${onBack && html`<button type="button" class="link-btn pf-back" onClick=${onBack}><${Icon} name="back" size=${16} /> ${t('Zurück zur Liste')}</button>`}
    <h2 class="pf-reader-subject">${mail.subject || t('(ohne Betreff)')}</h2>
    <div class="pf-reader-meta">
      <div><strong>${fromName(mail)}</strong> <span class="muted small">${mail.from_email}</span></div>
      ${(mail.to_emails || []).length > 0 && html`<div class="muted small">${t('An: {list}', { list: mail.to_emails.map(nameFor).join(', ') })}</div>`}
      ${(mail.cc_emails || []).length > 0 && html`<div class="muted small">${t('Kopie: {list}', { list: mail.cc_emails.map(nameFor).join(', ') })}</div>`}
      <div class="muted small">${fmtDateTime(mail.sent_at)}, ${t('Postfach {box}', { box: mailboxesOf(mail).join(', ') })}</div>
    </div>
    <div class="pf-actions">
      <button type="button" class="btn btn-small" onClick=${() => reply('antworten')}><${Icon} name="reply" size=${16} /> ${t('Antworten')}</button>
      <button type="button" class="btn btn-small" onClick=${() => reply('allen')}><${Icon} name="replyAll" size=${16} /> ${t('Allen antworten')}</button>
      <button type="button" class="btn btn-small" onClick=${() => reply('weiter')}><${Icon} name="forward" size=${16} /> ${t('Weiterleiten')}</button>
      ${mail.direction !== 'out' &&
      html`<button type="button" class="btn btn-small" onClick=${markUnread}><${Icon} name="mailUnread" size=${16} /> ${t('Als ungelesen markieren')}</button>`}
      ${owned && html`<button type="button" class="btn btn-small btn-danger-text" onClick=${remove}><${Icon} name="trash" size=${16} /> ${t('Löschen')}</button>`}
      ${!isDemo &&
      own &&
      mail.provider_id &&
      html`<a class="btn btn-small" href=${gmailUrl(mail.mailbox, mail.provider_id)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${16} /> ${t('In Gmail')}</a>`}
    </div>
    <${MeetingImport} mail=${mail} />
    <${MailAttachments} mail=${mail} cls="pf-attachments" />
    <${SpurBox} mail=${mail} />
    <div class="pf-body">
      ${!loaded
        ? html`<p class="muted">${t('Wird geladen …')}</p>`
        : html`<div class="prose"><${LinkText} text=${parts.main || t('(kein Text)')} /></div>
            ${parts.quoted &&
            html`<button type="button" class="link-btn" onClick=${() => setShowQuoted(!showQuoted)}>
                ${showQuoted ? t('Zitierten Verlauf ausblenden') : t('Zitierten Verlauf anzeigen')}
              </button>
              ${showQuoted && html`<div class="prose quoted"><${LinkText} text=${parts.quoted} /></div>`}`}`}
    </div>
    ${persons.length > 0 &&
    html`<div class="pf-persons">
      <span class="muted small">${t('Kontakte:')}</span>
      ${persons.map((p) => html`<a key=${p.id} href=${'#/kontakte/' + p.id}>${p.name}</a>`)}
    </div>`}
  </article>`
}

// ------------------------------------------------------------
// „Ohne Antwort“ (D3): eigene Mails an Fremde, älter als 3 Tage, ohne Antwort. Aufgeklappt
// „Nachhaken“ (Antwort im selben Verlauf) und „Braucht keine Antwort“ (auch als Haken).
// ------------------------------------------------------------
function NoReplyItem({ item, open, onToggle }) {
  const mail = state.db.emails.find((m) => m.id === item.email_id)
  const to = (item.to_emails || []).map(nameFor).join(', ')
  const since = item.tage === 1 ? t('seit 1 Tag') : t('seit {n} Tagen', { n: item.tage })
  return html`<li class=${'pf-noreply' + (open ? ' open' : '')}>
    <div class="pf-noreply-row">
      <button type="button" class="pf-item" aria-expanded=${open} onClick=${onToggle}>
        <span class="pf-line1"><span class="pf-who">${t('An {who}', { who: to || t('(unbekannt)') })}</span><span class="pf-time">${shortTime(item.sent_at)}</span></span>
        <span class="pf-subject"><span class="badge due-later">${since}</span> ${item.subject || t('(ohne Betreff)')}</span>
      </button>
      <button type="button" class="check pf-noreply-check" title=${t('Braucht keine Antwort')} aria-label=${t('Braucht keine Antwort: {subject}', { subject: item.subject || t('ohne Betreff') })} onClick=${() => dismissNoReply(item)}>
        <${Icon} name="check" size=${16} />
      </button>
    </div>
    ${open &&
    html`<div class="pf-noreply-actions">
      ${mail && html`<button type="button" class="btn btn-small btn-primary" onClick=${() => openReply(mail)}><${Icon} name="reply" size=${16} /> ${t('Nachhaken')}</button>`}
      <button type="button" class="btn btn-small" onClick=${() => dismissNoReply(item)}><${Icon} name="check" size=${16} /> ${t('Braucht keine Antwort')}</button>
    </div>`}
  </li>`
}

function NoReplyList({ box }) {
  const [openKey, setOpenKey] = useState(null)
  const items = (state.followUp.noReply || []).filter((x) => !box || x.mailbox === box)
  if (state.followUp.noReply === null) return html`<p class="muted pf-loading">${t('Wird geladen …')}</p>`
  if (!items.length) return html`<${Empty}>${t('Gerade wartest du auf keine Antwort. Hier stehen eigene Mails an Fremde, auf die nach 3 Tagen niemand geantwortet hat.')}<//>`
  return html`<ul class="pf-items">
    ${items.map((x) => {
      const key = x.mailbox + '|' + x.verlauf
      return html`<${NoReplyItem} key=${key} item=${x} open=${openKey === key} onToggle=${() => setOpenKey(openKey === key ? null : key)} />`
    })}
  </ul>`
}

// ------------------------------------------------------------
// Seite
// ------------------------------------------------------------
export function PostfachPage() {
  const route = useRoute()
  const mobile = useIsMobile()
  // Suchbegriff aus der Suche oben (#/postfach?q=…): dann in allen Ordnern suchen
  const routeQuery = route.params.get('q') || ''
  const [folder, setFolder] = useState(routeQuery ? 'alle' : 'eingang')
  const [box, setBox] = useState('')
  const [query, setQuery] = useState(routeQuery)
  useEffect(() => {
    if (!routeQuery) return
    setQuery(routeQuery)
    setFolder('alle')
  }, [routeQuery])
  const [limit, setLimit] = useState(PAGE)
  const [syncing, setSyncing] = useState(false)
  // Ansicht am Rechner (Wunsch vom 13.12.2026): „Vorschau“ (Liste links, Mail rechts) oder „Liste“
  // (ganze Breite wie in Gmail, die Mail öffnet sich an ihrer Stelle). Je Gerät gemerkt, am Handy
  // immer Liste. Seit 16.12.2026 ist „Liste“ der Standard (Wunsch: aussehen wie Gmail).
  const [view, setView] = useState(() => (local.get('beqcrm-postfach-ansicht', 'liste') === 'vorschau' ? 'vorschau' : 'liste'))
  const changeView = (v) => {
    setView(v)
    local.set('beqcrm-postfach-ansicht', v)
  }
  const wide = !mobile && view === 'liste'
  const selectedId = route.params.get('mail')
  // Öffnen merkt sich den letzten Blick (auf allen Geräten), die Zahl am Postfach geht auf null
  useEffect(() => {
    openedPostfach()
    return closedPostfach
  }, [])
  useEffect(() => {
    if (folder === 'ohne') loadNoReply()
  }, [folder])
  // Auswahl nur mit eigenen Postfächern, fremde Mails liefert die Datenbank ohnehin nicht (17_mails_privat.sql)
  const boxes = myActiveMailboxes()
  const mine = myActiveMailboxes()

  // Ungelesene je Ordner, wie die Zahl an „Posteingang“ in Gmail
  const inBox = state.db.emails.filter((m) => !box || mailboxesOf(m).includes(box))
  const unreadIn = unreadCount(inBox, box)
  const list = state.db.emails
    .filter((m) => (folder === 'eingang' ? m.direction !== 'out' : folder === 'gesendet' ? m.direction === 'out' : folder === 'ungelesen' ? m.direction !== 'out' && isUnreadMail(m, box) : true))
    .filter((m) => !box || mailboxesOf(m).includes(box))
    .filter((m) => !query || matches(query, m.subject, m.from_name, m.from_email, (m.to_emails || []).join(' '), m.snippet))
    .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))
  const selected = selectedId ? state.db.emails.find((m) => m.id === selectedId) : null
  const open = (id) => setParam('mail', id, !mobile && !wide)
  const back = () => setParam('mail', null, true)

  const runSync = async () => {
    setSyncing(true)
    await syncNow()
    setSyncing(false)
  }
  const actions = html`<div class="pf-head-actions">
    ${mine.length > 0 &&
    html`<button type="button" class="btn" disabled=${syncing} onClick=${runSync}><${Icon} name="sync" size=${18} /> ${syncing ? t('Gleicht ab …') : t('Jetzt abgleichen')}</button>`}
    <button type="button" class="btn btn-primary" onClick=${() => openCompose({ mode: 'neu' })}><${Icon} name="plus" size=${18} /> ${t('Neue Mail')}</button>
  </div>`

  // Handy und Ansicht „Liste“: entweder Liste oder Mail
  if (mobile && selected) {
    return html`<div class="page"><${MailReader} mail=${selected} onBack=${back} key=${selected.id} /></div>`
  }
  if (wide && selected) {
    return html`<div class="page page-wide"><div class="pf-reader-full"><${MailReader} mail=${selected} onBack=${back} key=${selected.id} /></div></div>`
  }

  const listView = folder === 'ohne'
    ? html`<section class="pf-list" aria-label=${t('Ohne Antwort')}><${NoReplyList} box=${box} /></section>`
    : html`<section class="pf-list" aria-label=${t('Mails')}>
    ${list.length === 0
      ? html`<${Empty}>${state.db.emails.length ? t('Keine Mails für diese Auswahl.') : boxes.length ? t('Noch keine Mails. Der erste Abgleich läuft in den nächsten Minuten.') : t('Noch kein Postfach verbunden. Unter Einstellungen, „Postfächer und Kalender“ verbindest du deins.')}<//>`
      : html`<ul class="pf-items">${list.slice(0, limit).map((m) => html`<${MailItem} key=${m.id} mail=${m} active=${m.id === selectedId} onOpen=${open} wide=${wide} box=${box} />`)}</ul>
          ${list.length > limit && html`<button type="button" class="link-btn pf-more" onClick=${() => setLimit(limit + PAGE)}>${t('Ältere anzeigen ({n})', { n: list.length - limit })}</button>`}`}
  </section>`

  return html`<div class="page page-wide">
    <${PageHead} kicker=${t('Postfach')} title=${t('Postfach')} actions=${actions} />
    <div class="pf-toolbar">
      ${/* Postfach zuerst (Wunsch vom 24.11.2026), dann Ordner und Suche */ ''}
      ${boxes.length > 1 &&
      html`<select class="pf-box" aria-label=${t('Postfach wählen')} value=${box} onChange=${(e) => setBox(e.target.value)}>
        <option value="">${t('Alle Postfächer')}</option>
        ${boxes.map((b) => html`<option value=${b.address}>${b.address}</option>`)}
      </select>`}
      <${Segmented}
        label=${t('Ordner')}
        value=${folder}
        onChange=${(v) => {
          setFolder(v)
          setLimit(PAGE)
        }}
        options=${[
          { value: 'eingang', label: t('Eingang'), count: unreadIn },
          { value: 'gesendet', label: t('Gesendet') },
          { value: 'alle', label: t('Alle') },
          { value: 'ungelesen', label: t('Ungelesen') },
          { value: 'ohne', label: t('Ohne Antwort') },
        ]}
      />
      <label class="search pf-search">
        <${Icon} name="search" size=${18} />
        <input type="search" value=${query} placeholder=${t('Suchen: Betreff, Absender, Empfänger')} aria-label=${t('Mails durchsuchen')} onInput=${(e) => setQuery(e.target.value)} />
      </label>
      ${!mobile && html`<${Segmented} label="Ansicht" value=${view} onChange=${changeView} options=${[{ value: 'vorschau', label: 'Vorschau' }, { value: 'liste', label: 'Liste' }]} />`}
    </div>
    ${mobile || wide
      ? listView
      : html`<div class="pf-split">
          ${listView}
          <div class="pf-reader-wrap">
            ${selected ? html`<${MailReader} mail=${selected} key=${selected.id} />` : html`<div class="pf-empty-reader"><${Icon} name="inbox" size=${32} /><p class="muted">${t('Wähl links eine Mail aus.')}</p></div>`}
          </div>
        </div>`}
  </div>`
}

// ------------------------------------------------------------
// Schreiben: neu, antworten, allen antworten, weiterleiten
// ------------------------------------------------------------
async function openCompose({ mode, mail = null }) {
  if (mail) await ensureFull('emails', mail.id)
  const full = mail ? state.db.emails.find((m) => m.id === mail.id) || mail : null
  openDialog({ kind: 'mail-compose', mode, mail: full })
}
export const openNewMail = (to = '') => openDialog({ kind: 'mail-compose', mode: 'neu', to })
// Antwort auf genau diese Mail, im selben Verlauf (auch „Nachhaken“ auf eine eigene Mail)
export const openReply = (mail, mode = 'antworten') => openCompose({ mode, mail })

// Erste Zeile des zitierten Verlaufs. Beim Senden trennt sie eigenen Text und Zitat, damit die
// Signatur wie in Gmail dazwischen steht.
const quoteMarker = (mail) => `Am ${fmtDateTime(mail.sent_at)} schrieb ${fromName(mail)}:`
const FORWARD_MARKER = 'Weitergeleitete Mail:'

function quote(mail) {
  const text = htmlToText(mail.body || '')
  return `\n\n${quoteMarker(mail)}\n` + text.split('\n').map((l) => '> ' + l).join('\n')
}

function prefill(d, mine) {
  const own = new Set(mine.map((b) => b.address))
  const m = d.mail
  const von = (m && mine.find((b) => mailboxesOf(m).includes(b.address))) || mine[0]
  // Neue Mail kann Betreff und Text mitbringen (Angebot oder Datei vom Deal per Mail)
  const base = { von: von ? von.address : '', an: d.to || '', cc: '', betreff: d.betreff || '', text: d.text || '', marker: '' }
  if (!m) return base
  const subject = m.subject || ''
  if (d.mode === 'weiter') {
    return {
      ...base,
      betreff: /^(fwd?|wg):/i.test(subject) ? subject : 'Fwd: ' + subject,
      marker: FORWARD_MARKER,
      text: `\n\n${FORWARD_MARKER}\nVon: ${fromName(m)} <${m.from_email}>\nDatum: ${fmtDateTime(m.sent_at)}\nBetreff: ${subject}\nAn: ${(m.to_emails || []).join(', ')}\n\n${htmlToText(m.body || '')}`,
    }
  }
  const sender = m.direction === 'out' ? m.to_emails || [] : [m.from_email]
  const all = d.mode === 'allen' ? [...sender, ...(m.to_emails || []), ...(m.cc_emails || [])] : sender
  const to = [...new Set(all.map(norm))].filter((a) => a && !own.has(a))
  return { ...base, an: to.join(', '), betreff: /^(re|aw):/i.test(subject) ? subject : 'Re: ' + subject, text: quote(m), marker: quoteMarker(m) }
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function MailCompose({ d }) {
  const mine = myActiveMailboxes()
  const [form, setForm] = useState(() => prefill(d, mine))
  const [showCc, setShowCc] = useState(false)
  // Anhänge, auch schon mitgebracht (Datei vom Deal, Angebot als PDF)
  const [files, setFiles] = useState(() => (Array.isArray(d.files) ? d.files : []))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sig, setSig] = useState({ status: 'laden', text: '' })
  const [withSig, setWithSig] = useState(true)
  // Mail-Verfolgung: bewusst jedes Mal aus (Entscheidung vom 13.11.2026)
  const [track, setTrack] = useState(false)
  const fileInput = useRef()
  // Terminlink (D4): Cursorstelle im Mailtext merken, solange das Feld den Fokus hat
  const textRef = useRef()
  const caret = useRef(null)
  const linkRef = useRef()
  const [linkField, setLinkField] = useState(null)
  // Mail-Vorlagen (59_mail_vorlagen.sql): Auswahl „pick“ oder „Als Vorlage speichern“ („save“)
  const [tplPanel, setTplPanel] = useState(null)
  // Offene Platzhalter: einmal warnen, beim zweiten Klick auf „Senden“ geht die Mail raus
  const [warned, setWarned] = useState('')
  const rememberCaret = (e) => {
    caret.current = { start: e.target.selectionStart, end: e.target.selectionEnd }
  }
  // Das Feld „Dein Terminlink“ erscheint erst nach dem Klick, autofocus greift dort nicht
  useLayoutEffect(() => {
    if (linkField && linkField.focus && linkRef.current) linkRef.current.focus()
  }, [linkField && linkField.focus])
  // Signatur aus Gmail für das gewählte Postfach (nur Text, die App zeigt kein fremdes HTML)
  useEffect(() => {
    let current = true
    setSig({ status: 'laden', text: '' })
    mailSignature(form.von).then((value) => current && setSig(value))
    return () => {
      current = false
    }
  }, [form.von])
  const set = (patch) => setForm({ ...form, ...patch })
  const total = files.reduce((n, f) => n + f.size, 0)

  // Satz und Link an der Cursorstelle einfügen. Markierter Text wird ersetzt. Steht direkt davor
  // kein Leerzeichen oder Zeilenumbruch, kommt eines dazu. Danach steht der Cursor hinter dem
  // Link (erst nach dem Neuzeichnen, der Mailtext ist ein gesteuertes Feld).
  const insertPiece = (piece, extra = {}) => {
    const value = form.text
    const pos = caret.current || { start: 0, end: 0 }
    const start = Math.min(pos.start, value.length)
    const end = Math.min(Math.max(pos.end, start), value.length)
    const before = value.slice(0, start)
    const gap = before && !/\s$/.test(before) ? ' ' : ''
    const cursor = (before + gap + piece).length
    set({ ...extra, text: before + gap + piece + value.slice(end) })
    caret.current = { start: cursor, end: cursor }
    requestAnimationFrame(() => {
      const ta = textRef.current
      if (!ta) return
      ta.focus()
      ta.setSelectionRange(cursor, cursor)
    })
  }
  const insertLink = (link) => {
    const satz = terminSatz()
    insertPiece((satz ? satz + ' ' : '') + link)
  }
  // Vorlage einfügen: Text an der Cursorstelle (ohne Cursor ganz oben, über dem zitierten Verlauf),
  // Betreff nur, wenn noch keiner dasteht. Platzhalter mit bekanntem Wert füllt das CRM sofort.
  const pickTemplate = (tpl) => {
    const { values } = templateContext(form.an, form.von)
    const text = fillTemplate(tpl.text || '', values)
    const betreff = fillTemplate(tpl.betreff || '', values)
    const extra = betreff && !form.betreff.trim() ? { betreff } : {}
    setTplPanel(null)
    if (!text) {
      set(extra)
      return
    }
    // Vor einem zitierten Verlauf ohne eigenen Text bleibt eine Leerzeile
    const own = form.marker ? form.text.slice(0, Math.max(0, form.text.indexOf(form.marker))) : form.text
    const onTop = !caret.current && !own.trim()
    if (onTop) caret.current = { start: 0, end: own.length }
    insertPiece(text + (onTop && form.text.length > own.length ? '\n\n' : ''), extra)
  }
  const ownText = form.marker && form.text.indexOf(form.marker) >= 0 ? form.text.slice(0, form.text.indexOf(form.marker)) : form.text
  const openPh = openPlaceholders(form.betreff + '\n' + ownText)
  // Lassen sich offene Platzhalter jetzt füllen (zum Beispiel nach dem Eintragen des Empfängers)?
  const phValues = openPh.length ? templateContext(form.an, form.von).values : null
  const canFill = !!phValues && (fillTemplate(ownText, phValues) !== ownText || fillTemplate(form.betreff, phValues) !== form.betreff)
  const fillNow = () => {
    const rest = form.text.slice(ownText.length)
    set({ betreff: fillTemplate(form.betreff, phValues), text: fillTemplate(ownText, phValues) + rest })
  }
  const onTerminlink = () => {
    const link = terminLinkFor(form.von)
    if (link) insertLink(link)
    else setLinkField({ value: '', error: null, focus: true })
  }
  const saveTerminlink = async () => {
    const link = normalizeLink(linkField.value)
    if (link === '') return setLinkField({ ...linkField, error: t('Bitte deinen Terminlink eintragen.') })
    if (link === null) return setLinkField({ ...linkField, error: t('Das sieht nicht wie ein Link aus. Bitte prüfen, zum Beispiel https://calendly.com/dein-name.') })
    setLinkField(null)
    insertLink(link)
    await savePrefs({ terminlink: link })
  }
  const close = () => closeDialog()
  const title = t({ neu: 'Neue Mail', antworten: 'Antworten', allen: 'Allen antworten', weiter: 'Weiterleiten' }[d.mode] || 'Neue Mail')
  const addresses = [...new Set([...state.db.persons.flatMap((p) => p.emails || []), ...state.db.team_members.map((t) => t.email)].map(norm))].sort()

  const addFiles = (list) => {
    const next = [...files, ...Array.from(list || [])]
    if (next.reduce((n, f) => n + f.size, 0) > MAX_FILES) {
      setError(t('Die Anhänge sind zusammen größer als 18 MB. Bitte weniger oder kleinere Dateien anhängen.'))
      return
    }
    setError(null)
    setFiles(next)
  }
  const submit = async (e) => {
    e.preventDefault()
    const an = form.an.split(/[,;]/).map((a) => a.trim()).filter(Boolean)
    const cc = form.cc.split(/[,;]/).map((a) => a.trim()).filter(Boolean)
    if (!form.von) return setError(t('Verbinde zuerst dein Postfach unter Einstellungen, „Postfächer und Kalender“.'))
    if (!an.length && !cc.length) return setError(t('Bitte mindestens eine Adresse eintragen.'))
    const bad = [...an, ...cc].find((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    if (bad) return setError(t('Die Adresse „{bad}“ stimmt nicht. Bitte prüfen.', { bad }))
    const phKey = openPh.join(' ')
    if (phKey && warned !== phKey) {
      setWarned(phKey)
      return setError(t('In der Mail steht noch {list}. Bitte ersetzen oder noch einmal auf „Senden“ klicken.', { list: openPh.join(', ') }))
    }
    setBusy(true)
    setError(null)
    try {
      const dateien = []
      for (const f of files) dateien.push({ name: f.name, mime: f.type || 'application/octet-stream', data: await readFile(f) })
      // Eigener Text und zitierter Verlauf getrennt, die Signatur kommt dazwischen
      const at = form.marker ? form.text.indexOf(form.marker) : -1
      const ok = await sendMail({
        von: form.von,
        an,
        cc,
        betreff: form.betreff,
        text: at >= 0 ? form.text.slice(0, at) : form.text,
        zitat: at >= 0 ? form.text.slice(at) : '',
        signatur: withSig && sig.status === 'da',
        antwort_auf: d.mail && d.mode !== 'weiter' ? d.mail.id : null,
        dateien,
        ...(track ? { verfolgen: true } : {}),
      })
      setBusy(false)
      if (ok) {
        if (typeof d.onSent === 'function') d.onSent()
        close()
      }
    } catch {
      setBusy(false)
      setError(t('Eine Datei ließ sich nicht lesen. Bitte noch einmal anhängen.'))
    }
  }

  if (!mine.length) {
    return html`<${Modal} title=${title} onClose=${close} footer=${html`<button type="button" class="btn" onClick=${close}>${t('Schließen')}</button>`}>
      <p>${t('Um Mails zu schreiben, verbinde zuerst dein Postfach.')}</p>
      <a class="btn btn-primary" href="#/einstellungen" onClick=${close}>${t('Zu „Postfächer und Kalender“')}</a>
    <//>`
  }
  return html`<${Modal}
    title=${title}
    onClose=${close}
    wide=${true}
    footer=${html`<button type="button" class="btn" onClick=${close}>${t('Abbrechen')}</button>
      <button type="submit" form="mail-compose-form" class="btn btn-primary" disabled=${busy}><${Icon} name="send" size=${18} /> ${busy ? t('Wird gesendet …') : t('Senden')}</button>`}
  >
    <form id="mail-compose-form" class="pf-compose" onSubmit=${submit}>
      ${mine.length > 1
        ? html`<${Field} label=${t('Von')} htmlFor="mc-von">
            <select id="mc-von" value=${form.von} onChange=${(e) => set({ von: e.target.value })}>
              ${mine.map((b) => html`<option value=${b.address}>${b.address}</option>`)}
            </select>
          <//>`
        : html`<p class="muted small">${t('Von {box}', { box: form.von })}</p>`}
      <${Field} label=${t('Empfänger')} htmlFor="mc-an" hint=${t('Mehrere Adressen mit Komma trennen')}>
        <input id="mc-an" list="mc-adressen" value=${form.an} onInput=${(e) => set({ an: e.target.value })} autocomplete="off" />
      <//>
      <datalist id="mc-adressen">${addresses.map((a) => html`<option value=${a}></option>`)}</datalist>
      ${showCc || form.cc
        ? html`<${Field} label=${t('Kopie (Cc)')} htmlFor="mc-cc"><input id="mc-cc" list="mc-adressen" value=${form.cc} onInput=${(e) => set({ cc: e.target.value })} autocomplete="off" /><//>`
        : html`<button type="button" class="link-btn pf-cc" onClick=${() => setShowCc(true)}>${t('Kopie (Cc) hinzufügen')}</button>`}
      <${Field} label=${t('Betreff')} htmlFor="mc-betreff"><input id="mc-betreff" value=${form.betreff} onInput=${(e) => set({ betreff: e.target.value })} /><//>
      <${Field} label=${t('Nachricht')} htmlFor="mc-text">
        <textarea
          id="mc-text"
          ref=${textRef}
          rows="12"
          value=${form.text}
          onInput=${(e) => {
            set({ text: e.target.value })
            rememberCaret(e)
          }}
          onSelect=${rememberCaret}
          onKeyUp=${rememberCaret}
          onClick=${rememberCaret}
        ></textarea>
      <//>
      ${openPh.length > 0 &&
      html`<p class="tpl-open small">
        ${t('Noch auszufüllen: {list}', { list: openPh.join(', ') })}
        ${canFill && html` <button type="button" class="link-btn" onClick=${fillNow}>${t('Jetzt ausfüllen')}</button>`}
      </p>`}
      <div class="pf-signature">
        <label class="check-label">
          <input type="checkbox" checked=${withSig && sig.status === 'da'} disabled=${sig.status !== 'da'} onChange=${(e) => setWithSig(e.target.checked)} />
          ${t('Signatur aus Gmail anhängen')}
        </label>
        ${sig.status === 'laden'
          ? html`<p class="muted small">${t('Signatur wird geladen …')}</p>`
          : sig.status === 'da'
          ? withSig &&
            html`<div class="pf-signature-preview" aria-label=${t('Vorschau der Signatur')}>${sig.text}</div>
              <p class="muted small">${form.marker ? t('In der Mail steht sie mit Logo und Formatierung wie in Gmail, über dem zitierten Verlauf.') : t('In der Mail steht sie mit Logo und Formatierung wie in Gmail.')}</p>`
          : sig.status === 'keine'
          ? html`<p class="muted small">${t('Für {box} ist in Gmail keine Signatur hinterlegt. Du legst sie in Gmail unter „Einstellungen“, „Signatur“ an.', { box: form.von })}</p>`
          : html`<p class="muted small">${t('Die Signatur ließ sich nicht laden, die Mail geht ohne Signatur raus.')} ${sig.text}</p>`}
      </div>
      <div class="pf-track">
        <label class="check-label">
          <input type="checkbox" checked=${track} onChange=${(e) => setTrack(e.target.checked)} />
          ${t('Öffnen und Klicks verfolgen')}
        </label>
        ${track &&
        html`<p class="muted small">${t('Die Mail bekommt ein unsichtbares Bild, Links laufen über das CRM. Ob und wann sie geöffnet oder ein Link angeklickt wurde, siehst nur du an der Mail.')} ${t(SPUR_HINT)}</p>`}
      </div>
      ${d.mode === 'weiter' && attachmentsOf(d.mail || {}).length > 0 && html`<p class="muted small">${t('Die Anhänge der ursprünglichen Mail sind nicht dabei. Häng sie bei Bedarf neu an.')}</p>`}
      <div class="pf-files">
        ${files.map(
          (f, i) => html`<span class="pf-file" key=${i + f.name}>
            <${Icon} name="paperclip" size=${14} /> ${f.name} <span class="muted small">${fmtSize(f.size)}</span>
            <button type="button" class="icon-btn small" aria-label=${t('„{name}“ entfernen', { name: f.name })} onClick=${() => setFiles(files.filter((_, k) => k !== i))}><${Icon} name="x" size=${14} /></button>
          </span>`
        )}
        <input ref=${fileInput} type="file" multiple hidden onChange=${(e) => {
          addFiles(e.target.files)
          e.target.value = ''
        }} />
        <button type="button" class="btn btn-small" onClick=${() => fileInput.current.click()}><${Icon} name="paperclip" size=${16} /> ${t('Datei anhängen')}</button>
        <button type="button" class="btn btn-small" onClick=${onTerminlink}><${Icon} name="calendar" size=${16} /> ${t('Terminlink')}</button>
        <button type="button" class="btn btn-small" aria-expanded=${tplPanel === 'pick'} onClick=${() => setTplPanel(tplPanel === 'pick' ? null : 'pick')}><${Icon} name="note" size=${16} /> ${t('Vorlage')}</button>
        <button type="button" class="btn btn-small" aria-expanded=${tplPanel === 'save'} onClick=${() => setTplPanel(tplPanel === 'save' ? null : 'save')}><${Icon} name="save" size=${16} /> ${t('Als Vorlage speichern')}</button>
        ${files.length > 0 && html`<span class="muted small">${t('zusammen {size} von höchstens 18 MB', { size: fmtSize(total) })}</span>`}
      </div>
      ${tplPanel === 'pick' && html`<${TemplatePicker} onPick=${pickTemplate} onClose=${() => setTplPanel(null)} />`}
      ${tplPanel === 'save' && html`<${SaveAsTemplate} betreff=${plainSubject(form.betreff)} text=${ownText.replace(/\s+$/, '')} onDone=${() => setTplPanel(null)} />`}
      ${linkField &&
      html`<div class="terminlink-field">
        <label class="field-label" for="mc-terminlink">${t('Dein Terminlink')}</label>
        <div class="terminlink-row">
          <input
            id="mc-terminlink"
            ref=${linkRef}
            value=${linkField.value}
            placeholder=${t('https://calendly.com/dein-name')}
            autocomplete="off"
            inputmode="url"
            onInput=${(e) => setLinkField({ ...linkField, value: e.target.value, error: null, focus: false })}
            onKeyDown=${(e) => {
              // Enter speichert und fügt ein, schickt die Mail aber nicht ab. Escape schließt nur dieses Feld.
              if (e.key === 'Enter') {
                e.preventDefault()
                saveTerminlink()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setLinkField(null)
              }
            }}
          />
          <button type="button" class="btn btn-small btn-primary" onClick=${saveTerminlink}>${t('Speichern und einfügen')}</button>
          <button type="button" class="btn btn-small" onClick=${() => setLinkField(null)}>${t('Abbrechen')}</button>
        </div>
        ${linkField.error ? html`<p class="form-error" role="alert">${linkField.error}</p>` : html`<p class="muted small">${t('Zum Beispiel dein Buchungslink bei Calendly. Ändern kannst du ihn unter Einstellungen, „Terminlink“.')}</p>`}
      </div>`}
      ${error && html`<p class="form-error" role="alert">${error}</p>`}
    </form>
  <//>`
}
dialogKinds['mail-compose'] = MailCompose
