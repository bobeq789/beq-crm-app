// Beispieldaten für den Demo-Modus. Alles erfunden: Namen, Firmen, Nummern, Adressen auf example.com.
// Datumsangaben sind relativ zu heute, damit die Demo immer überfällige und heutige Aufgaben zeigt.
import { SETTINGS } from '../settings.js'
import { uid, todayStr, addDays } from '../lib/util.js'
import { emptyDb, recalcDeal, activityAreaSuggestion, callActivityRow, phoneE164 } from './rules.js'

const nowIsoDemo = () => new Date().toISOString()

export const DEMO_TEAM = [
  { name: 'Anna Berger', email: 'anna.berger@example.com', role: 'admin' },
  { name: 'Jonas Keller', email: 'jonas.keller@example.com', role: 'mitglied' },
  { name: 'Mira Hoffmann', email: 'mira.hoffmann@example.com', role: 'mitglied' },
  { name: 'Paul Neumann', email: 'paul.neumann@example.com', role: 'gast' },
]
export const DEMO_ME = DEMO_TEAM[0].email
export const DEMO_GUEST = DEMO_TEAM[3].email

const A = DEMO_TEAM[0].email
const J = DEMO_TEAM[1].email
const M = DEMO_TEAM[2].email

// Zeitpunkt vor n Tagen (Uhrzeit fest)
function daysAgo(n, hour = 10, minute = 0) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

