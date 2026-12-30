// Systemwache und App-Fehler für Admins (Wunsch vom 23.12.2026, 91_systemwache.sql).
// SystemNotices: offene Meldungen der stündlichen Prüfung, oben in der Übersicht und auf der Team-Seite.
// AppErrorsTile: Fehler und Hänger aus den Browsern der letzten 7 Tage, zusammengefasst je Meldung.
// Dazu OutboxBar: Leiste, solange Änderungen ohne Netz im Ausgang warten (store.js, für alle).
import { html, useState, useEffect } from '../lib/preact.js'
import { fmtDateTime, fmtDate, fmtTime, norm } from '../lib/util.js'
import { state, isAdmin, getApi, memberName, outboxCount, flushOutbox, loadSystemNotices, startedOffline, retryConnection } from '../store.js'
import { navigate } from '../router.js'
import { Tile } from './common.js'
import { Icon } from '../lib/icons.js'
import { t } from '../i18n.js'

const ART_LABEL = { postfach: 'Postfach', zeitplan: 'Zeitplan', dienste: 'Dienste', sicherung: 'Sicherung', meta: 'Meta', app: 'App' }
const ERR_LABEL = { fehler: 'Fehler', haenger: 'Hänger', speichern: 'Speichern', verbindung: 'Verbindung' }

// Kasten oben in der Übersicht: nur Admins, nur wenn etwas offen ist
export function SystemNoticesBox() {
  if (!isAdmin()) return null
  const list = state.systemNotices || []
  if (!list.length) return null
  return html`<section class="sys-box" role="status" aria-label=${t('Systemwache')}>
    <div class="sys-box-head">
      <${Icon} name="alert" size=${18} />
      <strong>${list.length === 1 ? t('Systemwache: 1 Hinweis') : t('Systemwache: {n} Hinweise', { n: list.length })}</strong>
      <button type="button" class="btn btn-small" onClick=${() => navigate('/team')}>${t('Details')}</button>
    </div>
    <ul class="sys-list">
      ${list.slice(0, 3).map((m) => html`<li key=${m.schluessel}>${m.text}</li>`)}
      ${list.length > 3 && html`<li class="muted">${t('und {n} weitere', { n: list.length - 3 })}</li>`}
    </ul>
  </section>`
}

export function SystemNoticesTile() {
  useEffect(() => {
    loadSystemNotices(true)
  }, [])
  const list = state.systemNotices || []
  return html`<${Tile} title=${t('Systemwache')}>
    <p class="muted small">${t('Das CRM prüft jede Stunde Postfächer, Zeitpläne, Dienste, die nächtliche Sicherung, Meta und die App-Fehler. Behobenes verschwindet von selbst.')}</p>
    ${list.length
      ? html`<ul class="sys-list sys-list-full">
          ${list.map(
            (m) => html`<li key=${m.schluessel}>
              <span class="badge">${t(ART_LABEL[m.art] || m.art)}</span>
              <span>${m.text}</span>
              <span class="muted small">${t('seit {when}', { when: fmtDateTime(m.seit) })}</span>
            </li>`
          )}
        </ul>`
      : html`<p class="sys-ok"><${Icon} name="check" size=${16} /> ${t('Alles in Ordnung.')}</p>`}
  <//>`
}

// Gleiche Meldungen zusammenfassen: Anzahl, Personen, Versionen, zuletzt
export function groupAppErrors(rows) {
  const map = new Map()
  for (const r of rows || []) {
    const key = r.art + '|' + r.meldung + '|' + (r.quelle || '')
    let g = map.get(key)
    if (!g) {
      g = { key, art: r.art, meldung: r.meldung, quelle: r.quelle || null, anzahl: 0, people: new Set(), versions: new Set(), pages: new Set(), devices: new Set(), last: null, maxMs: 0 }
      map.set(key, g)
    }
    g.anzahl += Number(r.anzahl || 1)
    if (r.email) g.people.add(norm(r.email))
    if (r.version) g.versions.add(String(r.version).replace('beqcrm-v', ''))
    if (r.seite) g.pages.add(r.seite)
    if (r.geraet) g.devices.add(r.geraet)
    if (!g.last || r.created_at > g.last) g.last = r.created_at
    if (r.dauer_ms) g.maxMs = Math.max(g.maxMs, r.dauer_ms)
  }
  return [...map.values()].sort((a, b) => String(b.last).localeCompare(String(a.last)))
}

