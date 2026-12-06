// Kennzahlen zu Terminen (Wunsch und Entscheidungen vom 05.12.2026, 60_termin_kennzahlen.sql):
// Termine gelegt, erschienen, nicht erschienen, abgesagt/verschoben, je Label, Mitarbeiter und
// Pipeline. Steht auf der Seite Sales unter „Termine“ und gilt wie Sales: Admins sehen alle,
// Teamleads ihr Sales-Team, sonst jeder die eigenen (salesPeople() in store.js). Gezählt werden
// Aktivitäten der Art „termin“ im Bereich Sales, nach dem Datum des Termins. Bereich Sales heißt:
// der Deal liegt in einer Sales-Pipeline (Leads haben oft noch keinen Wert, ihre Termine wären
// sonst „intern“), ohne Deal zählt der Bereich der Aktivität.
// Anrufe (61_anruf_ergebnis.sql, Wunsch vom 06.12.2026): gezählt wird jeder erledigte Anruf
// (mit Ergebnis oder abgehakt) im Bereich Sales, nach dem Datum des Anrufs. Quote „erreicht“ von
// allen Anrufen mit Ergebnis, Mailbox zählt dort als nicht erreicht.
import { html } from '../lib/preact.js'
import { norm, todayStr, fmtDate } from '../lib/util.js'
import { state, memberName, getCard, getPerson, getProject, activityHolder, activityArea, activityText, salesPeople } from '../store.js'
import { openCard } from '../router.js'
import { Tile, Empty } from './common.js'
import { TerminResultButtons } from './activities.js'
import { t, getLang } from '../i18n.js'

// „Termine“ und „Quote“ heißen im Wörterbuch schon anders (Kalender, Abschlussquote)
const inLang = (de, en) => (getLang() === 'en' ? en : de)

export const NO_LABEL = '\u0000ohne'

const emptyRow = (key) => ({ key, total: 0, erschienen: 0, nicht: 0, abgesagt: 0, fehlt: 0, geplant: 0, anrufe: 0, erreicht: 0, nichtErreicht: 0, mailbox: 0, anrufOhne: 0 })
// Quote: erschienen von allen, die stattfinden sollten (erschienen oder nicht erschienen)
export const showRate = (r) => (r.erschienen + r.nicht > 0 ? Math.round((r.erschienen / (r.erschienen + r.nicht)) * 100) : null)

// Quote: erreicht von allen Anrufen mit Ergebnis
export const reachRate = (r) => {
  const n = r.erreicht + r.nichtErreicht + r.mailbox
  return n > 0 ? Math.round((r.erreicht / n) * 100) : null
}

// Ein erledigter Anruf zählt (offene sind noch keine Anrufe)
export const isCallDone = (a) => a.art === 'anruf' && !!(a.ergebnis || a.erledigt_at)

function count(row, a, today) {
  if (a.art === 'anruf') {
    row.anrufe++
    if (a.ergebnis === 'erreicht') row.erreicht++
    else if (a.ergebnis === 'nicht_erreicht') row.nichtErreicht++
    else if (a.ergebnis === 'mailbox') row.mailbox++
    else row.anrufOhne++
    return
  }
  row.total++
  if (a.ergebnis === 'erschienen') row.erschienen++
  else if (a.ergebnis === 'nicht_erschienen') row.nicht++
  else if (a.ergebnis === 'abgesagt') row.abgesagt++
  else if (a.faellig <= today) row.fehlt++
  else row.geplant++
}

