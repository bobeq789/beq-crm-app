// Team-Überblick über die Aufgaben (Entscheidung vom 24.11.2026, damals nur für den Super-Admin).
// Seit 07.12.2026 für alle Admins, mit zweitem Reiter „Tätigkeitsbericht“ (ui/report.js, Wunsch vom
// 07.12.2026). Mitglieder sehen die Seite nicht.
// Je Person: offen, überfällig, diese Woche fällig, wartet, offene Aktivitäten, erledigt in den
// letzten 7 Tagen. Je Projekt dasselbe plus Aufgaben ohne Zuständige. Ein Klick auf eine Person
// öffnet ihre Pipeline, ein Klick auf ein Projekt das Board.
// Nur eine Ansicht: Die Datenbank ändert sich dafür nicht, Aufgaben sieht ohnehin das ganze Team.
// Archivierte Aufgaben zählen nicht mit.
import { html } from '../lib/preact.js'
import { todayStr, endOfWeekStr, addDays, norm, fmtDateTime } from '../lib/util.js'
import { state, activeMembers, activeProjects, cardKind, isCardOf, activityHolder, isAdmin } from '../store.js'
import { navigate } from '../router.js'
import { PageHead, Tile, Empty, Dot, Avatar, Segmented } from './common.js'
import { ActivityReport } from './report.js'
import { SystemNoticesTile, AppErrorsTile } from './systemwache.js'
import { t } from '../i18n.js'
import { versionNumber, latestVersion } from '../update.js'

function Stat({ label, value, sub, main = false, alert = false }) {
  return html`<div class=${'stat' + (main ? ' stat-main' : '')}>
    <span class="stat-label">${t(label)}</span>
    <span class=${'stat-value' + (alert && value > 0 ? ' stat-alert' : '')}>${value}</span>
    ${sub && html`<span class="muted small">${t(sub)}</span>`}
  </div>`
}

// Zahlen für eine Menge Aufgaben
function countsOf(cards, today, weekEnd, weekAgo) {
  const open = cards.filter((c) => cardKind(c) !== 'done')
  return {
    open: open.length,
    overdue: open.filter((c) => c.due_date && c.due_date < today).length,
    week: open.filter((c) => c.due_date && c.due_date >= today && c.due_date <= weekEnd).length,
    waiting: open.filter((c) => cardKind(c) === 'waiting').length,
    done: cards.filter((c) => cardKind(c) === 'done' && String(c.stage_changed_at).slice(0, 10) >= weekAgo).length,
  }
}

const num = (n, alert = false) => html`<td class=${'ct-num' + (alert && n > 0 ? ' team-alert' : '')}>${n}</td>`

// Reiter über die Adresse: #/team (Überblick), #/team?bericht=<Adresse> (Tätigkeitsbericht dieser Person)
export function TeamPage({ params }) {
  if (!isAdmin()) {
    return html`<div class="page"><${PageHead} kicker="Team" title="Team" /><${Empty}>${t('Diese Seite sehen nur Admins.')}<//></div>`
  }
  const bericht = params ? params.get('bericht') : null
  const tab = bericht !== null ? 'bericht' : 'ueberblick'
  const tabs = html`<div class="sales-tabs no-print">
    <${Segmented}
      label="Ansicht"
      options=${[
        { value: 'ueberblick', label: 'Überblick' },
        { value: 'bericht', label: 'Tätigkeitsbericht' },
      ]}
      value=${tab}
      onChange=${(v) => navigate('/team', v === 'bericht' ? { bericht: '' } : undefined)}
    />
  </div>`
  if (tab === 'bericht') {
    return html`<div class="page page-team">
      <${PageHead} kicker="Team" title="Tätigkeitsbericht" />
      ${tabs}
      <p class="muted">${t('Nur für Admins. Was eine Person im gewählten Zeitraum im CRM gemacht hat.')}</p>
      <${ActivityReport} initialEmail=${bericht} />
    </div>`
  }
  return html`<${TeamOverview} tabs=${tabs} />`
}

