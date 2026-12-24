"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { Plus } from "lucide-react";
import { TripCalendar } from "@/components/trips/trip-calendar";
import type { Calculation, DayInput, ItemInput, ItemType } from "@/lib/contracts";
import { calculateTrip } from "@/lib/pricing";
import { newTrip } from "@/lib/trip-ui";
import type { Trip, TripEvent } from "./model";
import s from "./prototype.module.css";

const itemTypes: Record<TripEvent["category"], ItemType> = {
  stay: "activity", transfer: "transfer", food: "meal", culture: "excursion", walk: "activity", free: "other",
};

function adaptTrip(trip: Trip) {
  const days: DayInput[] = trip.days.map(day => ({
    id: day.date, date: day.date, title: day.title, status: day.title,
    city: "", country: "", place: "", internal_note: "", client_note: "",
  }));
  const items: ItemInput[] = trip.events.map((event, position) => ({
    id: event.id, day_id: event.date, end_day_id: null, position,
    type: event.lastDate ? "hotel" : itemTypes[event.category],
    title: event.title, location: event.place, description: event.description,
    start_time: event.start, end_time: event.end,
    check_in: event.lastDate ? event.date : null, check_out: event.lastDate,
    check_in_time: event.lastDate ? event.start : null, check_out_time: event.lastDate ? event.end : null,
    calculation_mode: event.pricing === "person" ? "per_person" : "fixed",
    included: !event.pending, currency: "RUB", unit_price: String(event.amount ?? 0), quantity: "1",
    capacity: null, participants_override: null, rooms_override: null, duration_days: 1,
    external_url: null, publish_external_url: false, internal_note: "", client_note: "",
  }));
  let calculation: Calculation | null = null;
  try {
    calculation = calculateTrip({
      ...newTrip(), days, items, rates: [], participants: trip.participants,
      start_date: days[0].date, end_date: days[days.length - 1].date,
    });
  } catch {
    // The prototype can import sparse dates spanning more years than the estimator supports.
  }
  return { days, items, calculation };
}

export function CalendarView({ trip, date, selected, openDay, edit, create, reschedule, notify }: {
  trip: Trip; date: string; selected: string;
  openDay: (date: string) => void; edit: (event: TripEvent) => void;
  create: (date: string, start?: string, end?: string) => void;
  reschedule: (event: TripEvent) => void; notify: (message: string) => void;
}) {
  const adapted = useMemo(() => adaptTrip(trip), [trip]);
  const wrapper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = wrapper.current?.querySelector<HTMLDivElement>(".trip-calendar-scroll");
    const hour = scroller?.querySelector<HTMLElement>(".trip-calendar-hours span:nth-child(9)");
    if (scroller && hour) scroller.scrollTop = hour.offsetTop;
  }, []);
  return <section className={s.calendarWorkspace} aria-labelledby="calendar-heading">
    <div className={s.sectionHead}>
      <div><h2 id="calendar-heading">Календарь поездки</h2><p>Листайте дни стрелками. Откройте событие или выберите время в сетке.</p></div>
      <button className={s.primary} onClick={() => create(date)}><Plus size={19} /> Добавить событие</button>
    </div>
    <div className={s.prototypeCalendar} ref={wrapper}>
      <TripCalendar {...adapted} baseCurrency="₽" selectedDayId={date} selectedItemId={selected}
        onSelectDate={openDay} onCreateRange={create} onOpenItem={id => {
          const event = trip.events.find(item => item.id === id);
          if (event) edit(event);
        }} onMoveItem={(id, target, start, end, endDayId) => {
          const event = trip.events.find(item => item.id === id);
          if (endDayId) notify("Перенесите событие так, чтобы оно завершилось в тот же день.");
          else if (event) reschedule({ ...event, date: target, start, end });
        }} onMoveHotel={(id, checkIn, checkOut) => {
          const event = trip.events.find(item => item.id === id);
          if (!trip.days.some(day => day.date === checkOut)) notify("Выберите дату выезда в пределах поездки.");
          else if (event) reschedule({ ...event, date: checkIn, lastDate: checkOut });
        }} />
    </div>
  </section>;
}
