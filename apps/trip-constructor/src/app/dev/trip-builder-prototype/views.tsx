"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, BedDouble, CarFront, ChevronRight, CircleAlert, Coffee,
  Footprints, Landmark, MapPin, Plus, Utensils,
} from "lucide-react";
import {
  categories, cost, gapAfter, levels, money, schedule, shortDate, stays, timeRange, tripDates, weekday,
  type Issue, type Level, type Trip, type TripEvent,
} from "./model";
import s from "./prototype.module.css";

const icons = { stay: BedDouble, transfer: CarFront, food: Utensils, culture: Landmark, walk: Footprints, free: Coffee };
const positions = [-1, 1] as const;
export function CategoryIcon({ event }: { event: TripEvent }) {
  const Icon = icons[event.category];
  return <span className={s.categoryIcon} data-category={event.category}><Icon aria-hidden size={19} /></span>;
}
type Shared = { trip: Trip; date: string; selected: string; problems: Issue[]; edit: (event: TripEvent) => void };

function EventCard({ event, trip, selected, problems, edit }: Shared & { event: TripEvent }) {
  const flagged = problems.some(issue => issue.eventId === event.id);
  const timing = event.lastDate ? shortDate(event.date) + " — " + shortDate(event.lastDate) : timeRange(event);
  return <button className={s.eventCard} aria-current={selected === event.id ? "true" : undefined} onClick={() => edit(event)}>
    <span className={s.time}>{event.lastDate ? "Проживание" : timing}</span>
    <CategoryIcon event={event} />
    <span className={s.eventText}>
      <small>{categories[event.category]}</small>
      <strong>{event.title}</strong>
      {event.place && <span>{event.place}</span>}
      {event.meeting && flagged && event.meeting !== event.place && <span>{event.meeting}</span>}
    </span>
    <span className={s.eventMeta}>
      {flagged && <span className={s.flag}><CircleAlert size={16} aria-hidden /><span>Проверить</span></span>}
      {event.pending ? <small>Цена уточняется</small> : event.amount !== null && <small>{money(cost(event, trip.participants))}</small>}
    </span>
    <ChevronRight className={s.chevron} size={19} aria-hidden />
  </button>;
}

function StayList({ trip, date, edit, selected }: Shared) {
  const items = stays(trip, date);
  if (!items.length) return null;
  return <div className={s.stayList}>{items.map(event => <button className={s.stay} key={event.id} aria-current={selected === event.id ? "true" : undefined} onClick={() => edit(event)}>
    <CategoryIcon event={event} /><span><strong>{event.title}</strong>
      <small>{shortDate(event.date)} — {shortDate(event.lastDate!)} · {date === event.date ? "Заезд " + event.start : date === event.lastDate ? "Выезд " + event.end : "Продолжается проживание"}</small></span>
    <ChevronRight size={18} aria-hidden />
  </button>)}</div>;
}

function Gap({ gap }: { gap: NonNullable<ReturnType<typeof gapAfter>> }) {
  return <div className={s.gap}>{gap.label} · Свободный промежуток · {gap.minutes} мин</div>;
}

export function DayView(props: Shared & { create: () => void; move: (id: string, delta: number) => void }) {
  const { trip, date, create, move } = props;
  const day = trip.days.find(item => item.date === date)!;
  const events = schedule(trip, date);
  return <section aria-labelledby="day-heading">
    <div className={s.sectionHead}><div><p className={s.eyebrow}>День {trip.days.indexOf(day) + 1} · {shortDate(date)}</p><h2 id="day-heading">{day.title}</h2></div>
      <button className={s.primary} onClick={create}><Plus size={19} /> Добавить событие</button></div>
    <StayList {...props} />
    <div className={s.timeline}>
      {events.length === 0 && <p className={s.empty}>В расписании пока нет событий.</p>}
      {events.map((event, i) => {
        const gap = gapAfter(event, events[i + 1]);
        return <div key={event.id}>
          <div className={s.timelineRow}>
            <EventCard {...props} event={event} />
            <div className={s.reorder}>
              {positions.map(delta => {
                const label = delta < 0 ? "Выше" : "Ниже";
                const Icon = delta < 0 ? ArrowUp : ArrowDown;
                return <button key={delta} className={s.icon} title={label} aria-label={label + ": " + event.title}
                  disabled={!events[i + delta]} onClick={() => move(event.id, delta)}><Icon aria-hidden size={17} /></button>;
              })}
            </div>
          </div>
          {gap && <Gap gap={gap} />}
        </div>;
      })}
    </div>
  </section>;
}

