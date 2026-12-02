// Links auf die eigene App (Wunsch vom 02.12.2026, „Deal teilen“): Adresse eines Deals bauen und
// Links in Texten (Chat, Notizen) erkennen, die auf diese App zeigen. Solche Links öffnen sich in
// der App selbst (kein neuer Tab), ein Deal-Link heißt „Deal: <Titel>“ und öffnet den Deal über
// der aktuellen Seite. Fremde Links bleiben wie bisher (neuer Tab).
// Genutzt von LinkText (ui/common.js) und den Notiz- und Chat-Texten (ui/mentions.js).
import { html } from '../lib/preact.js'
import { getCard } from '../store.js'
import { openCard } from '../router.js'
import { t } from '../i18n.js'

// Pfad der App ohne „index.html“, damit beide Schreibweisen als dieselbe App gelten
function basePath(pathname) {
  return String(pathname || '/').replace(/index\.html$/, '')
}

// Volle Adresse eines Deals, wie router.js sie liest: #/board/<Pipeline>?karte=<Deal>
export function dealUrl(card) {
  return location.origin + basePath(location.pathname) + '#/board/' + card.project_id + '?karte=' + card.id
}

// Zeigt href auf diese App? Dann { hash, cardId }, sonst null.
export function appLinkTarget(href) {
  let u
  try {
    u = new URL(href)
  } catch {
    return null
  }
  if (u.origin !== location.origin || basePath(u.pathname) !== basePath(location.pathname)) return null
  if (!u.hash.startsWith('#/')) return null
  const query = u.hash.split('?')[1] || ''
  const cardId = new URLSearchParams(query).get('karte')
  return { hash: u.hash, cardId: cardId || null }
}

// Ein Teil aus splitLinks(): Text bleibt Text, Links werden zu <a>
export function LinkPart(p) {
  if (typeof p === 'string') return p
  const own = appLinkTarget(p.href)
  if (!own) return html`<a href=${p.href} title=${p.title || p.href} target="_blank" rel="noopener noreferrer">${p.text}</a>`
  const card = own.cardId ? getCard(own.cardId) : null
  const label = own.cardId ? (card ? t('Deal: {titel}', { titel: card.title }) : t('Deal öffnen')) : p.text
  // Deal, den ich sehe: über der aktuellen Seite öffnen (Schließen führt zurück, zum Beispiel in den Chat)
  const onClick = card
    ? (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
        e.preventDefault()
        openCard(card.id)
      }
    : undefined
  return html`<a class=${'app-link' + (own.cardId ? ' deal-link' : '')} href=${own.hash} title=${card ? card.title : p.title || p.href} onClick=${onClick}>${label}</a>`
}
