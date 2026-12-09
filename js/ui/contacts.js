// Kontakte: Liste mit Suche und Filter, Kontaktseite, Formular
import { html, useState, useEffect } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { matches, telHref, waHref, webHref, fmtDateTime, fmtDate, fmtTimeRange, local, norm } from '../lib/util.js'
import {
  state,
  getPerson,
  getOrg,
  insert,
  update,
  remove,
  isOpen,
  meetingsOfPerson,
  allLabels,
  createCardChecked,
  confirmDialog,
  promptDialog,
  toast,
  eventsOfPerson,
  openDialog,
  isGuest,
  activitiesForPerson,
  activeMembers,
  member,
  memberName,
  myEmail,
  loadAltdaten,
} from '../store.js'
import { navigate, openCard, openEvent } from '../router.js'
import { EmailList, emailCount } from './emails.js'
import { ActivitySection } from './activities.js'
import { UnknownCallsTile } from './calls.js'
import { PageHead, Tile, Empty, Labels, TaskRow, Notes, Field, ListInput, LabelPicker, EntityPicker, Segmented, Avatar, CallLink, CallButton } from './common.js'
import { t, locale } from '../i18n.js'

// Beim Sortieren Titel wie „Dr.“ überspringen
const sortName = (name) => String(name || '').replace(/^(Dr\.|Prof\.)\s+/i, '')

// Seitenweise anzeigen: mit dem alten CRM sind es mehrere tausend Kontakte (29_altcrm.sql)
const PAGE = 100

// Herkünfte, die häufigste zuerst
function allSources() {
  const count = new Map()
  state.db.persons.forEach((p) => p.herkunft && count.set(p.herkunft, (count.get(p.herkunft) || 0) + 1))
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map(([s]) => s)
}

