"use client";
import { BrandDate, BrandSelect } from "./brand-fields";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import styles from "./trip-calendar.module.css";
import type { Calculation, DayInput, EventStage, ItemInput, ItemType } from "@/lib/contracts";
import { buildCalendarEntries, type AirportKind } from "@/lib/calendar";
import { minuteOfTime, moveEvent, moveHotel, resizeEvent, selectionRange, timeOfMinute } from "@/lib/calendar-interaction";

const HOUR_HEIGHT = 96;
const cardTop = (minute: number, hourHeight: number) => minute / 60 * hourHeight;
// Leave a two-pixel gap while giving short events the height of 15 minutes.
const cardHeight = (start: number, end: number, hourHeight: number) => Math.max(15, end - start) / 60 * hourHeight - 2;

// Lanes are visual only: the underlying schedule retains its real duration.
function visualLanes<T extends { date: string; startMinute: number; endMinute: number; lane: number; laneCount: number }>(entries: T[], hourHeight: number): T[] {
  const result = entries.map(entry => ({ ...entry })).sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute || b.endMinute - a.endMinute);
  let group: T[] = [], active: T[] = [], date = "";
  const finish = () => { const count = Math.max(1, ...group.map(entry => entry.lane + 1)); group.forEach(entry => { entry.laneCount = count; }); group = []; };
  for (const entry of result) {
    if (entry.date !== date) { finish(); active = []; date = entry.date; }
    active = active.filter(previous => cardTop(previous.startMinute, hourHeight) + cardHeight(previous.startMinute, previous.endMinute, hourHeight) > cardTop(entry.startMinute, hourHeight));
    if (!active.length && group.length) finish();
    const occupied = new Set(active.map(previous => previous.lane));
    entry.lane = 0;
    while (occupied.has(entry.lane)) entry.lane++;
    active.push(entry); group.push(entry);
  }
  finish();
  return result;
}

const priority = (type: ItemType) => type === "transfer" || type === "meal" ? "secondary" : type === "insurance" || type === "other" ? "tertiary" : "primary";
const labels: Record<ItemType, string> = {
  flight: "Перелёт", train_bus: "Поезд или автобус", transfer: "Трансфер", hotel: "Отель",
  excursion: "Экскурсия", activity: "Занятие", rental: "Аренда", insurance: "Страхование", meal: "Еда", other: "Событие",
};
const colors: Record<ItemType, { background: string; border: string }> = {
  flight: { background: "#254f77", border: "#70b9ef" }, train_bus: { background: "#35536d", border: "#8db7d6" },
  transfer: { background: "#354958", border: "#8199a9" }, hotel: { background: "#255d58", border: "#80d9c6" },
  excursion: { background: "#70523b", border: "#e9b786" }, activity: { background: "#66506b", border: "#d9a5dd" },
  rental: { background: "#555d39", border: "#c5d681" }, insurance: { background: "#4d5763", border: "#b2bfcd" },
  meal: { background: "#354958", border: "#8199a9" },
  other: { background: "#2b3c4b", border: "#647988" },
};

