// Seite „beQ intern“ (48_intern.sql, Wunsch vom 02.12.2026): kleines Intranet für das Team.
// Links und Dateien, nach denen immer wieder gefragt wird, als Kacheln nach Bereich, mit Suche,
// Klappliste „Bereich“ und Umschalter „Alle, Links, Dateien“ (je Gerät gemerkt).
// Lesen alle im Team, pflegen nur Admins (Dialog „Eintrag hinzufügen“ und „Bearbeiten“).
// Gäste sehen die Seite nicht (main.js, Regeln in der Datenbank).
import { html, useState, useEffect, useRef } from '../lib/preact.js'
import { Icon } from '../lib/icons.js'
import { local, matches, fmtDate, fmtSize } from '../lib/util.js'
import { fitJpeg } from '../lib/image.js'
import { PageHead, Segmented, Modal, Field, Empty } from './common.js'
import {
  state,
  isSuperAdmin,
  loadIntern,
  internImageUrl,
  saveInternEntry,
  deleteInternEntry,
  openInternFile,
  confirmDialog,
  toast,
  errorText,
  INTERN_AREAS,
  MAX_FILE_BYTES,
} from '../store.js'
import { t } from '../i18n.js'

const ART_KEY = 'beqcrm-intern-art'
const NO_AREA = '\u0000'

// Domain eines Links ohne „www.“, für die Kachel
export function linkDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

// Wann die Datei hochgeladen wurde: aus dem Pfad <Eintrag>/<Zeit>-<Name>, sonst updated_at
export function fileUpdatedAt(entry) {
  const m = /\/([0-9]{10,20})-/.exec(entry.datei_pfad || '')
  return m ? new Date(Number(m[1])).toISOString() : entry.updated_at
}

// Bereiche in fester Reihenfolge: zuerst die Vorschläge, dann weitere alphabetisch, ohne Bereich zuletzt
function areaOrder(a, b) {
  if (a === b) return 0
  if (a === NO_AREA) return 1
  if (b === NO_AREA) return -1
  const ia = INTERN_AREAS.indexOf(a)
  const ib = INTERN_AREAS.indexOf(b)
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  return a.localeCompare(b, 'de')
}
// „Name.pdf · 248 KB · aktualisiert am Mo., 30. Nov.“
function fileMeta(entry) {
  const parts = [entry.datei_name]
  if (entry.datei_groesse != null) parts.push(fmtSize(entry.datei_groesse))
  parts.push(t('aktualisiert am {date}', { date: fmtDate(fileUpdatedAt(entry)) }))
  return parts.filter(Boolean).join(' · ')
}
const entryOrder = (a, b) => (a.sort ?? 1e9) - (b.sort ?? 1e9) || a.titel.localeCompare(b.titel, 'de')

