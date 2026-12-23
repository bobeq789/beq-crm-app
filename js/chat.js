// Chat (Stufe B, 30_chat.sql): Zustand und Abläufe. Die Oberfläche steht in js/ui/chat.js.
// Räume (Kanäle, Gruppen, Direktnachrichten) mit Zahlen kommen aus chat_uebersicht(),
// Nachrichten seitenweise je Raum. Neue Nachrichten kommen sofort über Supabase Realtime
// (im Demo-Modus über einen zweiten Tab), dazu jede Minute ein Abgleich der Zahlen.
// Wer was sieht, regelt die Datenbank. Die App zeigt nur, was sie bekommt.
import { state, emit, toast, errorText, myEmail, memberName, getApi, confirmDialog, isGuest } from './store.js'
import { uid, norm, firstName, safeFileName } from './lib/util.js'
import { t } from './i18n.js'
import { whenVersionKnown } from './update.js'

const PAGE = 50
const api = () => getApi()

// Meldungen aus 30_chat.sql sind schon für Menschen geschrieben
export function chatErrorText(err) {
  const msg = String((err && err.message) || '')
  const code = err && err.code
  if (['22023', '23505', '42501', '23503', 'meldung'].includes(code) && /[a-zäöüß]{3} [a-zäöüß]/i.test(msg) && !/permission denied|row-level|violates/i.test(msg)) return msg
  if (code === '23514') return t('Die Nachricht ist leer oder zu lang (höchstens 4.000 Zeichen und 10 Dateien).')
  return errorText(err)
}

function setChat(patch) {
  state.chat = { ...state.chat, ...patch }
  emit()
}

// ------------------------------------------------------------
// Start, Abgleich, Realtime
// ------------------------------------------------------------
// Befund vom 23.12.2026 (Chat am Laptop „eingefroren“): Neue Nachrichten im offenen Gespräch kamen
// nur über Realtime. Riss die Verbindung ab (Laptop zugeklappt, Netzwechsel), baute niemand sie neu
// auf, und der Abgleich frischte nur die Liste der Gespräche auf. Jetzt: Verbindung mit Neuaufbau
// (RECONNECT_MS), und jeder Abgleich holt auch das offene Gespräch und den offenen Verlauf nach
// (catchUp(): jede Minute, beim Zurückkommen ins Fenster, bei wieder da seiendem Netz, nach Neuaufbau).
let unsubscribe = null
let leavePresence = null
let timer = null
let refreshTimer = null
let reconnectTimer = null
let reconnectTry = 0
let lostConnection = false
export const RECONNECT_MS = [2000, 5000, 15000, 30000]
// Fenster zurück, Netz wieder da: höchstens alle 5 Sekunden nachladen
let lastBack = 0
const onBack = () => {
  if (document.visibilityState !== 'visible' || Date.now() - lastBack < 5000) return
  lastBack = Date.now()
  catchUp()
}
const onVisible = onBack

// Liste und offenes Gespräch nachladen. Still, Fehler bleiben ohne Meldung.
export async function catchUp() {
  await refreshChat()
  if (document.visibilityState !== 'visible') return
  if (state.chat.active && state.chat.messages.has(state.chat.active)) await loadMessages(state.chat.active, true)
  if (state.chat.thread) await loadThread(state.chat.thread, true)
}

function subscribe() {
  let closedByUs = false
  const off = api().chatSubscribe(onRealtime, (status) => {
    if (closedByUs) return
    if (status === 'SUBSCRIBED') {
      reconnectTry = 0
      // Was während der Unterbrechung kam, jetzt holen
      if (lostConnection) catchUp()
      lostConnection = false
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      lostConnection = true
      scheduleReconnect()
    }
  })
  unsubscribe = () => {
    closedByUs = true
    off()
  }
}

function scheduleReconnect() {
  if (reconnectTimer || !unsubscribe) return
  const wait = RECONNECT_MS[Math.min(reconnectTry, RECONNECT_MS.length - 1)]
  reconnectTry++
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    if (!unsubscribe || state.auth !== 'ready') return
    unsubscribe()
    subscribe()
  }, wait)
}

