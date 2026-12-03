"use client";

import { useEffect, useRef, useState } from "react";
import { Bus, Car, ChevronDown, CircleHelp, ExternalLink, FileText, Footprints, Hotel, Info, List, Plane, Shield, Ship, Sparkles, TrainFront, type LucideIcon } from "lucide-react";
import { date, localTime, schedule, transportRoute, type PublicDay, type PublicItem, type PublicItinerary, type PublicPlace } from "./trip-itinerary";
import s from "./trip.module.css";

type Point = PublicPlace & { number: number; item: number | null; source: PublicItem };

function validPlace(place: PublicPlace | null | undefined): place is PublicPlace {
  return !!place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude) && Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
}

// The public API may infer an overnight date from clock order when the
// departure offset is absent. Its response does not identify inferred dates.
function reliableEndDate(item: PublicItem) {
  return !(item.departure_utc_offset_minutes == null && item.start_time && item.end_time && item.end_time < item.start_time);
}

function pointsFor(day: PublicDay, days: PublicDay[]): Point[] {
  const entries: { place: PublicPlace; item: number | null; time: string; order: number; source: PublicItem }[] = [];
  const add = (place: PublicPlace | null | undefined, item: number | null, time: string, order: number, source: PublicItem) => {
      if (validPlace(place)) {
        entries.push({ place, item, time, order, source });
      }
  };
  days.forEach(source => {
    if (source.date === day.date) return;
    source.items.forEach(item => {
      if (item.end_date === day.date) add(item.map_end_place, null, item.end_time || "99:99", -1, item);
    });
  });
  day.items.forEach((item, index) => {
    const start = item.start_time || (item.check_in === day.date ? item.check_in_time : item.check_out_time) || "99:99";
    add(item.map_place, index, start, index * 2, item);
    if (!item.end_date || item.end_date === day.date) {
      const end = item.end_time && item.end_time > start ? item.end_time : start;
      add(item.map_end_place, index, end, index * 2 + 1, item);
    }
  });
  entries.sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);
  return entries.map((entry, index) => ({ ...entry.place, item: entry.item, source: entry.source, number: index + 1 }));
}

export function firstMapDay(trip: PublicItinerary): number | null {
  const index = trip.days.findIndex(day => {
    const hotels = trip.general_items.filter(item => item.type === "hotel" && (item.check_in === day.date || item.check_out === day.date));
    return pointsFor({ ...day, items: [...day.items, ...hotels] }, trip.days).length > 0;
  });
  return index < 0 ? null : index;
}

function safeUrl(value?: string | null) {
  try {
    const url = new URL(value || "");
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}


// Suppress only a Google Maps URL that identifies a place already shown on the map.
function duplicatesPlace(value: string | null, places: PublicPlace[]) {
  if (!value) return false;
  const url = new URL(value);
  if (!(url.hostname === "maps.google.com" || /^(www\.)?google\.(?:[a-z]{2,3}|co\.[a-z]{2})$/.test(url.hostname)) || !(url.hostname === "maps.google.com" || url.pathname.startsWith("/maps"))) return false;
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* Leave malformed escapes untouched. */ }
  const text = `${path.startsWith("/maps/search/") ? path : ""} ${url.searchParams.get("query") || ""} ${url.searchParams.get("q") || ""}`.toLowerCase();
  return places.some(place => {
    const coords = [...text.matchAll(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/g)];
    return coords.some(match => Math.abs(Number(match[1]) - place.latitude) < 0.00001 && Math.abs(Number(match[2]) - place.longitude) < 0.00001)
      || Boolean(place.name.trim() && [url.searchParams.get("query"), url.searchParams.get("q"), path.match(/^\/maps\/place\/([^/]+)/)?.[1]?.replace(/\+/g, " ")].some(value => value?.trim().toLowerCase() === place.name.trim().toLowerCase()));
  });
}

