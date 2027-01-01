"use client";
import { BrandSelect } from "../brand-fields";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import { BedDouble, Camera, Footprints, Landmark, MapPin, Pencil, Save, Sun, TrainFront, Utensils, X } from "lucide-react";
import photos from "@shared/trip-photos.json";
import type { ClientColor, ClientIcon, ItemInput, TripInput } from "@/lib/contracts";
import { formatDate } from "@/lib/trip-ui";
import { PhotoField } from "../photo-field";
import styles from "./client-view.module.css";
import { useWebsiteOrigin } from "./website-origin";

const colors: [ClientColor, string][] = [["navy", "Тёмно-синий"], ["forest", "Зелёный"], ["clay", "Терракотовый"], ["plum", "Сливовый"], ["sand", "Песочный"], ["cream", "Кремовый"]];
const icons: [ClientIcon, string][] = [["pin", "Место"], ["bed", "Отель"], ["train", "Транспорт"], ["meal", "Еда"], ["museum", "Культура"], ["walk", "Прогулка"], ["sun", "Свободное время"], ["camera", "Фото"]];
const iconComponents = { pin: MapPin, bed: BedDouble, train: TrainFront, meal: Utensils, museum: Landmark, walk: Footprints, sun: Sun, camera: Camera };
const paper: Record<ClientColor, string> = { navy: "#eaf0f8", forest: "#e8f1eb", clay: "#f6e8df", plum: "#f3eaf3", sand: "#f6eedc", cream: "#faf6ed" };
const ink: Record<ClientColor, string> = { navy: "#172f50", forest: "#244e41", clay: "#873f32", plum: "#673c69", sand: "#6f5227", cream: "#47382d" };

let frameAnchor: { left: number; top: number; bottom: number } | null = null;
const PreviewEdit = createContext<(key: string, value: string | null, active: boolean) => void>(() => {});
const PanelActivity = createContext<(open: boolean) => void>(() => {});
const subscribeOrigin = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => "";
function EditorPanel({ label, editorKey, summary, children, onOpen, onClose, onSave, disabled = false, className = "" }: { label: string; editorKey: string; summary: ReactNode; children: ReactNode; onOpen: () => void; onClose?: () => void; onSave: () => void; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const anchor = useRef<typeof frameAnchor>(null);
  const panelActivity = useContext(PanelActivity);
  const [position, setPosition] = useState({ left: 8, top: 8, width: 360, maxHeight: 400 });
  function place() {
    const rect = anchor.current ?? ref.current?.querySelector("summary")?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(380, window.innerWidth - 16);
    const height = Math.min(ref.current?.querySelector<HTMLElement>(`.${styles.editPanel}`)?.offsetHeight || 460, window.innerHeight - 16);
    const below = window.innerHeight - rect.bottom - 8;
    const top = below >= height ? rect.bottom + 8 : rect.top >= height + 8 ? rect.top - height - 8 : window.innerHeight - height - 8;
    setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: Math.max(8, top), width, maxHeight: Math.min(460, window.innerHeight - 16) });
  }
  useEffect(() => {
    const update = () => { if (ref.current?.open) place(); };
    const panel = ref.current?.querySelector(`.${styles.editPanel}`);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    const move = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; rect: typeof frameAnchor }>).detail;
      if (ref.current?.open && detail.key === editorKey) { anchor.current = detail.rect; place(); }
    };
    if (panel) observer?.observe(panel);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    window.addEventListener("travel-club:field-position", move);
    return () => { observer?.disconnect(); window.removeEventListener("scroll", update, true); window.removeEventListener("resize", update); window.removeEventListener("travel-club:field-position", move); };
  }, [editorKey]);
  return <details ref={ref} data-disclosure-overlay className={className} onKeyDown={event => { if (event.key === "Escape" && !(event.target instanceof HTMLElement && event.target.getAttribute("aria-expanded") === "true")) { event.stopPropagation(); if (ref.current) ref.current.open = false; onClose?.(); panelActivity(false); if (!anchor.current) ref.current?.querySelector<HTMLElement>("summary")?.focus(); } }}>
    <summary data-editor-key={editorKey} aria-label={`Изменить: ${label}`} onClick={event => { const root = ref.current?.closest("[data-frame-editor]"); const other = Array.from(root?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []).find(details => details !== ref.current && details.querySelector("summary[data-editor-key]")); if (other) { event.preventDefault(); other.querySelector<HTMLElement>(`.${styles.editPanel} input, .${styles.editPanel} textarea, .${styles.editPanel} button`)?.focus({ preventScroll: true }); return; } if (ref.current?.open) { onClose?.(); panelActivity(false); } else { anchor.current = frameAnchor; frameAnchor = null; onOpen(); panelActivity(true); requestAnimationFrame(() => { place(); ref.current?.querySelector<HTMLElement>(`.${styles.editPanel} input:not([type="hidden"]):not([type="file"]), .${styles.editPanel} textarea, .${styles.editPanel} [role="combobox"], .${styles.editPanel} input[type="file"], .${styles.editPanel} button`)?.focus({ preventScroll: true }); }); } }}>{summary}</summary>
    <div className={styles.editPanel} style={position} role="group" aria-label={`Редактирование: ${label}`}>
      <div className={styles.panelBody}>{children}<p className={styles.panelHint}>Сохраните или отмените изменение поля.</p></div><div className={styles.panelActions}><button type="button" aria-label="Отменить изменение поля" title="Отменить изменение поля" onClick={() => { if (ref.current) ref.current.open = false; onClose?.(); panelActivity(false); }}><X size={18} aria-hidden /></button><button type="button" aria-label="Сохранить поле" title="Сохранить поле" disabled={disabled} onClick={() => { onSave(); if (ref.current) ref.current.open = false; panelActivity(false); }}><Save size={18} aria-hidden /></button></div>
    </div>
  </details>;
}

