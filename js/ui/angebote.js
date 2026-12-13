// Angebote am Deal (81_angebote.sql, Wunsch vom 09.12.2026)
// Abschnitt „Angebote“ im Deal: je Angebot Nummer, Version, Status, Betrag, gültig bis, PDF öffnen,
// „Per Mail senden“ (Mailfenster mit dem PDF als Anhang, danach Status „versendet“) und den Status
// ändern. Angelegt werden Angebote über Claude (Skill „beq-angebot“, Werkzeug angebot_entwurf),
// Nummer, Version und Freigabe-Regeln setzt die Datenbank.
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtDate, fmtEuro, norm } from '../lib/util.js'
import { offersOfCard, setOfferStatus, canEditOffer, offerApprovers, offerNeedsApproval, mailOffer, openCardFile, memberName, myEmail, toast } from '../store.js'
import { t } from '../i18n.js'

export const OFFER_LABELS = {
  entwurf: 'Entwurf',
  freigegeben: 'Freigegeben',
  versendet: 'Versendet',
  angenommen: 'Angenommen',
  abgelehnt: 'Abgelehnt',
  abgelaufen: 'Abgelaufen',
}
export const offerLabel = (status) => t(OFFER_LABELS[status] || status)

// Nächste sinnvolle Status je Stand (Ablauf setzt die Datenbank selbst)
export function nextStatuses(offer, me) {
  const approvers = offerApprovers(offer)
  const mayApprove = !approvers.length || approvers.includes(norm(me))
  switch (offer.status) {
    case 'entwurf':
      return [...(approvers.length && mayApprove ? ['freigegeben'] : []), ...(offerNeedsApproval(offer) && !mayApprove ? [] : ['versendet'])]
    case 'freigegeben':
      return ['versendet', 'entwurf']
    case 'versendet':
      return ['angenommen', 'abgelehnt']
    case 'angenommen':
    case 'abgelehnt':
      return ['versendet']
    default:
      return []
  }
}
// Sonderkondition einer Position als kurzer Text
function positionNote(p) {
  if (p.kategorie === 'aktien') {
    if (p.bonus_sonderpreis_cents != null) return t('Bonus mit Sonderpreis {price} je Aktie', { price: fmtEuro(p.bonus_sonderpreis_cents) })
    if (p.bonus_rabatt_prozent != null) return t('Bonus mit {n} % auf die Staffel', { n: p.bonus_rabatt_prozent })
    if (p.bonus_fest != null) return t('Bonusaktien fest vereinbart')
    return ''
  }
  if (p.rabatt_prozent > 0) return t('{n} % Rabatt', { n: p.rabatt_prozent })
  if (p.listenpreis_cents && p.einzelpreis_cents < p.listenpreis_cents) return t('Sonderpreis {price} statt {list}', { price: fmtEuro(p.einzelpreis_cents), list: fmtEuro(p.listenpreis_cents) })
  return ''
}
const ACTION_LABELS = { freigegeben: 'Freigeben', versendet: 'Als versendet markieren', angenommen: 'Angenommen', abgelehnt: 'Abgelehnt', entwurf: 'Zurück zum Entwurf' }

export const showsOfferSection = (card) => offersOfCard(card.id).length > 0

export function CardOffers({ card }) {
  const list = offersOfCard(card.id)
  const [busy, setBusy] = useState(null)
  if (!list.length) return null
  // Ältere Fassungen derselben Nummer zugeklappt unter der neuesten
  const latest = []
  const older = new Map()
  for (const o of list) {
    if (latest.some((x) => x.nummer === o.nummer)) older.set(o.nummer, [...(older.get(o.nummer) || []), o])
    else latest.push(o)
  }
  const change = async (offer, status) => {
    setBusy(offer.id)
    const saved = await setOfferStatus(offer, status)
    setBusy(null)
    if (saved) toast(t('Angebot {nr}: {status}', { nr: offer.nummer, status: offerLabel(saved.status) }))
  }
  return html`<div class="card-offers">
    <h3 class="deal-section-title" id="deal-sec-offers-t">${t('Angebote')} <span class="count">${latest.length}</span></h3>
    <ul class="offer-list">
      ${latest.map((o) => html`<${OfferRow} key=${o.id} offer=${o} older=${older.get(o.nummer) || []} busy=${busy === o.id} onStatus=${(s) => change(o, s)} />`)}
    </ul>
  </div>`
}

