// Übersicht (Startseite): Schnellerfassung, Zu erledigen, Team, Termine, Wiedervorlagen, Letzte Meetings.
// Grundregel (Entscheidung vom 27.11.2026): Jeder Deal steht in der Übersicht nur an einer Stelle.
//   Neu für mich (erwähnt, gegeben, Aktivität bekommen, angeheftet mit Neuigkeiten): nur in „Team“,
//   bis ich ihn öffne. Danach an seinem festen Platz: To-dos und „In Arbeit“ in „Zu erledigen“,
//   „Später“ zugeklappt darunter, „Warte auf Rückmeldung“ und Fälliges in „Wiedervorlagen“.
// overviewPlan() verteilt alles einmal, die Kacheln zeigen nur, was ihnen zugeteilt ist.
import { html, useState } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { SystemNoticesBox } from './systemwache.js'
import { fmtEuro, todayStr, endOfWeekStr, addDays, fmtDateLong, fmtDateTime, fmtTimeRange, fmtRelative, firstName, sinceLabel, local, ymd, norm } from '../lib/util.js'
import {
  state,
  myEmail,
  cardKind,
  getProject,
  meetingPersons,
  isMyEvent,
  isOpen,
  isNew,
  isMentioned,
  flagOf,
  lastHandover,
  givenToMe,
  memberName,
  nextActivity,
  allActivities,
  isMyActivity,
  isCardOf,
  activityKind,
  activityText,
  activitySort,
  completeActivity,
  getPerson,
  getOrg,
  answerFor,
  followUpIn,
  isGuest,
  activeMembers,
  savePrefs,
  openDialog,
  givenActivities,
  markActivitiesSeen,
  pinnedCards,
} from '../store.js'
import { TILE_DEFAULT, tileLayout, moveTile, ArrangeView, useTileDrag } from './tiles.js'
import { openEvent, openCard, navigate } from '../router.js'
import { eventsTodayTomorrow } from './calendar.js'
import { PageHead, Tile, Empty, TaskRow, Segmented, Dot, activityWhen, useIsMobile } from './common.js'
import { isPhone, isStandalone, canPromptInstall, promptInstall, installHowTo } from '../install.js'
import { t, isEnglish } from '../i18n.js'

// Betreff und ähnliche Daten in Anführungszeichen der gewählten Sprache
const quoted = (s) => (isEnglish() ? `“${s}”` : `„${s}“`)

const PRIO_ORDER = { hoch: 0, mittel: 1, niedrig: 2 }

// Früheres Datum aus Frist und nächster offener Aktivität
function effectiveDate(card) {
  const next = nextActivity(card.id)
  const dates = [card.due_date, next && next.faellig].filter(Boolean).sort()
  return dates[0] || null
}

// Sortierung: Dringlichkeit, dann das frühere Datum aus Frist und nächster Aktivität, dann zuletzt geändert
function taskSort(a, b) {
  const pa = PRIO_ORDER[a.priority] ?? 3
  const pb = PRIO_ORDER[b.priority] ?? 3
  if (pa !== pb) return pa - pb
  const da = effectiveDate(a) || '9999-99-99'
  const dbb = effectiveDate(b) || '9999-99-99'
  if (da !== dbb) return da < dbb ? -1 : 1
  return String(b.updated_at).localeCompare(String(a.updated_at))
}

// „Meine“: ich bin zuständig (Hauptperson oder weitere, 36_meine_pipeline.sql), oder niemand ist
// zuständig und ich habe die Aufgabe angelegt
export function isMine(card) {
  return isCardOf(card, myEmail())
}

// Vergeben (Entscheidung vom 23.12.2026, 90_vergeben_mitzustaendig.sql): Wer einen Deal an jemand
// anderen gibt, bleibt als weitere zuständige Person dran. In der Übersicht steht so ein Deal nur
// unter „Von dir vergeben“, nicht unter „Zu erledigen“, „Wiedervorlagen“ oder im offenen Wert.
// Das gilt nur, wenn es die Kachel „Team“ gibt (ab zwei Personen), sonst bliebe er unsichtbar.
export function handedOffByMe(card, me = norm(myEmail())) {
  return !!card.assignee && norm(card.assignee) !== me && norm(card.vergeben_von || '') === me
}
const teamTileOn = () => activeMembers().length > 1
// „Meine“ für die Übersicht: isMine() ohne vergebene Deals
export function isMineInOverview(card, teamOn = teamTileOn()) {
  return isMine(card) && !(teamOn && handedOffByMe(card))
}