function visiblePlaces(item: PublicItem, trip: PublicItinerary): PublicPlace[] {
  if (![item.external_url, item.booking_url].some(value => value && /google\.|maps\.google/i.test(value))) return [];
  const isGeneral = trip.general_items.includes(item);
  const inGeneralSection = isGeneral && (item.type !== "hotel" || !trip.days.some(day => item.check_in === day.date || item.check_out === day.date));
  if (inGeneralSection) return [item.map_place, item.map_end_place].filter(validPlace);
  return trip.days.flatMap(day => {
    const hotels = trip.general_items.filter(hotel => hotel.type === "hotel" && (hotel.check_in === day.date || hotel.check_out === day.date));
    return pointsFor({ ...day, items: [...day.items, ...hotels] }, trip.days).filter(point => point.source === item);
  });
}

function Description({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { if (!expanded) setOverflow(el.scrollHeight > el.clientHeight + 1); };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [text, expanded]);
  return <div><p ref={ref} className={expanded ? undefined : s.descriptionClamp}>{text}</p>
    {(overflow || expanded) && <button type="button" className={s.descriptionToggle} onClick={() => setExpanded(!expanded)}>{expanded ? "Свернуть" : "Показать полностью"}</button>}</div>;
}

function compactTime(time: string | null, offset: number | null) {
  const value = localTime(time, offset);
  return value.replace(/UTC([+−])0?(\d+):00$/, "UTC$1$2").replace(/UTC([+−])0(\d):/, "UTC$1$2:");
}

function world(place: PublicPlace, zoom: number) {
  const size = 256 * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, place.latitude)) * Math.PI / 180;
  return { x: (place.longitude + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * size };
}

