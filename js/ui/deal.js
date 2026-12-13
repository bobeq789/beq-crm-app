// Bereich „Deal“ in der Aufgabe: Wert (netto, Euro), Status, Abschluss, Wahrscheinlichkeit
// und Produktzeilen aus dem Katalog. Nur für das Team, und nur wer die Zahlen sehen darf
// (eigene Deals, als Teamlead die des Teams, als Admin alle). Regeln in 08_sales.sql.
import { html, useState, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { fmtEuro, firstName, norm, fmtDate, todayStr } from '../lib/util.js'
import { catalogPrice, byAmount, limitProblem, quantityForAmount, limitRange, categorySums } from '../lib/catalog.js'
import { itemTotal, closedDealMove } from '../data/rules.js'
import {
  isGuest,
  myEmail,
  memberName,
  dealOf,
  dealItems,
  activeProducts,
  productCategories,
  salesPeople,
  canEditSales,
  canGiveSpecialPrice,
  cardDealOwner,
  syncDealValue,
  insert,
  update,
  remove,
  confirmDialog,
  toast,
  getStage,
  state,
  openActivitiesOfCard,
} from '../store.js'
import { Field } from './common.js'
import { t, stageLabel, locale } from '../i18n.js'

const STATUS = [
  { value: 'offen', label: 'Offen' },
  { value: 'gewonnen', label: 'Gewonnen' },
  { value: 'verloren', label: 'Verloren' },
]

// „9800“, „9.800“, „9.800,50“ oder „9800.5“ in Cent
export function parseEuro(text) {
  let t = String(text || '').replace(/[€\s]/g, '')
  if (!t) return 0
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const v = Number(t)
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null
}
function euroInput(cents) {
  const v = Number(cents || 0) / 100
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',')
}

export function CardDeal({ card }) {
  if (isGuest()) return null
  const deal = dealOf(card.id)
  if (!deal) return html`<${NoDeal} card=${card} />`
  // Mit Sales-Einblick (72_sales_einblick.sql) sieht man fremde Werte, ändert sie aber nicht
  return canEditSales(deal.owner) ? html`<${DealEditor} card=${card} deal=${deal} />` : html`<${DealReadOnly} deal=${deal} />`
}

// Nur lesen: Wert, Status, Abschluss und Produkte eines Deals, den eine andere Person führt
function DealReadOnly({ deal }) {
  const items = dealItems(deal.id)
  const status = STATUS.find((s) => s.value === deal.status)
  return html`<section class="deal deal-readonly">
    <div class="deal-head">
      <h3 class="section-title">${t('Wert und Status')}</h3>
      <div class="deal-value">
        <strong>${fmtEuro(deal.value_cents)}</strong>
        <span class="muted small">${t('netto')}</span>
      </div>
    </div>
    <dl class="deal-ro-props">
      <div><dt>${t('Status')}</dt><dd>${status ? t(status.label) : deal.status}</dd></div>
      <div><dt>${t('Besitzer')}</dt><dd>${memberName(deal.owner)}</dd></div>
      ${deal.status === 'offen'
        ? html`${deal.expected_close && html`<div><dt>${t('Erwarteter Abschluss')}</dt><dd>${fmtDate(deal.expected_close)}</dd></div>`}
            ${deal.probability != null && html`<div><dt>${t('Wahrscheinlichkeit')}</dt><dd>${deal.probability} %</dd></div>`}`
        : deal.closed_at && html`<div><dt>${t(deal.status === 'gewonnen' ? 'Gewonnen am' : 'Verloren am')}</dt><dd>${fmtDate(deal.closed_at)}</dd></div>`}
      ${deal.status === 'verloren' && deal.lost_reason && html`<div><dt>${t('Verlustgrund')}</dt><dd>${deal.lost_reason}</dd></div>`}
    </dl>
    ${items.length > 0 &&
    html`<ul class="deal-items deal-items-ro">
      ${items.map(
        (i) => html`<li key=${i.id} class="deal-item"><span class="deal-item-name">${Number(i.quantity)} × ${i.name}</span><strong class="deal-item-sum">${fmtEuro(itemTotal(i))}</strong></li>`
      )}
    </ul>`}
    <p class="muted small">${t('Nur lesen. Ändern kann {name}, der Teamlead oder ein Admin.', { name: firstName(memberName(deal.owner)) })}</p>
  </section>`
}

