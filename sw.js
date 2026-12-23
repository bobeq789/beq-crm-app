// Service Worker des beQ CRM
// Hält die App-Dateien vor, damit die App schnell startet und auch bei schlechtem Netz aufgeht.
// Fragt immer zuerst das Netz, damit Updates sofort ankommen.
// Anfragen an Supabase (andere Adresse) laufen nie über den Cache.
// Zeigt Mitteilungen aus dem Chat an (34_chat_push.sql, Edge Function „chat-push“) und öffnet beim
// Antippen die App an der richtigen Stelle.
const VERSION = 'beqcrm-v110'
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
  'vendor/htm/preact/standalone.module.js',
  'vendor/@supabase/supabase-js/supabase.js',
  'vendor/dompurify/purify.es.mjs',
  'fonts/Jost-Regular.ttf',
  'fonts/Jost-Medium.ttf',
  'fonts/Jost-SemiBold.ttf',
  'fonts/Jost-Bold.ttf',
  'img/logo-dunkel.svg',
  'img/logo-hell.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'icons/badge-96.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  // Nur eigene Dateien, nur GET. Supabase und alles Fremde gehen direkt ins Netz.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  // „no-cache“: immer kurz beim Server nachfragen (ETag, meist nur „304 unverändert“). Sonst hält der
  // Browser Dateien von GitHub Pages bis zu 10 Minuten (max-age=600) und zeigt nach dem
  // Veröffentlichen noch die alte Fassung (gefunden am 24.11.2026).
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(VERSION).then((cache) => cache.put(req, copy))
        }
        return res
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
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