function MapCanvas({ points, selected, select }: { points: Point[]; selected: PublicItem | null; select: (item: PublicItem) => void }) {
  const [adjust, setAdjust] = useState(0);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  // Fit the points in a fixed coordinate viewport; SVG and tiles scale together.
  const bounds = points.map(p => world(p, 0));
  const width = Math.max(...bounds.map(p => p.x)) - Math.min(...bounds.map(p => p.x));
  const height = Math.max(...bounds.map(p => p.y)) - Math.min(...bounds.map(p => p.y));
  const fit = Math.min(14, Math.max(1, Math.floor(Math.log2(Math.min(520 / Math.max(width, 0.01), 260 / Math.max(height, 0.01))))));
  const zoom = Math.max(1, Math.min(16, fit + adjust));
  const projected = points.map(p => world(p, zoom));
  const cx = (Math.min(...projected.map(p => p.x)) + Math.max(...projected.map(p => p.x))) / 2;
  const cy = (Math.min(...projected.map(p => p.y)) + Math.max(...projected.map(p => p.y))) / 2;
  const left = cx - 300 - pan.x, top = cy - 160 - pan.y;
  const tiles = [];
  const count = 2 ** zoom;
  for (let x = Math.floor(left / 256); x <= Math.floor((left + 600) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + 320) / 256); y++) {
      if (y >= 0 && y < count) tiles.push({ x, y, wrapped: ((x % count) + count) % count });
    }
  }
  return <div className={s.mapFrame}>
    <div className={s.mapTiles} aria-hidden="true">
      {tiles.map(tile =>
        // External map tiles must bypass Next image optimization and send only the site origin.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${tile.x}-${tile.y}`} alt="" referrerPolicy="origin" src={`https://tile.openstreetmap.org/${zoom}/${tile.wrapped}/${tile.y}.png`} style={{ left: `${(tile.x * 256 - left) / 6}%`, top: `${(tile.y * 256 - top) / 3.2}%`, width: `${256 / 6}%`, height: `${256 / 3.2}%` }} onError={() => setTilesFailed(true)} />)}
    </div>
    <svg viewBox="0 0 600 320" role="img" aria-label="Карта мест дня" onPointerDown={event => { if (event.target !== event.currentTarget && (event.target as Element).closest("[role=button]")) return; drag.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { if (!drag.current) return; const scale = 600 / event.currentTarget.getBoundingClientRect().width; setPan(value => ({ x: value.x + (event.clientX - drag.current!.x) * scale, y: value.y + (event.clientY - drag.current!.y) * scale })); drag.current = { x: event.clientX, y: event.clientY }; }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {projected.length > 1 && <polyline points={projected.map(p => `${p.x - left},${p.y - top}`).join(" ")} fill="none" stroke="#225740" strokeWidth="3" strokeDasharray="6 4" />}
      {projected.map((p, i) => <g key={i} transform={`translate(${p.x - left} ${p.y - top})`} role="button" tabIndex={0} aria-label={`Выбрать место: ${points[i].name}`} aria-pressed={selected === points[i].source} onClick={() => select(points[i].source)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(points[i].source); } }}>
        <circle r={selected === points[i].source ? "23" : "20"} fill={selected === points[i].source ? "#225740" : "#29352f"} stroke="white" strokeWidth={selected === points[i].source ? "5" : "2"} /><text textAnchor="middle" dominantBaseline="central" fill="white" fontSize="14" fontWeight="bold">{i + 1}</text>
      </g>)}
    </svg>
    <div className={s.mapZoom}><button type="button" aria-label="Приблизить карту" onClick={() => setAdjust(zoom + 1 - fit)} disabled={zoom === 16}>+</button><button type="button" aria-label="Отдалить карту" onClick={() => setAdjust(zoom - 1 - fit)} disabled={zoom === 1}>−</button></div>
    {tilesFailed && <p className={s.tileError} role="status">Подложка карты недоступна. Точки и прямые линии показаны схематично; откройте место в Google Maps.</p>}
    <a className={s.attribution} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </div>;
}

function DayMap({ points, selected, select }: { points: Point[]; selected: PublicItem | null; select: (item: PublicItem) => void }) {
  const [near, setNear] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      let active = true;
      queueMicrotask(() => { if (active) setNear(true); });
      return () => { active = false; };
    }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setNear(true); observer.disconnect(); } }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  async function copy(point: Point) {
    const link = `https://www.google.com/maps/search/?api=1&query=${point.latitude}%2C${point.longitude}`;
    try { await navigator.clipboard.writeText(link); setNotice(`Ссылка на «${point.name}» скопирована.`); }
    catch { setNotice("Не удалось скопировать ссылку. Откройте место по ссылке рядом."); }
  }
  if (!points.length) return <div><h4 className={s.mapTitle}>Карта дня</h4><p className={s.mapEmpty}>Для этого дня пока нет мест с координатами.</p></div>;
  return <div ref={ref}>
    <h4 className={s.mapTitle}>Карта дня</h4>
    {near && <MapCanvas points={points} selected={selected} select={select} />}
    <p className={s.mapCaption}>Прямые линии показывают порядок мест, а не дороги или время в пути.</p>
    <ol className={s.legend}>{points.map(point => <li key={point.number}>
      <button type="button" onClick={() => copy(point)} aria-label={`Скопировать ссылку: ${point.name}`}><span>{point.number}</span>{point.name}</button>
      <a href={`https://www.google.com/maps/search/?api=1&query=${point.latitude}%2C${point.longitude}`} target="_blank" rel="noopener noreferrer" aria-label={`Открыть ${point.name} в Google Maps`}>Открыть</a>
    </li>)}</ol>
    <p className={s.mapNotice} role="status">{notice}</p>
  </div>;
}

function differentOffsets(item: PublicItem) {
  return Boolean(item.start_time && item.end_time && item.departure_utc_offset_minutes != null && item.arrival_utc_offset_minutes != null && item.departure_utc_offset_minutes !== item.arrival_utc_offset_minutes);
}

