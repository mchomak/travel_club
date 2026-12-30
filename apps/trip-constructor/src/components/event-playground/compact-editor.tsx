"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useFormContext } from "react-hook-form";
import { CalendarDays, ChevronDown, CircleDollarSign, Clock3, FileText, Info, Link, LockKeyhole, MapPin, Pencil, Plane, Settings, TrainFront, Users, X } from "lucide-react";
import type { ItemCalculation, ItemInput, TripInput } from "@/lib/contracts";
import { formatMoney, formatNumericDate, modeLabels } from "@/lib/trip-ui";
import { reviewTrip } from "@/lib/day-program";
import { scheduleDuration } from "./playground-schedule";
import { CompactFieldHints } from "@/components/trips/ui";
import { MultilineField } from "@/components/trips/multiline-field";
import { EventTitleField } from "@/components/trips/event-itinerary-sections";
import { maxTextLength } from "@/components/trips/event-editor-validation";
import styles from "./event-playground.module.css";

type Section = { id: string; title: string; summary: ReactNode; icon: typeof MapPin; content: ReactNode; fields: readonly (keyof ItemInput)[]; initiallyOpen?: boolean };

export function EditorSection({ id, title, summary, icon: Icon, content, fields, initiallyOpen }: Section) {
  const { formState: { errors } } = useFormContext<ItemInput>();
  const hasError = fields.some(field => errors[field]);
  return <details data-editor-section={id} className={styles.section} open={initiallyOpen}><summary><span className={styles.sectionIcon}><Icon size={21} aria-hidden /></span><span className={styles.sectionLabel}><strong>{title}</strong><small>{hasError ? "Проверьте заполнение" : summary}</small></span><ChevronDown className={styles.chevron} size={18} aria-hidden /></summary><div className={styles.sectionContent}>{content}</div></details>;
}

export function EventSummary({ item, trip, calculation, clarificationNotes = [], utcOutdated = false, onEditCategory, showIdentity = true }: { item: ItemInput; trip: TripInput; calculation: ItemCalculation | null; clarificationNotes?: string[]; utcOutdated?: boolean; onEditCategory?: () => void; showIdentity?: boolean }) {
  const start = item.type === "hotel" ? item.check_in : trip.days.find(day => day.id === item.day_id)?.date;
  const end = item.type === "hotel" ? item.check_out : trip.days.find(day => day.id === item.end_day_id)?.date;
  const startTime = item.type === "hotel" ? item.check_in_time : item.start_time;
  const endTime = item.type === "hotel" ? item.check_out_time : item.end_time;
  const duration = scheduleDuration(item, trip);
  const transport = ["train_bus", "transfer", "flight"].includes(item.type);
  const SummaryIcon = item.type === "flight" ? Plane : transport ? TrainFront : MapPin;
  const location = transport ? [item.departure_city, item.arrival_city].filter(Boolean).join(" → ") || item.location : item.location || item.map_place?.name;
  const showLocation = location && !item.title?.toLocaleLowerCase().includes(location.toLocaleLowerCase());
  const needsClarification = clarificationNotes.length > 0 || reviewTrip({ ...trip, items: [...trip.items.filter(existing => existing.id !== item.id), item] }).some(warning => warning.itemIds.includes(item.id));
  return <div className={styles.summary} role="group" aria-label="Сводка события">
    {showIdentity ? <div className={styles.summaryTitle}><span className={styles.summaryIcon}><SummaryIcon size={28} aria-hidden /></span><div><strong>{item.title || "Новое событие"}</strong>{showLocation && <p>{location}</p>}</div>{onEditCategory && <button type="button" className={styles.editCategory} aria-label="Изменить категорию" onClick={onEditCategory}><Pencil size={18} aria-hidden /></button>}</div> : <span className="sr-only">{item.title}</span>}
    <div className={styles.metrics}>
      <div><span><CalendarDays size={15} aria-hidden />Расписание</span><strong>{start ? formatNumericDate(start) : "Дата не указана"}{startTime && `, ${startTime.slice(0, 5)}`}{end && ` — ${formatNumericDate(end)}`}{endTime && `, ${endTime.slice(0, 5)}`}</strong></div>
      <div><span><Clock3 size={15} aria-hidden />Время в пути</span><strong>{utcOutdated ? "Проверьте часовые пояса" : transport && duration || "Не указано"}</strong></div>
      <div><span><Users size={15} aria-hidden />Участники</span><strong>{item.participants_override ?? trip.participants} человек</strong></div>
      <div><span><CircleDollarSign size={15} aria-hidden />Стоимость</span><strong>{item.price_pending ? "Цена не указана" : !item.included ? "Не в смете" : calculation ? formatMoney(calculation.normalized_amount, trip.base_currency) : "Не рассчитано"}</strong></div>
    </div>
    {needsClarification && <div className={styles.warning}><Info size={16} aria-hidden />Есть что уточнить</div>}
  </div>;
}

