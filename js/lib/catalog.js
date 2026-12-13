// Produktkatalog in der App (73_produktkatalog.sql, 74_produkt_grenzen.sql)
//
// catalogPrice() ist gleich gehalten mit catalogPrice() in supabase/functions/crm-mcp/tools.js
// und produkt_preis() in 73_produktkatalog.sql: Preis je Zeitraum mit Staffel nach Betrag,
// sonst Grundpreis plus Preistreppe (je angefangene Woche).
//
// Grenzen (Entscheidung vom 08.12.2026): je Deal und Kategorie ist die Summe der Produktzeilen
// entweder 0 oder liegt zwischen Mindest- und Höchstbetrag. Frühere Beiträge zählen nicht.
// Dieselbe Regel prüft die Datenbank (produkt_grenzen_fehler()), die App prüft vorher, damit
// niemand eine Fehlermeldung der Datenbank sieht.

export function catalogPrice(p, day, amountCents = null) {
  const periods = Array.isArray(p.preisperioden) ? p.preisperioden : []
  if (periods.length) {
    const per = periods.find((x) => x.von <= day && day <= x.bis)
    if (!per) return null
    const tiers = [...per.staffel].sort((a, b) => a.ab_cents - b.ab_cents)
    if (amountCents === null) return tiers[0].preis_cents
    let price = null
    for (const t of tiers) if (t.ab_cents <= amountCents) price = t.preis_cents
    return price
  }
  const t = p.preistreppe
  if (!t || day < t.ab) return p.price_cents
  const days = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(t.ab + 'T00:00:00Z')) / 86400000)
  return p.price_cents + (Math.floor(days / t.intervall_tage) + 1) * t.schritt_cents
}

// Wird das Produkt über einen Betrag gekauft (Partizipationsscheine, Aktien)? Dann fragt die App
// den Betrag und rechnet die Stückzahl, statt mit Menge 1 anzufangen.
export const byAmount = (p) => !!p && p.einheit === 'stueck'

// Zeilenbetrag wie itemTotal() in data/rules.js und wie die Datenbank (je Zeile gerundet)
const lineCents = (i) => Math.round((Number(i.quantity) * Number(i.unit_price_cents) * (100 - Number(i.discount_percent || 0))) / 100)

// Summe je Kategorie: { jvp: 980000, ps: 10005000 }. Zeilen ohne Produkt zählen nicht.
export function categorySums(items, products) {
  const byId = new Map((products || []).map((p) => [p.id, p]))
  const out = {}
  for (const i of items || []) {
    const p = i.product_id && byId.get(i.product_id)
    if (!p || !p.kategorie) continue
    out[p.kategorie] = (out[p.kategorie] || 0) + lineCents(i)
  }
  return out
}

// Erste verletzte Grenze nach Reihenfolge der Kategorien, sonst null.
// { kategorie, name, art: 'min'|'max', grenze, summe }
export function limitProblem(items, products, categories) {
  const sums = categorySums(items, products)
  const cats = [...(categories || [])].sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0))
  for (const c of cats) {
    const s = sums[c.id] || 0
    if (s > 0 && c.min_cents != null && s < Number(c.min_cents)) return { kategorie: c.id, name: c.name, art: 'min', grenze: Number(c.min_cents), summe: s }
    if (c.max_je_partner_cents != null && s > Number(c.max_je_partner_cents)) return { kategorie: c.id, name: c.name, art: 'max', grenze: Number(c.max_je_partner_cents), summe: s }
  }
  return null
}

// Stückzahl und Preis für einen gewünschten Betrag. Aufgerundet, damit der Mindestbetrag erreicht
// wird (100.000 € bei 230 € je Stück sind 435 Stück, 100.050 €), außer das überschreitet den
// Höchstbetrag, dann abgerundet. null, wenn es für den Tag oder Betrag keinen Preis gibt.
// price: Sonderpreis je Stück (83_sonderkonditionen.sql), sonst der Preis der Staffel zum Betrag
export function quantityForAmount(p, day, amountCents, category, price = null) {
  if (p && p.kategorie === 'aktien') return aktienPlan(p, day, amountCents)
  price = price || catalogPrice(p, day, amountCents)
  if (!price) return null
  let quantity = Math.ceil(amountCents / price)
  const max = category && category.max_je_partner_cents != null ? Number(category.max_je_partner_cents) : null
  if (max !== null && quantity * price > max) quantity = Math.floor(amountCents / price)
  if (quantity < 1) return null
  return { price, quantity, total: quantity * price }
}

// Aktien nach dem Bonusmodell vom 08.12.2026 (aktien_bonus_sonder() in 83_sonderkonditionen.sql):
// gekauft wird zum Basispreis (unterste Stufe des Zeitraums), abgerundet, dazu Bonusaktien bis zum
// Preis der Stufe des gekauften Betrags, aufgerundet. 500.000 € im Dezember 2026: 2.500 + 834.
// Sonderkondition (sonder): fest (feste Zahl) geht vor, sonst preis (Sonderpreis je Aktie für die
// Bonusrechnung, 140 € ergeben 2.500 + 1.072), sonst rabatt (Prozent auf den Staffelpreis, auf den
// Cent gerundet). Gleich gehalten mit aktienBonus() und aktienPlan() in functions/crm-mcp/tools.js
// und scripts/angebot.py im Skill.
export function aktienBonus(price, quantity, tier, sonder) {
  const total = quantity * price
  if (sonder && sonder.fest != null) return Math.max(0, Math.round(Number(sonder.fest)))
  let sp = tier
  if (sonder && sonder.preis != null) sp = Number(sonder.preis)
  else if (sonder && sonder.rabatt != null) sp = tier ? Math.round((tier * (100 - Number(sonder.rabatt))) / 100) : null
  if (!sp || sp <= 0 || sp >= price) return 0
  return Math.max(0, Math.ceil(Number((total / sp - quantity).toFixed(6))))
}
export function aktienPlan(p, day, amountCents, sonder = null) {
  const price = catalogPrice(p, day)
  if (!price || !(amountCents > 0)) return null
  const quantity = Math.floor(amountCents / price)
  if (quantity < 1) return null
  const total = quantity * price
  const tier = catalogPrice(p, day, total)
  if (!tier && !(sonder && sonder.fest != null)) return null
  return { price, quantity, total, bonus: aktienBonus(price, quantity, tier, sonder) }
}
// Sonderkondition einer Aktienzeile aus deal_items (bonus_fest, bonus_preis_cents, bonus_rabatt_prozent)
export function itemBonusSonder(i) {
  if (!i) return null
  if (i.bonus_fest != null) return { fest: Number(i.bonus_fest) }
  if (i.bonus_preis_cents != null) return { preis: Number(i.bonus_preis_cents) }
  if (i.bonus_rabatt_prozent != null) return { rabatt: Number(i.bonus_rabatt_prozent) }
  return null
}

// Grenzen einer Kategorie als Text-Bausteine für die Oberfläche
export function limitRange(c) {
  if (!c) return null
  const min = c.min_cents != null ? Number(c.min_cents) : null
  const max = c.max_je_partner_cents != null ? Number(c.max_je_partner_cents) : null
  return { min, max }
}
