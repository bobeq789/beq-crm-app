// Seitenleiste am Rechner (neues Design vom 06.12.2026, Stufe 1): ab 1024 px Breite ersetzt sie die
// Kopfleiste. Oben Logo und Suche (Strg+K), dann die Bereiche mit Zahlen, „Meine Pipelines“ (eigene,
// am Namen erkannt wie überall über isOwnProject()), „Zuletzt geöffnet“ (je Gerät gemerkt) und
// „Alle Pipelines“ (Fenster mit Suche), unten Daten (Kontakte, Firmen, beQ intern) und die eigene
// Person mit dem Zahnrad. Unter 1024 px bleibt die Kopfleiste aus main.js, am Handy die Leiste unten.
import { html, useState, useRef, useEffect, useLayoutEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { local, matches } from '../lib/util.js'
import {
  state,
  isDemo,
  isSuperAdmin,
  isAdmin,
  activeProjects,
  getProject,
  getStage,
  isOwnProject,
  ownWords,
  favoriteProjects,
  isFavoriteProject,
  toggleFavoriteProject,
  myEmail,
  memberName,
  projectArea,
  openDialog,
  closeDialog,
} from '../store.js'
import { Avatar, Modal, dialogKinds } from './common.js'
import { TopSearch } from './search.js'
import { t } from '../i18n.js'

const RECENT_KEY = 'beqcrm-recent-projects'
const SLIM_KEY = 'beqcrm-seitenleiste-schmal'

// Board merkt sich jede geöffnete Pipeline (neueste zuerst, höchstens 6)
export function rememberProject(id) {
  if (!id) return
  const list = (local.get(RECENT_KEY, []) || []).filter((x) => x !== id)
  list.unshift(id)
  local.set(RECENT_KEY, list.slice(0, 6))
}

// Offene Deals je Pipeline: nicht archiviert, nicht in einer Spalte der Art „done“
function openCounts() {
  const counts = new Map()
  for (const c of state.db.cards) {
    if (c.archived) continue
    const s = getStage(c.stage_id)
    if (s && s.kind === 'done') continue
    counts.set(c.project_id, (counts.get(c.project_id) || 0) + 1)
  }
  return counts
}

const onBoardId = (section, boardId) => (section === 'board' ? boardId : null)

const NAV = [
  { key: '', label: 'Übersicht', icon: 'home' },
  { key: 'postfach', label: 'Postfach', icon: 'mail' },
  { key: 'chat', label: 'Chat', icon: 'chat' },
  { key: 'kalender', label: 'Kalender', icon: 'calendar' },
  { key: 'meetings', label: 'Meetings', icon: 'meetings' },
  { key: 'sales', label: 'Statistiken', icon: 'sales' },
  { key: 'team', label: 'Team', icon: 'users', admin: true },
]
const DATA = [
  { key: 'kontakte', label: 'Kontakte', icon: 'contacts' },
  { key: 'firmen', label: 'Firmen', icon: 'orgs' },
  { key: 'intern', label: 'beQ intern', icon: 'book' },
]

function SideCount({ n, what }) {
  if (!n) return null
  return html`<span class="side-count" title=${n + ' ' + t(what)}><span aria-hidden="true">${n > 99 ? '99+' : n}</span><span class="sr-only">, ${n} ${t(what)}</span></span>`
}

function ProjectLink({ p, active, count, own, fav, slim }) {
  return html`<a
    href=${'#/board/' + p.id}
    title=${slim ? p.name : undefined}
    class=${'side-link side-project' + (active ? ' active' : '')}
    aria-current=${active ? 'page' : undefined}
  >
    <span class=${'side-dot ' + (projectArea(p) === 'intern' ? 'is-intern' : 'is-sales')} aria-hidden="true"></span>
    <span class="side-label">${p.name}</span>
    ${own && html`<span class="side-star" title=${t('Eigene Pipeline')} aria-label=${t('eigene Pipeline')}>★</span>`}
    ${fav && html`<span class="side-fav" title=${t('Favorit')} aria-label=${t('Favorit')}><${Icon} name="star" size=${12} /></span>`}
    ${p.nur_admins && html`<span class="side-lock" title=${t('Nur für Admins sichtbar')} aria-label=${t('nur für Admins sichtbar')}><${Icon} name="lock" size=${13} /></span>`}
    ${count ? html`<span class="side-num">${count}</span>` : null}
  </a>`
}

export function Sidebar({ section, boardId, counts, countText }) {
  const words = ownWords(myEmail(), memberName(myEmail()))
  const projects = activeProjects()
  const perProject = openCounts()
  // Eigene Pipelines: interne zuerst, dann die vertrieblichen
  const own = projects
    .filter((p) => isOwnProject(p, words))
    .sort((a, b) => (projectArea(a) === projectArea(b) ? 0 : projectArea(a) === 'sales' ? -1 : 1))
  // Favoriten (mit dem Stern markiert) nach den eigenen, in der Reihenfolge des Markierens
  const favs = favoriteProjects(words)
  const ownIds = new Set([...own, ...favs].map((p) => p.id))
  // Das gerade offene Board zählt sofort mit (Board merkt es sich erst nach dem Zeichnen)
  const recentIds = [...new Set([onBoardId(section, boardId), ...(local.get(RECENT_KEY, []) || [])].filter(Boolean))]
  const recent = recentIds
    .map((id) => getProject(id))
    .filter((p) => p && !p.archived && !ownIds.has(p.id))
    .slice(0, 3)
  const onBoard = section === 'board'
  const nav = NAV.filter((n) => (!n.superAdmin || isSuperAdmin()) && (!n.admin || isAdmin()))
  const me = myEmail()
  // Eingeklappt (nur Symbole) je Gerät gemerkt, damit breite Boards mehr Platz haben
  const [slim, setSlim] = useState(() => local.get(SLIM_KEY, '') === 'ja')
  useEffect(() => {
    document.body.classList.toggle('side-slim', slim)
    return () => document.body.classList.remove('side-slim')
  }, [slim])
  const toggleSlim = () => {
    local.set(SLIM_KEY, slim ? '' : 'ja')
    setSlim(!slim)
  }
  // Im eingeklappten Zustand stehen die Namen im Tooltip
  const tip = (text) => (slim ? text : undefined)
  return html`<aside class="sidebar" aria-label=${t('Navigation')}>
    <div class="side-top">
      <a class="side-brand" href="#/" aria-label=${t('beQ CRM, zur Startseite')}>
        <img src="img/logo-dunkel.svg" alt="beQ CRM" width="104" height="26" />
      </a>
      <button
        type="button"
        class="side-toggle"
        aria-label=${slim ? t('Seitenleiste ausklappen') : t('Seitenleiste einklappen')}
        title=${slim ? t('Seitenleiste ausklappen') : t('Seitenleiste einklappen')}
        aria-expanded=${!slim}
        onClick=${toggleSlim}
      >
        <${Icon} name=${slim ? 'chevron' : 'chevronLeft'} size=${18} />
      </button>
    </div>
    <div class="side-search"><${TopSearch} sidebar=${true} /></div>
    <nav class="side-nav" aria-label=${t('Bereiche')}>
      ${nav.map(
        (n) => html`<a
          key=${n.key}
          href=${'#/' + n.key}
          class=${'side-link' + (section === n.key ? ' active' : '')}
          aria-current=${section === n.key ? 'page' : undefined}
          title=${tip(t(n.label))}
        >
          <${Icon} name=${n.icon} size=${18} />
          <span class="side-label">${t(n.label)}</span>
          <${SideCount} n=${counts[n.key]} what=${countText[n.key]} />
        </a>`
      )}
    </nav>
    <div class="side-group">
      <div class="side-head">${t('Meine Pipelines & Favoriten')}</div>
      ${own.map((p) => html`<${ProjectLink} key=${p.id} slim=${slim} p=${p} own=${true} count=${perProject.get(p.id)} active=${onBoard && boardId === p.id} />`)}
      ${favs.map((p) => html`<${ProjectLink} key=${p.id} slim=${slim} p=${p} fav=${true} count=${perProject.get(p.id)} active=${onBoard && boardId === p.id} />`)}
      ${!own.length && !favs.length && html`<p class="side-empty">${t('Noch keine eigene Pipeline.')}</p>`}
    </div>
    ${recent.length > 0 &&
    html`<div class="side-group">
      <div class="side-head">${t('Zuletzt geöffnet')}</div>
      ${recent.map((p) => html`<${ProjectLink} key=${p.id} slim=${slim} p=${p} count=${perProject.get(p.id)} active=${onBoard && boardId === p.id} />`)}
    </div>`}
    <button type="button" class="side-link side-all" title=${tip(t('Alle Pipelines'))} onClick=${() => openDialog({ kind: 'alle-pipelines' })}>
      <${Icon} name="board" size=${18} />
      <span class="side-label">${t('Alle Pipelines')}</span>
    </button>
    <div class="side-group">
      <div class="side-head">${t('Daten')}</div>
      ${DATA.map(
        (n) => html`<a
          key=${n.key}
          href=${'#/' + n.key}
          class=${'side-link' + (section === n.key ? ' active' : '')}
          aria-current=${section === n.key ? 'page' : undefined}
          title=${tip(t(n.label))}
        >
          <${Icon} name=${n.icon} size=${18} />
          <span class="side-label">${t(n.label)}</span>
        </a>`
      )}
    </div>
    <div class="side-foot">
      <a class="side-me" href="#/einstellungen" title=${t('Einstellungen')}>
        <${Avatar} email=${me} />
        <span class="side-label">${memberName(me) || me}</span>
      </a>
      ${isDemo && html`<span class="demo-badge" title=${t('Alle Daten sind erfunden und liegen nur in diesem Browser')}>Demo</span>`}
      <a
        class=${'side-gear' + (section === 'einstellungen' ? ' active' : '')}
        href="#/einstellungen"
        aria-label=${t('Einstellungen')}
        title=${t('Einstellungen')}
        aria-current=${section === 'einstellungen' ? 'page' : undefined}
      >
        <${Icon} name="gear" size=${20} />
      </a>
    </div>
  </aside>`
}

// Stern zum Merken als Favorit (in „Alle Pipelines“ und am Board). Eigene Pipelines haben keinen,
// sie stehen ohnehin unter „Meine Pipelines & Favoriten“.
export function FavoriteButton({ project, cls = '' }) {
  const on = isFavoriteProject(project.id)
  const label = on ? t('Aus den Favoriten entfernen: {name}', { name: project.name }) : t('Als Favorit merken: {name}', { name: project.name })
  return html`<button
    type="button"
    class=${'fav-btn' + (on ? ' on' : '') + (cls ? ' ' + cls : '')}
    aria-pressed=${on}
    aria-label=${label}
    title=${on ? t('Aus den Favoriten entfernen') : t('Als Favorit merken')}
    onClick=${(e) => {
      e.preventDefault()
      e.stopPropagation()
      toggleFavoriteProject(project.id)
    }}
  >
    <${Icon} name="star" size=${18} />
  </button>`
}

// Fenster „Alle Pipelines“: Suche oben, darunter „Intern“ und „Extern / Sales“ wie in der Klappliste
// am Board. Leere Pipelines stehen mit, gelöscht wird hier nichts.
function AllProjects() {
  const [q, setQ] = useState('')
  const inputRef = useRef()
  useLayoutEffect(() => inputRef.current && inputRef.current.focus(), [])
  const words = ownWords(myEmail(), memberName(myEmail()))
  const perProject = openCounts()
  const list = activeProjects().filter((p) => !q.trim() || matches(q, p.name))
  const groups = [
    { key: 'intern', title: t('Intern'), items: list.filter((p) => projectArea(p) === 'intern') },
    { key: 'sales', title: t('Extern / Sales'), items: list.filter((p) => projectArea(p) === 'sales') },
  ]
  // Eigene oben, sonst Reihenfolge wie in der Klappliste
  for (const g of groups) g.items.sort((a, b) => (isOwnProject(b, words) ? 1 : 0) - (isOwnProject(a, words) ? 1 : 0))
  return html`<${Modal} title=${t('Alle Pipelines')} onClose=${closeDialog}>
    <input
      ref=${inputRef}
      type="search"
      class="all-projects-search"
      placeholder=${t('Pipeline suchen')}
      aria-label=${t('Pipeline suchen')}
      value=${q}
      onInput=${(e) => setQ(e.target.value)}
    />
    ${groups.map(
      (g) =>
        g.items.length > 0 &&
        html`<div class="all-projects-group" key=${g.key}>
          <div class="all-projects-head">${g.title}</div>
          <ul class="all-projects">
            ${g.items.map(
              (p) => html`<li key=${p.id} class="all-projects-row">
                <a href=${'#/board/' + p.id} onClick=${closeDialog}>
                  <span class=${'side-dot ' + (g.key === 'intern' ? 'is-intern' : 'is-sales')} aria-hidden="true"></span>
                  <span class="all-projects-name">${p.name}</span>
                  ${isOwnProject(p, words) && html`<span class="side-star" aria-label=${t('eigene Pipeline')}>★</span>`}
                  ${p.nur_admins && html`<span class="side-lock" aria-label=${t('nur für Admins sichtbar')}><${Icon} name="lock" size=${13} /></span>`}
                  <span class="muted">${perProject.get(p.id) || 0}</span>
                </a>
                ${isOwnProject(p, words) ? html`<span class="fav-spacer" aria-hidden="true"></span>` : html`<${FavoriteButton} project=${p} />`}
              </li>`
            )}
          </ul>
        </div>`
    )}
    ${!list.length && html`<p class="empty">${t('Keine Pipeline gefunden.')}</p>`}
  <//>`
}
dialogKinds['alle-pipelines'] = AllProjects