export async function startChat() {
  await refreshChat()
  if (!state.chat.available) return
  if (!unsubscribe) subscribe()
  startPresence()
  if (!timer) timer = setInterval(catchUp, 60 * 1000)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onBack)
  window.addEventListener('focus', onBack)
  // Mitteilungen aufs Handy: angemeldetes Gerät auffrischen (34_chat_push.sql)
  import('./push.js').then((m) => m.syncPush()).catch(() => {})
}

export function stopChat() {
  if (unsubscribe) unsubscribe()
  unsubscribe = null
  clearTimeout(reconnectTimer)
  reconnectTimer = null
  reconnectTry = 0
  lostConnection = false
  if (leavePresence) leavePresence()
  leavePresence = null
  clearInterval(timer)
  timer = null
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('online', onBack)
  window.removeEventListener('focus', onBack)
}

// ------------------------------------------------------------
// Wer angemeldet und wer online ist (37_team_online.sql). Nur Teammitglieder, Gäste nie.
// Online heißt: die App ist gerade irgendwo offen (Supabase Realtime Presence).
// ------------------------------------------------------------
async function startPresence() {
  if (isGuest() || leavePresence || !api().presenceJoin) return
  // Geladene App-Version mitschicken (update.js), die Team-Seite zeigt sie. Höchstens 5 Sekunden warten.
  leavePresence = () => {}
  const version = await whenVersionKnown()
  if (state.auth !== 'ready') {
    leavePresence = null
    return
  }
  leavePresence = api().presenceJoin(
    norm(myEmail()),
    (emails, versions = {}) => {
      const v = {}
      for (const [k, list] of Object.entries(versions)) v[norm(k)] = list
      setChat({ online: [...new Set(emails.map(norm))], versions: v })
    },
    version
  )
  try {
    setChat({ signedIn: await api().teamSignedIn() })
  } catch {
    // Ohne Liste zeigt der Chat alle aktiven Teammitglieder
  }
}
export const isOnline = (email) => state.chat.online.includes(norm(email))

export async function refreshChat() {
  if (state.auth !== 'ready') return
  try {
    const rooms = await api().chatOverview()
    if (rooms === null) return setChat({ available: false, rooms: [] })
    setChat({ available: true, rooms })
  } catch {
    // Ohne Verbindung bleibt die alte Liste stehen, der nächste Abgleich holt nach
  }
}

// Mehrere Ereignisse kurz hintereinander: einmal nachladen
function scheduleRefresh(reloadActive = false) {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(async () => {
    await refreshChat()
    if (reloadActive && state.chat.active) await loadMessages(state.chat.active, true)
  }, 250)
}

function onRealtime(ev) {
  if (ev.type === 'reaction' && ev.row && ev.row.nachricht_id) return applyReaction(ev.row)
  if (ev.type !== 'message' || !ev.row || !ev.row.raum_id) {
    scheduleRefresh(true)
    if (state.chat.thread) loadThread(state.chat.thread, true)
    return
  }
  const row = ev.row
  mergeRows([row])
  if (state.chat.active === row.raum_id && document.visibilityState === 'visible') markRead(row.raum_id)
  scheduleRefresh(false)
}

// ------------------------------------------------------------
// Räume
// ------------------------------------------------------------
export const getRoom = (id) => state.chat.rooms.find((r) => r.id === id) || null

// Anzeigename: Kanal mit Namen, Direktnachricht mit der anderen Person, Gruppe mit Namen oder
// den Vornamen der Beteiligten
export function roomTitle(room) {
  if (!room) return ''
  const me = norm(myEmail())
  if (room.art === 'kanal') return room.name || t('[Kanal]')
  if (room.art === 'direkt') {
    const other = (room.mitglieder || []).find((e) => norm(e) !== me)
    return other ? memberName(other) : t('Direktnachricht')
  }
  if (room.name) return room.name
  const others = (room.mitglieder || []).filter((e) => norm(e) !== me)
  return others.map((e) => firstName(memberName(e))).join(', ') || t('Gruppe')
}

// Zahl in der Navigation: ungelesene Nachrichten in Räumen, die nicht archiviert sind
export function unreadTotal() {
  return state.chat.rooms.reduce((n, r) => n + (r.archiviert ? 0 : r.ungelesen || 0), 0)
}