// Reine Rechnung, damit sie sich ohne Oberfläche prüfen lässt.
// acts: Aktivitäten, allowed: Adressen, deren Zahlen ich sehen darf (klein), helpers: { cardOf,
// holderOf, areaOf, labelsOf }. Filter: from und to (JJJJ-MM-TT, eingeschlossen), owner, projectId, label.
export function computeTermine({ acts, allowed, from, to, owner = '', projectId = '', label = '', today = todayStr(), helpers }) {
  const { cardOf, holderOf, areaOf, labelsOf } = helpers
  const list = acts.filter((a) => {
    if (a.art !== 'termin' && !isCallDone(a)) return false
    if (areaOf(a) !== 'sales') return false
    if (a.faellig < from || a.faellig > to) return false
    const holder = holderOf(a)
    if (!allowed.has(holder)) return false
    if (owner && holder !== norm(owner)) return false
    const card = cardOf(a)
    if (projectId && (!card || card.project_id !== projectId)) return false
    if (label && !labelsOf(a).includes(label)) return false
    return true
  })
  const sum = emptyRow('alle')
  const byLabel = new Map()
  const byPerson = new Map()
  const byProject = new Map()
  const add = (map, key, a) => {
    if (!map.has(key)) map.set(key, emptyRow(key))
    count(map.get(key), a, today)
  }
  list.forEach((a) => {
    count(sum, a, today)
    const labels = labelsOf(a)
    if (labels.length) labels.forEach((l) => add(byLabel, l, a))
    else add(byLabel, NO_LABEL, a)
    add(byPerson, holderOf(a), a)
    const card = cardOf(a)
    add(byProject, card ? card.project_id : '', a)
  })
  const sorted = (map) => [...map.values()].sort((x, y) => y.total + y.anrufe - (x.total + x.anrufe) || String(x.key).localeCompare(String(y.key)))
  // Termine vorbei und ohne Ergebnis: nachtragen (älteste zuerst)
  const missing = list.filter((a) => a.art === 'termin' && !a.ergebnis && a.faellig <= today).sort((x, y) => x.faellig.localeCompare(y.faellig) || String(x.uhrzeit || '').localeCompare(String(y.uhrzeit || '')))
  return { list, sum, byLabel: sorted(byLabel), byPerson: sorted(byPerson), byProject: sorted(byProject), missing }
}

// Bereich eines Termins: am Deal der Bereich seiner Pipeline, sonst der der Aktivität
export function terminArea(a) {
  const card = a.card_id ? getCard(a.card_id) : null
  const project = card ? getProject(card.project_id) : null
  if (project) return project.bereich === 'sales' ? 'sales' : 'intern'
  return activityArea(a)
}

// Labels eines Termins: die des Deals, ohne Deal die des Kontakts
function labelsOfActivity(a) {
  const card = a.card_id ? getCard(a.card_id) : null
  if (card) return card.labels || []
  const person = a.person_id ? getPerson(a.person_id) : null
  return (person && person.labels) || []
}

export function termineFor({ from, to, owner, projectId, label }) {
  const allowed = new Set(salesPeople().map((p) => norm(p.email)))
  return computeTermine({
    acts: state.db.aktivitaeten || [],
    allowed,
    from,
    to,
    owner,
    projectId,
    label,
    helpers: {
      cardOf: (a) => (a.card_id ? getCard(a.card_id) : null),
      holderOf: (a) => activityHolder(a),
      areaOf: terminArea,
      labelsOf: labelsOfActivity,
    },
  })
}

// Labels, die bei sichtbaren Terminen vorkommen (für die Auswahl)
export function terminLabels() {
  const set = new Set()
  ;(state.db.aktivitaeten || []).filter((a) => a.art === 'termin' || a.art === 'anruf').forEach((a) => labelsOfActivity(a).forEach((l) => set.add(l)))
  return [...set].sort((a, b) => a.localeCompare(b))
}

function Stat({ label, value, sub, main }) {
  return html`<div class=${'stat' + (main ? ' stat-main' : '')}>
    <span class="stat-label">${label}</span>
    <strong class="stat-value">${value}</strong>
    ${sub && html`<span class="stat-sub muted small">${sub}</span>`}
  </div>`
}

function GroupTable({ rows, nameOf }) {
  return html`<div class="table-scroll"><table class="sales-table">
    <thead><tr>
      <th scope="col">${t('Name')}</th>
      <th scope="col" class="num">${inLang('Termine', 'Meetings')}</th>
      <th scope="col" class="num">${t('Erschienen')}</th>
      <th scope="col" class="num">${t('Nicht erschienen')}</th>
      <th scope="col" class="num">${t('Abgesagt')}</th>
      <th scope="col" class="num">${inLang('Quote', 'Show rate')}</th>
      <th scope="col" class="num">${t('Anrufe')}</th>
      <th scope="col" class="num">${t('Erreicht')}</th>
    </tr></thead>
    <tbody>
      ${rows.map((r) => {
        const rate = showRate(r)
        const reach = reachRate(r)
        return html`<tr key=${r.key}>
          <td>${nameOf(r.key)}</td>
          <td class="num">${r.total}</td>
          <td class="num">${r.erschienen}</td>
          <td class="num">${r.nicht}</td>
          <td class="num">${r.abgesagt}</td>
          <td class="num">${rate == null ? t('[offen]') : rate + ' %'}</td>
          <td class="num">${r.anrufe}</td>
          <td class="num">${r.erreicht}${reach == null ? '' : ' (' + reach + ' %)'}</td>
        </tr>`
      })}
    </tbody>
  </table></div>`
}

