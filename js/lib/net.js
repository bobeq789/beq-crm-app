// Zeitgrenze für Anfragen an Supabase (Wunsch vom 30.12.2026, Ladeprobleme am Handy, App Version 113).
// Ohne Grenze wartete eine hängende Anfrage bei schwachem Mobilnetz unbegrenzt, und der Start blieb
// stehen. Jetzt bricht sie nach einer festen Zeit ab und meldet sich wie ein Netzfehler
// („Failed to fetch …“): Laden versucht es dann neu (withRetry() in data/supabase.js), Speichern legt
// die Änderung in den Ausgang (isNetworkError() in store.js).
// Gilt für Datenbank (/rest/v1/) und Anmeldung (/auth/v1/). Dienste (Mail senden, Kalender, Meetings)
// und Dateien laufen ohne Grenze, weil sie zu Recht länger dauern können.

export const GET_TIMEOUT_MS = 25 * 1000
export const WRITE_TIMEOUT_MS = 30 * 1000
export const AUTH_TIMEOUT_MS = 20 * 1000

// Zeitgrenze in Millisekunden für eine Anfrage, 0 heißt keine
export function requestTimeout(url, method = 'GET') {
  const u = String(url || '')
  const m = String(method || 'GET').toUpperCase()
  if (/\/rest\/v1\//.test(u)) return m === 'GET' || m === 'HEAD' ? GET_TIMEOUT_MS : WRITE_TIMEOUT_MS
  if (/\/auth\/v1\//.test(u)) return AUTH_TIMEOUT_MS
  return 0
}

// Antworten ohne Inhalt dürfen keinen Körper bekommen
const NULL_BODY = new Set([101, 204, 205, 304])

// fetch mit Zeitgrenze. Die Grenze gilt bis die ganze Antwort da ist (nicht nur die Kopfzeilen),
// deshalb wird der Inhalt hier gelesen und als neue Antwort weitergegeben.
export function timedFetch(baseFetch = (...a) => fetch(...a), timeoutFor = requestTimeout) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input && input.url
    const method = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET'
    const ms = timeoutFor(url, method)
    if (!ms) return baseFetch(input, init)
    const ctrl = new AbortController()
    const outer = init && init.signal
    if (outer) {
      if (outer.aborted) ctrl.abort()
      else outer.addEventListener('abort', () => ctrl.abort(), { once: true })
    }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ctrl.abort()
    }, ms)
    try {
      const res = await baseFetch(input, { ...init, signal: ctrl.signal })
      const body = NULL_BODY.has(res.status) ? null : await res.arrayBuffer()
      return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
    } catch (err) {
      if (timedOut) throw new TypeError('Failed to fetch (Zeitüberschreitung nach ' + Math.round(ms / 1000) + ' s)')
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
}
