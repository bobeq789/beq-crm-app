// Einstieg der App: Rahmen (Kopfleiste, Navigation), Seitenwahl, Fenster über der Seite, Service Worker
import { html, render, useEffect, useState } from './lib/preact.js'
import { Icon } from './lib/icons.js'
// install.js früh laden, damit „beforeinstallprompt“ von Chrome nicht verloren geht
import './install.js'
import { useStore, boot, isDemo, isGuest, isSuperAdmin, isAdmin, state, getCard, internProjectOf, myEmail } from './store.js'
import { useRoute } from './router.js'
import { local } from './lib/util.js'
import { Dialogs, Toasts, useMedia, SIDEBAR_QUERY } from './ui/common.js'
import { Sidebar } from './ui/sidebar.js'
import { TimerBar } from './ui/zeiten.js'
import { Overview, overviewCount } from './ui/overview.js'
import { Board } from './ui/board.js'
import { TeamPage } from './ui/team.js'
import { CardPanel } from './ui/card.js'
import { CalendarPage, EventPanel } from './ui/calendar.js'
import { MeetingsList, MeetingDetail, MeetingNew } from './ui/meetings.js'
import { ContactsList, ContactDetail, ContactForm } from './ui/contacts.js'
import { OrgsList, OrgDetail, OrgForm } from './ui/orgs.js'
import { SettingsPage } from './ui/prefs.js'
import { SharedPage } from './ui/shared.js'
import { SalesPage } from './ui/sales.js'
import { PostfachPage } from './ui/postfach.js'
import { InternPage } from './ui/intern.js'
import { TopSearch } from './ui/search.js'
import { ChatPage, chatDialogs } from './ui/chat.js'
import './ui/calls.js'
import { unreadTotal } from './chat.js'
import { Modal, dialogKinds } from './ui/common.js'
import { openDialog, closeDialog, confirmDialog } from './store.js'
import { Login, SetPassword, NotMember, AuthError, AuthOffline, Splash, MfaEnroll, MfaVerify } from './ui/auth.js'
import { ClaudeConsent } from './ui/claude.js'
import { t } from './i18n.js'
import { startUpdateCheck, reloadNow, busyEditing, updateStatus } from './update.js'
import { startAutoRefresh } from './autorefresh.js'
import { startErrorLog } from './errorlog.js'
import { OutboxBar } from './ui/systemwache.js'

const NAV_TEAM = [
  { key: '', label: 'Übersicht', icon: 'home' },
  { key: 'board', label: 'Board', icon: 'board' },
  { key: 'chat', label: 'Chat', icon: 'chat' },
  { key: 'sales', label: 'Statistiken', icon: 'sales' },
  { key: 'kalender', label: 'Kalender', icon: 'calendar' },
  { key: 'postfach', label: 'Postfach', icon: 'mail' },
  { key: 'meetings', label: 'Meetings', icon: 'meetings' },
  { key: 'kontakte', label: 'Kontakte', icon: 'contacts' },
  { key: 'firmen', label: 'Firmen', icon: 'orgs' },
  // Team-Überblick und Tätigkeitsbericht nur für Admins (bis 07.12.2026 nur der Super-Admin)
  { key: 'team', label: 'Team', icon: 'users', admin: true },
]
const navTeam = () => NAV_TEAM.filter((n) => (!n.superAdmin || isSuperAdmin()) && (!n.admin || isAdmin()))
const NAV_GUEST = [
  { key: 'geteilt', label: 'Geteilt', icon: 'share' },
  { key: 'chat', label: 'Chat', icon: 'chat' },
]
// Am Handy unten nur fünf Bereiche und „Mehr“, der Rest steckt hinter „Mehr“.
// „Meine Pipeline“ / „Pipeline von …“ gibt es nicht mehr (Entscheidung vom 24.11.2026): Jede Person
// hat das Board „Intern <Name>“. Die alten Adressen #/pipeline und #/board/meine (Mitteilungen, Links)
// öffnen dieses Board, mit ?karte= das Board der Karte (pipelineTarget()).
// Neues Design (Entscheidung vom 06.12.2026): vier Bereiche und „Mehr“, der Kalender steht unter „Mehr“
const MOBILE_MAIN = ['', 'board', 'chat', 'postfach']
// Am Rechner zwischen 760 und 1279 px stecken diese zusätzlich hinter „Mehr“ (styles.css, .nav-minor)
const NAV_MINOR = ['meetings', 'firmen', 'team']