function practicalTimes(item: PublicItem, day?: string) {
  if (item.type === "hotel" && (item.check_in || item.check_out)) {
    return [localTime(item.check_in === day ? item.check_in_time : item.check_out === day ? item.check_out_time : null, null), ""];
  }
  const showOffsets = differentOffsets(item);
  const start = localTime(item.start_time, showOffsets ? item.departure_utc_offset_minutes : null);
  const end = [item.end_date && (!day || (item.end_date !== day && reliableEndDate(item))) ? date(item.end_date) : "", localTime(item.end_time, showOffsets ? item.arrival_utc_offset_minutes : null)].filter(Boolean).join(" ");
  return [start, end];
}

function Event({ item, day, numbers, places, showPlaces = false, selected = false, select }: { item: PublicItem; day?: string; numbers: number[]; places: PublicPlace[]; showPlaces?: boolean; selected?: boolean; select?: () => void }) {
  const [start, end] = practicalTimes(item, day);
  const route = transportRoute(item);
  const external = safeUrl(item.external_url);
  const link = duplicatesPlace(external, places) ? null : external;
  const mapLink = safeUrl(item.map_url);
  const booking = safeUrl(item.booking_url);
  const bookingLink = duplicatesPlace(booking, places) ? null : booking;
  const hasPlaceLinks = showPlaces && [item.map_place, item.map_end_place].some(validPlace);
  const transportModes: Record<string, string> = { bus: "Автобус", train: "Поезд", taxi: "Такси", car: "Автомобиль", walk: "Пеший переход", rental: "Аренда", water: "Водный транспорт", other: "Другой транспорт" };
  const mode = item.type === "flight" ? "Самолёт" : ["transfer", "train_bus", "rental"].includes(item.type) && item.subtype ? transportModes[item.subtype] : null;
  const icons: Record<string, LucideIcon | undefined> = { bus: Bus, train: TrainFront, taxi: Car, car: Car, walk: Footprints, rental: Car, water: Ship, other: CircleHelp };
  const ModeIcon = item.type === "flight" ? Plane : icons[item.subtype ?? ""];
  const seconds = item.movement?.duration_seconds;
  const minutes = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds / 60) : null;
  const movement = minutes !== null && (item.movement?.mode === "walk" || item.movement?.mode === "drive") ? `${item.movement.mode === "walk" ? "Пешком" : "На автомобиле"} · ${minutes >= 60 ? `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}` : `${minutes} мин`}` : null;
  const stageCount = item.stages?.length ?? 0;
  const stageForm = new Intl.PluralRules("ru-RU").select(stageCount);
  return <li className={s.practicalEvent} data-selected={selected}>
    <div className={s.eventTime}>{item.type !== "flight" && start && <span><span className={s.visuallyHidden}>{item.type === "hotel" ? item.check_in === day ? "Заезд: " : "Выезд: " : "Начало: "}</span>{start}{end && !differentOffsets(item) && (!item.end_date || item.end_date === day) && <>–{end}</>}</span>}{item.type !== "flight" && end && (!start || differentOffsets(item) || (item.end_date && item.end_date !== day)) && <span className={start ? s.eventEndTime : undefined}><span className={s.visuallyHidden}>Окончание: </span>{end}</span>}</div><div className={s.eventAxis} aria-hidden="true" />
    <div className={s.eventContent}><div className={s.eventHeading}><h4>{select ? <button type="button" className={s.eventSelect} aria-label={`Выбрать событие: ${item.title}`} aria-pressed={selected} onClick={select}>{item.title}</button> : item.title}</h4>
      <div className={s.eventNumbers}>{numbers.map(number => <span key={number}>{number}</span>)}</div>
      {(mode && ModeIcon || movement) && <div className={s.transportIcons}>{mode && ModeIcon && <span aria-label={mode} title={mode}><ModeIcon aria-hidden="true" /></span>}{movement && <span aria-label={movement} title={movement}>{item.movement?.mode === "walk" ? <Footprints aria-hidden="true" /> : <Car aria-hidden="true" />}{movement.split(" · ")[1]}</span>}</div>}</div>
      {item.type === "hotel" && (item.check_in || item.check_out) && <p>{schedule(item, day)}</p>}
      {item.type === "flight" ? <div className={s.flightRoute}>
        <div><b>{item.departure_city || "Отправление"}</b>{day && <span>{date(day)}</span>}{item.start_time && <span>{compactTime(item.start_time, item.departure_utc_offset_minutes)}</span>}</div>
        <span aria-hidden="true">→</span>
        <div><b>{item.arrival_city || "Прибытие"}</b>{item.end_date && reliableEndDate(item) && <span>{date(item.end_date)}</span>}{item.end_time && <span>{compactTime(item.end_time, item.arrival_utc_offset_minutes)}</span>}</div>
      </div> : route && <p>{route}</p>}
      {item.description?.trim() && <Description text={item.description} />}
      {item.type !== "flight" && item.location?.trim() && <p>{item.location}</p>}
      {item.client_note?.trim() && <div className={s.important}><Info aria-hidden="true" /><div><strong>Важная информация</strong><p>{item.client_note}</p></div></div>}
      {item.stages && stageCount > 0 && <details className={s.stageDetails}><summary><List aria-hidden="true" /><span>Программа {item.type === "excursion" ? "экскурсии" : "события"} · {stageCount} {stageForm === "one" ? "этап" : stageForm === "few" ? "этапа" : "этапов"}</span><ChevronDown aria-hidden="true" /></summary><ol className={s.stages}>{item.stages.map(stage => <li key={stage.id}>
        {(stage.start_time || stage.end_time) && <p className={s.stageTime}>{[localTime(stage.start_time, null), localTime(stage.end_time, null)].filter(Boolean).join(" — ")}</p>}
        {stage.notes ? <details className={s.stageNote}><summary><strong>{stage.title}</strong><ChevronDown aria-hidden="true" /></summary><p>{stage.notes}</p></details> : <strong>{stage.title}</strong>}
      </li>)}</ol></details>}
      {((mapLink && !numbers.length && !hasPlaceLinks) || link || bookingLink) && <div className={s.eventLinks}>
        {mapLink && !numbers.length && !hasPlaceLinks && <a href={mapLink} target="_blank" rel="noopener noreferrer">Карта ↗</a>}
        {link && <a href={link} target="_blank" rel="noopener noreferrer">Открыть ресурс ↗</a>}
        {bookingLink && <a href={bookingLink} target="_blank" rel="noopener noreferrer">Бронирование / оплата ↗</a>}
      </div>}
      {showPlaces && [item.map_place, item.map_end_place].filter(validPlace).map((place, index) => <p key={index}><a href={`https://www.google.com/maps/search/?api=1&query=${place.latitude}%2C${place.longitude}`} target="_blank" rel="noopener noreferrer" aria-label={`Открыть ${place.name} в Google Maps`}>{place.name} · Google Maps ↗</a></p>)}
    </div>
  </li>;
}