function PhotoEditor({ label, editorKey, tripId, value, onChange, onBusyChange, origin }: { label: string; editorKey: string; tripId: string; value?: string | null; onChange: (value: string | null) => void; onBusyChange: (busy: boolean) => void; origin: string }) {
  const [draft, setDraft] = useState(value ?? null);
  const [busy, setBusy] = useState(false);
  const entry = value ? (photos as Record<string, { src: string; alt: string }>)[value] : undefined;
  const src = entry ? (origin ? new URL(entry.src, origin).href : entry.src) : value?.startsWith("upload-") ? `/api/trips/${tripId}/photos/${value}` : null;
  return <EditorPanel className={styles.photo} label={label} editorKey={editorKey} onOpen={() => setDraft(value ?? null)} onSave={() => onChange(draft)} disabled={busy} summary={<>{src ? <Image src={src} alt={entry?.alt ?? label} width={1000} height={360} unoptimized /> : <span>＋ {label}</span>}<span className={styles.editBadge}><Pencil size={16} /> Изменить фото</span></>}>
    <PhotoField label={label} tripId={tripId} value={draft} onChange={setDraft} onBusyChange={next => { setBusy(next); onBusyChange(next); }} />
    <details><summary>Выбрать из галереи</summary><div className={styles.gallery}>{Object.entries(photos).map(([id, photo]) => <button type="button" key={id} disabled={busy} aria-label={photo.alt} aria-pressed={draft === id} onClick={() => setDraft(id)}><Image src={origin ? new URL(photo.src, origin).href : photo.src} alt="" width={100} height={70} unoptimized /></button>)}</div></details>
  </EditorPanel>;
}

function TextEditor({ label, editorKey, value, onChange, title = false, placeholder, display }: { label: string; editorKey: string; value: string; onChange: (value: string) => void; title?: boolean; placeholder: string; display?: string }) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const preview = useContext(PreviewEdit);
  const change = (next: string) => { setDraft(next); preview(editorKey, next, true); };
  return <EditorPanel className={styles.textEdit} label={label} editorKey={editorKey} onOpen={() => { setDraft(value); setEditing(true); }} onClose={() => { setEditing(false); preview(editorKey, null, false); }} onSave={() => { onChange(draft); setEditing(false); preview(editorKey, null, false); }} summary={<><span>{editing ? (draft || placeholder) : (display ?? (value || placeholder))}</span><Pencil size={15} aria-hidden /></>}>
    <label>{label}{title ? <input maxLength={200} value={draft} onChange={event => change(event.target.value)} /> : <textarea maxLength={10000} value={draft} onChange={event => change(event.target.value)} />}</label>
  </EditorPanel>;
}

