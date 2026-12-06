// Englische Texte für Kosten pro Lead (ui/leadkosten.js, 67_werbekosten.sql, Meldungen des Dienstes
// „meta-kosten“)
export const EN_ADS = {
  'Kosten pro Lead': 'Cost per lead',
  'Kosten pro Lead sehen nur Admins.': 'Only admins can see cost per lead.',
  'Kosten pro Lead lassen sich gerade nicht laden. Bitte gleich noch einmal versuchen.': 'Cost per lead could not be loaded. Please try again in a moment.',
  'Werbekosten von Meta abgerufen ({von} bis {bis}).': 'Ad spend fetched from Meta ({von} to {bis}).',
  '[ohne Kampagne]': '[no campaign]',
  'Noch nie von Meta abgerufen.': 'Never fetched from Meta yet.',
  'Zuletzt von Meta abgerufen: {zeit}': 'Last fetched from Meta: {zeit}',
  'Wird abgerufen …': 'Fetching …',
  'Jetzt abrufen': 'Fetch now',
  'Noch keine Werbekosten von Meta. Ein Admin richtet den Zugang einmal ein (Anleitung, Abschnitt 14), danach holt das CRM die Ausgaben jede Nacht.':
    'No ad spend from Meta yet. An admin sets up the access once (guide, section 14), after that the CRM fetches the spend every night.',
  '{n} Leads im CRM': '{n} leads in the CRM',
  Ausgaben: 'Spend',
  'laut Meta, ohne MwSt.': 'according to Meta, excluding VAT',
  'Leads laut Meta': 'Leads according to Meta',
  'zum Vergleich': 'for comparison',
  'Kosten pro Termin': 'Cost per meeting',
  '{n} Termine gelegt': '{n} meetings booked',
  'Kosten pro Erschienenem': 'Cost per show',
  '{n} erschienen': '{n} showed up',
  'Kosten pro Abschluss': 'Cost per deal won',
  '{n} gewonnen, {sum}': '{n} won, {sum}',
  'Je Kampagne': 'By campaign',
  'Im Zeitraum keine Ausgaben und keine Leads.': 'No spend and no leads in this period.',
  Kampagne: 'Campaign',
  Leads: 'Leads',
  Meta: 'Meta',
  'pro Lead': 'per lead',
  'pro Termin': 'per meeting',
  'pro Erschienenem': 'per show',
  'pro Abschluss': 'per deal won',
  'keine passende Kampagne bei Meta': 'no matching campaign at Meta',
  'Leads zählen nach dem Eingang im CRM, Termine und Abschlüsse für diese Leads auch, wenn sie später kamen. Ausgaben nach dem Tag bei Meta. Abgesagte Termine zählen nicht.':
    'Leads count by the day they arrived in the CRM, meetings and won deals count for these leads even if they came later. Spend counts by the day at Meta. Cancelled meetings do not count.',
  '{n} Leads haben eine Kampagne, die es bei Meta nicht gibt. Sicherer ist es, wenn die Landingpage die Kampagnen-ID mitschickt (Anleitung, Abschnitt 14).':
    '{n} leads have a campaign that does not exist at Meta. It is safer if the landing page sends the campaign ID (guide, section 14).',
  '1 Lead hat eine Kampagne, die es bei Meta nicht gibt. Sicherer ist es, wenn die Landingpage die Kampagnen-ID mitschickt (Anleitung, Abschnitt 14).':
    '1 lead has a campaign that does not exist at Meta. It is safer if the landing page sends the campaign ID (guide, section 14).',
  'Nur für Admins. Werbekosten aus Meta, Leads von der Landingpage.': 'Admins only. Ad spend from Meta, leads from the landing page.',
  'Werbekosten abrufen dürfen nur Admins.': 'Only admins can fetch ad spend.',
  // Meldungen des Dienstes „meta-kosten“ (stehen auch als letzter Fehler im Stand)
  'Meta ist noch nicht eingerichtet (META_TOKEN und META_WERBEKONTO fehlen in Supabase).': 'Meta is not set up yet (META_TOKEN and META_WERBEKONTO are missing in Supabase).',
  'Der Zugang zu Meta stimmt nicht mehr (Token abgelaufen oder entzogen). Bitte in Meta einen neuen Token erzeugen und in Supabase als META_TOKEN eintragen.':
    'The Meta access no longer works (token expired or revoked). Please create a new token in Meta and enter it in Supabase as META_TOKEN.',
  'Kein Zugriff auf das Werbekonto. Bitte prüfen, ob der Systemnutzer das Werbekonto mit „Leistung ansehen“ hat und ob META_WERBEKONTO stimmt.':
    'No access to the ad account. Please check that the system user has the ad account with “View performance” and that META_WERBEKONTO is right.',
  'Meta hat die Anfrage abgelehnt. Bitte META_WERBEKONTO prüfen (nur die Ziffern nach „act=“).': 'Meta rejected the request. Please check META_WERBEKONTO (only the digits after “act=”).',
  'Meta bremst gerade. Der nächste Abruf versucht es wieder.': 'Meta is throttling right now. The next fetch will try again.',
  'Meta war nicht erreichbar. Der nächste Abruf versucht es wieder.': 'Meta could not be reached. The next fetch will try again.',
  'Zu viele Seiten von Meta. Bitte den Zeitraum verkürzen.': 'Too many pages from Meta. Please shorten the period.',
  'Speichern hat nicht geklappt. Bitte gleich noch einmal versuchen.': 'Saving did not work. Please try again in a moment.',
  'Das sehen nur Admins.': 'Only admins can see this.',
}
