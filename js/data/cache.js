// Daten auf dem Gerät (Wunsch vom 30.12.2026, „Ladeprobleme am Handy“, Stufe 2).
//
// Nach jedem erfolgreichen Laden legt die App den Stand der Person in IndexedDB ab. Beim nächsten
// Öffnen zeigt sie ihn sofort (auch ohne Netz) und holt danach im Hintergrund nur die Änderungen
// (Stufe 3, loadDelta() in data/supabase.js, 94_nachladen.sql).
//
// Regeln:
// - Je Gerät nur der Stand einer Person. Wer sich anmeldet, löscht die Stände aller anderen.
// - Abmelden, „nicht im Team“ und ein abgelaufener oder fremder Zugang löschen alles (clearCache()).
// - Lange Texte (Text der Mails, Zusammenfassung und Transkript der Meetings) kommen nie hinein,
//   sie lädt die App wie bisher erst beim Öffnen.
// - Fehler (privates Fenster, Speicher voll, alter Browser) bleiben still: dann lädt die App wie früher.

const DB_NAME = 'beqcrm-daten'
const STORE = 'stand'
// Spalten, die nicht auf das Gerät kommen (lange Texte, siehe LIST_COLUMNS in data/supabase.js)
const HEAVY = { emails: ['body'], meetings: ['summary', 'transkript'] }

let dbPromise = null
function open() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('kein IndexedDB'))
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
      }
      req.onsuccess = () => {
        const db = req.result
        // Eine neuere Fassung in einem anderen Tab will umbauen: Verbindung freigeben
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('blockiert'))
    }).catch((err) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

function run(mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const store = tx.objectStore(STORE)
        let result
        Promise.resolve(fn(store)).then((r) => (result = r))
        tx.oncomplete = () => resolve(result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error || new Error('abgebrochen'))
      }),
  )
}
const req = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})

const keyOf = (email) => String(email || '').trim().toLowerCase()

// Zeile ohne lange Texte (neues Objekt, das Original bleibt unverändert)
export function slimRow(table, row) {
  const drop = HEAVY[table]
  if (!drop || !row) return row
  let copy = null
  for (const k of drop) {
    if (k in row) {
      if (!copy) copy = { ...row }
      delete copy[k]
    }
  }
  return copy || row
}
export function slimDb(db, tables) {
  const out = {}
  for (const t of tables) {
    const rows = db[t] || []
    out[t] = HEAVY[t] ? rows.map((r) => slimRow(t, r)) : rows
  }
  return out
}

// Gespeicherter Stand der Person oder null. { version, role, savedAt, db, cursors }
export async function loadCache(email) {
  const key = keyOf(email)
  if (!key) return null
  try {
    const value = await run('readonly', (store) => req(store.get(key)))
    if (!value || typeof value !== 'object' || !value.db || !value.role) return null
    return value
  } catch {
    return null
  }
}

// Stand ablegen und die Stände anderer Personen entfernen
export async function saveCache(email, value) {
  const key = keyOf(email)
  if (!key) return false
  try {
    await run('readwrite', async (store) => {
      const keys = await req(store.getAllKeys())
      for (const k of keys) if (k !== key) store.delete(k)
      store.put({ ...value, savedAt: Date.now() }, key)
    })
    return true
  } catch {
    return false
  }
}

// Alles löschen (Abmelden, kein Zugang mehr)
export async function clearCache() {
  try {
    await run('readwrite', (store) => req(store.clear()))
  } catch {
    // Notfalls die ganze Datenbank entfernen
    try {
      if (dbPromise) (await dbPromise).close()
      dbPromise = null
      indexedDB.deleteDatabase(DB_NAME)
    } catch {
      // still
    }
  }
}
