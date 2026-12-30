"use client";

import { useEffect, useRef, useState } from "react";
import { BedDouble, Bus, Camera, Car, ChevronDown, CircleHelp, ExternalLink, FileText, Footprints, Hotel, Info, Landmark, List, MapPin, Pencil, Plane, RotateCcw, Shield, Ship, Sparkles, Sun, TrainFront, Trees, Utensils, type LucideIcon } from "lucide-react";
import { changesUtcOffset, date, localTime, schedule, type PublicDay, type PublicItem, type PublicItinerary, type PublicPlace } from "./trip-itinerary";
import { clientColor } from "./client-style";
import s from "./trip.module.css";

type Point = PublicPlace & { number: number; item: number | null; source: PublicItem; endpoint: "start" | "end" };

const compactTransfer = (item: PublicItem) => item.type === "transfer" && item.subtype !== "train" && item.subtype !== "ferry";

const transportIcons: Record<string, LucideIcon> = {
  bus: Bus, train: TrainFront, taxi: Car, car: Car, walk: Footprints, rental: Car, water: Ship, ferry: Ship,
};
const clientIcons: Record<string, LucideIcon> = { pin: MapPin, bed: BedDouble, train: TrainFront, meal: Utensils, museum: Landmark, walk: Footprints, sun: Sun, camera: Camera };

function EventIcon({ item }: { item: PublicItem }) {
  let Icon = CircleHelp;
  let category = "other";
  if (item.type === "flight") {
    Icon = Plane;
    category = "transport";
  } else if (["transfer", "train_bus", "rental"].includes(item.type)) {
    Icon = transportIcons[item.subtype ?? ""] ?? (item.type === "train_bus" ? TrainFront : Car);
    category = "transport";
  } else if (item.type === "hotel") {
    Icon = BedDouble;
    category = "hotel";
  } else if (item.type === "excursion" || (item.type === "activity" && item.subtype === "excursion")) {
    Icon = Landmark;
    category = "excursion";
  } else if (item.type === "activity") {
    Icon = Trees;
    category = "activity";
  } else if (item.type === "meal") {
    Icon = Utensils;
    category = "meal";
  } else if (item.type === "insurance" || item.subtype === "insurance") {
    Icon = Shield;
  }
  if (item.client_icon && Object.hasOwn(clientIcons, item.client_icon)) Icon = clientIcons[item.client_icon];
  const color = clientColor(item.client_icon_color);
  return <span className={s.eventIcon} tabIndex={item.editor_id ? 0 : undefined} role={item.editor_id ? "button" : undefined} aria-label={item.editor_id ? `Изменить иконку: ${item.title}` : undefined} data-editor-field={item.editor_id ? "item-icon" : undefined} data-editor-id={item.editor_id} data-category={category} style={color ? { backgroundColor: color.paper, color: color.ink } : undefined}><Icon aria-hidden="true" /></span>;
}

const normalized = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const placeKey = (point: PublicPlace) => JSON.stringify([point.latitude, point.longitude, normalized(point.name)]);

function groupPlaces(points: Point[]) {
  const groups = new Map<string, Point[]>();
  for (const point of points) {
    const key = placeKey(point);
    const group = groups.get(key);
    if (group) group.push(point);
    else groups.set(key, [point]);
  }
  return groups;
}

function dayRegions(points: Point[], day: PublicDay) {
  const regions: { label: string; points: Point[] }[] = [{ label: "", points: [] }];
  const departures = new Map<Point["source"], Point>();
  let usedDayLabels = false;
  const dayLabels = day.city?.split("/").map(city => city.trim()).filter(Boolean);
  for (const point of points) {
    const { source, endpoint } = point;
    if (!["flight", "train_bus", "transfer", "rental"].includes(source.type)) {
      regions.at(-1)!.points.push(point);
      continue;
    }
    const from = source.departure_city?.trim();
    const to = source.arrival_city?.trim();
    const departure = departures.get(source);
    if (endpoint === "start") departures.set(source, point);
    if (endpoint === "end" && departure && (from && to
      ? normalized(from) !== normalized(to)
      : isWideTransfer(departure, point))) {
      const useDayLabels = dayLabels?.length === 2 && regions.length === 1 && !from && !to;
      usedDayLabels ||= useDayLabels;
      regions.at(-1)!.label ||= from || (useDayLabels ? dayLabels[0] : departure.name);
      regions.push({ label: to || (useDayLabels ? dayLabels[1] : point.name), points: [] });
    }
    regions.at(-1)!.points.push(point);
  }
  if (usedDayLabels && regions.length > 2) {
    regions[0].label = regions[0].points.findLast(point => point.endpoint === "start")?.name ?? regions[0].label;
    regions[1].label = regions[1].points[0].name;
  }
  return regions;
}

