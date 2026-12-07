// Meta-Werbekampagnen (Wunsch und Entscheidungen vom 06.12.2026, 67_werbekosten.sql, Dienst „meta-kosten“,
// Reiter bis 07.12.2026 „Kosten pro Lead“): Ausgaben je Kampagne bei Meta, Leads von der Landingpage,
// daraus Kosten pro Lead, pro gelegtem Termin, pro erschienenem Termin und pro gewonnenem Deal.
// Darunter je Anzeigengruppe und Anzeige (68_meta_anzeigen.sql, Wunsch vom 07.12.2026) mit Bewertung
// (computeAds(), rateAd()). Steht auf der Seite Sales unter „Meta-Werbekampagnen“, nur für Admins
// (die Datenbank gibt anderen nichts heraus).
//
// Zuordnung Lead zu Kampagne: zuerst über die Kampagnen-ID von Meta (wenn die Landingpage sie
// mitschickt), sonst über den Namen der Kampagne (ohne Groß und Klein, Leerzeichen angeglichen).
// Passt keiner, steht der Lead in einer eigenen Zeile „ohne passende Kampagne“.
// Leads zählen nach dem Tag des Eingangs im Zeitraum. Termine und Abschlüsse zählen für diese
// Leads, auch wenn sie erst später kamen (Kohorte). Ausgaben zählen nach dem Tag bei Meta.
import { html, useState, useEffect } from '../lib/preact.js'
import { ymd, fmtDateTime, fmtEuro, fmtDate } from '../lib/util.js'
import { state, getApi, isAdmin, hasSalesInsight, toast, errorText } from '../store.js'
import { Tile, Empty } from './common.js'
import { t, locale } from '../i18n.js'

export const NO_CAMPAIGN = '\u0000ohne'
export const normCampaign = (s) => String(s || '').toLowerCase().replace(/[\s_]+/g, ' ').trim()

const emptyRow = (key, name) => ({ key, name, spend: 0, leadsMeta: 0, leads: 0, termine: 0, erschienen: 0, won: 0, revenue: 0, matched: true })

// Kosten je Einheit, null wenn nichts zu teilen ist
export const per = (spend, n) => (n > 0 ? spend / n : null)

// Reine Rechnung, damit sie sich ohne Oberfläche prüfen lässt.
// costs: Zeilen aus werbekosten, sources: Zeilen aus lead_quellen, from/to: JJJJ-MM-TT eingeschlossen,
// funnelOf(cardId) → { termin, erschienen, wonCents } (wonCents null, wenn nicht gewonnen).
// Mit Sales-Einblick ohne Admin kommen die Leads aus lead_trichter() (72_sales_einblick.sql): dann trägt
// jede Zeile ihren Trichter selbst (q.trichter), weil die Deals in „Vertrieb Finisher Media“ verborgen sind.
export function computeLeadCosts({ costs, sources, from, to, funnelOf }) {
  // Kampagnen über alle Tage (damit Leads auch ohne Ausgaben im Zeitraum ihre Kampagne finden)
  const byId = new Map()
  for (const c of costs) {
    const k = byId.get(c.kampagne_id)
    if (!k || c.datum > k.datum) byId.set(c.kampagne_id, { name: c.kampagne || c.kampagne_id, datum: c.datum })
  }
  const idByName = new Map()
  for (const [id, k] of byId) if (!idByName.has(normCampaign(k.name))) idByName.set(normCampaign(k.name), id)

  const rows = new Map()
  const rowFor = (key, name, matched = true) => {
    if (!rows.has(key)) rows.set(key, { ...emptyRow(key, name), matched })
    return rows.get(key)
  }
  let currency = 'EUR'
  for (const c of costs) {
    if (c.datum < from || c.datum > to) continue
    const r = rowFor(c.kampagne_id, byId.get(c.kampagne_id).name)
    r.spend += Number(c.ausgaben) || 0
    r.leadsMeta += Number(c.leads_meta) || 0
    if (c.waehrung) currency = c.waehrung
  }
  for (const q of sources) {
    const day = ymd(new Date(q.eingang_at))
    if (day < from || day > to) continue
    let r
    if (q.kampagne_id && byId.has(q.kampagne_id)) r = rowFor(q.kampagne_id, byId.get(q.kampagne_id).name)
    else if (q.kampagne && idByName.has(normCampaign(q.kampagne))) {
      const id = idByName.get(normCampaign(q.kampagne))
      r = rowFor(id, byId.get(id).name)
    } else if (q.kampagne) r = rowFor('name:' + normCampaign(q.kampagne), q.kampagne, false)
    else r = rowFor(NO_CAMPAIGN, '', false)
    r.leads++
    const f = q.trichter || funnelOf(q.card_id) || {}
    if (f.termin) r.termine++
    if (f.erschienen) r.erschienen++
    if (f.wonCents != null) {
      r.won++
      r.revenue += f.wonCents
    }
  }
  const list = [...rows.values()].sort((a, b) => b.spend - a.spend || b.leads - a.leads || a.name.localeCompare(b.name))
  const sum = emptyRow('summe', '')
  for (const r of list) for (const f of ['spend', 'leadsMeta', 'leads', 'termine', 'erschienen', 'won', 'revenue']) sum[f] += r[f]
  return { rows: list, sum, currency, unmatched: list.filter((r) => !r.matched).reduce((n, r) => n + r.leads, 0) }
}

