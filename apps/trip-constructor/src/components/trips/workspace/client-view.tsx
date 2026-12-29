"use client";
import { BrandSelect } from "../brand-fields";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { BedDouble, Camera, Footprints, Landmark, MapPin, Pencil, Sun, TrainFront, Utensils } from "lucide-react";
import photos from "@shared/trip-photos.json";
import type { ClientColor, ClientIcon, ItemInput, TripInput } from "@/lib/contracts";
import { formatDate } from "@/lib/trip-ui";
import { PhotoField } from "../photo-field";
import styles from "./client-view.module.css";

const colors: [ClientColor, string][] = [["navy", "Тёмно-синий"], ["forest", "Зелёный"], ["clay", "Терракотовый"], ["plum", "Сливовый"], ["sand", "Песочный"], ["cream", "Кремовый"]];
const icons: [ClientIcon, string][] = [["pin", "Место"], ["bed", "Отель"], ["train", "Транспорт"], ["meal", "Еда"], ["museum", "Культура"], ["walk", "Прогулка"], ["sun", "Свободное время"], ["camera", "Фото"]];
const iconComponents = { pin: MapPin, bed: BedDouble, train: TrainFront, meal: Utensils, museum: Landmark, walk: Footprints, sun: Sun, camera: Camera };
const paper: Record<ClientColor, string> = { navy: "#eaf0f8", forest: "#e8f1eb", clay: "#f6e8df", plum: "#f3eaf3", sand: "#f6eedc", cream: "#faf6ed" };
const ink: Record<ClientColor, string> = { navy: "#172f50", forest: "#244e41", clay: "#873f32", plum: "#673c69", sand: "#6f5227", cream: "#47382d" };

function PhotoEditor({ label, tripId, value, onChange, onBusyChange }: { label: string; tripId: string; value?: string | null; onChange: (value: string | null) => void; onBusyChange: (busy: boolean) => void }) {
  const entry = value ? (photos as Record<string, { src: string; alt: string }>)[value] : undefined;
  const origin = process.env.NEXT_PUBLIC_WEBSITE_URL;
  const src = entry ? (origin ? new URL(entry.src, origin).href : entry.src) : value?.startsWith("upload-") ? `/api/trips/${tripId}/photos/${value}` : null;
  return <details className={styles.photo}><summary aria-label={`Изменить: ${label}`}>
    {src ? <Image src={src} alt={entry?.alt ?? label} width={1000} height={360} unoptimized /> : <span>＋ {label}</span>}<span className={styles.editBadge}><Pencil size={16} /> Изменить фото</span>
  </summary><PhotoField label={label} tripId={tripId} value={value} onChange={onChange} onBusyChange={onBusyChange} /></details>;
}