export function CompactEditor({ item, trip, calculation, categorySelector, editingCategory, onEditCategory, route, schedule, cost, links, advanced, onDelete, onClose, clarificationNotes, utcOutdated, onManualTitle, initialFocusField }: {
  item: ItemInput; trip: TripInput; calculation: ItemCalculation | null; categorySelector: ReactNode; editingCategory: boolean; onEditCategory: () => void; route: ReactNode; schedule: ReactNode; cost: ReactNode; links: ReactNode; advanced: ReactNode; onDelete?: () => void; onClose?: () => void; clarificationNotes?: string[]; isNew: boolean; utcOutdated?: boolean; onManualTitle: () => void; initialFocusField?: keyof ItemInput;
}) {
  const { register, formState: { errors } } = useFormContext<ItemInput>();
  const editor = useRef<HTMLDivElement>(null);
  const tabsId = useId();
  const [selectedSection, setSelectedSection] = useState("route");
  const appliedFocus = useRef(false);
  useLayoutEffect(() => { appliedFocus.current = false; }, [item.id, initialFocusField]);
  useEffect(() => {
    const node = editor.current;
    if (!node) return;
    function reveal(event: Event) {
      const section = (event.target as Element).closest<HTMLElement>("[data-editor-section]")?.dataset.editorSection;
      if (section) setSelectedSection(section === "links" || section === "stages" ? "route" : section);
    }
    node.addEventListener("constructor-editor-reveal", reveal);
    return () => node.removeEventListener("constructor-editor-reveal", reveal);
  }, []);
  useLayoutEffect(() => {
    if (!initialFocusField || editingCategory || appliedFocus.current) return;
    const root = editor.current;
    if (!root) return;
    const selector = initialFocusField === "currency" ? '[name="exchange_rate"]' : `[name="${initialFocusField}"]`;
    const point = initialFocusField === "map_place" || initialFocusField === "map_end_place" ? root.querySelector<HTMLElement>(`[data-point-side="${initialFocusField === "map_place" ? "start" : "end"}"]`) : null;
    const control = point?.querySelector<HTMLButtonElement>('[aria-controls]') ?? root.querySelector<HTMLElement>(selector);
    const section = control?.closest<HTMLElement>('[data-editor-section]');
    if (!control) return;
    const id = section?.dataset.editorSection;
    const targetSection = id === "links" || id === "stages" ? "route" : id;
    if (targetSection && selectedSection !== targetSection) { setSelectedSection(targetSection); return; }
    let details = control.closest("details");
    while (details) { details.open = true; details = details.parentElement?.closest("details") ?? null; }
    appliedFocus.current = true;
    if (point && control instanceof HTMLButtonElement) { control.click(); const timer = window.setTimeout(() => point.querySelector<HTMLElement>('input[role="combobox"]')?.focus(), 0); return () => window.clearTimeout(timer); }
    control.focus();
  }, [initialFocusField, editingCategory, selectedSection]);
  const startDate = item.type === "hotel" ? item.check_in : trip.days.find(day => day.id === item.day_id)?.date;
  const endDate = item.type === "hotel" ? item.check_out : trip.days.find(day => day.id === item.end_day_id)?.date ?? startDate;
  const startTime = item.type === "hotel" ? item.check_in_time : item.start_time;
  const endTime = item.type === "hotel" ? item.check_out_time : item.end_time;
  const needsAttention = !!clarificationNotes?.length || !!utcOutdated || reviewTrip({ ...trip, items: [...trip.items.filter(existing => existing.id !== item.id), item] }).some(warning => warning.itemIds.includes(item.id));
  const SummaryIcon = item.type === "flight" ? Plane : ["train_bus", "transfer"].includes(item.type) ? TrainFront : MapPin;
  const linkCount = [item.external_url, item.map_url, item.booking_url].filter(Boolean).length;
  const unitPrice = /^\d+(?:\.\d+)?$/.test(item.unit_price) ? formatMoney(item.unit_price, item.currency) : "Цена не указана";
  const costSummary = item.price_pending ? `Стоимость неизвестна · ${item.included ? "В смете" : "Не в смете"}` : `${modeLabels[item.calculation_mode]} · ${unitPrice}${calculation ? ` · Итого ${formatMoney(calculation.original_amount, item.currency)}` : " · Не рассчитано"} · ${item.included ? "В смете" : "Не в смете"}`;
  const sections: Section[] = [
    { id: "route", initiallyOpen: true, title: "Маршрут", icon: MapPin, fields: ["title", "location", "map_place", "map_end_place"], summary: [item.departure_label, item.arrival_label].filter(Boolean).join(" → ") || item.location || "Не указан", content: route },
    { id: "schedule", initiallyOpen: true, title: "Расписание", icon: CalendarDays, fields: ["day_id", "end_day_id", "start_time", "end_time", "check_in", "check_out", "check_in_time", "check_out_time", "departure_utc_offset_minutes", "arrival_utc_offset_minutes", "airport_before_minutes", "airport_after_minutes"], summary: [startDate && `${item.type === "hotel" ? "Заезд" : "Отправление"} ${formatNumericDate(startDate)}${startTime ? `, ${startTime.slice(0, 5)}` : ""}`, endDate && (item.type === "hotel" || endTime) && `${item.type === "hotel" ? "Выезд" : "Прибытие"} ${formatNumericDate(endDate)}${endTime ? `, ${endTime.slice(0, 5)}` : ""}`].filter(Boolean).join(" · ") || "Не указано", content: schedule },
    { id: "cost", initiallyOpen: true, title: "Стоимость", icon: CircleDollarSign, fields: ["unit_price", "currency", "quantity", "participants_override", "capacity", "rooms_override", "duration_days", "calculation_mode"], summary: costSummary, content: cost },
    { id: "links", title: "Билеты и ссылки", icon: Link, fields: ["external_url", "map_url", "booking_url"], summary: `${linkCount ? `Ссылок: ${linkCount}` : "Ссылки не добавлены"} · ${item.publish_external_url ? "Видны клиенту" : "Скрыты от клиента"}`, content: links },
    { id: "notes", title: "Описание для клиента", icon: FileText, fields: ["description", "client_note"], summary: item.description || item.client_note || "Не заполнено", content: <div className={styles.textFields}><MultilineField label="Описание события" registration={register("description", { validate: maxTextLength(10000) })} error={errors.description?.message} /><MultilineField label="Важная информация для клиента" registration={register("client_note", { validate: maxTextLength(10000) })} error={errors.client_note?.message} /></div> },
    { id: "notes", title: "Внутренние заметки", icon: LockKeyhole, fields: ["internal_note"], summary: item.internal_note?.trim() ? "Добавлена заметка" : "Не заполнены", content: <div className={styles.privateNote}><span>Только команда</span><MultilineField label="Внутренняя заметка" registration={register("internal_note", { validate: maxTextLength(10000) })} error={errors.internal_note?.message} /></div> },
    { id: "stages", title: "Дополнительные настройки", icon: Settings, fields: ["stages"], summary: item.stages?.length ? `Этапов: ${item.stages.length}` : "Этапы события", content: <div className={styles.advancedSettings}>{advanced}</div> },
  ];
  return <CompactFieldHints.Provider value><div ref={editor} id={`${tabsId}-scroll`} data-event-scrollport className={styles.compact}>{onClose && <button type="button" className="icon-button" aria-label={item.type === "flight" ? "Закрыть редактор перелёта" : "Закрыть редактор события"} onClick={onClose}><X size={20} aria-hidden /></button>}{editingCategory ? categorySelector : <><button type="button" className={styles.editCategoryInline} onClick={onEditCategory}>Изменить категорию</button><div className={styles.summaryCard}><div className={styles.summaryIdentity}><span className={styles.summaryIcon}><SummaryIcon size={28} aria-hidden /></span><EventTitleField item={item} autoFocus={false} onManualTitle={onManualTitle} label="Название события" /></div><details className={styles.summaryFold} open><summary>Сводка события {needsAttention && <span>· Есть что уточнить</span>}</summary><EventSummary item={item} trip={trip} calculation={calculation} clarificationNotes={clarificationNotes} utcOutdated={utcOutdated} showIdentity={false} /></details></div><div className={styles.editorTabs} role="tablist" aria-label="Разделы редактора">{([
        ["route", "Основное"], ["schedule", "Расписание"], ["cost", "Стоимость"], ["notes", "Описание"]
      ] as const).map(([id, label]) => <button key={id} id={`${tabsId}-${id}`} role="tab" type="button" aria-selected={selectedSection === id} aria-controls={`${tabsId}-${id}-panel`} tabIndex={selectedSection === id ? 0 : -1} onClick={() => setSelectedSection(id)} onKeyDown={event => {
        const buttons = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
        const index = buttons.indexOf(event.currentTarget);
        const next = event.key === "ArrowRight" ? (index + 1) % buttons.length : event.key === "ArrowLeft" ? (index + buttons.length - 1) % buttons.length : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1;
        if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); buttons[next]?.click(); }
      }}>{label}</button>)}</div><div className={styles.sections}>{["route", "schedule", "cost", "notes"].map(id => <div key={id} id={`${tabsId}-${id}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${id}`} hidden={selectedSection !== id}>{sections.filter(section => (section.id === "links" || section.id === "stages" ? "route" : section.id) === id).map(section => <EditorSection key={section.title} {...section} />)}</div>)}</div>{onDelete && <button type="button" className={styles.deleteAction} onClick={onDelete}>Удалить элемент</button>}</>}</div></CompactFieldHints.Provider>;
}
