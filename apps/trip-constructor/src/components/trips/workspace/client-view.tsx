"use client";
import { BrandSelect } from "../brand-fields";

import { useState } from "react";
import Image from "next/image";
import { BedDouble, Camera, Footprints, Landmark, MapPin, Pencil, Sun, TrainFront, Utensils } from "lucide-react";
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

function PhotoEditor({ label, tripId, value, onChange, onBusyChange, origin }: { label: string; tripId: string; value?: string | null; onChange: (value: string | null) => void; onBusyChange: (busy: boolean) => void; origin: string }) {
  const entry = value ? (photos as Record<string, { src: string; alt: string }>)[value] : undefined;
  const src = entry ? (origin ? new URL(entry.src, origin).href : entry.src) : value?.startsWith("upload-") ? `/api/trips/${tripId}/photos/${value}` : null;
  return <details className={styles.photo}><summary aria-label={`Изменить: ${label}`}>
    {src ? <Image src={src} alt={entry?.alt ?? label} width={1000} height={360} unoptimized /> : <span>＋ {label}</span>}<span className={styles.editBadge}><Pencil size={16} /> Изменить фото</span>
  </summary><PhotoField label={label} tripId={tripId} value={value} onChange={onChange} onBusyChange={onBusyChange} /></details>;
}

function TextEditor({ label, value, onChange, title = false, placeholder, display }: { label: string; value: string; onChange: (value: string) => void; title?: boolean; placeholder: string; display?: string }) {
  return <details className={styles.textEdit}><summary aria-label={`Изменить: ${label}`}><span>{display ?? (value || placeholder)}</span><Pencil size={15} aria-hidden /></summary>
    <label>{label}{title ? <input maxLength={200} value={value} onChange={event => onChange(event.target.value)} /> : <textarea maxLength={10000} value={value} onChange={event => onChange(event.target.value)} />}</label>
  </details>;
}