export async function createChannel(fields) {
  const id = await api().chatCreateChannel(fields)
  await refreshChat()
  return id
}
export async function openDirect(email) {
  const id = await api().chatDirect(email)
  await refreshChat()
  return id
}
export async function createGroup(fields) {
  const id = await api().chatCreateGroup(fields)
  await refreshChat()
  return id
}
export async function addMembers(raumId, emails) {
  await api().chatAddMembers(raumId, emails)
  await refreshChat()
}
export async function removeMember(raumId, email) {
  await api().chatRemoveMember(raumId, email)
  await refreshChat()
}
export async function changeRoom(raumId, patch) {
  await api().chatChangeRoom(raumId, patch)
  await refreshChat()
}

// ------------------------------------------------------------
// Nachrichten
// ------------------------------------------------------------
export function messagesOf(raumId) {
  return state.chat.messages.get(raumId) || { list: [], complete: false, loading: false, loaded: false }
}

function putMessages(raumId, entry) {
  const messages = new Map(state.chat.messages)
  messages.set(raumId, entry)
  setChat({ messages })
}

function mergeInto(entry, rows) {
  const byId = new Map(entry.list.map((m) => [m.id, m]))
  rows.forEach((r) => byId.set(r.id, { ...byId.get(r.id), ...r, pending: false, failed: false }))
  return { ...entry, list: [...byId.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) }
}

// Nur Nachrichten ohne antwort_auf gehören in den Raum, Antworten in ihren Verlauf
function mergeMessages(raumId, rows) {
  const top = rows.filter((r) => !r.antwort_auf)
  if (top.length) putMessages(raumId, mergeInto(messagesOf(raumId), top))
}

// Zeilen dorthin, wo sie hingehören: Raum (wenn geladen) oder Verlauf (wenn geladen)
function mergeRows(rows) {
  rows.forEach((r) => {
    if (r.antwort_auf) {
      if (state.chat.threads.has(r.antwort_auf)) putThread(r.antwort_auf, mergeInto(threadOf(r.antwort_auf), [r]))
    } else if (state.chat.messages.has(r.raum_id)) {
      mergeMessages(r.raum_id, [r])
    }
  })
}

// Neueste Seite laden (quiet: ohne „lädt“, zum Beispiel nach einem Abgleich)
export async function loadMessages(raumId, quiet = false) {
  const cur = messagesOf(raumId)
  if (!quiet) putMessages(raumId, { ...cur, loading: true })
  try {
    const rows = await api().chatMessages(raumId, null, PAGE)
    const after = messagesOf(raumId)
    putMessages(raumId, { ...after, loading: false, loaded: true, complete: after.loaded ? after.complete : rows.length < PAGE })
    mergeMessages(raumId, rows)
    loadReactions(rows.map((r) => r.id))
  } catch (err) {
    putMessages(raumId, { ...messagesOf(raumId), loading: false })
    if (!quiet) toast(chatErrorText(err), { error: true })
  }
}

export async function loadOlder(raumId) {
  const cur = messagesOf(raumId)
  if (cur.complete || cur.loading || !cur.list.length) return
  putMessages(raumId, { ...cur, loading: true })
  try {
    const rows = await api().chatMessages(raumId, cur.list[0].created_at, PAGE)
    putMessages(raumId, { ...messagesOf(raumId), loading: false, complete: rows.length < PAGE })
    mergeMessages(raumId, rows)
    loadReactions(rows.map((r) => r.id))
  } catch (err) {
    putMessages(raumId, { ...messagesOf(raumId), loading: false })
    toast(chatErrorText(err), { error: true })
  }
}

export function setActiveRoom(raumId) {
  if (state.chat.active === raumId) return
  setChat({ active: raumId })
}

// Gelesen bis jetzt. Die Zahlen gehen sofort auf null, die Datenbank folgt im Hintergrund.
const readTimers = new Map()
export function markRead(raumId) {
  const room = getRoom(raumId)
  if (room && (room.ungelesen || room.erwaehnt)) {
    setChat({ rooms: state.chat.rooms.map((r) => (r.id === raumId ? { ...r, ungelesen: 0, erwaehnt: 0 } : r)) })
  }
  clearTimeout(readTimers.get(raumId))
  readTimers.set(
    raumId,
    setTimeout(() => api().chatMarkRead(raumId).catch(() => {}), 400)
  )
}