// Termin gelegt (nicht abgesagt), erschienen und gewonnen je Lead-Deal aus dem, was die App geladen hat
export function funnelFromDb(db) {
  const acts = new Map()
  for (const a of db.aktivitaeten || []) {
    if (a.art !== 'termin' || !a.card_id || a.ergebnis === 'abgesagt') continue
    const f = acts.get(a.card_id) || { termin: false, erschienen: false }
    f.termin = true
    if (a.ergebnis === 'erschienen') f.erschienen = true
    acts.set(a.card_id, f)
  }
  const won = new Map((db.deals || []).filter((d) => d.status === 'gewonnen').map((d) => [d.card_id, Number(d.value_cents) || 0]))
  return (cardId) => ({ ...(acts.get(cardId) || { termin: false, erschienen: false }), wonCents: won.has(cardId) ? won.get(cardId) : null })
}

// ---- Je Anzeige (68_meta_anzeigen.sql) ----
// Bewertung einer Anzeige oder Anzeigengruppe im Vergleich zum Schnitt ihrer Kampagne (Kosten pro Lead):
// 'gut' höchstens 75 Prozent des Schnitts, 'teuer' ab 150 Prozent, 'mittel' dazwischen,
// 'ohne' kein Lead, obwohl schon mindestens so viel ausgegeben wie ein Lead im Schnitt kostet,
// 'wenig' kein Lead bei weniger Ausgaben (noch zu früh), 'keine' Kampagne ohne Leads (kein Maßstab).
export const RATE_GOOD = 0.75
export const RATE_BAD = 1.5
export function rateAd(spend, leads, avg) {
  if (!(avg > 0)) return 'keine'
  if (leads > 0) {
    const cpl = spend / leads
    if (cpl <= avg * RATE_GOOD) return 'gut'
    if (cpl >= avg * RATE_BAD) return 'teuer'
    return 'mittel'
  }
  return spend >= avg ? 'ohne' : 'wenig'
}

const emptyAd = () => ({ spend: 0, impressions: 0, clicks: 0, leadsMeta: 0, leadsCrm: 0, termine: 0, erschienen: 0, won: 0 })
const addTo = (a, b) => {
  for (const k of Object.keys(emptyAd())) a[k] += b[k]
}