function ColorSelect({ label, value, onChange }: { label: string; value?: ClientColor | null; onChange: (value: ClientColor | null) => void }) {
  return <label>{label}<BrandSelect value={value ?? ""} onChange={event => onChange((event.target.value || null) as ClientColor | null)}><option value="">Стиль сайта</option>{colors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</BrandSelect></label>;
}

function Override({ label, value, original, onChange, title = false, onInvalid }: { label: string; value?: string | null; original: string; onChange: (value: string | null) => void; title?: boolean; onInvalid?: (invalid: boolean) => void }) {
  const inherited = value == null;
  const [invalidTitle, setInvalidTitle] = useState<string | null>(null);
  return <details className={`${styles.override} ${styles.textEdit}`}><summary aria-label={`Изменить: ${label}`}><span>{(inherited ? original : value) || (title ? "Добавить название" : "Добавить описание")}</span><Pencil size={15} aria-hidden /></summary><label>{label}{title
    ? <input maxLength={200} aria-invalid={invalidTitle !== null} value={invalidTitle ?? (inherited ? original : value)} onChange={event => { const next = event.target.value; if (!next.trim()) { setInvalidTitle(next); onInvalid?.(true); } else { setInvalidTitle(null); onInvalid?.(false); onChange(next); } }} />
    : <textarea maxLength={10000} value={inherited ? original : value} onChange={event => onChange(event.target.value)} />}</label>
    {invalidTitle !== null && <small role="alert">Введите название или используйте исходное значение.</small>}
    <small>{inherited ? "Используется исходное значение" : value === "" ? "Задано пустое значение" : "Клиентский текст отличается от исходного"}</small>
    {(!inherited || invalidTitle !== null) && <button type="button" onClick={() => { setInvalidTitle(null); onInvalid?.(false); onChange(null); }}>Использовать исходное</button>}</details>;
}

export function ClientView({ trip, tripId, onChange, onBack, onSave, onShare, saveLabel, version, dirty, saving, onPhotoBusy, onPhotoChange, onInvalidChange, toolbarRef }: {
  trip: TripInput; tripId: string; onChange: (trip: TripInput) => void; onBack: () => void; onSave: () => void;
  saveLabel: string; version: number; dirty: boolean; saving: boolean; onShare?: () => void; onPhotoBusy: (key: string, busy: boolean) => void; onPhotoChange: (key: string, value: string | null) => void; onInvalidChange?: (invalid: boolean) => void; toolbarRef?: (element: HTMLDivElement | null) => void;
}) {
  const [mode, setMode] = useState<"overview" | "practical">("overview");
  const [mapFailed, setMapFailed] = useState(false);
  const origin = useWebsiteOrigin();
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
  function itemChange(id: string, patch: Partial<ItemInput>) { onChange({ ...trip, items: trip.items.map(item => item.id === id ? { ...item, ...patch } : item) }); }
  return <section className={styles.view} aria-label="Клиентская редакция">
    <header className={styles.header}><Image className={styles.headerLogo} src="/admin/travel-club.svg" alt="Travel Club" width={84} height={40} /><button type="button" onClick={onBack}>← Вернуться к маршруту</button><h2>Клиентская редакция</h2><div ref={toolbarRef} className={styles.clientToolbar} /><details className={styles.settings}><summary>Настройки страницы</summary><ColorSelect label="Фон программы" value={trip.client_background} onChange={value => onChange({ ...trip, client_background: value })} /><ColorSelect label="Цвет вступления" value={trip.client_intro_color} onChange={value => onChange({ ...trip, client_intro_color: value })} /></details><a href={previewUrl} target="_blank" rel="noopener noreferrer" title={dirty || saving ? "Откроется сохранённая версия" : undefined}>Предпросмотр ↗</a>{onShare && <button type="button" onClick={onShare}>Ссылка для клиента</button>}{!toolbarRef && <span role="status">{saveLabel}</span>}<button type="button" onClick={onSave} disabled={saving || invalidFields.size > 0}>Сохранить</button></header>
    <div className={styles.editor} style={{ backgroundColor: trip.client_background ? paper[trip.client_background] : undefined }}>
      <section className={styles.hero}><div className={styles.heroCopy}>
        <TextEditor title label="Название поездки для клиента" placeholder="Добавить название" value={trip.client_title} onChange={value => onChange({ ...trip, client_title: value })} />
        <div style={{ color: trip.client_intro_color ? ink[trip.client_intro_color] : undefined }}><TextEditor label="Вступление" placeholder="Добавить вступление" display={intro || undefined} value={trip.client_note} onChange={value => onChange({ ...trip, client_note: value })} /></div>
        <p>{formatDate(trip.start_date)}{trip.start_date.slice(0, 4) !== trip.end_date.slice(0, 4) && ` ${trip.start_date.slice(0, 4)}`} — {formatDate(trip.end_date)} {trip.end_date.slice(0, 4)} · {trip.participants} участников</p>
        <p className={styles.coverLinks}><a href="#client-about" onClick={() => setMode("overview")}>О путешествии</a><a href="#client-programme" onClick={() => setMode("overview")}>Программа по дням ↓</a></p>
      </div><PhotoEditor origin={origin} label="Обложка" tripId={tripId} value={trip.cover_photo_id} onChange={value => onPhotoChange("cover", value)} onBusyChange={busy => onPhotoBusy("cover", busy)} /></section>
      <nav className={styles.modes} aria-label="Режим просмотра"><button type="button" aria-current={mode === "overview" ? "page" : undefined} onClick={() => setMode("overview")}>Обзор поездки</button><button type="button" aria-current={mode === "practical" ? "page" : undefined} onClick={() => setMode("practical")}>Практический план</button></nav>
      {mode === "overview" && <section className={styles.about}><div className={styles.aboutGrid}><div><h2 id="client-about">О путешествии</h2>{about && <p>{about}</p>}</div>{places.length > 0 && <div><h3>География путешествия</h3>{countries.length > 0 && <p>{countries.join(" · ")}</p>}<p>{places.join(" — ")}</p>{!mapFailed && <Image src={`/api/trips/${tripId}/static-maps/overview/image`} alt="Карта маршрута путешествия" width={800} height={500} unoptimized onError={() => setMapFailed(true)} />}</div>}</div></section>}
      <section className={styles.programmeHeading}><h2 id="client-programme">{mode === "overview" ? "Программа по дням" : "Практический план"}</h2><nav className={styles.dayNavigation} aria-label="Переход к дню">{[...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <a key={day.id} href={`#client-day-${day.id}`} aria-label={`День ${index + 1}`}>{String(index + 1).padStart(2, "0")}</a>)}</nav></section>
      {[...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <section key={day.id} id={`client-day-${day.id}`} className={styles.day} data-reversed={index % 2 === 1}><div className={styles.dayIntro}><p className={styles.dayNumber}>День {String(index + 1).padStart(2, "0")}</p><time dateTime={day.date}>{formatDate(day.date)} {day.date.slice(0, 4)} г.</time>
        <Override title label={`Название дня ${index + 1}`} value={day.client_title} original={day.title} onInvalid={invalid => setInvalid(`day:${day.id}`, invalid)} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_title: value } : row) })} />
        <div hidden={mode !== "overview"}><TextEditor label={`Описание дня ${index + 1}`} placeholder="Добавить описание дня" value={day.client_note} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_note: value } : row) })} /></div></div>
        <div hidden={mode !== "overview"}><PhotoEditor origin={origin} label={`Фото дня ${index + 1}`} tripId={tripId} value={day.photo_id} onChange={value => onPhotoChange(day.id, value)} onBusyChange={busy => onPhotoBusy(day.id, busy)} /></div><div hidden={mode !== "practical"} className={styles.events}>
        {trip.items.filter(item => item.day_id === day.id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}
        {trip.items.filter(item => item.end_day_id === day.id && item.day_id !== day.id && item.type !== "hotel").map(item => <article key={item.id} className={styles.event}><time>{item.end_time?.slice(0, 5)}</time><MapPin size={20} aria-hidden /><div><strong>Прибытие: {item.client_title ?? item.title}</strong>{(item.arrival_city || item.arrival_label) && <p>{item.arrival_city || item.arrival_label}</p>}</div></article>)}
        </div>
      </section>)}
      {trip.items.some(item => !item.day_id) && <section hidden={mode !== "practical"}><h3>В течение поездки</h3>{trip.items.filter(item => !item.day_id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}</section>}
      {resources.length > 0 && <section className={styles.resources} aria-label="Полезные ссылки"><h2>Полезные ссылки</h2><p>Ссылки на ресурсы и бронирования из программы поездки.</p><ul>{resources.map((resource, index) => <li key={`${resource.url}-${index}`}><a href={resource.url} target="_blank" rel="noopener noreferrer">{resource.title} ↗</a></li>)}</ul></section>}
    </div>
  </section>;
}