function TodoTile({ cards, later = [], drag }) {
  const [showAll, setShowAll] = useState(false)
  const [showLater, setShowLater] = useState(false)
  const today = todayStr()
  const weekEnd = endOfWeekStr()
  const groups = { overdue: [], today: [], urgent: [], week: [], rest: [] }
  // Jede Aufgabe nur in der ersten passenden Gruppe. Was heute dran ist (Frist oder
  // Aktivität), steht immer oben und nie hinter „Alle anzeigen“. Überfälliges steht davor in Rot
  // (neues Design vom 06.12.2026, vorher „Überfällig und heute“ in einer Gruppe).
  cards.forEach((c) => {
    const date = effectiveDate(c)
    if (date && date < today) groups.overdue.push(c)
    else if (date && date === today) groups.today.push(c)
    else if (c.priority === 'hoch') groups.urgent.push(c)
    else if (date && date <= weekEnd) groups.week.push(c)
    else groups.rest.push(c)
  })
  Object.values(groups).forEach((g) => g.sort(taskSort))
  const rest = showAll ? groups.rest : groups.rest.slice(0, 8)
  const section = (title, list, extra, cls = '') =>
    list.length
      ? html`<div class=${'task-group' + cls}>
          <h3 class="group-title">${t(title)} <span class="count">${list.length}</span></h3>
          <ul class="task-list">${list.map((c) => html`<${TaskRow} card=${c} key=${c.id} />`)}</ul>
          ${extra}
        </div>`
      : null
  const addTask = html`<button type="button" class="link-btn" onClick=${() => openDialog({ kind: 'new-task', title: '' })}><${Icon} name="plus" size=${16} /> ${t('Deal')}</button>`
  return html`<${Tile} title="Zu erledigen (Deals)" count=${cards.length} cls="tile-todo" drag=${drag} actions=${addTask}>
    ${cards.length === 0 && !later.length && html`<${Empty}>${t('Nichts offen. Schön.')}<//>`}
    ${section('Überfällig', groups.overdue, null, ' group-overdue')}
    ${section('Heute', groups.today)}
    ${section('Dringend', groups.urgent)}
    ${section('Diese Woche', groups.week)}
    ${groups.rest.length
      ? html`<div class="task-group">
          <h3 class="group-title">${t('Weitere')} <span class="count">${groups.rest.length}</span></h3>
          <ul class="task-list">${rest.map((c) => html`<${TaskRow} card=${c} key=${c.id} />`)}</ul>
          ${groups.rest.length > 8 &&
          html`<button type="button" class="link-btn" onClick=${() => setShowAll(!showAll)}>
            ${showAll ? t('Weniger anzeigen') : t('Alle {n} anzeigen', { n: groups.rest.length })}
          </button>`}
        </div>`
      : null}
    ${later.length > 0 &&
    html`<div class="task-group">
      <h3 class="group-title">${t('Später')} <span class="count">${later.length}</span></h3>
      <button type="button" class="link-btn later-toggle" aria-expanded=${showLater} onClick=${() => setShowLater(!showLater)}>
        ${showLater ? t('Zuklappen') : t('Deals in „Später“ anzeigen')}
      </button>
      ${showLater && html`<ul class="task-list">${[...later].sort(taskSort).map((c) => html`<${TaskRow} card=${c} key=${c.id} />`)}</ul>`}
    </div>`}
  <//>`
}

// Wiedervorlagen (C8): Fälliges und die nächsten 7 Tage nach dem Datum der nächsten Aktivität
// (ein altes Datum an der Aufgabe zählt als Rückfall), dazu Aktivitäten ohne Aufgabe.
// Danach „Wartet auf Antwort“: wartende Aufgaben ohne etwas in den nächsten 7 Tagen.
export function followUpItems(cards, scope) {
  const today = todayStr()
  const in7 = addDays(today, 7)
  const dated = []
  const waiting = []
  // „Antwort da“ ganz oben, diese Aufgaben stehen nicht noch einmal unter „Fällig“ oder „Wartet“
  const answers = []
  cards.forEach((c) => {
    const answer = answerFor(c.id)
    if (answer) return answers.push({ key: c.id, card: c, answer })
    const act = nextActivity(c.id)
    const date = act ? act.faellig : c.due_date
    if (date && date <= in7) dated.push({ key: c.id, date, card: c, act })
    else if (cardKind(c) === 'waiting') waiting.push(c)
  })
  allActivities()
    .filter((a) => !a.card_id && !a.erledigt_at && a.faellig <= in7 && (scope === 'all' || isMyActivity(a)))
    .forEach((a) => dated.push({ key: a.id, date: a.faellig, act: a }))
  dated.sort((x, y) => x.date.localeCompare(y.date) || (x.act && y.act ? activitySort(x.act, y.act) : 0))
  waiting.sort((a, b) => String(a.stage_changed_at).localeCompare(String(b.stage_changed_at)))
  answers.sort((x, y) => String(y.answer.sent_at).localeCompare(String(x.answer.sent_at)))
  return { answers, due: dated.filter((x) => x.date <= today), soon: dated.filter((x) => x.date > today), waiting }
}

// „hat gestern geschrieben“, „hat vor 3 Tagen geschrieben“, „hat am Mo., 3. Nov. geschrieben“
export function wroteWhen(iso) {
  const rel = fmtRelative(iso)
  // Relativ („vor 3 Tagen“, „3 days ago“) oder ein Datum, je nach Sprache
  const relative = /^(vor|gestern|gerade)/.test(rel) || /^(yesterday|just now)|ago$/.test(rel)
  return relative ? t('hat {when} geschrieben', { when: rel }) : t('hat am {when} geschrieben', { when: rel })
}