function pageSizeForWidth(width: number, compact: boolean): number {
  return Math.max(1, Math.min(7, Math.floor((width - 48) / (compact ? 100 : 180))));
}
type CalendarScale = "auto" | "1" | "3" | "7" | "trip";
function readScale(key?: string): CalendarScale {
  if (!key) return "auto";
  try {
    const stored = localStorage.getItem(key);
    return stored === "auto" || stored === "1" || stored === "3" || stored === "7" || stored === "trip" ? stored : "7";
  } catch { return "7"; }
}
function subscribeScale(update: () => void) {
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}
const timeOf = timeOfMinute;
function dateLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("ru-RU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

export interface TripCalendarProps {
  days: DayInput[];
  items: ItemInput[];
  calculation?: Calculation | null;
  baseCurrency?: string;
  onOpenItem: (itemId: string) => void;
  onOpenAirport?: (itemId: string, kind: AirportKind) => void;
  onCreateRange?: (dayId: string, start: string, end: string) => void;
  onMoveItem?: (itemId: string, dayId: string, start: string, end: string, endDayId: string | null) => void;
  onMoveHotel?: (itemId: string, checkIn: string, checkOut: string, dayId: string) => void;
  onEditDay?: (dayId: string) => void;
  onSelectDate?: (dayId: string) => void;
  selectedDayId?: string | null;
  visibleDayId?: string | null;
  title?: string;
  accessibleLabel?: string;
  compact?: boolean;
  /** Optional account-and-trip-specific local preference key, only for the workspace calendar. */
  preferenceKey?: string;
  renderNavigation?: (controls: {
    previous?: () => void; next?: () => void;
  }) => ReactNode;
  selectedItemId?: string | null;
  onSelectItem?: (itemId: string) => void;
}

type Gesture = { kind: "create" | "event" | "hotel" | "resize"; pointerId: number; pointerType: string; startX: number; startY: number; dayId: string; anchorMinute: number; currentMinute: number; targetDayId: string; dragged: boolean; active: boolean; itemId?: string; segmentDate?: string; anchorDayIndex?: number; captureTarget?: HTMLElement };

function eventCount(count: number): string { return `${count} ${count % 10 === 1 && count % 100 !== 11 ? "событие" : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? "события" : "событий"}`; }


function stageCount(count: number): string {
  const word = count % 10 === 1 && count % 100 !== 11 ? "этап" : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? "этапа" : "этапов";
  return `${count} ${word}`;
}

function preciseStageMinute(time: string | null): number | null {
  if (!time) return null;
  const match = /^(\d{2}):(\d{2})(?::([0-5]\d)(?:\.(\d{1,6}))?)?$/.exec(time);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return Number(match[1]) * 60 + Number(match[2]) + Number(`${match[3] ?? "0"}.${match[4] ?? "0"}`) / 60;
}

function StageCardContent({ title, time, stages, descriptionId, startMinute, hourHeight }: { title: string; time: string; stages: EventStage[]; descriptionId: string; startMinute: number; hourHeight: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleMeasureRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, titleWidth: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = (width: number, height: number) => {
      const titleWidth = titleMeasureRef.current?.scrollWidth ?? 0;
      setSize(previous => previous.width === width && previous.height === height && previous.titleWidth === titleWidth ? previous : { width, height, titleWidth });
    };
    const rect = element.getBoundingClientRect();
    update(rect.width, rect.height);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [title]);
  const compact = size.height < 30;
  const twoLineTitle = !compact && size.height >= 60 && size.titleWidth > size.width;
  const headerHeight = twoLineTitle ? 30 : 15;
  const headerBottom = headerHeight + 15;
  const positionStages = (reserve: number) => {
  const positioned: { stage: EventStage; top: number; height: number }[] = [];
  if (!compact && size.width >= 75) {
    for (const [index, stage] of stages.entries()) {
      const minute = preciseStageMinute(stage.start_time);
      const actualTop = minute == null ? null : (minute - startMinute) / 60 * hourHeight;
      if (actualTop != null && (actualTop < 0 || actualTop >= size.height)) continue;
      const previousBottom = positioned.length ? positioned[positioned.length - 1].top + positioned[positioned.length - 1].height : headerBottom;
      const top = actualTop == null ? previousBottom : Math.max(headerBottom, actualTop);
      if (top < previousBottom) continue;
      const nextMinute = stages.slice(index + 1).map(item => preciseStageMinute(item.start_time)).find(value => value != null && (value - startMinute) / 60 * hourHeight > top);
      const nextTop = nextMinute == null ? size.height : (nextMinute - startMinute) / 60 * hourHeight;
      const available = Math.min(size.height - top - reserve, nextTop - top);
      if (available < 18) continue;
      positioned.push({ stage, top, height: Math.min(36, available) });
    }
  }
  return positioned;
  };
  const initial = positionStages(0);
  const positioned = initial.length < stages.length ? positionStages(18) : initial;
  const visible = positioned.length;
  const hidden = stages.length - visible;
  return <div ref={ref} className="trip-calendar-stage-content">
    <span id={descriptionId} className="trip-calendar-stage-description">{stageCount(stages.length)}{positioned.map(({ stage }) => `; ${stage.start_time ? `${stage.start_time} ` : ""}${stage.title}`).join("")}{hidden > 0 ? `; скрыто: ${stageCount(hidden)}; открыть в редакторе` : ""}</span>
    <span ref={titleMeasureRef} aria-hidden="true" className="trip-calendar-stage-measure">{title}</span>
    <div className={`trip-calendar-stage-header${twoLineTitle ? " trip-calendar-stage-header--two" : ""}`}><strong>{compact ? `${title} · ${time}` : title}</strong>{compact && <span>+{stages.length}</span>}</div>
    {!compact && <div className="trip-calendar-stage-meta"><span>{size.width < 160 ? time.replaceAll(" — ", "–") : time}</span><span>{visible === 0 ? "+" : ""}{size.width < 160 ? stages.length : stageCount(stages.length)}</span></div>}
    {positioned.length > 1 && <div className="trip-calendar-stage-line" style={{ top: positioned[0].top + 7, height: positioned[positioned.length - 1].top - positioned[0].top }} />}
    {positioned.map(({ stage, top, height }) => <div className="trip-calendar-stage-row" style={{ top, height }} key={stage.id}><span className="trip-calendar-stage-time">{stage.start_time || ""}</span><span style={{ WebkitLineClamp: height < 36 ? 1 : 2 }}>{stage.title}</span></div>)}
    {!compact && size.height >= headerBottom + 18 && hidden > 0 && <div className="trip-calendar-stage-more">+{stageCount(hidden)}</div>}
  </div>;
}

/** Responsive calendar with local wall-clock positioning and date-only hotel spans. */
export function TripCalendar({ days, items, calculation, baseCurrency, onOpenItem, onOpenAirport, onCreateRange, onMoveItem, onMoveHotel, onEditDay, onSelectDate, selectedDayId, visibleDayId, title, accessibleLabel = "Календарь поездки", compact = false, preferenceKey, renderNavigation, selectedItemId, onSelectItem }: TripCalendarProps) {
  const calendarId = useId();
  const hourHeight = compact ? 64 : preferenceKey ? 54 : HOUR_HEIGHT;
  const orderedDays = useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const [responsivePageSize, setPageSize] = useState(7);
  const storedScale = useSyncExternalStore(subscribeScale, () => readScale(preferenceKey), () => preferenceKey ? "7" as const : "auto" as const);
  const [scaleOverride, setScaleOverride] = useState<{ key: string; value: CalendarScale } | null>(null);
  const scale = scaleOverride && scaleOverride.key === preferenceKey ? scaleOverride.value : storedScale;
  const [pageStart, setPageStart] = useState(0);
  const [touchSelect, setTouchSelect] = useState(false);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const holdTimer = useRef<number | null>(null);
  const clearGesture = useCallback(() => { if (holdTimer.current !== null) window.clearTimeout(holdTimer.current); holdTimer.current = null; gestureRef.current = null; setGesture(null); }, []);
  useEffect(() => {
    const cancel = () => clearGesture();
    const visibility = () => { if (document.visibilityState !== "visible") cancel(); };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", cancel); document.removeEventListener("visibilitychange", visibility); if (holdTimer.current !== null) window.clearTimeout(holdTimer.current); };
  }, [clearGesture]);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollPosition = useRef<{ top: number; left: number } | null>(null);
  const suppressClick = useRef<string | null>(null);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const holdMove = (event: TouchEvent) => {
      const current = gestureRef.current;
      const touch = event.touches[0];
      if (current?.pointerType === "touch" && current.active && touch && Math.hypot(touch.clientX - current.startX, touch.clientY - current.startY) >= 7) {
        current.dragged = true;
        event.preventDefault();
      }
    };
    surface.addEventListener("touchmove", holdMove, { passive: false });
    return () => surface.removeEventListener("touchmove", holdMove);
  }, [visibleDayId, scale]);
  const pageSize = preferenceKey && scale !== "auto" && scale !== "trip" ? Number(scale) : responsivePageSize;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    let restored = false;
    const update = (width: number) => {
      if (width <= 0) return;
      setPageSize(pageSizeForWidth(width, compact));
      if (preferenceKey && !restored) {
        restored = true;
        element.scrollTop = scrollPosition.current?.top ?? hourHeight * 8;
        element.scrollLeft = scrollPosition.current?.left ?? 0;
      }
    };
    update(element.clientWidth);
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(entries => { if (entries[0]) update(entries[0].contentRect.width); });
      observer.observe(element);
      return () => observer.disconnect();
    }
    const resize = () => update(element.clientWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [compact, hourHeight, orderedDays.length, preferenceKey, scale, visibleDayId]);
  const safeStart = Math.min(pageStart, Math.max(0, orderedDays.length - 1));
  const visibleDays = visibleDayId ? orderedDays.filter(day => day.id === visibleDayId) : scale === "trip" && preferenceKey ? orderedDays : orderedDays.slice(safeStart, safeStart + pageSize);
  const entries = useMemo(() => buildCalendarEntries(orderedDays, items, visibleDays.map(day => day.date)), [orderedDays, items, visibleDays]);
  const visualEntries = useMemo(() => visualLanes([...entries.events, ...entries.airportBlocks], hourHeight), [entries, hourHeight]);
  const gridStyle: CSSProperties = { display: "grid", gridTemplateColumns: `48px repeat(${visibleDays.length}, minmax(0, 1fr))` };
  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const summaries = useMemo(() => visibleDays.map(day => {
    const ids = new Set([...entries.events.filter(event => event.date === day.date).map(event => event.itemId),
      ...entries.hotelBars.filter(bar => day.date >= bar.startDate && day.date < bar.endDate).map(bar => bar.itemId),
      ...entries.markers.filter(marker => marker.date === day.date).map(marker => marker.itemId)]);
    const total = calculation?.days?.find(value => value.day_id === day.id)?.total ?? null;
    return { dayId: day.id, count: ids.size, total };
  }), [visibleDays, entries, calculation]);
  const money = (value: string) => {
    const [whole, fraction = "00"] = value.split(".");
    return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")},${fraction.padEnd(2, "0")} ${baseCurrency ?? ""}`.trim();
  };

  const dayAt = (x: number) => visibleDays.find(day => {
    const rect = surfaceRef.current?.querySelector<HTMLElement>(`.trip-calendar-day[data-date="${day.date}"]`)?.getBoundingClientRect();
    return rect && x >= rect.left && x < rect.right;
  });
  const minuteAt = (dayId: string, y: number) => {
    const date = orderedDays.find(day => day.id === dayId)?.date;
    const rect = date ? surfaceRef.current?.querySelector<HTMLElement>(`.trip-calendar-day[data-date="${date}"]`)?.getBoundingClientRect() : null;
    return rect ? Math.round((y - rect.top) / hourHeight * 60) : 0;
  };
  const eventMove = (item: ItemInput, current: Gesture) => {
    if (current.currentMinute < 0 || current.currentMinute >= 1440) return null;
    const sourceDate = orderedDays.find(day => day.id === item.day_id)?.date;
    const segmentOffset = sourceDate && current.segmentDate ? orderedDays.findIndex(day => day.date === current.segmentDate) - orderedDays.findIndex(day => day.date === sourceDate) : 0;
    const originalStart = minuteOfTime(item.start_time);
    if (originalStart === null) return null;
    const rawMinute = originalStart + current.currentMinute - current.anchorMinute;
    const dayShift = Math.floor(rawMinute / 1440);
    const targetIndex = orderedDays.findIndex(day => day.id === current.targetDayId) - segmentOffset + dayShift;
    const startDay = orderedDays[targetIndex];
    return startDay ? moveEvent(item, orderedDays, startDay.id, rawMinute - dayShift * 1440) : null;
  };
  const begin = (event: ReactPointerEvent<HTMLElement>, initial: Omit<Gesture, "pointerId" | "pointerType" | "startX" | "startY" | "currentMinute" | "targetDayId" | "dragged" | "active" | "captureTarget">) => {
    if (event.button !== 0) return;
    if (preferenceKey && initial.kind === "event") {
      const item = initial.itemId ? itemById.get(initial.itemId) : undefined;
      const simple = item && ["activity", "rental", "meal", "other"].includes(item.type) && !item.end_day_id && !(item.stages?.length) && item.departure_utc_offset_minutes == null && item.arrival_utc_offset_minutes == null;
      if (!simple) return;
    }
    const next: Gesture = { ...initial, pointerId: event.pointerId, pointerType: event.pointerType, startX: event.clientX, startY: event.clientY, currentMinute: initial.anchorMinute, targetDayId: initial.dayId, dragged: false, active: event.pointerType !== "touch" || touchSelect, captureTarget: event.currentTarget };
    gestureRef.current = next;
    if (next.active) {
      setGesture(next);
      if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
    } else {
      holdTimer.current = window.setTimeout(() => {
        const current = gestureRef.current;
        if (!current || current.pointerId !== next.pointerId) return;
        const active = { ...current, active: true, dragged: false };
        gestureRef.current = active; setGesture(active);
        if (active.captureTarget?.setPointerCapture) active.captureTarget.setPointerCapture(active.pointerId);
      }, 400);
    }
  };
  const updateGesture = (event: ReactPointerEvent<HTMLElement>) => {
    const current = gestureRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY) >= 7;
    if (current.pointerType === "touch" && !current.active) {
      if (moved) clearGesture();
      return;
    }
    const dragged = current.dragged || moved;
    const targetDay = dayAt(event.clientX) ?? orderedDays.find(day => day.id === current.targetDayId);
    const next = { ...current, dragged, targetDayId: targetDay?.id ?? current.targetDayId, currentMinute: minuteAt(targetDay?.id ?? current.dayId, event.clientY) };
    gestureRef.current = next; setGesture(next);
    if (dragged) event.preventDefault();
  };
  const finishGesture = (event: ReactPointerEvent<HTMLElement>) => {
    if (!gestureRef.current || gestureRef.current.pointerId !== event.pointerId) return;
    updateGesture(event);
    const current = gestureRef.current;
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current); holdTimer.current = null;
    gestureRef.current = null; setGesture(null);
    if (!current) return;
    if (current.pointerType === "touch" && current.active && current.itemId) {
      suppressClick.current = current.itemId;
      window.setTimeout(() => { suppressClick.current = null; }, 0);
    }
    if (current.kind === "create") {
      if (current.pointerType === "touch" && !current.active && current.dragged) return;
      const range = selectionRange(current.anchorMinute, current.currentMinute, current.dragged);
      onCreateRange?.(current.dayId, range.start, range.end);
    } else if (current.dragged && current.itemId) {
      suppressClick.current = current.itemId;
      window.setTimeout(() => { suppressClick.current = null; }, 0);
      if (!dayAt(event.clientX)) return;
      const item = itemById.get(current.itemId);
      if (item && current.kind === "resize") {
        const result = resizeEvent(item, current.currentMinute);
        if (result) {
          const dayIndex = orderedDays.findIndex(day => day.id === item.day_id);
          const endDay = result.crossesMidnight ? orderedDays[dayIndex + 1]?.id ?? null : null;
          if (!result.crossesMidnight || endDay) onMoveItem?.(item.id, item.day_id!, result.start, result.end, endDay);
        }
      } else if (item && current.kind === "event") {
        const result = eventMove(item, current);
        if (result) onMoveItem?.(item.id, result.dayId, result.start, result.end, result.endDayId);
      } else if (item && current.kind === "hotel") {
        const targetIndex = orderedDays.findIndex(day => day.id === current.targetDayId);
        const sourceIndex = orderedDays.findIndex(day => day.date === item.check_in);
        const shifted = orderedDays[sourceIndex + targetIndex - (current.anchorDayIndex ?? targetIndex)];
        const result = shifted && moveHotel(item, orderedDays, shifted.id);
        if (result) onMoveHotel?.(item.id, result.checkIn, result.checkOut, result.dayId);
      }
    }
  };
  const open = (itemId: string) => {
    if (suppressClick.current === itemId) { suppressClick.current = null; return; }
    onSelectItem?.(itemId);
    onOpenItem(itemId);
  };
  const movingItem = gesture?.dragged && gesture.itemId ? itemById.get(gesture.itemId) : undefined;
  const eventPreview = movingItem && gesture?.kind === "event" ? eventMove(movingItem, gesture) : null;
  const resizePreview = movingItem && gesture?.kind === "resize" ? resizeEvent(movingItem, gesture.currentMinute) : null;
  const previewSegments = new Map<string, { start: number; end: number }>();
  if (eventPreview) {
    const first = orderedDays.findIndex(day => day.id === eventPreview.dayId);
    const last = eventPreview.endDayId ? orderedDays.findIndex(day => day.id === eventPreview.endDayId) : first;
    for (let index = first; index <= last; index++) {
      const start = index === first ? minuteOfTime(eventPreview.start) ?? 0 : 0;
      const end = index === last ? minuteOfTime(eventPreview.end) ?? 1440 : 1440;
      if (orderedDays[index] && end > start) previewSegments.set(orderedDays[index].id, { start, end });
    }
  }
  const hotelPreview = movingItem && gesture?.kind === "hotel" ? (() => {
    const targetIndex = orderedDays.findIndex(day => day.id === gesture.targetDayId);
    const sourceIndex = orderedDays.findIndex(day => day.date === movingItem.check_in);
    const shifted = orderedDays[sourceIndex + targetIndex - (gesture.anchorDayIndex ?? targetIndex)];
    return shifted ? moveHotel(movingItem, orderedDays, shifted.id) : null;
  })() : null;

  const gridLine = compact || preferenceKey ? "#e4e6e2" : "#395064";
  if (!visibleDays.length) return <section className="trip-calendar trip-calendar-empty" aria-label={accessibleLabel}><p>Добавьте даты поездки, чтобы увидеть календарь.</p></section>;

  return <section className={`trip-calendar${preferenceKey ? ` ${styles.workspace}${scale === "1" ? ` ${styles.oneDay}` : scale === "3" ? ` ${styles.threeDays}` : ""}` : ""}`} aria-label={accessibleLabel} style={{ color: "#edf4f8", background: "#142333", borderRadius: 16, padding: 16 }}>
    {title && <h2>{title}</h2>}
    {preferenceKey && !visibleDayId && <div className={styles.controls}>
      <h2>Календарь поездки</h2>
      <label className={styles.scale}><span className={styles.srOnly}>Масштаб календаря</span>
        <BrandSelect aria-label="Масштаб календаря" value={scale} onChange={event => {
          const next = event.target.value as CalendarScale;
          setScaleOverride({ key: preferenceKey, value: next });
          try { localStorage.setItem(preferenceKey, next); } catch { /* Display preference is optional. */ }
          const selectedIndex = orderedDays.findIndex(day => day.id === selectedDayId);
          const nextSize = next === "auto" || next === "trip" ? responsivePageSize : Number(next);
          if (selectedIndex >= 0 && (selectedIndex < safeStart || selectedIndex >= safeStart + nextSize)) setPageStart(selectedIndex);
        }}><option value="auto">Автоматически</option><option value="1">1 день</option><option value="3">3 дня</option><option value="7">Неделя</option><option value="trip">Вся поездка</option></BrandSelect>
      </label>
      {scale !== "trip" && <div className={styles.paging}>
        <button type="button" aria-label="Предыдущие дни" disabled={safeStart === 0} onClick={() => setPageStart(Math.max(0, safeStart - pageSize))}>‹</button>
        <button type="button" aria-label="Следующие дни" disabled={safeStart + pageSize >= orderedDays.length} onClick={() => setPageStart(safeStart + pageSize)}>›</button>
      </div>}
      <details className={styles.options}><summary aria-label="Настройки календаря">Настройки</summary>
        <label className={styles.dateJump}>Перейти к дате
          <BrandDate aria-label="Перейти к дате" min={orderedDays[0].date} max={orderedDays[orderedDays.length - 1].date} value={orderedDays.find(day => day.id === selectedDayId)?.date ?? ""} onChange={event => {
            const index = orderedDays.findIndex(day => day.date === event.target.value);
            if (index < 0) return;
            setPageStart(index); onSelectDate?.(orderedDays[index].id);
          }} />
        </label>
        {(onCreateRange || onMoveItem || onMoveHotel) && <button type="button" aria-pressed={touchSelect} onClick={() => setTouchSelect(value => !value)}>{touchSelect ? "Редактирование касанием включено" : "Выбирать и переносить касанием"}</button>}
      </details>
      {onCreateRange && <button type="button" className={styles.add} onClick={() => onCreateRange(selectedDayId && orderedDays.some(day => day.id === selectedDayId) ? selectedDayId : visibleDays[0].id, "09:00", "10:00")}><Plus aria-hidden="true" size={18} /> Добавить событие</button>}
    </div>}
    {!preferenceKey && scale !== "trip" && (renderNavigation ? renderNavigation({
      previous: visibleDayId || safeStart === 0 ? undefined : () => setPageStart(Math.max(0, safeStart - pageSize)),
      next: visibleDayId || safeStart + pageSize >= orderedDays.length ? undefined : () => setPageStart(safeStart + pageSize),
    }) : <div className="trip-calendar-navigation" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
      <button type="button" className="trip-calendar-prev" disabled={!!visibleDayId || safeStart === 0} onClick={() => setPageStart(Math.max(0, safeStart - pageSize))} aria-label="Предыдущие дни">← Назад</button>
      <strong>Дни {orderedDays.findIndex(day => day.id === visibleDays[0].id) + 1}–{orderedDays.findIndex(day => day.id === visibleDays[visibleDays.length - 1].id) + 1} из {orderedDays.length} · {dateLabel(visibleDays[0].date)} — {dateLabel(visibleDays[visibleDays.length - 1].date)}</strong>
      <button type="button" className="trip-calendar-next" disabled={!!visibleDayId || safeStart + pageSize >= orderedDays.length} onClick={() => setPageStart(safeStart + pageSize)} aria-label="Следующие дни">Вперёд →</button>
      {(onCreateRange || onMoveItem || onMoveHotel) && <button type="button" aria-pressed={touchSelect} onClick={() => setTouchSelect(value => !value)}>{compact ? "Правка касанием" : touchSelect ? "Редактирование касанием включено" : "Выбирать и переносить касанием"}</button>}
    </div>)}
    {preferenceKey && scale === "trip" && !visibleDayId ? <section className={styles.overview} aria-label="Обзор поездки">
      {Array.from({ length: Math.ceil(orderedDays.length / 7) }, (_, weekIndex) => {
        const week = orderedDays.slice(weekIndex * 7, weekIndex * 7 + 7);
        return <section className={styles.week} key={week[0].id} aria-label={`Неделя ${weekIndex + 1}`}>
          <h3>Неделя {weekIndex + 1}<span>{dateLabel(week[0].date)} — {dateLabel(week[week.length - 1].date)}</span></h3>
          <div className={styles.days}>
            {week.map(day => {
              const dayItems = items.filter(item => item.day_id === day.id || item.end_day_id === day.id || (item.type === "hotel" && !!item.check_in && !!item.check_out && day.date >= item.check_in && day.date < item.check_out));
              const summary = summaries.find(value => value.dayId === day.id);
              return <button className={styles.day} type="button" key={day.id} aria-current={selectedDayId === day.id ? "date" : undefined} onClick={() => { setPageStart(orderedDays.findIndex(value => value.id === day.id)); onSelectDate?.(day.id); }}>
                <strong>{dateLabel(day.date)}</strong>{day.city && <small>{day.city}</small>}{day.status && <small>{day.status}</small>}
                <span>{eventCount(summary?.count ?? dayItems.length)}</span>
                <ul>{dayItems.slice(0, 4).map(item => <li key={item.id}>{item.title}</li>)}</ul>
                {dayItems.length > 4 && <small>+{dayItems.length - 4} ещё</small>}
              </button>;
            })}
          </div>
        </section>;
      })}
    </section> : <div ref={scrollRef} className="trip-calendar-scroll" onScroll={event => {
      if (preferenceKey) scrollPosition.current = { top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft };
    }} style={{ overflowX: preferenceKey && scale !== "auto" ? "auto" : "hidden", overflowY: "auto",
      maxHeight: preferenceKey ? "min(68dvh, 640px)" : "90vh", minHeight: preferenceKey ? 0 : 740 }}>
      <div ref={surfaceRef} className={`trip-calendar-surface${preferenceKey && scale === "7" ? ` ${styles.weekSurface}` : ""}`} style={preferenceKey && scale !== "auto" && scale !== "7" ? { minWidth: 48 + visibleDays.length * 132 } : undefined} onPointerMove={updateGesture} onPointerUp={finishGesture} onPointerCancel={clearGesture} onLostPointerCapture={clearGesture}>
        <div className="trip-calendar-header">
        <div className="trip-calendar-dates" style={gridStyle}>
          <span aria-hidden="true" />
          {visibleDays.map(day => {
            const content = <><strong>{dateLabel(day.date)}</strong>{day.status && <small>{day.status}</small>}{day.city && <small>{day.city}</small>}</>;
            const style = { padding: 8, textAlign: "left" as const, color: "inherit", border: "1px solid #395064", background: selectedDayId === day.id ? "#29445c" : "#1c3144" };
            const summary = summaries.find(value => value.dayId === day.id)!;
            return <div key={day.id} style={{ background: selectedDayId === day.id ? "#29445c" : "#1c3144", border: "1px solid #395064" }}>
              <div className="trip-calendar-day-heading-row">
                {onSelectDate
                  ? <button type="button" className="trip-calendar-day-heading" onClick={() => onSelectDate(day.id)} aria-current={selectedDayId === day.id ? "date" : undefined} style={{ ...style, flex: 1, minWidth: 0, width: "auto" }}>{content}</button>
                  : <div className="trip-calendar-day-heading" style={{ ...style, flex: 1, minWidth: 0 }}>{content}</div>}
                {onEditDay && <button type="button" className="trip-calendar-day-edit" onClick={() => onEditDay(day.id)} aria-label={`Изменить день ${dateLabel(day.date)}`} style={{ minWidth: 44, minHeight: 44, width: 44, alignSelf: "center", padding: 0, color: "inherit", background: "#24394d", border: "1px solid #547089", borderRadius: 8 }}><Pencil aria-hidden="true" size={18} /></button>}
              </div>
              {!compact && (preferenceKey
                ? <div className={styles.daySummary} aria-label={`${eventCount(summary.count)}, стоимость событий ${summary.total === null ? "не рассчитана" : money(summary.total)}`} title={`${eventCount(summary.count)} · ${summary.total === null ? "Стоимость не рассчитана" : money(summary.total)}`}>{eventCount(summary.count)} · {summary.total === null ? "—" : money(summary.total)}</div>
                : <div style={{ padding: "0 8px 8px", fontSize: 12 }}><span>{eventCount(summary.count)}</span><span style={{ display: "block" }}>Стоимость событий</span><strong>{summary.total === null ? "—" : money(summary.total)}</strong></div>)}
            </div>;
          })}
        </div>
        {entries.hotelBars.length > 0 && <div className="trip-calendar-hotels" aria-label="Проживание">
          {entries.hotelBars.map(bar => <div key={bar.itemId} style={{ ...gridStyle, minHeight: 36 }}><button type="button" className="trip-calendar-hotel-bar" onPointerDown={event => {
            const day = dayAt(event.clientX) ?? visibleDays[bar.startIndex];
            begin(event, { kind: "hotel", dayId: day.id, anchorMinute: 0, itemId: bar.itemId, anchorDayIndex: orderedDays.findIndex(value => value.id === day.id) });
          }} aria-pressed={selectedItemId == null ? undefined : selectedItemId === bar.itemId} onClick={() => open(bar.itemId)} aria-label={`Открыть отель ${bar.title}, ${bar.startDate} — ${bar.endDate}`} style={{ gridColumn: `${bar.startIndex + 2} / ${bar.endIndex + 2}`, margin: "3px 2px", border: "1px solid #80d9c6", borderRadius: 7, background: "#255d58", color: "#fff", textAlign: "left", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", touchAction: touchSelect ? "none" : "auto", opacity: gesture?.kind === "hotel" && gesture.itemId === bar.itemId && gesture.dragged ? .55 : 1 }}>
            {bar.clippedStart ? "← " : ""}{bar.title} · {bar.startDate} — {bar.endDate}{bar.clippedEnd ? " →" : ""}
          </button>{hotelPreview && gesture?.itemId === bar.itemId && (() => {
            const occupied = visibleDays.map((day, index) => day.date >= hotelPreview.checkIn && day.date < hotelPreview.checkOut ? index : -1).filter(index => index >= 0);
            return occupied.length ? <div aria-label={`Новое положение отеля ${bar.title}`} style={{ gridColumn: `${occupied[0] + 2} / ${occupied[occupied.length - 1] + 3}`, gridRow: 1, margin: "3px 2px", border: "2px dashed #f7d179", borderRadius: 7, pointerEvents: "none" }} /> : null;
          })()}</div>)}
        </div>}
        </div>
        <div className="trip-calendar-body" style={{ ...gridStyle, paddingBottom: 22 }}>
          <div className="trip-calendar-hours" aria-hidden="true" style={{ height: 24 * hourHeight, position: "relative", color: "#b6cad9", fontSize: 11 }}>
            {Array.from({ length: 24 }, (_, hour) => <span key={hour} style={{ position: "absolute", top: hour * hourHeight, right: 8, lineHeight: "14px" }}>{timeOf(hour * 60)}</span>)}
          </div>
          {visibleDays.map(day => <div className="trip-calendar-day" key={day.id} data-date={day.date} onPointerDown={event => {
            if (event.target !== event.currentTarget || !onCreateRange) return;
            begin(event, { kind: "create", dayId: day.id, anchorMinute: minuteAt(day.id, event.clientY) });
          }} style={{ position: "relative", height: 24 * hourHeight, borderLeft: "1px solid #395064", background: `repeating-linear-gradient(to bottom, transparent 0, transparent ${hourHeight - 1}px, ${gridLine} ${hourHeight - 1}px, ${gridLine} ${hourHeight}px)`, touchAction: touchSelect ? "none" : "auto", cursor: onCreateRange ? "crosshair" : undefined }}>
            {gesture?.kind === "create" && gesture.dayId === day.id && (() => {
              const range = selectionRange(gesture.anchorMinute, gesture.currentMinute, gesture.dragged);
              const start = minuteOfTime(range.start) ?? 0, end = minuteOfTime(range.end) ?? start + 15;
              return <div role="status" aria-label={`Выбран интервал ${range.start}–${range.end}`} style={{ position: "absolute", top: start / 60 * hourHeight, height: Math.max(12, (end - start) / 60 * hourHeight), left: 0, right: 0, zIndex: 3, border: "2px dashed #f7d179", background: "#f7d17955", pointerEvents: "none" }}>{range.start}–{range.end}</div>;
            })()}
            {eventPreview && previewSegments.has(day.id) && (() => {
              const segment = previewSegments.get(day.id)!;
              return <div role="status" aria-label={`Новое положение ${eventPreview.start}–${eventPreview.end}`} style={{ position: "absolute", top: segment.start / 60 * hourHeight, height: Math.max(18, (segment.end - segment.start) / 60 * hourHeight), left: 0, right: 0, zIndex: 3, border: "2px dashed #f7d179", background: "#f7d17955", pointerEvents: "none" }}>{eventPreview.start}–{eventPreview.end}</div>;
            })()}
            {visualEntries.filter(event => event.kind === "event" && event.date === day.date).map(event => {
              if (event.kind !== "event") return null;
              const color = colors[event.itemType];
              const sourceItem = items.find(item => item.id === event.itemId);
              const allStages = sourceItem?.stages ?? [];
              const firstTime = preciseStageMinute(allStages[0]?.start_time ?? null);
              const parentTime = preciseStageMinute(sourceItem?.start_time ?? null);
              const stages = firstTime != null && firstTime === parentTime ? allStages.slice(1) : allStages;
              const canResize = !!onMoveItem && ["activity", "rental", "meal", "other"].includes(event.itemType) && !allStages.length && !event.endpoint && !!sourceItem && !sourceItem.end_day_id && minuteOfTime(sourceItem.start_time) !== null && minuteOfTime(sourceItem.end_time) !== null;
              const holdReady = gesture?.active && !gesture.dragged && gesture.itemId === event.itemId;
              const descriptionId = `stage-description-${calendarId}-${event.itemId}-${event.date}-${event.endpoint ?? "interval"}`;
              const displayTime = event.endpoint ? `${event.endpoint === "departure" ? "Отправление" : "Прибытие"} ${timeOf(event.startMinute)}` : `${timeOf(event.startMinute)} — ${timeOf(event.endMinute)}`;
              return <button type="button" key={`${event.itemId}-${event.date}-${event.endpoint ?? "interval"}`} className={`trip-calendar-event trip-calendar-${event.itemType} trip-calendar-${priority(event.itemType)}`} onPointerDown={pointer => {
                pointer.stopPropagation();
                begin(pointer, { kind: "event", dayId: day.id, anchorMinute: minuteAt(day.id, pointer.clientY), itemId: event.itemId, segmentDate: event.date });
              }} aria-describedby={stages.length ? descriptionId : undefined} aria-pressed={selectedItemId == null ? undefined : selectedItemId === event.itemId} onClick={() => open(event.itemId)} aria-label={`Открыть ${labels[event.itemType].toLowerCase()} ${event.title}, ${event.date}, ${displayTime}`} title={`${event.title}, ${event.date}, ${displayTime}`} style={{ position: "absolute", top: cardTop(event.startMinute, hourHeight), height: gesture?.kind === "resize" && gesture.itemId === event.itemId ? cardHeight(event.startMinute, gesture.currentMinute, hourHeight) : cardHeight(event.startMinute, event.endMinute, hourHeight), left: `calc(${event.lane / event.laneCount * 100}% + 2px)`, width: `calc(${100 / event.laneCount}% - 4px)`, zIndex: 1, overflow: "hidden", padding: "0 4px", textAlign: "left", color: "#fff", background: color.background, border: 0, boxShadow: `inset 0 0 0 1px ${color.border}`, outline: selectedItemId === event.itemId ? "2px solid #f7d179" : undefined, outlineOffset: -2, borderRadius: 5, fontSize: 11, touchAction: touchSelect ? "none" : "auto", opacity: gesture?.itemId === event.itemId && gesture.dragged ? .55 : 1 }}>
                {stages.length > 0 ? <StageCardContent title={event.title} time={displayTime} stages={stages} descriptionId={descriptionId} startMinute={event.startMinute} hourHeight={hourHeight} /> : cardHeight(event.startMinute, event.endMinute, hourHeight) < 32 ? <strong>{event.title} · {displayTime}</strong> : <><strong>{event.title}</strong><span style={{ display: "block" }}>{displayTime} · {labels[event.itemType]}</span></>}
                {holdReady && <span role="status" className={styles.holdReady}>Готово к переносу</span>}
                {canResize && <><span aria-hidden="true" className={styles.resizeGrip} onPointerDown={pointer => { pointer.stopPropagation(); begin(pointer, { kind: "resize", dayId: day.id, anchorMinute: minuteAt(day.id, pointer.clientY), itemId: event.itemId, segmentDate: event.date }); }} /><span role="status" aria-label={resizePreview ? `Новое окончание ${resizePreview.end}` : undefined} className={styles.resizePreview}>{gesture?.kind === "resize" && gesture.itemId === event.itemId && resizePreview ? `${resizePreview.start}-${resizePreview.end}` : null}</span></>}
              </button>;
            })}
            {visualEntries.filter(block => block.kind === "airport" && block.date === day.date).map(block => {
              if (block.kind !== "airport") return null;
              const name = block.airportKind === "before" ? "Приезд в аэропорт" : "Выход из аэропорта";
              return <button type="button" key={`${block.itemId}-${block.airportKind}-${block.date}`} className="trip-calendar-airport" onPointerDown={pointer => pointer.stopPropagation()} onClick={() => { onSelectItem?.(block.itemId); onOpenAirport?.(block.itemId, block.airportKind); }} aria-label={`Настроить ${name.toLowerCase()}: ${block.title}, ${block.date}, ${timeOf(block.startMinute)} — ${timeOf(block.endMinute)}`} title={`${name}: ${block.title}, ${block.date}, ${timeOf(block.startMinute)} - ${timeOf(block.endMinute)}`} style={{ position: "absolute", top: cardTop(block.startMinute, hourHeight), height: cardHeight(block.startMinute, block.endMinute, hourHeight), left: `calc(${block.lane / block.laneCount * 100}% + 2px)`, width: `calc(${100 / block.laneCount}% - 4px)`, zIndex: 1, overflow: "hidden", padding: "0 4px", textAlign: "left", color: "#e6f3ff", background: "#24405b", border: 0, outline: "1px dashed #8bb9dc", outlineOffset: -1, borderRadius: 5, fontSize: 11 }}>
                {cardHeight(block.startMinute, block.endMinute, hourHeight) < 32 ? <strong>{name} · {timeOf(block.startMinute)}–{timeOf(block.endMinute)}</strong> : <><strong>{name}</strong><span style={{ display: "block" }}>{timeOf(block.startMinute)}–{timeOf(block.endMinute)} · {block.title}</span></>}
              </button>;
            })}
            {entries.markers.filter(marker => marker.date === day.date).map(marker => <button type="button" key={`${marker.itemId}-${marker.kind}`} className={`trip-calendar-marker trip-calendar-${marker.kind}`} aria-pressed={selectedItemId == null ? undefined : selectedItemId === marker.itemId} onClick={() => open(marker.itemId)} aria-label={`Открыть отель ${marker.title}: ${marker.kind === "check-in" ? "заезд" : "выезд"} в ${timeOf(marker.minute)}`} style={{ position: "absolute", top: marker.minute / 60 * hourHeight, right: 2, zIndex: 2, maxWidth: "95%", padding: "2px 5px", border: "1px solid #80d9c6", borderRadius: 4, background: "#255d58", color: "#fff", fontSize: 11 }}>
              {marker.kind === "check-in" ? "Заезд" : "Выезд"} {timeOf(marker.minute)} · {marker.title}
            </button>)}
          </div>)}
        </div>
      </div>
    </div>}
    {!entries.events.length && !entries.airportBlocks.length && !entries.hotelBars.length && !entries.markers.length &&
      <p className="trip-calendar-hint" style={{ marginTop: 12, color: "#b6cad9" }}>
        {preferenceKey && scale === "trip" ? "В эти дни пока нет событий со временем."
          : preferenceKey && onCreateRange ? "Выберите свободный интервал в сетке, чтобы добавить событие."
            : "В эти дни пока нет событий со временем. Добавьте первое событие ниже."}
      </p>}
  </section>;
}