export function InternPage() {
  const [query, setQuery] = useState('')
  const [area, setArea] = useState('')
  const [art, setArt] = useState(local.get(ART_KEY, 'alle'))
  const [editing, setEditing] = useState(null)
  // Schreiben nur Super-Admins (52_intern_super_admin.sql), alle anderen im Team lesen
  const admin = isSuperAdmin()
  const { list, missing } = state.intern

  useEffect(() => {
    loadIntern()
  }, [])

  const all = list || []
  const areas = [...new Set(all.map((e) => e.bereich || NO_AREA))].sort(areaOrder)
  const shown = all
    .filter((e) => art === 'alle' || (art === 'links' ? e.art === 'link' : e.art === 'datei'))
    .filter((e) => !area || (e.bereich || NO_AREA) === area)
    .filter((e) => matches(query, e.titel, e.beschreibung, e.bereich, e.stichworte, e.datei_name, e.url ? linkDomain(e.url) : ''))
  const groups = [...new Set(shown.map((e) => e.bereich || NO_AREA))].sort(areaOrder).map((a) => ({
    area: a,
    items: shown.filter((e) => (e.bereich || NO_AREA) === a).sort(entryOrder),
  }))

  const addButton = admin && !missing && html`<button type="button" class="btn btn-primary" onClick=${() => setEditing({})}>
    <${Icon} name="plus" size=${18} /> ${t('Eintrag hinzufügen')}
  </button>`

  let body
  if (missing) body = html`<${Empty}>${t('Diese Seite ist noch nicht eingerichtet (48_intern.sql). Bitte beim Admin melden.')}<//>`
  else if (list === null) body = html`<p class="muted">${t('Wird geladen …')}</p>`
  else if (!all.length)
    body = html`<div class="intern-empty">
      <${Icon} name="book" size=${36} />
      <p><strong>${t('Noch keine Einträge.')}</strong></p>
      <p>${admin ? t('Leg Links und Dateien an, nach denen oft gefragt wird, zum Beispiel den gemeinsamen Datenraum oder den Signaturersteller.') : t('Sobald Links oder Dateien eingetragen sind, stehen sie hier.')}</p>
      ${addButton}
    </div>`
  else if (!shown.length) body = html`<${Empty}>${t('Nichts gefunden. Probier ein anderes Wort oder „Alle Bereiche“.')}<//>`
  else
    // Bereiche nebeneinander (am Rechner zwei oder drei Spalten), Überschrift als Navy-Balken
    body = html`<div class="intern-groups">
      ${groups.map(
        (g) => html`<section class="intern-group" key=${g.area}>
          <h2 class="intern-group-head"><span class="intern-group-name">${g.area === NO_AREA ? t('Ohne Bereich') : g.area}</span> <span class="intern-group-count">${g.items.length}</span></h2>
          <ul class="intern-grid">
            ${g.items.map((e) => html`<${InternTile} key=${e.id} entry=${e} admin=${admin} onEdit=${() => setEditing(e)} />`)}
          </ul>
        </section>`
      )}
    </div>`

  return html`<div class="page intern-page">
    <${PageHead} kicker=${t('Links und Dateien')} title=${t('beQ intern')} actions=${all.length > 0 ? addButton : null} />
    ${!missing &&
    all.length > 0 &&
    html`<div class="list-filters">
      <label class="search">
        <${Icon} name="search" size=${18} />
        <input type="search" value=${query} placeholder=${t('Suchen: Titel, Beschreibung, Stichwort')} aria-label=${t('beQ intern durchsuchen')} onInput=${(e) => setQuery(e.target.value)} />
      </label>
      <select value=${area} aria-label=${t('Bereich')} onChange=${(e) => setArea(e.target.value)}>
        <option value="">${t('Alle Bereiche')}</option>
        ${areas.map((a) => html`<option value=${a}>${a === NO_AREA ? t('Ohne Bereich') : a}</option>`)}
      </select>
      <${Segmented}
        label=${t('Art')}
        value=${art}
        onChange=${(v) => {
          setArt(v)
          local.set(ART_KEY, v)
        }}
        options=${[
          { value: 'alle', label: t('Alle') },
          { value: 'links', label: t('Links') },
          { value: 'dateien', label: t('Dateien') },
        ]}
      />
    </div>`}
    ${body}
    ${editing && html`<${InternForm} entry=${editing.id ? editing : null} onClose=${() => setEditing(null)} />`}
  </div>`
}

function InternTile({ entry, admin, onEdit }) {
  const [details, setDetails] = useState(false)
  const img = internImageUrl(entry.bild_pfad)
  const isLink = entry.art === 'link'
  // Datei mit zusätzlichem Link (88_intern_datei_link.sql): eine Kachel, ein Klick öffnet ein
  // Fenster mit Erklärung, PDF und Link (Wunsch vom 21.12.2026, nicht je Teil eine Kachel)
  const both = !isLink && !!entry.url
  const inner = html`<div class="intern-thumb">
      ${img ? html`<img src=${img} alt="" loading="lazy" />` : html`<${Icon} name=${isLink ? 'link' : 'file'} size=${36} />`}
    </div>
    <div class="intern-body">
      <span class="intern-title">${entry.titel}</span>
      ${entry.beschreibung && html`<span class="intern-desc">${entry.beschreibung}</span>`}
      <span class="intern-meta">
        ${isLink
          ? html`<${Icon} name="external" size=${14} /> <span class="intern-meta-text">${linkDomain(entry.url)}</span>`
          : both
            ? html`<${Icon} name="file" size=${14} /> <span class="intern-meta-text">${t('Datei und Online-Ansicht')}</span>`
            : html`<${Icon} name="file" size=${14} /> <span class="intern-meta-text">${fileMeta(entry)}</span>`}
      </span>
    </div>`
  return html`<li class=${admin ? 'intern-tile can-edit' : 'intern-tile'}>
    ${isLink
      ? html`<a class="intern-open" href=${entry.url} target="_blank" rel="noopener noreferrer" title=${t('Öffnet in einem neuen Tab')}>${inner}</a>`
      : both
        ? html`<button type="button" class="intern-open" onClick=${() => setDetails(true)} title=${t('Öffnen')}>${inner}</button>`
        : html`<button type="button" class="intern-open" onClick=${() => openInternFile(entry)} title=${t('Datei öffnen')}>${inner}</button>`}
    ${admin &&
    html`<button type="button" class="icon-btn intern-edit" aria-label=${t('„{name}“ bearbeiten', { name: entry.titel })} title=${t('Bearbeiten')} onClick=${onEdit}>
      <${Icon} name="edit" size=${18} />
    </button>`}
    ${details &&
    html`<${InternDetails}
      entry=${entry}
      admin=${admin}
      onClose=${() => setDetails(false)}
      onEdit=${() => {
        setDetails(false)
        onEdit()
      }}
    />`}
  </li>`
}