// Antwort da: Absender, wann, Betreff, dazu „Wieder in 3 Tagen, 1 Woche, 2 Wochen“. Das
// Verschieben ändert die Aufgabe, damit ist der Hinweis weg.
function AnswerRow({ card, answer }) {
  const who = answer.from_name || (getPerson(card.person_id) || {}).name || answer.from_email
  return html`<li class="task-row answer-row">
    <span class="answer-icon" aria-hidden="true"><${Icon} name="mail" size=${16} /></span>
    <div class="task-main">
      <button type="button" class="task-title" onClick=${() => openCard(card.id)}>${card.title}</button>
      <div class="answer-line"><strong>${who}</strong> ${wroteWhen(answer.sent_at)}${answer.subject ? ': ' + quoted(answer.subject) : ''}</div>
      <div class="answer-actions">
        <span class="muted small">${t('Wieder in')}</span>
        ${[[3, '3 Tagen'], [7, '1 Woche'], [14, '2 Wochen']].map(
          ([n, label]) => html`<button type="button" class="chip-btn small" onClick=${() => followUpIn(card, n)}>${t(label)}</button>`
        )}
      </div>
    </div>
  </li>`
}

// Zahl an „Übersicht“ und am App-Symbol: „Antwort da“ plus alles Fällige (auch aus „Zu
// erledigen“), je Aufgabe einmal, plus fällige Aktivitäten ohne Aufgabe. Immer wie „Meine“.
export function overviewCount() {
  if (isGuest()) return 0
  const today = todayStr()
  const ids = new Set()
  const teamOn = teamTileOn()
  const mine = (c) => isMineInOverview(c, teamOn)
  state.db.cards.forEach((c) => {
    if (c.archived) return
    const kind = cardKind(c)
    if (kind === 'done') return
    const next = nextActivity(c.id)
    if (kind === 'todo' || kind === 'doing') {
      const date = effectiveDate(c)
      if (mine(c) && date && date <= today) ids.add(c.id)
      return
    }
    if (!mine(c) && !(next && isMyActivity(next))) return
    const date = next ? next.faellig : c.due_date
    if ((date && date <= today) || answerFor(c.id)) ids.add(c.id)
  })
  const loose = allActivities().filter((a) => !a.card_id && !a.erledigt_at && a.faellig <= today && isMyActivity(a)).length
  return ids.size + loose
}

// Aktivität ohne Aufgabe: Symbol, Text, Kontakt und Firma. Ein Klick öffnet den Kontakt.
function LooseActivityRow({ act }) {
  const person = getPerson(act.person_id)
  const org = getOrg(act.org_id) || (person && getOrg(person.org_id))
  const kind = activityKind(act.art)
  const when = activityWhen(act)
  const open = () => (person ? navigate('/kontakte/' + person.id) : org && navigate('/firmen/' + org.id))
  return html`<li class="task-row">
    <button type="button" class="check" title=${t('Abhaken')} aria-label=${t('Abhaken: {text}', { text: activityText(act) })} onClick=${() => completeActivity(act)}>
      <${Icon} name="check" size=${16} />
    </button>
    <div class="task-main">
      <button type="button" class="task-title act-loose" onClick=${open}><${Icon} name=${kind.icon} size=${16} /><span>${activityText(act)}</span></button>
      <div class="task-meta">
        ${[person && person.name, org && org.name].filter(Boolean).map((x) => html`<span class="meta-item muted">${x}</span>`)}
        <span class=${'badge due-' + when.tone}>${when.text}</span>
      </div>
    </div>
  </li>`
}

function FollowUpTile({ groups, drag }) {
  const { answers, due, soon, waiting } = groups
  const row = (x) =>
    x.card
      ? html`<${TaskRow} card=${x.card} key=${x.key} checkActivity=${x.act} />`
      : html`<${LooseActivityRow} act=${x.act} key=${x.key} />`
  const section = (title, list, render) =>
    list.length
      ? html`<div class="task-group">
          <h3 class="group-title">${t(title)} <span class="count">${list.length}</span></h3>
          <ul class="task-list">${list.map(render)}</ul>
        </div>`
      : null
  const empty = !answers.length && !due.length && !soon.length && !waiting.length
  return html`<${Tile} title="Wiedervorlagen" count=${answers.length + due.length} cls="tile-followup" drag=${drag}>
    ${empty && html`<${Empty}>${t('Gerade steht nichts zum Nachhaken an.')}<//>`}
    ${section('Antwort da', answers, (x) => html`<${AnswerRow} key=${x.key} card=${x.card} answer=${x.answer} />`)}
    ${section('Fällig', due, row)}
    ${section('Nächste 7 Tage', soon, row)}
    ${section('Wartet auf Antwort', waiting, (c) => html`<${TaskRow} card=${c} key=${c.id} showSince=${true} sinceText=${sinceLabel(c.stage_changed_at)} />`)}
  <//>`
}