export function ContactsList() {
  const [query, setQuery] = useState('')
  const [label, setLabel] = useState('')
  const [source, setSource] = useState('')
  const [scope, setScope] = useState(local.get('beqcrm-contacts-scope', 'alle'))
  const [sort, setSort] = useState(local.get('beqcrm-contacts-sort', 'name'))
  const [limit, setLimit] = useState(PAGE)
  const me = norm(myEmail())
  const guest = isGuest()
  const list = state.db.persons
    .filter((p) => guest || scope !== 'meine' || norm(p.betreuer) === me)
    .filter((p) => !label || (p.labels || []).includes(label))
    .filter((p) => !source || p.herkunft === source)
    .filter((p) => matches(query, p.name, (getOrg(p.org_id) || {}).name, p.emails, p.phones, p.position))
    .sort((a, b) => (sort === 'name' ? sortName(a.name).localeCompare(sortName(b.name), 'de') : String(b.updated_at).localeCompare(String(a.updated_at))))
  // Neue Suche oder neuer Filter: wieder ab der ersten Seite
  useEffect(() => setLimit(PAGE), [query, label, source, scope, sort])
  const sources = allSources()

  return html`<div class="page">
    <${PageHead}
      kicker=${t('Adressbuch')}
      title=${t('Kontakte')}
      actions=${html`<a class="btn btn-primary" href="#/kontakte/neu"><${Icon} name="plus" size=${18} /> ${t('Neuer Kontakt')}</a>`}
    />
    ${!guest && html`<${UnknownCallsTile} />`}
    <div class="list-filters">
      <label class="search">
        <${Icon} name="search" size=${18} />
        <input type="search" value=${query} placeholder=${t('Suchen: Name, Firma, E-Mail, Telefon')} aria-label=${t('Kontakte durchsuchen')} onInput=${(e) => setQuery(e.target.value)} />
      </label>
      ${!guest &&
      html`<${Segmented}
        label=${t('Betreuer')}
        value=${scope}
        onChange=${(v) => {
          setScope(v)
          local.set('beqcrm-contacts-scope', v)
        }}
        options=${[
          { value: 'meine', label: t('Meine') },
          { value: 'alle', label: t('Alle') },
        ]}
      />`}
      <select value=${label} aria-label="Label" onChange=${(e) => setLabel(e.target.value)}>
        <option value="">${t('Alle Labels')}</option>
        ${allLabels().map((l) => html`<option value=${l}>${l}</option>`)}
      </select>
      ${sources.length > 0 &&
      html`<select value=${source} aria-label=${t('Herkunft')} onChange=${(e) => setSource(e.target.value)}>
        <option value="">${t('Alle Herkünfte')}</option>
        ${sources.map((s) => html`<option value=${s}>${s}</option>`)}
      </select>`}
      <${Segmented}
        label=${t('Sortierung')}
        value=${sort}
        onChange=${(v) => {
          setSort(v)
          local.set('beqcrm-contacts-sort', v)
        }}
        options=${[
          { value: 'name', label: 'Name' },
          { value: 'recent', label: t('Zuletzt geändert') },
        ]}
      />
    </div>
    <p class="muted small list-count">${list.length === 1 ? t('1 Kontakt') : t('{n} Kontakte', { n: list.length.toLocaleString(locale()) })}</p>
    ${list.length
      ? html`<ul class="row-list">
          ${list.slice(0, limit).map((p) => {
            const org = getOrg(p.org_id)
            // Hörer neben der Zeile, nicht darin (kein Link im Link, Nachtrag „Anrufen“)
            return html`<li key=${p.id} class="row-with-call">
              <a class="row-link" href=${'#/kontakte/' + p.id}>
                <${Avatar} name=${p.name} size="md" />
                <span class="row-main">
                  <span class="row-title">${p.name}</span>
                  <span class="row-meta">
                    ${[p.position, org && org.name].filter(Boolean).join(' · ')}
                    <${Labels} labels=${p.labels} />
                  </span>
                </span>
                <${Icon} name="chevron" size=${18} cls="row-chevron" />
              </a>
              <${CallLink} name=${p.name} phones=${p.phones} personId=${p.id} />
            </li>`
          })}
        </ul>
        ${list.length > limit &&
        html`<button type="button" class="link-btn list-more" onClick=${() => setLimit(limit + PAGE)}>
          ${t('Weitere {n} anzeigen (noch {rest})', { n: Math.min(PAGE, list.length - limit), rest: (list.length - limit).toLocaleString(locale()) })}
        </button>`}`
      : html`<${Empty}>${query || label || source ? t('Keine Kontakte gefunden.') : scope === 'meine' && !guest ? t('Du betreust noch keine Kontakte. Unter „Alle“ siehst du alle.') : t('Noch keine Kontakte.')}<//>`}
  </div>`
}

// Betreuer des Kontakts (29_altcrm.sql): wer im Team ihn betreut. Gäste sehen nur den Namen.
function BetreuerField({ person }) {
  const current = norm(person.betreuer)
  if (isGuest()) return current ? html`<p class="muted small betreuer-line">${t('Betreut von {name}', { name: memberName(current) })}</p>` : null
  const team = activeMembers()
  const known = !current || team.some((m) => norm(m.email) === current)
  return html`<label class="betreuer-line">
    <span class="muted small">${t('Betreut von')}</span>
    <select
      value=${current}
      aria-label=${t('Betreuer')}
      onChange=${(e) => update('persons', person.id, { betreuer: e.target.value || null })}
    >
      <option value="">${t('[niemand]')}</option>
      ${!known && html`<option value=${current}>${memberName(current) || current} ${t('(nicht mehr im Team)')}</option>`}
      ${team.map((m) => html`<option value=${norm(m.email)}>${norm(m.email) === norm(myEmail()) ? m.name + ' ' + t('(ich)') : m.name}</option>`)}
    </select>
  </label>`
}

// Block aus dem alten CRM: erst beim Aufklappen laden (lange Texte, 29_altcrm.sql). Als Text,
// nie als HTML.
function OldCrmData({ person }) {
  // undefined: noch nicht geladen, '' : gibt es nicht, null: Fehler
  const [text, setText] = useState(undefined)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let current = true
    setText(undefined)
    setOpen(false)
    if (!isGuest()) loadAltdaten(person.id).then((txt) => current && setText(txt))
    return () => {
      current = false
    }
  }, [person.id])
  if (isGuest() || !text) return null
  return html`<${Tile} title=${t('Aus dem alten CRM')}>
    <button type="button" class="link-btn" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      ${open ? t('Ausblenden') : t('Anzeigen')}
    </button>
    ${open && html`<div class="old-crm">${text}</div>`}
  <//>`
}

