"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { TripCalendar } from "@/components/trips/trip-calendar";
import type { DayInput, ItemInput, ItemType } from "@/lib/contracts";
import { schedule, shortDate, stays, weekday, type Trip, type TripEvent } from "./model";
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
  return { days, items };
}

export function CalendarView({ trip, date, selected, openDay, edit, create, reschedule, notify }: {
  trip: Trip; date: string; selected: string;
  openDay: (date: string) => void; edit: (event: TripEvent) => void;
  create: (date: string, start?: string, end?: string) => void;
  reschedule: (event: TripEvent) => void; notify: (message: string) => void;
}) {
  const adapted = useMemo(() => adaptTrip(trip), [trip]);
  const [overview, setOverview] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = wrapper.current?.querySelector<HTMLDivElement>(".trip-calendar-scroll");
    const hour = scroller?.querySelector<HTMLElement>(".trip-calendar-hours span:nth-child(9)");
    if (scroller && hour) scroller.scrollTop = hour.offsetTop;
  }, [overview]);
  function toolbar({ previous, next }: { previous?: () => void; next?: () => void } = {}) {
    return <div className={`${s.sectionHead} ${s.calendarToolbar}`}>
      <h2 id="calendar-heading">Календарь поездки</h2>
      <div className={s.segmented} aria-label="Масштаб календаря">
        <button aria-pressed={!overview} onClick={() => setOverview(false)}>Неделя</button>
        <button aria-pressed={overview} onClick={() => setOverview(true)}>Вся поездка</button>
      </div>
      <div className={s.calendarActions}>
        {!overview && <>
          <button className={s.icon} aria-label="Предыдущие дни" title="Предыдущие дни" disabled={!previous} onClick={previous}><ChevronLeft size={19} /></button>
          <button className={s.icon} aria-label="Следующие дни" title="Следующие дни" disabled={!next} onClick={next}><ChevronRight size={19} /></button>
        </>}
        <button className={s.primary} onClick={() => create(date)}><Plus size={19} /> Добавить событие</button>
      </div>
    </div>;
  }
  return <section className={s.calendarWorkspace} aria-labelledby="calendar-heading">
    {overview ? <>{toolbar()}<TripOverview trip={trip} openDay={openDay} /></> : <div className={s.prototypeCalendar} ref={wrapper}>
      <TripCalendar {...adapted} compact renderNavigation={toolbar} selectedDayId={date} selectedItemId={selected}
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
    </div>}
  </section>;
}

function TripOverview({ trip, openDay }: { trip: Trip; openDay: (date: string) => void }) {
  const weeks = Array.from({ length: Math.ceil(trip.days.length / 7) }, (_, index) => trip.days.slice(index * 7, index * 7 + 7));
  return <div className={s.overview}>
    {weeks.map((week, index) => <section key={week[0].date} className={s.overviewWeek}>
      <h3>Неделя {index + 1} <span>{shortDate(week[0].date)} — {shortDate(week[week.length - 1].date)}</span></h3>
      <div className={s.overviewGrid}>
        {week.map(day => {
          const events = schedule(trip, day.date);
          const hotels = stays(trip, day.date);
          return <button key={day.date} className={s.overviewDay} onClick={() => openDay(day.date)}>
            <small>{weekday(day.date)} · {shortDate(day.date)}</small><strong>{day.title}</strong>
            {hotels.slice(0, 1).map(event => <span key={event.id} data-kind="stay">{event.title}</span>)}
            {events.slice(0, 3).map(event => <span key={event.id} data-kind={event.category}>{event.start} {event.title}</span>)}
            {events.length > 3 && <small>Ещё {events.length - 3}</small>}
            {!events.length && !hotels.length && <small>Свободный день</small>}
          </button>;
        })}
      </div>
    </section>)}
  </div>;
}