// Fenster zu einem Eintrag mit Datei und Link: Erklärung, „PDF öffnen“ und „Online ansehen“
function InternDetails({ entry, admin, onClose, onEdit }) {
  const img = internImageUrl(entry.bild_pfad)
  const isPdf = /\.pdf$/i.test(entry.datei_name || '') || entry.datei_typ === 'application/pdf'
  return html`<${Modal}
    title=${entry.titel}
    onClose=${onClose}
    footer=${html`${admin &&
      html`<button type="button" class="btn intern-delete" onClick=${onEdit}><${Icon} name="edit" size=${16} /> ${t('Bearbeiten')}</button>`}
      <button type="button" class="btn" onClick=${onClose}>${t('Schließen')}</button>`}
  >
    <div class="intern-details">
      ${img && html`<img class="intern-details-img" src=${img} alt="" />`}
      ${entry.beschreibung && html`<p class="intern-details-text">${entry.beschreibung}</p>`}
      <div class="intern-details-actions">
        <button type="button" class="btn btn-primary" onClick=${() => openInternFile(entry)}>
          <${Icon} name="file" size=${16} /> ${isPdf ? t('PDF öffnen') : t('Datei öffnen')}
        </button>
        <a class="btn" href=${entry.url} target="_blank" rel="noopener noreferrer">
          <${Icon} name="external" size=${16} /> ${t('Online ansehen')}
        </a>
      </div>
      <p class="intern-details-meta muted">
        ${fileMeta(entry)}<br />
        ${t('Online ansehen öffnet {domain} in einem neuen Tab.', { domain: linkDomain(entry.url) })}
      </p>
    </div>
  <//>`
}

// Link-Adresse ergänzen: ohne Schema kommt https:// davor, http:// bleibt (die Datenbank lehnt es ab)
function normalizeUrl(raw) {
  const v = String(raw || '').trim()
  if (!v || /^[a-z][a-z0-9+.-]*:/i.test(v)) return v
  return 'https://' + v.replace(/^\/+/, '')
}