// Nächste und letzte Termine mit diesem Kontakt
function EventsOfPerson({ personId }) {
  const all = eventsOfPerson(personId)
  const now = new Date().toISOString()
  const next = all.filter((e) => (e.end_at || e.start_at) >= now).slice(0, 3)
  const last = all.filter((e) => (e.end_at || e.start_at) < now).reverse().slice(0, 3)
  const row = (e) => html`<li key=${e.id}>
    <button type="button" class="mini-event" onClick=${() => openEvent(e.id)}>
      <span class="mm-title">${e.title || t('(ohne Titel)')}</span>
      <span class="mm-meta">${fmtDate(e.start_at)}, ${fmtTimeRange(e.start_at, e.end_at, e.all_day)}</span>
    </button>
  </li>`
  return html`<${Tile} title=${t('Termine')} count=${all.length}>
    ${!all.length && html`<${Empty}>${t('Keine Termine mit diesem Kontakt.')}<//>`}
    ${next.length > 0 && html`<h3 class="group-title">${t('Nächste')}</h3><ul class="meeting-mini">${next.map(row)}</ul>`}
    ${last.length > 0 && html`<h3 class="group-title">${t('Letzte')}</h3><ul class="meeting-mini">${last.map(row)}</ul>`}
  <//>`
}

