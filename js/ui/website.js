// Ansicht „Website“ unter Statistiken (Wunsch vom 23.12.2026, 92_website.sql, Dienst „website-abruf“):
// Besuche, Besucher, Formulare und Kontaktklicks aus Wix, Klicks und Impressionen aus der Google
// Search Console für 7, 28 oder 90 Tage, je mit Verlauf und Vergleich zum Vorzeitraum, dazu
// Top-Suchbegriffe, Top-Seiten und der Datenstand je Quelle aus dem Blatt „Info“ (Fehler in Rot).
// Sehen alle im Team außer Gästen (die Datenbank gibt Gästen nichts heraus). Rechnung in lib/website.js.
import { html, useState, useEffect } from '../lib/preact.js'
import { fmtDate, fmtDateTime, todayStr, local } from '../lib/util.js'
import { getApi, isAdmin, isGuest, toast, errorText } from '../store.js'
import { Tile, Empty, Segmented } from './common.js'
import { Icon } from '../lib/icons.js'
import { t, locale } from '../i18n.js'
import { PERIODS, CONSENT_DAY, websiteStats, series, topList, baseline, sourceStatus, shortUrl } from '../lib/website.js'

const fmtInt = (n) => (n == null ? '–' : new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n))
const fmtDec = (n, d = 1) => (n == null ? '–' : new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(n))
const fmtPct = (n) => (n == null ? '–' : new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1 }).format(n))

// Veränderung zum Vorzeitraum, ohne Rot (Rot nur für überfällig und Fehler)
function Change({ value, prev }) {
  // Bei kleinen Zahlen im Vorzeitraum sagt ein Prozentwert wenig („+1500 %“), dann die Zahl selbst
  if (prev && prev.days > 0 && prev.sum < 10) return html`<span class="web-change muted">${t('Vorzeitraum: {v}', { v: fmtInt(prev.sum) })}</span>`
  if (value == null) return html`<span class="web-change muted">${t('kein Vergleich')}</span>`
  const pct = Math.round(value * 100)
  const cls = pct > 0 ? 'web-up' : pct < 0 ? 'web-down' : ''
  return html`<span class=${'web-change ' + cls}>${pct > 0 ? '+' : ''}${pct} % ${t('zum Vorzeitraum')}</span>`
}

function Metric({ label, m, main }) {
  const noData = m.cur.days === 0
  return html`<div class=${'stat' + (main ? ' stat-main' : '')}>
    <span class="stat-label">${label}</span>
    <strong class="stat-value">${noData ? t('keine Daten') : fmtInt(m.cur.sum)}</strong>
    <span class="stat-sub muted small">
      ${noData ? '' : t('im Schnitt {n} am Tag', { n: fmtDec(m.cur.avg) })}
      ${m.missing > 0 && !noData ? html`<br />${t('{n} Tage ohne Daten', { n: m.missing })}` : ''}
    </span>
    <${Change} value=${m.change} prev=${m.prev} />
  </div>`
}

// Säulen je Tag. Tage ohne Daten als gestrichelter Platzhalter, Strich am Tag der Umstellung bei Wix.
export function DayChart({ points, label, consent }) {
  const w = 720
  const h = 150
  const pad = 2
  const max = Math.max(1, ...points.map((p) => p.value || 0))
  const n = points.length
  const step = (w - 8) / n
  const bw = Math.max(1.5, step * 0.7)
  const gaps = points.filter((p) => p.value == null).length
  const ci = consent ? points.findIndex((p) => p.datum === CONSENT_DAY) : -1
  const total = points.reduce((s, p) => s + (p.value || 0), 0)
  return html`<figure class="web-chart">
    <svg viewBox=${`0 0 ${w} ${h}`} role="img" aria-label=${t('{label}: {sum} in {n} Tagen', { label, sum: fmtInt(total), n })} preserveAspectRatio="none">
      <line x1="0" x2=${w} y1=${h - pad} y2=${h - pad} class="web-axis" />
      ${points.map((p, i) => {
        const x = 4 + i * step + (step - bw) / 2
        if (p.value == null) return html`<rect x=${x} y=${h - pad - 18} width=${bw} height="18" class="web-gap"><title>${fmtDate(p.datum)}: ${t('keine Daten')}</title></rect>`
        const bh = Math.max(p.value > 0 ? 2 : 0, ((h - pad - 14) * p.value) / max)
        return html`<rect x=${x} y=${h - pad - bh} width=${bw} height=${bh} class="web-bar"><title>${fmtDate(p.datum)}: ${fmtInt(p.value)}</title></rect>`
      })}
      ${ci >= 0 && html`<line x1=${4 + ci * step} x2=${4 + ci * step} y1="4" y2=${h - pad} class="web-mark" />`}
    </svg>
    <div class="web-ticks muted small"><span>${fmtDate(points[0].datum)}</span><span>${t('höchstens {n} am Tag', { n: fmtInt(max) })}</span><span>${fmtDate(points[n - 1].datum)}</span></div>
    <figcaption class="muted small">
      ${gaps > 0 && html`<span class="web-legend-gap"></span> ${t('keine Daten ({n} Tage)', { n: gaps })} `}
      ${ci >= 0 && html`<span class="web-legend-mark"></span> ${t('ab hier nur mit Zustimmung im Cookie-Banner')}`}
    </figcaption>
  </figure>`
}

