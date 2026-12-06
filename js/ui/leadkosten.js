// Kosten pro Lead (Wunsch und Entscheidungen vom 06.12.2026, 67_werbekosten.sql, Dienst „meta-kosten“):
// Ausgaben je Kampagne bei Meta, Leads von der Landingpage, daraus Kosten pro Lead, pro gelegtem
// Termin, pro erschienenem Termin und pro gewonnenem Deal. Steht auf der Seite Sales unter
// „Kosten pro Lead“, nur für Admins (die Datenbank gibt anderen nichts heraus).
//
// Zuordnung Lead zu Kampagne: zuerst über die Kampagnen-ID von Meta (wenn die Landingpage sie
// mitschickt), sonst über den Namen der Kampagne (ohne Groß und Klein, Leerzeichen angeglichen).
// Passt keiner, steht der Lead in einer eigenen Zeile „ohne passende Kampagne“.
// Leads zählen nach dem Tag des Eingangs im Zeitraum. Termine und Abschlüsse zählen für diese
// Leads, auch wenn sie erst später kamen (Kohorte). Ausgaben zählen nach dem Tag bei Meta.
import { html, useState, useEffect } from '../lib/preact.js'
import { ymd, fmtDateTime, fmtEuro, fmtDate } from '../lib/util.js'
import { state, getApi, isAdmin, toast, errorText } from '../store.js'
import { Tile, Empty } from './common.js'
import { t, locale } from '../i18n.js'

export const NO_CAMPAIGN = '\u0000ohne'
export const normCampaign = (s) => String(s || '').toLowerCase().replace(/[\s_]+/g, ' ').trim()

const emptyRow = (key, name) => ({ key, name, spend: 0, leadsMeta: 0, leads: 0, termine: 0, erschienen: 0, won: 0, revenue: 0, matched: true })

// Kosten je Einheit, null wenn nichts zu teilen ist
export const per = (spend, n) => (n > 0 ? spend / n : null)

// Reine Rechnung, damit sie sich ohne Oberfläche prüfen lässt.
// costs: Zeilen aus werbekosten, sources: Zeilen aus lead_quellen, from/to: JJJJ-MM-TT eingeschlossen,
// funnelOf(cardId) → { termin, erschienen, wonCents } (wonCents null, wenn nicht gewonnen)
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
    const f = funnelOf(q.card_id) || {}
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

export function LeadCosts({ from, to }) {
  const [data, setData] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const api = getApi()
    const d = api && api.adCosts ? await api.adCosts().catch(() => null) : null
    setData(d)
  }
  useEffect(() => {
    if (isAdmin()) load()
  }, [])
  if (!isAdmin()) return html`<${Empty}>${t('Kosten pro Lead sehen nur Admins.')}<//>`
  if (data === undefined) return html`<p class="muted">${t('Wird geladen …')}</p>`
  if (data === null) return html`<${Empty}>${t('Kosten pro Lead lassen sich gerade nicht laden. Bitte gleich noch einmal versuchen.')}<//>`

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
      <button type="button" class="btn btn-small" disabled=${busy} onClick=${refresh}>${busy ? t('Wird abgerufen …') : t('Jetzt abrufen')}</button>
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
  `
}