function isWideTransfer(from: Point, to: Point) {
  const start = world(from, 10);
  const end = world(to, 10);
  // A trip spanning the whole map at a city-scale zoom needs a local view on either end.
  const wide = Math.abs(start.x - end.x) > 520 || Math.abs(start.y - end.y) > 260;
  if (!wide) return false;
  if (from.source.type === "flight" || from.source.type === "train_bus") return true;
  const minutes = (value: string | null) => {
    const [hours, mins] = (value ?? "").split(":").map(Number);
    return hours * 60 + mins;
  };
  return from.source.subtype !== "walk" && minutes(from.source.end_time) - minutes(from.source.start_time) >= 120;
}

function validPlace(place: PublicPlace | null | undefined): place is PublicPlace {
  return !!place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude) && Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
}

// The public API may infer an overnight date from clock order when the
// departure offset is absent. Its response does not identify inferred dates.
function reliableEndDate(item: PublicItem) {
  return !(item.departure_utc_offset_minutes == null && item.start_time && item.end_time && item.end_time < item.start_time);
}

function pointsFor(day: PublicDay, days: PublicDay[]): Point[] {
  const entries: { place: PublicPlace; item: number | null; time: string; order: number; source: PublicItem; endpoint: Point["endpoint"] }[] = [];
  const add = (place: PublicPlace | null | undefined, item: number | null, time: string, order: number, source: PublicItem, endpoint: Point["endpoint"]) => {
      if (validPlace(place)) {
        entries.push({ place, item, time, order, source, endpoint });
      }
  };
  days.forEach(source => {
    if (source.date === day.date) return;
    source.items.forEach(item => {
      if (compactTransfer(item)) return;
      if (item.end_date === day.date) add(item.map_end_place, null, item.end_time || "99:99", -1, item, "end");
    });
  });
  day.items.forEach((item, index) => {
    if (compactTransfer(item)) return;
    const start = item.start_time || (item.check_in === day.date ? item.check_in_time : item.check_out_time) || "99:99";
    add(item.map_place, index, start, index * 2, item, "start");
    if (!item.end_date || item.end_date === day.date) {
      const end = item.end_time && item.end_time > start ? item.end_time : start;
      add(item.map_end_place, index, end, index * 2 + 1, item, "end");
    }
  });
  entries.sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);
  return entries.map((entry, index) => ({ ...entry.place, item: entry.item, source: entry.source, endpoint: entry.endpoint, number: index + 1 }));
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

function googleMapsUrl(place: PublicPlace) {
  return `https://www.google.com/maps/search/?api=1&query=${place.latitude}%2C${place.longitude}`;
}

function EventMapLink({ start, end, fallback }: {
  start?: PublicPlace | null;
  end?: PublicPlace | null;
  fallback?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const departure = validPlace(start) ? start : null;
  const arrival = validPlace(end) ? end : null;
  const place = departure ?? arrival;
  const href = place ? googleMapsUrl(place) : safeUrl(fallback);
  if (!href) return null;

  if (departure && arrival && googleMapsUrl(departure) !== googleMapsUrl(arrival)) {
    return <div className={s.eventMapChoice}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => { if (event.key === "Escape" && open) { setOpen(false); toggle.current?.focus(); } }}
    >
      <button type="button" ref={toggle} className={s.eventMapPin} aria-label="Открыть точки в Google Maps" title="Открыть точки в Google Maps" aria-expanded={open} onClick={() => setOpen(!open)}><MapPin aria-hidden="true" /></button>
      {open && <div className={s.eventMapOptions}>
        <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => { setOpen(false); toggle.current?.focus(); }}>Отправление</a>
        <a href={googleMapsUrl(arrival)} target="_blank" rel="noopener noreferrer" onClick={() => { setOpen(false); toggle.current?.focus(); }}>Прибытие</a>
      </div>}
    </div>;
  }
  const label = place ? `Открыть точку в Google Maps: ${place.name}` : "Карта";
  return <a className={s.eventMapPin} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}><MapPin aria-hidden="true" /></a>;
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