export function buildSeed() {
  const db = emptyDb()
  const today = todayStr()
  const created = daysAgo(30)

  // Anna ist in der Demo Super-Admin (wie backoffice@beq.com, 26_super_admin.sql)
  db.team_members = DEMO_TEAM.map((t, i) => ({ id: uid(), ...t, active: true, created_at: created, sales_team: null, team_lead: false, super_admin: i === 0 }))
  // Erfundenes Sales-Team: Jonas leitet „Team Nord“, Mira gehört dazu
  db.team_members[1].sales_team = 'Team Nord'
  db.team_members[1].team_lead = true
  db.team_members[2].sales_team = 'Team Nord'
  // Zuletzt gemeldete App-Version (86_app_version.sql): eine Person mit älterer Fassung, nicht online
  db.team_members[1].app_version = 'beqcrm-v101'
  db.team_members[1].app_version_at = new Date(Date.now() - 2 * 86400000).toISOString()

  // Projekte und Spalten aus den Einstellungen
  const projectDefs = [
    ['Partnervertrieb', '#37BA98'],
    ['Pilotkunden', '#34495A'],
    ['Events', '#27836B'],
    ['Allgemein', '#5B6B75'],
    ['Vertrieb Anna', '#BFEADF'],
  ]
  const P = {}
  const S = {}
  projectDefs.forEach(([name, color], i) => {
    const id = uid()
    P[name] = id
    S[name] = {}
    // Bereich (40_pipeline_bereich.sql): „Allgemein“ ist intern und wird am Ende von buildSeed auf
    // „Intern <Vorname>“ verteilt (seedInternBoards()). Im Demo-Modus bleiben Events und
    // Pilotkunden als Sales-Pipelines stehen, damit die Klappliste etwas zeigt.
    const bereich = name === 'Allgemein' ? 'intern' : 'sales'
    db.projects.push({ id, name, color, bereich, sort: i + 1, archived: false, created_at: created, updated_at: created })
    SETTINGS.defaultStages.forEach((st, j) => {
      const sid = uid()
      S[name][st.kind] = sid
      db.stages.push({ id: sid, project_id: id, name: st.name, kind: st.kind, sort: j + 1, created_at: created })
    })
  })

  // Firmen
  const O = {}
  const orgs = [
    ['nordlicht', 'Nordlicht Handel GmbH', 'Retail', 'Hafenstraße 12, 20457 Hamburg', ['Pilotpartner']],
    ['sonnenberg', 'Kaufhaus Sonnenberg', 'Retail', 'Marktplatz 3, 70173 Stuttgart', ['Interessent']],
    ['auental', 'Klinikverbund Auental', 'Gesundheitswesen', 'Klinikweg 1, 34117 Kassel', ['Pilotpartner']],
    ['muehlbach', 'Pflegezentrum Am Mühlbach', 'Gesundheitswesen', 'Mühlbachweg 8, 79098 Freiburg', ['Interessent']],
    ['rheinblick', 'Wohnbau Rheinblick eG', 'Immobilien', 'Rheinufer 40, 50668 Köln', ['Infrastrukturpartner']],
    ['lindenau', 'Quartiersverwaltung Lindenau', 'Immobilien', 'Lindenauer Markt 5, 04177 Leipzig', ['Growth-Partner']],
    ['brandt', 'Netzwerk Technik Brandt', 'Sonstige', 'Werkstraße 7, 44137 Dortmund', ['Dienstleister']],
    ['lichtblick', 'Eventagentur Lichtblick', 'Sonstige', 'Kanalstraße 21, 10997 Berlin', ['Dienstleister']],
  ]
  orgs.forEach(([key, name, industry, address, labels], i) => {
    const id = uid()
    O[key] = id
    db.organizations.push({
      id,
      name,
      website: `https://${key}.example.com`,
      domain: `${key}.example.com`,
      address,
      industry,
      labels,
      external_id: null,
      created_at: daysAgo(40 - i),
      updated_at: daysAgo(10 - i),
    })
  })

  // Kontakte
  const C = {}
  const persons = [
    ['petra', 'Petra Lindner', 'nordlicht', 'Leiterin Filialbetrieb', ['+49 151 0000 0101', '+49 40 0000 0102'], ['Pilotpartner']],
    ['oliver', 'Oliver Franke', 'nordlicht', 'Leiter IT', ['+49 40 0000 0103'], []],
    ['julia', 'Julia Seidel', 'sonnenberg', 'Einkauf', ['+49 711 0000 0201'], ['Interessent']],
    ['sabine', 'Dr. Sabine Wolf', 'auental', 'Leiterin Digitalisierung', ['+49 561 0000 0301'], ['Pilotpartner']],
    ['markus', 'Markus Engel', 'auental', 'Technischer Leiter', ['+49 160 0000 0302'], []],
    ['stefan', 'Stefan Kraus', 'muehlbach', 'Hausleitung', ['+49 761 0000 0401'], ['Interessent']],
    ['sophie', 'Sophie Wagner', 'muehlbach', 'Pflegedienstleitung', [], []],
    ['laura', 'Laura Vogt', 'rheinblick', 'Vorständin', ['+49 221 0000 0501'], ['Infrastrukturpartner']],
    ['benedikt', 'Benedikt Haas', 'rheinblick', 'Projektleiter Modernisierung', ['+49 170 0000 0502'], []],
    ['nina', 'Nina Albrecht', 'lindenau', 'Quartiersmanagerin', ['+49 341 0000 0601'], ['Growth-Partner']],
    ['thomas', 'Thomas Brandt', 'brandt', 'Geschäftsführer', ['+49 231 0000 0701', '+49 172 0000 0702'], ['Dienstleister']],
    ['katrin', 'Katrin Roth', 'lichtblick', 'Projektleiterin', ['+49 30 0000 0801'], ['Dienstleister']],
    ['daniel', 'Daniel Ritter', null, 'Redakteur', ['+49 89 0000 0901'], ['Presse']],
  ]
  persons.forEach(([key, name, orgKey, position, phones, labels], i) => {
    const id = uid()
    C[key] = id
    const local = name.replace(/^Dr\.\s+/, '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/\s+/g, '.')
    db.persons.push({
      id,
      name,
      org_id: orgKey ? O[orgKey] : null,
      position,
      emails: [`${local}@example.com`],
      phones,
      linkedin_url: i % 3 === 0 ? `https://www.linkedin.com/in/${local.replace('.', '-')}-example` : null,
      labels,
      external_id: null,
      // Felder aus 29_altcrm.sql: Betreuer, Herkunft und (bei zwei Kontakten) ein erfundener Block aus dem alten CRM
      betreuer: i % 4 === 3 ? null : i % 2 === 0 ? A : J,
      herkunft: ['Messe Musterstadt 2026', 'Empfehlung', 'Webinar Herbst 2025'][i % 3],
      created_at: daysAgo(35 - i),
      updated_at: daysAgo(14 - i),
    })
    // Zwei Kontakte mit einem erfundenen Block aus dem alten CRM (kontakt_altdaten)
    if (i < 2) {
      db.kontakt_altdaten.push({
        person_id: id,
        inhalt: `── Aus dem alten CRM übernommen ──\nKunden-ID: ${1001 + i}\nAngelegt am: 0${i + 1}.02.2025\nBetreuer (alt): ${i % 2 === 0 ? 'Anna Berger' : 'Jonas Keller'}\nLetzte Aktivität: 12.09.2025`,
      })
    }
  })

  // Meetings
  const MT = {}
  const meetings = [
    {
      key: 'auental',
      title: 'Pilotplanung Klinikverbund Auental',
      ago: 1,
      hour: 10,
      duration: 45,
      project: 'Pilotkunden',
      persons: ['sabine', 'markus'],
      extra: ['Emre Yilmaz'],
      summary:
        'Der Klinikverbund möchte den Pilot auf Station 3 starten. Die Haustechnik prüft die Stromversorgung an den vorgesehenen Montagepunkten.\n\nStichpunkte\n- Start frühestens in drei Wochen\n- Der Datenschutz braucht vorab die technische Beschreibung\n- Ansprechpartner vor Ort ist Markus Engel',
      actions:
        'Anna: Datenschutzunterlagen an Klinikverbund senden\nMarkus Engel: Montagepunkte auf Station 3 bestätigen\nJonas: Installationspartner für Kassel anfragen',
    },
    {
      key: 'rheinblick',
      title: 'Erstgespräch Wohnbau Rheinblick',
      ago: 3,
      hour: 14,
      duration: 60,
      project: 'Partnervertrieb',
      persons: ['laura', 'benedikt'],
      extra: [],
      summary:
        'Wohnbau Rheinblick plant die Modernisierung von rund 400 Wohnungen und sucht eine Lösung für das Monitoring im Bestand.\n\nStichpunkte\n- Interesse an einem Rahmenvertrag als Infrastrukturpartner\n- Entscheidung im Vorstand Anfang nächsten Monats\n- Preisblatt vorab gewünscht',
      actions: 'Anna: Preisblatt an Wohnbau Rheinblick schicken\nLaura Vogt: Rückmeldung zum Preisblatt von Wohnbau Rheinblick',
    },
    {
      key: 'brandt',
      title: 'Partnergespräch Netzwerk Technik Brandt',
      ago: 6,
      hour: 9,
      duration: 30,
      project: 'Partnervertrieb',
      persons: ['thomas'],
      extra: [],
      summary:
        'Netzwerk Technik Brandt kann Installationen in Nordrhein-Westfalen übernehmen. Erste Einsätze wären ab Dezember möglich.\n\nStichpunkte\n- Zwei Techniker stehen für Schulungen bereit\n- Rahmenvertrag als Entwurf erhalten',
      actions: 'Jonas: Rahmenvertrag mit Netzwerk Technik Brandt prüfen\nThomas Brandt: Referenzprojekte schicken',
    },
    {
      key: 'presse',
      title: 'Abstimmung Pressearbeit Pilotstart',
      ago: 9,
      hour: 11,
      duration: 30,
      project: 'Events',
      persons: ['daniel'],
      extra: ['Lena Hartmann'],
      summary:
        'Zum Pilotstart soll es eine kurze Pressemitteilung und Fotos von der Installation geben.\n\nStichpunkte\n- Freigabe durch den Pilotpartner nötig\n- Veröffentlichung nach der ersten Pilotwoche',
      actions: 'Mira: Pressemitteilung zum Pilotstart abstimmen\nMira: Fotos von der Installation organisieren',
    },
    {
      key: 'messe',
      title: 'Planung Fachmesse',
      ago: 14,
      hour: 15,
      duration: 50,
      project: 'Events',
      persons: ['katrin'],
      extra: [],
      summary:
        'Erste Planung für den Messeauftritt im Frühjahr. Die Agentur schlägt einen offenen Stand mit Demo-Ecke vor.\n\nStichpunkte\n- Standgröße etwa 24 Quadratmeter\n- Budgetrahmen bis Ende des Monats klären',
      actions: 'Jonas: Messestand für die Fachmesse im Frühjahr buchen\nKatrin Roth: Standentwurf schicken',
    },
    {
      key: 'team',
      title: 'Teamrunde Oktober',
      ago: 20,
      hour: 9,
      duration: 40,
      project: 'Allgemein',
      persons: [],
      extra: [],
      summary: 'Rückblick auf den Oktober und Planung der nächsten Wochen.\n\nStichpunkte\n- Neues CRM wird im November eingeführt\n- Teamtermin im Dezember',
      actions: 'Anna: CRM im Team vorstellen\nMira: Teamtermin für Dezember planen\nJonas: Ablage für Verträge aufräumen',
    },
  ]
  meetings.forEach((m) => {
    const id = uid()
    MT[m.key] = id
    const at = daysAgo(m.ago, m.hour)
    db.meetings.push({
      id,
      title: m.title,
      held_at: at,
      duration_min: m.duration,
      project_id: P[m.project],
      summary: m.summary,
      action_items: m.actions,
      extra_names: m.extra,
      source: 'manuell',
      external_id: null,
      created_by: A,
      created_at: at,
      updated_at: at,
    })
    m.persons.forEach((pk) => db.meeting_persons.push({ id: uid(), meeting_id: id, person_id: C[pk] }))
  })

  // Aufgaben: [Titel, Projekt, Art, Zuständig, Dringlichkeit, fällig in Tagen, Kontakt, Firma, Spaltenwechsel vor Tagen, Meeting]
  const cards = [
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Partnervertrieb', 'todo', A, 'hoch', -2, 'petra', 'nordlicht', 5],
    ['Rahmenvertrag mit Netzwerk Technik Brandt prüfen', 'Partnervertrieb', 'doing', J, 'mittel', 3, 'thomas', 'brandt', 6, 'brandt'],
    ['Rückmeldung zum Preisblatt von Wohnbau Rheinblick', 'Partnervertrieb', 'waiting', A, null, null, 'laura', 'rheinblick', 3, 'rheinblick'],
    ['Partnerunterlagen überarbeiten', 'Partnervertrieb', 'todo', M, 'niedrig', 10, null, null, 8],
    ['Termin mit Quartiersverwaltung Lindenau vereinbaren', 'Partnervertrieb', 'todo', A, null, 0, 'nina', 'lindenau', 4],
    ['Schulung für Installationspartner planen', 'Partnervertrieb', 'later', J, null, null, null, 'brandt', 12],
    ['Referenzliste für Partner aktualisieren', 'Partnervertrieb', 'done', M, null, null, null, null, 3],
    ['Erstgespräch Kaufhaus Sonnenberg nachbereiten', 'Partnervertrieb', 'done', A, null, null, 'julia', 'sonnenberg', 8],
    ['Sensorplan für Station 3 abstimmen', 'Pilotkunden', 'doing', A, 'hoch', 1, 'markus', 'auental', 2],
    ['Datenschutzunterlagen an Klinikverbund senden', 'Pilotkunden', 'todo', A, 'hoch', 0, 'sabine', 'auental', 1, 'auental'],
    ['Freigabe der Hausleitung abwarten', 'Pilotkunden', 'waiting', J, null, null, 'stefan', 'muehlbach', 12],
    ['Messwerte aus der ersten Pilotwoche auswerten', 'Pilotkunden', 'todo', M, 'mittel', 4, null, 'nordlicht', 3],
    ['Installationstermin Filiale Hafenstraße bestätigen', 'Pilotkunden', 'waiting', A, null, null, 'oliver', 'nordlicht', 2],
    ['Abschlussbericht Pilot Nordlicht vorbereiten', 'Pilotkunden', 'later', A, 'niedrig', 21, null, 'nordlicht', 9],
    ['Zugangsdaten für das Dashboard einrichten', 'Pilotkunden', 'done', J, null, null, 'petra', 'nordlicht', 1],
    ['Feedbackbogen für Pflegekräfte entwerfen', 'Pilotkunden', 'todo', M, null, -1, 'sophie', 'muehlbach', 6],
    ['Messestand für die Fachmesse im Frühjahr buchen', 'Events', 'todo', J, 'hoch', 5, 'katrin', 'lichtblick', 14, 'messe'],
    ['Pressemitteilung zum Pilotstart abstimmen', 'Events', 'waiting', M, null, null, 'daniel', null, 4, 'presse'],
    ['Vortrag für das Partnerforum vorbereiten', 'Events', 'doing', A, 'mittel', 9, null, null, 5],
    ['Giveaways bestellen', 'Events', 'later', M, 'niedrig', null, null, null, 10],
    ['Rechnung der Eventagentur prüfen', 'Events', 'done', J, null, null, null, 'lichtblick', 5],
    ['Reisekostenabrechnung Oktober', 'Allgemein', 'todo', A, 'niedrig', 2, null, null, 2],
    ['Kontaktliste aus der Messe nachpflegen', 'Allgemein', 'todo', A, null, null, null, null, 7],
    ['CRM im Team vorstellen', 'Allgemein', 'todo', A, 'mittel', 6, null, null, 20, 'team'],
    ['Ablage für Verträge aufräumen', 'Allgemein', 'later', J, null, null, null, null, 20, 'team'],
    ['Teamtermin für Dezember planen', 'Allgemein', 'todo', M, null, 12, null, null, 20, 'team'],
    ['Bildmaterial für die Website sammeln', 'Allgemein', 'todo', A, null, null, null, null, 11],
    ['Notizen aus dem Partnerforum verteilen', 'Allgemein', 'todo', null, null, 15, null, null, 6],
    // Alt und erledigt: Die Demo legt sie beim Laden ins Archiv (wie 24_archiv.sql nach 30 Tagen)
    ['Muster für den Partnervertrag abstimmen', 'Partnervertrieb', 'done', A, null, null, null, null, 45],
    ['Partnerpräsentation überarbeiten', 'Partnervertrieb', 'done', M, null, null, null, null, 78],
    ['Datenschutzhinweise für den Pilot prüfen', 'Pilotkunden', 'done', J, null, null, null, 'nordlicht', 62],
    ['Messeauftritt im Frühjahr auswerten', 'Events', 'done', M, null, null, null, null, 96],
    ['Visitenkarten nachbestellen', 'Allgemein', 'done', A, null, null, null, null, 130],
  ]
  // Labels an Aufgaben (C7), „Messe“ gibt es nur hier
  const CARD_LABELS = {
    'Angebot Pilotinstallation an Nordlicht schicken': ['Pilotpartner'],
    'Messestand für die Fachmesse im Frühjahr buchen': ['Messe'],
    'Pressemitteilung zum Pilotstart abstimmen': ['Presse', 'Messe'],
  }
  const K = {}
  cards.forEach(([title, project, kind, assignee, priority, due, personKey, orgKey, changedAgo, meetingKey], i) => {
    const id = uid()
    K[title] = id
    db.cards.push({
      id,
      title,
      description: null,
      project_id: P[project],
      stage_id: S[project][kind],
      person_id: personKey ? C[personKey] : null,
      org_id: orgKey ? O[orgKey] : null,
      assignee,
      priority,
      due_date: due === null || due === undefined ? null : addDays(today, due),
      archived: false,
      meeting_id: meetingKey ? MT[meetingKey] : null,
      stage_changed_at: daysAgo(changedAgo, 9 + (i % 8)),
      external_id: null,
      labels: CARD_LABELS[title] || [],
      created_by: assignee || A,
      created_at: daysAgo(changedAgo + 2),
      updated_at: daysAgo(Math.max(0, changedAgo - 1), 8 + (i % 9), (i * 7) % 60),
    })
  })

  // Aktivitäten (Nachtrag vom 08.11.2026): alle Arten, mit und ohne Aufgabe, eine erledigt.
  // [Art, Aufgabe oder null, Kontakt, Firma, in Tagen, Uhrzeit, Text, angelegt von, erledigt vor Tagen]
  const acts = [
    ['wiedervorlage', 'Rückmeldung zum Preisblatt von Wohnbau Rheinblick', null, null, -1, null, 'Bei Laura nachfassen', A],
    ['anruf', 'Rückmeldung zum Preisblatt von Wohnbau Rheinblick', null, null, -4, null, 'Kurz nach dem Vorstandstermin fragen', A, 3],
    ['wiedervorlage', 'Freigabe der Hausleitung abwarten', null, null, 3, null, null, J],
    ['anruf', 'Installationstermin Filiale Hafenstraße bestätigen', null, null, 0, '10:30', 'Filialleitung anrufen', A],
    ['mail', 'Pressemitteilung zum Pilotstart abstimmen', null, null, 9, null, 'Entwurf an Daniel schicken', M],
    ['termin', 'Schulung für Installationspartner planen', null, null, 10, '14:00', 'Termin mit Brandt abstimmen', J],
    ['aufgabe', 'Angebot Pilotinstallation an Nordlicht schicken', null, null, 1, null, 'Preisblatt anhängen', A],
    ['anruf', 'Sensorplan für Station 3 abstimmen', null, null, 0, '14:00', 'Markus wegen der Steckdosen', A],
    ['mail', null, 'petra', null, 2, null, 'Unterlagen zum Pilot schicken', A],
    ['anruf', null, null, 'lichtblick', -2, null, 'Rückruf Eventagentur', A],
    ['termin', null, 'laura', null, 6, '09:30', 'Vor-Ort-Termin vorschlagen', J],
  ]
  acts.forEach(([art, cardTitle, personKey, orgKey, inDays, time, titel, by, doneAgo]) => {
    db.aktivitaeten.push({
      id: uid(),
      owner: by,
      card_id: cardTitle ? K[cardTitle] : null,
      person_id: personKey ? C[personKey] : null,
      org_id: orgKey ? O[orgKey] : null,
      art,
      titel,
      faellig: addDays(today, inDays),
      uhrzeit: time,
      zustaendig: null,
      erledigt_at: doneAgo ? daysAgo(doneAgo, 11) : null,
      erledigt_von: doneAgo ? by : null,
      created_by: by,
      created_at: daysAgo(Math.max(1, 3 - inDays), 9),
      updated_at: daysAgo(Math.max(1, 3 - inDays), 9),
    })
  })

  // Notizen
  const notes = [
    ['Petra hat die Filialen Hafenstraße und Altona für den Pilot vorgeschlagen. Angebot bitte mit beiden Standorten.', { card_id: K['Angebot Pilotinstallation an Nordlicht schicken'] }, A, 3],
    ['Laura will das Preisblatt erst im Vorstand besprechen. Nachfassen frühestens nächste Woche.', { card_id: K['Rückmeldung zum Preisblatt von Wohnbau Rheinblick'] }, A, 2],
    ['Plan liegt hier: https://example.com/station-3-plan\nMarkus prüft die Steckdosen bis Donnerstag.', { card_id: K['Sensorplan für Station 3 abstimmen'] }, J, 1],
    ['Sehr offen für den Pilot. Bevorzugt kurze Mails, telefonisch am besten vormittags.', { person_id: C.petra }, A, 9],
    ['Entscheidet zusammen mit dem Vorstand. Benedikt Haas ist für die Technik zuständig.', { person_id: C.laura }, A, 3],
    ['Hat den Pilot intern vorgestellt und viel Zuspruch bekommen.', { person_id: C.sabine }, M, 5],
    ['Insgesamt 42 Filialen in Norddeutschland. Pilot zunächst mit zwei Standorten.', { org_id: O.nordlicht }, A, 12],
    ['Drei Standorte, Station 3 im Haupthaus ist für den Pilot vorgesehen.', { org_id: O.auental }, J, 6],
    ['Emre Yilmaz aus der Haustechnik war spontan dabei. Gute Fragen zur Stromversorgung.', { meeting_id: MT.auental }, A, 1],
  ]
  notes.forEach(([content, ref, author, ago], i) => {
    const at = daysAgo(ago, 12 + (i % 6), (i * 13) % 60)
    db.notes.push({
      id: uid(),
      content,
      card_id: null,
      person_id: null,
      org_id: null,
      meeting_id: null,
      internal: false,
      ...ref,
      author,
      external_id: null,
      created_at: at,
      updated_at: at,
    })
  })

  // Eine Karte ist mit dem Gast geteilt, dazu eine öffentliche und eine interne Notiz
  const sharedCard = K['Installationstermin Filiale Hafenstraße bestätigen']
  db.card_shares.push({ id: uid(), card_id: sharedCard, email: DEMO_GUEST, created_by: A, created_at: daysAgo(2) })
  // Das Projekt „Events“ ist ganz mit Paul geteilt (er arbeitet bei der Messe mit)
  const events = db.projects.find((p) => p.name === 'Events')
  if (events) db.project_shares.push({ id: uid(), project_id: events.id, email: DEMO_GUEST, created_by: J, created_at: daysAgo(3) })
  db.notes.push(
    { id: uid(), content: 'Paul übernimmt die Abstimmung mit der Filialleitung vor Ort.', card_id: sharedCard, person_id: null, org_id: null, meeting_id: null, internal: false, author: A, external_id: null, created_at: daysAgo(2, 11), updated_at: daysAgo(2, 11) },
    { id: uid(), content: 'Intern: Preis für die Installation noch nicht final, bitte nicht mit Paul besprechen.', card_id: sharedCard, person_id: null, org_id: null, meeting_id: null, internal: true, author: J, external_id: null, created_at: daysAgo(1, 16), updated_at: daysAgo(1, 16) }
  )

  // Termine in zwei Kalendern, diese und nächste Woche
  const mailOf = (key) => db.persons.find((p) => p.id === C[key]).emails[0]
  const calendars = {
    anna: { id: A, name: 'Anna Berger', color: '#37BA98' },
    jonas: { id: J, name: 'Jonas Keller', color: '#34495A' },
  }
  // Zeitpunkt in n Tagen um hh:mm (n darf negativ sein)
  const at = (n, h, m = 0) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    d.setHours(h, m, 0, 0)
    return d.toISOString()
  }
  const eventDefs = [
    ['anna', -3, 14, 0, 60, 'Erstgespräch Wohnbau Rheinblick', [A, mailOf('laura'), mailOf('benedikt')], 'Rheinufer 40, 50668 Köln', false],
    ['anna', -1, 10, 0, 45, 'Pilotplanung Klinikverbund Auental', [A, J, mailOf('sabine'), mailOf('markus'), 'emre.yilmaz@example.com'], null, true],
    ['anna', 0, 9, 30, 30, 'Jour fixe Vertrieb', [A, J, M], null, true],
    ['anna', 0, 14, 0, 60, 'Telefonat Nordlicht Handel', [A, mailOf('petra')], 'Telefon', false],
    ['jonas', 0, 14, 30, 60, 'Interner Check-in Installationspartner', [J, A], null, true],
    ['jonas', 1, 11, 0, 60, 'Termin Wohnbau Rheinblick', [J, A, mailOf('laura'), mailOf('benedikt')], 'Rheinufer 40, 50668 Köln', false],
    ['jonas', 1, null, 0, 0, 'Planungstag Fachmesse', [J], null, false],
    ['jonas', 2, 13, 0, 30, 'Abstimmung Netzwerk Technik Brandt', [J, mailOf('thomas')], null, true],
    ['anna', 3, 10, 0, 90, 'Workshop Pflegezentrum Am Mühlbach', [A, M, mailOf('stefan'), mailOf('sophie'), 'neue.ansprechpartnerin@example.com'], 'Mühlbachweg 8, 79098 Freiburg', false],
    ['anna', 4, 16, 0, 30, 'Rückruf Presse', [A, mailOf('daniel')], null, false],
    ['anna', 7, 9, 0, 60, 'Teamrunde November', [A, J, M], null, true],
    ['jonas', 8, 15, 0, 60, 'Vorbereitung Partnerforum', [J, mailOf('katrin')], null, true],
    ['anna', 9, 11, 0, 60, 'Review Pilot Klinikverbund', [A, mailOf('sabine')], null, true],
  ]
  // Abonnierter Kalender von Anna (39_kalender_abos.sql): nur lesen, ohne Link in der App
  const aboId = uid()
  db.kalender_abos = [{ id: aboId, owner: A, name: 'Messen und Feiertage', aktiv: true, last_sync_at: daysAgo(0), last_error: null, termine: 2, created_at: daysAgo(10) }]
  ;[[5, 'Fachmesse Gebäudetechnik (Beispiel)'], [12, 'Feiertag (Beispiel)']].forEach(([day, title], i) => {
    db.events.push({
      id: uid(), calendar_id: 'abo:' + aboId, calendar_name: 'Messen und Feiertage', calendar_color: '#5B6B75',
      event_id: 'abo-demo-' + i, ical_uid: `abo-demo-${i}@example.com`, title, start_at: at(day, 0), end_at: at(day + 1, 0),
      all_day: true, location: null, meet_url: null, html_link: null, organizer: null, attendees: [], description: null,
      status: 'confirmed', details: { abonniert: true }, updated_at: daysAgo(1),
    })
  })
  eventDefs.forEach(([cal, day, hour, minute, minutes, title, attendees, location, meet], i) => {
    const allDay = hour === null
    const start = allDay ? at(day, 0) : at(day, hour, minute)
    const end = allDay ? at(day + 1, 0) : new Date(new Date(start).getTime() + minutes * 60000).toISOString()
    const id = uid()
    db.events.push({
      id,
      calendar_id: calendars[cal].id,
      calendar_name: calendars[cal].name,
      calendar_color: calendars[cal].color,
      event_id: 'demo' + i,
      ical_uid: `demo-${i}@example.com`,
      title,
      start_at: start,
      end_at: end,
      all_day: allDay,
      location,
      meet_url: meet ? `https://meet.google.com/aaa-bbbb-${String(100 + i)}` : null,
      html_link: 'https://calendar.google.com/calendar/',
      organizer: calendars[cal].id,
      attendees,
      description: i === 1 ? 'Agenda:\n1. Montagepunkte Station 3\n2. Datenschutz\n3. Zeitplan' : null,
      status: 'confirmed',
      updated_at: daysAgo(5),
    })
    attendees.forEach((mail) => {
      const person = db.persons.find((p) => p.emails.includes(mail))
      if (person) db.event_persons.push({ id: uid(), event_id: id, person_id: person.id })
    })
  })

  // Mails bei drei Kontakten
  const mailDefs = [
    ['petra', 'out', A, 6, 'Angebot Pilotinstallation', 'Hallo Petra,\n\nwie besprochen schicke ich dir das Angebot für die Pilotinstallation in zwei Filialen.\n\nViele Grüße\nAnna', ['Angebot_Pilot_Nordlicht.pdf'], 't1'],
    ['petra', 'in', A, 4, 'AW: Angebot Pilotinstallation', 'Hallo Anna,\n\ndanke für das Angebot. Wir würden gern mit der Filiale Hafenstraße starten. Passt euch ein Termin in der kommenden Woche?\n\nBeste Grüße\nPetra\n\nAm Mo., 27. Okt. schrieb Anna Berger:\n> Hallo Petra,\n> wie besprochen schicke ich dir das Angebot für die Pilotinstallation in zwei Filialen.\n> Viele Grüße\n> Anna', [], 't1'],
    ['petra', 'in', A, 1, 'Standorte für den Pilot', 'Hallo Anna,\n\nanbei die Grundrisse der beiden Filialen. Die Haustechnik ist informiert.\n\nPetra', ['Grundriss_Hafenstrasse.pdf', 'Grundriss_Altona.pdf'], 't2'],
    ['laura', 'out', A, 5, 'Preisblatt beQ Hub', 'Hallo Frau Vogt,\n\nwie vereinbart erhalten Sie unser Preisblatt für die Modernisierung im Bestand.\n\nFreundliche Grüße\nAnna Berger', ['Preisblatt_beQ_Hub.pdf'], 't3'],
    ['laura', 'in', A, 2, 'AW: Preisblatt beQ Hub', 'Hallo Frau Berger,\n\nvielen Dank. Wir besprechen das Preisblatt in der nächsten Vorstandssitzung und melden uns danach.\n\nMit freundlichen Grüßen\nLaura Vogt\n\nAm Di., 28. Okt. schrieb Anna Berger:\n> Hallo Frau Vogt,\n> wie vereinbart erhalten Sie unser Preisblatt für die Modernisierung im Bestand.', [], 't3'],
    ['laura', 'out', J, 0, 'Termin morgen', 'Hallo Frau Vogt,\n\nich freue mich auf unseren Termin morgen um 11 Uhr bei Ihnen in Köln.\n\nViele Grüße\nJonas Keller', [], 't4'],
    ['thomas', 'in', J, 7, 'Rahmenvertrag Entwurf', 'Hallo Jonas,\n\nanbei unser Entwurf für den Rahmenvertrag. Wir könnten ab Dezember starten.\n\nGruß\nThomas', ['Rahmenvertrag_Entwurf.docx'], 't5'],
    ['nina', 'out', A, 5, 'Termin für die Quartiersverwaltung', 'Hallo Frau Albrecht,\n\nkönnten wir in der kommenden Woche einen Termin für die Vorstellung des Piloten finden? Ich richte mich gern nach Ihnen.\n\nViele Grüße\nAnna Berger', [], 't6'],
    ['katrin', 'out', A, 9, 'Standfläche Fachmesse', 'Hallo Katrin,\n\nhast du schon eine Rückmeldung zur Standfläche?\n\nViele Grüße\nAnna', [], 't7'],
    ['katrin', 'in', A, 7, 'Standfläche bestätigt', 'Hallo Anna,\n\ndie Standfläche ist bestätigt, die Rechnung kommt separat.\n\nGruß\nKatrin', [], 't8'],
    ['thomas', 'out', J, 3, 'AW: Rahmenvertrag Entwurf', 'Hallo Thomas,\n\ndanke dir. Ich gehe den Entwurf bis Ende der Woche durch und melde mich mit Anmerkungen.\n\nViele Grüße\nJonas\n\nAm Mo., 27. Okt. schrieb Thomas Brandt:\n> Hallo Jonas,\n> anbei unser Entwurf für den Rahmenvertrag.', [], 't5'],
  ]
  mailDefs.forEach(([key, direction, mailbox, ago, subject, body, attachments, thread], i) => {
    const person = db.persons.find((p) => p.id === C[key])
    const contact = person.emails[0]
    const self = db.team_members.find((t) => t.email === mailbox)
    const id = uid()
    db.emails.push({
      id,
      message_id: `<demo-${i}@example.com>`,
      thread_id: thread,
      mailbox,
      provider_id: 'demo' + i,
      direction,
      from_email: direction === 'out' ? mailbox : contact,
      from_name: direction === 'out' ? self.name : person.name,
      to_emails: direction === 'out' ? [contact] : [mailbox],
      cc_emails: [],
      subject,
      sent_at: daysAgo(ago, 9 + i, 15),
      body,
      attachments,
      attachment_list: attachments.map((name, k) => ({ name, mime: /\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream', size: 48000 + k * 12000, part: String(k + 1) })),
      snippet: body.replace(/\s+/g, ' ').slice(0, 140),
      labels: direction === 'out' ? ['SENT'] : ['INBOX'],
      mailboxes: [mailbox],
      created_at: daysAgo(ago, 9 + i, 20),
    })
    db.email_persons.push({ id: uid(), email_id: id, person_id: person.id })
  })

  // Notizen von Gemini zum Termin „Pilotplanung Klinikverbund Auental“ (41_meeting_gemini.sql),
  // Aufbau wie die echten Mails, Inhalt erfunden
  const geminiBody = [
    'Besprechungsnotizen öffnen',
    'Diese Notizen wurden von Gemini erstellt und',
    'kann Fehler enthalten.',
    '',
    'Zusammenfassung',
    'Anna Berger, Jonas Keller und das Team des Klinikverbunds planten den Pilot auf Station 3. Die Montagepunkte sind abgestimmt, der Datenschutz wird vor dem Start mit dem Datenschutzbeauftragten geklärt.',
    '',
    'Der Start ist für Mitte Januar vorgesehen.',
    '',
    'Empfohlene nächste Schritte',
    '[Anna Berger] Datenschutz: Unterlagen zum Datenschutz an den Klinikverbund schicken.',
    '[Jonas Keller] Montage: Termin für die Begehung von Station 3 vereinbaren.',
    '',
    'Ist der Inhalt dieser E\u2011Mail hilfreich?',
    'E\u2011Mail war nicht hilfreich E\u2011Mail war hilfreich',
    'Google LLC, 1600 Ampitheatre Parkway, Mountain View, CA 94043, USA',
  ].join('\n')
  db.emails.push({
    id: uid(),
    message_id: '<demo-gemini@example.com>',
    thread_id: 'tg1',
    mailbox: A,
    provider_id: 'demo-gemini',
    direction: 'in',
    from_email: 'gemini-notes@google.com',
    from_name: 'Gemini',
    to_emails: [A],
    cc_emails: [],
    subject: 'Notizen: „Pilotplanung Klinikverbund Auental“',
    sent_at: daysAgo(1, 11, 5),
    body: geminiBody,
    attachments: [],
    attachment_list: [],
    snippet: 'Zusammenfassung Anna Berger, Jonas Keller und das Team des Klinikverbunds planten den Pilot auf Station 3.',
    labels: ['INBOX'],
    mailboxes: [A],
    created_at: daysAgo(1, 11, 6),
  })

  // Mail-Verfolgung (27_mail_spur.sql) an drei Mails von Anna: geöffnet und geklickt, nur
  // geöffnet, noch nicht geöffnet
  const spur = (subject, events, links = []) => {
    const mail = db.emails.find((m) => m.subject === subject && m.direction === 'out')
    db.mail_spuren.push({
      id: uid(), absender: mail.mailbox, mailbox: mail.mailbox, provider_id: mail.provider_id, links, gesendet_at: mail.sent_at,
      ereignisse: events.map(([art, h, link]) => ({ art, at: new Date(new Date(mail.sent_at).getTime() + h * 3600000).toISOString(), link: link || null })),
    })
  }
  spur('Angebot Pilotinstallation', [['geoeffnet', 1], ['geoeffnet', 20], ['geklickt', 20.1, 'https://example.com/angebot-pilot'], ['geoeffnet', 45]], ['https://example.com/angebot-pilot'])
  spur('Preisblatt beQ Hub', [['geoeffnet', 3]])
  spur('Termin für die Quartiersverwaltung', [])

  // Verlauf: jede Karte „angelegt“, Anna hat gestern früh alles gesehen,
  // danach haben Kollegen einiges geändert (das ist für Anna „Neu“)
  const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
  db.cards.forEach((c) => {
    const stage = db.stages.find((st) => st.id === c.stage_id)
    db.card_events.push({ id: uid(), card_id: c.id, at: c.created_at, actor: c.created_by, kind: 'angelegt', detail: stage ? stage.name : '' })
    db.card_seen.push({ card_id: c.id, email: A, seen_at: hoursAgo(26) })
    db.card_seen.push({ card_id: c.id, email: DEMO_GUEST, seen_at: hoursAgo(26) })
  })
  const stageOf = (title) => db.stages.find((st) => st.id === db.cards.find((c) => c.id === K[title]).stage_id)
  const history = [
    ['Rahmenvertrag mit Netzwerk Technik Brandt prüfen', J, 'spalte', stageOf('Rahmenvertrag mit Netzwerk Technik Brandt prüfen').name, 2],
    ['Messwerte aus der ersten Pilotwoche auswerten', M, 'notiz', null, 5],
    ['Messestand für die Fachmesse im Frühjahr buchen', J, 'dringlichkeit', 'hoch', 20],
    ['Feedbackbogen für Pflegekräfte entwerfen', M, 'faelligkeit', db.cards.find((c) => c.id === K['Feedbackbogen für Pflegekräfte entwerfen']).due_date, 3],
    ['Installationstermin Filiale Hafenstraße bestätigen', J, 'zustaendig', A, 4],
    ['Sensorplan für Station 3 abstimmen', J, 'notiz', null, 30],
  ]
  history.forEach(([title, actor, kind, detail, h]) => {
    db.card_events.push({ id: uid(), card_id: K[title], at: hoursAgo(h), actor, kind, detail })
  })

  // Erwähnungen: Jonas erwähnt Anna, Mira erwähnt Paul (Gast) an seiner geteilten Karte
  ;[
    ['Rückmeldung zum Preisblatt von Wohnbau Rheinblick', J, A, '@Anna kannst du bei Wohnbau Rheinblick nachhaken? Die Frist läuft Freitag ab.', 1],
    ['Installationstermin Filiale Hafenstraße bestätigen', M, DEMO_GUEST, '@Paul passt dir Donnerstag um 9 Uhr für die Montage?', 2],
  ].forEach(([title, actor, who, content, h]) => {
    const cardId = K[title]
    if (!cardId) return
    db.notes.push({ id: uid(), content, card_id: cardId, person_id: null, org_id: null, meeting_id: null, internal: false, author: actor, external_id: null, mentions: [who], created_at: hoursAgo(h), updated_at: hoursAgo(h) })
    db.card_events.push({ id: uid(), card_id: cardId, at: hoursAgo(h), actor, kind: 'notiz', detail: null })
    db.card_events.push({ id: uid(), card_id: cardId, at: hoursAgo(h), actor, kind: 'erwaehnung', detail: who })
  })

  // Beispieldateien ohne Inhalt (nur Name, Größe, Datum)
  ;[
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Angebot_Nordlicht_Pilot.pdf', 248000, 30],
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Grundriss_Filiale.png', 1870000, 52],
    ['Installationstermin Filiale Hafenstraße bestätigen', 'Foto_Montagepunkt_Kasse.jpg', 3120000, 5],
    ['Vortrag für das Partnerforum vorbereiten', 'Partnerforum_Vortrag.pptx', 6400000, 75],
  ].forEach(([title, name, size, h]) => {
    const cardId = K[title]
    if (!cardId) return
    const at = hoursAgo(h)
    db.files.push({ card_id: cardId, path: `karten/${cardId}/${new Date(at).getTime()}-${name}`, size, created_at: at })
    const actor = db.cards.find((c) => c.id === cardId).created_by
    db.card_events.push({ id: uid(), card_id: cardId, at, actor, kind: 'datei', detail: name.replace(/_/g, ' ') })
  })

  // Sales: Produktkatalog wie in 08_sales.sql und erfundene Deals
  const now = nowIsoDemo()
  ;[
    ['Netzwerkplatz', 350000, 1, 0],
    ['Joint-Venture-Paket 1', 500000, 1, 1],
    ['Joint-Venture-Paket 2', 980000, 4, 2],
    ['Joint-Venture-Paket 3', 2500000, 10, 6],
  ].forEach(([name, price, places, bonus], i) =>
    db.products.push({ id: uid(), name, price_cents: price, places, bonus_places: bonus, active: true, sort: i + 1, created_at: now, updated_at: now, kategorie: 'jvp', einheit: i === 0 ? 'platz' : 'paket' })
  )
  // Kategorien mit Grenzen je Deal wie 73_produktkatalog.sql und 74_produkt_grenzen.sql. Preise je
  // Stück erfunden, Zeitraum immer der laufende Monat und der nächste, damit die Demo nicht veraltet.
  db.produkt_kategorien.push(
    { id: 'jvp', name: 'Joint Venture Partnerschaft', reihenfolge: 1, min_cents: null, max_je_partner_cents: 10000000, nur_unternehmer: true, freigabe_noetig: false, hinweis: 'Höchstens 100.000 EUR je Deal.' },
    { id: 'ps', name: 'Partizipationsscheine', reihenfolge: 2, min_cents: 10000000, max_je_partner_cents: 20000000, nur_unternehmer: false, freigabe_noetig: false, hinweis: '100.000 bis 200.000 EUR je Deal.' },
    { id: 'aktien', name: 'Aktien', reihenfolge: 3, min_cents: 20000000, max_je_partner_cents: null, nur_unternehmer: false, freigabe_noetig: true, hinweis: 'Ab 200.000 EUR je Deal.' }
  )
  const month0 = todayStr().slice(0, 8) + '01'
  const nextMonth = addDays(month0, 32).slice(0, 8) + '01'
  const endOf = (first) => addDays(addDays(first, 32).slice(0, 8) + '01', -1)
  const periods = (tiers) => [
    { von: month0, bis: endOf(month0), staffel: tiers.map(([ab, preis]) => ({ ab_cents: ab, preis_cents: preis })) },
    { von: nextMonth, bis: endOf(nextMonth), staffel: tiers.map(([ab, preis]) => ({ ab_cents: ab, preis_cents: Math.round(preis * 1.2) })) },
  ]
  db.products.push(
    { id: uid(), name: 'Partizipationsscheine', price_cents: 23000, places: 0, bonus_places: 0, active: true, sort: 5, created_at: now, updated_at: now, kategorie: 'ps', einheit: 'stueck', preisperioden: periods([[10000000, 23000], [15000000, 22000]]) },
    { id: uid(), name: 'A-Aktien', price_cents: 20000, places: 0, bonus_places: 0, active: true, sort: 6, created_at: now, updated_at: now, kategorie: 'aktien', art: 'A', einheit: 'stueck', preisperioden: periods([[20000000, 20000], [50000000, 15000]]) }
  )
  const product = (name) => db.products.find((p) => p.name === name)
  const day = (offset) => addDays(todayStr(), offset)
  // [Aufgabe, Besitzer, Status, Produkte [Name, Menge, Rabatt], Abschluss (Tage, minus = vergangen), Wahrscheinlichkeit, Verlustgrund, Wert ohne Produkte]
  ;[
    ['Angebot Pilotinstallation an Nordlicht schicken', A, 'offen', [['Joint-Venture-Paket 2', 1, 0]], 20, 60],
    ['Rahmenvertrag mit Netzwerk Technik Brandt prüfen', J, 'offen', [['Joint-Venture-Paket 3', 1, 5]], 45, 40],
    ['Rückmeldung zum Preisblatt von Wohnbau Rheinblick', A, 'offen', [['Netzwerkplatz', 3, 0]], 60, 30],
    ['Termin mit Quartiersverwaltung Lindenau vereinbaren', M, 'offen', [['Joint-Venture-Paket 1', 1, 0]], 75, 20],
    ['Datenschutzunterlagen an Klinikverbund senden', M, 'offen', [], 30, 50, null, 1200000],
    ['Erstgespräch Kaufhaus Sonnenberg nachbereiten', A, 'gewonnen', [['Joint-Venture-Paket 2', 1, 0]], -40],
    ['Referenzliste für Partner aktualisieren', M, 'gewonnen', [['Joint-Venture-Paket 1', 2, 0]], -12],
    ['Zugangsdaten für das Dashboard einrichten', J, 'gewonnen', [['Joint-Venture-Paket 3', 1, 0]], -2],
    ['Freigabe der Hausleitung abwarten', J, 'gewonnen', [['Netzwerkplatz', 1, 0]], -70],
    ['Schulung für Installationspartner planen', M, 'verloren', [['Netzwerkplatz', 2, 0]], -25, null, 'Budget erst im nächsten Jahr'],
    ['Abschlussbericht Pilot Nordlicht vorbereiten', A, 'verloren', [['Joint-Venture-Paket 1', 1, 0]], -55, null, 'Anderer Anbieter'],
  ].forEach(([title, owner, status, items, offset, probability = null, lostReason = null, manual = 0]) => {
    const cardId = K[title]
    if (!cardId) return
    const deal = {
      id: uid(), card_id: cardId, owner, status, value_cents: manual, probability,
      expected_close: status === 'offen' ? day(offset) : null,
      closed_at: status === 'offen' ? null : day(offset),
      lost_reason: lostReason, external_id: null, created_by: owner, created_at: now, updated_at: now,
    }
    db.deals.push(deal)
    items.forEach(([name, quantity, discount], i) => {
      const p = product(name)
      db.deal_items.push({ id: uid(), deal_id: deal.id, product_id: p.id, name: p.name, quantity, unit_price_cents: p.price_cents, discount_percent: discount, places: p.places, bonus_places: p.bonus_places, sort: i + 1, created_at: now })
    })
    recalcDeal(db, deal.id)
  })

  // Anna hat zwei Aufgaben an Mira weitergegeben (Kachel „Team“, „Von dir vergeben“)
  ;[
    ['Datenschutzunterlagen an Klinikverbund senden', 50],
    ['Schulung für Installationspartner planen', 80],
  ].forEach(([title, h]) => {
    const card = db.cards.find((c) => c.id === K[title])
    card.assignee = M
    db.card_events.push({ id: uid(), card_id: card.id, at: hoursAgo(h), actor: A, kind: 'zustaendig', detail: M })
  })

  // Verbundene Postfächer (erfunden): Anna und Jonas je ihr eigenes, dazu ein Sammelpostfach,
  // bei dem Google den Zugang beendet hat (zeigt „Bitte neu verbinden“)
  const mailbox = (address, owner, extra = {}) => ({
    id: uid(),
    address,
    owner,
    provider: 'google',
    sync_mail: true,
    sync_calendar: true,
    status: 'aktiv',
    last_sync_at: new Date(Date.now() - 12 * 60000).toISOString(),
    last_error: null,
    created_at: created,
    updated_at: created,
    ...extra,
  })
  // Anna hat zuletzt kurz vor der Mail von Petra von gestern ins Postfach geschaut, die ist also neu
  const fresh = db.emails.find((m) => m.subject === 'Standorte für den Pilot')
  db.nutzer_gesehen.push({ person: A, bereich: 'postfach', at: new Date(new Date(fresh.created_at).getTime() - 3600000).toISOString() })
  db.mailboxes = [
    mailbox(A, A),
    mailbox(J, J),
    mailbox('vertrieb@example.com', J, { sync_calendar: false, status: 'fehler', last_sync_at: daysAgo(3), last_error: 'Zugang widerrufen' }),
    // Gemeinsames Postfach (58_postfach_geteilt.sql): Jonas hat es verbunden, Anna nutzt es mit
    mailbox('sekretariat@example.com', J, { zugriff: [A] }),
  ]
  {
    // Eine erfundene Anfrage im gemeinsamen Postfach
    const p = db.persons.find((x) => (x.emails || []).length) || db.persons[0]
    const from = (p.emails || [])[0] || 'kontakt@example.com'
    const body = 'Hallo zusammen,\n\nkönnen wir nächste Woche einen Termin für die Vorstellung finden?\n\nViele Grüße\n' + p.name
    const id = uid()
    db.emails.push({
      id, message_id: `<demo-sekretariat-1@example.com>`, thread_id: id, mailbox: 'sekretariat@example.com', provider_id: 'demo-sek-1',
      direction: 'in', from_email: from, from_name: p.name, to_emails: ['sekretariat@example.com'], cc_emails: [],
      subject: 'Terminanfrage über das Sekretariat', sent_at: daysAgo(1, 10, 5), body, attachments: [], attachment_list: [],
      snippet: body.replace(/\s+/g, ' ').slice(0, 140), labels: ['INBOX'], mailboxes: ['sekretariat@example.com'], created_at: daysAgo(1, 10, 6),
    })
    db.email_persons.push({ id: uid(), email_id: id, person_id: p.id })
  }
  // Weitere Kalender in Annas Google-Konto (35_weitere_kalender.sql), erfunden, keiner eingeschaltet
  const annaBox = db.mailboxes.find((b) => b.address === A)
  db.postfach_kalender = [
    { google_id: A, name: A, zugriff: 'owner', primaer: true, aktiv: true },
    { google_id: 'team-vertrieb@group.calendar.example.com', name: 'Team Vertrieb', zugriff: 'writer', primaer: false, aktiv: false },
    { google_id: 'de.german#holiday@group.v.calendar.example.com', name: 'Feiertage in Deutschland', zugriff: 'reader', primaer: false, aktiv: false },
  ].map((k) => ({ id: uid(), mailbox_id: annaBox.id, created_at: created, updated_at: created, ...k }))

  seedPipeline(db, K, today)
  seedChat(db)
  seedInternBoards(db, created)
  db.deal_angeheftet = seedPins(db)
  const intern = seedIntern()
  db.intern_eintraege = intern.rows
  db.intern_dateien = intern.files
  seedMeetingVisibility(db)
  seedTranscripts(db)
  return db
}

// Meetings privat oder für alle (49_meeting_sichtbar.sql). Die meisten bleiben für alle, wie nach dem
// Einspielen in Supabase. Privat sind:
//   - die Pressearbeit (Anna hat es angelegt, Mira ist dabei)
//   - das Partnergespräch Brandt (Jonas hat es angelegt, Anna ist dabei)
//   - ein Einzelgespräch von Jonas mit Mira, das Anna nicht sieht, obwohl sie Admin ist
// Auch für ältere Demo-Stände ohne diese Angaben (demo.js ruft es beim Laden nach).
export function seedMeetingVisibility(db) {
  const byTitle = (title) => db.meetings.find((m) => m.title === title)
  db.meetings.forEach((m) => {
    m.privat = false
    m.teilnehmer_team = []
  })
  const presse = byTitle('Abstimmung Pressearbeit Pilotstart')
  if (presse) Object.assign(presse, { privat: true, created_by: A, teilnehmer_team: [M] })
  const brandt = byTitle('Partnergespräch Netzwerk Technik Brandt')
  if (brandt) Object.assign(brandt, { privat: true, created_by: J, teilnehmer_team: [A] })
  if (!byTitle('Einzelgespräch Jonas und Mira')) {
    const at = daysAgo(2, 16)
    db.meetings.push({
      id: uid(),
      title: 'Einzelgespräch Jonas und Mira',
      held_at: at,
      duration_min: 30,
      project_id: null,
      summary: 'Abstimmung zu den Aufgaben der nächsten Wochen.',
      action_items: null,
      extra_names: [],
      source: 'manuell',
      external_id: null,
      created_by: J,
      created_at: at,
      updated_at: at,
      privat: true,
      teilnehmer_team: [M],
    })
  }
}

// Angeheftete Deals (47_angeheftet.sql): Anna heftet drei Deals anderer an, zwei aus Sales-Pipelines
// (stehen als Verweis in „Vertrieb Anna“) und einen aus einer internen Pipeline (steht in „Intern
// Anna“). Am ersten hat Jonas vor zwei Stunden eine Notiz geschrieben, er zeigt also „Neuigkeiten“.
// Auch für ältere Demo-Stände ohne diese Liste (demo.js ruft es beim Laden nach).
export function seedPins(db) {
  const kindOf = Object.fromEntries(db.stages.map((s) => [s.id, s.kind]))
  const proj = Object.fromEntries(db.projects.map((p) => [p.id, p]))
  // Deals anderer, die Anna weder hat noch vergeben hat, nicht aus Annas eigenen Pipelines
  const eligible = (c) =>
    !c.archived &&
    kindOf[c.stage_id] !== 'done' &&
    c.assignee !== A &&
    !(c.mitzustaendig || []).includes(A) &&
    c.vergeben_von !== A &&
    proj[c.project_id] &&
    !proj[c.project_id].archived &&
    !/\bAnna\b/.test(proj[c.project_id].name)
  const used = new Set()
  const sales = db.cards.filter((c) => {
    if (!eligible(c) || proj[c.project_id].bereich === 'intern' || used.has(c.project_id)) return false
    used.add(c.project_id)
    return true
  })
  const intern = db.cards.find((c) => eligible(c) && proj[c.project_id].bereich === 'intern')
  const picks = [sales[0], intern, sales[1]].filter(Boolean)
  const at = daysAgo(3)
  picks.forEach((c, i) => {
    db.card_seen = (db.card_seen || []).filter((s) => !(s.card_id === c.id && s.email === A))
    db.card_seen.push({ card_id: c.id, email: A, seen_at: daysAgo(1, 8, i) })
  })
  if (picks[0]) {
    db.card_events.push({ id: uid(), card_id: picks[0].id, at: new Date(Date.now() - 2 * 3600000).toISOString(), actor: J, kind: 'notiz', detail: null })
  }
  return picks.map((c) => ({ email: A, card_id: c.id, created_at: at, zuletzt_gemeldet: null }))
}

// Je Person eine interne Pipeline „Intern <Vorname>“ wie im echten CRM (Entscheidung vom
// 24.11.2026). Die Deals aus „Allgemein“ ziehen zur zuständigen Person (ohne Zuständige zu Anna),
// in die Spalte gleicher Art. „Allgemein“ wird danach archiviert.
function seedInternBoards(db, created) {
  const general = db.projects.find((x) => x.name === 'Allgemein')
  if (!general) return
  const colors = ['#5B6B75', '#27836B', '#34495A']
  const boards = {}
  DEMO_TEAM.filter((t) => t.role !== 'gast').forEach((t, i) => {
    const id = uid()
    db.projects.push({ id, name: 'Intern ' + t.name.split(' ')[0], color: colors[i % colors.length], bereich: 'intern', sort: 10 + i, archived: false, created_at: created, updated_at: created })
    const stages = {}
    SETTINGS.defaultStages.forEach((st, j) => {
      const sid = uid()
      stages[st.kind] = sid
      db.stages.push({ id: sid, project_id: id, name: st.name, kind: st.kind, sort: j + 1, created_at: created })
    })
    boards[t.email] = { id, stages }
  })
  const kindOf = Object.fromEntries(db.stages.filter((x) => x.project_id === general.id).map((x) => [x.id, x.kind]))
  db.cards
    .filter((c) => c.project_id === general.id)
    .forEach((c) => {
      const b = boards[c.assignee] || boards[A]
      c.project_id = b.id
      c.stage_id = b.stages[kindOf[c.stage_id] || 'todo']
    })
  general.archived = true
}

// Meine Pipeline (36_meine_pipeline.sql), alles erfunden: weitere Zuständige, „vergeben von“,
// Unteraufgaben, Zuständige an Aktivitäten, Bereich „intern“ oder „Sales“ für jede Aktivität
function seedPipeline(db, K, today) {
  const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
  const card = (title) => db.cards.find((c) => c.id === K[title])
  db.cards.forEach((c) => {
    c.mitzustaendig = c.mitzustaendig || []
    c.vergeben_von = c.vergeben_von || null
  })
  // Anna hat diese Aufgaben weitergegeben (die beiden an Mira stehen schon im Verlauf)
  ;['Datenschutzunterlagen an Klinikverbund senden', 'Schulung für Installationspartner planen', 'Rahmenvertrag mit Netzwerk Technik Brandt prüfen'].forEach((t) => (card(t).vergeben_von = A))
  db.card_events.push({ id: uid(), card_id: K['Rahmenvertrag mit Netzwerk Technik Brandt prüfen'], at: hoursAgo(30), actor: A, kind: 'zustaendig', detail: J })
  // Mehrere Zuständige
  card('Messestand für die Fachmesse im Frühjahr buchen').mitzustaendig = [A]
  card('Vortrag für das Partnerforum vorbereiten').mitzustaendig = [M]
  card('Messwerte aus der ersten Pilotwoche auswerten').mitzustaendig = [J]

  // Unteraufgaben: [Aufgabe, Titel, zuständig, fällig in Tagen, erledigt]
  const subs = [
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Preise mit dem Vertrieb abstimmen', null, null, true],
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Standorte Hafenstraße und Altona eintragen', J, 0, false],
    ['Angebot Pilotinstallation an Nordlicht schicken', 'Angebot als PDF erstellen', A, 1, false],
    ['Messestand für die Fachmesse im Frühjahr buchen', 'Standgröße festlegen', A, 3, false],
    ['Messestand für die Fachmesse im Frühjahr buchen', 'Angebot der Messe einholen', J, 5, false],
    ['CRM im Team vorstellen', 'Folien vorbereiten', A, null, true],
    ['CRM im Team vorstellen', 'Einladung an alle schicken', null, 2, false],
    ['Rahmenvertrag mit Netzwerk Technik Brandt prüfen', 'Haftung prüfen lassen', M, 4, false],
  ]
  const pos = {}
  subs.forEach(([title, titel, zustaendig, inDays, done], i) => {
    const cardId = K[title]
    pos[cardId] = (pos[cardId] || 0) + 1
    const at = daysAgo(2, 9, i)
    db.unteraufgaben.push({
      id: uid(),
      card_id: cardId,
      titel,
      zustaendig,
      faellig: inDays === null ? null : addDays(today, inDays),
      position: pos[cardId],
      erledigt_at: done ? daysAgo(1, 15, i) : null,
      erledigt_von: done ? A : null,
      created_by: A,
      created_at: at,
      updated_at: at,
    })
  })

  // Zuständige an Aktivitäten und zwei weitere für Anna (intern und Sales)
  const act = (text) => db.aktivitaeten.find((a) => a.titel === text)
  act('Entwurf an Daniel schicken').zustaendig = M
  act('Vor-Ort-Termin vorschlagen').zustaendig = J
  const extra = [
    ['aufgabe', 'Reisekostenabrechnung Oktober', 1, 'Belege einscannen', A, A],
    ['wiedervorlage', 'Teamtermin für Dezember planen', -1, 'Raum für den Teamtermin anfragen', M, A],
    ['anruf', 'Messestand für die Fachmesse im Frühjahr buchen', 4, 'Messe wegen Eckstand anrufen', A, J],
  ]
  extra.forEach(([art, title, inDays, titel, zustaendig, by], i) => {
    const at = daysAgo(1, 10, i)
    db.aktivitaeten.push({
      id: uid(),
      owner: by,
      card_id: K[title],
      person_id: null,
      org_id: null,
      art,
      titel,
      faellig: addDays(today, inDays),
      uhrzeit: null,
      zustaendig: zustaendig === by ? null : zustaendig,
      erledigt_at: null,
      erledigt_von: null,
      created_by: by,
      created_at: at,
      updated_at: at,
    })
  })
  db.aktivitaeten.forEach((a) => (a.bereich = activityAreaSuggestion(db, a)))
}

// Chat (30_chat.sql): erfundene Kanäle, eine Gruppe und Direktnachrichten. Eine Direktnachricht
// zwischen Jonas und Mira sieht Anna nicht (wie in der Datenbank), den Kanal „Geschäftsführung“
// sieht sie als Admin, ohne Mitglied zu sein.
function seedChat(db) {
  const G = DEMO_TEAM[3].email
  const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString()
  const room = (art, name, extra = {}) => {
    const r = { id: uid(), art, name, beschreibung: null, offen: true, project_id: null, direkt_schluessel: null, created_by: A, archiviert: false, letzte_at: null, created_at: daysAgo(20), updated_at: daysAgo(20), ...extra }
    db.chat_raeume.push(r)
    return r
  }
  const members = (r, emails, at = r.created_at) => emails.forEach((e) => db.chat_mitglieder.push({ raum_id: r.id, email: e, art: r.art, hinzugefuegt_von: r.created_by, created_at: at }))
  const say = (r, autor, text, at, extra = {}) => {
    const n = { id: uid(), raum_id: r.id, art: r.art, autor, text, erwaehnt: [], anhaenge: [], antwort_auf: null, antworten: 0, letzte_antwort_at: null, created_at: at, bearbeitet_at: null, geloescht_at: null, ...extra }
    db.chat_nachrichten.push(n)
    if (!r.letzte_at || r.letzte_at < at) r.letzte_at = at
    return n
  }
  // Antwort im Verlauf (32_chat_verlauf.sql): Zähler an der ersten Nachricht wie in der Datenbank
  const reply = (r, parent, autor, text, at, extra = {}) => {
    const n = say(r, autor, text, at, { antwort_auf: parent.id, ...extra })
    parent.antworten += 1
    parent.letzte_antwort_at = at
    return n
  }
  const react = (n, email, zeichen) =>
    db.chat_reaktionen.push({ nachricht_id: n.id, email, zeichen, aktiv: true, raum_id: n.raum_id, art: n.art, created_at: n.created_at, updated_at: n.created_at })

  const allgemein = room('kanal', 'Allgemein', { beschreibung: 'Alles, was das ganze Team wissen sollte' })
  members(allgemein, [A])
  say(allgemein, A, 'Willkommen im Chat. Hier landet alles, was alle angeht.', daysAgo(20, 9, 0))
  const flyer = say(allgemein, J, 'Die neuen Flyer für die Messe sind da, liegen im Büro.', daysAgo(2, 14, 10))
  react(flyer, A, '👍')
  react(flyer, M, '👍')
  react(flyer, M, '🎉')
  reply(allgemein, flyer, A, 'Super, wie viele sind es?', daysAgo(2, 14, 15))
  reply(allgemein, flyer, J, 'Zwei Kartons, also reichlich.', daysAgo(2, 14, 18))
  say(allgemein, M, 'Danke! Ich nehme mir einen Stapel für den Termin am Donnerstag mit.', daysAgo(2, 14, 25))
  say(allgemein, J, '@Anna kannst du die Liste der Pilotstandorte heute noch freigeben?', minutesAgo(95), { erwaehnt: [A] })
  say(allgemein, M, 'Kurze Info: Ich bin ab 15 Uhr unterwegs, erreichbar am Handy.', minutesAgo(40))
  db.chat_gelesen.push({ raum_id: allgemein.id, email: A, gelesen_bis: daysAgo(1, 18, 0) })

  const vertrieb = room('kanal', 'Vertrieb Nord', { created_by: J, beschreibung: 'Absprachen im Team Nord' })
  members(vertrieb, [J, M])
  say(vertrieb, J, 'Wer übernimmt den Rückruf bei Nordlicht Logistik?', daysAgo(1, 11, 5))
  say(vertrieb, M, 'Mache ich morgen früh.', daysAgo(1, 11, 20))

  const messe = room('kanal', 'Messe Hamburg', { offen: false, created_by: J, beschreibung: 'Planung mit Paul (Gast)' })
  members(messe, [J, A, G])
  say(messe, J, 'Paul, schickst du uns den Standplan?', daysAgo(3, 10, 0))
  say(messe, G, 'Ist unterwegs, kommt heute per Mail.', daysAgo(3, 10, 40))
  // Datei im Chat (33_chat_dateien.sql), im Demo-Modus ohne Inhalt
  const plan = `${messe.id}/1700000000000-Standplan.pdf`
  db.chat_dateien.push({ pfad: plan, owner: G, groesse: 482133, typ: 'application/pdf', data: null, raum_id: messe.id, created_at: daysAgo(3, 10, 45) })
  say(messe, G, 'Vorab schon mal hier.', daysAgo(3, 10, 45), { anhaenge: [{ pfad: plan, name: 'Standplan.pdf', groesse: 482133, typ: 'application/pdf' }] })
  db.chat_gelesen.push({ raum_id: messe.id, email: A, gelesen_bis: daysAgo(3, 12, 0) })

  const gf = room('kanal', 'Geschäftsführung', { offen: false, created_by: J, beschreibung: 'Nur auf Einladung' })
  members(gf, [J, M])
  say(gf, J, 'Termin für die Quartalsplanung steht: Freitag 10:00 bis 11:30.', daysAgo(4, 9, 0))

  const pilot = room('gruppe', 'Pilot Auental', { created_by: M })
  members(pilot, [A, J, M])
  say(pilot, M, 'Die Klinik hat den zweiten Standort bestätigt.', daysAgo(1, 16, 0))
  say(pilot, A, 'Super, dann plane ich die Installation für nächste Woche.', daysAgo(1, 16, 12))
  db.chat_gelesen.push({ raum_id: pilot.id, email: A, gelesen_bis: daysAgo(1, 16, 12) })

  const anJonas = room('direkt', null, { direkt_schluessel: [A, J].sort().join(' '), created_by: J })
  members(anJonas, [A, J])
  say(anJonas, J, 'Hast du kurz Zeit für einen Anruf?', minutesAgo(25))
  say(anJonas, J, 'Hat sich erledigt, danke!', minutesAgo(20), { text: '', geloescht_at: minutesAgo(18) })

  const privat = room('direkt', null, { direkt_schluessel: [J, M].sort().join(' '), created_by: J })
  members(privat, [J, M])
  say(privat, J, 'Nur zwischen Jonas und Mira.', daysAgo(1, 9, 0))
}

// ------------------------------------------------------------
// Seite „beQ intern“ (48_intern.sql): sechs erfundene Einträge, Links auf example.com.
// Vorschaubilder als kleine SVG-Grafiken in den Farben der beQ hub (keine echten Bilder).
// intern_dateien hält im Demo-Modus nur Größe, Art und bei Bildern den Inhalt (data:-Adresse).
// ------------------------------------------------------------
function demoPreview(bg, fg, mark) {
  const arcs = [60, 100, 140, 180]
    .map((r, i) => `<circle cx="0" cy="180" r="${r}" fill="none" stroke="${fg}" stroke-width="10" opacity="${(0.9 - i * 0.2).toFixed(1)}"/>`)
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${bg}"/>${arcs}<rect x="196" y="56" width="84" height="68" rx="10" fill="${fg}" opacity="0.9"/><text x="238" y="100" font-family="sans-serif" font-size="26" font-weight="700" text-anchor="middle" fill="${bg}">${mark}</text></svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

export function seedIntern() {
  const rows = []
  const files = {}
  const add = (fields, { image, file } = {}) => {
    const id = uid()
    const at = daysAgo(fields.tage || 10)
    const row = {
      id,
      titel: fields.titel,
      beschreibung: fields.beschreibung || null,
      art: file ? 'datei' : 'link',
      url: fields.url || null,
      datei_pfad: null,
      datei_name: null,
      datei_groesse: null,
      datei_typ: null,
      bild_pfad: null,
      bereich: fields.bereich,
      stichworte: fields.stichworte || [],
      sort: fields.sort ?? null,
      created_by: A,
      created_at: at,
      updated_by: A,
      updated_at: at,
    }
    if (file) {
      row.datei_pfad = `${id}/${Date.parse(at)}-${file.name}`
      row.datei_name = file.name
      row.datei_groesse = file.size
      row.datei_typ = file.type
      files[row.datei_pfad] = { size: file.size, type: file.type, data: null }
    }
    if (image) {
      row.bild_pfad = `${id}/bild-${Date.parse(at)}.jpg`
      files[row.bild_pfad] = { size: 2048, type: 'image/svg+xml', data: demoPreview(...image) }
    }
    rows.push(row)
  }
  add(
    { titel: 'Gemeinsamer Datenraum', beschreibung: 'Alle Ordner des Teams: Verträge, Präsentationen, Fotos.', url: 'https://drive.example.com/datenraum', bereich: 'Organisation', stichworte: ['drive', 'ablage', 'ordner'], sort: 1, tage: 40 },
    { image: ['#0D1822', '#37BA98', 'D'] }
  )
  add(
    { titel: 'Signaturersteller', beschreibung: 'Mail-Signatur im Hausstil erstellen und in Gmail einfügen.', url: 'https://signatur.example.com', bereich: 'Marketing', stichworte: ['signatur', 'mail', 'gmail'], tage: 30 },
    { image: ['#1B2B37', '#BFEADF', '@'] }
  )
  add(
    { titel: 'Gesprächsleitfaden Erstkontakt', beschreibung: 'Fragen und Ablauf für das erste Gespräch mit Interessenten.', bereich: 'Vertrieb', stichworte: ['leitfaden', 'gespräch', 'akquise'], tage: 3 },
    { file: { name: 'Gespraechsleitfaden_Erstkontakt.pdf', size: 248 * 1024, type: 'application/pdf' } }
  )
  add(
    { titel: 'Präsentationsvorlage', beschreibung: 'Folienmaster mit Logo, Farben und Schrift.', url: 'https://praesentation.example.com/vorlage', bereich: 'Vorlagen', stichworte: ['folien', 'präsentation', 'master'], tage: 12 },
    { image: ['#27836B', '#FFFFFF', 'P'], file: { name: 'Praesentationsvorlage.pptx', size: Math.round(3.4 * 1024 * 1024), type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' } }
  )
  add(
    { titel: 'Logo-Paket', beschreibung: 'Logos für hellen und dunklen Grund als SVG und PNG.', bereich: 'Marketing', stichworte: ['logo', 'marke'], tage: 60 },
    { file: { name: 'Logo-Paket.zip', size: Math.round(1.8 * 1024 * 1024), type: 'application/zip' } }
  )
  add({ titel: 'IT-Hilfe', beschreibung: 'Ticket für Laptop, Zugänge und Drucker.', url: 'https://hilfe.example.com/ticket', bereich: 'Tools', stichworte: ['it', 'ticket', 'support'], tage: 20 })
  return { rows, files }
}

// ------------------------------------------------------------
// Mail-Vorlagen (59_mail_vorlagen.sql), alles erfunden
// ------------------------------------------------------------
// Zwei gemeinsame von Anna (Admin), je eine eigene von Anna und Jonas (die von Jonas sieht Anna nicht)
export function seedTemplates() {
  const row = (owner, gemeinsam, titel, betreff, text, tage) => {
    const at = daysAgo(tage)
    return { id: uid(), titel, betreff, text, gemeinsam, owner, sort: null, created_by: owner, created_at: at, updated_by: owner, updated_at: at }
  }
  return [
    row(A, true, 'Erstkontakt nach Anfrage', 'Ihre Anfrage bei beQ',
      'Hallo [Vorname],\n\nvielen Dank für Ihre Anfrage. Gern stelle ich Ihnen in einem kurzen Gespräch vor, wie wir [Firma] unterstützen können.\n\nHier können Sie direkt einen Termin buchen: [Terminlink]\n\nViele Grüße\n[Mein Name]', 14),
    row(A, true, 'Terminbestätigung', 'Unser Termin',
      'Hallo [Vorname],\n\nvielen Dank für die Terminbuchung. Ich freue mich auf unser Gespräch.\n\nViele Grüße\n[Mein Vorname]', 9),
    row(A, false, 'Nachfassen nach Angebot', 'Kurze Rückfrage zu unserem Angebot',
      'Hallo [Vorname],\n\nich wollte kurz nachhören, ob Sie unser Angebot schon ansehen konnten. Gibt es noch offene Fragen?\n\nViele Grüße\n[Mein Vorname]', 4),
    row(J, false, 'Kein Termin erschienen', 'Neuer Termin?',
      'Hallo [Vorname],\n\nleider haben wir uns heute verpasst. Hier können Sie einen neuen Termin wählen: [Terminlink]\n\nViele Grüße\n[Mein Vorname]', 2),
  ]
}

// ------------------------------------------------------------
// Transkripte (50_meeting_transkript.sql), alles erfunden
// ------------------------------------------------------------
// Ein Meeting hat schon ein eingefügtes Transkript, in Annas Postfach liegt eine Mail von Fireflies
// mit Link auf ein Meeting, die Mail von Gemini bekommt einen Link auf ihr Dokument. Was Fireflies
// und Google dazu liefern würden, steht in DEMO_FIREFLIES und DEMO_DOCS (liest nur demo.js).
export const DEMO_FIREFLIES_ID = 'DEMOFF0000NORDLICHT0001'
export const DEMO_DOC_ID = '1DemoGeminiAuentalNotizen0000000'
export const DEMO_FIREFLIES = {
  [DEMO_FIREFLIES_ID]: {
    title: 'Pilot-Abstimmung Nordlicht',
    duration: 34,
    participants: [A, 'petra.lindner@example.com', J],
    sentences: [
      ['Anna Berger', 4, 'Hallo Petra, schön, dass es heute klappt.'],
      ['Petra Lindner', 9, 'Hallo zusammen. Ich habe die Grundrisse der beiden Filialen dabei.'],
      ['Anna Berger', 17, 'Sehr gut. Wir würden mit der Filiale Hafenstraße anfangen.'],
      ['Jonas Keller', 41, 'Für die Montage brauchen wir einen Vormittag, am besten vor der Öffnung.'],
      ['Petra Lindner', 58, 'Das lässt sich einrichten. Die Haustechnik ist informiert.'],
      ['Petra Lindner', 66, 'Wie lange läuft der Pilot?'],
      ['Anna Berger', 72, 'Acht Wochen, danach schauen wir gemeinsam auf die Zahlen.'],
      ['Jonas Keller', 118, 'Ich schicke bis Freitag das angepasste Angebot.'],
      ['Petra Lindner', 131, 'Prima, dann stimme ich den Termin intern ab.'],
    ],
    overview: 'Start des Piloten in der Filiale Hafenstraße. Montage an einem Vormittag vor der Öffnung, Laufzeit acht Wochen mit gemeinsamer Auswertung.',
    actionItems: 'Jonas Keller: angepasstes Angebot bis Freitag schicken\nPetra Lindner: Montagetermin intern abstimmen',
  },
}
export const DEMO_DOCS = {
  [DEMO_DOC_ID]: {
    title: 'Pilotplanung Klinikverbund Auental, Notizen von Gemini',
    tabs: [
      ['Notizen', 'Zusammenfassung\nAnna Berger, Jonas Keller und das Team des Klinikverbunds planten den Pilot auf Station 3.'],
      [
        'Transkript',
        [
          '00:00:00',
          '',
          'Anna Berger: Guten Morgen zusammen, danke für die Zeit.',
          'Dr. Sabine Wolf: Guten Morgen. Wir haben Station 3 für den Pilot vorgesehen.',
          'Jonas Keller: Die Montagepunkte haben wir nach dem Grundriss geplant, sechs Sensoren pro Flur.',
          '',
          '00:05:00',
          '',
          'Dr. Sabine Wolf: Beim Datenschutz brauchen wir vor dem Start eine Freigabe.',
          'Anna Berger: Die Unterlagen schicke ich Ihnen diese Woche.',
          'Jonas Keller: Dann können wir Mitte Januar starten.',
        ].join('\n'),
      ],
    ],
  },
}

const FIREFLIES_MAIL_BODY = [
  'Hi Anna,',
  '',
  'your meeting recap is ready.',
  '',
  'Overview',
  'Start des Piloten in der Filiale Hafenstraße. Montage an einem Vormittag vor der Öffnung.',
  '',
  'Action Items',
  'Jonas Keller: angepasstes Angebot bis Freitag schicken',
  'Petra Lindner: Montagetermin intern abstimmen',
  '',
  `View full meeting <https://app.fireflies.ai/view/Pilot-Abstimmung-Nordlicht::${DEMO_FIREFLIES_ID}>`,
  '',
  'You are receiving this email because you use Fireflies.ai (Demo).',
].join('\n')

const MANUAL_TRANSCRIPT = [
  '[00:00:12] Anna Berger: Für die Fachmesse brauchen wir bis Ende des Monats das Budget.',
  '[00:00:31] Katrin Roth: Die Agentur schlägt einen offenen Stand mit Demo-Ecke vor, etwa 24 Quadratmeter.',
  '[00:01:05] Jonas Keller: Dann buche ich den Stand, sobald das Budget steht.',
  '[00:01:40] Katrin Roth: Den Standentwurf schicke ich nächste Woche.',
].join('\n')

// Auch für ältere Demo-Stände (demo.js ruft es beim Laden nach, wenn die Mail von Fireflies fehlt)
export function seedTranscripts(db) {
  const messe = db.meetings.find((m) => m.title === 'Planung Fachmesse')
  if (messe && !messe.transkript) {
    Object.assign(messe, { transkript: MANUAL_TRANSCRIPT, transkript_quelle: 'manuell', transkript_laenge: MANUAL_TRANSCRIPT.length, transkript_at: messe.held_at })
  }
  db.meetings.forEach((m) => {
    if (!('transkript_laenge' in m)) Object.assign(m, { transkript: null, transkript_quelle: null, transkript_at: null, transkript_laenge: 0 })
  })
  const gemini = db.emails.find((m) => m.provider_id === 'demo-gemini')
  if (gemini && !gemini.body.includes('docs.google.com')) {
    gemini.body = gemini.body.replace('Besprechungsnotizen öffnen', `Besprechungsnotizen öffnen <https://docs.google.com/document/d/${DEMO_DOC_ID}/edit?usp=meet_tnfm>`)
  }
  if (!db.emails.some((m) => m.provider_id === 'demo-fireflies')) {
    db.emails.push({
      id: uid(),
      message_id: '<demo-fireflies@example.com>',
      thread_id: 'tf1',
      mailbox: A,
      provider_id: 'demo-fireflies',
      direction: 'in',
      from_email: 'fred@fireflies.ai',
      from_name: 'Fireflies.ai Notetaker',
      to_emails: [A],
      cc_emails: [],
      subject: 'Your meeting recap - Pilot-Abstimmung Nordlicht',
      sent_at: daysAgo(0, 8, 40),
      body: FIREFLIES_MAIL_BODY,
      attachments: [],
      attachment_list: [],
      snippet: 'Overview Start des Piloten in der Filiale Hafenstraße. Montage an einem Vormittag vor der Öffnung.',
      labels: ['INBOX'],
      mailboxes: [A],
      created_at: daysAgo(0, 8, 41),
    })
  }
  if (!Array.isArray(db.fireflies_demo)) db.fireflies_demo = []
  if (!Array.isArray(db.postfach_rechte_demo)) db.postfach_rechte_demo = []
}

// ------------------------------------------------------------
// Termine mit Ergebnis (60_termin_kennzahlen.sql), alles erfunden
// ------------------------------------------------------------
// „Partnervertrieb“ bekommt die Spalten „Termin gelegt“, „Erschienen“, „Nicht erschienen“ nach
// „To-dos“. Dazu Termine an offenen Sales-Deals: einer erschienen, einer nicht erschienen, einer
// abgesagt (aus dem Kalender), einer vorbei ohne Ergebnis und einer geplant (aus dem Kalender).
export function seedTermine(db) {
  const project = db.projects.find((p) => p.name === 'Partnervertrieb')
  if (!project || db.stages.some((s) => s.termin_ergebnis)) return
  const own = db.stages.filter((s) => s.project_id === project.id).sort((a, b) => a.sort - b.sort)
  const todo = own.find((s) => s.kind === 'todo')
  const base = todo ? todo.sort : 0
  own.filter((s) => s.sort > base).forEach((s) => (s.sort += 3))
  const stage = {}
  ;[
    ['gelegt', 'Termin gelegt'],
    ['erschienen', 'Erschienen'],
    ['nicht_erschienen', 'Nicht erschienen'],
  ].forEach(([wert, name], i) => {
    const id = uid()
    stage[wert] = id
    db.stages.push({ id, project_id: project.id, name, kind: 'doing', sort: base + 1 + i, probability: null, termin_ergebnis: wert, created_at: daysAgo(20) })
  })
  db.stages.forEach((s) => {
    if (!('termin_ergebnis' in s)) s.termin_ergebnis = null
  })
  // Offene Deals in Sales-Pipelines, die aus „Partnervertrieb“ zuerst
  const salesIds = new Set(db.projects.filter((p) => p.bereich === 'sales' && !p.archived).map((p) => p.id))
  const doneStages = new Set(db.stages.filter((s) => s.kind === 'done').map((s) => s.id))
  // Angeheftete Deals bleiben, wo sie sind (ihre Verweise prüft der Test b68)
  const pinned = new Set((db.deal_angeheftet || []).map((x) => x.card_id))
  const open = db.cards
    .filter((c) => salesIds.has(c.project_id) && !c.archived && !doneStages.has(c.stage_id) && !pinned.has(c.id))
    .sort((a, b) => (b.project_id === project.id) - (a.project_id === project.id))
  const today = todayStr()
  const plan = [
    { inDays: -6, time: '10:00', ergebnis: 'erschienen', von: A, spalte: 'erschienen', titel: 'Erstgespräch' },
    { inDays: -3, time: '14:30', ergebnis: 'nicht_erschienen', von: J, spalte: 'nicht_erschienen', titel: 'Erstgespräch' },
    { inDays: -2, time: '09:00', ergebnis: 'abgesagt', von: null, uid: 'demo-termin-1@example.com', titel: '30 Minuten Kennenlernen' },
    { inDays: -1, time: '11:00', ergebnis: null, spalte: 'gelegt', titel: 'Demo vor Ort' },
    { inDays: 2, time: '15:00', ergebnis: null, uid: 'demo-termin-2@example.com', spalte: 'gelegt', titel: '30 Minuten Kennenlernen' },
  ]
  plan.forEach((x, i) => {
    const card = open[i]
    if (!card) return
    const at = daysAgo(Math.max(1, -x.inDays))
    const decided = x.ergebnis ? addDays(today, x.inDays) + 'T17:00:00.000Z' : null
    db.aktivitaeten.push({
      id: uid(),
      owner: x.uid ? null : A,
      card_id: card.id,
      person_id: null,
      org_id: null,
      art: 'termin',
      titel: x.titel,
      faellig: addDays(today, x.inDays),
      uhrzeit: x.time,
      zustaendig: null,
      bereich: 'sales',
      erledigt_at: decided,
      erledigt_von: x.ergebnis ? x.von : null,
      ergebnis: x.ergebnis,
      ergebnis_at: decided,
      ergebnis_von: x.ergebnis ? x.von : null,
      termin_uid: x.uid || null,
      termin_weg_at: x.ergebnis === 'abgesagt' ? decided : null,
      created_by: x.uid ? null : A,
      created_at: at,
      updated_at: decided || at,
    })
    if (x.spalte && card.project_id === project.id) card.stage_id = stage[x.spalte]
  })
}

// Anrufe mit Ergebnis (61_anruf_ergebnis.sql) an offenen Deals in Sales-Pipelines: erledigte mit
// „Erreicht“, „Nicht erreicht“, „Mailbox“, einer nur abgehakt, einer heute noch offen.
export function seedAnrufe(db) {
  if ((db.aktivitaeten || []).some((a) => a.art === 'anruf' && a.ergebnis)) return
  const salesIds = new Set(db.projects.filter((p) => p.bereich === 'sales' && !p.archived).map((p) => p.id))
  const doneStages = new Set(db.stages.filter((s) => s.kind === 'done').map((s) => s.id))
  const open = db.cards.filter((c) => salesIds.has(c.project_id) && !c.archived && !doneStages.has(c.stage_id))
  if (!open.length) return
  const today = todayStr()
  const plan = [
    { inDays: -6, ergebnis: 'erreicht', von: A, titel: 'Erstkontakt' },
    { inDays: -5, ergebnis: 'mailbox', von: J, titel: 'Nachfassen' },
    { inDays: -4, ergebnis: 'nicht_erreicht', von: A, titel: 'Nachfassen' },
    { inDays: -3, ergebnis: 'erreicht', von: J, titel: 'Angebot besprechen' },
    { inDays: -2, ergebnis: null, done: true, von: A, titel: 'Rückruf' },
    { inDays: -1, ergebnis: 'mailbox', von: A, titel: 'Termin vereinbaren' },
    { inDays: 0, ergebnis: null, von: null, titel: 'Nachfassen' },
  ]
  plan.forEach((x, i) => {
    const card = open[(i + 5) % open.length]
    const at = daysAgo(Math.max(1, -x.inDays + 1))
    const decided = x.ergebnis || x.done ? addDays(today, x.inDays) + 'T15:00:00.000Z' : null
    db.aktivitaeten.push({
      id: uid(),
      owner: A,
      card_id: card.id,
      person_id: null,
      org_id: null,
      art: 'anruf',
      titel: x.titel,
      faellig: addDays(today, x.inDays),
      uhrzeit: null,
      zustaendig: null,
      bereich: 'sales',
      erledigt_at: decided,
      erledigt_von: decided ? x.von : null,
      ergebnis: x.ergebnis,
      ergebnis_at: x.ergebnis ? decided : null,
      ergebnis_von: x.ergebnis ? x.von : null,
      termin_uid: null,
      termin_weg_at: null,
      created_by: A,
      created_at: at,
      updated_at: decided || at,
    })
  })
}

// Termine bearbeiten (62_termin_bearbeiten.sql): eine Einladung von außen in Annas Kalender (nur
// zusagen, absagen, vielleicht) und eine Serie „Wochenstart Vertrieb“ an den nächsten Montagen
// (ändern einzeln oder ganz). Alles erfunden.
export function seedKalender(db) {
  if ((db.events || []).some((e) => e.event_id === 'einladung-demo' || String(e.event_id).startsWith('wochenstart_'))) return
  const cal = db.events.find((e) => e.calendar_id === A) || { calendar_name: 'Anna Berger', calendar_color: '#37BA98' }
  const guest = (db.persons.find((p) => (p.emails || []).some((m) => m.endsWith('@example.com'))) || { emails: ['kontakt@example.com'] }).emails[0]
  const at = (days, hour, minute = 0) => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    d.setHours(hour, minute, 0, 0)
    return d
  }
  const row = (extra) => ({
    id: uid(), calendar_id: A, calendar_name: cal.calendar_name, calendar_color: cal.calendar_color, ical_uid: null,
    location: null, meet_url: null, html_link: 'https://calendar.google.com/calendar/', description: null,
    status: 'confirmed', updated_at: new Date().toISOString(), ...extra,
  })
  const s = at(2, 15)
  db.events.push(row({
    event_id: 'einladung-demo', title: 'Einladung: Abstimmung Pilotflächen', start_at: s.toISOString(),
    end_at: new Date(s.getTime() + 45 * 60000).toISOString(), all_day: false, organizer: guest, attendees: [guest, A],
    details: { gaeste: [{ email: guest, name: null, status: 'accepted', organisator: true, optional: false }, { email: A, name: null, status: 'needsAction', organisator: false, optional: false }], serie: false },
  }))
  const monday = at(0, 8, 30)
  monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7))
  for (let i = 0; i < 8; i++) {
    const d = new Date(monday)
    d.setDate(d.getDate() + i * 7)
    db.events.push(row({
      event_id: 'wochenstart_' + i, title: 'Wochenstart Vertrieb', start_at: d.toISOString(),
      end_at: new Date(d.getTime() + 30 * 60000).toISOString(), all_day: false, organizer: A, attendees: [A, J],
      details: { gaeste: [{ email: A, name: null, status: 'accepted', organisator: true, optional: false }, { email: J, name: null, status: 'needsAction', organisator: false, optional: false }], serie: true },
    }))
  }
}

// CloudTalk (64_cloudtalk.sql): zwei gemeldete Anrufe an Kontakten (ein erreichter mit Tags,
// Notiz und Zusammenfassung, ein verpasster als offener Rückruf) und zwei Anrufe ohne Kontakt.
// Nummern und Inhalte sind erfunden (Nummern aus dem Bereich, den es nicht gibt: 030 99…).
export function seedCloudTalk(db) {
  db.anrufe_ohne_kontakt = db.anrufe_ohne_kontakt || []
  if ((db.aktivitaeten || []).some((a) => String(a.external_id || '').startsWith('cloudtalk:demo'))) return
  const withPhone = db.persons.filter((p) => (p.phones || []).some((x) => phoneE164(x)))
  const iso = (days, hour, minute = 0) => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    d.setHours(hour, minute, 0, 0)
    // Nie in der Zukunft: früh am Morgen läge „heute 9:42“ noch vor uns, dann schlösse ein neuer
    // Anruf den verpassten nicht (closeCallbacks() nimmt nur frühere), wie in echt auch
    return new Date(Math.min(d.getTime(), Date.now() - 30 * 60000)).toISOString()
  }
  const plus = (at, s) => new Date(Date.parse(at) + s * 1000).toISOString()
  const calls = [
    {
      person: withPhone[0],
      agent: A,
      anruf: {
        quelle: 'cloudtalk', call_id: 'demo-1', richtung: 'aus', start: iso(1, 11, 5), dauer_s: 312, gespraech_s: 296, warte_s: 16, aufnahme: true,
        tags: ['Interesse', 'Rückruf vereinbart'], notizen: ['Will das Angebot bis Freitag.'],
        zusammenfassung: 'Kurzes Gespräch zum Angebot. Der Kontakt möchte die Unterlagen bis Freitag und einen zweiten Termin mit der Geschäftsführung.',
        agent_name: 'Anna Berger',
      },
    },
    {
      person: withPhone[1],
      agent: null,
      anruf: { quelle: 'cloudtalk', call_id: 'demo-2', richtung: 'ein', start: iso(0, 9, 42), dauer_s: 24, gespraech_s: 0, warte_s: 24, verpasst: true },
    },
  ]
  calls.forEach((c) => {
    if (!c.person) return
    const anruf = { ...c.anruf, nummer: phoneE164(c.person.phones.find((x) => phoneE164(x))), ende: plus(c.anruf.start, c.anruf.dauer_s) }
    const row = callActivityRow(db, anruf, c.person.id, c.agent)
    // Verpasst ohne Person bei CloudTalk: zuständig wird wie in 64 die Betreuung, im Demo Anna
    if (!row.zustaendig) row.zustaendig = A
    db.aktivitaeten.push(row)
  })
  const unknown = [
    { nummer: '+493099112233', richtung: 'ein', start: iso(0, 8, 15), dauer_s: 31, gespraech_s: 0, verpasst: true, agent: A },
    { nummer: '+4917699887766', richtung: 'aus', start: iso(2, 16, 20), dauer_s: 184, gespraech_s: 170, agent: A, tags: ['Erstkontakt'] },
    { nummer: '+493099445566', richtung: 'ein', start: iso(1, 14, 2), dauer_s: 75, gespraech_s: 60, agent: J },
  ]
  unknown.forEach((u, i) => {
    const anruf = { quelle: 'cloudtalk', call_id: 'demo-u' + i, ...u, ende: plus(u.start, u.dauer_s), verpasst: u.verpasst ?? false }
    db.anrufe_ohne_kontakt.push({
      id: uid(), call_id: anruf.call_id, nummer: u.nummer, richtung: u.richtung, start_at: u.start, agent: u.agent, anruf,
      status: 'offen', aktivitaet_id: null, erledigt_von: null, erledigt_at: null, created_at: u.start, updated_at: u.start,
    })
  })
}

// Kosten pro Lead (67_werbekosten.sql), alles erfunden: drei Kampagnen bei Meta mit Ausgaben je Tag,
// eine Pipeline „Leads Landingpage“ mit Leads, Kampagne je Lead (mit und ohne Kampagnen-ID, einer
// mit einer Kampagne, die es bei Meta nicht gibt), Termine mit Ergebnis und ein gewonnener Deal.
export const DEMO_CAMPAIGNS = [
  { id: '23850000000000101', name: 'beQ Leads Herbst', base: 1400, leadsEvery: 4 },
  { id: '23850000000000102', name: 'beQ Leads Dezember', base: 2300, leadsEvery: 3 },
  { id: '23850000000000103', name: 'beQ Retargeting', base: 650, leadsEvery: 9 },
]

// Ausgaben je Kampagne und Tag für die letzten „days“ Tage (fest gerechnet, damit Tests gleich bleiben)
export function demoAdCostRows(days, today = todayStr()) {
  const rows = []
  for (let i = 0; i < days; i++) {
    const datum = addDays(today, -i)
    DEMO_CAMPAIGNS.forEach((c, k) => {
      // „Herbst“ lief bis vor 20 Tagen, „Dezember“ seit 25 Tagen
      if ((k === 0 && i < 20) || (k === 1 && i > 25)) return
      const cents = c.base + ((i * 37 + k * 53) % 700)
      rows.push({
        datum, kampagne_id: c.id, kampagne: c.name, ausgaben: cents / 100,
        impressionen: 800 + ((i * 91 + k * 17) % 900), klicks: 10 + ((i * 7 + k) % 25),
        leads_meta: i % c.leadsEvery === 0 ? 1 : 0, waehrung: 'EUR', quelle: 'meta', abgerufen_at: new Date().toISOString(),
      })
    })
  }
  return rows
}

// Meta-Werbekampagnen je Anzeige (68_meta_anzeigen.sql), erfunden: je Kampagne zwei Anzeigengruppen mit
// je zwei Anzeigen. Ausgaben, Impressionen und Klicks teilen die Zeilen von demoAdCostRows() nach festen
// Anteilen (Summe gleich der Kampagne), Leads laut Meta nach einem festen Muster: Anzeige 1 läuft gut,
// Anzeige 2 im Schnitt, Anzeige 3 teuer, Anzeige 4 bringt keinen Lead.
export const DEMO_AD_SETS = [
  { key: 'g1', name: 'Entscheider Handel', ads: [{ key: 'a1', name: 'Video 15 s Standort', share: 0.3 }, { key: 'a2', name: 'Karussell Netzwerk', share: 0.3 }] },
  { key: 'g2', name: 'Immobilien und Pflege', ads: [{ key: 'a3', name: 'Bild Team', share: 0.22 }, { key: 'a4', name: 'Bild Zitat', share: 0.18 }] },
]
const DEMO_LEAD_PATTERN = ['a1', 'a2', 'a1', 'a3', 'a1', 'a2', 'a1']
export const demoAdId = (campaignId, key) => campaignId + '-' + key

export function demoAdRows(campaignRows) {
  const out = []
  const byCampaign = new Map()
  for (const r of campaignRows) {
    if (!byCampaign.has(r.kampagne_id)) byCampaign.set(r.kampagne_id, 0)
    const n = byCampaign.get(r.kampagne_id)
    byCampaign.set(r.kampagne_id, n + 1)
    const cents = Math.round(r.ausgaben * 100)
    const ads = DEMO_AD_SETS.flatMap((g) => g.ads.map((a) => ({ g, a })))
    let restCents = cents, restImp = r.impressionen, restClicks = r.klicks
    ads.forEach(({ g, a }, k) => {
      const last = k === ads.length - 1
      const c = last ? restCents : Math.round(cents * a.share)
      const imp = last ? restImp : Math.round(r.impressionen * a.share)
      const cl = last ? restClicks : Math.round(r.klicks * a.share)
      restCents -= c
      restImp -= imp
      restClicks -= cl
      out.push({
        datum: r.datum, anzeige_id: demoAdId(r.kampagne_id, a.key), anzeige: a.name,
        anzeigengruppe_id: demoAdId(r.kampagne_id, g.key), anzeigengruppe: g.name,
        kampagne_id: r.kampagne_id, kampagne: r.kampagne, ausgaben: c / 100, impressionen: imp, klicks: cl,
        leads_meta: r.leads_meta && DEMO_LEAD_PATTERN[n % DEMO_LEAD_PATTERN.length] === a.key ? r.leads_meta : 0,
        waehrung: r.waehrung, abgerufen_at: r.abgerufen_at,
      })
    })
  }
  return out
}

// Für ältere Demo-Stände mit Werbekosten, aber ohne Anzeigen: Anzeigen dazu, Leads mit Kampagnen-ID
// bekommen ihre Anzeige (wie mit utm_content={{ad.id}} von der Landingpage)
export function seedAnzeigen(db) {
  db.werbekosten_anzeigen = demoAdRows(db.werbekosten || [])
  let k = 0
  for (const q of db.lead_quellen || []) {
    if (!q.kampagne_id) continue
    q.anzeige_id = demoAdId(q.kampagne_id, DEMO_LEAD_PATTERN[k++ % DEMO_LEAD_PATTERN.length])
  }
}

export function seedWerbekosten(db) {
  db.werbekosten = demoAdCostRows(60)
  db.lead_quellen = db.lead_quellen || []
  db.meta_abruf = { zuletzt_at: daysAgo(0, 3, 23), ok: true, fehler: null, von: addDays(todayStr(), -6), bis: todayStr(), zeilen: 14 }
  if (db.projects.some((p) => p.name === 'Leads Landingpage')) return
  const created = daysAgo(50)
  const pid = uid()
  db.projects.push({ id: pid, name: 'Leads Landingpage', color: '#27836B', bereich: 'sales', sort: 30, archived: false, created_at: created, updated_at: created })
  const stage = {}
  SETTINGS.defaultStages.forEach((st, j) => {
    const sid = uid()
    stage[st.kind] = sid
    db.stages.push({ id: sid, project_id: pid, name: st.name, kind: st.kind, sort: j + 1, probability: null, termin_ergebnis: null, created_at: created })
  })
  const [herbst, dezember, retarget] = DEMO_CAMPAIGNS
  // [Name, Firma, vor Tagen, Kampagne, mit ID, Termin-Ergebnis („offen“ = geplant), gewonnen]
  const leads = [
    ['Lea Vogt', 'Vogt Immobilien', 44, herbst, true, 'erschienen', true],
    ['Tim Brandt', 'Brandt Handel', 38, herbst, true, 'nicht_erschienen'],
    ['Sara Lindner', 'Lindner Praxis', 33, herbst, true],
    ['Paul Arnold', 'Arnold Bau', 27, herbst, false, 'erschienen'],
    ['Nina Roth', 'Roth Wohnen', 22, dezember, true, 'erschienen'],
    ['Jan Hofmann', 'Hofmann Retail', 18, dezember, true],
    ['Eva Krüger', 'Krüger Pflege', 14, dezember, true, 'abgesagt'],
    ['Max Weber', 'Weber Logistik', 11, dezember, false],
    ['Lena Schulz', 'Schulz Hausverwaltung', 8, dezember, true, 'offen'],
    ['Ole Becker', 'Becker Märkte', 5, retarget, true, 'offen'],
    ['Ida Fuchs', 'Fuchs Apotheken', 3, dezember, true],
    ['Ben Koch', 'Koch Gastro', 1, { name: 'Test Landingpage' }, false],
  ]
  const today = todayStr()
  const jv1 = db.products.find((p) => p.name === 'Joint-Venture-Paket 1')
  leads.forEach(([name, firma, ago, camp, withId, termin, won], i) => {
    const at = daysAgo(ago, 9 + (i % 8), 15)
    const cid = uid()
    const leadId = 'demo-' + (i + 1)
    db.cards.push({
      id: cid, project_id: pid, stage_id: won ? stage.done : termin === 'erschienen' ? stage.doing : stage.todo,
      title: `Lead: ${name}, ${firma}`, description: `Lead von der Landingpage (Kampagne „${camp.name}“).\nKennung: ${leadId}`,
      priority: null, due_date: null, assignee: A, mitzustaendig: [], labels: ['Interessent'], person_id: null, org_id: null, meeting_id: null,
      archived: false, external_id: 'lead:' + leadId, created_by: null, vergeben_von: null, nur_admins: false,
      created_at: at, updated_at: at, stage_changed_at: at,
    })
    db.lead_quellen.push({ card_id: cid, lead_id: leadId, kampagne: camp.name, kampagne_id: withId ? camp.id : null, eingang_at: at })
    if (termin) {
      const day = termin === 'offen' ? addDays(today, 2 + (i % 3)) : addDays(today, -Math.max(1, ago - 4))
      const decided = termin === 'offen' ? null : day + 'T17:00:00.000Z'
      db.aktivitaeten.push({
        id: uid(), owner: A, card_id: cid, person_id: null, org_id: null, art: 'termin', titel: 'Kennenlernen (Landingpage)',
        faellig: day, uhrzeit: '10:00', zustaendig: A, bereich: 'sales', erledigt_at: decided, erledigt_von: decided ? A : null,
        ergebnis: termin === 'offen' ? null : termin, ergebnis_at: decided, ergebnis_von: decided ? A : null,
        termin_uid: null, termin_weg_at: termin === 'abgesagt' ? decided : null, created_by: A, created_at: at, updated_at: at,
      })
    }
    if (won && jv1) {
      const deal = {
        id: uid(), card_id: cid, owner: A, status: 'gewonnen', value_cents: 0, probability: null, expected_close: null,
        closed_at: addDays(today, -30), lost_reason: null, external_id: null, created_by: A, created_at: at, updated_at: at,
      }
      db.deals.push(deal)
      db.deal_items.push({ id: uid(), deal_id: deal.id, product_id: jv1.id, name: jv1.name, quantity: 1, unit_price_cents: jv1.price_cents, discount_percent: 0, places: jv1.places, bonus_places: jv1.bonus_places, sort: 1, created_at: at })
      recalcDeal(db, deal.id)
    }
  })
}

// Zeiterfassung (71_zeiten.sql), alles erfunden: drei Entwickler-Deals in „Intern Jonas“ mit
// Zeiten von Jonas aus den letzten zwei Wochen, dazu eine Zeit von Anna
export function seedZeiten(db) {
  db.zeiten = db.zeiten || []
  const board = db.projects.find((p) => p.name === 'Intern Jonas' && !p.archived)
  if (!board) return
  const stage = (kind) => (db.stages.find((s) => s.project_id === board.id && s.kind === kind) || {}).id
  const created = daysAgo(20)
  const deals = [
    ['Anmeldung mit Google überarbeiten', 'doing'],
    ['Export der Sales-Zahlen', 'todo'],
    ['Fehler beim Mail-Abgleich beheben', 'done'],
  ].map(([title, kind]) => {
    const card = {
      id: uid(), project_id: board.id, stage_id: stage(kind), title, description: null, person_id: null, org_id: null,
      assignee: J, mitzustaendig: [], priority: kind === 'doing' ? 'hoch' : null, due_date: null, labels: [], archived: false,
      created_by: J, created_at: created, updated_at: created, stage_changed_at: created,
    }
    db.cards.push(card)
    return card
  })
  const entry = (card, person, day, hour, minutes, notiz, quelle = 'manuell') => {
    const start = new Date(daysAgo(day, hour, 0))
    const end = new Date(start.getTime() + minutes * 60000)
    db.zeiten.push({
      id: uid(), card_id: card.id, person, start_at: start.toISOString(), ende_at: end.toISOString(), minuten: minutes,
      notiz, quelle, created_at: end.toISOString(), updated_at: end.toISOString(),
    })
  }
  const [login, exp, bug] = deals
  entry(bug, J, 12, 9, 150, 'Ursache gesucht')
  entry(bug, J, 11, 13, 95, 'Korrektur und Test')
  entry(login, J, 8, 9, 210, 'Neuer Ablauf entworfen')
  entry(login, J, 7, 10, 180, null, 'timer')
  entry(exp, J, 6, 14, 60, 'Felder abgestimmt')
  entry(login, J, 4, 9, 240, 'Umsetzung', 'timer')
  entry(login, J, 3, 9, 135, 'Tests')
  entry(exp, J, 1, 11, 120, 'Erster Entwurf', 'timer')
  entry(login, A, 2, 16, 30, 'Abnahme')
}

// Angebote (80_angebote_vorbereitung.sql, 81_angebote.sql): Kürzel, Kurznamen, Freigabe für Aktien
// und ein versendetes Angebot mit PDF am Deal „Angebot Pilotinstallation an Nordlicht schicken“
export function seedAngebote(db) {
  db.angebote = db.angebote || []
  const kuerzel = { [A]: 'AB', [J]: 'JK', [M]: 'MH' }
  for (const t of db.team_members) if (kuerzel[t.email] && !t.kuerzel) t.kuerzel = kuerzel[t.email]
  const names = { Netzwerkplatz: 'netzwerkplatz', 'Joint-Venture-Paket 1': 'jvp_paket_1', 'Joint-Venture-Paket 2': 'jvp_paket_2', 'Joint-Venture-Paket 3': 'jvp_paket_3', Partizipationsscheine: 'partizipationsscheine', 'A-Aktien': 'aktien_a' }
  for (const p of db.products) if (names[p.name] && !p.kurzname) p.kurzname = names[p.name]
  for (const c of db.produkt_kategorien || []) {
    if (c.id === 'jvp') Object.assign(c, { nur_unternehmer: false, hinweis: 'Höchstens 100.000 EUR je Deal. Kann jedem angeboten werden.' })
    if (c.id === 'aktien' && !(c.freigabe_durch || []).length) c.freigabe_durch = [A]
  }
  for (const i of db.deal_items) if (i.listenpreis_cents === undefined) i.listenpreis_cents = (db.products.find((p) => p.id === i.product_id) || {}).price_cents ?? i.unit_price_cents
  const card = db.cards.find((c) => c.title === 'Angebot Pilotinstallation an Nordlicht schicken')
  const p2 = db.products.find((p) => p.kurzname === 'jvp_paket_2')
  if (!card || !p2 || db.angebote.some((a) => a.card_id === card.id)) return
  const year = new Date().getFullYear()
  const sent = daysAgo(3, 10, 15)
  const path = `karten/${card.id}/${new Date(sent).getTime()}-Angebot-${year}-0012-AB.pdf`
  db.files.push({ card_id: card.id, path, size: 184320, created_at: sent })
  const person = card.person_id ? db.persons.find((x) => x.id === card.person_id) : null
  const offer = {
    id: uid(), card_id: card.id, nummer: `${year}-0012-AB`, jahr: year, laufnummer: 12, version: 1, ersetzt: null, status: 'versendet', owner: A,
    person_id: card.person_id || null, empfaenger_email: person && person.emails && person.emails[0] ? person.emails[0] : null,
    gueltig_bis: addDays(todayStr(), 11), betrag_cents: p2.price_cents,
    positionen: [{ produkt: 'jvp_paket_2', name: p2.name, kategorie: 'jvp', einheit: 'paket', menge: 1, einzelpreis_cents: p2.price_cents, listenpreis_cents: p2.price_cents, rabatt_prozent: 0, bonus: 0, betrag_cents: p2.price_cents }],
    kategorien: ['jvp'], mail_betreff: `Ihr Angebot ${year}-0012-AB`, mail_id: null, gmail_link: null, datei_pfad: path, datei_name: `Angebot-${year}-0012-AB.pdf`,
    notiz: null, freigegeben_von: A, freigegeben_at: sent, versendet_at: sent, entschieden_at: null, created_at: daysAgo(3, 10, 0), updated_at: sent,
  }
  db.angebote.push(offer)
  db.card_events.push(
    { id: uid(), card_id: card.id, at: offer.created_at, actor: A, kind: 'angebot', detail: JSON.stringify({ angebot_id: offer.id, nummer: offer.nummer, version: 1, status: 'entwurf', betrag_cents: offer.betrag_cents, neu: true }) },
    { id: uid(), card_id: card.id, at: sent, actor: A, kind: 'angebot', detail: JSON.stringify({ angebot_id: offer.id, nummer: offer.nummer, version: 1, status: 'versendet', betrag_cents: offer.betrag_cents, neu: false }) }
  )
}

// Sonderkonditionen (83_sonderkonditionen.sql): Anna legt sie fest und gibt frei (wie Gerhard, Roman,
// Sebastian). Jonas hat am Deal „Angebot Pilotinstallation an Nordlicht schicken“ einen Sonderpreis
// vorgeschlagen, das Angebot wartet als Entwurf auf die Freigabe.
export function seedSonderkonditionen(db) {
  const anna = db.team_members.find((t) => t.email === A)
  if (anna) anna.sonderkonditionen = true
  for (const c of db.produkt_kategorien || []) if (c.id === 'aktien' && !(c.freigabe_durch || []).includes(A)) c.freigabe_durch = [...(c.freigabe_durch || []), A]
  for (const a of db.angebote || []) if (a.sonderkondition === undefined) a.sonderkondition = false
  const card = db.cards.find((c) => c.title === 'Rahmenvertrag mit Netzwerk Technik Brandt prüfen')
  const p2 = db.products.find((p) => p.kurzname === 'jvp_paket_2')
  if (!card || !p2 || db.angebote.some((a) => a.sonderkondition)) return
  const year = new Date().getFullYear()
  const lauf = Math.max(12, ...db.angebote.filter((a) => a.jahr === year).map((a) => a.laufnummer)) + 1
  const nummer = `${year}-${String(lauf).padStart(4, '0')}-JK`
  const at = daysAgo(0, 9, 30)
  const preis = p2.price_cents - 80000
  const person = card.person_id ? db.persons.find((x) => x.id === card.person_id) : null
  const offer = {
    id: uid(), card_id: card.id, nummer, jahr: year, laufnummer: lauf, version: 1, ersetzt: null, status: 'entwurf', owner: J,
    person_id: card.person_id || null, empfaenger_email: person && person.emails && person.emails[0] ? person.emails[0] : null,
    gueltig_bis: addDays(todayStr(), 14), betrag_cents: preis,
    positionen: [{ produkt: 'jvp_paket_2', name: p2.name, kategorie: 'jvp', einheit: 'paket', menge: 1, einzelpreis_cents: preis, listenpreis_cents: p2.price_cents, rabatt_prozent: 0, bonus: 0, betrag_cents: preis }],
    kategorien: ['jvp'], sonderkondition: true, mail_betreff: null, mail_id: null, gmail_link: null, datei_pfad: null, datei_name: null,
    notiz: 'Sonderpreis wegen zweitem Standort vorgeschlagen', freigegeben_von: null, freigegeben_at: null, versendet_at: null, entschieden_at: null, created_at: at, updated_at: at,
  }
  db.angebote.push(offer)
  db.card_events.push({ id: uid(), card_id: card.id, at, actor: J, kind: 'angebot', detail: JSON.stringify({ angebot_id: offer.id, nummer, version: 1, status: 'entwurf', betrag_cents: preis, neu: true }) })
}

// Gelesen und ungelesen (87_mail_gelesen.sql): eingegangene Mails der letzten drei Tage sind
// ungelesen, wie sie bei Gmail ankämen
export function seedUngelesen(db) {
  const since = Date.now() - 3 * 86400000
  for (const m of db.emails || []) {
    m.ungelesen = m.direction !== 'out' && new Date(m.sent_at).getTime() > since ? [...new Set([m.mailbox, ...(m.mailboxes || [])])] : []
  }
}

// Mit zuständig im Tätigkeitsbericht (Wunsch vom 17.12.2026): Anna ist bei allen Deals von Jonas in
// „Intern Jonas“ weitere zuständige Person, mit jedem Stand einmal (überfällig, ohne Bewegung, in
// Bewegung, erledigt). Alles erfunden.
export function seedMitZustaendig(db) {
  const board = db.projects.find((p) => p.name === 'Intern Jonas' && !p.archived)
  if (!board) return
  const stage = (kind) => (db.stages.find((s) => s.project_id === board.id && s.kind === kind) || {}).id
  const today = todayStr()
  const card = (title, kind, created, changed, updated) => {
    const c = {
      id: uid(), project_id: board.id, stage_id: stage(kind), title, description: null, person_id: null, org_id: null,
      assignee: J, mitzustaendig: [], priority: null, due_date: null, labels: [], archived: false,
      created_by: J, created_at: created, updated_at: updated || changed, stage_changed_at: changed,
    }
    db.cards.push(c)
    return c
  }
  const act = (c, art, titel, inDays, doneAgo = null) =>
    db.aktivitaeten.push({
      id: uid(), owner: J, card_id: c.id, person_id: null, org_id: null, art, titel, faellig: addDays(today, inDays), uhrzeit: null,
      zustaendig: J, erledigt_at: doneAgo === null ? null : daysAgo(doneAgo, 15), erledigt_von: doneAgo === null ? null : J,
      created_by: J, created_at: daysAgo(Math.max(doneAgo || 0, 9), 9), updated_at: daysAgo(Math.max(doneAgo || 0, 9), 9),
    })
  const rights = card('Zugriffsrechte für Gäste prüfen', 'todo', daysAgo(30), daysAgo(30), daysAgo(9))
  act(rights, 'aufgabe', 'Liste der geteilten Deals durchgehen', -6)
  act(rights, 'wiedervorlage', 'Ergebnis mit Anna besprechen', -2)
  card('Handbuch für Installationspartner aktualisieren', 'later', daysAgo(60), daysAgo(45), daysAgo(40))
  const backup = card('Rücksicherung der Daten testen', 'done', daysAgo(25), daysAgo(1, 16), daysAgo(1, 16))
  act(backup, 'aufgabe', 'Testlauf mit Sicherung vom Vortag', -1, 1)
  const exp = db.cards.find((c) => c.project_id === board.id && c.title === 'Export der Sales-Zahlen')
  if (exp) act(exp, 'wiedervorlage', 'Spalten mit dem Vertrieb abstimmen', -3)
  const login = db.cards.find((c) => c.project_id === board.id && c.title === 'Anmeldung mit Google überarbeiten')
  if (login) act(login, 'termin', 'Abnahme mit Anna', 2)
  for (const c of db.cards) {
    if (c.project_id !== board.id || c.archived || c.assignee !== J) continue
    c.mitzustaendig = [...new Set([...(c.mitzustaendig || []), A])]
  }
}

// Tätigkeitsbericht (Wunsch vom 30.12.2026): Aktivitäten über das gemeinsame Konto backoffice@example.com
// zählen bei Anna (SETTINGS.reportAlso). Zwei erledigte To-dos und ein geplanter Anruf.
export function seedBackoffice(db) {
  const B = 'backoffice@example.com'
  const card = db.cards.find((c) => !c.archived && c.assignee === A) || db.cards[0]
  if (!card) return
  const today = todayStr()
  const row = (art, titel, inDays, doneAgo) =>
    db.aktivitaeten.push({
      id: uid(), owner: B, card_id: card.id, person_id: null, org_id: null, art, titel, faellig: addDays(today, inDays), uhrzeit: null,
      zustaendig: A, erledigt_at: doneAgo === null ? null : daysAgo(doneAgo, 11), erledigt_von: doneAgo === null ? null : B,
      created_by: B, created_at: daysAgo(4, 9), updated_at: daysAgo(4, 9),
    })
  row('aufgabe', 'Unterlagen an den Partner geschickt', -2, 2)
  row('aufgabe', 'Vertragsentwurf abgelegt', -1, 1)
  row('anruf', 'Rückruf zur Rechnung', 3, null)
  // Aktivität von Jonas, von Anna abgehakt (steht in beiden Berichten, bei Jonas mit „erledigt von Anna“)
  const jcard = db.cards.find((c) => !c.archived && c.assignee === J)
  if (jcard) {
    db.aktivitaeten.push({
      id: uid(), owner: J, card_id: jcard.id, person_id: null, org_id: null, art: 'aufgabe', titel: 'Angebot nachfassen', faellig: addDays(today, -1), uhrzeit: null,
      zustaendig: J, erledigt_at: daysAgo(1, 15), erledigt_von: A, created_by: J, created_at: daysAgo(3, 10), updated_at: daysAgo(1, 15),
    })
  }
}

// Website-Zahlen (92_website.sql): erfundene Tage für Wix, Search Console und Suchbegriffe bis gestern.
// Messlücke und Umstellung wie im echten Sheet (01.12. bis 22.12.2026 ohne Besuche, ab 23.12.2026 weniger).
export function seedWebsite(db, today = todayStr()) {
  const wave = (d, k) => {
    let h = 0
    for (const c of d + k) h = (h * 31 + c.charCodeAt(0)) % 1000
    return h / 1000
  }
  const end = addDays(today, -1)
  const wix = []
  const tage = []
  const such = []
  const terms = ['beq hub', 'wlan sensing', 'netzwerkplatz', 'smart building sensor', 'präsenzerkennung wlan', 'beq erfahrungen', 'gebäude sensorik', 'mqube']
  const pages = ['https://www.example.com/', 'https://www.example.com/technik', 'https://www.example.com/partner', 'https://www.example.com/kontakt']
  for (let i = 119; i >= 0; i--) {
    const d = addDays(end, -i)
    const weekend = [0, 6].includes(new Date(d + 'T12:00:00').getDay())
    const gap = d >= '2026-12-01' && d <= '2026-12-22'
    const factor = d >= '2026-12-23' ? 0.45 : 1
    const visits = Math.round((weekend ? 20 : 36) * factor * (0.7 + wave(d, 'v') * 0.6))
    wix.push({
      datum: d,
      besuche: gap ? null : visits,
      besucher: gap ? null : Math.round(visits * 0.88),
      formulare: wave(d, 'f') > 0.82 ? 1 : 0,
      kontaktklicks: wave(d, 'k') > 0.7 ? 1 + Math.round(wave(d, 'k2')) : 0,
    })
    if (i < 90) {
      const imp = Math.round(140 + wave(d, 'i') * 120 + (90 - i))
      const clicks = Math.round(imp * (0.02 + wave(d, 'c') * 0.03))
      tage.push({ datum: d, klicks: clicks, impressionen: imp, ctr: imp ? clicks / imp : 0, position: Math.round((6 + wave(d, 'p') * 8) * 10) / 10 })
      terms.forEach((term, j) => {
        const ti = Math.round((imp / (j + 2)) * (0.4 + wave(d, term) * 0.5))
        if (ti < 3) return
        const tc = Math.round(ti * (0.04 - j * 0.004) * (0.5 + wave(d, term + 'c')))
        such.push({ datum: d, seite: pages[j % pages.length], suchbegriff: term, klicks: Math.max(0, tc), impressionen: ti, ctr: ti ? Math.max(0, tc) / ti : 0, position: Math.round((2 + j * 1.3 + wave(d, term + 'p') * 3) * 10) / 10 })
      })
    }
  }
  db.website_wix = wix
  db.website_tage = tage
  db.website_suchbegriffe = such
  const now = new Date().toISOString()
  db.website_stand = [
    { quelle: 'CRM-Abruf', status: `ok, ${wix.length} Tage Wix, ${tage.length} Tage Search Console, ${such.length} Suchbegriffe`, fehler: false, aktualisiert_at: now },
    { quelle: 'Letzter Abruf', status: end + ' 06:12', fehler: false, aktualisiert_at: now },
    { quelle: 'Search Console', status: 'ok, Daten bis ' + addDays(end, -2), fehler: false, aktualisiert_at: now },
    { quelle: 'Wix', status: 'ok, Daten bis ' + end, fehler: false, aktualisiert_at: now },
  ]
}