export function AppErrorsTile() {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    const api = getApi()
    if (!api.appErrors) return setRows([])
    api.appErrors(7).then((r) => setRows(r || [])).catch(() => setRows([]))
  }, [])
  const groups = rows ? groupAppErrors(rows) : []
  return html`<${Tile} title=${t('App-Fehler (7 Tage)')}>
    <p class="muted small">${t('Fehler und Hänger aus den Browsern des Teams, ohne Inhalte. So fallen Probleme auf, bevor sich jemand meldet.')}</p>
    ${rows === null
      ? html`<p class="muted small">${t('Wird geladen …')}</p>`
      : !groups.length
        ? html`<p class="sys-ok"><${Icon} name="check" size=${16} /> ${t('Keine Fehler in den letzten 7 Tagen.')}</p>`
        : html`<div class="card-table-wrap">
            <table class="sales-table team-table app-errors">
              <thead>
                <tr><th>${t('Art')}</th><th>${t('Meldung')}</th><th>${t('Anzahl')}</th><th>${t('Wer')}</th><th>${t('Version')}</th><th>${t('Zuletzt')}</th></tr>
              </thead>
              <tbody>
                ${groups.slice(0, 50).map(
                  (g) => html`<tr key=${g.key}>
                    <td><span class=${'badge' + (g.art === 'haenger' ? ' badge-old' : '')}>${t(ERR_LABEL[g.art] || g.art)}</span></td>
                    <td class="app-err-msg">
                      <div>${g.meldung}</div>
                      <div class="muted small">${[g.quelle, [...g.pages].slice(0, 3).join(', '), [...g.devices].slice(0, 2).join(' · ')].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td class="ct-num">${g.anzahl}</td>
                    <td>${[...g.people].map((e) => memberName(e)).join(', ')}</td>
                    <td>${[...g.versions].sort().join(', ')}</td>
                    <td class="muted small">${fmtDateTime(g.last)}</td>
                  </tr>`
                )}
              </tbody>
            </table>
          </div>`}
  <//>`
}

// Leiste, solange gemerkte Änderungen auf das Netz warten
export function OutboxBar() {
  const n = outboxCount()
  if (!n && startedOffline()) {
    // Ohne Netz gestartet, zu sehen ist der Stand vom Gerät (data/cache.js)
    const at = state.deviceSavedAt ? new Date(state.deviceSavedAt) : null
    return html`<div class="outbox-bar" role="status">
      <${Icon} name="sync" size=${20} />
      <span>${at ? t('Keine Verbindung. Du siehst den Stand vom {datum}, {zeit} Uhr.', { datum: fmtDate(at), zeit: fmtTime(at) }) : t('Keine Verbindung. Du siehst den zuletzt gespeicherten Stand.')}</span>
      <button type="button" class="btn btn-small" onClick=${() => retryConnection()}>${t('Jetzt versuchen')}</button>
    </div>`
  }
  if (!n) return null
  return html`<div class="outbox-bar" role="status">
    <${Icon} name="sync" size=${20} />
    <span>${n === 1 ? t('Keine Verbindung. 1 Änderung wartet und wird gespeichert, sobald das Netz wieder da ist.') : t('Keine Verbindung. {n} Änderungen warten und werden gespeichert, sobald das Netz wieder da ist.', { n })}</span>
    <button type="button" class="btn btn-small" onClick=${() => flushOutbox()}>${t('Jetzt versuchen')}</button>
  </div>`
}
