// Service Worker des beQ CRM
// Hält die App-Dateien vor, damit die App sofort startet, auch bei schwachem Netz oder ganz ohne.
// Seit App Version 113 (Wunsch vom 30.12.2026, Ladeprobleme am Handy): App-Dateien kommen zuerst
// aus dem Speicher dieser Version. Vorher fragte die App bei jedem Start für rund 100 Dateien erst
// den Server, und bei schwachem Mobilnetz wartete sie auf jede Antwort.
// Neue Fassungen: update.js erkennt eine höhere VERSION in sw.js, der Browser installiert diese Datei
// neu, die Installation lädt alle Dateien der neuen Version vollständig (an GitHub Pages vorbei, mit
// ?v=<Version>) und prüft, dass js/version.js zur VERSION passt. Erst dann löst sie die alte Fassung
// ab (skipWaiting, clients.claim) und update.js lädt die Seite neu. Scheitert das, bleibt die alte
// Fassung ganz, nie eine Mischung.
// sw.js selbst läuft nie über den Speicher (Versionsprüfung in update.js).
// Anfragen an Supabase (andere Adresse) laufen nie über den Cache.
// Zeigt Mitteilungen aus dem Chat an (34_chat_push.sql, Edge Function „chat-push“) und öffnet beim
// Antippen die App an der richtigen Stelle.
const VERSION = 'beqcrm-v116'
// Alle Dateien, die die App braucht. Neue Datei in app/js: hier eintragen (der Test b120 prüft das).
const FILES = [
  './',
  'index.html',
  'styles.css',
  'config.js',
  'manifest.webmanifest',
  'js/main.js',
  'js/store.js',
  'js/router.js',
  'js/settings.js',
  'js/lib/preact.js',
  'js/lib/util.js',
  'js/lib/image.js',
  'js/lib/gemini.js',
  'js/lib/fireflies.js',
  'js/lib/dupes.js',
  'js/lib/draft.js',
  'js/lib/zeiten.js',
  'js/lib/catalog.js',
  'js/lib/templates.js',
  'js/lib/report.js',
  'js/lib/icons.js',
  'js/data/rules.js',
  'js/data/seed.js',
  'js/data/demo.js',
  'js/data/supabase.js',
  'js/data/cache.js',
  'js/ui/common.js',
  'js/ui/overview.js',
  'js/ui/board.js',
  'js/ui/cardtable.js',
  'js/ui/team.js',
  'js/ui/card.js',
  'js/ui/share.js',
  'js/ui/calls.js',
  'js/ui/transcripts.js',
  'js/ui/applink.js',
  'js/ui/meetings.js',
  'js/ui/contacts.js',
  'js/ui/orgs.js',
  'js/ui/auth.js',
  'js/ui/calendar.js',
  'js/ui/emails.js',
  'js/ui/prefs.js',
  'js/ui/shared.js',
  'js/ui/history.js',
  'js/ui/mentions.js',
  'js/ui/files.js',
  'js/ui/deal.js',
  'js/ui/sales.js',
  'js/ui/mailboxes.js',
  'js/ui/chat.js',
  'js/chat.js',
  'js/data/chat_rules.js',
  'js/ui/postfach.js',
  'js/ui/activities.js',
  'js/ui/tiles.js',
  'js/ui/search.js',
  'js/ui/sidebar.js',
  'js/ui/claude.js',
  'js/ui/intern.js',
  'js/ui/templates.js',
  'js/ui/termine.js',
  'js/ui/leadkosten.js',
  'js/ui/report.js',
  'js/ui/meetingdeals.js',
  'js/ui/zeiten.js',
  'js/ui/angebote.js',
  'js/update.js',
  'js/version.js',
  'js/autorefresh.js',
  'js/push.js',
  'js/install.js',
  'js/i18n.js',
  'js/i18n/en.js',
  'js/i18n/en-base.js',
  'js/i18n/en-intern.js',
  'js/i18n/en-transcripts.js',
  'js/i18n/en-calls.js',
  'js/i18n/en-ads.js',
  'js/i18n/en-report.js',
  'js/i18n/en-zeiten.js',
  'js/i18n/en-katalog.js',
  'js/i18n/en-angebote.js',
  'js/i18n/en-design.js',
  'js/i18n/en-meetingdeals.js',
  'js/i18n/en-board.js',
  'js/i18n/en-comm.js',
  'js/i18n/en-more.js',
  'js/errorlog.js',
  'js/lib/net.js',
  'js/lib/sync.js',
  'js/lib/website.js',
  'js/ui/cardmails.js',
  'js/ui/systemwache.js',
  'js/ui/website.js',
  'js/i18n/en-system.js',
  'js/i18n/en-website.js',
  'vendor/htm/preact/standalone.module.js',
  'vendor/@supabase/supabase-js/supabase.js',
  'vendor/dompurify/purify.es.mjs',
  'fonts/Inter-Regular.woff2',
  'fonts/Inter-Medium.woff2',
  'fonts/Inter-SemiBold.woff2',
  'fonts/Inter-Bold.woff2',
  'img/logo-dunkel.svg',
  'img/logo-hell.svg',
  'img/wlan-boegen.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'icons/badge-96.png',
]