function EventEditor({ item, onChange, onInvalid }: { item: ItemInput; onChange: (patch: Partial<ItemInput>) => void; onInvalid: (invalid: boolean) => void }) {
  const Icon = iconComponents[item.client_icon ?? "pin"];
  const stay = item.type === "hotel" && (item.check_in || item.check_out);
  const offset = (value?: number | null) => value == null ? "" : ` UTC${value < 0 ? "−" : "+"}${String(Math.floor(Math.abs(value) / 60)).padStart(2, "0")}:${String(Math.abs(value) % 60).padStart(2, "0")}`;
  const showOffset = item.departure_utc_offset_minutes != null && item.arrival_utc_offset_minutes != null && item.departure_utc_offset_minutes !== item.arrival_utc_offset_minutes;
  return <article className={styles.event}><time>{item.start_time?.slice(0, 5) || "—"}{item.end_time ? `–${item.end_time.slice(0, 5)}` : ""}</time>
    <details className={styles.iconEditor} onKeyDown={event => { if (event.key === "Escape" && !(event.target instanceof HTMLElement && event.target.getAttribute("aria-expanded") === "true")) { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }}><summary aria-label={`Изменить иконку: ${item.title}`} style={item.client_icon_color ? { backgroundColor: paper[item.client_icon_color], color: ink[item.client_icon_color] } : undefined}><Icon size={20} aria-hidden /></summary>
      <div className={styles.iconPopover} role="group" aria-label={`Иконка события ${item.title}`}>
        <div className={styles.iconChoices}>{icons.map(([id, label]) => { const Choice = iconComponents[id]; return <button key={id} type="button" aria-label={label} title={label} aria-pressed={item.client_icon === id} onClick={() => onChange({ client_icon: id })}><Choice size={18} aria-hidden /></button>; })}</div>
        <label>Иконка<BrandSelect value={item.client_icon ?? ""} onChange={event => onChange({ client_icon: (event.target.value || null) as ClientIcon | null })}><option value="">Стиль сайта</option>{icons.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</BrandSelect></label>
        <ColorSelect label="Цвет иконки" value={item.client_icon_color} onChange={value => onChange({ client_icon_color: value })} />
      </div>
    </details>
    <div><Override title label={`Название события ${item.title}`} value={item.client_title} original={item.title} onInvalid={onInvalid} onChange={value => onChange({ client_title: value })} />
    {stay && <p>{item.check_in && <span>Заезд {formatDate(item.check_in)} {item.check_in_time?.slice(0, 5)}</span>}{item.check_in && item.check_out && " · "}{item.check_out && <span>Выезд {formatDate(item.check_out)} {item.check_out_time?.slice(0, 5)}</span>}</p>}
    {showOffset && <p>{item.start_time?.slice(0, 5)}{offset(item.departure_utc_offset_minutes)} — {item.end_time?.slice(0, 5)}{offset(item.arrival_utc_offset_minutes)}</p>}
    {(item.departure_city || item.departure_label || item.arrival_city || item.arrival_label) && <p>{item.departure_city || item.departure_label} → {item.arrival_city || item.arrival_label}</p>}
    {item.location && <p className={styles.location}>{item.location}</p>}
    <div style={{ color: item.client_text_color ? ink[item.client_text_color] : undefined }}><Override label={`Описание события ${item.title}`} value={item.client_description} original={item.description} onChange={value => onChange({ client_description: value })} /></div>
    <TextEditor label={`Важная информация ${item.title}`} placeholder="Добавить важную информацию" value={item.client_note} onChange={value => onChange({ client_note: value })} />
    <Override label={`Инструкция встречи ${item.title}`} value={item.client_meeting_instructions} original="" onChange={value => onChange({ client_meeting_instructions: value })} />
    <details className={styles.settings}><summary>Цвет описания</summary><ColorSelect label="Цвет текста" value={item.client_text_color} onChange={value => onChange({ client_text_color: value })} /></details>
  </div></article>;
}