function TextEditor({ label, value, onChange, title = false, placeholder }: { label: string; value: string; onChange: (value: string) => void; title?: boolean; placeholder: string }) {
  return <details className={styles.textEdit}><summary aria-label={`Изменить: ${label}`}><span>{value || placeholder}</span><Pencil size={15} aria-hidden /></summary>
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

export function ClientView({ trip, tripId, onChange, onBack, onSave, saveLabel, version, dirty, saving, onPhotoBusy, onPhotoChange, onInvalidChange, toolbarRef }: {
  trip: TripInput; tripId: string; onChange: (trip: TripInput) => void; onBack: () => void; onSave: () => void;
  saveLabel: string; version: number; dirty: boolean; saving: boolean; onPhotoBusy: (key: string, busy: boolean) => void; onPhotoChange: (key: string, value: string | null) => void; onInvalidChange?: (invalid: boolean) => void; toolbarRef?: (element: HTMLDivElement | null) => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [viewport, setViewport] = useState<"phone" | "tablet" | "desktop">("desktop");
  const frameWrap = useRef<HTMLDivElement>(null);
  const [previewWidth, setPreviewWidth] = useState(0);
  useEffect(() => {
    const element = frameWrap.current;
    if (!element) return;
    const update = (width: number) => { if (width > 0) setPreviewWidth(width); };
    update(element.clientWidth - 24);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => { if (entries[0]) update(entries[0].contentRect.width); });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const frameWidth = viewport === "phone" ? 390 : viewport === "tablet" ? 820 : 1180;
  const frameScale = previewWidth ? Math.min(1, previewWidth / frameWidth) : 1;
  const [invalidFields, setInvalidFields] = useState<Set<string>>(() => new Set());
  function setInvalid(key: string, invalid: boolean) {
    const next = new Set(invalidFields);
    if (invalid) next.add(key); else next.delete(key);
    setInvalidFields(next);
    onInvalidChange?.(next.size > 0);
  }
  const previewPath = `/trip/preview/${encodeURIComponent(tripId)}?expected_version=${version}`;
  const origin = process.env.NEXT_PUBLIC_WEBSITE_URL;
  const previewUrl = origin ? new URL(previewPath, origin).href : previewPath;
  function itemChange(id: string, patch: Partial<ItemInput>) { onChange({ ...trip, items: trip.items.map(item => item.id === id ? { ...item, ...patch } : item) }); }
  return <section className={styles.view} aria-label="Клиентская редакция">
    <header className={styles.header}><div><button type="button" onClick={onBack}>← Вернуться к маршруту</button><h2>Клиентская редакция</h2><p>Настройте программу для клиента. Рабочие описания останутся без изменений.</p></div><div ref={toolbarRef} className={styles.clientToolbar} /><div><button type="button" aria-expanded={previewOpen} onClick={() => setPreviewOpen(value => !value)}>{previewOpen ? "Скрыть предпросмотр" : "Показать предпросмотр"}</button> {!toolbarRef && <span role="status">{saveLabel}</span>} <button type="button" onClick={onSave} disabled={saving || invalidFields.size > 0}>Сохранить</button></div></header>
    <div className={styles.layout} data-preview-open={previewOpen}><div className={styles.editor} style={{ backgroundColor: trip.client_background ? paper[trip.client_background] : undefined }}>
      <div className={styles.editorTop}><Image src="/admin/travel-club.svg" alt="Travel Club" width={84} height={40} /><details className={styles.settings}><summary>Настройки страницы</summary><ColorSelect label="Фон программы" value={trip.client_background} onChange={value => onChange({ ...trip, client_background: value })} /><ColorSelect label="Цвет вступления" value={trip.client_intro_color} onChange={value => onChange({ ...trip, client_intro_color: value })} /></details></div>
      <PhotoEditor label="Обложка" tripId={tripId} value={trip.cover_photo_id} onChange={value => onPhotoChange("cover", value)} onBusyChange={busy => onPhotoBusy("cover", busy)} />
      <section className={styles.hero}><p className={styles.eyebrow}>Ваша программа путешествия</p>
        <TextEditor title label="Название поездки для клиента" placeholder="Добавить название" value={trip.client_title} onChange={value => onChange({ ...trip, client_title: value })} />
        <p>{formatDate(trip.start_date)}{trip.start_date.slice(0, 4) !== trip.end_date.slice(0, 4) && ` ${trip.start_date.slice(0, 4)}`} — {formatDate(trip.end_date)} {trip.end_date.slice(0, 4)} · {trip.participants} участников</p>
        <div style={{ color: trip.client_intro_color ? ink[trip.client_intro_color] : undefined }}><TextEditor label="Вступление" placeholder="Добавить вступление" value={trip.client_note} onChange={value => onChange({ ...trip, client_note: value })} /></div>
        
      </section>
      {[...trip.days].sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <section key={day.id} className={styles.day}><p className={styles.eyebrow}>День {index + 1} · {formatDate(day.date)}</p>
        <Override title label={`Название дня ${index + 1}`} value={day.client_title} original={day.title} onInvalid={invalid => setInvalid(`day:${day.id}`, invalid)} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_title: value } : row) })} />
        <TextEditor label={`Описание дня ${index + 1}`} placeholder="Добавить описание дня" value={day.client_note} onChange={value => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, client_note: value } : row) })} />
        <PhotoEditor label={`Фото дня ${index + 1}`} tripId={tripId} value={day.photo_id} onChange={value => onPhotoChange(day.id, value)} onBusyChange={busy => onPhotoBusy(day.id, busy)} />
        {trip.items.filter(item => item.day_id === day.id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}
      </section>)}
      {trip.items.some(item => !item.day_id) && <section><h3>Общие события поездки</h3>{trip.items.filter(item => !item.day_id).sort((a, b) => a.position - b.position).map(item => <EventEditor key={item.id} item={item} onInvalid={invalid => setInvalid(`item:${item.id}`, invalid)} onChange={patch => itemChange(item.id, patch)} />)}</section>}
    </div><aside className={styles.preview} hidden={!previewOpen}><h3>Предпросмотр Website</h3><p>Подтверждённая версия {version}{dirty || saving ? ". Текущие изменения ещё не показаны." : "."}</p><div className={styles.viewport} role="group" aria-label="Размер предпросмотра">{([["phone", "Телефон"], ["tablet", "Планшет"], ["desktop", "Компьютер"]] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={viewport === id} onClick={() => setViewport(id)}>{label}</button>)}</div><a href={previewUrl} target="_blank" rel="noopener noreferrer">Открыть предпросмотр в новой вкладке</a><div className={styles.frameWrap} ref={frameWrap}><div className={styles.frameCanvas} style={{ width: frameWidth * frameScale, height: 700 * frameScale }}><iframe title="Предпросмотр клиентской программы" src={previewUrl} className={styles.frame} data-viewport={viewport} style={{ transform: `scale(${frameScale})` }} /></div></div></aside></div>
  </section>;
}

