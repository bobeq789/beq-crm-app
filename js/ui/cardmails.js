// Abschnitt „Mails“ im Deal (Wunsch und Entscheidung vom 08.12.2026: „Verlauf + Mail-Abschnitt“).
// Zeigt die Mails mit dem Kontakt des Deals, gesendet und eingegangen. Ein Klick klappt die Mail
// darunter auf (MailBody aus emails.js), von dort geht es ins Postfach.
// Nur Mails aus Postfächern, die die Person selbst nutzt (eigene und gemeinsame, 17 und 58), weil
// die Datenbank andere gar nicht liefert. Betreff und Absender stehen für alle im Verlauf
// (76_mail_verlauf.sql, 78_mail_eingang.sql).
// Ohne Kontakt in einer Sales-Pipeline: Hinweis, dass keine Mails zugeordnet werden, mit Sprung
// zum Feld „Kontakt“.
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDateTime, firstName } from '../lib/util.js'
import { emailsOfPersons, getPerson, memberName, personByEmail } from '../store.js'
import { MailBody } from './emails.js'
import { t } from '../i18n.js'

const SHOW = 5

// Ob der Abschnitt erscheint: mit Kontakt immer, ohne nur in Sales-Pipelines (dort braucht es ihn)
export const showsMailSection = (card, project) => !!card && (!!card.person_id || (project && project.bereich === 'sales'))
export const cardMails = (card) => (card && card.person_id ? emailsOfPersons([card.person_id]) : [])

const nameOf = (address) => {
  const p = personByEmail(address)
  return (p && p.name) || firstName(memberName(address)) || address
}

function MailRow({ m }) {
  const [open, setOpen] = useState(false)
  const out = m.direction === 'out'
  const other = out ? (m.to_emails || []).map(nameOf).slice(0, 2).join(', ') : m.from_name || nameOf(m.from_email)
  return html`<li class=${open ? 'open' : ''}>
    <button type="button" class="cm-row" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      <${Icon} name=${out ? 'send' : 'mail'} size=${14} />
      <span class="cm-main">
        <span class="cm-subject">${m.subject || t('ohne Betreff')}</span>
        <span class="muted small">${out ? t('gesendet an {name}', { name: other }) : t('erhalten von {name}', { name: other })}${m.attachments && m.attachments.length ? ' · ' + (m.attachments.length === 1 ? t('1 Anhang') : t('{n} Anhänge', { n: m.attachments.length })) : ''}</span>
      </span>
      <span class="muted small cm-when">${fmtDateTime(m.sent_at)}</span>
    </button>
    ${open && html`<div class="cm-body"><${MailBody} mail=${m} postfachLink=${true} /></div>`}
  </li>`
}

export function CardMails({ card }) {
  const [all, setAll] = useState(false)
  if (!card.person_id) {
    const pick = () => {
      const el = document.getElementById('card-person')
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setTimeout(() => el.focus(), 300)
    }
    return html`<h3 class="deal-section-title" id="deal-sec-mails-t">${t('Mails')}</h3>
      <div class="cm-hint">
        <${Icon} name="contacts" size=${16} />
        <span>${t('Dieser Deal hat keinen Kontakt. Mails werden erst zugeordnet, wenn ein Kontakt eingetragen ist.')}</span>
        <button type="button" class="btn btn-small" onClick=${pick}>${t('Kontakt wählen')}</button>
      </div>`
  }
  const list = cardMails(card)
  const person = getPerson(card.person_id)
  const shown = all ? list : list.slice(0, SHOW)
  return html`<h3 class="deal-section-title" id="deal-sec-mails-t">${t('Mails')}</h3>
    ${list.length
      ? html`<ul class="cm-list">${shown.map((m) => html`<${MailRow} key=${m.id} m=${m} />`)}</ul>
          ${list.length > SHOW &&
          html`<button type="button" class="link-btn small" onClick=${() => setAll(!all)}>${all ? t('Weniger anzeigen') : t('Alle {n} anzeigen', { n: list.length })}</button>`}`
      : html`<p class="muted small">${t('Keine Mails mit {name} in deinen Postfächern.', { name: (person && person.name) || t('dem Kontakt') })}</p>`}
    <p class="muted small cm-note">${t('Hier stehen Mails aus deinen Postfächern. Betreff und Absender sehen alle mit dem Deal im Verlauf.')}</p>`
}