function ColorSelect({ label, value, onChange }: { label: string; value?: ClientColor | null; onChange: (value: ClientColor | null) => void }) {
  return <label>{label}<BrandSelect value={value ?? ""} onChange={event => onChange((event.target.value || null) as ClientColor | null)}><option value="">Стиль сайта</option>{colors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</BrandSelect></label>;
}

function Override({ label, editorKey, value, original, onChange, title = false, onInvalid }: { label: string; editorKey: string; value?: string | null; original: string; onChange: (value: string | null) => void; title?: boolean; onInvalid?: (invalid: boolean) => void }) {
  const [draft, setDraft] = useState<string | null>(value ?? null);
  const [editing, setEditing] = useState(false);
  const preview = useContext(PreviewEdit);
  const current = editing ? draft : value;
  const invalid = title && draft !== null && !draft.trim();
  return <EditorPanel className={`${styles.override} ${styles.textEdit}`} label={label} editorKey={editorKey} disabled={invalid} onOpen={() => { setDraft(value ?? null); setEditing(true); }} onClose={() => { setEditing(false); onInvalid?.(false); preview(editorKey, null, false); }} onSave={() => { onChange(draft); setEditing(false); onInvalid?.(false); preview(editorKey, null, false); }} summary={<><span>{(current == null ? original : current) || (title ? "Добавить название" : "Добавить описание")}</span><Pencil size={15} aria-hidden /></>}>
    <label>{label}{title
      ? <input maxLength={200} aria-invalid={invalid} value={draft ?? original} onChange={event => { setDraft(event.target.value); preview(editorKey, event.target.value, true); onInvalid?.(!event.target.value.trim()); }} />
      : <textarea maxLength={10000} value={draft ?? original} onChange={event => { setDraft(event.target.value); preview(editorKey, event.target.value, true); }} />}</label>
    {invalid && <small role="alert">Введите название или используйте исходное значение.</small>}
    <small>{draft == null ? "Используется исходное значение" : draft === "" ? "Задано пустое значение" : "Клиентский текст отличается от исходного"}</small>
    {draft !== null && <button type="button" onClick={() => { setDraft(null); preview(editorKey, original, true); onInvalid?.(false); }}>Использовать исходное</button>}
  </EditorPanel>;
}

export function ClientView({ trip, tripId, onChange, onBack, onSave, onShare, saveLabel, version, dirty, saving, onPhotoBusy, onPhotoChange, onInvalidChange, onPanelOpenChange, toolbarRef }: {
  trip: TripInput; tripId: string; onChange: (trip: TripInput) => void; onBack: () => void; onSave: () => void;
  saveLabel: string; version: number; dirty: boolean; saving: boolean; onShare?: () => void; onPhotoBusy: (key: string, busy: boolean) => void; onPhotoChange: (key: string, value: string | null) => void; onInvalidChange?: (invalid: boolean) => void; onPanelOpenChange?: (open: boolean) => void; toolbarRef?: (element: HTMLDivElement | null) => void;
}) {
  const [mode, setMode] = useState<"overview" | "practical">("overview");
  const [panelOpen, setPanelOpen] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const [transient, setTransient] = useState<{ key: string; value: string | null } | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const origin = useWebsiteOrigin();
  const currentOrigin = useSyncExternalStore(subscribeOrigin, getOrigin, getServerOrigin);
  const frameCompatible = !origin || !currentOrigin || new URL(origin).origin === currentOrigin;
  const [firstParagraph, ...rest] = trip.client_note.trim().split(/\r?\n\s*\r?\n/);
  const shortened = firstParagraph.length > 240;
  const intro = shortened ? firstParagraph.slice(0, 239).replace(/\s+\S*$/u, "").trimEnd() + "…" : firstParagraph;
  const about = shortened ? trip.client_note : rest.join("\n\n");
  const places = [...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map(day => day.city.trim() || day.place.trim() || day.country.trim()).filter((place, index, all) => place && place !== all[index - 1]);
  const countries = [...new Set(trip.days.map(day => day.country.trim()).filter(Boolean))];
  const resources = trip.items.flatMap(item => item.publish_external_url ? [item.external_url, item.booking_url].flatMap(value => {
    if (!value) return [];
    try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? [{ url: url.href, title: item.client_title ?? item.title }] : []; } catch { return []; }
  }) : []);
  const [invalidFields, setInvalidFields] = useState<Set<string>>(() => new Set());
  function setInvalid(key: string, invalid: boolean) {
    const next = new Set(invalidFields);
    if (invalid) next.add(key); else next.delete(key);
    setInvalidFields(next);
    onInvalidChange?.(next.size > 0);
  }
  const previewPath = `/trip/preview/${encodeURIComponent(tripId)}?expected_version=${version}`;
  const previewUrl = origin ? new URL(previewPath, origin).href : previewPath;
  const editorPath = `/trip/preview/${encodeURIComponent(tripId)}?editor=1`;
  const editorUrl = origin ? new URL(editorPath, origin).href : editorPath;
  function draftForPreview() {
    const get = (key: string, fallback: string | null) => transient?.key === key ? transient.value : fallback;
    return {
      client_title: get("trip-title", trip.client_title), client_note: get("trip-note", trip.client_note),
      cover_photo_id: trip.cover_photo_id ?? null, client_background: trip.client_background ?? null, client_intro_color: trip.client_intro_color ?? null,
      days: trip.days.map(day => ({ id: day.id, title: get(`day-title:${day.id}`, day.client_title ?? day.title), client_note: get(`day-note:${day.id}`, day.client_note), photo_id: day.photo_id ?? null })),
      items: trip.items.map(item => ({ id: item.id, title: get(`item-title:${item.id}`, item.client_title ?? item.title), description: get(`item-description:${item.id}`, item.client_description ?? item.description), client_note: get(`item-note:${item.id}`, item.client_note), client_meeting_instructions: get(`item-meeting:${item.id}`, item.client_meeting_instructions ?? ""), client_icon: item.client_icon ?? null, client_icon_color: item.client_icon_color ?? null, client_text_color: item.client_text_color ?? null })),
    };
  }
  const previewDraft = draftForPreview();
  const previewRef = useRef(previewDraft);
  useEffect(() => { previewRef.current = previewDraft; });
  useEffect(() => {
    const send = () => { if (new URL(editorUrl, window.location.href).origin === window.location.origin) frame.current?.contentWindow?.postMessage({ type: "travel-club:preview-draft", draft: previewRef.current, version }, window.location.origin); };
    send();
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "travel-club:preview-ready") { send(); return; }
      if (!["travel-club:edit-field", "travel-club:field-position"].includes(event.data?.type) || typeof event.data.field !== "string") return;
      const key = `${event.data.field}${event.data.id ? `:${event.data.id}` : ""}`;
      const bounds = frame.current?.getBoundingClientRect();
      const rect = event.data.rect;
      if (!bounds || !rect || ![rect.left, rect.top, rect.bottom].every(Number.isFinite)) return;
      const targetRect = { left: bounds.left + rect.left, top: bounds.top + rect.top, bottom: bounds.top + rect.bottom };
      if (event.data.type === "travel-club:field-position") { window.dispatchEvent(new CustomEvent("travel-club:field-position", { detail: { key, rect: targetRect } })); return; }
      const open = Array.from(editor.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []).find(details => details.querySelector("summary[data-editor-key]"));
      if (open) { open.querySelector<HTMLElement>(`.${styles.editPanel} input, .${styles.editPanel} textarea, .${styles.editPanel} button`)?.focus({ preventScroll: true }); return; }
      frameAnchor = targetRect;
      if (key.startsWith("item-")) setMode("practical");
      else setMode("overview");
      setTimeout(() => {
        const summaries = editor.current?.querySelectorAll<HTMLElement>("[data-editor-key]");
        const target = Array.from(summaries ?? []).find(element => element.dataset.editorKey === key);
        target?.click();
      }, 0);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [editorUrl, trip, transient, version]);
  function itemChange(id: string, patch: Partial<ItemInput>) { onChange({ ...trip, items: trip.items.map(item => item.id === id ? { ...item, ...patch } : item) }); }
  return <section className={styles.view} data-frame-editor={frameCompatible} aria-label="Клиентская редакция">
    <header className={styles.header}><Image className={styles.headerLogo} src="/admin/travel-club.svg" alt="Travel Club" width={84} height={40} /><button type="button" onClick={onBack} disabled={panelOpen}>← Вернуться к маршруту</button><h2>Клиентская редакция</h2><div ref={toolbarRef} className={styles.clientToolbar} /><details className={styles.settings}><summary>Настройки страницы</summary><ColorSelect label="Фон программы" value={trip.client_background} onChange={value => onChange({ ...trip, client_background: value })} /><ColorSelect label="Цвет вступления" value={trip.client_intro_color} onChange={value => onChange({ ...trip, client_intro_color: value })} /></details><a href={previewUrl} target="_blank" rel="noopener noreferrer" title={dirty || saving ? "Откроется сохранённая версия" : undefined}>Предпросмотр ↗</a>{onShare && <button type="button" onClick={onShare} disabled={panelOpen}>Ссылка для клиента</button>}{!toolbarRef && <span role="status">{saveLabel}</span>}<button type="button" onClick={onSave} disabled={saving || invalidFields.size > 0 || panelOpen} title={panelOpen ? "Сначала сохраните или закройте поле" : undefined}>Сохранить</button></header>
    {panelOpen && <p className={styles.panelNotice} role="status">Сохраните поле значком в панели или закройте её, чтобы продолжить.</p>}
    {frameCompatible ? <div className={styles.frameWrap}><iframe ref={frame} className={styles.liveFrame} title="Предпросмотр клиентской программы" src={editorUrl} /></div> : <p role="status">Для просмотра оригинальной страницы откройте конструктор через общий адрес сайта. Здесь доступен редактор полей.</p>}
    <PanelActivity.Provider value={open => { setPanelOpen(open); onPanelOpenChange?.(open); if (!open && frameCompatible) frame.current?.contentWindow?.postMessage({ type: "travel-club:focus-field" }, window.location.origin); }}><PreviewEdit.Provider value={(key, value, active) => setTransient(active ? { key, value } : null)}><div ref={editor} className={styles.editor} style={{ backgroundColor: trip.client_background ? paper[trip.client_background] : undefined }}>
      <section className={styles.hero}><div className={styles.heroCopy}>
        <TextEditor editorKey="trip-title" title label="Название поездки для клиента" placeholder="Добавить название" value={trip.client_title} onChange={value => onChange({ ...trip, client_title: value })} />
        <div style={{ color: trip.client_intro_color ? ink[trip.client_intro_color] : undefined }}><TextEditor editorKey="trip-note" label="Вступление" placeholder="Добавить вступление" display={intro || undefined} value={trip.client_note} onChange={value => onChange({ ...trip, client_note: value })} /></div>
        <p>{formatDate(trip.start_date)}{trip.start_date.slice(0, 4) !== trip.end_date.slice(0, 4) && ` ${trip.start_date.slice(0, 4)}`} — {formatDate(trip.end_date)} {trip.end_date.slice(0, 4)} · {trip.participants} участников</p>
        <p className={styles.coverLinks}><a href="#client-about" onClick={() => setMode("overview")}>О путешествии</a><a href="#client-programme" onClick={() => setMode("overview")}>Программа по дням ↓</a></p>
      </div><PhotoEditor editorKey="cover" origin={origin} label="Обложка" tripId={tripId} value={trip.cover_photo_id} onChange={value => onPhotoChange("cover", value)} onBusyChange={busy => onPhotoBusy("cover", busy)} /></section>
      <nav className={styles.modes} aria-label="Режим просмотра"><button type="button" aria-current={mode === "overview" ? "page" : undefined} onClick={() => setMode("overview")}>Обзор поездки</button><button type="button" aria-current={mode === "practical" ? "page" : undefined} onClick={() => setMode("practical")}>Практический план</button></nav>
      {mode === "overview" && <section className={styles.about}><div className={styles.aboutGrid}><div><h2 id="client-about">О путешествии</h2>{about && <p>{about}</p>}</div>{places.length > 0 && <div><h3>География путешествия</h3>{countries.length > 0 && <p>{countries.join(" · ")}</p>}<p>{places.join(" — ")}</p>{!mapFailed && <Image src={`/api/trips/${tripId}/static-maps/overview/image`} alt="Карта маршрута путешествия" width={800} height={500} unoptimized onError={() => setMapFailed(true)} />}</div>}</div></section>}
      <section className={styles.programmeHeading}><h2 id="client-programme">{mode === "overview" ? "Программа по дням" : "Практический план"}</h2><nav className={styles.dayNavigation} aria-label="Переход к дню">{[...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <a key={day.id} href={`#client-day-${day.id}`} aria-label={`День ${index + 1}`}>{String(index + 1).padStart(2, "0")}</a>)}</nav></section>
      {[...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <section key={day.id} id={`client-day-${day.id}`} className={styles.day} data-reversed={index % 2 === 1}><div className={styles.dayIntro}><p className={styles.dayNumber}>День {String(index + 1).padStart(2, "0")}</p><time dateTime={day.date}>{formatDate(day.date)} {day.date.slice(0, 4)} г.</time>
        <Override editorKey={`day-title:${day.id}`} title label={`Название дня ${index + 1}`} value={day.client_title} original={day.title} onInvalid={invalid => setInvalid(`day:${day.id}`, invalid)} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_title: value } : row) })} />
        <div hidden={mode !== "overview"}><TextEditor editorKey={`day-note:${day.id}`} label={`Описание дня ${index + 1}`} placeholder="Добавить описание дня" value={day.client_note} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_note: value } : row) })} /></div></div>
        <div hidden={mode !== "overview"}><PhotoEditor editorKey={`photo:${day.id}`} origin={origin} label={`Фото дня ${index + 1}`} tripId={tripId} value={day.photo_id} onChange={value => onPhotoChange(day.id, value)} onBusyChange={busy => onPhotoBusy(day.id, busy)} /></div><div hidden={mode !== "practical"} className={styles.events}>
        {trip.items.filter(item => item.day_id === day.id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}
        {trip.items.filter(item => item.end_day_id === day.id && item.day_id !== day.id && item.type !== "hotel").map(item => <article key={item.id} className={styles.event}><time>{item.end_time?.slice(0, 5)}</time><MapPin size={20} aria-hidden /><div><strong>Прибытие: {item.client_title ?? item.title}</strong>{(item.arrival_city || item.arrival_label) && <p>{item.arrival_city || item.arrival_label}</p>}</div></article>)}
        </div>
      </section>)}
      {trip.items.some(item => !item.day_id) && <section hidden={mode !== "practical"}><h3>В течение поездки</h3>{trip.items.filter(item => !item.day_id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}</section>}
      {resources.length > 0 && <section className={styles.resources} aria-label="Полезные ссылки"><h2>Полезные ссылки</h2><p>Ссылки на ресурсы и бронирования из программы поездки.</p><ul>{resources.map((resource, index) => <li key={`${resource.url}-${index}`}><a href={resource.url} target="_blank" rel="noopener noreferrer">{resource.title} ↗</a></li>)}</ul></section>}
    </div></PreviewEdit.Provider></PanelActivity.Provider>
  </section>;
}