// Liste mit den ersten 8 Einträgen, darunter „Alle n anzeigen“ bzw. „Weniger anzeigen“
const MORE_LIMIT = 8
function MoreList({ items, render }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, MORE_LIMIT)
  return html`<ul class="task-list">${shown.map(render)}</ul>
    ${items.length > MORE_LIMIT &&
    html`<button type="button" class="link-btn more-toggle" aria-expanded=${all} onClick=${() => setAll(!all)}>
      ${all ? t('Weniger anzeigen') : t('Alle {n} anzeigen', { n: items.length })}
    </button>`}`
}

// Kachel „Team“ (Entscheidungen vom 24.11.2026): nur, was andere für mich getan haben, keine bloßen
// Änderungen mehr (die doppelten sich mit „Zu erledigen“).
//   „Du wurdest erwähnt“: ungelesene @Erwähnung von jemand anderem (my_card_flags().mentioned)
//   „Dir neu gegeben“: seit meinem letzten Blick an mich gegeben oder für mich angelegt (my_card_given(),
//     43_team_kachel.sql), ohne die schon unter „erwähnt“
//   „Von dir vergeben“: dieselbe Regel wie „Von mir vergeben“ in der Pipeline (cards.vergeben_von)
// concernsMe() bleibt für die Pipeline anderer und andere Stellen.
export function concernsMe(card, me = norm(myEmail())) {
  if (isCardOf(card, me)) return true
  if (norm(card.vergeben_von || '') === me) return true
  return isMentioned(card.id)
}
// Kurz am Deal: von wem und wann, „dazu“ heißt als weitere zuständige Person
const givenText = (g) => {
  const vars = { name: firstName(memberName(g.actor) || g.actor), when: fmtRelative(g.at) }
  return g.art === 'mitzustaendig' ? t('von {name}, dazu, {when}', vars) : t('von {name}, {when}', vars)
}
// „danach in …“: wo ein Eintrag aus „Team“ nach dem Öffnen steht (overviewPlan().home)
const HOME_TEXT = {
  todo: 'danach in Zu erledigen',
  follow: 'danach in Wiedervorlagen',
  later: 'danach unter Später',
}
const homeText = (where) => t(HOME_TEXT[where] || 'danach nur im Board')

// Aktivität, die mir jemand gegeben hat: Text, Deal oder Kontakt, von wem, fällig, danach wohin.
// Ein Klick öffnet den Deal (dann gilt sie als gesehen) oder bei Aktivitäten ohne Deal den Kontakt.
function GivenActivityRow({ act, home }) {
  const card = act.card_id ? state.db.cards.find((c) => c.id === act.card_id) : null
  const person = getPerson(act.person_id)
  const org = getOrg(act.org_id) || (person && getOrg(person.org_id))
  const kind = activityKind(act.art)
  const when = activityWhen(act)
  const open = () => {
    if (card) return openCard(card.id)
    markActivitiesSeen([act.id])
    if (person) navigate('/kontakte/' + person.id)
    else if (org) navigate('/firmen/' + org.id)
  }
  const from = t('von {name}, {when}', { name: firstName(memberName(act.created_by) || act.created_by), when: fmtRelative(act.created_at) })
  return html`<li class="task-row">
    <button type="button" class="check" title=${t('Abhaken')} aria-label=${t('Abhaken: {text}', { text: activityText(act) })} onClick=${() => completeActivity(act)}>
      <${Icon} name="check" size=${16} />
    </button>
    <div class="task-main">
      <button type="button" class="task-title act-loose" onClick=${open}><${Icon} name=${kind.icon} size=${16} /><span>${activityText(act)}</span></button>
      <div class="task-meta">
        ${card
          ? html`<span class="meta-item">${card.title}</span>`
          : [person && person.name, org && org.name].filter(Boolean).map((x) => html`<span class="meta-item muted">${x}</span>`)}
        <span class=${'badge due-' + when.tone}>${when.text}</span>
        <span class="badge due-later">${from}</span>
      </div>
      <div class="task-next">${homeText(home)}</div>
    </div>
  </li>`
}