function NoDeal({ card }) {
  // Gibt es einen Deal, den ich nicht sehen darf? Dann nur den Besitzer nennen.
  const [owner, setOwner] = useState(undefined)
  useEffect(() => {
    let stale = false
    cardDealOwner(card.id).then((o) => !stale && setOwner(o || null))
    return () => {
      stale = true
    }
  }, [card.id])
  // Nur Personen, für die ich Werte anlegen darf (Sales-Einblick gibt nur Lesen)
  const people = salesPeople().filter((p) => canEditSales(p.email))
  const create = async () => {
    const assignee = card.assignee && people.find((p) => norm(p.email) === norm(card.assignee))
    const stage = getStage(card.stage_id)
    const saved = await insert('deals', {
      card_id: card.id,
      owner: (assignee ? assignee.email : myEmail()).toLowerCase(),
      status: 'offen',
      probability: stage && stage.probability != null ? stage.probability : null,
    })
    if (saved) toast(t('Wert und Status angelegt'))
  }
  return html`<section class="deal">
    <h3 class="section-title">${t('Wert und Status')}</h3>
    ${owner === undefined
      ? html`<p class="muted small">${t('Wird geladen …')}</p>`
      : owner
        ? html`<p class="muted small">
            ${t('Wert und Status dieses Deals führt {name}. Die Zahlen sehen nur {first} selbst, der Teamlead und die Admins.', { name: memberName(owner), first: firstName(memberName(owner)) })}
          </p>`
        : html`<p class="muted small">${t('Noch kein Wert. Mit Wert und Status zählt dieser Deal in „Sales“ mit Produkten und Abschluss.')}</p>
            <button type="button" class="btn" onClick=${create}><${Icon} name="plus" size=${16} /> ${t('Wert eintragen')}</button>`}
  </section>`
}

// Grenzen je Deal (74_produkt_grenzen.sql): Text für eine verletzte Grenze aus limitProblem()
function limitText(hit) {
  const v = { name: hit.name, grenze: fmtEuro(hit.grenze), summe: fmtEuro(hit.summe) }
  return hit.art === 'min'
    ? t('{name}: mindestens {grenze} je Deal, hier {summe}. Bitte die Menge erhöhen oder die Zeile entfernen.', v)
    : t('{name}: höchstens {grenze} je Deal, hier {summe}. Bitte die Menge verringern.', v)
}
// „100.000 bis 200.000 € je Deal“, „ab 200.000 € je Deal“, „höchstens 100.000 € je Deal“
function rangeText(cat) {
  const r = limitRange(cat)
  if (!r || (r.min === null && r.max === null)) return ''
  if (r.min !== null && r.max !== null) return t('{min} bis {max} je Deal', { min: fmtEuro(r.min), max: fmtEuro(r.max) })
  if (r.min !== null) return t('ab {min} je Deal', { min: fmtEuro(r.min) })
  return t('höchstens {max} je Deal', { max: fmtEuro(r.max) })
}
// Eintrag in der Produktauswahl mit dem Preis von heute
function productOption(p, day) {
  const price = catalogPrice(p, day)
  if (byAmount(p)) {
    return price
      ? `${p.name} (${t('ab {price} je Stück', { price: fmtEuro(price) })})`
      : `${p.name} (${t('heute kein Preis')})`
  }
  return `${p.name} (${fmtEuro(price ?? p.price_cents)})`
}