// Senden: erscheint sofort (blass, bis die Datenbank bestätigt)
// antwortAuf: Antwort im Verlauf dieser Nachricht. files: Dateien aus dem Eingabefeld
// (33_chat_dateien.sql). Erst laden alle hoch, dann kommt die Nachricht mit den Anhängen.
export async function sendMessage(raumId, text, erwaehnt, antwortAuf = null, files = []) {
  const id = uid()
  const local = files.map((f) => ({ name: f.file.name, groesse: f.file.size, typ: f.file.type, breite: f.breite, hoehe: f.hoehe, lokal: f.preview || null }))
  const draft = { id, raum_id: raumId, autor: norm(myEmail()), text, erwaehnt, anhaenge: local, antwort_auf: antwortAuf, antworten: 0, created_at: new Date().toISOString(), bearbeitet_at: null, geloescht_at: null }
  const get = () => (antwortAuf ? threadOf(antwortAuf) : messagesOf(raumId))
  const put = (entry) => (antwortAuf ? putThread(antwortAuf, entry) : putMessages(raumId, entry))
  const cur = get()
  put({ ...cur, list: [...cur.list, { ...draft, pending: true }] })
  const uploaded = []
  try {
    for (const [i, f] of files.entries()) {
      const pfad = `${raumId}/${Date.now()}-${i}-${safeFileName(f.file.name) || 'Datei'}`
      try {
        await api().chatUpload(pfad, f.file)
      } catch (err) {
        err.uploadName = f.file.name
        throw err
      }
      uploaded.push({ pfad, name: f.file.name, breite: f.breite, hoehe: f.hoehe })
    }
    const row = await api().chatSend({ id, raum_id: raumId, text, erwaehnt, antwort_auf: antwortAuf, anhaenge: uploaded })
    // Vorschau aus dem Browser behalten, bis der Link aus dem Speicher da ist
    uploaded.forEach((u, i) => local[i].lokal && rememberUrl(u.pfad, local[i].lokal, 5 * 60 * 1000))
    mergeRows([row])
    if (antwortAuf) bumpReplies(raumId, antwortAuf, row.created_at)
    markRead(raumId)
    scheduleRefresh(false)
    return true
  } catch (err) {
    if (uploaded.length) api().chatRemoveFiles(uploaded.map((u) => u.pfad)).catch(() => {})
    const after = get()
    put({ ...after, list: after.list.map((m) => (m.id === id ? { ...m, pending: false, failed: true } : m)) })
    toast(err.uploadName ? t('„{name}“ ließ sich nicht hochladen. {err}', { name: err.uploadName, err: uploadErrorText(err) }) : chatErrorText(err), { error: true })
    return false
  }
}

function uploadErrorText(err) {
  const msg = String((err && err.message) || '')
  if (/exceeded|too large|413/i.test(msg)) return t('Die Datei ist zu groß (höchstens 25 MB).')
  if (/row-level security|403|Unauthorized/i.test(msg)) return t('Dafür fehlt dir die Berechtigung.')
  if (/Bucket not found/i.test(msg)) return t('Der Speicher ist noch nicht eingerichtet (33_chat_dateien.sql).')
  return errorText(err)
}

// Zähler an der ersten Nachricht sofort hochsetzen (die Datenbank schickt ihn gleich nach)
function bumpReplies(raumId, parentId, at) {
  const cur = messagesOf(raumId)
  const parent = cur.list.find((m) => m.id === parentId)
  if (!parent || (parent.letzte_antwort_at && parent.letzte_antwort_at >= at)) return
  putMessages(raumId, mergeInto(cur, [{ ...parent, antworten: (parent.antworten || 0) + 1, letzte_antwort_at: at }]))
}

// Nicht gesendete Nachricht aus der Liste nehmen (nur lokal, war nie in der Datenbank)
export function discardFailed(raumId, id, antwortAuf = null) {
  if (antwortAuf) {
    const cur = threadOf(antwortAuf)
    return putThread(antwortAuf, { ...cur, list: cur.list.filter((m) => m.id !== id) })
  }
  const cur = messagesOf(raumId)
  putMessages(raumId, { ...cur, list: cur.list.filter((m) => m.id !== id) })
}