function EventEditor({ item, onChange, onInvalid }: { item: ItemInput; onChange: (patch: Partial<ItemInput>) => void; onInvalid: (invalid: boolean) => void }) {
  const Icon = iconComponents[item.client_icon ?? "pin"];
  return <article className={styles.event}><time>{item.start_time?.slice(0, 5) || "—"}{item.end_time ? `–${item.end_time.slice(0, 5)}` : ""}</time>
    <details className={styles.iconEditor} onKeyDown={event => { if (event.key === "Escape" && !(event.target instanceof HTMLElement && event.target.getAttribute("aria-expanded") === "true")) { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }}><summary aria-label={`Изменить иконку: ${item.title}`} style={item.client_icon_color ? { backgroundColor: paper[item.client_icon_color], color: ink[item.client_icon_color] } : undefined}><Icon size={20} aria-hidden /></summary>
      <div className={styles.iconPopover} role="group" aria-label={`Иконка события ${item.title}`}>
        <div className={styles.iconChoices}>{icons.map(([id, label]) => { const Choice = iconComponents[id]; return <button key={id} type="button" aria-label={label} title={label} aria-pressed={item.client_icon === id} onClick={() => onChange({ client_icon: id })}><Choice size={18} aria-hidden /></button>; })}</div>
        <label>Иконка<BrandSelect value={item.client_icon ?? ""} onChange={event => onChange({ client_icon: (event.target.value || null) as ClientIcon | null })}><option value="">Стиль сайта</option>{icons.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</BrandSelect></label>
        <ColorSelect label="Цвет иконки" value={item.client_icon_color} onChange={value => onChange({ client_icon_color: value })} />
      </div>
    </details>
    <div><Override title label={`Название события ${item.title}`} value={item.client_title} original={item.title} onInvalid={onInvalid} onChange={value => onChange({ client_title: value })} />
    {item.location && <p className={styles.location}>{item.location}</p>}
    <div style={{ color: item.client_text_color ? ink[item.client_text_color] : undefined }}><Override label={`Описание события ${item.title}`} value={item.client_description} original={item.description} onChange={value => onChange({ client_description: value })} /></div>
    <TextEditor label={`Важная информация ${item.title}`} placeholder="Добавить важную информацию" value={item.client_note} onChange={value => onChange({ client_note: value })} />
    <Override label={`Инструкция встречи ${item.title}`} value={item.client_meeting_instructions} original="" onChange={value => onChange({ client_meeting_instructions: value })} />
    <details className={styles.settings}><summary>Цвет описания</summary><ColorSelect label="Цвет текста" value={item.client_text_color} onChange={value => onChange({ client_text_color: value })} /></details>
  </div></article>;
}