function IconEditor({ item, onChange }: { item: ItemInput; onChange: (patch: Partial<ItemInput>) => void }) {
  const [icon, setIcon] = useState<ClientIcon | null>(item.client_icon ?? null);
  const [iconColor, setIconColor] = useState<ClientColor | null>(item.client_icon_color ?? null);
  const [textColor, setTextColor] = useState<ClientColor | null>(item.client_text_color ?? null);
  const Icon = iconComponents[item.client_icon ?? "pin"];
  return <EditorPanel className={styles.iconEditor} editorKey={`item-icon:${item.id}`} label={`Иконка события ${item.title}`} onOpen={() => { setIcon(item.client_icon ?? null); setIconColor(item.client_icon_color ?? null); setTextColor(item.client_text_color ?? null); }} onSave={() => onChange({ client_icon: icon, client_icon_color: iconColor, client_text_color: textColor })} summary={<span style={item.client_icon_color ? { backgroundColor: paper[item.client_icon_color], color: ink[item.client_icon_color] } : undefined}><Icon size={20} aria-hidden /></span>}>
    <div className={styles.iconChoices}>{icons.map(([id, label]) => { const Choice = iconComponents[id]; return <button key={id} type="button" aria-label={label} title={label} aria-pressed={icon === id} onClick={() => setIcon(id)}><Choice size={18} aria-hidden /></button>; })}</div>
    <label>Иконка<BrandSelect value={icon ?? ""} onChange={event => setIcon((event.target.value || null) as ClientIcon | null)}><option value="">Стиль сайта</option>{icons.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</BrandSelect></label>
    <ColorSelect label="Цвет иконки" value={iconColor} onChange={setIconColor} />
    <ColorSelect label="Цвет текста" value={textColor} onChange={setTextColor} />
  </EditorPanel>;
}

function EventEditor({ item, onChange, onInvalid }: { item: ItemInput; onChange: (patch: Partial<ItemInput>) => void; onInvalid: (invalid: boolean) => void }) {
  const stay = item.type === "hotel" && (item.check_in || item.check_out);
  const offset = (value?: number | null) => value == null ? "" : ` UTC${value < 0 ? "−" : "+"}${String(Math.floor(Math.abs(value) / 60)).padStart(2, "0")}:${String(Math.abs(value) % 60).padStart(2, "0")}`;
  const showOffset = item.departure_utc_offset_minutes != null && item.arrival_utc_offset_minutes != null && item.departure_utc_offset_minutes !== item.arrival_utc_offset_minutes;
  return <article className={styles.event}><time>{item.start_time?.slice(0, 5) || "—"}{item.end_time ? `–${item.end_time.slice(0, 5)}` : ""}</time>
    <IconEditor item={item} onChange={onChange} />
    <div><Override editorKey={`item-title:${item.id}`} title label={`Название события ${item.title}`} value={item.client_title} original={item.title} onInvalid={onInvalid} onChange={value => onChange({ client_title: value })} />
    {stay && <p>{item.check_in && <span>Заезд {formatDate(item.check_in)} {item.check_in_time?.slice(0, 5)}</span>}{item.check_in && item.check_out && " · "}{item.check_out && <span>Выезд {formatDate(item.check_out)} {item.check_out_time?.slice(0, 5)}</span>}</p>}
    {showOffset && <p>{item.start_time?.slice(0, 5)}{offset(item.departure_utc_offset_minutes)} — {item.end_time?.slice(0, 5)}{offset(item.arrival_utc_offset_minutes)}</p>}
    {(item.departure_city || item.departure_label || item.arrival_city || item.arrival_label) && <p>{item.departure_city || item.departure_label} → {item.arrival_city || item.arrival_label}</p>}
    {item.location && <p className={styles.location}>{item.location}</p>}
    <div style={{ color: item.client_text_color ? ink[item.client_text_color] : undefined }}><Override editorKey={`item-description:${item.id}`} label={`Описание события ${item.title}`} value={item.client_description} original={item.description} onChange={value => onChange({ client_description: value })} /></div>
    <TextEditor editorKey={`item-note:${item.id}`} label={`Важная информация ${item.title}`} placeholder="Добавить важную информацию" value={item.client_note} onChange={value => onChange({ client_note: value })} />
    <Override editorKey={`item-meeting:${item.id}`} label={`Инструкция встречи ${item.title}`} value={item.client_meeting_instructions} original="" onChange={value => onChange({ client_meeting_instructions: value })} />
  </div></article>;
}