function PracticalDay({ day, trip, number, mapTarget }: { day: PublicDay; trip: PublicItinerary; number: number; mapTarget: boolean }) {
  const { days, general_items: generalItems } = trip;
  const [selected, setSelected] = useState<PublicItem | null>(null);
  const hotels = generalItems.filter(item => item.type === "hotel" && (item.check_in === day.date || item.check_out === day.date));
  const items = [...day.items, ...hotels];
  const points = pointsFor({ ...day, items }, days);
  const events: { item: PublicItem; index: number | null; key: string; arrival: boolean; time: string; order: number }[] = items.map((item, index) => ({ item, index, key: `event-${index}`, arrival: false, time: item.start_time || (item.check_in === day.date ? item.check_in_time : item.check_out_time) || "99:99", order: index }));
  days.forEach(source => {
    if (source.date === day.date) return;
    source.items.forEach((item, index) => {
      if (item.end_date === day.date) events.push({ item, index: null, key: `arrival-${source.date}-${index}`, arrival: true, time: item.end_time || "99:99", order: -1 });
    });
  });
  events.sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);
  const title = day.title?.trim() || day.city?.trim() || day.place?.trim() || "Программа дня";
  const places = [...new Set([day.country, day.city, day.place].filter(place => place?.trim() && place !== title))];
  return <section id={`practical-day-${day.date}`} className={s.practicalDay} aria-label={`Практический план: день ${number}`}>
    <div className={s.overviewDayHead}><b>День {String(number).padStart(2, "0")}</b><time dateTime={day.date}>{date(day.date)}</time></div>
    <h3>{title}</h3>
    {places.length > 0 && <p className={s.place}>{places.join(" · ")}</p>}
    {day.client_note && <p className={s.dayNote}>{day.client_note}</p>}
    <div className={s.practicalGrid}>
      <div className={s.mapTarget} id={mapTarget ? "practical-map" : undefined}><DayMap points={points} selected={selected} select={setSelected} /></div>
      {events.length ? <ol className={s.practicalEvents}>{events.map(event => event.arrival
        ? <li key={event.key} className={s.practicalEvent} data-selected={selected === event.item}><div className={s.eventTime}>{event.item.end_time && <span>{localTime(event.item.end_time, differentOffsets(event.item) ? event.item.arrival_utc_offset_minutes : null)}</span>}</div><div className={s.eventAxis} aria-hidden="true" /><div className={s.eventContent}><div className={s.eventHeading}><h4><button type="button" className={s.eventSelect} aria-pressed={selected === event.item} onClick={() => setSelected(event.item)}>Прибытие: {event.item.title}</button></h4><div className={s.eventNumbers}>{points.filter(point => point.item === null && point.source === event.item).map(point => <span key={point.number}>{point.number}</span>)}</div></div>{event.item.map_end_place?.name && <p>{event.item.map_end_place.name}</p>}</div></li>
        : <Event key={event.key} item={event.item} day={day.date} places={visiblePlaces(event.item, trip)} numbers={points.filter(point => point.item === event.index).map(point => point.number)} selected={selected === event.item} select={() => setSelected(event.item)} />)}</ol> : <p className={s.empty}>Программа этого дня пока не заполнена.</p>}
    </div>
  </section>;
}