// Dialog zum Anlegen und Bearbeiten (nur Admins)
function InternForm({ entry, onClose }) {
  const [art, setArt] = useState(entry ? entry.art : 'link')
  const [titel, setTitel] = useState(entry ? entry.titel : '')
  const [beschreibung, setBeschreibung] = useState(entry ? entry.beschreibung || '' : '')
  const [url, setUrl] = useState(entry ? entry.url || '' : '')
  const [bereich, setBereich] = useState(entry ? entry.bereich || '' : '')
  const [stichworte, setStichworte] = useState(entry ? (entry.stichworte || []).join(', ') : '')
  const [sort, setSort] = useState(entry && entry.sort != null ? String(entry.sort) : '')
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef(null)
  const imageInput = useRef(null)
  const titleRef = useRef(null)

  useEffect(() => {
    if (titleRef.current) titleRef.current.focus()
  }, [])
  // Vorschau des neu gewählten Bildes als blob:-Adresse, beim Wechsel freigeben
  useEffect(() => {
    if (!image) return setImagePreview(null)
    const u = URL.createObjectURL(image)
    setImagePreview(u)
    return () => URL.revokeObjectURL(u)
  }, [image])

  const areas = [...new Set([...INTERN_AREAS, ...(state.intern.list || []).map((e) => e.bereich).filter(Boolean)])]
  const currentImage = imagePreview || (!removeImage && entry ? internImageUrl(entry.bild_pfad) : null)
  const hasImage = !!image || (!removeImage && !!(entry && entry.bild_pfad))
  const hasStoredFile = !!(entry && entry.art === 'datei' && entry.datei_pfad)

  const chooseFile = (f) => {
    if (!f) return
    if (f.size > MAX_FILE_BYTES) {
      setError(t('„{name}“ ist größer als 25 MB. Bitte verkleinern oder als Link eintragen.', { name: f.name }))
      return
    }
    setError('')
    setFile(f)
    if (!titel.trim()) setTitel(f.name.replace(/\.[^.]{1,8}$/, '').replace(/[_]+/g, ' '))
  }
  const chooseImage = async (f) => {
    if (!f) return
    try {
      setImage(await fitJpeg(f, 960))
      setRemoveImage(false)
      setError('')
    } catch {
      setError(t('Das Bild ließ sich nicht lesen. Bitte ein JPEG oder PNG wählen.'))
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const link = normalizeUrl(url)
    if (!titel.trim()) return setError(t('Bitte einen Titel eintragen.'))
    if (art === 'link' && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(link)) return setError(t('Bitte eine Link-Adresse mit https:// eintragen.'))
    if (art === 'datei' && !file && !hasStoredFile) return setError(t('Bitte eine Datei auswählen.'))
    if (art === 'datei' && link && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(link)) return setError(t('Bitte den zusätzlichen Link mit https:// eintragen.'))
    if (sort !== '' && !/^-?\d{1,6}$/.test(sort.trim())) return setError(t('Reihenfolge bitte als ganze Zahl.'))
    setBusy(true)
    setError('')
    try {
      await saveInternEntry(
        {
          id: entry ? entry.id : null,
          art,
          titel: titel.trim(),
          beschreibung: beschreibung.trim(),
          url: link,
          bereich: bereich.trim(),
          stichworte: stichworte.split(',').map((x) => x.trim()).filter(Boolean),
          sort: sort.trim(),
        },
        { file: art === 'datei' ? file : null, image, removeImage }
      )
      toast(entry ? t('Gespeichert') : t('Eintrag angelegt'))
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  const del = async () => {
    const yes = await confirmDialog({
      title: t('Eintrag löschen?'),
      text: t('„{name}“ ist danach für alle weg, mit Datei und Vorschaubild.', { name: entry.titel }),
      confirmLabel: t('Löschen'),
      danger: true,
    })
    if (!yes) return
    setBusy(true)
    try {
      await deleteInternEntry(entry)
      toast(t('Eintrag gelöscht'))
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return html`<${Modal}
    title=${entry ? t('Eintrag bearbeiten') : t('Eintrag hinzufügen')}
    onClose=${onClose}
    wide
    footer=${html`${entry &&
      html`<button type="button" class="btn btn-danger-text intern-delete" onClick=${del} disabled=${busy}>
        <${Icon} name="trash" size=${16} /> ${t('Löschen')}
      </button>`}
      <button type="button" class="btn" onClick=${onClose}>${t('Abbrechen')}</button>
      <button type="submit" form="intern-form" class="btn btn-primary" disabled=${busy}>${busy ? t('Wird gespeichert …') : t('Speichern')}</button>`}
  >
    <form id="intern-form" class="intern-form" onSubmit=${submit} novalidate>
      <${Field} label=${t('Art')}>
        <${Segmented}
          label=${t('Art')}
          value=${art}
          onChange=${(v) => {
            setArt(v)
            setError('')
          }}
          options=${[
            { value: 'link', label: t('Link') },
            { value: 'datei', label: t('Datei') },
          ]}
        />
      <//>
      <${Field} label=${t('Titel')} htmlFor="intern-titel">
        <input id="intern-titel" ref=${titleRef} value=${titel} maxlength="200" required onInput=${(e) => setTitel(e.target.value)} />
      <//>
      <${Field} label=${t('Beschreibung')} htmlFor="intern-beschreibung" hint=${t('Ein Satz, wofür das ist.')}>
        <textarea id="intern-beschreibung" rows="2" maxlength="2000" value=${beschreibung} onInput=${(e) => setBeschreibung(e.target.value)}></textarea>
      <//>
      ${art === 'link'
        ? html`<${Field} label=${t('Link-Adresse')} htmlFor="intern-url" hint=${t('Nur Adressen mit https://. Öffnet sich in einem neuen Tab.')}>
            <input id="intern-url" type="url" inputmode="url" placeholder="https://" value=${url} onInput=${(e) => setUrl(e.target.value)} />
          <//>`
        : html`<${Field} label=${t('Datei')} hint=${t('Bis 25 MB.')}>
            <div class="intern-file">
              ${file
                ? html`<span class="intern-file-name"><${Icon} name="file" size=${16} /> ${file.name} · ${fmtSize(file.size)}</span>`
                : hasStoredFile
                  ? html`<span class="intern-file-name"><${Icon} name="file" size=${16} /> ${entry.datei_name} · ${fmtSize(entry.datei_groesse)}</span>`
                  : html`<span class="muted">${t('Noch keine Datei ausgewählt.')}</span>`}
              <button type="button" class="btn" onClick=${() => fileInput.current && fileInput.current.click()} disabled=${busy}>
                <${Icon} name="paperclip" size=${16} /> ${hasStoredFile || file ? t('Neue Fassung hochladen') : t('Datei auswählen')}
              </button>
              <input
                ref=${fileInput}
                type="file"
                hidden
                aria-label=${t('Datei auswählen')}
                onChange=${(e) => {
                  chooseFile(e.target.files[0])
                  e.target.value = ''
                }}
              />
            </div>
            ${hasStoredFile && file && html`<p class="field-hint">${t('Beim Speichern ersetzt die neue Fassung die alte. Kachel und Link bleiben gleich.')}</p>`}
          <//>
          <${Field} label=${t('Zusätzlicher Link (optional)')} htmlFor="intern-url" hint=${t('Zum Beispiel die öffentliche Ansicht der Präsentation. Steht als „Online ansehen“ im Fenster der Kachel.')}>
            <input id="intern-url" type="url" inputmode="url" placeholder="https://" value=${url} onInput=${(e) => setUrl(e.target.value)} />
          <//>`}
      <div class="field-grid">
        <${Field} label=${t('Bereich')} htmlFor="intern-bereich">
          <input id="intern-bereich" list="intern-bereiche" value=${bereich} maxlength="60" placeholder=${t('zum Beispiel Vertrieb')} onInput=${(e) => setBereich(e.target.value)} />
          <datalist id="intern-bereiche">${areas.map((a) => html`<option value=${a} />`)}</datalist>
        <//>
        <${Field} label=${t('Reihenfolge')} htmlFor="intern-sort" hint=${t('Kleinere Zahl steht weiter vorn. Leer heißt nach Titel.')}>
          <input id="intern-sort" type="number" inputmode="numeric" step="1" value=${sort} onInput=${(e) => setSort(e.target.value)} />
        <//>
      </div>
      <${Field} label=${t('Stichworte')} htmlFor="intern-stichworte" hint=${t('Mit Komma trennen. Hilft bei der Suche.')}>
        <input id="intern-stichworte" value=${stichworte} placeholder=${t('zum Beispiel signatur, mail')} onInput=${(e) => setStichworte(e.target.value)} />
      <//>
      <${Field} label=${t('Vorschaubild')} hint=${t('Optional. Wird auf höchstens 960 Pixel verkleinert.')}>
        <div class="intern-image-edit">
          <div class="intern-thumb">${currentImage ? html`<img src=${currentImage} alt="" />` : html`<${Icon} name="image" size=${32} />`}</div>
          <div class="intern-image-actions">
            <button type="button" class="btn" onClick=${() => imageInput.current && imageInput.current.click()} disabled=${busy}>
              ${hasImage ? t('Anderes Bild') : t('Bild auswählen')}
            </button>
            ${hasImage &&
            html`<button
              type="button"
              class="btn btn-danger-text"
              disabled=${busy}
              onClick=${() => {
                setImage(null)
                setRemoveImage(true)
              }}
            >
              ${t('Bild entfernen')}
            </button>`}
            <input
              ref=${imageInput}
              type="file"
              accept="image/*"
              hidden
              aria-label=${t('Bild auswählen')}
              onChange=${(e) => {
                chooseImage(e.target.files[0])
                e.target.value = ''
              }}
            />
          </div>
        </div>
      <//>
      ${error && html`<p class="form-error" role="alert">${error}</p>`}
    </form>
  <//>`
}