// Kachel „Team“ (Entscheidungen vom 24. und 27.11.2026): was andere für mich getan haben und was ich
// anderen gegeben habe. Was hier steht, steht nirgends sonst in der Übersicht (overviewPlan()).
function TeamTile({ plan, drag }) {
  const { mentioned, given, givenActs, elsewhere, pinnedNews, home, actHome } = plan
  const newItems = [...given.map((x) => ({ key: 'k' + x.card.id, x })), ...givenActs.map((a) => ({ key: 'a' + a.id, a }))]
  return html`<${Tile} title="Team" drag=${drag}>
    <p class="tile-hint muted small">${t('Neues von anderen steht nur hier, bis du es öffnest. Danach steht es an seinem festen Platz, darunter steht wo.')}</p>
    <div class="task-group">
      <h3 class="group-title">${t('Du wurdest erwähnt')} ${mentioned.length > 0 && html`<span class="count">${mentioned.length}</span>`}</h3>
      <p class="group-hint muted small">${t('Jemand hat dich in einer Notiz mit @Name angesprochen.')}</p>
      ${mentioned.length
        ? html`<${MoreList} items=${mentioned} render=${(c) => html`<${TaskRow} card=${c} key=${c.id} nextHint=${homeText(home(c))} />`} />`
        : html`<${Empty}>${t('Niemand hat dich neu erwähnt.')}<//>`}
    </div>
    <div class="task-group">
      <h3 class="group-title">${t('Dir neu gegeben')} ${newItems.length > 0 && html`<span class="count">${newItems.length}</span>`}</h3>
      <p class="group-hint muted small">${t('Deals und Aktivitäten, die dir jemand gegeben oder für dich angelegt hat.')}</p>
      ${newItems.length
        ? html`<${MoreList}
            items=${newItems}
            render=${(it) =>
              it.a
                ? html`<${GivenActivityRow} act=${it.a} home=${actHome(it.a)} key=${it.key} />`
                : html`<${TaskRow} card=${it.x.card} key=${it.key} showSince=${true} sinceText=${givenText(it.x.g)} nextHint=${homeText(home(it.x.card))} />`}
          />`
        : html`<${Empty}>${t('Dir hat niemand etwas Neues gegeben.')}<//>`}
    </div>
    ${pinnedNews.length > 0 &&
    html`<div class="task-group">
      <h3 class="group-title">${t('Angeheftet, mit Neuigkeiten')} <span class="count">${pinnedNews.length}</span></h3>
      <p class="group-hint muted small">${t('Deals anderer, die du angeheftet hast und an denen sich etwas getan hat.')}</p>
      <${MoreList} items=${pinnedNews} render=${(c) => html`<${TaskRow} card=${c} key=${c.id} />`} />
    </div>`}
    <div class="task-group">
      <h3 class="group-title">${t('Von dir vergeben')} ${elsewhere.length > 0 && html`<span class="count">${elsewhere.length}</span>`}</h3>
      <p class="group-hint muted small">${t('Was du anderen gegeben hast und noch offen ist, mit „seit“.')}</p>
      ${elsewhere.length
        ? html`<${MoreList} items=${elsewhere} render=${(x) => html`<${TaskRow} card=${x.card} key=${x.card.id} showSince=${true} sinceText=${sinceLabel(x.since)} />`} />`
        : html`<${Empty}>${t('Gerade hast du nichts an andere vergeben.')}<//>`}
    </div>
  <//>`
}