function OfferRow({ offer, older, busy, onStatus }) {
  const [open, setOpen] = useState(false)
  const edit = canEditOffer(offer)
  const next = edit ? nextStatuses(offer, myEmail()) : []
  const waiting = offerNeedsApproval(offer) && ['entwurf'].includes(offer.status)
  const approvers = offerApprovers(offer)
  return html`<li class=${'offer-row offer-' + offer.status}>
    <div class="offer-main">
      <span class="offer-nr">${offer.nummer}${offer.version > 1 ? html` <span class="muted small">${t('Version {n}', { n: offer.version })}</span>` : ''}</span>
      <span class=${'badge offer-badge offer-badge-' + offer.status}>${offerLabel(offer.status)}</span>
      <span class="offer-sum">${fmtEuro(Number(offer.betrag_cents) || 0)}</span>
    </div>
    <div class="muted small offer-meta">
      ${offer.gueltig_bis ? t('gültig bis {date}', { date: fmtDate(offer.gueltig_bis) }) : ''}
      ${offer.owner ? html` · ${t('von {name}', { name: memberName(offer.owner) || offer.owner })}` : ''}
      ${offer.empfaenger_email ? html` · ${t('an {to}', { to: offer.empfaenger_email })}` : ''}
    </div>
    ${waiting &&
    html`<p class="muted small offer-wait">${t(offer.sonderkondition ? 'Mit Sonderkondition: geht erst nach Freigabe durch {names} raus.' : 'Mit Aktien: geht erst nach Freigabe durch {names} raus.', { names: approvers.map((a) => memberName(a) || a).join(t(' oder ')) })}</p>`}
    ${offer.freigegeben_at && offer.freigegeben_von && (offer.sonderkondition || approvers.length > 0) &&
    html`<p class="muted small offer-approved">${t('Freigegeben von {name} am {date}, gilt für Version {n}', { name: memberName(offer.freigegeben_von) || offer.freigegeben_von, date: fmtDate(offer.freigegeben_at), n: offer.version })}</p>`}
    <div class="offer-actions">
      ${offer.datei_pfad &&
      html`<button type="button" class="btn btn-small" onClick=${() => openCardFile(offer.datei_pfad)}><${Icon} name="paperclip" size=${16} /> ${t('PDF öffnen')}</button>`}
      ${edit && offer.datei_pfad && !waiting && ['entwurf', 'freigegeben', 'versendet'].includes(offer.status) &&
      html`<button type="button" class="btn btn-small" onClick=${() => mailOffer(offer)}><${Icon} name="send" size=${16} /> ${t('Per Mail senden')}</button>`}
      ${offer.gmail_link && html`<a class="btn btn-small" href=${offer.gmail_link} target="_blank" rel="noopener noreferrer">${t('In Gmail öffnen')}</a>`}
      ${next.map((s) => html`<button type="button" class="btn btn-small" disabled=${busy} onClick=${() => onStatus(s)}>${t(ACTION_LABELS[s])}</button>`)}
    </div>
    ${!offer.datei_pfad && html`<p class="muted small">${t('Das PDF liegt noch nicht am Deal.')}</p>`}
    ${(offer.positionen || []).length > 0 &&
    html`<button type="button" class="link-btn small" aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(!open)}>${open ? t('Positionen ausblenden') : t('Positionen anzeigen')}</button>`}
    ${open &&
    html`<ul class="offer-positions">
      ${offer.positionen.map(
        (p) => html`<li>
          ${p.option ? html`<span class="muted small">${t('Option {o}', { o: p.option })}: </span>` : ''}
          ${p.menge} × ${p.name}${p.bonus ? html` <span class="muted small">${t('plus {n} Bonusaktien', { n: p.bonus })}</span>` : ''}
          ${positionNote(p) && html` <span class="muted small">${positionNote(p)}</span>`}
          <span class="offer-pos-sum">${fmtEuro(Number(p.betrag_cents) || 0)}</span>
        </li>`
      )}
    </ul>`}
    ${older.length > 0 &&
    html`<p class="muted small">${t('Frühere Fassungen: {list}', { list: older.map((o) => t('Version {n} ({status})', { n: o.version, status: offerLabel(o.status) })).join(', ') })}</p>`}
  </li>`
}