function TopTable({ rows, first, urls }) {
  if (!rows.length) return html`<${Empty}>${t('Im Zeitraum keine Suchbegriffe.')}<//>`
  return html`<div class="table-scroll"><table class="table web-top">
    <thead><tr><th>${first}</th><th class="num">${t('Klicks')}</th><th class="num">${t('Impressionen')}</th><th class="num">CTR</th><th class="num">${t('Position')}</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr>
      <td class="web-key">${urls ? html`<a href=${r.key} target="_blank" rel="noopener noreferrer">${shortUrl(r.key)}</a>` : r.key}</td>
      <td class="num">${fmtInt(r.klicks)}</td><td class="num">${fmtInt(r.impressionen)}</td><td class="num">${fmtPct(r.ctr)}</td><td class="num">${fmtDec(r.position)}</td>
    </tr>`)}</tbody>
  </table></div>`
}

export function WebsiteStats() {
  const [data, setData] = useState(undefined)
  const [days, setDays] = useState(Number(local.get('beqcrm-website-tage', 28)) || 28)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const api = getApi()
    setData(api && api.websiteData ? await api.websiteData().catch(() => null) : null)
  }
  useEffect(() => {
    if (!isGuest()) load()
  }, [])
  if (isGuest()) return html`<${Empty}>${t('Die Website-Zahlen sieht nur das Team.')}<//>`
  if (data === undefined) return html`<p class="muted">${t('Wird geladen …')}</p>`
  if (data === null) return html`<${Empty}>${t('Die Website-Zahlen lassen sich gerade nicht laden. Bitte gleich noch einmal versuchen.')}<//>`

  const refresh = async () => {
    setBusy(true)
    try {
      const r = await getApi().fetchWebsite()
      toast(t('Website-Zahlen aus dem Sheet geholt ({n} Tage Wix).', { n: r.wix || 0 }))
    } catch (err) {
      toast(errorText(err), { error: true })
    }
    await load()
    setBusy(false)
  }

  const s = websiteStats(data, days, todayStr())
  const m = s.metrics
  const status = sourceStatus(data.stand)
  const errors = status.filter((x) => x.fehler)
  const base = baseline(data.wix || [])
  const visits = series(data.wix || [], 'besuche', s.from, s.to)
  const clicks = series(data.tage || [], 'klicks', s.from, s.to)
  const terms = topList(data.suchbegriffe || [], 'suchbegriff', s.from, s.to)
  const pages = topList(data.suchbegriffe || [], 'seite', s.from, s.to)
  const gapDays = Math.max(m.besuche.missing, m.besuche.prevMissing)

  return html`
    ${errors.length > 0 &&
    html`<div class="sys-box web-error" role="alert">
      <div class="sys-box-head"><${Icon} name="alert" /><strong>${t('Im Sheet meldet eine Quelle einen Fehler. Die Zahlen sind dort vielleicht nicht vollständig.')}</strong></div>
      <ul class="sys-list">${errors.map((e) => html`<li><strong>${e.quelle}:</strong> ${e.status}</li>`)}</ul>
    </div>`}

    <div class="web-head">
      <${Segmented}
        label="Zeitraum"
        options=${PERIODS.map((d) => ({ value: d, label: t('{n} Tage', { n: d }) }))}
        value=${days}
        onChange=${(v) => {
          setDays(v)
          local.set('beqcrm-website-tage', v)
        }}
      />
      <span class="muted small">${t('{from} bis {to}, verglichen mit {pfrom} bis {pto}', { from: fmtDate(s.from), to: fmtDate(s.to), pfrom: fmtDate(s.prevFrom), pto: fmtDate(s.prevTo) })}</span>
    </div>

    ${html`<p class="web-note">
      ${t('Seit 23.12.2026 zählt Wix nur Besucher, die im Cookie-Banner der Statistik zustimmen. Die Zahlen ab dann sind deshalb niedriger als vor Dezember.')}
      ${base && html` ${t('Zum Vergleich: Vom 24.10. bis 30.11.2026 waren es {n} Besuche, im Schnitt {avg} am Tag, und {f} Formulare.', { n: fmtInt(base.besuche), avg: fmtInt(base.avg), f: fmtInt(base.formulare) })}`}
    </p>`}
    ${gapDays > 0 &&
    html`<p class="web-note">${t('Vom 01.12. bis 22.12.2026 hat Wix Besuche und Besucher nicht gezählt. Diese Tage stehen als „keine Daten“, der Vergleich nimmt den Schnitt je Tag mit Daten. Formulare wurden weiter gezählt.')}</p>`}

    <h3 class="web-section">Wix</h3>
    ${!s.hasWix
      ? html`<${Empty}>${t('Noch keine Zahlen von Wix. Das CRM holt sie jeden Morgen aus dem Sheet.')}<//>`
      : html`<div class="stats">
            <${Metric} main=${true} label=${t('Besuche')} m=${m.besuche} />
            <${Metric} label=${t('Besucher')} m=${m.besucher} />
            <${Metric} label=${t('Formulare')} m=${m.formulare} />
            <${Metric} label=${t('Kontaktklicks')} m=${m.kontaktklicks} />
          </div>
          <${Tile} title=${t('Besuche je Tag')}><${DayChart} points=${visits} label=${t('Besuche')} consent=${true} /><//>`}

    <h3 class="web-section">Google Search Console</h3>
    ${!s.hasGoogle
      ? html`<${Empty}>${t('Noch keine Zahlen aus der Google Search Console. Sobald sie im Sheet stehen, holt das CRM sie am nächsten Morgen.')}<//>`
      : html`<div class="stats">
            <${Metric} main=${true} label=${t('Klicks bei Google')} m=${m.klicks} />
            <${Metric} label=${t('Impressionen')} m=${m.impressionen} />
            <div class="stat"><span class="stat-label">CTR</span><strong class="stat-value">${fmtPct(m.ctr.cur)}</strong><span class="stat-sub muted small">${t('Vorzeitraum: {v}', { v: fmtPct(m.ctr.prev) })}</span></div>
            <div class="stat"><span class="stat-label">${t('Position im Schnitt')}</span><strong class="stat-value">${fmtDec(m.position.cur)}</strong><span class="stat-sub muted small">${t('Vorzeitraum: {v}', { v: fmtDec(m.position.prev) })}<br />${t('kleiner ist besser')}</span></div>
          </div>
          <${Tile} title=${t('Klicks bei Google je Tag')}><${DayChart} points=${clicks} label=${t('Klicks bei Google')} /><//>
          <div class="web-tops">
            <${Tile} title=${t('Top-Suchbegriffe')}><${TopTable} rows=${terms} first=${t('Suchbegriff')} /><//>
            <${Tile} title=${t('Top-Seiten')}><${TopTable} rows=${pages} first=${t('Seite')} urls=${true} /><//>
          </div>
          <p class="muted small">${t('Seltene Suchbegriffe lässt Google weg. Deshalb sind die Summen der Listen kleiner als die Klicks oben.')}</p>`}

    <${Tile} title=${t('Datenstand')}>
      ${status.length === 0
        ? html`<${Empty}>${t('Die Zahlen wurden noch nie aus dem Sheet geholt.')}<//>`
        : html`<ul class="web-status">${status.map(
            (x) => html`<li class=${x.fehler ? 'web-status-error' : ''}>
              <strong>${x.quelle === 'CRM-Abruf' ? t('Abruf durch das CRM') : x.quelle}</strong>
              <span>${x.status || '–'}</span>
              <span class="muted small">${t('geprüft {zeit}', { zeit: fmtDateTime(x.aktualisiert_at) })}</span>
            </li>`
          )}</ul>`}
      <p class="muted small">${t('Das CRM holt die Zahlen jeden Morgen um 8:15 Uhr aus dem Google Sheet „2026_12_23_beQ_Website_Suchdaten“.')}</p>
      ${isAdmin() && html`<button type="button" class="btn btn-small" disabled=${busy} onClick=${refresh}>${busy ? t('Wird abgerufen …') : t('Jetzt abrufen')}</button>`}
    <//>
  `
}