function TeamOverview({ tabs }) {
  const today = todayStr()
  const weekEnd = endOfWeekStr()
  const weekAgo = addDays(today, -7)
  const cards = state.db.cards.filter((c) => !c.archived)
  const acts = (state.db.aktivitaeten || []).filter((a) => !a.erledigt_at)
  const total = countsOf(cards, today, weekEnd, weekAgo)

  const people = activeMembers().map((t) => {
    const e = norm(t.email)
    const mine = cards.filter((c) => isCardOf(c, e))
    const myActs = acts.filter((a) => activityHolder(a) === e)
    return {
      member: t,
      ...countsOf(mine, today, weekEnd, weekAgo),
      acts: myActs.length,
      actsOverdue: myActs.filter((a) => a.faellig < today).length,
    }
  })
  const projects = activeProjects().map((p) => {
    const list = cards.filter((c) => c.project_id === p.id)
    return {
      project: p,
      ...countsOf(list, today, weekEnd, weekAgo),
      nobody: list.filter((c) => cardKind(c) !== 'done' && !c.assignee && !(c.mitzustaendig || []).length).length,
    }
  })

  return html`<div class="page page-team">
    <${PageHead} kicker="Team" title="Team-Überblick" />
    ${tabs}
    <p class="muted">${t('Deals aller Pipelines ohne Archiv. Nur Admins sehen diese Seite. Deals mit mehreren Zuständigen zählen bei jeder Person.')}</p>
    <div class="stats">
      <${Stat} main=${true} label="Offen" value=${total.open} sub="ohne Erledigt" />
      <${Stat} label="Überfällig" value=${total.overdue} alert=${true} sub="Fälligkeit vorbei" />
      <${Stat} label="Diese Woche fällig" value=${total.week} sub=${'bis Sonntag'} />
      <${Stat} label="Wartet auf Rückmeldung" value=${total.waiting} />
      <${Stat} label="Erledigt" value=${total.done} sub="in den letzten 7 Tagen" />
    </div>

    <${Tile} title="Je Person">
      <div class="card-table-wrap">
        <table class="sales-table team-table">
          <thead>
            <tr><th>${t('Person')}</th><th>${t('Offen')}</th><th>${t('Überfällig')}</th><th>${t('Diese Woche')}</th><th>${t('Wartet')}</th><th>${t('Aktivitäten offen')}</th><th>${t('Erledigt (7 Tage)')}</th><th><span class="sr-only">${t('Tätigkeitsbericht')}</span></th></tr>
          </thead>
          <tbody>
            ${people.map(
              (p) => html`<tr key=${p.member.email}>
                <td><button type="button" class="ct-link" title=${t('Pipeline öffnen')} onClick=${() => navigate('/board/meine', { von: norm(p.member.email) })}><${Avatar} email=${p.member.email} /> ${p.member.name}</button></td>
                ${num(p.open)}${num(p.overdue, true)}${num(p.week)}${num(p.waiting)}
                <td class=${'ct-num' + (p.actsOverdue > 0 ? ' team-alert' : '')}>${p.acts}${p.actsOverdue > 0 ? ' ' + t('({n} überfällig)', { n: p.actsOverdue }) : ''}</td>
                ${num(p.done)}
                <td><button type="button" class="btn btn-small" onClick=${() => navigate('/team', { bericht: norm(p.member.email) })}>${t('Bericht')}</button></td>
              </tr>`
            )}
          </tbody>
        </table>
      </div>
    <//>

    <${SystemNoticesTile} />
    <${AppErrorsTile} />
    <${AppVersions} />

    <${Tile} title="Je Pipeline">
      <div class="card-table-wrap">
        <table class="sales-table team-table">
          <thead>
            <tr><th>${t('Pipeline')}</th><th>${t('Offen')}</th><th>${t('Überfällig')}</th><th>${t('Diese Woche')}</th><th>${t('Wartet')}</th><th>${t('Ohne Zuständige')}</th><th>${t('Erledigt (7 Tage)')}</th></tr>
          </thead>
          <tbody>
            ${projects.map(
              (p) => html`<tr key=${p.project.id}>
                <td><button type="button" class="ct-link" title=${t('Pipeline öffnen')} onClick=${() => navigate('/board/' + p.project.id)}><${Dot} color=${p.project.color} /> ${p.project.name}</button></td>
                ${num(p.open)}${num(p.overdue, true)}${num(p.week)}${num(p.waiting)}${num(p.nobody, true)}${num(p.done)}
              </tr>`
            )}
          </tbody>
        </table>
      </div>
    <//>
  </div>`
}

// Wer welche Version der App gerade offen hat (Anwesenheit in chat.js, seit App Version 87).
// Fassungen vor 87 schicken keine Version mit und stehen als „älter als 87“ da. Wer nicht online ist,
// steht mit der zuletzt gemeldeten Version (team_members.app_version, 86_app_version.sql, ab Version 103).
function AppVersions() {
  const latest = versionNumber(latestVersion())
  const online = new Set(state.chat.online || [])
  const rows = activeMembers()
    .filter((m) => m.role !== 'gast')
    .map((m) => {
      const e = norm(m.email)
      const list = online.has(e) ? (state.chat.versions || {})[e] || [null] : []
      const nums = list.map(versionNumber)
      const oldest = nums.length ? (nums.some((n) => n == null) ? null : Math.min(...nums)) : undefined
      return { member: m, devices: list.length, nums, oldest, last: versionNumber(m.app_version), lastAt: m.app_version_at || null }
    })
    .sort(
      (a, b) =>
        Number(b.devices > 0) - Number(a.devices > 0) ||
        String(b.lastAt || '').localeCompare(String(a.lastAt || '')) ||
        a.member.name.localeCompare(b.member.name, 'de')
    )
  const isCurrent = (n) => n != null && latest != null && n >= latest
  const label = (n) => (n == null ? t('älter als 87') : t('Version {v}', { v: n }))
  return html`<${Tile} title=${t('App-Version')}>
    <p class="muted small">${t('Wer welche Version der App gerade offen hat, sonst die zuletzt gemeldete. Ältere Versionen laden sich ab Version 87 von selbst neu.')}</p>
    <ul class="app-versions">
      ${rows.map(
        (r) => html`<li key=${r.member.email}>
          <${Avatar} email=${r.member.email} />
          <span class="av-name">${r.member.name}</span>
          ${r.devices === 0
            ? r.last != null
              ? html`<span class="av-versions">
                  <span class=${'badge' + (isCurrent(r.last) ? ' badge-ok' : ' badge-old')}>${t('Zuletzt Version {v}', { v: r.last })}, ${isCurrent(r.last) ? t('aktuell') : t('veraltet')}</span>
                  <span class="muted small">${t('nicht online, gemeldet {when}', { when: fmtDateTime(r.lastAt) })}</span>
                </span>`
              : html`<span class="muted small">${t('nicht online, noch keine Meldung')}</span>`
            : html`<span class="av-versions">
                ${[...new Set(r.nums)].map((n) => {
                  const current = isCurrent(n)
                  return html`<span key=${String(n)} class=${'badge' + (current ? ' badge-ok' : ' badge-old')}>${label(n)}, ${current ? t('aktuell') : t('veraltet')}</span>`
                })}
                ${r.devices > 1 && html`<span class="muted small">${t('{n} Geräte', { n: r.devices })}</span>`}
              </span>`}
        </li>`
      )}
    </ul>
  <//>`
}