function DealEditor({ card, deal }) {
  const items = dealItems(deal.id)
  const people = salesPeople().filter((p) => canEditSales(p.email))
  const products = activeProducts()
  const cats = productCategories()
  const today = todayStr()
  const catOf = (p) => cats.find((c) => c.id === (p && p.kategorie))
  // Partizipationsscheine und Aktien: erst den Betrag fragen (Produkt in „pending“)
  const [pending, setPending] = useState(null)
  const [amount, setAmount] = useState('')
  const pendingProduct = pending && products.find((p) => p.id === pending)
  const [value, setValue] = useState(euroInput(deal.value_cents))
  const [reason, setReason] = useState(deal.lost_reason || '')
  useEffect(() => setValue(euroInput(deal.value_cents)), [deal.value_cents])
  useEffect(() => setReason(deal.lost_reason || ''), [deal.id, deal.lost_reason])
  const set = (patch) => update('deals', deal.id, patch)
  // Gewonnen oder verloren schiebt die Aufgabe nach „Erledigt“ (28_deal_abschluss.sql), das sagt die App dazu
  const setStatus = async (s) => {
    const move = closedDealMove(state.db, deal, { ...deal, status: s.value })
    const saved = await set({ status: s.value })
    if (saved && move) {
      const stage = getStage(move.stageId)
      // Offene Aktivitäten halten die Aufgabe aus dem Archiv (24_archiv.sql)
      const later = openActivitiesOfCard(card.id).length
        ? t('Ins Archiv kommt er, sobald seine offenen Aktivitäten erledigt sind und er 30 Tage nicht geändert wurde.')
        : t('Nach 30 Tagen ohne Änderung kommt er ins Archiv.')
      const what = { offen: 'Deal offen.', gewonnen: 'Deal gewonnen.', verloren: 'Deal verloren.' }[s.value]
      toast(`${t(what)} ${t('Er steht jetzt in „{stage}“.', { stage: stage ? stageLabel(stage.name) : t('Erledigt') })} ${later}`)
    }
  }

  const places = items.reduce((s, i) => s + Number(i.quantity) * Number(i.places || 0), 0)
  const bonus = items.reduce((s, i) => s + Number(i.quantity) * Number(i.bonus_places || 0), 0)

  const saveValue = () => {
    const cents = parseEuro(value)
    if (cents === null) {
      toast(t('Bitte einen Betrag in Euro eingeben, zum Beispiel 9.800.'), { error: true })
      setValue(euroInput(deal.value_cents))
    } else if (cents !== Number(deal.value_cents)) set({ value_cents: cents })
  }
  // Grenzen vor dem Speichern prüfen, die Datenbank prüft dieselbe Regel noch einmal
  const allowed = (next) => {
    const hit = limitProblem(next, state.db.products, cats)
    if (hit) toast(limitText(hit), { error: true })
    return !hit
  }
  const newRow = (p, quantity, price) => ({
    deal_id: deal.id,
    product_id: p.id,
    name: p.name,
    quantity,
    unit_price_cents: price,
    discount_percent: 0,
    places: p.places,
    bonus_places: p.bonus_places,
    sort: Math.max(0, ...items.map((i) => i.sort)) + 1,
  })
  const addRow = async (row) => {
    if (!allowed([...items, row])) return false
    const saved = await insert('deal_items', row)
    if (saved) syncDealValue(deal.id)
    return !!saved
  }
  const addItem = async (productId) => {
    const p = products.find((x) => x.id === productId)
    if (!p) return
    if (byAmount(p)) {
      setAmount('')
      setPending(p.id)
      return
    }
    await addRow(newRow(p, 1, catalogPrice(p, today) ?? p.price_cents))
  }
  const amountCents = parseEuro(amount)
  const amountPlan = pendingProduct && amountCents > 0 ? quantityForAmount(pendingProduct, today, amountCents, catOf(pendingProduct)) : null
  const addAmount = async () => {
    const p = pendingProduct
    if (!p) return
    if (!(amountCents > 0)) {
      toast(t('Bitte einen Betrag in Euro eingeben, zum Beispiel 100.000.'), { error: true })
      return
    }
    if (!amountPlan) {
      const r = limitRange(catOf(p))
      toast(
        r && r.min !== null && amountCents < r.min
          ? t('{name}: mindestens {grenze} je Deal.', { name: catOf(p).name, grenze: fmtEuro(r.min) })
          : t('Für {name} gibt es heute für diesen Betrag keinen Preis.', { name: p.name }),
        { error: true }
      )
      return
    }
    if (await addRow(newRow(p, amountPlan.quantity, amountPlan.price))) setPending(null)
  }
  const changeItem = async (item, patch) => {
    if (!allowed(items.map((i) => (i.id === item.id ? { ...i, ...patch } : i)))) return false
    if (await update('deal_items', item.id, patch)) syncDealValue(deal.id)
    return true
  }
  const removeItem = async (item) => {
    if (!allowed(items.filter((i) => i.id !== item.id))) return
    if (await remove('deal_items', item.id)) syncDealValue(deal.id)
  }
  // Summe je Kategorie dieses Deals mit ihren Grenzen, und ob ein älterer Stand eine verletzt
  const sums = categorySums(items, state.db.products)
  const limitLines = cats.filter((c) => sums[c.id] > 0)
  const legacyHit = limitProblem(items, state.db.products, cats)
  const removeDeal = async () => {
    const ok = await confirmDialog({
      title: t('Wert und Status entfernen?'),
      text: t('Wert, Produkte und Status dieses Deals sind danach weg. Der Deal selbst bleibt.'),
      confirmLabel: t('Entfernen'),
      danger: true,
    })
    if (ok && (await remove('deals', deal.id))) toast(t('Wert und Status entfernt'))
  }

  return html`<section class="deal">
    <div class="deal-head">
      <h3 class="section-title">${t('Wert und Status')}</h3>
      <div class="deal-value">
        <strong>${fmtEuro(deal.value_cents)}</strong>
        <span class="muted small">${t('netto')}</span>
      </div>
    </div>

    <${Field} label="Status">
      <div class="chips" role="group" aria-label=${t('Status des Deals')}>
        ${STATUS.map(
          (s) => html`<button
            type="button"
            class=${'chip-btn' + (deal.status === s.value ? ' active' : '')}
            aria-pressed=${deal.status === s.value}
            onClick=${() => deal.status !== s.value && setStatus(s)}
          >
            ${t(s.label)}
          </button>`
        )}
      </div>
    <//>
    ${deal.status === 'verloren' &&
    html`<${Field} label="Verlustgrund" htmlFor="deal-reason">
      <input
        id="deal-reason"
        value=${reason}
        placeholder=${t('zum Beispiel Budget, anderer Anbieter, kein Bedarf')}
        onInput=${(e) => setReason(e.target.value)}
        onBlur=${() => reason.trim() !== (deal.lost_reason || '') && set({ lost_reason: reason.trim() || null })}
      />
    <//>`}

    <div class="field-grid">
      ${people.length > 1 &&
      html`<${Field} label="Besitzer" htmlFor="deal-owner">
        <select id="deal-owner" value=${deal.owner} onChange=${(e) => set({ owner: e.target.value })}>
          ${people.map((p) => html`<option value=${p.email.toLowerCase()}>${p.name}</option>`)}
          ${!people.some((p) => norm(p.email) === norm(deal.owner)) && html`<option value=${deal.owner}>${memberName(deal.owner)}</option>`}
        </select>
      <//>`}
      ${deal.status === 'offen'
        ? html`<${Field} label="Erwarteter Abschluss" htmlFor="deal-expected">
              <input id="deal-expected" type="date" value=${deal.expected_close || ''} onChange=${(e) => set({ expected_close: e.target.value || null })} />
            <//>
            <${Field} label="Wahrscheinlichkeit in %" htmlFor="deal-prob">
              <input
                id="deal-prob"
                type="number"
                min="0"
                max="100"
                step="5"
                inputmode="numeric"
                value=${deal.probability ?? ''}
                placeholder=${t('[offen]')}
                onChange=${(e) => {
                  const v = e.target.value === '' ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value))))
                  set({ probability: Number.isFinite(v) ? v : null })
                }}
              />
            <//>`
        : html`<${Field} label=${deal.status === 'gewonnen' ? 'Gewonnen am' : 'Verloren am'} htmlFor="deal-closed">
            <input id="deal-closed" type="date" value=${deal.closed_at || ''} onChange=${(e) => e.target.value && set({ closed_at: e.target.value })} />
          <//>`}
    </div>

    <h4 class="deal-sub">${t('Produkte')}</h4>
    ${items.length > 0 &&
    html`<ul class="deal-items">
      ${items.map((i) => {
        // Sonderkonditionen nur mit Merkmal (83_sonderkonditionen.sql): JVP und Partizipationsscheine
        // über Preis und Rabatt, Aktien nur über die Bonusaktien
        const p = state.db.products.find((x) => x.id === i.product_id)
        const kind = p ? p.kategorie || 'jvp' : null
        const special = !!kind && ['jvp', 'ps', 'aktien'].includes(kind) && canGiveSpecialPrice()
        return html`<${ItemRow} key=${i.id} item=${i} kind=${kind} special=${special} onChange=${(patch) => changeItem(i, patch)} onRemove=${() => removeItem(i)} />`
      })}
    </ul>`}
    ${limitLines.length > 0 &&
    html`<ul class="deal-limits">
      ${limitLines.map((c) => html`<li class="muted small">${t('{name} zusammen {sum}', { name: c.name, sum: fmtEuro(sums[c.id]) })}${rangeText(c) ? ` (${rangeText(c)})` : ''}</li>`)}
    </ul>`}
    ${legacyHit && html`<p class="deal-limit-warn small" role="alert">${limitText(legacyHit)}</p>`}
    ${pendingProduct &&
    html`<div class="deal-amount">
      <label class="deal-amount-label" for="deal-amount">${t('Betrag für {name} in Euro, netto', { name: pendingProduct.name })}</label>
      <div class="deal-amount-row">
        <input
          id="deal-amount"
          inputmode="decimal"
          autofocus
          value=${amount}
          placeholder=${rangeText(catOf(pendingProduct)) || t('zum Beispiel 100.000')}
          onInput=${(e) => setAmount(e.target.value)}
          onKeyDown=${(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addAmount()
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              setPending(null)
            }
          }}
        />
        <button type="button" class="btn btn-primary" onClick=${addAmount}>${t('Hinzufügen')}</button>
        <button type="button" class="btn" onClick=${() => setPending(null)}>${t('Abbrechen')}</button>
      </div>
      <p class="muted small">
        ${amountPlan && amountPlan.bonus > 0
          ? t('{n} Stück zu {price}, zusammen {sum}, dazu {bonus} Bonusaktien', { n: amountPlan.quantity.toLocaleString(locale()), price: fmtEuro(amountPlan.price), sum: fmtEuro(amountPlan.total), bonus: amountPlan.bonus.toLocaleString(locale()) })
          : amountPlan
          ? t('{n} Stück zu {price}, zusammen {sum}', { n: amountPlan.quantity.toLocaleString(locale()), price: fmtEuro(amountPlan.price), sum: fmtEuro(amountPlan.total) })
          : rangeText(catOf(pendingProduct))
            ? t('Erlaubt: {range}. Die Stückzahl rechnet das CRM.', { range: rangeText(catOf(pendingProduct)) })
            : t('Die Stückzahl rechnet das CRM.')}
      </p>
    </div>`}
    <div class="deal-add">
      <select aria-label=${t('Produkt hinzufügen')} value="" onChange=${(e) => e.target.value && addItem(e.target.value)}>
        <option value="">${t('Produkt hinzufügen …')}</option>
        ${products.map((p) => html`<option value=${p.id} disabled=${byAmount(p) && !catalogPrice(p, today)}>${productOption(p, today)}</option>`)}
      </select>
      <button type="button" class="btn" onClick=${offerSoon}><${Icon} name="file" size=${16} /> ${t('Angebot erstellen')}</button>
    </div>
    ${items.length === 0
      ? html`<${Field} label="Wert in Euro, netto" htmlFor="deal-value" hint="Ohne Produkte gibst du den Wert direkt ein. Mit Produkten ergibt er sich aus den Zeilen.">
          <input id="deal-value" inputmode="decimal" value=${value} onInput=${(e) => setValue(e.target.value)} onBlur=${saveValue} />
        <//>`
      : places + bonus > 0 &&
        html`<p class="muted small">${t('{n} Netzwerkplätze', { n: places + bonus })}${bonus > 0 ? ' ' + t('({paid} bezahlt, {free} gratis)', { paid: places, free: bonus }) : ''}</p>`}

    <div class="deal-foot">
      <span class="muted small">${people.length > 1 ? '' : t('Besitzer: {name}', { name: memberName(deal.owner) })}</span>
      <button type="button" class="btn btn-danger-text" onClick=${removeDeal}><${Icon} name="trash" size=${16} /> ${t('Wert und Status entfernen')}</button>
    </div>
  </section>`
}

// Angebot aus den Produkten (Wunsch vom 06.12.2026): PDF und Mail-Entwurf über den Dienst „angebot“.
// Bis der Dienst eingespielt ist, sagt der Knopf nur „Kommt bald“.
function offerSoon() {
  toast(t('Kommt bald: Aus den Produkten entsteht hier ein Angebot als PDF mit Mail-Entwurf. Bis dahin erstellst du Angebote im Chat mit Claude.'))
}

// Bonusaktien mit Sonderkondition: Sonderpreis je Aktie, Rabatt auf den Staffelpreis oder feste Zahl
const BONUS_MODES = { preis: 'Sonderpreis je Aktie €', rabatt: 'Rabatt auf Staffel %', fest: 'Bonusaktien fest' }
const bonusModeOf = (i) => (i.bonus_fest != null ? 'fest' : i.bonus_preis_cents != null ? 'preis' : i.bonus_rabatt_prozent != null ? 'rabatt' : '')
const bonusValueOf = (i) =>
  i.bonus_fest != null ? String(i.bonus_fest) : i.bonus_preis_cents != null ? euroInput(i.bonus_preis_cents) : i.bonus_rabatt_prozent != null ? String(Number(i.bonus_rabatt_prozent)) : ''
function BonusEditor({ item, onChange }) {
  const [mode, setMode] = useState(bonusModeOf(item))
  const [val, setVal] = useState(bonusValueOf(item))
  useEffect(() => {
    setMode(bonusModeOf(item))
    setVal(bonusValueOf(item))
  }, [item.bonus_fest, item.bonus_preis_cents, item.bonus_rabatt_prozent])
  const empty = { bonus_preis_cents: null, bonus_rabatt_prozent: null, bonus_fest: null }
  const reset = () => {
    setMode(bonusModeOf(item))
    setVal(bonusValueOf(item))
  }
  const pick = async (m) => {
    setMode(m)
    setVal('')
    if (!m && bonusModeOf(item) && (await onChange(empty)) === false) reset()
  }
  const save = async () => {
    if (!mode) return
    let patch = null
    if (mode === 'preis') {
      const v = parseEuro(val)
      if (v !== null && v > 0 && v < Number(item.unit_price_cents)) patch = { ...empty, bonus_preis_cents: v }
    } else if (mode === 'rabatt') {
      const v = Number(String(val).replace(',', '.'))
      if (v > 0 && v < 100) patch = { ...empty, bonus_rabatt_prozent: v }
    } else {
      const v = Number(String(val).replace(',', '.'))
      if (Number.isInteger(v) && v >= 0) patch = { ...empty, bonus_fest: v }
    }
    if (!patch) {
      if (String(val).trim() === '') return
      toast(
        mode === 'preis'
          ? t('Der Sonderpreis für die Bonusaktien muss über 0 und unter dem Kaufpreis von {price} liegen.', { price: fmtEuro(item.unit_price_cents) })
          : mode === 'rabatt'
          ? t('Rabatt zwischen 0 und 100 Prozent, bitte.')
          : t('Bitte eine ganze Zahl Bonusaktien eingeben.'),
        { error: true }
      )
      return reset()
    }
    if (patch.bonus_preis_cents === (item.bonus_preis_cents ?? null) && patch.bonus_rabatt_prozent === (item.bonus_rabatt_prozent != null ? Number(item.bonus_rabatt_prozent) : null) && patch.bonus_fest === (item.bonus_fest ?? null)) return
    if ((await onChange(patch)) === false) reset()
  }
  return html`<span class="deal-item-bonus">
    <label class="deal-num wide"><span>${t('Bonusaktien')}</span>
      <select value=${mode} onChange=${(e) => pick(e.target.value)}>
        <option value="">${t('laut Staffel')}</option>
        ${Object.entries(BONUS_MODES).map(([k, label]) => html`<option value=${k}>${t(label)}</option>`)}
      </select>
    </label>
    ${mode &&
    html`<label class="deal-num wide"><span>${t(BONUS_MODES[mode])}</span><input inputmode="decimal" value=${val} onInput=${(e) => setVal(e.target.value)} onBlur=${save} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} /></label>`}
  </span>`
}

function ItemRow({ item, kind, special, onChange, onRemove }) {
  const [qty, setQty] = useState(String(item.quantity))
  const [price, setPrice] = useState(euroInput(item.unit_price_cents))
  const [disc, setDisc] = useState(String(Number(item.discount_percent || 0)))
  useEffect(() => {
    setQty(String(Number(item.quantity)))
    setPrice(euroInput(item.unit_price_cents))
    setDisc(String(Number(item.discount_percent || 0)))
  }, [item.quantity, item.unit_price_cents, item.discount_percent])
  const reset = () => {
    setQty(String(Number(item.quantity)))
    setPrice(euroInput(item.unit_price_cents))
    setDisc(String(Number(item.discount_percent || 0)))
  }
  const save = async () => {
    const q = Number(String(qty).replace(',', '.'))
    const p = parseEuro(price)
    const d = Number(String(disc).replace(',', '.'))
    if (!(q > 0) || p === null || !(d >= 0 && d <= 100)) {
      toast(t('Menge über 0, Preis in Euro und Rabatt zwischen 0 und 100 Prozent, bitte.'), { error: true })
      setQty(String(Number(item.quantity)))
      setPrice(euroInput(item.unit_price_cents))
      setDisc(String(Number(item.discount_percent || 0)))
      return
    }
    if (q !== Number(item.quantity) || p !== Number(item.unit_price_cents) || d !== Number(item.discount_percent || 0)) {
      const patch = special && kind !== 'aktien' ? { quantity: q, unit_price_cents: p, discount_percent: d } : { quantity: q }
      if ((await onChange(patch)) === false) reset()
    }
  }
  // Listenpreis (setzt die Datenbank beim Anlegen) und Bonusaktien (Bonusmodell, 80)
  const list = item.listenpreis_cents != null ? Number(item.listenpreis_cents) : null
  const cheaper = list !== null && Number(item.unit_price_cents) < list
  const bonus = Number(item.bonus_menge || 0)
  const bonusSpecial =
    item.bonus_fest != null
      ? t('fest vereinbart')
      : item.bonus_preis_cents != null
      ? t('mit Sonderpreis {price} je Aktie', { price: fmtEuro(item.bonus_preis_cents) })
      : item.bonus_rabatt_prozent != null
      ? t('mit {n} % auf die Staffel', { n: Number(item.bonus_rabatt_prozent) })
      : ''
  return html`<li class="deal-item">
    <span class="deal-item-name">${item.name}</span>
    <label class="deal-num"><span>${t('Menge')}</span><input inputmode="decimal" value=${qty} onInput=${(e) => setQty(e.target.value)} onBlur=${save} /></label>
    ${special && kind !== 'aktien'
      ? html`<label class="deal-num wide"><span>${t('Preis €')}</span><input inputmode="decimal" value=${price} onInput=${(e) => setPrice(e.target.value)} onBlur=${save} /></label>
          <label class="deal-num"><span>${t('Rabatt %')}</span><input inputmode="decimal" value=${disc} onInput=${(e) => setDisc(e.target.value)} onBlur=${save} /></label>`
      : html`<span class="deal-num wide deal-price-fixed"><span>${t('Preis €')}</span><span class="deal-price-val">${fmtEuro(item.unit_price_cents)}</span></span>
          <span class="deal-num deal-price-fixed"><span>${t('Rabatt %')}</span><span class="deal-price-val">${Number(item.discount_percent || 0)}</span></span>`}
    <strong class="deal-item-sum">${fmtEuro(itemTotal(item))}</strong>
    ${(cheaper || bonus > 0) &&
    html`<span class="deal-item-extra muted small">
      ${cheaper ? t('Sonderpreis, Liste {price}', { price: fmtEuro(list) }) : ''}${cheaper && bonus > 0 ? ' · ' : ''}${bonus > 0 ? t('plus {n} Bonusaktien', { n: bonus.toLocaleString(locale()) }) : ''}${bonusSpecial ? ' ' + bonusSpecial : ''}
    </span>`}
    ${special && kind === 'aktien' && html`<${BonusEditor} item=${item} onChange=${onChange} />`}
    <button type="button" class="icon-btn small" aria-label=${t('„{name}“ entfernen', { name: item.name })} onClick=${onRemove}><${Icon} name="trash" size=${16} /></button>
  </li>`
}