// ------------------------------------------------------------
// Antworten im Verlauf (32_chat_verlauf.sql)
// ------------------------------------------------------------
export function threadOf(parentId) {
  return state.chat.threads.get(parentId) || { list: [], loading: false, loaded: false }
}
function putThread(parentId, entry) {
  const threads = new Map(state.chat.threads)
  threads.set(parentId, entry)
  setChat({ threads })
}
export async function loadThread(parentId, quiet = false) {
  if (!quiet) putThread(parentId, { ...threadOf(parentId), loading: true })
  try {
    const rows = await api().chatThread(parentId)
    putThread(parentId, mergeInto({ ...threadOf(parentId), loading: false, loaded: true }, rows))
    loadReactions(rows.map((r) => r.id))
  } catch (err) {
    putThread(parentId, { ...threadOf(parentId), loading: false })
    if (!quiet) toast(chatErrorText(err), { error: true })
  }
}
export function setOpenThread(parentId) {
  if (state.chat.thread !== parentId) setChat({ thread: parentId })
}

// ------------------------------------------------------------
// Reaktionen: je Nachricht eine Liste { email, zeichen }
// ------------------------------------------------------------
export const reactionsOf = (id) => state.chat.reactions.get(id) || []
async function loadReactions(ids) {
  if (!ids.length) return
  try {
    const rows = await api().chatReactions(ids)
    const reactions = new Map(state.chat.reactions)
    ids.forEach((id) => reactions.set(id, []))
    rows.forEach((r) => reactions.set(r.nachricht_id, [...reactions.get(r.nachricht_id), { email: r.email, zeichen: r.zeichen }]))
    setChat({ reactions })
  } catch {
    // Ohne Reaktionen geht der Chat trotzdem
  }
}
// Auch für Nachrichten, die erst in dieser Sitzung dazukamen (eigene oder live angekommene),
// sonst erscheint die Reaktion erst nach dem Neuladen
function applyReaction(row) {
  const list = reactionsOf(row.nachricht_id).filter((x) => !(x.email === row.email && x.zeichen === row.zeichen))
  if (row.aktiv) list.push({ email: row.email, zeichen: row.zeichen })
  const reactions = new Map(state.chat.reactions)
  reactions.set(row.nachricht_id, list)
  setChat({ reactions })
}
// Reaktion an oder aus. Sofort sichtbar, bei Fehler zurück.
export async function toggleReaction(msg, zeichen) {
  const me = norm(myEmail())
  const on = !reactionsOf(msg.id).some((x) => x.email === me && x.zeichen === zeichen)
  applyReaction({ nachricht_id: msg.id, email: me, zeichen, aktiv: on })
  try {
    await api().chatReact(msg.id, zeichen, on)
  } catch (err) {
    applyReaction({ nachricht_id: msg.id, email: me, zeichen, aktiv: !on })
    toast(chatErrorText(err), { error: true })
  }
}

// ------------------------------------------------------------
// Suche: nur Nachrichten aus Räumen, die man sieht (regelt die Datenbank)
// ------------------------------------------------------------
export async function searchMessages(q) {
  try {
    return await api().chatSearch(q)
  } catch (err) {
    toast(chatErrorText(err), { error: true })
    return []
  }
}

// Bis zu dieser Nachricht ältere Seiten nachladen (Sprung aus der Suche), höchstens 20 Seiten
export async function loadUntil(raumId, createdAt) {
  for (let i = 0; i < 20; i++) {
    const cur = messagesOf(raumId)
    if (!cur.loaded) await loadMessages(raumId)
    const now = messagesOf(raumId)
    if (now.complete || !now.list.length || now.list[0].created_at <= createdAt) return
    await loadOlder(raumId)
  }
}

export async function editMessage(msg, text, erwaehnt) {
  try {
    const row = await api().chatEdit(msg.id, { text, erwaehnt })
    mergeRows([row])
    return true
  } catch (err) {
    toast(chatErrorText(err), { error: true })
    return false
  }
}