// Alles für die Übersicht einmal verteilen (Grundregel: jeder Deal nur an einer Stelle).
// teamOn: Kachel „Team“ wird gezeigt (ab zwei Personen im Team). Ohne sie bleibt alles an seinem
// festen Platz.
export function overviewPlan(scope, teamOn = true) {
  const me = norm(myEmail())
  const mine = (c) => isMineInOverview(c, teamOn)
  const visible = state.db.cards.filter((c) => !c.archived && (scope === 'all' || mine(c)))
  const todoAll = visible.filter((c) => ['todo', 'doing'].includes(cardKind(c)))
  // Wiedervorlagen: alle übrigen Arten außer „Erledigt“. Bei „Meine“ zählt auch, wenn die
  // nächste Aktivität mir gehört.
  const followCards = state.db.cards.filter((c) => {
    if (c.archived || ['todo', 'doing', 'done'].includes(cardKind(c))) return false
    if (scope === 'all' || mine(c)) return true
    const next = nextActivity(c.id)
    return !!next && isMyActivity(next)
  })
  const followAll = followUpItems(followCards, scope)
  const followIds = new Set([...followAll.answers, ...followAll.due, ...followAll.soon].filter((x) => x.card).map((x) => x.card.id))
  followAll.waiting.forEach((c) => followIds.add(c.id))
  // Später: eigene Deals der Art „Später“, die nicht schon wegen einer Aktivität in Wiedervorlagen stehen
  const laterAll = visible.filter((c) => cardKind(c) === 'later' && !followIds.has(c.id))
  const todoIds = new Set(todoAll.map((c) => c.id))
  const laterIds = new Set(laterAll.map((c) => c.id))
  const home = (c) => (todoIds.has(c.id) ? 'todo' : followIds.has(c.id) ? 'follow' : laterIds.has(c.id) ? 'later' : null)
  // Aktivität ohne Deal: Wiedervorlagen (ab 7 Tagen vor Fälligkeit), mit Deal: wo der Deal steht
  const actHome = (a) => (a.card_id ? home(state.db.cards.find((c) => c.id === a.card_id) || {}) : 'follow')

  // Team
  const open = state.db.cards.filter(isOpen)
  const lastChange = (c) => String((flagOf(c.id) || {}).last_change || '')
  const mentioned = teamOn ? open.filter((c) => isMentioned(c.id)).sort((a, b) => lastChange(b).localeCompare(lastChange(a))) : []
  const given = teamOn
    ? open
        .filter((c) => !isMentioned(c.id) && givenToMe(c.id))
        .map((c) => ({ card: c, g: givenToMe(c.id) }))
        .sort((a, b) => String(b.g.at).localeCompare(String(a.g.at)))
    : []
  const teamCards = new Set([...mentioned.map((c) => c.id), ...given.map((x) => x.card.id)])
  // Aktivitäten, die mir jemand gegeben hat, ohne die an Deals, die schon oben stehen
  const givenActs = teamOn
    ? givenActivities()
        .filter((a) => !a.card_id || !teamCards.has(a.card_id))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    : []
  const teamActs = new Set(givenActs.map((a) => a.id))
  // Deals, die gerade in „Team“ stehen oder deren nächste Aktivität dort neu steht, warten dort
  const waitsInTeam = (c) => {
    if (teamCards.has(c.id)) return true
    const next = nextActivity(c.id)
    return !!next && teamActs.has(next.id)
  }
  // Von dir vergeben: jemand anderes ist Hauptperson, ich habe den Deal zuletzt an sie gegeben.
  // Auch wenn ich dabei weitere zuständige Person geblieben bin (90). Ohne die, die schon woanders
  // stehen (zum Beispiel weil die nächste Aktivität mir gehört).
  // „seit“: letzte Zuweisung an die zuständige Person, sonst das Anlegen.
  const elsewhereAll = teamOn
    ? open
        .filter((c) => handedOffByMe(c, me) && !home(c) && !waitsInTeam(c))
        .map((c) => {
          const h = lastHandover(c.id)
          return { card: c, since: h && norm(h.assignee || '') === norm(c.assignee) ? h.at : c.created_at }
        })
        .sort((a, b) => String(a.since).localeCompare(String(b.since)))
    : []

  const todo = todoAll.filter((c) => !waitsInTeam(c))
  const later = laterAll.filter((c) => !waitsInTeam(c))
  const keepItem = (x) => (x.card ? !waitsInTeam(x.card) : !teamActs.has(x.act.id))
  const follow = {
    answers: followAll.answers.filter(keepItem),
    due: followAll.due.filter(keepItem),
    soon: followAll.soon.filter(keepItem),
    waiting: followAll.waiting.filter((c) => !waitsInTeam(c)),
  }
  // Was schon an seinem festen Platz steht
  const placed = new Set([...todo, ...later, ...follow.waiting].map((c) => c.id))
  ;[...follow.answers, ...follow.due, ...follow.soon].forEach((x) => x.card && placed.add(x.card.id))
  // Bei „Alle“ stehen vergebene Deals schon in „Zu erledigen“ oder „Wiedervorlagen“
  const elsewhere = elsewhereAll.filter((x) => !placed.has(x.card.id))
  elsewhere.forEach((x) => placed.add(x.card.id))
  // Angeheftet, mit Neuigkeiten: nur, was sonst nirgends in der Übersicht steht
  const pinnedNews = teamOn ? pinnedCards().filter((c) => isOpen(c) && isNew(c.id) && !placed.has(c.id) && !waitsInTeam(c)) : []
  return { todo, later, follow, mentioned, given, givenActs, elsewhere, pinnedNews, home, actHome }
}

function EventsTile({ scope, drag }) {
  const list = eventsTodayTomorrow(scope === 'mine', isMyEvent)
  const today = todayStr()
  const groups = [
    { label: 'Heute', items: list.filter((e) => ymd(new Date(e.start_at)) <= today) },
    { label: 'Morgen', items: list.filter((e) => ymd(new Date(e.start_at)) > today) },
  ].filter((g) => g.items.length)
  return html`<${Tile} title="Termine heute und morgen" count=${list.length} drag=${drag}>
    ${!state.db.events.length
      ? html`<${Empty}>${t('Noch kein Kalender angebunden.')}<//>`
      : !list.length
        ? html`<${Empty}>${t('Heute und morgen stehen keine Termine an.')}<//>`
        : groups.map(
            (g) => html`<div class="task-group" key=${g.label}>
              <h3 class="group-title">${t(g.label)}</h3>
              <ul class="meeting-mini">
                ${g.items.map(
                  (e) => html`<li key=${e.id}>
                    <button type="button" class="mini-event" onClick=${() => openEvent(e.id)}>
                      <span class="mm-title">${e.title || t('(ohne Titel)')}</span>
                      <span class="mm-meta"><${Dot} color=${e.calendar_color} />${fmtTimeRange(e.start_at, e.end_at, e.all_day)}${e.location ? ' · ' + e.location : ''}</span>
                    </button>
                  </li>`
                )}
              </ul>
            </div>`
          )}
    <a class="tile-link" href="#/kalender">${t('Zum Kalender')} <${Icon} name="arrowRight" size=${16} /></a>
  <//>`
}

function MeetingsTile({ drag }) {
  const list = [...state.db.meetings].sort((a, b) => b.held_at.localeCompare(a.held_at)).slice(0, 6)
  return html`<${Tile} title="Letzte Meetings" drag=${drag}>
    ${list.length
      ? html`<ul class="meeting-mini">
          ${list.map((m) => {
            const project = getProject(m.project_id)
            const people = meetingPersons(m.id).map((p) => p.name)
            const names = [...people, ...(m.extra_names || [])]
            return html`<li key=${m.id}>
              <a href=${'#/meetings/' + m.id}>
                <span class="mm-title">${m.title}</span>
                <span class="mm-meta">
                  ${project && html`<${Dot} color=${project.color} />`}${fmtDateTime(m.held_at)}${names.length ? ' · ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : ''}
                </span>
              </a>
            </li>`
          })}
        </ul>`
      : html`<${Empty}>${t('Noch keine Meetings.')}<//>`}
    <a class="tile-link" href="#/meetings">${t('Alle Meetings')} <${Icon} name="arrowRight" size=${16} /></a>
  <//>`
}

