// Schlichte Linien-Icons als SVG, einfarbig (Farbe kommt aus dem Text drumherum)
import { html } from './preact.js'

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  // Sales: Balken mit Grundlinie
  sales: 'M4 20h16M7 16v-4M12 16V8M17 16V5',
  board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
  // Meine Pipeline: Trichter
  pipeline: 'M3 5h18l-7 8v6l-4 2v-8z',
  meetings: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  // Eigene Pipeline in der Klappliste des Boards
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  contacts: 'M12 12.5a4.25 4.25 0 1 0 0-8.5 4.25 4.25 0 0 0 0 8.5zM4 21a8 8 0 0 1 16 0',
  orgs: 'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M2 21h20M8 8h3M8 12h3M8 16h3',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  // Glocke: Wiedervorlage
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0',
  alert: 'M12 3.5L2.5 20h19zM12 10v4.5M12 17.2v.3',
  // Griff zum Ziehen: sechs Punkte (runde Linienenden)
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  x: 'M6 6l12 12M18 6 6 18',
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  whatsapp: 'M3.5 20.5l1.4-4.3A8.5 8.5 0 1 1 8 19.3zM9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1a4 4 0 0 1-2-2l1-1-1-2z',
  linkedin: 'M4 4h16v16H4zM8 10.5V17M8 7.5v.01M12 17v-6.5M12 13.5a2.5 2.5 0 0 1 5 0V17',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  pin: 'M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v7',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a8 8 0 0 1 15 0',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  // Uhr starten und stoppen (Zeiterfassung)
  play: 'M8 5.5v13l10.5-6.5z',
  stop: 'M7 7h10v10H7z',
  back: 'M19 12H5M11 6l-6 6 6 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  chevron: 'M9 6l6 6-6 6',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  place: 'M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  reset: 'M4 4v6h6M5.5 15a7 7 0 1 0 1.2-7.4L4 10',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4.5-6.5',
  share: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 11.5-5.4M19 14v6M16 17h6',
  lockOpen: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  arrowOut: 'M7 17 17 7M8 7h9v9',
  arrowIn: 'M17 7 7 17M16 17H7V8',
  video: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  paperclip: 'M20 12.5l-7.8 7.8a5 5 0 0 1-7-7L13 5.5a3.3 3.3 0 0 1 4.7 4.7L10 17.9a1.7 1.7 0 0 1-2.4-2.4L15 8',
  chevronLeft: 'M15 6l-6 6 6 6',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  week: 'M4 5h16v15H4zM4 10h16M9.5 10v10M15 10v10',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  reply: 'M9 15 4 10l5-5M4 10h10a6 6 0 0 1 6 6v3',
  replyAll: 'M11 15 6 10l5-5M7 15 2 10l5-5M6 10h8a6 6 0 0 1 6 6v3',
  forward: 'M15 15l5-5-5-5M20 10H10a6 6 0 0 0-6 6v3',
  send: 'M4 12 20 4l-6 16-3-7-7-1zM11 13l9-9',
  inbox: 'M4 13h4l2 3h4l2-3h4M4 13l2.5-8h11l2.5 8v6H4z',
  // Gelesen und ungelesen (87_mail_gelesen.sql): offener Umschlag, Umschlag mit Punkt
  mailOpen: 'M4 10l8-5 8 5v9H4zM4 10l8 5 8-5',
  mailUnread: 'M14 6H4v12h16v-8M4 7l8 6 4.5-3.4M22 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  // Gesicht: Reaktion im Chat
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
  // Raute: offener Kanal im Chat
  hash: 'M5 9h14M5 15h14M10 4 8 20M16 4l-2 16',
  // Zwei Sprechblasen: Chat
  chat: 'M3 5h12v8H8l-3.5 3v-3H3zM18 9h3v8h-1.5v3L16 17h-5v-2.5',
  sync: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
  // Seite „beQ intern“: Kettenglied (Link), Blatt mit Ecke (Datei), Bild, Aufschlagbuch (Navigation)
  // Kopieren: zwei Blätter
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  // Speichern im Deal-Fenster (App Version 63): Diskette
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  link: 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1-1',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  book: 'M12 6.5C10 5 7 4.5 3 5v14c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5V20',
}

export function Icon({ name, size = 20, title, cls = '' }) {
  return html`<svg
    class=${'icon ' + cls}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden=${title ? undefined : 'true'}
    role=${title ? 'img' : undefined}
  >${title ? html`<title>${title}</title>` : null}<path d=${PATHS[name] || ''} /></svg>`
}
