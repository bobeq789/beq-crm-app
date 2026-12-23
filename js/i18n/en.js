// Englisches Wörterbuch: deutscher Ausgangstext → englischer Text. Je Bereich eine Datei, damit
// Änderungen übersichtlich bleiben. Die Begriffe stehen oben in js/i18n.js.
import { EN_BASE } from './en-base.js'
import { EN_BOARD } from './en-board.js'
import { EN_COMM } from './en-comm.js'
import { EN_MORE } from './en-more.js'
import { EN_INTERN } from './en-intern.js'
import { EN_TRANSCRIPTS } from './en-transcripts.js'
import { EN_CALLS } from './en-calls.js'
import { EN_ADS } from './en-ads.js'
import { EN_REPORT } from './en-report.js'
import { EN_DESIGN } from './en-design.js'
import { EN_MEETINGDEALS } from './en-meetingdeals.js'
import { EN_ZEITEN } from './en-zeiten.js'
import { EN_KATALOG } from './en-katalog.js'
import { EN_ANGEBOTE } from './en-angebote.js'
import { EN_SYSTEM } from './en-system.js'
import { EN_WEBSITE } from './en-website.js'

export const EN = { ...EN_WEBSITE, ...EN_SYSTEM, ...EN_ANGEBOTE, ...EN_KATALOG, ...EN_ZEITEN, ...EN_MEETINGDEALS, ...EN_DESIGN, ...EN_ADS, ...EN_REPORT, ...EN_CALLS, ...EN_TRANSCRIPTS, ...EN_INTERN, ...EN_BASE, ...EN_BOARD, ...EN_COMM, ...EN_MORE }