export async function deleteMessage(msg) {
  const ok = await confirmDialog({
    title: t('Nachricht löschen?'),
    text: (msg.anhaenge || []).length
      ? t('Text und Dateien sind danach für alle weg. Im Verlauf steht „Nachricht gelöscht“.')
      : t('Der Text ist danach für alle weg. Im Verlauf steht „Nachricht gelöscht“.'),
    confirmLabel: t('Löschen'),
    danger: true,
  })
  if (!ok) return
  try {
    const row = await api().chatEdit(msg.id, { geloescht: true })
    mergeRows([row])
    // Die eigenen Dateien gleich mit aus dem Speicher nehmen
    const paths = (msg.anhaenge || []).map((a) => a.pfad).filter(Boolean)
    if (paths.length) api().chatRemoveFiles(paths).catch(() => {})
  } catch (err) {
    toast(chatErrorText(err), { error: true })
  }
}

// ------------------------------------------------------------
// Dateien im Chat (33_chat_dateien.sql): signierte Links, eine Stunde gültig, gesammelt geholt
// ------------------------------------------------------------
export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024
export const MAX_CHAT_FILES = 10
export const isImage = (a) => /^image\/(jpeg|png|gif|webp)$/.test((a && a.typ) || '')

const wanted = new Set()
let urlTimer = null
export function fileUrl(path) {
  const hit = state.chat.urls.get(path)
  return hit && hit.until > Date.now() ? hit.url : null
}
function rememberUrl(path, url, ms) {
  const urls = new Map(state.chat.urls)
  urls.set(path, { url, until: Date.now() + ms })
  setChat({ urls })
}
// Links für diese Pfade holen (gesammelt, höchstens einmal je 50 ms)
export function requestUrls(paths) {
  paths.filter((p) => p && !fileUrl(p)).forEach((p) => wanted.add(p))
  if (!wanted.size || urlTimer) return
  urlTimer = setTimeout(async () => {
    const list = [...wanted]
    wanted.clear()
    urlTimer = null
    try {
      const rows = await api().chatFileUrls(list)
      const urls = new Map(state.chat.urls)
      rows.forEach((r) => urls.set(r.path, { url: r.signedUrl, until: Date.now() + 55 * 60 * 1000 }))
      // Ohne Link (zum Beispiel im Demo-Modus ohne Inhalt): nicht immer wieder fragen
      list.filter((p) => !urls.has(p) || urls.get(p).until <= Date.now()).forEach((p) => urls.set(p, { url: null, until: Date.now() + 10 * 60 * 1000 }))
      setChat({ urls })
    } catch {
      // Später noch einmal, beim nächsten Anzeigen
    }
  }, 50)
}

// Öffnen: Fenster sofort beim Tippen öffnen und den Link danach hineinladen, sonst stoppt
// der Popup-Blocker auf dem iPhone das Fenster
export async function openChatFile(att) {
  const known = fileUrl(att.pfad)
  if (known) {
    window.open(known, '_blank', 'noopener')
    return
  }
  const win = window.open('', '_blank')
  try {
    const rows = await api().chatFileUrls([att.pfad])
    if (!rows.length) throw Object.assign(new Error(t('Im Demo-Modus haben Dateien keinen Inhalt.')), { code: 'meldung' })
    rememberUrl(att.pfad, rows[0].signedUrl, 55 * 60 * 1000)
    if (win) win.location.href = rows[0].signedUrl
    else window.location.href = rows[0].signedUrl
  } catch (err) {
    if (win) win.close()
    toast(err.code === 'meldung' ? err.message : t('Die Datei ließ sich nicht öffnen. {err}', { err: errorText(err) }), { error: !(err.code === 'meldung') })
  }
}

// Datei für das Eingabefeld vorbereiten: bei Bildern Vorschau und Seitenmaße
export async function prepareFile(file) {
  const out = { id: uid(), file, preview: null, breite: null, hoehe: null }
  if (isImage({ typ: file.type })) {
    out.preview = URL.createObjectURL(file)
    try {
      const img = new Image()
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
        img.src = out.preview
      })
      out.breite = img.naturalWidth || null
      out.hoehe = img.naturalHeight || null
    } catch {
      // Ohne Maße geht es auch
    }
  }
  return out
}