export function TerminStats({ from, to, owner, projectId, label }) {
  const r = termineFor({ from, to, owner, projectId, label })
  const s = r.sum
  const rate = showRate(s)
  const reach = reachRate(s)
  const any = s.total + s.anrufe > 0
  const labelName = (key) => (key === NO_LABEL ? t('[ohne Label]') : key)
  const projectName = (key) => {
    const p = key ? getProject(key) : null
    return p ? p.name : t('[ohne Deal]')
  }
  return html`
    ${!any &&
    html`<${Empty}>${t('Im Zeitraum keine Termine und keine Anrufe. Termine entstehen als Aktivität „Termin“ am Deal, von Hand oder von selbst aus einem verbundenen Kalender. Anrufe zählen, sobald sie ein Ergebnis haben oder abgehakt sind.')}<//>`}
    <div class="stats">
      <${Stat} label=${t('Termine gelegt')} value=${String(s.total)} sub=${t('{n} noch geplant', { n: s.geplant })} />
      <${Stat} main=${true} label=${t('Erschienen')} value=${String(s.erschienen)} sub=${rate == null ? t('Quote [offen]') : t('Quote {n} %', { n: rate })} />
      <${Stat} label=${t('Nicht erschienen')} value=${String(s.nicht)} sub=${t('ohne Absage nicht gekommen')} />
      <${Stat} label=${t('Abgesagt/verschoben')} value=${String(s.abgesagt)} sub=${t('vorher abgesagt')} />
      <${Stat} label=${t('Ergebnis fehlt')} value=${String(s.fehlt)} sub=${t('vorbei, noch nicht eingetragen')} />
    </div>
    <div class="stats stats-calls">
      <${Stat} label=${t('Anrufe')} value=${String(s.anrufe)} sub=${t('{n} ohne Ergebnis', { n: s.anrufOhne })} />
      <${Stat} label=${t('Erreicht')} value=${String(s.erreicht)} sub=${reach == null ? t('Quote [offen]') : t('Quote {n} %', { n: reach })} />
      <${Stat} label=${t('Nicht erreicht')} value=${String(s.nichtErreicht)} sub=${t('niemand am Telefon')} />
      <${Stat} label=${t('Mailbox')} value=${String(s.mailbox)} sub=${t('auf die Mailbox gesprochen')} />
    </div>

    ${r.missing.length > 0 &&
    html`<${Tile} title=${t('Ergebnis fehlt')} count=${r.missing.length}>
      <ul class="termin-open-list">
        ${r.missing.map((a) => {
          const card = a.card_id ? getCard(a.card_id) : null
          return html`<li key=${a.id}>
            <div class="termin-open-main">
              ${card
                ? html`<button type="button" class="link-btn" onClick=${() => openCard(card.id)}>${card.title}</button>`
                : html`<span>${activityText(a)}</span>`}
              <div class="muted small">${fmtDate(a.faellig)}${a.uhrzeit ? ' ' + String(a.uhrzeit).slice(0, 5) : ''}, ${memberName(activityHolder(a))}</div>
            </div>
            <${TerminResultButtons} a=${a} compact=${true} />
          </li>`
        })}
      </ul>
    <//>`}

    ${any &&
    html`<div class="sales-grid termin-grid">
      <${Tile} title=${t('Je Label')}><${GroupTable} rows=${r.byLabel} nameOf=${labelName} /><//>
      <${Tile} title=${t('Je Mitarbeiter')}><${GroupTable} rows=${r.byPerson} nameOf=${(k) => memberName(k)} /><//>
      <${Tile} title=${t('Je Pipeline')}><${GroupTable} rows=${r.byProject} nameOf=${projectName} /><//>
    </div>`}
  `
}
