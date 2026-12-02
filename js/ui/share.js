// Deal teilen (Wunsch vom 02.12.2026): „Hey, das hier muss noch bearbeitet werden“.
// Knopf „Teilen“ im Deal-Fenster (ui/card.js) öffnet diesen Dialog:
//   - An Kollegen schicken: je Person eine Direktnachricht im Chat (openDirect(), sendMessage()
//     aus js/chat.js) mit dem eigenen Satz und der Adresse des Deals. Der Chat schickt dazu wie
//     immer die Mitteilung aufs Handy. Gäste sehen diesen Teil nicht.
//   - Link kopieren (Zwischenablage), am Handy zusätzlich „Teilen …“ über das Teilen-Menü des
//     Geräts. Geht die Zwischenablage nicht, steht die Adresse markiert in einem Feld.
// Die Adresse öffnet nur, wer den Deal im CRM sehen darf. Links auf die App zeigt der Chat als
// „Deal: <Titel>“ (ui/applink.js).
import { html, useState, useRef, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { matches } from '../lib/util.js'
import { state, getCard, isGuest, closeDialog, openDialog, toast } from '../store.js'
import { openDirect, sendMessage, chatErrorText } from '../chat.js'
import { Modal, Field, dialogKinds } from './common.js'
import { PersonChecks, teamPeople } from './chat.js'
import { dealUrl } from './applink.js'
import { t } from '../i18n.js'

const MAX_TEXT = 3500

export const openShare = (cardId) => openDialog({ kind: 'deal-teilen', cardId })

// Text der Nachricht: eigener Satz, darunter die Adresse
export function shareMessage(note, url) {
  const text = String(note || '').trim()
  return text ? text + '\n' + url : url
}

function ShareDialog({ d }) {
  const card = getCard(d.cardId)
  const [people, setPeople] = useState([])
  const [note, setNote] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [showUrl, setShowUrl] = useState(false)
  const urlRef = useRef(null)
  useEffect(() => {
    if (showUrl && urlRef.current) {
      urlRef.current.focus()
      urlRef.current.select()
    }
  }, [showUrl])
  if (!card) return null
  const url = dealUrl(card)
  const canSend = !isGuest() && state.chat.available
  const all = canSend ? teamPeople() : []
  const shown = query.trim() ? all.filter((p) => matches(query, p.name, p.email) || people.includes(p.email)) : all
  const canNativeShare = typeof navigator.share === 'function'

  const send = async (e) => {
    e.preventDefault()
    if (!people.length || busy) return
    setBusy(true)
    const text = shareMessage(note, url)
    const done = []
    try {
      for (const email of people) {
        const raumId = await openDirect(email)
        if (await sendMessage(raumId, text, [])) done.push(email)
      }
    } catch (err) {
      toast(chatErrorText(err), { error: true })
    }
    setBusy(false)
    if (done.length) {
      const names = all.filter((p) => done.includes(p.email)).map((p) => p.name)
      toast(t('Geschickt an {namen}.', { namen: names.join(', ') }))
    }
    if (done.length === people.length) closeDialog()
    else setPeople(people.filter((p) => !done.includes(p)))
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast(t('Link kopiert.'))
    } catch {
      setShowUrl(true)
    }
  }

  const nativeShare = async () => {
    try {
      await navigator.share({ title: card.title, url })
    } catch (err) {
      // Abbrechen im Teilen-Menü ist kein Fehler
      if (err && err.name !== 'AbortError') setShowUrl(true)
    }
  }

  return html`<${Modal} title="Deal teilen" onClose=${closeDialog} cls="share-dialog">
    <p class="share-title"><strong>${card.title}</strong></p>
    ${canSend &&
    html`<form onSubmit=${send} class="share-send">
      <h3 class="share-head">${t('An Kollegen schicken')}</h3>
      ${all.length > 8 &&
      html`<input
        type="search"
        class="share-search"
        placeholder=${t('Person suchen')}
        aria-label=${t('Person suchen')}
        value=${query}
        onInput=${(e) => setQuery(e.target.value)}
        onKeyDown=${(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
      />`}
      <${PersonChecks} people=${shown} value=${people} onChange=${setPeople} idPrefix="teilen-p-" />
      <${Field} label="Nachricht (optional)" htmlFor="teilen-text">
        <textarea
          id="teilen-text"
          rows="3"
          maxlength=${MAX_TEXT}
          placeholder=${t('Kannst du dir das ansehen und weiter bearbeiten?')}
          value=${note}
          onInput=${(e) => setNote(e.target.value)}
        ></textarea>
      <//>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary" disabled=${!people.length || busy}>
          <${Icon} name="send" size=${16} /> ${busy ? t('Wird geschickt …') : people.length > 1 ? t('An {n} schicken', { n: people.length }) : t('Schicken')}
        </button>
      </div>
    </form>`}
    <div class="share-link">
      <h3 class="share-head">${t('Link')}</h3>
      <div class="share-link-actions">
        <button type="button" class="btn" onClick=${copy}><${Icon} name="copy" size=${16} /> ${t('Link kopieren')}</button>
        ${canNativeShare && html`<button type="button" class="btn" onClick=${nativeShare}><${Icon} name="external" size=${16} /> ${t('Teilen …')}</button>`}
      </div>
      ${showUrl &&
      html`<input ref=${urlRef} class="share-url" readonly value=${url} aria-label=${t('Adresse des Deals')} onFocus=${(e) => e.target.select()} />
        <p class="field-hint">${t('Die Zwischenablage ist hier gesperrt. Markiere die Adresse und kopiere sie selbst.')}</p>`}
    </div>
    <p class="muted share-hint">${t('Den Deal sieht nur, wer im CRM Zugriff darauf hat.')}</p>
  <//>`
}

dialogKinds['deal-teilen'] = ShareDialog