// ads: Zeilen aus werbekosten_anzeigen, sources: lead_quellen, from/to: JJJJ-MM-TT eingeschlossen.
// Leads im CRM je Anzeige nur über lead_quellen.anzeige_id (schickt die Landingpage erst, wenn
// utm_content={{ad.id}} am Link der Anzeige hängt), dann crm: true und die Spalten aus dem CRM.
// Bewertet wird immer nach Leads laut Meta: die gibt es für jede Anzeige vollständig, Leads im CRM nur
// für die, deren Lead die Anzeigen-ID mitbrachte (sonst wäre der Schnitt im Übergang verzerrt).
export function computeAds({ ads, sources, from, to, funnelOf }) {
  // Namen über alle Tage (neuester gilt), damit Leads auch ohne Ausgaben im Zeitraum ihre Anzeige finden
  const info = new Map()
  for (const a of ads) {
    const k = info.get(a.anzeige_id)
    if (!k || a.datum > k.datum) info.set(a.anzeige_id, a)
  }
  const camps = new Map()
  const adRow = (id) => {
    const a = info.get(id)
    const ck = a.kampagne_id
    if (!camps.has(ck)) camps.set(ck, { id: ck, name: a.kampagne || ck, ...emptyAd(), sets: new Map() })
    const c = camps.get(ck)
    const gk = a.anzeigengruppe_id || '\u0000' + ck
    if (!c.sets.has(gk)) c.sets.set(gk, { id: gk, name: a.anzeigengruppe || '', ...emptyAd(), ads: new Map() })
    const g = c.sets.get(gk)
    if (!g.ads.has(id)) g.ads.set(id, { id, name: a.anzeige || id, ...emptyAd() })
    return g.ads.get(id)
  }
  for (const a of ads) {
    if (a.datum < from || a.datum > to) continue
    const r = adRow(a.anzeige_id)
    r.spend += Number(a.ausgaben) || 0
    r.impressions += Number(a.impressionen) || 0
    r.clicks += Number(a.klicks) || 0
    r.leadsMeta += Number(a.leads_meta) || 0
  }
  let crm = false
  let unknownAd = 0
  for (const q of sources) {
    if (!q.anzeige_id) continue
    const day = ymd(new Date(q.eingang_at))
    if (day < from || day > to) continue
    crm = true
    if (!info.has(q.anzeige_id)) {
      unknownAd++
      continue
    }
    const r = adRow(q.anzeige_id)
    r.leadsCrm++
    const f = q.trichter || funnelOf(q.card_id) || {}
    if (f.termin) r.termine++
    if (f.erschienen) r.erschienen++
    if (f.wonCents != null) r.won++
  }
  const leadsOf = (x) => x.leadsMeta
  const bySpend = (a, b) => b.spend - a.spend || leadsOf(b) - leadsOf(a) || a.name.localeCompare(b.name)
  const list = []
  for (const c of camps.values()) {
    const sets = [...c.sets.values()]
    for (const g of sets) {
      g.ads = [...g.ads.values()].sort(bySpend)
      for (const a of g.ads) addTo(g, a)
    }
    for (const g of sets) addTo(c, g)
    const avg = per(c.spend, leadsOf(c))
    for (const g of sets) {
      g.rating = rateAd(g.spend, leadsOf(g), avg)
      for (const a of g.ads) a.rating = rateAd(a.spend, leadsOf(a), avg)
    }
    c.sets = sets.sort(bySpend)
    c.avg = avg
    list.push(c)
  }
  list.sort(bySpend)
  // Beste und schwächste Anzeige über alle Kampagnen (für den Satz über der Tabelle)
  const all = list.flatMap((c) => c.sets.flatMap((g) => g.ads.map((a) => ({ ...a, campaign: c.name, ratio: c.avg ? per(a.spend, leadsOf(a)) / c.avg : null }))))
  const good = all.filter((a) => a.rating === 'gut').sort((a, b) => a.ratio - b.ratio)[0] || null
  const weak =
    all.filter((a) => a.rating === 'ohne').sort((a, b) => b.spend - a.spend)[0] ||
    all.filter((a) => a.rating === 'teuer').sort((a, b) => b.ratio - a.ratio)[0] ||
    null
  return { campaigns: list, crm, unknownAd, best: good, worst: weak, leadsOf }
}