export function ReviewView({ trip, active, fixed, deferred, selection, select, toggle, edit, openDay }: {
  trip: Trip; active: Issue[]; fixed: Issue[]; deferred: string[]; selection: string;
  select: (issue: Issue) => void; toggle: (id: string) => void; edit: (event: TripEvent, issue: Issue) => void;
  openDay: (date: string, eventId: string) => void;
}) {
  const [filter, setFilter] = useState<"active" | "deferred" | "fixed">("active");
  const rows = filter === "fixed" ? fixed : active.filter(issue => deferred.includes(issue.id) === (filter === "deferred"));
  const issue = rows.find(candidate => candidate.id === selection) ?? rows[0];
  const event = trip.events.find(candidate => candidate.id === issue?.eventId);
  const counts = { active: active.length - deferred.filter(id => active.some(item => item.id === id)).length,
    deferred: active.filter(item => deferred.includes(item.id)).length, fixed: fixed.length };
  const show = (name: typeof filter, title: string) =>
    <button className={s.button} aria-pressed={filter === name} onClick={() => setFilter(name)}>{title} {counts[name]}</button>;
  return <section aria-labelledby="review-heading">
    <div className={s.sectionHead}><div><h2 id="review-heading">Проверка маршрута</h2><p>Замечания пересчитываются после каждого сохранения.</p></div>
      <div className={s.reviewProgress}><strong>{fixed.length} из {active.length + fixed.length} исправлено</strong>
        <progress aria-label="Прогресс проверки" value={fixed.length} max={Math.max(1, active.length + fixed.length)} /></div></div>
    <div className={s.filterBar} aria-label="Статус замечаний">{show("active", "К проверке")}{show("deferred", "Отложено")}{show("fixed", "Исправлено")}</div>
    <div className={s.reviewGrid}>
      <div className={s.issueList}>
        {rows.length === 0 && <p className={s.empty}>В этом списке пока нет замечаний.</p>}
        {(Object.keys(levels) as Level[]).map(level => {
          const group = rows.filter(row => row.level === level);
          if (!group.length) return null;
          return <div key={level}><h3>{levels[level]} <small>{group.length}</small></h3>
            {group.map(row => {
              const target = trip.events.find(event => event.id === row.eventId);
              return <button key={row.id} className={s.issueButton} aria-pressed={row.id === issue?.id} onClick={() => select(row)}>
                <span className={s.issueDot} data-level={level} /><span><strong>{row.title}</strong><small>{target?.title ?? "Событие удалено"}{target && " · " + shortDate(target.date)}</small></span>
                <ChevronRight size={16} /></button>;
            })}
          </div>;
        })}
      </div>
      {issue && <article className={s.issueDetail}>
        <p className={s.eyebrow}>{filter === "fixed" ? "Исправлено" : levels[issue.level]}</p>
        <h3>{issue.title}</h3>
        <p className={s.muted}>{issue.why}</p>
        <dl><div><dt>Исходное значение</dt><dd>{issue.source}</dd></div><div><dt>В клиентском виде сейчас</dt>
          <dd>{event ? <>{timeRange(event)} · {event.title}{event.place && " · " + event.place}
            {event.meeting && event.meeting !== event.place && <><br />{event.meeting}</>}
            {event.description && <><br />{event.description}</>}</> : "Событие удалено из программы."}</dd></div></dl>
        {event && <div className={s.actions}>
          {filter !== "fixed" && <button className={s.primary} onClick={() => edit(event, issue)}>Открыть событие <ArrowRight size={17} /></button>}
          {filter !== "fixed" && <button className={s.button} onClick={() => toggle(issue.id)}>{filter === "deferred" ? "Вернуть в проверку" : "Отложить"}</button>}
          <button className={s.linkButton} onClick={() => openDay(event.date, event.id)}>Все события дня</button>
        </div>}
      </article>}
    </div>
  </section>;
}