// Kennzahlen oben (neues Design vom 06.12.2026): heute dran, Antwort da, offener Wert, Termine heute.
// Rechnen mit dem, was die Kacheln schon zeigen (plan), damit die Zahlen zu den Listen passen.
// „Meine“: Deals, für die ich zuständig bin, „Alle“: alle, die ich sehe. Ein Klick springt zur Kachel.
function OverviewStats({ plan, scope }) {
  const today = todayStr()
  const dueToday = plan.todo.filter((c) => {
    const d = effectiveDate(c)
    return d && d <= today
  }).length + plan.follow.due.length
  const overdue = plan.todo.filter((c) => {
    const d = effectiveDate(c)
    return d && d < today
  }).length
  const answers = plan.follow.answers.length
  const open = (state.db.deals || []).filter((d) => {
    if (d.status !== 'offen') return false
    const card = state.db.cards.find((c) => c.id === d.card_id)
    return card && !card.archived && (scope !== 'mine' || isMineInOverview(card))
  })
  const openValue = open.reduce((sum, d) => sum + Number(d.value_cents || 0), 0)
  const eventsToday = eventsTodayTomorrow(scope === 'mine', isMyEvent).filter((e) => ymd(new Date(e.start_at)) <= today).length
  const jump = (sel) => () => {
    const el = document.querySelector(sel)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const stat = (n, label, sub, onClick, cls = '') => html`<button type="button" class=${'ov-stat' + cls} onClick=${onClick}>
    <span class="ov-stat-label">${label}</span>
    <span class="ov-stat-num">${n}</span>
    <span class="ov-stat-sub">${sub}</span>
  </button>`
  return html`<div class="ov-stats">
    ${stat(dueToday, t('Heute dran'), overdue ? t('davon {n} überfällig', { n: overdue }) : t('nichts überfällig'), jump('.tile-todo'), dueToday ? ' is-key' : '')}
    ${stat(answers, t('Antwort da'), answers ? t('Mails seit deinem letzten Schritt') : t('keine neuen Antworten'), jump('[data-tile="wiedervorlagen"]'))}
    ${stat(fmtEuro(openValue), t('Offener Wert'), open.length === 1 ? t('1 offener Deal, netto') : t('{n} offene Deals, netto', { n: open.length }), () => navigate('/sales'))}
    ${stat(eventsToday, t('Termine heute'), t('im Kalender'), () => navigate('/kalender'))}
  </div>`
}

// Begrüßung nach Tageszeit
function greeting(name) {
  const h = new Date().getHours()
  const base = h < 11 ? 'Guten Morgen, {name}' : h < 18 ? 'Hallo {name}' : 'Guten Abend, {name}'
  return t(base, { name })
}

// Hinweis am Handy im Browser (Wunsch vom 26.11.2026): Als App gibt es Vollbild und, auf dem iPhone,
// Mitteilungen. „Nicht mehr zeigen“ merkt sich das Gerät. In der App selbst nie sichtbar.
function InstallHint() {
  const [hidden, setHidden] = useState(() => local.get('beqcrm-app-hinweis', '') === 'aus')
  if (hidden || !isPhone() || isStandalone()) return null
  const hide = () => {
    local.set('beqcrm-app-hinweis', 'aus')
    setHidden(true)
  }
  return html`<div class="install-hint" role="note">
    <p><strong>${t('Als App nutzen:')}</strong> ${t('Vollbild ohne Adressleiste und Mitteilungen bei neuen Nachrichten.')} ${canPromptInstall() ? '' : installHowTo()}</p>
    <div class="install-hint-actions">
      ${canPromptInstall() && html`<button type="button" class="btn btn-primary btn-small" onClick=${promptInstall}>${t('App installieren')}</button>`}
      <button type="button" class="btn btn-small" onClick=${hide}>${t('Nicht mehr zeigen')}</button>
    </div>
  </div>`
}

export function Overview() {
  const [scope, setScope] = useState(local.get('beqcrm-scope', 'mine'))
  const changeScope = (v) => {
    setScope(v)
    local.set('beqcrm-scope', v)
  }
  const teamOn = activeMembers().length > 1
  const plan = overviewPlan(scope, teamOn)
  const { todo, follow } = plan
  const isMobile = useIsMobile()
  const name = state.me ? firstName(state.me.name) : ''

  // Kacheln (B2): Anordnung je Person aus nutzer_einstellungen. „Team“ gilt erst ab zwei Personen
  // im Team und taucht sonst auch beim Anordnen nicht auf.
  const [arranging, setArranging] = useState(false)
  const available = TILE_DEFAULT.reihe.filter((id) => id !== 'team' || teamOn)
  const saved = state.prefs.kacheln
  const custom = !!(saved && Array.isArray(saved.reihe))
  const layout = tileLayout(saved, available)
  // Am Handy eine Reihe. Ohne eigene Anordnung rückt „Wiedervorlagen“ nach oben, sobald dort
  // etwas ansteht (C8 Punkt 5). Mit eigener Anordnung gilt nur die eigene Reihenfolge. Die
  // Reihenfolge kommt aus dem Code, nicht aus einer CSS-Regel.
  const followFirst = isMobile && !custom && follow.due.length + follow.answers.length > 0
  const mobileOrder = followFirst ? ['wiedervorlagen', ...layout.reihe.filter((id) => id !== 'wiedervorlagen')] : layout.reihe
  const saveLayout = (next) => savePrefs({ kacheln: next })
  // Ablegen beim direkten Ziehen. Am Handy gilt für die Berechnung die Reihenfolge, die gerade
  // zu sehen ist, und „breit“ bleibt, wie es ist.
  const drag = useTileDrag((id, target) => {
    const base = isMobile ? { reihe: mobileOrder, breit: layout.breit } : layout
    saveLayout(moveTile(base, id, target, isMobile))
  })
  const names = { aufgaben: 'Zu erledigen (Deals)', team: 'Team', termine: 'Termine heute und morgen', wiedervorlagen: 'Wiedervorlagen', meetings: 'Letzte Meetings' }
  const tileFor = (id) => {
    const d = { onPointerDown: (e) => drag.start(id, e) }
    if (id === 'aufgaben') return html`<${TodoTile} cards=${todo} later=${plan.later} drag=${d} />`
    if (id === 'team') return html`<${TeamTile} plan=${plan} drag=${d} />`
    if (id === 'termine') return html`<${EventsTile} scope=${scope} drag=${d} />`
    if (id === 'wiedervorlagen') return html`<${FollowUpTile} groups=${follow} drag=${d} />`
    return html`<${MeetingsTile} drag=${d} />`
  }
  const dt = drag.target
  const slot = (id) => {
    const mark = dt && dt.id === id ? (dt.before ? ' drop-before' : ' drop-after') : ''
    return html`<div class=${'tile-slot' + mark} data-tile=${id} key=${id}>${tileFor(id)}</div>`
  }
  // Eine Spalte. Während des Ziehens ist sie auch leer zu sehen, mit „Hierher ziehen“.
  const column = (col, ids, cls) =>
    html`<div class=${'ov-col ' + cls + (dt && dt.col === col ? ' drop-end' : '')} data-col=${col}>
      ${ids.map(slot)}
      ${drag.dragging && !ids.filter((x) => x !== drag.dragging).length && html`<div class="ov-drop-hint">${t('Hierher ziehen')}</div>`}
    </div>`
  const wide = layout.reihe.filter((id) => layout.breit.includes(id))
  const narrow = layout.reihe.filter((id) => !layout.breit.includes(id))
  const oneSided = !drag.dragging && (!wide.length || !narrow.length)

  return html`<div class="page">
    <${PageHead}
      kicker=${fmtDateLong()}
      title=${name ? greeting(name) : t('Übersicht')}
      actions=${html`<div class="ov-head-actions">
        ${!isGuest() &&
        html`<button type="button" class="btn btn-primary btn-small ov-new-deal" onClick=${() => openDialog({ kind: 'new-task', title: '' })}>
          <${Icon} name="plus" size=${16} /> ${t('Neuer Deal')}
        </button>`}
        <${Segmented}
          label="Welche Deals"
          value=${scope}
          onChange=${changeScope}
          options=${[
            { value: 'mine', label: 'Meine' },
            { value: 'all', label: 'Alle' },
          ]}
        />
        <button type="button" class=${'btn btn-small' + (arranging ? ' active' : '')} aria-pressed=${arranging} onClick=${() => setArranging(!arranging)}>
          <${Icon} name="grip" size=${16} /> ${t('Anordnen')}
        </button>
      </div>`}
    />
    <${InstallHint} />
    ${!arranging && html`<${SystemNoticesBox} />`}
    ${!arranging && html`<${OverviewStats} plan=${plan} scope=${scope} />`}
    ${arranging
      ? html`<${ArrangeView}
          layout=${isMobile ? { reihe: mobileOrder, breit: layout.breit } : layout}
          names=${names}
          oneColumn=${isMobile}
          custom=${custom}
          onChange=${saveLayout}
          onReset=${() => saveLayout(null)}
          onDone=${() => setArranging(false)}
        />`
      : html`${isMobile
            ? html`<div class="overview-grid ov-one">${column('alle', mobileOrder, 'col-main')}</div>`
            : oneSided
            ? html`<div class="overview-grid ov-one">${column(wide.length ? 'breit' : 'schmal', layout.reihe, 'col-main')}</div>`
            : html`<div class="overview-grid">${column('breit', wide, 'col-main')}${column('schmal', narrow, 'col-side')}</div>`}`}
  </div>`
}