const money = (v, currency) =>
  v == null
    ? t('[keine]')
    : Number(v).toLocaleString(locale(), { style: 'currency', currency: currency || 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

function Stat({ label, value, sub, main }) {
  return html`<div class=${'stat' + (main ? ' stat-main' : '')}>
    <span class="stat-label">${label}</span>
    <strong class="stat-value">${value}</strong>
    ${sub && html`<span class="stat-sub muted small">${sub}</span>`}
  </div>`
}

const RATING = {
  gut: { cls: 'adr-good', text: 'läuft gut', tip: 'Kosten pro Lead höchstens drei Viertel des Schnitts der Kampagne' },
  mittel: { cls: 'adr-mid', text: 'im Schnitt', tip: 'Kosten pro Lead nahe am Schnitt der Kampagne' },
  teuer: { cls: 'adr-weak', text: 'teuer', tip: 'Kosten pro Lead mindestens anderthalbmal so hoch wie im Schnitt der Kampagne' },
  ohne: { cls: 'adr-weak', text: 'kein Lead', tip: 'Schon mehr ausgegeben, als ein Lead im Schnitt der Kampagne kostet, aber noch kein Lead' },
  wenig: { cls: 'adr-mid', text: 'zu früh', tip: 'Noch kein Lead, aber auch erst wenig ausgegeben' },
  keine: { cls: 'adr-mid', text: '', tip: '' },
}
function Rating({ value }) {
  const r = RATING[value] || RATING.keine
  if (!r.text) return null
  return html`<span class=${'badge adr ' + r.cls} title=${t(r.tip)}>${t(r.text)}</span>`
}

const pct = (a, b) => (b > 0 ? (a / b).toLocaleString(locale(), { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }) : t('[keine]'))

// Tabelle je Anzeigengruppe und Anzeige, Kampagnen zum Aufklappen (die mit den meisten Ausgaben offen)
export function AdBreakdown({ ads, sources, from, to, currency }) {
  const [open, setOpen] = useState(() => new Set())
  const [closed, setClosed] = useState(() => new Set())
  const r = computeAds({ ads, sources, from, to, funnelOf: funnelFromDb(state.db) })
  if (!ads.length) return null
  const cur = currency
  const L = r.leadsOf
  const isOpen = (c, i) => open.has(c.id) || (i === 0 && !closed.has(c.id))
  const toggle = (c, i) => {
    const o = new Set(open), cl = new Set(closed)
    if (isOpen(c, i)) {
      o.delete(c.id)
      cl.add(c.id)
    } else {
      o.add(c.id)
      cl.delete(c.id)
    }
    setOpen(o)
    setClosed(cl)
  }
  const cells = (x) => html`
    <td class="num">${money(x.spend, cur)}</td>
    <td class="num">${x.impressions.toLocaleString(locale())}</td>
    <td class="num">${x.clicks.toLocaleString(locale())}</td>
    <td class="num">${pct(x.clicks, x.impressions)}</td>
    <td class="num">${money(per(x.spend, x.clicks), cur)}</td>
    <td class="num">${x.leadsMeta}</td>
    <td class="num">${money(per(x.spend, L(x)), cur)}</td>
    ${r.crm && html`<td class="num">${x.leadsCrm}</td><td class="num">${x.termine}</td><td class="num">${x.won}</td>`}`
  const name = (x, fallback) => x.name || t(fallback)
  const sayAd = (a) => html`<strong>${a.name}</strong>`
  return html`<${Tile} title=${t('Je Anzeige')} cls="adcost-ads">
    ${(r.best || r.worst) &&
    html`<ul class="adr-summary">
      ${r.best &&
      html`<li><${Rating} value="gut" /><span>${sayAd(r.best)}: ${t('{betrag} pro Lead in „{kampagne}“, Schnitt {schnitt}', {
        betrag: money(per(r.best.spend, L(r.best)), cur),
        kampagne: r.best.campaign,
        schnitt: money(r.campaigns.find((c) => c.name === r.best.campaign).avg, cur),
      })}</span></li>`}
      ${r.worst &&
      html`<li><${Rating} value=${r.worst.rating} /><span>${sayAd(r.worst)}: ${r.worst.rating === 'ohne'
        ? t('{betrag} ausgegeben ohne Lead in „{kampagne}“', { betrag: money(r.worst.spend, cur), kampagne: r.worst.campaign })
        : t('{betrag} pro Lead in „{kampagne}“, Schnitt {schnitt}', {
            betrag: money(per(r.worst.spend, L(r.worst)), cur),
            kampagne: r.worst.campaign,
            schnitt: money(r.campaigns.find((c) => c.name === r.worst.campaign).avg, cur),
          })}</span></li>`}
    </ul>`}
    ${r.campaigns.length === 0
      ? html`<${Empty}>${t('Im Zeitraum keine Ausgaben für Anzeigen.')}<//>`
      : html`<div class="table-scroll">
          <table class="sales-table adcost-table adcost-ads-table">
            <thead>
              <tr>
                <th>${t('Kampagne, Anzeigengruppe, Anzeige')}</th>
                <th class="num">${t('Ausgaben')}</th>
                <th class="num">${t('Impressionen')}</th>
                <th class="num">${t('Klicks')}</th>
                <th class="num">${t('Klickrate')}</th>
                <th class="num">${t('pro Klick')}</th>
                <th class="num">${t('Leads laut Meta')}</th>
                <th class="num">${t('pro Lead')}</th>
                ${r.crm && html`<th class="num">${t('Leads im CRM')}</th><th class="num">${t('Termine gelegt')}</th><th class="num">${t('Gewonnen')}</th>`}
                <th>${t('Bewertung')}</th>
              </tr>
            </thead>
            <tbody>
              ${r.campaigns.map((c, i) => {
                const on = isOpen(c, i)
                return [
                  html`<tr key=${'c' + c.id} class="adr-campaign">
                    <td>
                      <button type="button" class="adr-toggle" aria-expanded=${on} onClick=${() => toggle(c, i)}>
                        <span class="adr-caret" aria-hidden="true">${on ? '▾' : '▸'}</span>${c.name}
                      </button>
                    </td>
                    ${cells(c)}
                    <td class="muted small">${t('{n} Anzeigen', { n: c.sets.reduce((n, g) => n + g.ads.length, 0) })}</td>
                  </tr>`,
                  ...(on
                    ? c.sets.flatMap((g) => [
                        html`<tr key=${'g' + g.id} class="adr-set">
                          <td>${name(g, '[ohne Anzeigengruppe]')}</td>
                          ${cells(g)}
                          <td><${Rating} value=${g.rating} /></td>
                        </tr>`,
                        ...g.ads.map(
                          (a) => html`<tr key=${'a' + a.id} class="adr-ad">
                            <td>${a.name}</td>
                            ${cells(a)}
                            <td><${Rating} value=${a.rating} /></td>
                          </tr>`,
                        ),
                      ])
                    : []),
                ]
              })}
            </tbody>
          </table>
        </div>`}
    <p class="muted small">
      ${t('Bewertet nach Kosten pro Lead laut Meta im Vergleich zum Schnitt der Kampagne. „Läuft gut“ heißt höchstens drei Viertel davon, „teuer“ mindestens das Anderthalbfache, „kein Lead“ heißt mehr ausgegeben als ein Lead im Schnitt kostet.')}
      ${!r.crm && ' ' + t('Leads, Termine und Abschlüsse aus dem CRM je Anzeige erscheinen, sobald die Landingpage die Anzeigen-ID mitschickt (Anleitung, Abschnitt 14).')}
      ${r.unknownAd > 0 && ' ' + t('{n} Leads mit einer Anzeige, die es bei Meta nicht gibt.', { n: r.unknownAd })}
    </p>
  <//>`
}

export function LeadCosts({ from, to }) {
  const [data, setData] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const api = getApi()
    const d = api && api.adCosts ? await api.adCosts(isAdmin()).catch(() => null) : null
    setData(d)
  }
  useEffect(() => {
    if (hasSalesInsight()) load()
  }, [])
  if (!hasSalesInsight()) return html`<${Empty}>${t('Meta-Werbekampagnen sehen nur Admins und wer Sales-Einblick hat.')}<//>`
  if (data === undefined) return html`<p class="muted">${t('Wird geladen …')}</p>`
  if (data === null) return html`<${Empty}>${t('Meta-Werbekampagnen lassen sich gerade nicht laden. Bitte gleich noch einmal versuchen.')}<//>`

  const refresh = async () => {
    setBusy(true)
    try {
      const r = await getApi().fetchAdCosts()
      toast(t('Werbekosten von Meta abgerufen ({von} bis {bis}).', { von: fmtDate(r.von), bis: fmtDate(r.bis) }))
    } catch (err) {
      toast(errorText(err), { error: true })
    }
    await load()
    setBusy(false)
  }

  const st = data.stand || {}
  const r = computeLeadCosts({ costs: data.kosten || [], sources: data.quellen || [], from, to, funnelOf: funnelFromDb(state.db) })
  const s = r.sum
  const cur = r.currency
  const never = !st.zuletzt_at
  const nameOf = (row) => (row.key === NO_CAMPAIGN ? t('[ohne Kampagne]') : row.name)
  const count = (n) => String(n)

  return html`
    <div class=${'adcost-status' + (st.ok === false ? ' adcost-error' : '')}>
      <span>
        ${never
          ? t('Noch nie von Meta abgerufen.')
          : t('Zuletzt von Meta abgerufen: {zeit}', { zeit: fmtDateTime(st.zuletzt_at) })}
        ${st.ok === false && st.fehler && html` <strong>${t(st.fehler)}</strong>`}
      </span>
      ${isAdmin() && html`<button type="button" class="btn btn-small" disabled=${busy} onClick=${refresh}>${busy ? t('Wird abgerufen …') : t('Jetzt abrufen')}</button>`}
    </div>
    ${(data.kosten || []).length === 0 &&
    html`<${Empty}>${t('Noch keine Werbekosten von Meta. Ein Admin richtet den Zugang einmal ein (Anleitung, Abschnitt 14), danach holt das CRM die Ausgaben jede Nacht.')}<//>`}

    <div class="stats">
      <${Stat} main=${true} label=${t('Kosten pro Lead')} value=${money(per(s.spend, s.leads), cur)} sub=${t('{n} Leads im CRM', { n: s.leads })} />
      <${Stat} label=${t('Ausgaben')} value=${money(s.spend, cur)} sub=${t('laut Meta, ohne MwSt.')} />
      <${Stat} label=${t('Leads laut Meta')} value=${count(s.leadsMeta)} sub=${t('zum Vergleich')} />
      <${Stat} label=${t('Kosten pro Termin')} value=${money(per(s.spend, s.termine), cur)} sub=${t('{n} Termine gelegt', { n: s.termine })} />
      <${Stat} label=${t('Kosten pro Erschienenem')} value=${money(per(s.spend, s.erschienen), cur)} sub=${t('{n} erschienen', { n: s.erschienen })} />
      <${Stat} label=${t('Kosten pro Abschluss')} value=${money(per(s.spend, s.won), cur)} sub=${t('{n} gewonnen, {sum}', { n: s.won, sum: fmtEuro(s.revenue) })} />
    </div>

    <${Tile} title=${t('Je Kampagne')}>
      ${r.rows.length === 0
        ? html`<${Empty}>${t('Im Zeitraum keine Ausgaben und keine Leads.')}<//>`
        : html`<div class="table-scroll">
            <table class="sales-table adcost-table">
              <thead>
                <tr>
                  <th>${t('Kampagne')}</th>
                  <th class="num">${t('Ausgaben')}</th>
                  <th class="num">${t('Leads')}</th>
                  <th class="num">${t('Meta')}</th>
                  <th class="num">${t('pro Lead')}</th>
                  <th class="num">${t('Termine gelegt')}</th>
                  <th class="num">${t('pro Termin')}</th>
                  <th class="num">${t('Erschienen')}</th>
                  <th class="num">${t('pro Erschienenem')}</th>
                  <th class="num">${t('Gewonnen')}</th>
                  <th class="num">${t('pro Abschluss')}</th>
                </tr>
              </thead>
              <tbody>
                ${r.rows.map(
                  (row) => html`<tr key=${row.key} class=${row.matched ? '' : 'adcost-unmatched'}>
                    <td>${nameOf(row)}${!row.matched && html`<div class="muted small">${t('keine passende Kampagne bei Meta')}</div>`}</td>
                    <td class="num">${row.matched ? money(row.spend, cur) : ''}</td>
                    <td class="num">${row.leads}</td>
                    <td class="num">${row.matched ? row.leadsMeta : ''}</td>
                    <td class="num">${row.matched ? money(per(row.spend, row.leads), cur) : ''}</td>
                    <td class="num">${row.termine}</td>
                    <td class="num">${row.matched ? money(per(row.spend, row.termine), cur) : ''}</td>
                    <td class="num">${row.erschienen}</td>
                    <td class="num">${row.matched ? money(per(row.spend, row.erschienen), cur) : ''}</td>
                    <td class="num">${row.won}</td>
                    <td class="num">${row.matched ? money(per(row.spend, row.won), cur) : ''}</td>
                  </tr>`,
                )}
                <tr class="adcost-sum">
                  <td>${t('Summe')}</td>
                  <td class="num">${money(s.spend, cur)}</td>
                  <td class="num">${s.leads}</td>
                  <td class="num">${s.leadsMeta}</td>
                  <td class="num">${money(per(s.spend, s.leads), cur)}</td>
                  <td class="num">${s.termine}</td>
                  <td class="num">${money(per(s.spend, s.termine), cur)}</td>
                  <td class="num">${s.erschienen}</td>
                  <td class="num">${money(per(s.spend, s.erschienen), cur)}</td>
                  <td class="num">${s.won}</td>
                  <td class="num">${money(per(s.spend, s.won), cur)}</td>
                </tr>
              </tbody>
            </table>
          </div>`}
      <p class="muted small">
        ${t('Leads zählen nach dem Eingang im CRM, Termine und Abschlüsse für diese Leads auch, wenn sie später kamen. Ausgaben nach dem Tag bei Meta. Abgesagte Termine zählen nicht.')}
        ${r.unmatched > 0 &&
        ' ' +
          (r.unmatched === 1
            ? t('1 Lead hat eine Kampagne, die es bei Meta nicht gibt. Sicherer ist es, wenn die Landingpage die Kampagnen-ID mitschickt (Anleitung, Abschnitt 14).')
            : t('{n} Leads haben eine Kampagne, die es bei Meta nicht gibt. Sicherer ist es, wenn die Landingpage die Kampagnen-ID mitschickt (Anleitung, Abschnitt 14).', { n: r.unmatched }))}
      </p>
    <//>

    <${AdBreakdown} ads=${data.anzeigen || []} sources=${data.quellen || []} from=${from} to=${to} currency=${cur} />
  `
}