export function ContactDetail({ id }) {
  const p = getPerson(id)
  if (!p) {
    return html`<div class="page"><${PageHead} kicker=${t('Kontakt')} title=${t('Nicht gefunden')} back=${{ href: '#/kontakte', label: t('Alle Kontakte') }} />
      <${Empty}>${t('Diesen Kontakt gibt es nicht mehr.')}<//></div>`
  }
  const org = getOrg(p.org_id)
  const cards = state.db.cards.filter((c) => c.person_id === p.id && isOpen(c))
  const meetings = meetingsOfPerson(p.id)
  // Für die Knöpfe oben die erste Nummer, die sich wählen lässt (siehe parsePhone in util.js)
  const phone = (p.phones || []).find((x) => telHref(x))
  const waPhone = (p.phones || []).find((x) => waHref(x))
  const email = (p.emails || [])[0]

  const del = async () => {
    const ok = await confirmDialog({
      title: t('Kontakt löschen?'),
      text: t('„{name}“ und alle Notizen dazu sind danach weg. Deals und Meetings bleiben, nur ohne diesen Kontakt.', { name: p.name }),
      confirmLabel: t('Löschen'),
      danger: true,
    })
    if (!ok) return
    navigate('/kontakte')
    await remove('persons', p.id)
    toast(t('Kontakt gelöscht'))
  }
  const newTask = async () => {
    const title = await promptDialog({ title: t('Neuer Deal zu {name}', { name: p.name }), label: t('Titel'), confirmLabel: t('Anlegen') })
    if (!title) return
    const card = await createCardChecked({ title, person_id: p.id, org_id: p.org_id, kind: 'todo', assignee: state.me && state.me.email })
    if (card) openCard(card.id)
  }

  return html`<div class="page">
    <${PageHead}
      kicker=${t('Kontakt')}
      title=${p.name}
      back=${{ href: '#/kontakte', label: t('Alle Kontakte') }}
      actions=${html`<a class="btn" href=${'#/kontakte/' + p.id + '/bearbeiten'}><${Icon} name="edit" size=${16} /> ${t('Bearbeiten')}</a>
        <button type="button" class="btn btn-danger-text" onClick=${del}><${Icon} name="trash" size=${16} /> ${t('Löschen')}</button>`}
    />
    <div class="detail-meta">
      ${p.position && html`<span>${p.position}</span>`}
      ${org && html`<a class="meta-item" href=${'#/firmen/' + org.id}><${Icon} name="orgs" size=${16} /> ${org.name}</a>`}
      ${p.herkunft && html`<span class="meta-item">${t('Herkunft: {source}', { source: p.herkunft })}</span>`}
    </div>
    <${BetreuerField} person=${p} />
    <div class="detail-labels">
      ${isGuest()
        ? html`<${Labels} labels=${p.labels} />`
        : html`<${LabelPicker} value=${p.labels} inputId="person-label-inline" onChange=${(labels) => update('persons', p.id, { labels })} />`}
    </div>
    <div class="quick-actions">
      ${email && html`<button type="button" class="btn" onClick=${() => openDialog({ kind: 'new-event', guests: [email] })}><${Icon} name="calendar" size=${18} /> ${t('Termin einladen')}</button>`}
      ${phone && html`<${CallButton} cls="btn" phone=${phone} name=${p.name} personId=${p.id}><${Icon} name="phone" size=${18} /> ${t('Anrufen')}<//>`}
      ${email && html`<a class="btn" href=${'mailto:' + email}><${Icon} name="mail" size=${18} /> ${t('Mailen')}</a>`}
      ${waPhone && html`<a class="btn" href=${waHref(waPhone)} target="_blank" rel="noopener noreferrer"><${Icon} name="whatsapp" size=${18} /> WhatsApp</a>`}
    </div>
    <div class="detail-grid">
      <div class="col-main">
        <${Tile} title=${t('Offene Deals')} count=${cards.length} actions=${html`<button type="button" class="link-btn" onClick=${newTask}><${Icon} name="plus" size=${16} /> Deal</button>`}>
          ${cards.length ? html`<ul class="task-list">${cards.map((c) => html`<${TaskRow} card=${c} key=${c.id} />`)}</ul>` : html`<${Empty}>${t('Keine offenen Deals.')}<//>`}
        <//>
        ${!isGuest() && html`<${ActivitySection} list=${activitiesForPerson(p.id)} here="person" target=${{ person_id: p.id }} />`}
        <${Tile} title=${t('Notizen')}><${Notes} field="person_id" id=${p.id} /><//>
        <${Tile} title=${t('E-Mails')} count=${emailCount([p.id])}><${EmailList} personIds=${[p.id]} /><//>
      </div>
      <div class="col-side">
        <${Tile} title=${t('Kontaktdaten')}>
          <ul class="contact-data">
            ${(p.phones || []).map(
              (ph) => html`<li>
                ${telHref(ph)
                  ? html`<${CallButton} phone=${ph} name=${p.name} personId=${p.id}><${Icon} name="phone" size=${18} /> ${ph}<//>`
                  : html`<span class="contact-plain" title=${t('Diese Nummer lässt sich nicht automatisch wählen. Bitte unter „Bearbeiten“ prüfen.')}><${Icon} name="phone" size=${18} /> ${ph}</span>`}
                ${waHref(ph) && html`<a class="icon-btn small" href=${waHref(ph)} target="_blank" rel="noopener noreferrer" aria-label=${t('WhatsApp an {phone}', { phone: ph })} title="WhatsApp"><${Icon} name="whatsapp" size=${18} /></a>`}
              </li>`
            )}
            ${(p.emails || []).map((m) => html`<li><a href=${'mailto:' + m}><${Icon} name="mail" size=${18} /> ${m}</a></li>`)}
            ${p.linkedin_url && html`<li><a href=${webHref(p.linkedin_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="linkedin" size=${18} /> LinkedIn</a></li>`}
            ${addressLine(p) && html`<li class="contact-plain contact-address"><${Icon} name="orgs" size=${18} /> ${addressLine(p)}</li>`}
            <li class="muted small contact-anrede">${p.anrede === 'du' ? t('Anrede: Du') : p.anrede === 'sie' ? t('Anrede: Sie') : t('Anrede: noch nicht gefragt')}</li>
          </ul>
          ${!(p.phones || []).length && !(p.emails || []).length && !p.linkedin_url && html`<${Empty}>${t('Noch keine Kontaktdaten.')}<//>`}
        <//>
        <${EventsOfPerson} personId=${p.id} />
        <${OldCrmData} person=${p} />
        <${Tile} title="Meetings" count=${meetings.length}>
          ${meetings.length
            ? html`<ul class="meeting-mini">${meetings.map((m) => html`<li key=${m.id}><a href=${'#/meetings/' + m.id}><span class="mm-title">${m.title}</span><span class="mm-meta">${fmtDateTime(m.held_at)}</span></a></li>`)}</ul>`
            : html`<${Empty}>${t('Noch keine Meetings.')}<//>`}
        <//>
      </div>
    </div>
  </div>`
}

const ADDRESS_KEYS = ['anrede', 'strasse', 'plz', 'ort', 'land']
// Anschrift in einer Zeile, leer heißt keine
export const addressLine = (p) => [p.strasse, [p.plz, p.ort].filter(Boolean).join(' '), p.land].filter(Boolean).join(', ')

export function ContactForm({ id }) {
  const existing = id ? getPerson(id) : null
  const presetOrg = new URLSearchParams(location.hash.split('?')[1] || '').get('firma')
  const [form, setForm] = useState(() => ({
    name: existing ? existing.name : '',
    position: existing ? existing.position || '' : '',
    org_id: existing ? existing.org_id : presetOrg || null,
    emails: existing ? [...(existing.emails || [])] : [''],
    phones: existing ? [...(existing.phones || [])] : [''],
    linkedin_url: existing ? existing.linkedin_url || '' : '',
    labels: existing ? [...(existing.labels || [])] : [],
    // Neuer Kontakt: betreut von der Person, die ihn anlegt
    betreuer: existing ? existing.betreuer || '' : isGuest() ? '' : norm(myEmail()),
    herkunft: existing ? existing.herkunft || '' : '',
    // Anrede und Anschrift (80_angebote_vorbereitung.sql), für Angebote. Anrede leer heißt noch nicht gefragt.
    anrede: existing ? existing.anrede || '' : '',
    strasse: existing ? existing.strasse || '' : '',
    plz: existing ? existing.plz || '' : '',
    ort: existing ? existing.ort || '' : '',
    land: existing ? existing.land || '' : '',
  }))
  const [saving, setSaving] = useState(false)
  const set = (patch) => setForm({ ...form, ...patch })
  if (id && !existing) return html`<div class="page"><${Empty}>${t('Diesen Kontakt gibt es nicht mehr.')}<//></div>`

  const save = async (e) => {
    e.preventDefault()
    if (!form.name.trim() || saving) return
    setSaving(true)
    const row = {
      name: form.name.trim(),
      position: form.position.trim() || null,
      org_id: form.org_id || null,
      emails: form.emails.map((x) => x.trim()).filter(Boolean),
      phones: form.phones.map((x) => x.trim()).filter(Boolean),
      linkedin_url: form.linkedin_url.trim() || null,
      labels: form.labels,
      ...(isGuest() ? {} : { betreuer: form.betreuer || null, herkunft: form.herkunft.trim() || null }),
    }
    // Neue Felder nur mitschicken, wenn etwas drinsteht oder schon etwas gespeichert war
    for (const k of ADDRESS_KEYS) {
      const v = String(form[k] || '').trim() || null
      if (v !== null || (existing && existing[k])) row[k] = v
    }
    const saved = existing ? await update('persons', existing.id, row) : await insert('persons', row)
    setSaving(false)
    if (saved) {
      toast(existing ? t('Kontakt gespeichert') : t('Kontakt angelegt'))
      navigate('/kontakte/' + saved.id)
    }
  }

  const back = existing ? '#/kontakte/' + existing.id : '#/kontakte'
  return html`<div class="page page-narrow">
    <${PageHead} kicker=${existing ? t('Kontakt bearbeiten') : t('Kontakte')} title=${existing ? existing.name : t('Neuer Kontakt')} back=${{ href: back, label: t('Zurück') }} />
    <form class="form" onSubmit=${save}>
      <${Field} label="Name" htmlFor="p-name">
        <input id="p-name" value=${form.name} required autocomplete="off" onInput=${(e) => set({ name: e.target.value })} />
      <//>
      <div class="field-grid">
        <${Field} label="Position" htmlFor="p-position">
          <input id="p-position" value=${form.position} onInput=${(e) => set({ position: e.target.value })} />
        <//>
        <${Field} label=${t('Firma')} htmlFor="p-org">
          <${EntityPicker} kind="org" inputId="p-org" value=${form.org_id} onChange=${(v) => set({ org_id: v })} placeholder=${t('Firma suchen oder neu anlegen')} />
        <//>
      </div>
      <${Field} label=${t('E-Mail-Adressen')} htmlFor="p-email">
        <${ListInput} idPrefix="p-email" values=${form.emails} type="email" placeholder=${t('name@firma.de')} addLabel=${t('Weitere E-Mail')} onChange=${(emails) => set({ emails })} />
      <//>
      <${Field} label=${t('Telefonnummern')} htmlFor="p-phone">
        <${ListInput} idPrefix="p-phone" values=${form.phones} type="tel" placeholder="+49 …" addLabel=${t('Weitere Nummer')} onChange=${(phones) => set({ phones })} />
      <//>
      <${Field} label=${t('Anrede')} htmlFor="p-anrede" hint=${t('Für Angebote nötig. Bitte nicht raten, sondern fragen.')}>
        <select id="p-anrede" value=${form.anrede} onChange=${(e) => set({ anrede: e.target.value })}>
          <option value="">${t('[noch nicht gefragt]')}</option>
          <option value="sie">${t('Sie')}</option>
          <option value="du">${t('Du')}</option>
        </select>
      <//>
      <${Field} label=${t('Straße und Hausnummer')} htmlFor="p-strasse">
        <input id="p-strasse" value=${form.strasse} autocomplete="off" onInput=${(e) => set({ strasse: e.target.value })} />
      <//>
      <div class="field-grid field-grid-3">
        <${Field} label=${t('PLZ')} htmlFor="p-plz"><input id="p-plz" value=${form.plz} autocomplete="off" onInput=${(e) => set({ plz: e.target.value })} /><//>
        <${Field} label=${t('Ort')} htmlFor="p-ort"><input id="p-ort" value=${form.ort} autocomplete="off" onInput=${(e) => set({ ort: e.target.value })} /><//>
        <${Field} label=${t('Land')} htmlFor="p-land"><input id="p-land" value=${form.land} autocomplete="off" placeholder=${t('zum Beispiel Deutschland')} onInput=${(e) => set({ land: e.target.value })} /><//>
      </div>
      <${Field} label="LinkedIn" htmlFor="p-linkedin">
        <input id="p-linkedin" type="url" value=${form.linkedin_url} placeholder="https://www.linkedin.com/in/…" onInput=${(e) => set({ linkedin_url: e.target.value })} />
      <//>
      <${Field} label="Labels">
        <${LabelPicker} value=${form.labels} inputId="person-label" onChange=${(labels) => set({ labels })} />
      <//>
      ${!isGuest() &&
      html`<div class="field-grid">
        <${Field} label=${t('Betreut von')} htmlFor="p-betreuer">
          <select id="p-betreuer" value=${form.betreuer} onChange=${(e) => set({ betreuer: e.target.value })}>
            <option value="">${t('[niemand]')}</option>
            ${form.betreuer && !activeMembers().some((m) => norm(m.email) === form.betreuer) && html`<option value=${form.betreuer}>${memberName(form.betreuer)} ${t('(nicht mehr im Team)')}</option>`}
            ${activeMembers().map((m) => html`<option value=${norm(m.email)}>${m.name}</option>`)}
          </select>
        <//>
        <${Field} label=${t('Herkunft')} htmlFor="p-herkunft">
          <input id="p-herkunft" value=${form.herkunft} placeholder=${t('zum Beispiel Messe, Empfehlung')} onInput=${(e) => set({ herkunft: e.target.value })} />
        <//>
      </div>`}
      <div class="form-actions">
        <a class="btn" href=${back}>${t('Abbrechen')}</a>
        <button type="submit" class="btn btn-primary" disabled=${!form.name.trim() || saving}>${existing ? t('Speichern') : t('Kontakt anlegen')}</button>
      </div>
    </form>
  </div>`
}