// Nicht im Speicher (neue Datei, die in FILES fehlt): höchstens so lange aufs Netz warten
const NETWORK_TIMEOUT_MS = 8000

// Datei der neuen Version holen: ?v=<Version> geht am Zwischenspeicher von GitHub Pages vorbei,
// cache: 'reload' am Zwischenspeicher des Browsers. Gespeichert wird unter dem Namen ohne ?v=.
async function fetchFresh(file) {
  const res = await fetch(new Request(file + (file.includes('?') ? '&' : '?') + 'v=' + VERSION, { cache: 'reload' }))
  if (!res.ok) throw new Error('Datei fehlt: ' + file)
  return res
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION)
      try {
        await Promise.all(FILES.map(async (file) => cache.put(file, await fetchFresh(file))))
        // Passt die geladene Fassung zu dieser sw.js? Sonst lieferte der Server noch alte Dateien.
        const hit = await cache.match('js/version.js')
        const text = hit ? await hit.text() : ''
        if (!text.includes("'" + VERSION + "'")) throw new Error('version.js passt nicht zu ' + VERSION)
      } catch (err) {
        // Halbe Fassung nie behalten: die alte bleibt aktiv, der Browser versucht es später neu
        await caches.delete(VERSION)
        throw err
      }
      await self.skipWaiting()
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Zeitüberschreitung')), ms)
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e))
    )
  })
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  // Nur eigene Dateien, nur GET. Supabase und alles Fremde gehen direkt ins Netz.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  // Die Versionsprüfung (update.js) und der Browser brauchen immer die echte sw.js
  if (url.pathname.endsWith('/sw.js')) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION)
      // Seitenaufruf (auch mit ?demo, ?authorization_id=…): immer die gespeicherte index.html
      const navigate = req.mode === 'navigate'
      const hit = navigate ? (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./')) : await cache.match(req, { ignoreSearch: true })
      if (hit) return hit
      try {
        const res = await withTimeout(fetch(req, { cache: 'no-cache' }), NETWORK_TIMEOUT_MS)
        if (res.ok) cache.put(req, res.clone())
        return res
      } catch {
        const old = await caches.match(req, { ignoreSearch: true })
        if (old) return old
        if (navigate) return (await caches.match('./')) || Response.error()
        return Response.error()
      }
    })()
  )
})

// ------------------------------------------------------------
// Mitteilungen aufs Handy (Web Push). Der Inhalt kommt verschlüsselt, der Browser entschlüsselt
// ihn selbst: { title, body, url, tag }. url ist ein Pfad in der App (#/chat/<Raum>).
// ------------------------------------------------------------
// Der Browser hat die Anmeldung beim Push-Dienst erneuert oder verworfen (Wunsch vom 23.12.2026):
// neu anmelden, wenn möglich, und offene Fenster bitten, den Eintrag im CRM aufzufrischen (push.js)
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const opts = event.oldSubscription && event.oldSubscription.options
        if (opts && opts.applicationServerKey) await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: opts.applicationServerKey })
      } catch (e) {
        // Ohne Schlüssel meldet sich die App beim nächsten Start selbst neu an
      }
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      list.forEach((c) => c.postMessage({ type: 'push-neu' }))
    })()
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = String(data.title || 'beQ CRM').slice(0, 120)
  const options = {
    body: String(data.body || 'Neue Nachricht').slice(0, 300),
    tag: String(data.tag || 'beq-crm'),
    renotify: true,
    icon: 'icons/icon-192.png',
    // Statusleiste von Android: einfarbig weiß auf durchsichtig, sonst nur ein weißes Quadrat
    badge: 'icons/badge-96.png',
    data: { url: typeof data.url === 'string' && data.url.startsWith('#/') ? data.url : '#/chat' },
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // Ist die App gerade im Vordergrund und zeigt genau diesen Chat, reicht die Nachricht dort
      const here = list.find((c) => c.visibilityState === 'visible' && c.focused && new URL(c.url).hash.split('?')[0] === options.data.url.split('?')[0])
      if (here && data.tag !== 'test') return
      return self.registration.showNotification(title, options)
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL('./' + ((event.notification.data && event.notification.data.url) || '#/chat'), self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope))
      if (open) {
        return open.focus().then((c) => (c && 'navigate' in c ? c.navigate(target) : null)).catch(() => self.clients.openWindow(target))
      }
      return self.clients.openWindow(target)
    })
  )
})
