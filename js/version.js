// Version dieser Fassung der App. Muss bei jeder Veröffentlichung gleich mit const VERSION in sw.js
// hochgezählt werden (die Prüfung vor dem Veröffentlichen vergleicht beide).
// Warum hier im Code und nicht nur in sw.js (Befund vom 15.12.2026, Merle hatte eine alte Fassung):
// update.js las die geladene Version früher beim Start aus sw.js im Netz. Kam die App selbst aus dem
// Zwischenspeicher (kurz kein Netz, Handy aufgeweckt), sw.js aber schon neu vom Server, hielt sich die
// alte Fassung für aktuell und lud nie neu. Jetzt weiß der Code selbst, welche Fassung er ist.
export const APP_VERSION = 'beqcrm-v107'