function NavMore() {
  const more = navTeam().filter((n) => !MOBILE_MAIN.includes(n.key))
  return html`<${Modal} title=${t('Mehr')} onClose=${closeDialog}>
    <ul class="nav-more">
      ${more.map(
        (n) => html`<li key=${n.key}>
          <a href=${'#/' + n.key} onClick=${closeDialog}><${Icon} name=${n.icon} size=${22} /> ${t(n.label)}</a>
        </li>`
      )}
      <li><a href="#/intern" onClick=${closeDialog}><${Icon} name="book" size=${22} /> ${t('beQ intern')}</a></li>
      <li><a href="#/einstellungen" onClick=${closeDialog}><${Icon} name="gear" size=${22} /> ${t('Einstellungen')}</a></li>
    </ul>
  <//>`
}
dialogKinds['nav-more'] = NavMore
Object.assign(dialogKinds, chatDialogs)

// Ziel der alten Adressen #/pipeline und #/board/meine: mit ?karte= das Board der Karte, sonst
// „Intern <Name>“ der Person aus ?von= (ohne: ich), sonst das zuletzt gewählte oder erste Board
function pipelineTarget(params) {
  const card = params.get('karte') ? getCard(params.get('karte')) : null
  if (card) return card.project_id
  const own = internProjectOf(params.get('von') || myEmail())
  return own ? own.id : null
}

function Page({ route }) {
  const [section, id, sub] = route.parts
  // Gäste sehen nur „Geteilt“, den Chat (Kanäle, in die sie eingeladen sind) und die Einstellungen
  if (isGuest()) {
    if (section === 'einstellungen') return html`<${SettingsPage} />`
    if (section === 'chat') return html`<${ChatPage} raumId=${id} verlauf=${route.params.get('verlauf')} nachricht=${route.params.get('nachricht')} />`
    return html`<${SharedPage} />`
  }
  switch (section) {
    case undefined:
      return html`<${Overview} />`
    case 'board': {
      // Ohne Projekt in der Adresse: zuletzt gewählt, beim ersten Mal das eigene „Intern <Name>“
      const last = local.get('beqcrm-last-project')
      if (id === 'meine' || (!id && (!last || last === 'meine'))) return html`<${Board} projectId=${pipelineTarget(route.params)} />`
      return html`<${Board} projectId=${id} archiveOpen=${sub === 'archiv'} archiveQuery=${route.params.get('q') || ''} />`
    }
    case 'chat':
      return html`<${ChatPage} raumId=${id} verlauf=${route.params.get('verlauf')} nachricht=${route.params.get('nachricht')} />`
    case 'pipeline':
      return html`<${Board} projectId=${pipelineTarget(route.params)} />`
    case 'team':
      return html`<${TeamPage} params=${route.params} />`
    case 'sales':
      return html`<${SalesPage} />`
    case 'kalender':
      return html`<${CalendarPage} />`
    case 'postfach':
      return html`<${PostfachPage} />`
    case 'meetings':
      if (id === 'neu') return html`<${MeetingNew} />`
      return id ? html`<${MeetingDetail} id=${id} key=${id} />` : html`<${MeetingsList} />`
    case 'kontakte':
      if (id === 'neu') return html`<${ContactForm} key="neu" />`
      if (id && sub === 'bearbeiten') return html`<${ContactForm} id=${id} key=${'edit' + id} />`
      return id ? html`<${ContactDetail} id=${id} />` : html`<${ContactsList} />`
    case 'firmen':
      if (id === 'neu') return html`<${OrgForm} key="neu" />`
      if (id && sub === 'bearbeiten') return html`<${OrgForm} id=${id} key=${'edit' + id} />`
      return id ? html`<${OrgDetail} id=${id} />` : html`<${OrgsList} />`
    case 'einstellungen':
      return html`<${SettingsPage} />`
    // Seite „beQ intern“ (48_intern.sql), Gäste nie (oben schon abgefangen)
    case 'intern':
      return html`<${InternPage} />`
    default:
      return html`<${Overview} />`
  }
}

// Zahlen in der Navigation (Nachtrag Follow-up, B1): an „Übersicht“ das Fällige plus „Antwort
// da“, am „Postfach“ die neuen Mails seit dem letzten Blick. Kreis in Grün mit Navy-Schrift.
function NavCount({ n, what }) {
  if (!n) return null
  return html`<span class="nav-count" title=${n + ' ' + t(what)}><span aria-hidden="true">${n > 99 ? '99+' : n}</span><span class="sr-only">, ${n} ${t(what)}</span></span>`
}