export function MapView({ trip, date, selected, edit, select }: Shared & { select: (id: string) => void }) {
  const events = [...stays(trip, date), ...schedule(trip, date)];
  const located = events.flatMap((event, index) => event.coordinates ? [{ event, index, coordinates: event.coordinates }] : []);
  const active = events.find(event => event.id === selected);
  const lats = located.map(point => point.coordinates[0]);
  const lngs = located.map(point => point.coordinates[1]);
  const centerLat = located.length ? (Math.min(...lats) + Math.max(...lats)) / 2 : 0;
  const centerLng = located.length ? (Math.min(...lngs) + Math.max(...lngs)) / 2 : 0;
  const spreadLat = Math.max(.018, Math.max(...lats) - Math.min(...lats));
  const spreadLng = Math.max(.022, Math.max(...lngs) - Math.min(...lngs));
  const points = located.map(point => ({
    ...point, x: 50 + 68 * (point.coordinates[1] - centerLng) / spreadLng,
    y: 50 - 68 * (point.coordinates[0] - centerLat) / spreadLat,
  }));
  const placed: { x: number; y: number }[] = [];
  const markers = points.map(point => {
    let { x, y } = point;
    for (let attempt = 0; attempt < 30 && placed.some(other => Math.abs(other.x - x) < 14 && Math.abs(other.y - y) < 15); attempt++) {
      y += 15;
      if (y > 87) { y = 12; x = (x + 14) % 80 + 10; }
    }
    placed.push({ x, y });
    return { ...point, markerX: x, markerY: y };
  });
  return <section aria-labelledby="map-heading">
    <div className={s.sectionHead}><div><h2 id="map-heading">Карта дня</h2><p>{shortDate(date)} · {trip.days.find(day => day.date === date)?.title} · {located.length} из {events.length} с координатами</p></div></div>
    <div className={s.mapGrid}>
      <div className={s.mapPanel}>
        <div className={s.mapCanvas} aria-label="Схема размещения событий">
          <svg className={s.mapLines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={points.map(point => point.x + "," + point.y).join(" ")} fill="none" stroke="#688978" strokeWidth=".45" strokeDasharray="1.2 1" />
            {markers.map(point => <g key={point.event.id}><circle cx={point.x} cy={point.y} r=".65" fill="#225740" />
              <line x1={point.x} y1={point.y} x2={point.markerX} y2={point.markerY} stroke="#688978" strokeWidth=".35" /></g>)}
          </svg>
          <span className={s.north}>↑ С</span>
          {markers.length === 0 && <p className={s.mapEmpty}>На этот день нет точек с координатами.</p>}
          {markers.map(point => <button key={point.event.id} className={s.marker} style={{ left: point.markerX + "%", top: point.markerY + "%" }}
            aria-label={"Точка " + (point.index + 1) + ": " + point.event.title} aria-pressed={selected === point.event.id}
            onClick={() => select(point.event.id)}>{point.index + 1}</button>)}
        </div>
        <p className={s.mapCaption}>Схема по координатам. Линии показывают порядок программы. Дороги и время в пути не рассчитаны.</p>
        {active && <div className={s.mapSelection}><div><strong>{active.title}</strong><small>{active.lastDate ? "Проживание" : timeRange(active)} · {active.place || "Место не указано"}</small></div>
          <button className={s.button} onClick={() => edit(active)}>Открыть событие</button></div>}
      </div>
      <div className={s.mapList}>{events.map((event, index) => <button key={event.id} className={s.mapItem}
        aria-pressed={selected === event.id} onClick={() => select(event.id)}>
        <span className={s.mapNumber}>{event.coordinates ? index + 1 : <MapPin size={16} aria-hidden />}</span>
        <span><strong>{event.title}</strong><small>{event.lastDate ? "Проживание" : timeRange(event)}{event.coordinates ? " · " + (event.place || categories[event.category]) : " · Без координат"}</small></span>
      </button>)}</div>
    </div>
  </section>;
}

export function ClientView({ trip, back }: { trip: Trip; back: () => void }) {
  const location = (event: TripEvent): ReactNode => [event.place, event.address, event.meeting]
    .filter((value, i, all) => value && all.indexOf(value) === i).join(" · ");
  return <main className={s.client}>
    <header className={s.clientTop}><Image src="/prototype-travel-club.svg" width={84} height={40} alt="Travel Club" /><button className={s.button} onClick={back}>Редактировать</button></header>
    {trip.client?.cover && <Image className={s.cover} src={trip.client.cover} width={1100} height={480} alt="" unoptimized />}
    <div className={s.clientHero}><p className={s.eyebrow}>{trip.destination}</p><h1>{trip.title}</h1>
      <p>{tripDates(trip)} · {trip.participants} чел.</p>
      {trip.client?.intro && <p className={s.clientIntro}>{trip.client.intro}</p>}
    </div>
    {trip.days.map((day, i) => <section key={day.date} className={s.clientDay}>
      <p className={s.eyebrow}>День {i + 1} · {shortDate(day.date)} · {weekday(day.date)}</p><h2>{day.title}</h2>
      {stays(trip, day.date).map(event => <div key={event.id} className={s.clientStay}><BedDouble size={20} /> <div><strong>{event.title}</strong> · {day.date === event.date ? "Заезд в " + event.start : day.date === event.lastDate ? "Выезд до " + event.end : "Продолжается проживание"}{day.date === event.date && event.description && <p>{event.description}</p>}</div></div>)}
      {schedule(trip, day.date).map(event => <article key={event.id} className={s.clientEvent}>
        <time>{timeRange(event)}</time><div><h3>{event.title}</h3>{location(event) && <p className={s.muted}>{location(event)}</p>}
          {event.description && <p>{event.description}</p>}</div>
      </article>)}
      {schedule(trip, day.date).length === 0 && <p className={s.muted}>Свободное время.</p>}
    </section>)}
  </main>;
}

