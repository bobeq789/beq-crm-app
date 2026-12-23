// Website-Zahlen (Wunsch vom 23.12.2026, 92_website.sql): reine Rechnung für die Ansicht „Website“
// unter Statistiken (ui/website.js), ohne Oberfläche, damit sie sich prüfen lässt.
//
// Daten: website_wix (Besuche, Besucher, Formulare, Kontaktklicks je Tag), website_tage (Search Console
// je Tag), website_suchbegriffe (je Tag, Seite, Suchbegriff). Besuche und Besucher sind in der
// Messlücke vom 01.12. bis 22.12.2026 leer (null) und zählen dort als „keine Daten“, nicht als 0.
// Vergleich mit dem Vorzeitraum gleicher Länge über den Schnitt je Tag mit Daten, damit Lücken
// den Vergleich nicht verfälschen.
import { addDays } from './util.js'

// Seit diesem Tag zählt Wix nur Besucher, die im Cookie-Banner der Statistik zustimmen
export const CONSENT_DAY = '2026-12-23'
// Messlücke bei Wix (Besuche und Besucher)
export const GAP_FROM = '2026-12-01'
export const GAP_TO = '2026-12-22'
// Vergleichszeitraum vor Dezember
export const BASE_FROM = '2026-10-24'
export const BASE_TO = '2026-11-30'
export const PERIODS = [7, 28, 90]

// Letzter Tag der Auswertung: der jüngste Tag mit Daten, höchstens gestern (heute ist noch nicht fertig)
export function lastDay(data, today) {
  const yesterday = addDays(today, -1)
  let max = ''
  for (const r of [...(data.wix || []), ...(data.tage || [])]) if (r.datum > max) max = r.datum
  return max && max < yesterday ? max : yesterday
}

export function ranges(days, end) {
  const from = addDays(end, -(days - 1))
  const prevTo = addDays(from, -1)
  return { from, to: end, prevFrom: addDays(prevTo, -(days - 1)), prevTo }
}

export function daysBetween(from, to) {
  const out = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

const inRange = (r, from, to) => r.datum >= from && r.datum <= to
const num = (v) => (v == null || v === '' ? null : Number(v))

// Summe und Tage mit Daten einer Spalte im Zeitraum
export function sumOf(rows, key, from, to) {
  let sum = 0
  let days = 0
  for (const r of rows) {
    if (!inRange(r, from, to)) continue
    const v = num(r[key])
    if (v == null || Number.isNaN(v)) continue
    sum += v
    days++
  }
  return { sum, days, avg: days ? sum / days : null }
}

// Veränderung des Schnitts je Tag gegenüber dem Vorzeitraum, null wenn ein Zeitraum keine Daten hat
export function change(cur, prev) {
  if (cur.avg == null || prev.avg == null || prev.avg === 0) return null
  return (cur.avg - prev.avg) / prev.avg
}

function metric(rows, key, r, span) {
  const cur = sumOf(rows, key, r.from, r.to)
  const prev = sumOf(rows, key, r.prevFrom, r.prevTo)
  return { key, cur, prev, change: change(cur, prev), missing: span - cur.days, prevMissing: span - prev.days }
}

// Kennzahlen für den Zeitraum
export function websiteStats(data, days, today) {
  const end = lastDay(data, today)
  const r = ranges(days, end)
  const wix = data.wix || []
  const tage = data.tage || []
  const m = {
    besuche: metric(wix, 'besuche', r, days),
    besucher: metric(wix, 'besucher', r, days),
    formulare: metric(wix, 'formulare', r, days),
    kontaktklicks: metric(wix, 'kontaktklicks', r, days),
    klicks: metric(tage, 'klicks', r, days),
    impressionen: metric(tage, 'impressionen', r, days),
  }
  // CTR aus Summen, Position nach Impressionen gewichtet
  const pos = (from, to) => {
    let w = 0
    let s = 0
    for (const x of tage) {
      if (!inRange(x, from, to) || num(x.position) == null) continue
      const imp = num(x.impressionen) || 0
      w += imp
      s += imp * num(x.position)
    }
    return w ? s / w : null
  }
  const ctr = (c, i) => (i.sum > 0 && c.days ? c.sum / i.sum : null)
  m.ctr = { cur: ctr(m.klicks.cur, m.impressionen.cur), prev: ctr(m.klicks.prev, m.impressionen.prev) }
  m.position = { cur: pos(r.from, r.to), prev: pos(r.prevFrom, r.prevTo) }
  return { ...r, days, metrics: m, hasWix: wix.length > 0, hasGoogle: tage.length > 0 }
}

// Werte je Tag für den Verlauf (null heißt keine Daten)
export function series(rows, key, from, to) {
  const by = new Map(rows.map((r) => [r.datum, r]))
  return daysBetween(from, to).map((d) => {
    const r = by.get(d)
    const v = r ? num(r[key]) : null
    return { datum: d, value: v == null || Number.isNaN(v) ? null : v }
  })
}

// Top-Suchbegriffe oder Top-Seiten im Zeitraum (by: 'suchbegriff' oder 'seite')
export function topList(rows, by, from, to, limit = 10) {
  const map = new Map()
  for (const r of rows) {
    if (!inRange(r, from, to)) continue
    const k = String(r[by] || '')
    if (!k) continue
    const e = map.get(k) || { key: k, klicks: 0, impressionen: 0, posW: 0 }
    const imp = num(r.impressionen) || 0
    e.klicks += num(r.klicks) || 0
    e.impressionen += imp
    if (num(r.position) != null) e.posW += imp * num(r.position)
    map.set(k, e)
  }
  return [...map.values()]
    .map((e) => ({ key: e.key, klicks: e.klicks, impressionen: e.impressionen, ctr: e.impressionen ? e.klicks / e.impressionen : null, position: e.impressionen ? e.posW / e.impressionen : null }))
    .sort((a, b) => b.klicks - a.klicks || b.impressionen - a.impressionen || a.key.localeCompare(b.key))
    .slice(0, limit)
}

// Vergleich vor Dezember (24.10. bis 30.11.2026), nur wenn das CRM die Tage hat
export function baseline(wix) {
  const b = sumOf(wix, 'besuche', BASE_FROM, BASE_TO)
  if (b.days < 20) return null
  return { besuche: b.sum, avg: b.avg, formulare: sumOf(wix, 'formulare', BASE_FROM, BASE_TO).sum, days: b.days }
}

// Stand je Quelle aus „Info“ und eigenem Abruf, Fehler zuerst
export function sourceStatus(stand) {
  return [...(stand || [])]
    .map((s) => ({ ...s, fehler: !!s.fehler || /fehler/i.test(String(s.status || '')) }))
    .sort((a, b) => Number(b.fehler) - Number(a.fehler) || String(a.quelle).localeCompare(String(b.quelle)))
}

// Seitenadresse kürzer anzeigen (ohne https:// und www.)
export const shortUrl = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') || '/'