export function PracticalPlan({ trip }: { trip: PublicItinerary }) {
  const mapDay = firstMapDay(trip);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  useEffect(() => {
    let openedForPrint: HTMLDetailsElement[] = [];
    const beforePrint = () => {
      if (openedForPrint.length) return;
      openedForPrint = Array.from(document.querySelectorAll<HTMLDetailsElement>(`.${s.eventDetails}:not([open]), .${s.stageDetails}:not([open]), .${s.stageNote}:not([open])`));
      openedForPrint.forEach(details => { details.open = true; });
    };
    const afterPrint = () => {
      openedForPrint.forEach(details => { details.open = false; });
      openedForPrint = [];
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => { window.removeEventListener("beforeprint", beforePrint); window.removeEventListener("afterprint", afterPrint); afterPrint(); };
  }, []);
  useEffect(() => {
    if (!trip.days.length) return;
    const update = () => {
      const threshold = (document.querySelector(`.${s.modes}`)?.getBoundingClientRect().bottom ?? 0) + 16;
      const index = trip.days.findLastIndex(day => (document.getElementById(`practical-day-${day.date}`)?.getBoundingClientRect().top ?? Infinity) <= threshold);
      setActiveDay(index >= 0 ? trip.days[index].date : null);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleUpdate = () => { if (timer === undefined) timer = setTimeout(() => { timer = undefined; update(); }, 100); };
    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => { clearTimeout(timer); window.removeEventListener("scroll", scheduleUpdate); window.removeEventListener("resize", scheduleUpdate); };
  }, [trip.days]);
  return <section className={s.practical} aria-label="Практический план">
    <h2>Практический план</h2>
    {trip.days.length > 0 && <nav className={s.dayNavigation} aria-label="Переход к дню">{trip.days.map((day, index) => <a key={day.date} href={`#practical-day-${day.date}`} aria-label={`День ${index + 1}`} aria-current={activeDay === day.date ? "location" : undefined}>{String(index + 1).padStart(2, "0")}</a>)}</nav>}
    {trip.days.map((day, index) => <PracticalDay key={day.date} day={day} trip={trip} number={index + 1} mapTarget={index === mapDay} />)}
    {!trip.days.length && <p className={s.empty}>Программа по дням пока не заполнена.</p>}
    {trip.general_items.some(item => item.type !== "hotel" || !trip.days.some(day => item.check_in === day.date || item.check_out === day.date)) && <section className={s.general}><h3>В течение поездки</h3><ol className={s.practicalEvents}>{trip.general_items.filter(item => item.type !== "hotel" || !trip.days.some(day => item.check_in === day.date || item.check_out === day.date)).map((item, index) => <Event key={index} item={item} numbers={[]} places={visiblePlaces(item, trip)} showPlaces />)}</ol></section>}
  </section>;
}

export function TripResources({ trip }: { trip: PublicItinerary }) {
  const groups: { title: string; types: string[]; icon: LucideIcon; links: { url: string; title: string; description: string; day?: number }[] }[] = [
    { title: "Транспорт и билеты", types: ["flight", "train_bus", "transfer", "rental"], icon: Bus, links: [] },
    { title: "Проживание", types: ["hotel"], icon: Hotel, links: [] },
    { title: "Экскурсии и впечатления", types: ["excursion", "activity"], icon: Sparkles, links: [] },
    { title: "Документы и въезд", types: ["document", "visa"], icon: FileText, links: [] },
    { title: "Страховка и связь", types: ["insurance", "communication"], icon: Shield, links: [] },
    { title: "Другое", types: [], icon: List, links: [] },
  ];
  const seen = new Set<string>();
  const items = [...trip.days.flatMap((day, index) => day.items.map(item => ({ item, day: index + 1 }))), ...trip.general_items.map(item => ({ item, day: undefined }))];
  for (const { item, day } of items) {
    for (const [value, description] of [[item.external_url, "Ресурс события"], [item.booking_url, "Бронирование / оплата"]] as const) {
      const url = safeUrl(value);
      if (!url || seen.has(url) || duplicatesPlace(url, visiblePlaces(item, trip))) continue;
      seen.add(url);
      (groups.find(group => group.types.includes(item.type)) || groups[groups.length - 1]).links.push({ url, title: item.title, description, day });
    }
  }
  if (!seen.size) return null;
  return <section className={s.resources} aria-label="Полезные ссылки"><h2>Полезные ссылки</h2><p className={s.resourcesIntro}>Ссылки на ресурсы и бронирования из программы поездки.</p>
    {groups.filter(group => group.links.length).map(group => <details key={group.title} className={s.resourceGroup}>
      <summary><group.icon aria-hidden="true" /><span>{group.title}</span><small>{group.links.length} {new Intl.PluralRules("ru-RU").select(group.links.length) === "one" ? "ссылка" : new Intl.PluralRules("ru-RU").select(group.links.length) === "few" ? "ссылки" : "ссылок"}</small><ChevronDown aria-hidden="true" /></summary>
      <ul>{group.links.map(link => <li key={link.url}><div><a href={link.url} target="_blank" rel="noopener noreferrer">{link.title} <ExternalLink aria-hidden="true" /></a><p>{link.description}</p></div>{link.day && <span>День {link.day}</span>}</li>)}</ul>
    </details>)}
  </section>;
}