function Description({ text, color }: { text: string; color?: string | null }) {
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
  return <div><p ref={ref} className={expanded ? undefined : s.descriptionClamp} style={clientColor(color) ? { color: clientColor(color)!.ink } : undefined}>{text}</p>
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

function MapCanvas({ points, selected, select, overview = false, focus }: { points: Point[]; selected: PublicItem | null; select: (item: PublicItem) => void; overview?: boolean; focus?: { point: PublicPlace } | null }) {
  const [view, setView] = useState({ adjust: 0, x: 0, y: 0 });
  const previousView = useRef<typeof view | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  // Fit the points in a fixed coordinate viewport; SVG and tiles scale together.
  const bounds = points.map(p => world(p, 0));
  const places = groupPlaces(points);
  const width = Math.max(...bounds.map(p => p.x)) - Math.min(...bounds.map(p => p.x));
  const height = Math.max(...bounds.map(p => p.y)) - Math.min(...bounds.map(p => p.y));
  const fit = Math.min(14, Math.max(1, Math.floor(Math.log2(Math.min(520 / Math.max(width, 0.01), 260 / Math.max(height, 0.01))))));
  const zoom = Math.max(1, Math.min(16, fit + view.adjust));
  const centerX = (Math.min(...bounds.map(p => p.x)) + Math.max(...bounds.map(p => p.x))) / 2;
  const centerY = (Math.min(...bounds.map(p => p.y)) + Math.max(...bounds.map(p => p.y))) / 2;
  useEffect(() => {
    if (!focus) return;
    let active = true;
    const targetZoom = Math.min(15, Math.max(14, fit + 1));
    const target = world(focus.point, targetZoom);
    queueMicrotask(() => { if (active) setView(value => {
      previousView.current ??= value;
      return { adjust: targetZoom - fit, x: centerX * 2 ** targetZoom - target.x, y: centerY * 2 ** targetZoom - target.y };
    }); });
    return () => { active = false; };
  }, [focus, fit, centerX, centerY]);
  const projected = points.map(p => world(p, zoom));
  const overviewGroups: Point[][] = [];
  if (overview) {
    for (const point of points) {
      const position = world(point, zoom);
      const group = overviewGroups.find(visits => { const first = world(visits[0], zoom); return Math.hypot(first.x - position.x, first.y - position.y) < 55; });
      if (group) group.push(point); else overviewGroups.push([point]);
    }
  }
  const cx = (Math.min(...projected.map(p => p.x)) + Math.max(...projected.map(p => p.x))) / 2;
  const cy = (Math.min(...projected.map(p => p.y)) + Math.max(...projected.map(p => p.y))) / 2;
  const left = cx - 300 - view.x, top = cy - 160 - view.y;
  const [tileView, setTileView] = useState({ zoom, left, top });
  useEffect(() => {
    const timer = setTimeout(() => setTileView({ zoom, left, top }), 180);
    return () => clearTimeout(timer);
  }, [zoom, left, top]);
  const tileScale = 2 ** (zoom - tileView.zoom);
  const tiles = [];
  const count = 2 ** tileView.zoom;
  for (let x = Math.floor(tileView.left / 256); x < Math.ceil((tileView.left + 600) / 256); x++) {
    for (let y = Math.floor(tileView.top / 256); y < Math.ceil((tileView.top + 320) / 256); y++) {
      if (y >= 0 && y < count) tiles.push({ x, y, wrapped: ((x % count) + count) % count });
    }
  }
  return <div className={s.mapFrame}>
    <div className={s.mapTiles} aria-hidden="true">
      {tiles.map(tile =>
        // External map tiles must bypass Next image optimization and send only the site origin.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${tileView.zoom}-${tile.x}-${tile.y}`} alt="" referrerPolicy="origin" src={`https://tile.openstreetmap.org/${tileView.zoom}/${tile.wrapped}/${tile.y}.png`} style={{ left: `${(tile.x * 256 * tileScale - left) / 6}%`, top: `${(tile.y * 256 * tileScale - top) / 3.2}%`, width: `${256 * tileScale / 6}%`, height: `${256 * tileScale / 3.2}%` }} onError={() => setTilesFailed(true)} />)}
    </div>
    <svg viewBox="0 0 600 320" role="img" aria-label={overview ? "Обзорная карта поездки" : "Карта мест дня"} onPointerDown={event => { if (event.target !== event.currentTarget && (event.target as Element).closest("[role=button]")) return; drag.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => {
      const previous = drag.current;
      if (!previous) return;
      const width = event.currentTarget.getBoundingClientRect().width;
      if (!width) return;
      const next = { x: event.clientX, y: event.clientY };
      const dx = (next.x - previous.x) * 600 / width;
      const dy = (next.y - previous.y) * 600 / width;
      drag.current = next;
      setView(value => ({ ...value, x: value.x + dx, y: value.y + dy }));
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {projected.some(p => p.x !== projected[0].x || p.y !== projected[0].y) && <polyline points={projected.filter((p, i) => i === 0 || p.x !== projected[i - 1].x || p.y !== projected[i - 1].y).map(p => `${p.x - left},${p.y - top}`).join(" ")} fill="none" stroke="var(--tc-blue)" strokeWidth="3" strokeDasharray="6 4" />}
      {(overview ? overviewGroups.map((visits, index) => [String(index), visits] as const) : [...places]).map(([key, visits]) => {
        const first = visits[0];
        const active = visits.findIndex(visit => visit.source === selected);
        const events = [...new Set(visits.map(visit => visit.source))];
        const choose = () => select(events[(events.findIndex(item => item === selected) + 1) % events.length]);
        const point = world(first, zoom);
        const numbers = visits.map(visit => visit.number).join("·");
        const label = overview ? String(visits.length) : numbers.length <= 8 ? numbers : `${visits[Math.max(active, 0)].number}…`;
        const width = Math.max(40, label.length * 9 + 16);
        return <g key={key} transform={`translate(${point.x - left} ${point.y - top})`} role="button" tabIndex={0} aria-label={`Выбрать место: ${first.name}`} aria-pressed={active >= 0} onClick={choose} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); } }}>
          <rect x={-width / 2} y={-20} width={width} height={40} rx={20} fill="var(--tc-blue)" stroke="white" strokeWidth={active >= 0 ? 5 : 2} />
          <text textAnchor="middle" dominantBaseline="central" fill="white" fontSize="14" fontWeight="bold">{label}</text>
        </g>;
      })}
    </svg>
    <div className={s.mapZoom}><button type="button" aria-label="Приблизить карту" onClick={() => setView(value => ({ ...value, adjust: Math.min(16 - fit, value.adjust + 1) }))} disabled={zoom === 16}>+</button><button type="button" aria-label="Отдалить карту" onClick={() => setView(value => ({ ...value, adjust: Math.max(1 - fit, value.adjust - 1) }))} disabled={zoom === 1}>−</button></div>
    {!overview && <button type="button" className={s.mapReset} aria-label="Вернуть исходный вид карты" title="Вернуть исходный вид карты" onClick={() => { const next = previousView.current ?? { adjust: 0, x: 0, y: 0 }; previousView.current = null; setView(next); }}><RotateCcw aria-hidden="true" /></button>}
    {tilesFailed && <p className={s.tileError} role="status">Подложка карты недоступна. Точки и прямые линии показаны схематично; откройте место в Google Maps.</p>}
    <a className={s.attribution} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </div>;
}

export function TripOverviewMap({ trip }: { trip: PublicItinerary }) {
  const [selected, setSelected] = useState<PublicItem | null>(null);
  const points = trip.days.flatMap(day => pointsFor(day, trip.days)).map((point, index) => ({ ...point, number: index + 1 }));
  if (!points.length) return null;
  return <div className={s.overviewMap}><MapCanvas points={points} selected={selected} select={setSelected} overview /><p className={s.mapCaption}>Числа показывают количество посещений в области. Прямые линии обозначают последовательность мест, а не дороги.</p></div>;
}

function DayMap({ points, selected, select, regions, region, setRegion }: {
  points: Point[];
  selected: PublicItem | null;
  select: (item: PublicItem, point?: Point) => void;
  regions: ReturnType<typeof dayRegions>;
  region: number;
  setRegion: (region: number) => void;
}) {
  const [near, setNear] = useState(false);
  const [focus, setFocus] = useState<{ point: Point } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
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
  if (!points.length) return <div><h4 className={s.mapTitle}>Карта дня</h4><p className={s.mapEmpty}>Для этого дня пока нет мест с координатами.</p></div>;
  const shown = regions[region]?.points ?? points;
  return <div ref={ref}>
    <div className={s.stickyMap}>
      <h4 className={s.mapTitle}>Карта дня</h4>
      {regions.length > 1 && <div className={s.mapRegions} role="group" aria-label="Часть маршрута">
        {regions.map(({ label }, index) => <button type="button" key={index} aria-pressed={region === index} onClick={() => { setFocus(null); setRegion(index); }}>{regions.filter(part => part.label === label).length > 1 ? `${label} · ${index + 1}` : label}</button>)}
        <button type="button" aria-pressed={region === -1} onClick={() => { setFocus(null); setRegion(-1); }}>Весь день</button>
      </div>}
      <div className={s.mapViewport}>{near && <MapCanvas key={region} points={shown} selected={selected} select={select} focus={focus && shown.some(point => point.number === focus.point.number && point.source === focus.point.source) ? focus : null} />}</div>
      <p className={s.mapCaption}>Прямые линии показывают порядок мест, а не дороги или время в пути.</p>
    </div>
    <ol className={s.legend}>{[...groupPlaces(points)].map(([key, visits]) => {
      const point = visits[0];
      return <li key={key}>
        <div className={s.placeRow}><div className={s.visitNumbers}>{visits.map(visit => <button type="button" key={visit.number} aria-label={`${visit.number}: ${visit.source.title}`} aria-pressed={selected === visit.source} onClick={() => { setFocus({ point: visit }); select(visit.source, visit); }}>{visit.number}</button>)}</div><span>{point.name}</span></div>
        <a href={googleMapsUrl(point)} target="_blank" rel="noopener noreferrer" aria-label={`Открыть ${point.name} в Google Maps`} title="Открыть в Google Maps"><ExternalLink size={17} aria-hidden="true" /></a>
      </li>;
    })}</ol>
  </div>;
}

function practicalTimes(item: PublicItem, day?: string) {
  if (item.type === "hotel" && (item.check_in || item.check_out)) {
    return [localTime(item.check_in === day ? item.check_in_time : item.check_out === day ? item.check_out_time : null, null), ""];
  }
  const showOffsets = changesUtcOffset(item);
  const start = localTime(item.start_time, showOffsets ? item.departure_utc_offset_minutes : null);
  const end = [item.end_date && (!day || (item.end_date !== day && reliableEndDate(item))) ? date(item.end_date) : "", localTime(item.end_time, showOffsets ? item.arrival_utc_offset_minutes : null)].filter(Boolean).join(" ");
  return [start, end];
}

function Event({ item, day, numbers, places, selected = false, select }: { item: PublicItem; day?: string; numbers: number[]; places: PublicPlace[]; selected?: boolean; select?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const compact = compactTransfer(item);
  const [start, end] = practicalTimes(item, day);
  const showOffsets = changesUtcOffset(item);
  const external = safeUrl(item.external_url);
  const link = duplicatesPlace(external, places) ? null : external;
  const booking = safeUrl(item.booking_url);
  const bookingLink = duplicatesPlace(booking, places) ? null : booking;
  const mapLink = <EventMapLink start={item.map_place} end={item.map_end_place} fallback={item.map_url} />;
  const seconds = item.movement?.duration_seconds;
  const minutes = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds / 60) : null;
  const movement = minutes !== null && (item.movement?.mode === "walk" || item.movement?.mode === "drive") ? `${item.movement.mode === "walk" ? "Пешком" : "На автомобиле"} · ${minutes >= 60 ? `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}` : `${minutes} мин`}` : null;
  const movementInfo = movement && <div className={s.transportIcons}><span aria-label={movement} title={movement}>{item.movement?.mode === "walk" ? <Footprints aria-hidden="true" /> : <Car aria-hidden="true" />}{movement.split(" · ")[1]}</span></div>;
  const stageCount = item.stages?.length ?? 0;
  const stageForm = new Intl.PluralRules("ru-RU").select(stageCount);
  const clockMinutes = (value: string | null) => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null;
  const startMinutes = clockMinutes(item.start_time), endMinutes = clockMinutes(item.end_time);
  const elapsed = startMinutes != null && endMinutes != null && (!item.end_date || item.end_date === day) && endMinutes >= startMinutes && item.departure_utc_offset_minutes === item.arrival_utc_offset_minutes ? endMinutes - startMinutes : null;
  const separateEnd = showOffsets || Boolean(item.end_date && item.end_date !== day);
  const duration = compact ? elapsed ?? minutes : null;
  return <li className={s.practicalEvent} data-selected={selected} data-flight={item.type === "flight"} data-offsets={Boolean(start && end && separateEnd)} data-duration={duration != null} data-compact={compact} onClick={event => { if (!compact && select && !(event.target as Element).closest("button, a, summary, details")) select(); }}>
    <div className={s.eventTime}>
      {item.type !== "flight" && start && <span><span className={s.visuallyHidden}>{item.type === "hotel" ? item.check_in === day ? "Заезд: " : "Выезд: " : "Начало: "}</span>{start}{end && !separateEnd && <>–{end}</>}</span>}
      {item.type !== "flight" && end && (!start || separateEnd) && <span className={start ? s.eventEndTime : undefined}><span className={s.visuallyHidden}>Окончание: </span>{end}</span>}
      {duration != null && <span className={s.eventDuration}>{duration >= 60 ? `${Math.floor(duration / 60)} ч${duration % 60 ? ` ${duration % 60} мин` : ""}` : `${duration} мин`}</span>}
    </div><div className={s.eventAxis} aria-hidden="true" />
    <div className={s.eventContent}>
      {compact && <div className={s.eventHeading}>
        <button type="button" className={s.compactTransfer} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          <span className={s.compactLabel}><EventIcon item={item.editor_id ? { ...item, editor_id: undefined } : item} /><span className={s.compactTitle}>{/^групповой трансфер(?=\s|$)/iu.test(item.title) && !expanded ? "Групповой трансфер" : item.title}</span></span>
          <ChevronDown aria-hidden="true" />
        </button>
        {item.editor_id && <><button type="button" className={s.editorAction} data-editor-field="item-title" data-editor-id={item.editor_id} aria-label={`Изменить название: ${item.title}`}><Pencil aria-hidden="true" /></button><button type="button" className={s.editorAction} data-editor-field="item-icon" data-editor-id={item.editor_id} aria-label={`Изменить иконку: ${item.title}`}><Camera aria-hidden="true" /></button></>}
        {mapLink}
      </div>}
      <div hidden={compact && !expanded} className={compact ? s.compactDetails : undefined}>
      {!compact && <div className={s.eventHeading}><EventIcon item={item} /><h4>{select ? <button type="button" className={s.eventSelect} aria-label={`Выбрать событие: ${item.title}`} aria-pressed={selected} onClick={select}>{item.title}</button> : item.title}</h4>{item.editor_id && <button type="button" className={s.editorAction} data-editor-field="item-title" data-editor-id={item.editor_id} aria-label={`Изменить название: ${item.title}`}><Pencil aria-hidden="true" /></button>}
      {movementInfo}<div className={s.eventNumbers}>{numbers.map(number => <span key={number}>{number}</span>)}</div>{mapLink}</div>}
      {compact && movementInfo}
      {item.type === "hotel" && (item.check_in || item.check_out) && <p>{schedule(item, day)}</p>}
      {item.type === "flight" ? <div className={s.flightRoute}>
        <div><b>{item.departure_city || "Отправление"}</b>{day && <span>{date(day)}</span>}{item.start_time && <span>{compactTime(item.start_time, showOffsets ? item.departure_utc_offset_minutes : null)}</span>}</div>
        <span className={s.flightArc} aria-hidden="true"><svg viewBox="0 0 160 36" fill="none" preserveAspectRatio="none"><path d="M3 31 Q80 -8 157 31" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" /></svg><Plane /></span>
        <div><b>{item.arrival_city || "Прибытие"}</b>{item.end_date && reliableEndDate(item) && <span>{date(item.end_date)}</span>}{item.end_time && <span>{compactTime(item.end_time, showOffsets ? item.arrival_utc_offset_minutes : null)}</span>}</div>
      </div> : null}
      {item.editor_id ? <div role="button" tabIndex={0} className={!item.description?.trim() ? s.editorEmpty : undefined} data-editor-field="item-description" data-editor-id={item.editor_id}>{item.description?.trim() ? <Description text={item.description} color={item.client_text_color} /> : "+ Описание"}</div> : item.description?.trim() && <Description text={item.description} color={item.client_text_color} />}
      {item.client_note?.trim() ? <div className={s.important} role={item.editor_id ? "button" : undefined} tabIndex={item.editor_id ? 0 : undefined} data-editor-field={item.editor_id ? "item-note" : undefined} data-editor-id={item.editor_id}><Info aria-hidden="true" /><div><strong>Важная информация</strong><p>{item.client_note}</p></div></div> : item.editor_id && <button type="button" className={s.editorEmpty} data-editor-field="item-note" data-editor-id={item.editor_id}>+ Важная информация</button>}
      {item.client_meeting_instructions?.trim() ? <div className={s.important} role={item.editor_id ? "button" : undefined} tabIndex={item.editor_id ? 0 : undefined} data-editor-field={item.editor_id ? "item-meeting" : undefined} data-editor-id={item.editor_id}><MapPin aria-hidden="true" /><div><strong>Инструкция встречи</strong><p>{item.client_meeting_instructions}</p></div></div> : item.editor_id && <button type="button" className={s.editorEmpty} data-editor-field="item-meeting" data-editor-id={item.editor_id}>+ Инструкция встречи</button>}
      {item.stages && stageCount > 0 && <details className={s.stageDetails}><summary><List aria-hidden="true" /><span>Программа {item.type === "excursion" ? "экскурсии" : "события"} · {stageCount} {stageForm === "one" ? "этап" : stageForm === "few" ? "этапа" : "этапов"}</span><ChevronDown aria-hidden="true" /></summary><ol className={s.stages}>{item.stages.map((stage, index) => <li key={index}>
        {(stage.start_time || stage.end_time) && <p className={s.stageTime}>{[localTime(stage.start_time, null), localTime(stage.end_time, null)].filter(Boolean).join(" — ")}</p>}
        {stage.notes ? <details className={s.stageNote}><summary><strong>{stage.title}</strong><ChevronDown aria-hidden="true" /></summary><p>{stage.notes}</p></details> : <strong>{stage.title}</strong>}
      </li>)}</ol></details>}
      {(link || bookingLink) && <div className={s.eventLinks}>
        {link && <a href={link} target="_blank" rel="noopener noreferrer">Открыть ресурс ↗</a>}
        {bookingLink && <a href={bookingLink} target="_blank" rel="noopener noreferrer">Бронирование / оплата ↗</a>}
      </div>}
    </div></div>
  </li>;
}

function ArrivalEvent({ item, numbers, selected, select }: { item: PublicItem; numbers: number[]; selected: boolean; select: () => void }) {
  const time = localTime(item.end_time, changesUtcOffset(item) ? item.arrival_utc_offset_minutes : null);
  return <li className={s.practicalEvent} data-selected={selected}>
    <div className={s.eventTime}>{time && <span>{time}</span>}</div>
    <div className={s.eventAxis} aria-hidden="true" />
    <div className={s.eventContent}>
      <div className={s.eventHeading}>
        <EventIcon item={item} />
        <h4><button type="button" className={s.eventSelect} aria-pressed={selected} onClick={select}>Прибытие: {item.title}</button></h4>
        <div className={s.eventNumbers}>{numbers.map(number => <span key={number}>{number}</span>)}</div>
        <EventMapLink end={item.map_end_place} />
      </div>
    </div>
  </li>;
}

function PracticalDay({ day, trip, number, mapTarget }: { day: PublicDay; trip: PublicItinerary; number: number; mapTarget: boolean }) {
  const { days, general_items: generalItems } = trip;
  const [selected, setSelected] = useState<PublicItem | null>(null);
  const hotels = generalItems.filter(item => item.type === "hotel" && (item.check_in === day.date || item.check_out === day.date));
  const items = [...day.items, ...hotels];
  const points = pointsFor({ ...day, items }, days);
  const regions = dayRegions(points, day);
  const [chosenRegion, setRegion] = useState<number | null>(null);
  const region = chosenRegion ?? (regions.length === 1 ? -1 : regions.reduce((best, part, index) =>
    groupPlaces(part.points).size > groupPlaces(regions[best].points).size ? index : best, 0));
  function select(item: PublicItem, point?: Point) {
    setSelected(item);
    if (region === -1 || regions[region].points.some(visit => point ? visit === point : visit.source === item)) return;
    const next = regions.findIndex(part => part.points.some(visit => point ? visit === point : visit.source === item));
    if (next >= 0) setRegion(next);
  }
  const events: { item: PublicItem; index: number | null; key: string; arrival: boolean; time: string; order: number }[] = items.map((item, index) => ({ item, index, key: `event-${index}`, arrival: false, time: item.start_time || (item.check_in === day.date ? item.check_in_time : item.check_out_time) || "99:99", order: index }));
  days.forEach(source => {
    if (source.date === day.date) return;
    source.items.forEach((item, index) => {
      if (item.end_date === day.date) events.push({ item, index: null, key: `arrival-${source.date}-${index}`, arrival: true, time: item.end_time || "99:99", order: -1 });
    });
  });
  events.sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);
  const title = day.title == null ? day.city?.trim() || day.place?.trim() : day.title.trim();
  const places = [...new Set([day.country, day.city, day.place].filter(place => place?.trim() && place !== title))];
  return <section id={`practical-day-${day.date}`} className={s.practicalDay} aria-label={`Практический план: день ${number}`}>
    <div className={s.overviewDayHead}><b>День {String(number).padStart(2, "0")}</b><time dateTime={day.date}>{date(day.date)} · {new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.date}T00:00:00Z`))}</time></div>
    {title && <h3>{title}</h3>}
    {places.length > 0 && <p className={s.place}>{places.join(" · ")}</p>}
    {day.client_note && <p className={s.dayNote}>{day.client_note}</p>}
    <div className={s.practicalGrid}>
      <div className={s.mapTarget} id={mapTarget ? "practical-map" : undefined}><DayMap points={points} selected={selected} select={select} regions={regions} region={region} setRegion={setRegion} /></div>
      {events.length ? <ol className={s.practicalEvents}>{events.map(event => event.arrival
        ? <ArrivalEvent key={event.key} item={event.item} numbers={points.filter(point => point.item === null && point.source === event.item).map(point => point.number)} selected={selected === event.item} select={() => select(event.item)} />
        : <Event key={event.key} item={event.item} day={day.date} places={visiblePlaces(event.item, trip)} numbers={points.filter(point => point.item === event.index).map(point => point.number)} selected={selected === event.item} select={() => select(event.item)} />)}</ol> : <p className={s.empty}>Программа этого дня пока не заполнена.</p>}
    </div>
  </section>;
}

export function PracticalPlan({ trip }: { trip: PublicItinerary }) {
  const mapDay = firstMapDay(trip);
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
  return <section className={s.practical} aria-label="Практический план">
    <h2>Практический план</h2>
    {trip.days.map((day, index) => <PracticalDay key={day.date} day={day} trip={trip} number={index + 1} mapTarget={index === mapDay} />)}
    {!trip.days.length && <p className={s.empty}>Программа по дням пока не заполнена.</p>}
    {trip.general_items.some(item => item.type !== "hotel" || !trip.days.some(day => item.check_in === day.date || item.check_out === day.date)) && <section className={s.general}><h3>В течение поездки</h3><ol className={s.practicalEvents}>{trip.general_items.filter(item => item.type !== "hotel" || !trip.days.some(day => item.check_in === day.date || item.check_out === day.date)).map((item, index) => <Event key={index} item={item} numbers={[]} places={visiblePlaces(item, trip)} />)}</ol></section>}
  </section>;
}

export function TripResources({ trip }: { trip: PublicItinerary }) {
  const groups: { title: string; types: string[]; icon: LucideIcon; links: { url: string; title: string; day?: number }[] }[] = [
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
    for (const [value, booking] of [[item.external_url, false], [item.booking_url, true]] as const) {
      const url = safeUrl(value);
      if (!url || seen.has(url) || duplicatesPlace(url, visiblePlaces(item, trip))) continue;
      seen.add(url);
      (groups.find(group => group.types.includes(item.type)) || groups[groups.length - 1]).links.push({ url, title: booking ? `${item.title} — Бронирование / оплата` : item.title, day });
    }
  }
  if (!seen.size) return null;
  return <section className={s.resources} aria-label="Полезные ссылки"><h2>Полезные ссылки</h2><p className={s.resourcesIntro}>Ссылки на ресурсы и бронирования из программы поездки.</p>
    {groups.filter(group => group.links.length).map(group => <details key={group.title} className={s.resourceGroup}>
      <summary><group.icon aria-hidden="true" /><span>{group.title}</span><small>{group.links.length} {new Intl.PluralRules("ru-RU").select(group.links.length) === "one" ? "ссылка" : new Intl.PluralRules("ru-RU").select(group.links.length) === "few" ? "ссылки" : "ссылок"}</small><ChevronDown aria-hidden="true" /></summary>
      <ul>{group.links.map(link => <li key={link.url}><div><a href={link.url} target="_blank" rel="noopener noreferrer">{link.title} <ExternalLink aria-hidden="true" /></a></div>{link.day && <span>День {link.day}</span>}</li>)}</ul>
    </details>)}
  </section>;
}