// Dieselbe Zahl wie an „Übersicht“ am App-Symbol (wo der Browser es kann), in der Hauptansicht
function useAppBadge(n) {
  useEffect(() => {
    try {
      if (n && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {})
      else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {})
    } catch {
      // Ohne App-Symbol (zum Beispiel im normalen Browserfenster) nichts tun
    }
  }, [n])
}

// Neue Version veröffentlicht (update.js): Hinweis mit „Neu laden“
// Neue Version: Countdown, dann neu laden (update.js, seit App Version 87). Zählt selbst jede Sekunde,
// damit nicht die ganze App jede Sekunde neu zeichnet.
function UpdateBar() {
  const [st, setSt] = useState(() => updateStatus(null))
  useEffect(() => {
    let deadline = null
    let gone = false
    const tick = () => {
      if (gone) return
      const s = updateStatus(deadline)
      deadline = s.deadline
      setSt(s)
      if (s.action === 'reload') {
        gone = true
        reloadNow()
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => {
      gone = true
      clearInterval(id)
    }
  }, [])
  const reload = async () => {
    if (busyEditing() && !(await confirmDialog({ title: t('Jetzt neu laden?'), text: t('Was du gerade schreibst und noch nicht gespeichert hast, geht dabei verloren.'), confirmLabel: t('Neu laden') }))) return
    reloadNow()
  }
  const secs = st.deadline ? Math.max(0, Math.ceil((st.deadline - Date.now()) / 1000)) : null
  return html`<div class="update-bar" role="status">
    <${Icon} name="sync" size=${22} />
    <span>
      ${t('Es gibt eine neue Version der App.')}
      ${' '}
      ${st.action === 'count' || st.action === 'reload'
        ? t('Sie wird in {n} Sekunden geladen.', { n: secs })
        : st.action === 'wait'
          ? t('Sie wird geladen, sobald du gespeichert hast.')
          : ''}
    </span>
    <button type="button" class="btn" onClick=${reload}>${t('Jetzt neu laden')}</button>
  </div>`
}

function Shell({ route }) {
  const guest = isGuest()
  const nav = guest ? NAV_GUEST : navTeam()
  const counts = guest ? { chat: unreadTotal() } : { '': overviewCount(), postfach: state.followUp.newMail.length, chat: unreadTotal() }
  const countText = { '': 'fällig', postfach: 'neu', chat: 'ungelesen' }
  useAppBadge(counts[''] || 0)
  // Die alte Adresse #/pipeline gehört zum Board
  const section = route.parts[0] === 'pipeline' ? 'board' : route.parts[0] || (guest ? 'geteilt' : '')
  const cardId = route.params.get('karte')
  const eventId = guest ? null : route.params.get('termin')
  const home = guest ? '#/geteilt' : '#/'
  // Ab 1024 px Seitenleiste statt Kopfleiste (neues Design, nicht für Gäste)
  const side = useMedia(SIDEBAR_QUERY) && !guest
  const boardId = section === 'board' ? route.parts[1] || local.get('beqcrm-last-project') : null
  return html`<div class=${'shell' + (side ? ' shell-side' : '')}>
    ${side
      ? html`<${Sidebar} section=${section} boardId=${boardId} counts=${counts} countText=${countText} />`
      : html`<header class="topbar">
      <a class="brand" href=${home} aria-label=${t('beQ CRM, zur Startseite')}>
        <img src="img/logo-dunkel.svg" alt="beQ CRM" width="104" height="26" />
      </a>
      ${!guest && html`<div class="topsearch"><${TopSearch} /></div>`}
      <nav class="topnav" aria-label=${t('Bereiche')}>
        ${nav.map(
          (n) => html`<a
            href=${'#/' + n.key}
            class=${[section === n.key ? 'active' : '', !guest && !MOBILE_MAIN.includes(n.key) ? 'nav-extra' : '', !guest && NAV_MINOR.includes(n.key) ? 'nav-minor' : ''].filter(Boolean).join(' ')}
            aria-current=${section === n.key ? 'page' : undefined}
          >
            ${t(n.label)}<${NavCount} n=${counts[n.key]} what=${countText[n.key]} />
          </a>`
        )}
        ${!guest &&
        html`<button type="button" class=${'topnav-more' + (!MOBILE_MAIN.includes(section) && section !== 'einstellungen' ? ' active' : '')} onClick=${() => openDialog({ kind: 'nav-more' })}>
          ${t('Mehr')}
        </button>`}
      </nav>
      <div class="topbar-right">
        ${isDemo && html`<span class="demo-badge" title=${t('Alle Daten sind erfunden und liegen nur in diesem Browser')}>${guest ? t('Demo · Gast') : 'Demo'}</span>`}
        ${!guest &&
        html`<a
          class=${'header-btn header-intern' + (section === 'intern' ? ' active' : '')}
          href="#/intern"
          aria-label=${t('beQ intern')}
          title=${t('Links und Dateien für das Team')}
          aria-current=${section === 'intern' ? 'page' : undefined}
        >
          <${Icon} name="book" size=${20} /><span class="header-intern-text">${t('beQ intern')}</span>
        </a>`}
        <a
          class=${'header-icon' + (section === 'einstellungen' ? ' active' : '')}
          href="#/einstellungen"
          aria-label=${t('Einstellungen')}
          title=${t('Einstellungen')}
          aria-current=${section === 'einstellungen' ? 'page' : undefined}
        >
          <${Icon} name="gear" size=${22} />
        </a>
      </div>
    </header>`}
    <main class=${'content' + (section === 'board' ? ' content-wide' : '')} id="inhalt">
      ${state.updateReady && html`<${UpdateBar} />`}
      <${OutboxBar} />
      ${!guest && html`<${TimerBar} />`}
      <${Page} route=${route} />
    </main>
    ${nav.length > 1 &&
    html`<nav class="bottomnav" aria-label=${t('Bereiche')}>
      ${(guest ? nav : nav.filter((n) => MOBILE_MAIN.includes(n.key))).map(
        (n) => html`<a href=${'#/' + n.key} class=${section === n.key ? 'active' : ''} aria-current=${section === n.key ? 'page' : undefined}>
          <span class="bottomnav-icon"><${Icon} name=${n.icon} size=${22} /><${NavCount} n=${counts[n.key]} what=${countText[n.key]} /></span>
          <span>${t(n.label)}</span>
        </a>`
      )}
      ${!guest &&
      html`<button type="button" class=${'bottomnav-more' + (!MOBILE_MAIN.includes(section) && section !== 'einstellungen' ? ' active' : '')} onClick=${() => openDialog({ kind: 'nav-more' })}>
        <${Icon} name="more" size=${22} />
        <span>${t('Mehr')}</span>
      </button>`}
    </nav>`}
    ${cardId && html`<${CardPanel} id=${cardId} key=${cardId} />`}
    ${eventId && html`<${EventPanel} id=${eventId} key=${eventId} />`}
    <${Dialogs} />
    <${Toasts} />
  </div>`
}

function App() {
  const st = useStore()
  const route = useRoute()
  switch (st.auth) {
    case 'loading':
      return html`<${Splash} />`
    case 'login':
      return html`<${Login} /><${Toasts} />`
    case 'set-password':
      return html`<${SetPassword} /><${Toasts} />`
    case 'not-member':
      return html`<${NotMember} />`
    case 'mfa-enroll':
      return html`<${MfaEnroll} />`
    case 'mfa-verify':
      return html`<${MfaVerify} />`
    case 'claude':
      return html`<${ClaudeConsent} /><${Toasts} />`
    case 'error':
      return html`<${AuthError} />`
    case 'offline':
      return html`<${AuthOffline} />`
    default:
      return html`<${Shell} route=${route} />`
  }
}

// Seitenwechsel: nach oben scrollen (nicht, wenn nur ein Fenster auf- oder zugeht)
let lastPath = location.hash.split('?')[0]
window.addEventListener('hashchange', () => {
  const path = location.hash.split('?')[0]
  if (path !== lastPath) window.scrollTo(0, 0)
  lastPath = path
})

// Fehler und Hänger melden (91_systemwache.sql), so früh wie möglich
startErrorLog()
render(html`<${App} />`, document.getElementById('app'))
boot()

// Service Worker: hält die App-Dateien vor, fragt aber immer zuerst das Netz
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {})
}
// Neue Version erkennen, auch wenn die App tagelang offen ist (nicht im Demo-Modus)
if (!isDemo || /[?&]updatetest\b/.test(location.search)) startUpdateCheck()
startAutoRefresh()
