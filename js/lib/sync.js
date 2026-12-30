// Nur Änderungen nachladen, eine Tabelle (94_nachladen.sql, Stufe 3). Reine Logik ohne Supabase,
// damit sie sich ohne Netz testen lässt. data/supabase.js gibt die Abfragen als Funktionen hinein.
//
// old:    bisherige Zeilen (Stand vom Gerät oder aus dem Speicher)
// cur:    { max } vom letzten Mal oder null
// stand:  { n, max } aus sync_stand(): sichtbare Zeilen jetzt und jüngstes sync_at
// io:     { all(), since(iso), ids(), byIds(list) } als async Funktionen
// margin: Sicherheitsabstand in Millisekunden (Zeilen, deren Schreiben noch nicht abgeschlossen war)
//
// Ergebnis: { rows, cursor, changed } mit changed = null (alles neu geladen), leeres Set (nichts
// geändert, rows ist dann genau old) oder die Kennungen der neu geholten Zeilen.
export const ID_CHUNK = 150

// Zeit aus Postgres („2026-12-30T10:00:00.123456+00:00“) sicher lesen, auch in älteren Safari-Fassungen
export function parseTs(value) {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(String(value || ''))
  if (!m) return NaN
  let zone = m[4] || 'Z'
  if (/^[+-]\d{2}$/.test(zone)) zone += ':00'
  else if (/^[+-]\d{4}$/.test(zone)) zone = zone.slice(0, 3) + ':' + zone.slice(3)
  return Date.parse(`${m[1]}T${m[2]}.${((m[3] || '') + '000').slice(0, 3)}${zone}`)
}

export async function syncTable(old, cur, stand, io, margin) {
  const cursor = { max: (stand && stand.max) || null }
  const n = Number(stand && stand.n)
  if (cur && (cur.max || null) === cursor.max && n === old.length) return { rows: old, cursor, changed: new Set() }
  // Kein Ausgangspunkt: ganz laden
  if (!cur) return { rows: await io.all(), cursor, changed: null }
  const map = new Map(old.map((r) => [r.id, r]))
  const changed = new Set()
  const since = parseTs(cur.max)
  // Unlesbarer Ausgangspunkt: lieber ganz laden
  if (cur.max && !Number.isFinite(since)) return { rows: await io.all(), cursor, changed: null }
  const fresh = cur.max ? await io.since(new Date(since - margin).toISOString()) : await io.all()
  for (const r of fresh) {
    map.set(r.id, r)
    changed.add(r.id)
  }
  if (map.size !== n) {
    // Anzahl stimmt nicht: Gelöschtes und unsichtbar Gewordenes entfernen, neu Sichtbares holen
    const all = new Set((await io.ids()) || [])
    for (const id of [...map.keys()]) if (!all.has(id)) map.delete(id)
    const missing = [...all].filter((id) => !map.has(id))
    for (let i = 0; i < missing.length; i += ID_CHUNK) {
      for (const r of await io.byIds(missing.slice(i, i + ID_CHUNK))) {
        map.set(r.id, r)
        changed.add(r.id)
      }
    }
  }
  return { rows: [...map.values()], cursor, changed }
}
