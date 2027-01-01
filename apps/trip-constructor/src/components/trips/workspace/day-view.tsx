import { useLayoutEffect, useMemo, useRef } from "react";
import { BedDouble, BusFront, CarFront, Coffee, Footprints, Landmark, Plane, Plus, Shield, Utensils, ChevronDown, ChevronRight, ListOrdered } from "lucide-react";
import type { Calculation, ItemInput, TripInput } from "@/lib/contracts";
import { minuteOfTime, timeOfMinute } from "@/lib/calendar-interaction";
import { getDayProgram, reviewTrip } from "@/lib/day-program";
import { formatDate, formatMoney, itemDisplayLabel } from "@/lib/trip-ui";
import styles from "./day-view.module.css";

const icons = { flight: Plane, train_bus: BusFront, transfer: CarFront, hotel: BedDouble, excursion: Landmark,
  activity: Footprints, rental: CarFront, insurance: Shield, meal: Utensils, other: Coffee };

export function DayView({ trip, dayId, calculation, selectedItemId, onOpen, onDetails, onFreeTime, onReorder, onAddEvent, onClarify }: {
  trip: TripInput;
  dayId: string;
  calculation?: Calculation | null;
  selectedItemId: string | null;
  onOpen: (id: string) => void;
  onDetails: () => void;
  onClarify?: (id: string, field: keyof ItemInput) => void;
  onAddEvent?: () => void;
  onFreeTime: (start: string, end: string) => void;
  onReorder: (orderedIds: string[]) => void;
}) {
  const program = useMemo(() => getDayProgram(trip, dayId), [trip, dayId]);
  const warnings = useMemo(() => reviewTrip(trip, dayId), [trip, dayId]);
  const view = useRef<HTMLElement>(null);
  const previousDay = useRef(dayId);
  useLayoutEffect(() => {
    const changed = previousDay.current !== dayId;
    previousDay.current = dayId;
    if (!changed || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = view.current?.animate?.([{ opacity: 0.45 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
    return () => animation?.cancel();
  }, [dayId]);
  const { day, entries, route } = program;
  if (!day) return null;
  const city = [day.country, day.city, day.place].filter(Boolean).join(" · ");
  const total = calculation?.days.find(value => value.day_id === dayId)?.total;
  const gaps = new Map<string, { start: string; end: string }>();
  const intervals = entries.flatMap(entry => entry.item.type === "hotel" ? []
    : entry.segments.filter(segment => !segment.endpoint && segment.endMinute > segment.startMinute))
    .sort((a, b) => a.startMinute - b.startMinute);
  let occupiedUntil: number | undefined;
  for (const interval of intervals) {
    if (occupiedUntil !== undefined && interval.startMinute - occupiedUntil >= 15 && !gaps.has(interval.itemId)) {
      gaps.set(interval.itemId, { start: timeOfMinute(occupiedUntil), end: timeOfMinute(interval.startMinute) });
    }
    occupiedUntil = Math.max(occupiedUntil ?? 0, interval.endMinute);
  }
  const peers = (item: ItemInput) => entries.filter(({ item: peer }) =>
    peer.day_id === dayId && peer.type !== "hotel" && minuteOfTime(peer.start_time) === minuteOfTime(item.start_time));
  function reorder(item: ItemInput, delta: number) {
    const items = peers(item).map(entry => entry.item.id);
    const index = items.indexOf(item.id);
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    onReorder(items);
  }
  return <section ref={view} className={styles.view} aria-label="Программа дня">
    <header className={styles.heading}>
      <div><h2>{day.title || city || "Программа дня"}</h2>{day.title && city && <p>{city}</p>}</div>
      <div className={styles.actions}>{total && <strong>{formatMoney(total, trip.base_currency)}</strong>}<button type="button" className="secondary-button" onClick={onDetails}>Детали дня</button>{onAddEvent && <button type="button" className={styles.add} onClick={onAddEvent}><Plus size={18} aria-hidden />Добавить событие</button>}</div>
    </header>
    {(day.client_note || day.internal_note) && <div className={styles.notes}>{day.client_note && <p>{day.client_note}</p>}{day.internal_note && <p><strong>Внутренняя заметка · </strong>{day.internal_note}</p>}</div>}
    <div className={styles.boundary}><strong>Начало дня</strong><span>{route.start.place?.name || route.start.explanation}</span></div>
    {!entries.length && <p className={styles.empty}>На этот день пока ничего не запланировано.</p>}
    <ol className={styles.timeline}>
      {entries.map(entry => {
        const { item } = entry;
        const Icon = icons[item.type];
        const issues = warnings.filter(issue => issue.itemIds.includes(item.id));
        const field: keyof ItemInput | undefined = issues.some(issue => issue.code === "missing_price") ? "unit_price"
          : issues.some(issue => issue.code === "missing_place") ? (!item.map_place ? "map_place" : "map_end_place")
          : issues.some(issue => issue.code === "missing_fx") ? "currency"
          : item.type !== "hotel" && !entry.startTime ? "start_time"
          : item.type !== "hotel" && !entry.endTime ? "end_time"
          : issues.some(issue => issue.code === "time_conflict") ? "start_time" : undefined;
        const gap = gaps.get(item.id);
        const price = calculation?.items.find(row => row.id === item.id)?.normalized_amount;
        const order = item.day_id === dayId && item.type !== "hotel" ? peers(item) : [];
        const index = order.findIndex(peer => peer.item.id === item.id);
        const formatClock = (value: string | null) => value?.slice(0, 5) || "—";
        const time = item.type === "hotel" && entry.startDate !== day.date && entry.endDate !== day.date
          ? "Проживание" : entry.arrival ? `Прибытие ${formatClock(entry.endTime)}`
          : `${formatClock(entry.startTime)}–${formatClock(entry.endTime)}`;
        return <li key={item.id}>
          {gap && <div className={styles.gap}><span>{gap.start}–{gap.end} · {minuteOfTime(gap.end)! - minuteOfTime(gap.start)!} мин · свободный промежуток</span><button type="button" className="secondary-button" onClick={() => onFreeTime(gap.start, gap.end)}>Добавить свободное время</button></div>}
          <div className={styles.entry} data-type={item.type} data-selected={selectedItemId === item.id}>
            <div className={styles.entryRow}><button type="button" className={styles.event} onClick={() => onOpen(item.id)}>
              <span className={styles.time}>{time}{entry.overnight && entry.endDate && <small>{formatDate(entry.endDate)}</small>}</span>
              <span className={styles.icon}><Icon size={19} aria-hidden /></span>
              <span><strong>{item.title}</strong><small>{itemDisplayLabel(item)}{entry.address && ` · ${entry.address}`}</small>
                {item.description && <small>{item.description}</small>}
              </span>
            </button>
            <div className={styles.entryActions}>{field && onClarify ? <button type="button" className={styles.clarify} onClick={() => onClarify(item.id, field)}>{field === "unit_price" ? "\u0423\u0442\u043e\u0447\u043d\u0438\u0442\u044c \u0446\u0435\u043d\u0443" : (field === "start_time" || field === "end_time") ? "\u0423\u0442\u043e\u0447\u043d\u0438\u0442\u044c \u0432\u0440\u0435\u043c\u044f" : "\u0423\u0442\u043e\u0447\u043d\u0438\u0442\u044c \u0434\u0435\u0442\u0430\u043b\u0438"}</button> : <span className={styles.price}>{price && item.included ? formatMoney(price, trip.base_currency) : "\u2014"}</span>}<ChevronRight aria-hidden size={18} /></div></div>
            {!!item.stages?.length && <details className={styles.stages}>
              <summary><ListOrdered size={17} aria-hidden /><span>Этапы события <small>{item.stages.length}</small></span><ChevronDown size={18} aria-hidden /></summary>
              <ol>{item.stages.map(stage => <li key={stage.id}>
                {stage.start_time && <time dateTime={stage.start_time}>{stage.start_time.slice(0, 5)}</time>}
                <span>{stage.title}</span>
              </li>)}</ol>
            </details>}
            {order.length > 1 && <div className={styles.reorder}>
              <button type="button" aria-label={`Поднять «${item.title}»`} disabled={index <= 0} onClick={() => reorder(item, -1)}>↑</button>
              <button type="button" aria-label={`Опустить «${item.title}»`} disabled={index >= order.length - 1} onClick={() => reorder(item, 1)}>↓</button>
            </div>}
          </div>
        </li>;
      })}
    </ol>
    <div className={styles.boundary}><strong>Конец дня</strong><span>{route.end.place?.name || route.end.explanation}</span></div>
  </section>;
}
